"use client";
import { useParams } from "next/navigation";
import Link from "next/link";
import { useEffect, useState } from "react";
import { downloadExam, errorText } from "@/lib/client/api";
import { AppHeader } from "@/components/layout/AppHeader";
import { AnalysisPicker } from "@/components/analysis/AnalysisPicker";
import { LiveSheet } from "@/components/problem/LiveSheet";
import { ProblemSheet } from "@/components/problem/ProblemSheet";
import { useBatch, type Slot } from "@/lib/client/batches";
import { setCurrentProblem, useProblems, useSets, useHydrated } from "@/lib/client/storage";
import { ChevronLeft, ChevronRight } from "lucide-react";

export default function Results() {
    const { id } = useParams<{ id: string }>();
    return <ResultSet key={id} id={id} />;
}
function ResultSet({ id }: { id: string }) {
    const job = useBatch(id);
    const set = useSets().sets.find((s) => s.id === id);
    const { items } = useProblems();
    const hydrated = useHydrated();
    const [selected, select] = useState<number | null>(null);
    const slots: Slot[] =
        job?.slots ??
        (set?.problemIds ?? []).map((key) => ({
            title: set?.subject ?? "",
            stage: "완료",
            problem: set?.examQuestions?.[key] ?? items.find((i) => i.id === key)?.problem,
            error: "삭제된 문제입니다.",
        }));
    const [saving, setSaving] = useState("");
    const [notice, setNotice] = useState("");
    async function download(format: "docx" | "pdf") {
        setSaving(format);
        setNotice("");
        try {
            const fallback = await downloadExam(id, job?.title || set?.rangeLabel || "모의고사", problems, format);
            if (fallback) setNotice("AI 문구를 생성하지 못해 기본 필적 확인 문구를 사용했어요.");
        } catch (error) {
            setNotice(errorText(error));
        } finally {
            setSaving("");
        }
    }
    const problems = slots.flatMap(s => s.problem ? [items.find(i => i.id === s.problem?.id)?.problem ?? s.problem] : []);
    const complete = problems.length;
    const totalPoints = problems.every(p => p.points != null)
        ? problems.reduce((sum, p) => sum + (p.points ?? 0), 0)
        : null;
    const page =
        selected ??
        (job?.offset || null) ??
        (slots[0]?.problem || slots[0]?.draft
            ? 0
            : Math.max(
                  0,
                  slots.findIndex((s) => s.problem),
              ));
    const slot = slots[page];
    useEffect(() => {
        if (selected === null && slot?.problem) select(page);
    }, [page, selected, slot?.problem]);
    const saved = items.find((i) => i.id === slot?.problem?.id);
    const problem = saved?.problem ?? slot?.problem;
    return (
        <>
            <AppHeader current="history" />
            <main className="desk-main results">
                <div className="toolbar">
                    <h1>{set?.practice ? "나의 시험지" : job?.running ? "문제 만드는 중" : "출제 결과"}</h1>
                    {job?.running ? (
                        <button className="control" onClick={() => job.controller.abort()}>
                            출제 취소
                        </button>
                    ) : (
                        <Link className="control" href="/history">
                            라이브러리
                        </Link>
                    )}
                </div>
                <div className="toolbar my-4 text-ink-3">
                    <span>{job?.title ?? set?.rangeLabel}</span>
                    <span aria-live="polite">
                        {complete} / {slots.length}문항 완료
                    </span>
                </div>
                {!job?.running && complete > 0 && (
                    <section className="panel mb-4 p-4" aria-label="시험지 다운로드">
                        <div className="toolbar flex-wrap gap-3">
                            <span>
                                시험지 다운로드 · {complete}문항
                                {totalPoints != null && ` · 총 ${totalPoints}점`}
                                {complete < slots.length && " (완료된 문항만)"}
                            </span>
                            <div className="flex gap-2">
                                {(["docx", "pdf"] as const).map(format => (
                                    <button className="control" key={format} disabled={!!saving} onClick={() => download(format)}>
                                        {format.toUpperCase()}{saving === format && " 만드는 중…"}
                                    </button>
                                ))}
                            </div>
                        </div>
                        {notice && <p className="mt-2 text-sm" role="status">{notice}</p>}
                    </section>
                )}
                <section className="panel p-6 sm:p-9">
                    {problem ? (
                        <div className="mx-auto max-w-[640px]" key={problem.id}>
                            <ProblemSheet problem={problem} number={page + 1} />
                            <div className="toolbar mt-7 border-t border-rule pt-5">
                                {problem.answer && (
                                    <details>
                                        <summary className="cursor-pointer">정답 확인</summary>
                                        {problem.answer}번
                                    </details>
                                )}
                                {problem.source.type === "kice" ? (
                                    <Link
                                        className="control primary"
                                        href={
                                            "/analyze?bank=" + encodeURIComponent(set!.problemIds[page].slice(2))
                                        }
                                    >
                                        기출 분석 보기
                                    </Link>
                                ) : saved?.analysis ? (
                                    <Link
                                        className="control primary"
                                        href="/analyze"
                                        onClick={() => setCurrentProblem(problem.id)}
                                    >
                                        저장된 분석 보기
                                    </Link>
                                ) : null}
                            </div>
                        </div>
                    ) : slot?.error ? (
                        <div className="empty-view" role="alert">
                            <strong>{slot.title}</strong>
                            {slot.error}
                            <Link className="control" href="/">
                                다시 만들기
                            </Link>
                        </div>
                    ) : slot?.draft ? (
                        <LiveSheet problem={slot.draft} number={page + 1} stage={slot.stage} />
                    ) : slot ? (
                        <div className="empty-view" role="status">
                            <div className="wave" aria-hidden>
                                {Array.from({ length: 23 }, (_, i) => (
                                    <i key={i} style={{ animationDelay: -i * 0.09 + "s" }} />
                                ))}
                            </div>
                            <strong className="text-lg text-ink">
                                {page + 1}번 · {slot.title}
                            </strong>
                            {slot.stage}
                        </div>
                    ) : (
                        <p>{hydrated ? "저장된 문제를 찾지 못했어요." : "불러오는 중…"}</p>
                    )}
                </section>
                {complete > 0 && <AnalysisPicker slots={slots} running={!!job?.running} />}
                {slots.length > 1 && (
                    <nav className="pagination panel" aria-label="문제 페이지">
                        <button disabled={page === 0} aria-label="이전 문제" onClick={() => select(page - 1)}>
                            <ChevronLeft size={16} />
                        </button>
                        {slots.map((s, i) => (
                            <button
                                key={i}
                                aria-current={i === page ? "page" : undefined}
                                title={s.title + " · " + (s.problem ? "완료" : (s.error ?? s.stage))}
                                className={s.problem ? "ready" : s.error ? "failed" : "waiting"}
                                onClick={() => select(i)}
                            >
                                {i + 1}
                            </button>
                        ))}
                        <button
                            disabled={page === slots.length - 1}
                            aria-label="다음 문제"
                            onClick={() => select(page + 1)}
                        >
                            <ChevronRight size={16} />
                        </button>
                    </nav>
                )}
            </main>
        </>
    );
}
