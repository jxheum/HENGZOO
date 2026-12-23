import { cn } from "@/lib/cn";
import type { Difficulty as DifficultyValue, Judgement, SimilarCandidate } from "@/lib/types";

/** 진술이 옳은지 틀린지: 파란 ○, 빨간 ✕. (정답 표시가 아니다) */
export function VerdictMark({
    verdict,
    size = 16,
    className,
}: {
    verdict: Judgement["verdict"];
    size?: number;
    className?: string;
}) {
    if (verdict === "na") return null;
    const isTrue = verdict === "true";
    return (
        <svg
            width={size}
            height={size}
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            role="img"
            aria-label={isTrue ? "옳은 진술" : "틀린 진술"}
            className={cn("shrink-0", isTrue ? "text-blue" : "text-red-bright", className)}
        >
            {isTrue ? <circle cx="8" cy="8" r="5.25" /> : <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" />}
        </svg>
    );
}

/** 판정 카드에 쓰는 둥근 아이콘: 색 채운 동그라미 안의 흰 ○ / ✕ / –. */
export function VerdictBadge({ verdict, size = 28 }: { verdict: Judgement["verdict"]; size?: number }) {
    const bg = verdict === "true" ? "bg-blue" : verdict === "false" ? "bg-red-bright" : "bg-ink-4";
    return (
        <span
            aria-hidden
            className={cn("grid shrink-0 place-items-center rounded-full text-paper", bg)}
            style={{ width: size, height: size }}
        >
            <svg
                width={size * 0.56}
                height={size * 0.56}
                viewBox="0 0 16 16"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.6"
                strokeLinecap="round"
            >
                {verdict === "true" ? (
                    <circle cx="8" cy="8" r="5" />
                ) : verdict === "false" ? (
                    <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" />
                ) : (
                    <path d="M3.5 8h9" />
                )}
            </svg>
        </span>
    );
}

export const VERDICT_TEXT: Record<Judgement["verdict"], string> = {
    true: "옳은 진술",
    false: "틀린 진술",
    na: "판단 대상 아님",
};

/** 난이도 1~5 를 점 다섯 개로 조용히. */
export function DifficultyDots({ value, className }: { value: DifficultyValue | number; className?: string }) {
    return (
        <span
            role="img"
            aria-label={`난이도 ${value} / 5`}
            title={`난이도 ${value} / 5`}
            className={cn("inline-flex items-center gap-[3px]", className)}
        >
            {[1, 2, 3, 4, 5].map((n) => (
                <span
                    key={n}
                    className={cn("size-[6px] rounded-full", n <= value ? "bg-ink-3" : "bg-rule-2")}
                />
            ))}
        </span>
    );
}

const pill =
    "inline-flex h-6 items-center whitespace-nowrap rounded-full px-2 text-[12px] font-semibold leading-none";

/** "수정됨" 표시. 누를 수 있으면 button 으로 쓴다. */
export function RevisedTag({
    onClick,
    pressed,
    className,
}: {
    onClick?: () => void;
    pressed?: boolean;
    className?: string;
}) {
    const cls = cn(
        pill,
        "bg-marker-soft text-amber",
        onClick && "press hover:bg-marker",
        pressed && "bg-marker",
        className,
    );
    return onClick ? (
        <button type="button" onClick={onClick} aria-pressed={pressed} className={cls}>
            수정됨
        </button>
    ) : (
        <span className={cls}>수정됨</span>
    );
}

/** 기준 문제 대비 난이도: 더 쉬움(파랑) / 비슷(회색) / 더 어려움(빨강). */
export function RelativeTag({
    relative,
    className,
}: {
    relative: SimilarCandidate["relative"];
    className?: string;
}) {
    const map = {
        easier: ["더 쉬움", "bg-blue-soft text-blue-strong"],
        same: ["비슷", "bg-canvas text-ink-2"],
        harder: ["더 어려움", "bg-red-soft text-red"],
    } as const;
    const [text, tone] = map[relative];
    return <span className={cn(pill, tone, className)}>{text}</span>;
}
