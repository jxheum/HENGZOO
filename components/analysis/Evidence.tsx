"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { dotDate, lawArticleLabel, textbookLabel, textbookLabelParts } from "@/lib/client/format";
import { measureLines } from "@/lib/client/lineBoxes";
import type { BBox, Evidence, LawEvidence, TextbookEvidence } from "@/lib/types";
import { Dialog } from "@/components/ui/Dialog";
import { IconBook, IconExpand, IconScale } from "@/components/ui/icons";

/** 쪽 이미지의 기본 비율 (가로/세로). 실제 크기는 이미지가 뜨면 다시 잰다. */
const PAGE_RATIO = 1500 / 1954;

function pct(n: number) {
    return `${(n * 100).toFixed(3)}%`;
}

/** 쪽 위에 긋는 형광펜 한 줄: 글자 위아래로 살짝 넉넉하게. */
function markerStyle(line: BBox): React.CSSProperties {
    const mx = 0.005;
    const my = 0.0035;
    return {
        left: pct(line[0] - mx),
        top: pct(line[1] - my),
        width: pct(line[2] - line[0] + mx * 2),
        height: pct(line[3] - line[1] + my * 2),
    };
}

/** 형광펜을 그을 줄들. 글자 자리를 못 재면 저장된 영역 하나, 줄 위치를 모르는 책이면 없음. */
function markLines(img: HTMLImageElement, e: TextbookEvidence): BBox[] {
    if (e.pageOnly) return [];
    return measureLines(img, e.bbox, e.lineEnd - e.lineStart + 1) ?? [e.bbox];
}

/**
 * 근거 한 덩어리를 어디에 놓는지.
 * card  회색 바탕 위: 흰 카드.
 * inset 흰 카드 안: 옅은 회색 칸.
 */
export type EvidenceTone = "card" | "inset";

function wrapClass(tone: EvidenceTone) {
    return tone === "card" ? "rounded-xl bg-paper p-4 shadow-card sm:p-5" : "rounded-lg bg-wash p-3.5";
}

// ───────────────────────── 교과서 ─────────────────────────

/** 교과서 근거: 근거 문장은 글자로, 그 문장이 있는 쪽은 자르지 않고 작게. 누르면 쪽 전체가 열린다. */
export function TextbookQuote({ evidence, tone = "card" }: { evidence: TextbookEvidence; tone?: EvidenceTone }) {
    const [marks, setMarks] = useState<BBox[]>([]);
    const [failed, setFailed] = useState(false);
    const [open, setOpen] = useState(false);
    const { title, where } = textbookLabelParts(evidence);

    return (
        <figure className={cn(wrapClass(tone), "flex items-start gap-4 sm:gap-5")}>
            {!failed && (
                <button
                    type="button"
                    onClick={() => setOpen(true)}
                    // 키보드로는 옆의 "쪽 전체" 버튼을 쓴다. 같은 일을 하는 버튼에 두 번 멈추지 않게 한다.
                    tabIndex={-1}
                    aria-label={`${title} ${where} 쪽 전체 보기`}
                    className="press relative isolate block w-[84px] shrink-0 overflow-hidden rounded-[4px] bg-paper shadow-[0_0_0_1px_var(--color-rule),0_4px_14px_rgba(25,31,40,0.10)] outline-none sm:w-[116px]"
                >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                        src={evidence.image}
                        alt=""
                        draggable={false}
                        onLoad={(e) => setMarks(markLines(e.currentTarget, evidence))}
                        onError={() => setFailed(true)}
                        className="block w-full select-none"
                        style={{ aspectRatio: `auto ${PAGE_RATIO}` }}
                    />
                    {marks.map((line, i) => (
                        <span key={i} aria-hidden className="marker-ink absolute rounded-[1px]" style={markerStyle(line)} />
                    ))}
                </button>
            )}

            <div className="min-w-0 flex-1">
                <figcaption className="flex items-start justify-between gap-3">
                    <span className="flex min-w-0 flex-wrap items-baseline gap-x-2 pt-1 text-[14px] leading-snug">
                        <span className="font-bold text-ink">{title}</span>
                        <span className="tabular-nums text-ink-3">{where}</span>
                    </span>
                    {!failed && (
                        <button
                            type="button"
                            onClick={() => setOpen(true)}
                            className="press -mr-2 inline-flex h-7 shrink-0 items-center gap-1 rounded-full px-2 text-[13px] font-semibold text-blue-strong hover:bg-blue-soft"
                        >
                            <IconExpand size={13} />쪽 전체
                        </button>
                    )}
                </figcaption>
                <blockquote className="mt-2 font-serif text-[16px] leading-[1.95] text-ink sm:text-[17px]">
                    <span className="marker-text">{evidence.quote.replace(/ \| /g, " · ")}</span>
                </blockquote>
            </div>

            <PageViewer evidence={evidence} open={open} onClose={() => setOpen(false)} />
        </figure>
    );
}

/** 교과서 한 쪽 전체. 근거 영역에 형광펜을 치고 그 자리로 스크롤한다. */
export function PageViewer({
    evidence,
    open,
    onClose,
}: {
    evidence: TextbookEvidence;
    open: boolean;
    onClose: () => void;
}) {
    const markRef = useRef<HTMLSpanElement>(null);
    const [loaded, setLoaded] = useState(false);
    const [marks, setMarks] = useState<BBox[]>([]);

    useEffect(() => {
        if (open && loaded) markRef.current?.scrollIntoView({ block: "center" });
    }, [open, loaded]);

    return (
        <Dialog open={open} onClose={onClose} title={textbookLabel(evidence)} wide>
            <div className="relative mx-auto mt-2 max-w-[860px] border-t border-rule">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                    src={evidence.image}
                    alt={`${evidence.bookTitle ?? "교과서"} ${evidence.printedPage}쪽`}
                    onLoad={(e) => {
                        setMarks(markLines(e.currentTarget, evidence));
                        setLoaded(true);
                    }}
                    className="block w-full"
                    style={{ aspectRatio: `auto ${PAGE_RATIO}` }}
                />
                {marks.map((line, i) => (
                    <span
                        key={i}
                        ref={i === 0 ? markRef : undefined}
                        aria-hidden
                        className="marker-ink absolute"
                        style={markerStyle(line)}
                    />
                ))}
            </div>
        </Dialog>
    );
}

// ───────────────────────── 법령 ─────────────────────────

/** 조문 카드: 법 이름(알약) · 제N조(제목) 항/호 · 원문 · 시행일 */
export function LawCard({
    evidence,
    tone = "card",
    compact,
}: {
    evidence: LawEvidence;
    tone?: EvidenceTone;
    /** 왼쪽 개념 설명처럼 좁은 자리. */
    compact?: boolean;
}) {
    return (
        <figure className={cn(wrapClass(tone), compact && "p-3")}>
            <figcaption>
                <span
                    className={cn(
                        "inline-flex min-h-7 items-center gap-1 rounded-[14px] px-2.5 py-1 text-[12.5px] font-semibold leading-snug",
                        tone === "card" ? "bg-blue-soft text-blue-strong" : "bg-paper text-blue-strong",
                    )}
                >
                    <IconScale size={13} className="shrink-0" />
                    {evidence.lawName}
                </span>
                <div
                    className={cn(
                        "mt-2 font-bold tracking-[-0.02em] text-ink",
                        compact ? "text-[14.5px]" : "text-[16.5px]",
                    )}
                >
                    {lawArticleLabel(evidence)}
                </div>
            </figcaption>
            <blockquote
                className={cn(
                    "mt-2.5 whitespace-pre-line rounded-md leading-[1.75] text-ink",
                    tone === "card" ? "bg-wash" : "bg-paper",
                    compact ? "px-3 py-2.5 text-[14px]" : "px-4 py-3.5 text-[15px]",
                )}
            >
                {evidence.quote}
            </blockquote>
            <p className="mt-2 text-right text-[12.5px] tabular-nums text-ink-3">
                시행 {dotDate(evidence.effectiveDate)}
            </p>
        </figure>
    );
}

// ───────────────────────── 묶음 ─────────────────────────

export function EvidenceList({ evidence, tone = "card" }: { evidence: Evidence[]; tone?: EvidenceTone }) {
    if (evidence.length === 0) return null;
    return (
        <div className={tone === "card" ? "space-y-3" : "space-y-2.5"}>
            {evidence.map((e, i) =>
                e.type === "textbook" ? (
                    <TextbookQuote key={`${i}-${e.pdfPage}-${e.lineStart}-${e.lineEnd}`} evidence={e} tone={tone} />
                ) : (
                    <LawCard key={`${i}-${e.lawId}-${e.article}-${e.clause ?? ""}`} evidence={e} tone={tone} />
                ),
            )}
        </div>
    );
}

/** 왼쪽 개념 설명에 붙는 작은 출처 표시. 교과서는 누르면 쪽 전체, 법령은 조문 카드. */
export function EvidenceSources({ evidence }: { evidence: Evidence[] }) {
    const [page, setPage] = useState<TextbookEvidence | null>(null);
    const textbook = evidence.filter((e): e is TextbookEvidence => e.type === "textbook");
    const laws = evidence.filter((e): e is LawEvidence => e.type === "law");
    if (evidence.length === 0) return null;
    return (
        <div className="mt-2.5 space-y-2">
            {textbook.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                    {textbook.map((e, i) => (
                        <button
                            key={i}
                            type="button"
                            onClick={() => setPage(e)}
                            className="press inline-flex h-7 items-center gap-1 rounded-full bg-canvas px-2.5 text-[12.5px] font-semibold text-ink-2 hover:bg-blue-soft hover:text-blue-strong"
                        >
                            <IconBook size={13} />
                            {textbookLabel(e)}
                        </button>
                    ))}
                </div>
            )}
            {laws.map((e, i) => (
                <LawCard key={i} evidence={e} tone="inset" compact />
            ))}
            {page && <PageViewer evidence={page} open onClose={() => setPage(null)} />}
        </div>
    );
}
