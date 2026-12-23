"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { errorText, getBankQuestions, isAbort } from "@/lib/client/api";
import { shortWhen, snippet } from "@/lib/client/format";
import {
    bankQuestionIds,
    removeBankSet,
    useBank,
    useBankMeta,
    useHydrated,
} from "@/lib/client/storage";
import type { BankSet, Exam, ExamQuestion, SimilarCandidate } from "@/lib/types";
import { PdfButtons } from "@/components/analysis/SimilarDialog";
import { Button, ButtonLink, buttonClass } from "@/components/ui/Button";
import { DifficultyDots, RelativeTag, RevisedTag } from "@/components/ui/Marks";
import { Spinner } from "@/components/ui/Spinner";
import { IconBook, IconTrash } from "@/components/ui/icons";

interface Row {
    id: string;
    title: string;
    stem: string;
    difficulty: number | null;
    revised: boolean;
    relative: SimilarCandidate["relative"] | null;
}

/** 내 기출문제은행: 받은 세트(최신순)와 그 안의 문항. */
export function BankScreen() {
    const hydrated = useHydrated();
    const bank = useBank();
    const meta = useBankMeta();
    const [fetched, setFetched] = useState<{ questions: ExamQuestion[]; exams: Exam[] } | null>(null);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [attempt, setAttempt] = useState(0);

    const idsKey = useMemo(() => bankQuestionIds(bank).sort().join(","), [bank]);

    useEffect(() => {
        if (!idsKey) return;
        const ctrl = new AbortController();
        setLoading(true);
        setError(null);
        getBankQuestions(idsKey.split(","), ctrl.signal)
            .then((res) => {
                setFetched(res);
                setLoading(false);
            })
            .catch((err) => {
                if (isAbort(err)) return;
                setError(errorText(err, "문항을 불러오지 못했어요."));
                setLoading(false);
            });
        return () => ctrl.abort();
    }, [idsKey, attempt]);

    const sets = useMemo(
        () => [...bank.sets].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
        [bank],
    );

    function rowsOf(set: BankSet): Row[] {
        return set.questionIds.map((id) => {
            const q = fetched?.questions.find((x) => x.id === id);
            const m = meta[set.id]?.[id];
            const exam = q ? fetched?.exams.find((e) => e.id === q.examId) : undefined;
            return {
                id,
                title: q ? `${exam?.title ?? m?.examTitle ?? q.examId} ${q.number}번` : m ? `${m.examTitle} ${m.number}번` : id,
                stem: q ? (q.revised ?? q.original).stem : (m?.stem ?? ""),
                difficulty: q?.analysis.difficulty ?? m?.difficulty ?? null,
                revised: q ? q.issues.length > 0 : Boolean(m?.revised),
                relative: m?.relative ?? null,
            };
        });
    }

    const total = bankQuestionIds(bank).length;

    return (
        <main className="mx-auto w-full max-w-[1000px] px-5 pb-24 sm:px-8">
            <div className="flex items-end justify-between gap-4 pb-6 pt-8 sm:pt-14">
                <div>
                    <h1 className="text-[30px] font-bold leading-[1.3] tracking-[-0.035em] sm:text-[38px]">
                        내 기출문제은행
                    </h1>
                </div>
                {hydrated && total > 0 && (
                    <p className="flex shrink-0 items-center gap-2 pb-1 text-[15px] font-semibold tabular-nums text-ink-2">
                        {loading && <Spinner size={14} className="text-blue" />}
                        {total}문항
                    </p>
                )}
            </div>

            {!hydrated ? null : sets.length === 0 ? (
                <div className="rounded-2xl bg-paper px-6 py-16 text-center shadow-card">
                    <span
                        aria-hidden
                        className="mx-auto mb-4 grid size-14 place-items-center rounded-full bg-blue-soft text-blue"
                    >
                        <IconBook size={26} />
                    </span>
                    <p className="text-[19px] font-bold tracking-[-0.02em]">받은 기출 없음</p>
                    <ButtonLink href="/" size="lg" className="mt-6">
                        문제 넣기
                    </ButtonLink>
                </div>
            ) : (
                <div className="space-y-4">
                    {error && (
                        <p
                            role="alert"
                            className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-red-soft px-5 py-3.5 text-[14.5px] font-medium text-red"
                        >
                            {error}
                            <Button variant="outline" size="sm" className="bg-paper" onClick={() => setAttempt((n) => n + 1)}>
                                다시 불러오기
                            </Button>
                        </p>
                    )}
                    {sets.map((set) => (
                        <SetBlock key={set.id} set={set} rows={rowsOf(set)} />
                    ))}
                </div>
            )}
        </main>
    );
}

function SetBlock({ set, rows }: { set: BankSet; rows: Row[] }) {
    const [confirming, setConfirming] = useState(false);

    return (
        <section
            aria-label={`${set.fromLabel}에서 받은 기출`}
            className="rounded-2xl bg-paper p-5 shadow-card sm:p-7"
        >
            <header className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3.5 pb-4">
                <div className="min-w-0">
                    <h2 className="truncate text-[18px] font-bold tracking-[-0.02em]">{set.fromLabel}</h2>
                    <p className="mt-0.5 text-[14px] tabular-nums text-ink-3">
                        비슷한 유형 {set.questionIds.length}문항 · {shortWhen(set.createdAt)}
                    </p>
                </div>
                <div className="flex items-center gap-2">
                    <PdfButtons ids={set.questionIds} size="sm" />
                    {confirming ? (
                        <span className="flex items-center gap-1">
                            <Button size="sm" variant="danger" onClick={() => removeBankSet(set.id)}>
                                삭제
                            </Button>
                            <Button size="sm" variant="quiet" onClick={() => setConfirming(false)}>
                                취소
                            </Button>
                        </span>
                    ) : (
                        <button
                            type="button"
                            onClick={() => setConfirming(true)}
                            aria-label="이 세트 삭제"
                            className="press grid size-9 place-items-center rounded-full text-ink-3 hover:bg-canvas hover:text-ink"
                        >
                            <IconTrash size={16} />
                        </button>
                    )}
                </div>
            </header>

            <ul className="-mx-2 list-none p-0">
                {rows.map((row) => (
                    <li key={row.id} className="border-t border-rule first:border-t-0">
                        <Link
                            href={`/analyze?bank=${encodeURIComponent(row.id)}&set=${encodeURIComponent(set.id)}`}
                            className="group grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1.5 rounded-lg px-2 py-4 transition-colors hover:bg-wash sm:grid-cols-[12.5rem_1fr_auto_auto]"
                        >
                            <span className="flex items-center gap-2">
                                <span className="text-[15px] font-bold tabular-nums">{row.title}</span>
                                {row.revised && <RevisedTag />}
                            </span>
                            <span className="order-3 col-span-2 min-w-0 truncate text-[15px] text-ink-2 sm:order-none sm:col-span-1">
                                {snippet(row.stem, 120)}
                            </span>
                            <span className="order-4 flex items-center gap-2.5 sm:order-none">
                                {row.relative && <RelativeTag relative={row.relative} />}
                                {row.difficulty !== null && <DifficultyDots value={row.difficulty} />}
                            </span>
                            <span
                                className={buttonClass(
                                    "soft",
                                    "sm",
                                    "order-2 justify-self-end group-hover:bg-blue group-hover:text-paper sm:order-none",
                                )}
                            >
                                분석
                            </span>
                        </Link>
                    </li>
                ))}
            </ul>
        </section>
    );
}
