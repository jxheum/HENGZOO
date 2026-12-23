"use client";
import { useState, useEffect } from "react";
import { AppHeader } from "@/components/layout/AppHeader";
import { AISettings } from "@/components/home/AISettings";
import { usePrefs, setPrefs, backupStudy, importStudy } from "@/lib/client/storage";

export default function SettingsPage() {
    const prefs = usePrefs();
    const [mode, setMode] = useState("system");
    useEffect(() => setMode(document.documentElement.dataset.mode || "system"), []);
    const [message, setMessage] = useState("");
    return (
        <>
            <AppHeader current="settings" />
            <main className="desk-main">
                <h1>설정</h1>
                <section className="panel toolbar mt-5 p-5">
                    <h2 className="font-bold">화면 모드</h2>
                    <div className="flex gap-2">
                        {[
                            ["system", "시스템 설정"],
                            ["light", "라이트"],
                            ["dark", "다크"],
                        ].map(([value, label]) => (
                            <button
                                key={value}
                                className="control"
                                aria-pressed={mode === value}
                                onClick={() => {
                                    document.cookie =
                                        "hz-theme=" + value + "; Path=/; SameSite=Strict; Max-Age=31536000";
                                    setMode(value);
                                    window.dispatchEvent(new Event("theme-change"));
                                }}
                            >
                                {label}
                            </button>
                        ))}
                    </div>
                </section>
                <label className="panel toolbar mt-5 p-5 cursor-pointer">
                    <span>
                        <strong className="block">출제 후 선지 자동 분석</strong>
                        <span className="text-sm text-ink-3">
                            완성된 문항부터 최대 4개씩 병렬로 분석합니다. AI 사용량이 추가로 발생합니다.
                        </span>
                    </span>
                    <input
                        type="checkbox"
                        role="switch"
                        aria-label="출제 후 선지 자동 분석"
                        checked={!!prefs.autoAnalyze}
                        onChange={(e) => setPrefs({ autoAnalyze: e.target.checked })}
                        className="size-5 accent-blue"
                    />
                </label>
                <AISettings />
                <section className="panel mt-6 p-6">
                    <h2 className="mb-2 text-lg font-bold">문제 기록 옮기기</h2>
                    <p className="mb-5 text-ink-3">
                        문제, 분석, 기출 목록, 폴더와 즐겨찾기를 JSON으로 저장합니다. PDF와 인증 정보는 포함되지
                        않습니다. 가져올 때 같은 ID의 기존 기록은 유지합니다.
                    </p>
                    <div className="flex flex-wrap gap-3">
                        <button
                            className="control"
                            onClick={() => {
                                const link = document.createElement("a");
                                link.href = URL.createObjectURL(
                                    new Blob([backupStudy()], { type: "application/json" }),
                                );
                                link.download = "문제은행.ZOO-문제기록.json";
                                link.click();
                                setTimeout(() => URL.revokeObjectURL(link.href), 10000);
                            }}
                        >
                            기록 내보내기
                        </button>
                        <label className="control cursor-pointer focus-within:ring-2">
                            기록 가져오기
                            <input
                                type="file"
                                className="sr-only"
                                accept=".json"
                                onChange={async (e) => {
                                    const file = e.target.files?.[0];
                                    e.target.value = "";
                                    if (!file) return;
                                    try {
                                        importStudy(await file.text());
                                        setMessage("기록을 합쳤습니다. 문제은행에서 확인하세요.");
                                    } catch {
                                        setMessage("문제은행.ZOO에서 내보낸 기록 파일을 선택해 주세요.");
                                    }
                                }}
                            />
                        </label>
                    </div>
                    <p role="status" className="mt-3">
                        {message}
                    </p>
                </section>
            </main>
        </>
    );
}
