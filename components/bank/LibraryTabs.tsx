import Link from "next/link";

export function LibraryTabs({ tab }: { tab: "history" | "bank" }) {
    return (
        <>
            <h1>라이브러리</h1>
            <nav className="library-tabs" aria-label="라이브러리 분류">
                <Link aria-current={tab === "history" ? "page" : undefined} href="/history">
                    문제은행
                </Link>
                <Link aria-current={tab === "bank" ? "page" : undefined} href="/bank">
                    기출
                </Link>
            </nav>
        </>
    );
}
