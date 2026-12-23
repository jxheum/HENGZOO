"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useState } from "react";
import { errorText, generateProblem, getToc, isAbort } from "@/lib/client/api";
import { putCurrentProblem } from "@/lib/client/storage";
import type { TocUnit } from "@/lib/types";
import { Button } from "@/components/ui/Button";
import { IconChevron } from "@/components/ui/icons";

type Toc = { status: "loading" } | { status: "error"; message: string } | { status: "ready"; units: TocUnit[] };

/** 단원(대단원 → 중단원, 둘 다 선택 사항)을 골라 문제를 생성한다. */
export function GenerateForm() {
    const router = useRouter();
    const [toc, setToc] = useState<Toc>({ status: "loading" });
    const [attempt, setAttempt] = useState(0);
    const [major, setMajor] = useState("");
    const [minor, setMinor] = useState("");
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        const ctrl = new AbortController();
        getToc(ctrl.signal)
            .then((units) => setToc({ status: "ready", units }))
            .catch((err) => {
                if (isAbort(err)) return;
                setToc({ status: "error", message: errorText(err, "단원 목록을 불러오지 못했어요.") });
            });
        return () => ctrl.abort();
    }, [attempt]);

    const units = toc.status === "ready" ? toc.units : [];
    const majors = units.filter((u) => u.level === 1);
    const minors = units.filter((u) => u.level === 2 && u.parentId === major);

    async function generate() {
        setBusy(true);
        setError(null);
        try {
            const problem = await generateProblem({ unitId: minor || major || undefined });
            putCurrentProblem(problem);
            router.push("/analyze");
        } catch (err) {
            setError(errorText(err, "문제를 만들지 못했어요. 다시 시도해 주세요."));
            setBusy(false);
        }
    }

    return (
        <form
            onSubmit={(e) => {
                e.preventDefault();
                if (!busy) void generate();
            }}
        >
            <div className="space-y-3">
                <UnitSelect
                    label="대단원"
                    value={major}
                    onChange={(v) => {
                        setMajor(v);
                        setMinor("");
                    }}
                    disabled={busy || toc.status !== "ready"}
                    placeholder={toc.status === "loading" ? "불러오는 중" : "전체 단원"}
                    options={majors}
                />
                <UnitSelect
                    label="중단원"
                    value={minor}
                    onChange={setMinor}
                    disabled={busy || !major || minors.length === 0}
                    placeholder={major ? "대단원 전체" : "전체"}
                    options={minors}
                />
            </div>

            {toc.status === "error" && (
                <p className="mt-3 text-[13.5px] text-ink-3" role="status">
                    {toc.message}{" "}
                    <button
                        type="button"
                        className="rounded-xs font-semibold text-blue-strong underline underline-offset-2"
                        onClick={() => {
                            setToc({ status: "loading" });
                            setAttempt((n) => n + 1);
                        }}
                    >
                        다시 불러오기
                    </button>
                </p>
            )}

            <Button type="submit" size="lg" busy={busy} className="mt-5 w-full">
                {busy ? "만들고 있어요" : "문제 만들기"}
            </Button>
            {error && (
                <p role="alert" className="mt-3 rounded-md bg-red-soft px-3.5 py-2.5 text-[14px] font-medium text-red">
                    {error}
                </p>
            )}
        </form>
    );
}

function UnitSelect({
    label,
    value,
    onChange,
    disabled,
    placeholder,
    options,
}: {
    label: string;
    value: string;
    onChange: (v: string) => void;
    disabled: boolean;
    placeholder: string;
    options: TocUnit[];
}) {
    const id = useId();
    return (
        <div>
            <label htmlFor={id} className="mb-1.5 block text-[13.5px] font-semibold text-ink-2">
                {label}
            </label>
            <div className="relative">
                <select
                    id={id}
                    value={value}
                    disabled={disabled}
                    onChange={(e) => onChange(e.target.value)}
                    className="h-[52px] w-full cursor-pointer appearance-none truncate rounded-lg border border-transparent bg-canvas pl-4 pr-10 text-[16px] font-medium transition-colors hover:bg-rule focus-visible:border-blue focus-visible:bg-paper disabled:cursor-default disabled:text-ink-4 disabled:hover:bg-canvas"
                >
                    <option value="">{placeholder}</option>
                    {options.map((u) => (
                        <option key={u.id} value={u.id}>
                            {u.title}
                        </option>
                    ))}
                </select>
                <IconChevron
                    dir="down"
                    size={16}
                    className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-ink-3"
                />
            </div>
        </div>
    );
}
