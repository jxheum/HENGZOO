import type { Metadata } from "next";
import { AnalyzeScreen } from "@/components/analysis/AnalyzeScreen";

export const metadata: Metadata = { title: "분석 · 문제은행.ZOO" };

function first(v: string | string[] | undefined): string | undefined {
    return Array.isArray(v) ? v[0] : v;
}

export default async function AnalyzePage({
    searchParams,
}: {
    searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
    const params = await searchParams;
    const n = Number(first(params.n));
    return (
        <AnalyzeScreen
            bankId={first(params.bank)}
            setId={first(params.set)}
            demo={first(params.demo)}
            demoIndex={Number.isFinite(n) && n > 0 ? n : undefined}
        />
    );
}
