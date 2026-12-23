import Link from "next/link";
import { cn } from "@/lib/cn";
import { Spinner } from "./Spinner";

/**
 * solid   파란 주 단추. 화면에서 가장 중요한 행동 하나.
 * soft    옅은 파랑. 주 단추 옆의 보조 행동.
 * outline 회색 채움(이름은 예전 그대로). 덜 중요한 행동, 내려받기.
 * quiet   글자만. 취소·닫기.
 * danger  빨강. 삭제 확인.
 */
type Variant = "solid" | "soft" | "outline" | "quiet" | "danger";
type Size = "sm" | "md" | "lg";

const base =
    "press inline-flex items-center justify-center gap-1.5 whitespace-nowrap font-semibold select-none disabled:opacity-45";
const variants: Record<Variant, string> = {
    solid: "bg-blue text-paper hover:bg-blue-strong",
    soft: "bg-blue-soft text-blue-strong hover:bg-[#d9eaff]",
    outline: "bg-canvas text-ink-2 hover:bg-rule hover:text-ink",
    quiet: "text-ink-3 hover:bg-canvas hover:text-ink",
    danger: "bg-red text-paper hover:bg-[#b81a28]",
};
const sizes: Record<Size, string> = {
    sm: "h-9 rounded-sm px-3 text-[13.5px]",
    md: "h-11 rounded-md px-4 text-[15px]",
    lg: "h-[52px] rounded-lg px-6 text-[16px]",
};

export function buttonClass(variant: Variant = "solid", size: Size = "md", className?: string) {
    return cn(base, variants[variant], sizes[size], className);
}

type ButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
    variant?: Variant;
    size?: Size;
    /** 진행 중이면 돌아가는 표시를 붙이고 누를 수 없게 한다. */
    busy?: boolean;
};

export function Button({ variant, size, busy, className, children, disabled, ...rest }: ButtonProps) {
    return (
        <button
            type="button"
            {...rest}
            disabled={disabled || busy}
            aria-busy={busy || undefined}
            className={buttonClass(variant, size, cn(busy && "disabled:opacity-80", className))}
        >
            {busy && <Spinner />}
            {children}
        </button>
    );
}

export function ButtonLink({
    variant,
    size,
    className,
    ...rest
}: React.ComponentProps<typeof Link> & { variant?: Variant; size?: Size }) {
    return <Link {...rest} className={buttonClass(variant, size, className)} />;
}
