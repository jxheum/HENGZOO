import { cn } from "@/lib/cn";

/**
 * 회색 바탕 위에 놓이는 둥근 카드. 사이트가 하는 말은 전부 여기에 담는다.
 * tone 으로 옅은 색을 입힌다(판정·메모).
 */
type Tone = "white" | "blue" | "red" | "amber" | "grey";

const tones: Record<Tone, string> = {
    white: "bg-paper shadow-card",
    blue: "bg-blue-soft",
    red: "bg-red-soft",
    amber: "bg-amber-soft",
    grey: "bg-wash",
};

export function Card({
    tone = "white",
    className,
    children,
    ...rest
}: React.HTMLAttributes<HTMLDivElement> & { tone?: Tone }) {
    return (
        <div {...rest} className={cn("rounded-xl p-5", tones[tone], className)}>
            {children}
        </div>
    );
}

/** 카드 안의 작은 이름표(알약 모양). */
export function Pill({
    tone = "grey",
    className,
    children,
}: {
    tone?: "grey" | "blue" | "red" | "amber" | "white";
    className?: string;
    children: React.ReactNode;
}) {
    const t = {
        grey: "bg-canvas text-ink-2",
        blue: "bg-blue-soft text-blue-strong",
        red: "bg-red-soft text-red",
        amber: "bg-marker-soft text-amber",
        white: "bg-paper text-ink-2",
    }[tone];
    return (
        <span
            className={cn(
                "inline-flex h-7 items-center gap-1 whitespace-nowrap rounded-full px-2.5 text-[12.5px] font-semibold leading-none",
                t,
                className,
            )}
        >
            {children}
        </span>
    );
}
