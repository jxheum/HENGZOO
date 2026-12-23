"use client";
import { useState } from "react";
import { AppHeader } from "@/components/layout/AppHeader";
import { AISettings } from "@/components/home/AISettings";
import { backupStudy, importStudy } from "@/lib/client/storage";

export default function SettingsPage() {
    const [message, setMessage] = useState("");
    return (
        <>
            <AppHeader current="settings" />
            <main className="desk-main">
                <h1>설정</h1>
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
                                link.download = "행ZOO-문제기록.json";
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
                                        setMessage("행ZOO에서 내보낸 기록 파일을 선택해 주세요.");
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
