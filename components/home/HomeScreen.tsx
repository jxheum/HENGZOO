"use client";

import Link from "next/link";
import { SlidersHorizontal, Images, PenLine } from "lucide-react";
import { useState } from "react";
import { cn } from "@/lib/cn";
import { setPrefs, useHydrated, usePrefs, type Prefs } from "@/lib/client/storage";
import { AppHeader } from "@/components/layout/AppHeader";
import { ElectiveFlow } from "./ElectiveFlow";
import {ReferencePicker} from "./ReferencePicker";
import { GenerateForm } from "./GenerateForm";
import { PhotoDrop } from "./PhotoDrop";
import { RecentProblems } from "./RecentProblems";

type Mode = Prefs["mode"];

const MODES: { id: Mode; label: string }[] = [
    { id: "career", label: "성공적인 직업생활" },
    { id: "elective", label: "선택과목" },
];

/**
 * 시작 화면. 맨 위에서 과목을 고른다.
 *   성공적인 직업생활: 사진 올리기 / 문제 만들기 / 기출문제은행
 *   선택과목: 교과서를 올려서 그 책으로 문제를 만들고 분석한다
 * 마지막으로 고른 쪽을 기억한다. 주소의 ?subject=elective 가 있으면 그쪽을 먼저 연다.
 */
export function HomeScreen({ initialMode, demo }: { initialMode?: Mode; demo?: string }) {
    const [references,setReferences]=useState<string[]>();
    const hydrated = useHydrated();
    const prefs = usePrefs();
    const [picked, setPicked] = useState<Mode | null>(initialMode ?? null);
    const mode: Mode = picked ?? prefs.mode;
    const ready = hydrated || Boolean(initialMode);

    // 선택과목은 세 단이라 조금 더 넓게 쓴다.
    const width = ready && mode === "elective" ? "max-w-[1320px]" : "max-w-[1000px]";

    return (
        <>
            <AppHeader current="home" widthClass={width} />
            <main className={cn("mx-auto w-full px-5 pb-24 sm:px-8", width)}>
                <div className={cn("pb-6", ready && mode === "elective" ? "pt-5 sm:pt-7" : "pt-7 sm:pt-11")}>
                    <div className="toolbar mb-6">
                        <h1>{mode === "elective" && ready ? "교과서로 문제 만들기" : "문제 만들기"}</h1>
                        <Link href="/settings" className="control">
                            <SlidersHorizontal size={16} /> AI 연결 및 모델
                        </Link>
                    </div>
                    <div
                        role="group"
                        aria-label="과목"
                        className="inline-flex rounded-full bg-paper p-1 text-[14.5px] font-semibold shadow-card"
                    >
                        {MODES.map((m) => (
                            <button
                                key={m.id}
                                type="button"
                                aria-pressed={ready && mode === m.id}
                                onClick={() => {
                                    setPicked(m.id);
                                    setPrefs({ mode: m.id });
                                }}
                                className={cn(
                                    "press h-10 rounded-full px-4",
                                    ready && mode === m.id ? "bg-blue text-paper" : "text-ink-3 hover:text-ink",
                                )}
                            >
                                {m.label}
                            </button>
                        ))}
                    </div>
                </div>

                {!ready ? null : mode === "elective" ? (
                    <ElectiveFlow demo={demo} />
                ) : (
                    <>
                        <ReferencePicker value={references} onChange={setReferences}/>
                        <div className="grid gap-4 split:grid-cols-2">
                            <section
                                aria-labelledby="h-photo"
                                className="rounded-2xl bg-paper p-6 shadow-card sm:p-7"
                            >
                                <h2 id="h-photo" className="mb-5 text-[20px] font-bold tracking-[-0.025em]">
                                    <Images size={20} className="mr-2 inline text-blue" />
                                    사진으로 올리기
                                </h2>
                                <PhotoDrop references={references} />
                            </section>
                            <section
                                aria-labelledby="h-generate"
                                className="rounded-2xl bg-paper p-6 shadow-card sm:p-7"
                            >
                                <h2 id="h-generate" className="mb-5 text-[20px] font-bold tracking-[-0.025em]">
                                    <PenLine size={20} className="mr-2 inline text-blue" />
                                    단원으로 만들기
                                </h2>
                                <GenerateForm references={references} />
                            </section>
                        </div>
                    </>
                )}

                {ready && <RecentProblems />}
            </main>
        </>
    );
}
