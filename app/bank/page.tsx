import { BankScreen } from "@/components/bank/BankScreen";
import { AppHeader } from "@/components/layout/AppHeader";
import { LibraryTabs } from "@/components/bank/LibraryTabs";
import { Practice } from "@/components/bank/Practice";
export const metadata = { title: "기출 · 라이브러리 · 문제은행.ZOO" };

export default function BankPage() {
    return (
        <>
            <AppHeader current="history" />
            <main className="desk-main">
                <LibraryTabs tab="bank" />
                <Practice />
                <BankScreen />
            </main>
        </>
    );
}
