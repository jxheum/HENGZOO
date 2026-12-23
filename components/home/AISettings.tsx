"use client";

import { AI_TASKS } from "@/lib/generation";
import { useEffect, useState } from "react";

type Provider = "chatgpt" | "claude";
type Settings = {
    provider: Provider;
    model?: string;
    overrides?: Record<string, string>;
    connected?: boolean;
    env?: boolean;
    sharing?: boolean;
    name?: string;
    models?: { slug: string; displayName: string }[];
    error?: string;
};

function remember(name: string, value: string) {
    document.cookie = `ai-${name}=${value}; Path=/; Max-Age=${value ? 31536000 : 0}; SameSite=Strict`;
}

async function load(
    provider?: Provider,
    action = "status",
    key?: string,
    signal?: AbortSignal,
): Promise<Settings> {
    const res = await fetch("/api/ai-settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider, action, key }),
        signal,
    });
    const data: Settings = await res.json();
    if (!res.ok) throw new Error(data.error);
    return data;
}

export function AISettings() {
    const [state, setState] = useState<Settings>();
    const [busy, setBusy] = useState("");
    const [error, setError] = useState("");
    useEffect(() => {
        const controller = new AbortController();
        load(undefined, "status", undefined, controller.signal)
            .then((data) => {
                if (!controller.signal.aborted) setState(data);
            })
            .catch(() => {
                if (!controller.signal.aborted)
                    setError("AI 설정을 불러오지 못했어요. 이 PC에서 127.0.0.1 주소로 열어 주세요.");
            });
        return () => controller.abort();
    }, []);

    async function update(provider: Provider, action = "status", key?: string) {
        setBusy(action);
        setError("");
        remember("provider", provider);
        if (provider !== state?.provider) setState({ provider });
        try {
            setState(await load(provider, action, key));
        } catch {
            setError("AI 설정을 불러오지 못했어요. 연결을 확인해 주세요.");
        } finally {
            setBusy("");
        }
    }

    const provider = state?.provider ?? "chatgpt";
    const gpt = provider === "chatgpt";
    const selected = state?.models?.find((item) => item.slug === state.model);
    const button = "rounded-xl bg-ink px-4 py-2 font-semibold text-paper disabled:opacity-50";
    return (
        <section aria-label="AI 설정" className="mt-5 rounded-2xl bg-paper p-4 text-sm shadow-card sm:px-6">
            <div className="flex flex-wrap items-center gap-3">
                <strong>AI 연결</strong>
                <div className="flex rounded-xl bg-black/5 p-1">
                    {(["chatgpt", "claude"] as const).map((id) => (
                        <button
                            key={id}
                            type="button"
                            disabled={!!busy || (!state && !error)}
                            aria-pressed={state?.provider === id}
                            onClick={() => update(id)}
                            className="rounded-lg px-3 py-2 font-semibold aria-pressed:bg-blue aria-pressed:text-paper"
                        >
                            {id === "chatgpt" ? "ChatGPT 플랜" : "Claude API 키"}
                        </button>
                    ))}
                </div>
                {state?.models && (
                    <label className="flex min-w-0 flex-wrap items-center gap-2">
                        기본 모델
                        <select
                            className="max-w-full rounded-xl border border-black/15 px-3 py-2"
                            disabled={!!busy}
                            value={selected?.slug ?? ""}
                            onChange={(e) => {
                                remember("provider", provider);
                                remember(provider, e.target.value);
                                setState({ ...state, model: e.target.value });
                            }}
                        >
                            <option value="" disabled>
                                {state.models.length ? "모델 선택" : "사용 가능한 모델 없음"}
                            </option>
                            {state.models.map((m) => (
                                <option key={m.slug} value={m.slug}>
                                    {m.displayName} · {m.slug}
                                </option>
                            ))}
                        </select>
                    </label>
                )}
                {state &&
                    !busy &&
                    (gpt ? (
                        <>
                            {state.connected && <span className="break-all">{state.name || "로그인됨"}</span>}
                            {!state.sharing && (
                                <button
                                    type="button"
                                    className={button}
                                    onClick={() => update(provider, state.connected ? "consent" : "login")}
                                >
                                    {state.connected ? "플랜 사용 동의" : "ChatGPT로 로그인"}
                                </button>
                            )}
                            <a
                                className="text-blue underline"
                                href="https://chatgpt.com/settings/usage"
                                target="_blank"
                                rel="noreferrer"
                            >
                                사용량 관리
                            </a>
                        </>
                    ) : state.env ? (
                        <span>환경 변수 키 사용 중</span>
                    ) : (
                        !state.connected && (
                            <form
                                className="flex min-w-0 flex-wrap gap-2"
                                onSubmit={(e) => {
                                    e.preventDefault();
                                    const key = String(new FormData(e.currentTarget).get("key")).trim();
                                    e.currentTarget.reset();
                                    void update(provider, "save", key);
                                }}
                            >
                                <input
                                    aria-label="Claude API 키"
                                    className="min-w-0 rounded-xl border border-black/15 px-3 py-2"
                                    name="key"
                                    type="password"
                                    autoComplete="off"
                                    placeholder="sk-ant-…"
                                    required
                                />
                                <button className={button}>키 저장</button>
                            </form>
                        )
                    ))}
                {state?.connected && !state.env && !busy && (
                    <button
                        type="button"
                        className="text-ink-3 underline"
                        onClick={() => update(provider, "disconnect")}
                    >
                        {gpt ? "연결 해제" : "키 삭제"}
                    </button>
                )}
            </div>
            {state?.models?.length ? (
                <div className="mt-5 border-t border-rule pt-4">
                    <h2 className="font-bold">기능별 모델</h2>
                    <p className="mt-1 text-ink-3">
                        기본 모델을 지정하고 필요한 기능만 다른 모델을 선택하세요. 연결 방식별로 기억합니다.
                    </p>
                    <div className="mt-4 grid gap-4 sm:grid-cols-2">
                        {Object.entries(AI_TASKS).map(([task, label]) => {
                            const value = state.overrides?.[task] || "";
                            return (
                                <label key={task} className="grid min-w-0 gap-1.5">
                                    {label}
                                    <select
                                        className="control w-full"
                                        value={value}
                                        disabled={!!busy}
                                        onChange={(e) => {
                                            remember("provider", provider);
                                            remember(provider + "-" + task, e.target.value);
                                            setState({
                                                ...state,
                                                overrides: { ...state.overrides, [task]: e.target.value },
                                            });
                                        }}
                                    >
                                        <option value="">
                                            기본 모델{selected ? " · " + selected.displayName : ""}
                                        </option>
                                        {value && !state.models?.some((m) => m.slug === value) && (
                                            <option disabled value={value}>
                                                사용 불가 · {value}
                                            </option>
                                        )}
                                        {state.models?.map((m) => (
                                            <option value={m.slug} key={m.slug}>
                                                {m.displayName} · {m.slug}
                                            </option>
                                        ))}
                                    </select>
                                </label>
                            );
                        })}
                    </div>
                </div>
            ) : null}
            <p className="mt-2 text-ink-3" aria-live="polite">
                {busy === "login" || busy === "consent"
                    ? "브라우저에서 ChatGPT 인증을 완료해 주세요."
                    : busy || !state
                      ? error || "AI 연결 확인 중…"
                      : gpt
                        ? "선택한 모델에 문제·사진·교과서 발췌문을 보내며 ChatGPT 플랜 사용량이 차감됩니다."
                        : "Claude API 사용료가 발생합니다. 직접 입력한 키는 이 PC의 자격 증명 저장소에 보관합니다."}
            </p>
            {(state?.error || (state && error)) && (
                <p role="alert" className="mt-2 text-red-700">
                    {error || state?.error}
                </p>
            )}
            {state?.models && state.model && !selected && (
                <p role="alert">저장한 모델을 찾을 수 없어요. 모델을 다시 선택해 주세요.</p>
            )}
        </section>
    );
}
