import Link from "next/link";
import { cn } from "@/lib/cn";

export function Wordmark({ className }: { className?: string }) {
    return (
        <Link
            href="/"
            aria-label="행ZOO 처음으로"
            className={cn(
                "shrink-0 whitespace-nowrap rounded-xs text-[19px] font-extrabold tracking-[-0.04em] text-ink",
                className,
            )}
        >
            행<span className="text-blue">ZOO</span>
        </Link>
    );
}

/** 시작·은행 화면의 머리줄. 왼쪽 이름, 오른쪽 이동. */
export function AppHeader({
    current,
    widthClass = "max-w-[1000px]",
}: {
    current: "home" | "bank";
    /** 아래 본문과 같은 최대 너비. */
    widthClass?: string;
}) {
    const link = "press flex h-10 items-center rounded-full px-3.5 text-[14.5px] font-semibold";
    const on = "bg-paper text-ink shadow-card";
    const off = "text-ink-3 hover:text-ink";
    return (
        <header className={cn("mx-auto flex h-16 w-full items-center justify-between px-5 sm:px-8", widthClass)}>
            <Wordmark />
            <nav aria-label="주 메뉴" className="-mr-1.5 flex items-center gap-1">
                <Link
                    href="/"
                    aria-current={current === "home" ? "page" : undefined}
                    className={cn(link, current === "home" ? on : off)}
                >
                    문제 넣기
                </Link>
                <Link
                    href="/bank"
                    aria-current={current === "bank" ? "page" : undefined}
                    className={cn(link, current === "bank" ? on : off)}
                >
                    내 기출문제은행
                </Link>
            </nav>
        </header>
    );
}
