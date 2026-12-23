import type { Metadata } from "next";
import { BankScreen } from "@/components/bank/BankScreen";
import { AppHeader } from "@/components/layout/AppHeader";

export const metadata: Metadata = { title: "내 기출문제은행 · 행ZOO" };

export default function BankPage() {
    return (
        <div className="min-h-dvh">
            <AppHeader current="bank" />
            <BankScreen />
        </div>
    );
}
