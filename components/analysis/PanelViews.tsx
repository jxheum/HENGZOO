"use client";

import { cn } from "@/lib/cn";
import { circled, itemRefs, REASON_LABEL } from "@/lib/client/format";
import type { AnalyzeStage } from "@/lib/client/api";
import type {
    Analysis,
    Judgement,
    MaterialAnalysis,
    Problem,
    RevisionIssue,
} from "@/lib/types";
import { Button } from "@/components/ui/Button";
import { Card, Pill } from "@/components/ui/Card";
import { DifficultyDots, VERDICT_TEXT, VerdictBadge, VerdictMark } from "@/components/ui/Marks";
import { RichText } from "@/components/ui/RichText";
import { Spinner } from "@/components/ui/Spinner";
import { TypeText } from "@/components/ui/TypeText";
import { IconAlert, IconBulb, IconCheck, IconChevron, IconPencil, IconTap } from "@/components/ui/icons";
import { EvidenceList } from "./Evidence";
import type { Selection } from "./selection";

/** 카드 안의 작은 제목. */
function CardTitle({ children, className }: { children: React.ReactNode; className?: string }) {
    return <h3 className={cn("text-[13.5px] font-bold text-ink-3", className)}>{children}</h3>;
}

const HEADLINE = "text-[20px] font-bold leading-[1.45] tracking-[-0.025em] text-ink";
const BODY = "whitespace-pre-line text-[15.5px] leading-[1.75] text-ink";

/** 패널 한가운데에 놓는 안내 카드(빈 상태·진행·오류). */
function CenterCard({ children, ...rest }: React.HTMLAttributes<HTMLDivElement>) {
    return (
        <div className="grid h-full min-h-[260px] place-items-center">
            <Card {...rest} className="w-full max-w-[360px] px-6 py-8 text-center">
                {children}
            </Card>
        </div>
    );
}

function IconCircle({ tone, children }: { tone: "blue" | "red"; children: React.ReactNode }) {
    return (
        <span
            aria-hidden
            className={cn(
                "mx-auto mb-4 grid size-14 place-items-center rounded-full",
                tone === "blue" ? "bg-blue-soft text-blue" : "bg-red-soft text-red-bright",
            )}
        >
            {children}
        </span>
    );
}

// ───────────────────────── 선지·보기 항목 ─────────────────────────

export function JudgementView({
    marker,
    text,
    judgement,
    refs,
    base = 0,
}: {
    /** "③" 또는 "ㄱ" */
    marker: string;
    text: string;
    judgement: Judgement;
    /** 내용이 등장하기 시작하는 지연(ms). 선지가 날아오는 동안 기다린다. */
    base?: number;
    /** 선지가 보기 항목의 조합일 때, 그 항목들로 건너가는 단추. */
    refs?: { label: string; text: string; verdict?: Judgement["verdict"]; onOpen: () => void }[];
}) {
    const v = judgement.verdict;
    // 순서: 판정 표시 → 한 줄 판정(써짐) → 근거 → 해설(써짐) → 추가 설명
    const step = 110;
    const summaryMs = Math.min(650, Array.from(judgement.summary).length * 20);
    const hasRefs = Boolean(refs && refs.length > 0);
    const hasEvidence = judgement.evidence.length > 0;
    const evidenceOrder = hasRefs ? 3 : 2;
    const explainOrder = evidenceOrder + (hasEvidence ? 1 : 0);
    const explainDelay = base + Math.max(summaryMs + 120, explainOrder * step + 260);
    const explainMs = Math.min(1500, Array.from(judgement.explanation).length * 14);
    return (
        <div className="space-y-3" style={{ "--base": `${base}ms` } as React.CSSProperties}>
            {/* 판정 카드: 옳으면 파랑, 틀리면 빨강 */}
            <Card tone={v === "true" ? "blue" : v === "false" ? "red" : "white"}>
                {/* 왼쪽에서 누른 글이 날아와 앉는 자리. 안쪽 p 의 왼쪽 위가 도착점이다. */}
                <div className="rounded-md bg-paper/85 px-3.5 py-2.5">
                    <p data-fly-target className="flex gap-[0.4em] font-serif text-[14.5px] leading-[1.7] text-ink-2">
                        <span className="shrink-0">{marker}</span>
                        <span>
                            <RichText text={text} />
                        </span>
                    </p>
                </div>

                <div className="reveal-pop mt-4 flex items-center gap-2" style={{ "--i": 0 } as React.CSSProperties}>
                    <VerdictBadge verdict={v} size={26} />
                    <span
                        className={cn(
                            "text-[15px] font-bold",
                            v === "true" ? "text-blue-strong" : v === "false" ? "text-red" : "text-ink-3",
                        )}
                    >
                        {VERDICT_TEXT[v]}
                    </span>
                </div>
                <p className={cn(HEADLINE, "mt-2")}>
                    <TypeText text={judgement.summary} delay={base + 140} maxDuration={650} perChar={20} />
                </p>
            </Card>

            {refs && refs.length > 0 && (
                <Card className="reveal p-2" style={{ "--i": 2 } as React.CSSProperties}>
                    <ul className="list-none p-0">
                        {refs.map((r) => (
                            <li key={r.label}>
                                <button
                                    type="button"
                                    onClick={r.onOpen}
                                    className="group flex w-full items-center gap-2 rounded-lg px-3 py-3 text-left transition-colors hover:bg-wash"
                                >
                                    <span className="shrink-0 font-serif text-[15px]">{r.label}.</span>
                                    <span className="min-w-0 flex-1 truncate font-serif text-[14.5px] text-ink-2 group-hover:text-ink">
                                        <RichText text={r.text} />
                                    </span>
                                    {r.verdict && <VerdictMark verdict={r.verdict} size={15} />}
                                    <span className="flex shrink-0 items-center text-[13px] font-semibold text-blue-strong">
                                        근거
                                        <IconChevron size={14} />
                                    </span>
                                </button>
                            </li>
                        ))}
                    </ul>
                </Card>
            )}

            {hasEvidence && (
                <section aria-label="근거" className="reveal" style={{ "--i": evidenceOrder } as React.CSSProperties}>
                    <EvidenceList evidence={judgement.evidence} />
                </section>
            )}

            {judgement.explanation.trim() && (
                <Card className="reveal" style={{ "--i": explainOrder } as React.CSSProperties}>
                    <CardTitle>해설</CardTitle>
                    <p className={cn(BODY, "mt-2")}>
                        <TypeText text={judgement.explanation} delay={explainDelay} maxDuration={1500} perChar={14} />
                    </p>
                </Card>
            )}

            {judgement.extra?.trim() && (
                <Card
                    tone="amber"
                    className="reveal"
                    // 해설이 다 써진 뒤에 올라온다.
                    style={{ animationDelay: `${explainDelay + explainMs + 120}ms` }}
                >
                    <h3 className="flex items-center gap-1.5 text-[13.5px] font-bold text-amber">
                        <IconBulb size={15} />
                        추가 설명
                    </h3>
                    <p className={cn(BODY, "mt-2")}>{judgement.extra}</p>
                </Card>
            )}
        </div>
    );
}

/** 선지 글이 보기 항목 조합뿐이면 그 항목 이름들. */
export function choiceItemRefs(problem: Problem, text: string) {
    const items = problem.materials.flatMap((m) =>
        m.blocks.flatMap((b) =>
            b.kind === "items" ? b.items.map((it) => ({ materialId: m.id, ...it })) : [],
        ),
    );
    const labels = itemRefs(
        text,
        items.map((i) => i.label),
    );
    if (!labels) return null;
    return labels
        .map((l) => items.find((i) => i.label === l))
        .filter((i): i is (typeof items)[number] => Boolean(i));
}

// ───────────────────────── 자료 읽는 법 ─────────────────────────

export function MaterialAnalysisView({ label, analysis }: { label: string; analysis: MaterialAnalysis }) {
    return (
        <div className="space-y-3">
            <Card>
                <Pill tone="blue">{label} 읽는 법</Pill>
                <p className={cn(HEADLINE, "mt-3")}>
                    <TypeText text={analysis.summary} delay={80} maxDuration={650} perChar={20} />
                </p>
                {analysis.points.length > 0 && (
                    <ol className="mt-5 list-none space-y-3.5 p-0">
                        {analysis.points.map((p, i) => (
                            <li
                                key={i}
                                className="reveal flex gap-3 text-[15.5px] leading-[1.7]"
                                style={{ "--i": i, "--base": "520ms" } as React.CSSProperties}
                            >
                                <span className="mt-[2px] grid size-6 shrink-0 place-items-center rounded-full bg-blue-soft text-[12.5px] font-bold tabular-nums leading-none text-blue-strong">
                                    {i + 1}
                                </span>
                                <span>{p}</span>
                            </li>
                        ))}
                    </ol>
                )}
            </Card>
            <EvidenceList evidence={analysis.evidence} />
        </div>
    );
}

// ───────────────────────── 정답 ─────────────────────────

export function AnswerView({ analysis }: { analysis: Analysis }) {
    return (
        <div className="space-y-3">
            <Card>
                <div className="flex items-center gap-3">
                    <span className="grid size-12 shrink-0 place-items-center rounded-full bg-red-bright text-[25px] font-bold leading-none text-paper">
                        <span aria-hidden>{analysis.answer}</span>
                        <span className="sr-only">{circled(analysis.answer)}</span>
                    </span>
                    <span className="text-[20px] font-bold tracking-[-0.025em]">
                        정답 {circled(analysis.answer)}
                    </span>
                </div>
                <p className="mt-3.5 text-[16px] font-medium leading-[1.7] text-ink">{analysis.answerReason}</p>
            </Card>
            <Card>
                <div className="flex items-center justify-between gap-3">
                    <CardTitle>난이도</CardTitle>
                    <span className="flex items-center gap-2.5">
                        <DifficultyDots value={analysis.difficulty} />
                        <span className="text-[14px] font-bold tabular-nums">{analysis.difficulty} / 5</span>
                    </span>
                </div>
                {analysis.difficultyReason && (
                    <p className="mt-2 text-[15.5px] leading-[1.7] text-ink-2">{analysis.difficultyReason}</p>
                )}
            </Card>
        </div>
    );
}

// ───────────────────────── 수정한 곳 ─────────────────────────

export function RevisionView({ issues }: { issues: RevisionIssue[] }) {
    return (
        <div className="space-y-3">
            <Card tone="amber">
                <h3 className="flex items-center gap-1.5 text-[13.5px] font-bold text-amber">
                    <IconPencil size={14} />
                    수정됨
                </h3>
                <p className={cn(HEADLINE, "mt-1.5")}>원본에서 {issues.length}곳을 고쳤어요.</p>
            </Card>
            {issues.map((issue, i) => (
                <Card key={i}>
                    <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[16.5px] font-bold tracking-[-0.02em]">{issue.where}</span>
                        <Pill>{REASON_LABEL[issue.reason]}</Pill>
                    </div>
                    <dl className="mt-3.5 space-y-1.5 text-[15px] leading-[1.65]">
                        <div className="flex gap-3 rounded-md bg-wash px-3.5 py-2.5">
                            <dt className="shrink-0 text-[13px] font-bold leading-[1.9] text-ink-3">원본</dt>
                            <dd className="text-ink-3 line-through decoration-red-bright/70">
                                <RichText text={issue.before} />
                            </dd>
                        </div>
                        <div className="flex gap-3 rounded-md bg-blue-wash px-3.5 py-2.5">
                            <dt className="shrink-0 text-[13px] font-bold leading-[1.9] text-blue-strong">수정</dt>
                            <dd className="font-medium text-ink">
                                <RichText text={issue.after} />
                            </dd>
                        </div>
                    </dl>
                    <p className="mt-3.5 text-[15.5px] leading-[1.7]">{issue.why}</p>
                    {issue.evidence.length > 0 && (
                        <div className="mt-3.5">
                            <EvidenceList evidence={issue.evidence} tone="inset" />
                        </div>
                    )}
                </Card>
            ))}
        </div>
    );
}

// ───────────────────────── 빈 상태·진행·오류 ─────────────────────────

export function EmptyView() {
    return (
        <CenterCard>
            <IconCircle tone="blue">
                <IconTap size={26} />
            </IconCircle>
            <p className="text-[19px] font-bold tracking-[-0.02em]">선지를 선택하세요</p>
        </CenterCard>
    );
}

const STAGE_ORDER: AnalyzeStage["stage"][] = ["read", "search", "analyze", "verify"];
const STAGE_FALLBACK: Record<AnalyzeStage["stage"], string> = {
    read: "문제 읽기",
    search: "교과서·법령에서 찾기",
    analyze: "선지별 근거 분석",
    verify: "인용문 대조",
};

/** 분석이 도는 동안: 네 단계 가운데 어디인지. 이름은 서버가 보낸 것을 쓴다. */
export function ProgressView({ stages }: { stages: AnalyzeStage[] }) {
    const current = stages.length ? stages[stages.length - 1].stage : null;
    const currentIndex = current ? STAGE_ORDER.indexOf(current) : -1;
    return (
        <div className="grid h-full min-h-[260px] place-items-center">
            <Card className="w-full max-w-[360px] px-6 py-7" role="status" aria-live="polite">
                <p className="text-[19px] font-bold tracking-[-0.02em]">분석하고 있어요</p>
                <div className="sweep mt-3.5 h-1 w-full rounded-full" />
                <ol className="mt-6 list-none space-y-3.5 p-0">
                    {STAGE_ORDER.map((id, i) => {
                        const label = stages.find((s) => s.stage === id)?.label || STAGE_FALLBACK[id];
                        const state = i < currentIndex ? "done" : i === currentIndex ? "now" : "todo";
                        return (
                            <li
                                key={id}
                                aria-current={state === "now" ? "step" : undefined}
                                className={cn(
                                    "flex items-center gap-3 text-[15.5px]",
                                    state === "todo" && "text-ink-3",
                                    state === "done" && "text-ink-2",
                                    state === "now" && "font-bold text-ink",
                                )}
                            >
                                <span
                                    className={cn(
                                        "grid size-6 shrink-0 place-items-center rounded-full",
                                        state === "done" && "bg-blue-soft text-blue-strong",
                                        state === "now" && "text-blue",
                                        state === "todo" && "bg-canvas",
                                    )}
                                >
                                    {state === "done" && <IconCheck size={14} />}
                                    {state === "now" && <Spinner size={18} />}
                                </span>
                                {label}
                            </li>
                        );
                    })}
                </ol>
            </Card>
        </div>
    );
}

export function ErrorView({ message, onRetry }: { message: string; onRetry?: () => void }) {
    return (
        <CenterCard role="alert">
            <IconCircle tone="red">
                <IconAlert size={26} />
            </IconCircle>
            <p className="text-[19px] font-bold tracking-[-0.02em]">분석하지 못했어요</p>
            <p className="mt-1.5 text-[15px] leading-[1.6] text-ink-3">{message}</p>
            {onRetry && (
                <Button size="lg" className="mt-6 w-full" onClick={onRetry}>
                    다시 분석
                </Button>
            )}
        </CenterCard>
    );
}

export type { Selection };
