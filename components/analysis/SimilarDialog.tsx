"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { errorText, getBankPdf, getSimilar, isAbort, saveBlob } from "@/lib/client/api";
import { snippet, todayStamp } from "@/lib/client/format";
import { addBankSet, bankQuestionIds } from "@/lib/client/storage";
import type { BankSet, SimilarCandidate, SimilarResponse } from "@/lib/types";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { DifficultyDots, RelativeTag, RevisedTag } from "@/components/ui/Marks";
import { Spinner } from "@/components/ui/Spinner";
import { Stepper } from "@/components/ui/Stepper";
import { IconChevron, IconDownload } from "@/components/ui/icons";

type Step =
    | { at: "loading" }
    | { at: "error"; message: string }
    | { at: "choose"; found: SimilarResponse }
    | { at: "received"; set: BankSet; picked: SimilarCandidate[] };

/**
 * 비슷한 유형 기출 받기.
 * 몇 문항이 있는지 알려 주고 → 몇 개 받을지 묻고 → 은행에 넣은 뒤 PDF 두 가지를 내준다.
 */
export function SimilarDialog({
    open,
    onClose,
    clusterIds,
    difficulty,
    fromLabel,
    selfId,
}: {
    open: boolean;
    onClose: () => void;
    clusterIds: string[];
    difficulty: number;
    /** 은행 세트에 남길 이름표. */
    fromLabel: string;
    /** 지금 보고 있는 것이 기출이면 그 id (자기 자신은 받지 않는다). */
    selfId?: string;
}) {
    return (
        <Dialog open={open} onClose={onClose} title="비슷한 유형 기출 받기">
            {open && (
                <Flow
                    clusterIds={clusterIds}
                    difficulty={difficulty}
                    fromLabel={fromLabel}
                    selfId={selfId}
                    onClose={onClose}
                />
            )}
        </Dialog>
    );
}

function Flow({
    clusterIds,
    difficulty,
    fromLabel,
    selfId,
    onClose,
}: {
    clusterIds: string[];
    difficulty: number;
    fromLabel: string;
    selfId?: string;
    onClose: () => void;
}) {
    const [step, setStep] = useState<Step>({ at: "loading" });
    const [count, setCount] = useState(1);
    const [attempt, setAttempt] = useState(0);
    const [hadExcluded, setHadExcluded] = useState(false);

    useEffect(() => {
        const ctrl = new AbortController();
        const owned = bankQuestionIds();
        const excludeIds = [...new Set([...owned, ...(selfId ? [selfId] : [])])];
        setHadExcluded(owned.length > 0);
        setStep({ at: "loading" });
        getSimilar({ clusterIds, difficulty, excludeIds }, ctrl.signal)
            .then((found) => {
                // 서버가 total 과 candidates 길이를 다르게 줘도 받을 수 있는 만큼만 고르게 한다.
                const available = Math.min(found.total, found.candidates.length);
                setCount(Math.min(5, Math.max(1, available)));
                setStep({ at: "choose", found: { ...found, total: available } });
            })
            .catch((err) => {
                if (isAbort(err)) return;
                setStep({ at: "error", message: errorText(err, "기출을 찾지 못했어요. 다시 시도해 주세요.") });
            });
        return () => ctrl.abort();
        // clusterIds 는 열려 있는 동안 바뀌지 않는다.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [attempt]);

    if (step.at === "loading") {
        return (
            <div className="flex items-center gap-2.5 px-6 pb-12 pt-4 text-[15.5px] text-ink-2" role="status">
                <Spinner className="text-blue" />
                같은 유형 기출을 찾고 있어요
            </div>
        );
    }

    if (step.at === "error") {
        return (
            <div className="px-6 pb-6 pt-2" role="alert">
                <p className="rounded-lg bg-red-soft px-4 py-3.5 text-[15px] font-medium text-red">{step.message}</p>
                <div className="mt-5 grid grid-cols-2 gap-2">
                    <Button variant="outline" size="lg" onClick={onClose}>
                        닫기
                    </Button>
                    <Button size="lg" onClick={() => setAttempt((n) => n + 1)}>
                        다시 찾기
                    </Button>
                </div>
            </div>
        );
    }

    if (step.at === "choose") {
        const { found } = step;
        if (found.total === 0) {
            return (
                <div className="px-6 pb-6 pt-2">
                    <p className="text-[17px] font-semibold tracking-[-0.02em] text-ink-2">
                        {hadExcluded ? "새로 받을 기출이 없어요." : "같은 유형 기출이 아직 없어요."}
                    </p>
                    <div className={hadExcluded ? "mt-6 grid grid-cols-2 gap-2" : "mt-6 grid"}>
                        {hadExcluded && (
                            <ButtonLink href="/bank" variant="outline" size="lg">
                                은행에서 보기
                            </ButtonLink>
                        )}
                        <Button size="lg" onClick={onClose}>
                            닫기
                        </Button>
                    </div>
                </div>
            );
        }
        const picked = found.candidates.slice(0, count);
        return (
            <div className="px-6 pb-6 pt-1">
                <p className="text-[16px] text-ink-2">
                    같은 유형 기출{" "}
                    <strong className="text-[22px] font-bold tabular-nums text-blue-strong">{found.total}문항</strong>
                </p>
                {found.clusters.length > 0 && (
                    <ul className="mt-4 list-none space-y-2.5 rounded-xl bg-wash px-4 py-3.5">
                        {found.clusters.map((c) => (
                            <li key={c.id} className="flex items-baseline justify-between gap-3 text-[14.5px]">
                                <span className="text-ink-2">{c.title}</span>
                                <span className="shrink-0 font-semibold tabular-nums text-ink">{c.count}문항</span>
                            </li>
                        ))}
                    </ul>
                )}

                <p id="similar-count" className="mb-2.5 mt-7 text-[16px] font-bold">
                    받을 문항 수
                </p>
                <Stepper
                    value={count}
                    min={1}
                    max={found.total}
                    onChange={setCount}
                    label="받을 문항 수"
                    unit="문항"
                />

                <Button
                    size="lg"
                    className="mt-5 w-full"
                    onClick={() => {
                        const set = addBankSet(fromLabel, picked);
                        setStep({ at: "received", set, picked });
                    }}
                >
                    {count}문항 받기
                </Button>
            </div>
        );
    }

    return <Received set={step.set} picked={step.picked} />;
}

function Received({ set, picked }: { set: BankSet; picked: SimilarCandidate[] }) {
    return (
        <div className="px-6 pb-6 pt-1">
            <p className="text-[16px] text-ink-2">
                <strong className="text-[22px] font-bold tabular-nums text-blue-strong">{picked.length}문항</strong>을
                내 기출문제은행에 넣었어요.
            </p>

            <ul className="-mx-2 mt-3 list-none p-0">
                {picked.map((c) => (
                    <li key={c.id}>
                        <Link
                            href={`/analyze?bank=${encodeURIComponent(c.id)}&set=${encodeURIComponent(set.id)}`}
                            className="group flex items-center gap-3 rounded-lg px-2 py-3 transition-colors hover:bg-wash"
                        >
                            <span className="min-w-0 flex-1">
                                <span className="flex flex-wrap items-center gap-1.5">
                                    <span className="mr-0.5 text-[15px] font-bold tabular-nums">
                                        {c.examTitle} {c.number}번
                                    </span>
                                    <RelativeTag relative={c.relative} />
                                    {c.revised && <RevisedTag />}
                                </span>
                                <span className="mt-1 block truncate text-[14px] text-ink-3">{snippet(c.stem, 80)}</span>
                            </span>
                            <DifficultyDots value={c.difficulty} className="shrink-0" />
                            <IconChevron size={16} className="shrink-0 text-ink-4 group-hover:text-blue" />
                        </Link>
                    </li>
                ))}
            </ul>

            <PdfButtons ids={set.questionIds} className="mt-4" stretch />

            <ButtonLink href="/bank" size="lg" className="mt-2 w-full">
                은행에서 보기
            </ButtonLink>
        </div>
    );
}

/** 원본 PDF / 수정본 PDF 내려받기 단추 한 쌍. 은행 화면에서도 쓴다. */
export function PdfButtons({
    ids,
    className,
    stretch,
    size = "md",
}: {
    ids: string[];
    className?: string;
    stretch?: boolean;
    size?: "sm" | "md";
}) {
    const [busy, setBusy] = useState<"original" | "revised" | null>(null);
    const [error, setError] = useState<string | null>(null);

    async function download(variant: "original" | "revised") {
        setBusy(variant);
        setError(null);
        try {
            const blob = await getBankPdf(ids, variant);
            saveBlob(blob, `문제은행.ZOO-기출-${variant === "original" ? "원본" : "수정본"}-${todayStamp()}.pdf`);
        } catch (err) {
            setError(errorText(err, "PDF를 만들지 못했어요. 다시 시도해 주세요."));
        } finally {
            setBusy(null);
        }
    }

    return (
        <div className={className}>
            <div className={stretch ? "grid grid-cols-2 gap-2" : "flex gap-2"}>
                {(["original", "revised"] as const).map((variant) => (
                    <Button
                        key={variant}
                        variant="outline"
                        size={stretch ? "lg" : size}
                        busy={busy === variant}
                        disabled={busy !== null || ids.length === 0}
                        onClick={() => download(variant)}
                    >
                        {busy !== variant && <IconDownload size={15} />}
                        {variant === "original" ? "원본 PDF" : "수정본 PDF"}
                    </Button>
                ))}
            </div>
            {error && (
                <p role="alert" className="mt-2 text-[13.5px] font-medium text-red">
                    {error}
                </p>
            )}
        </div>
    );
}
