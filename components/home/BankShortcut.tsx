"use client";

import Link from "next/link";
import { bankQuestionIds, useBank, useHydrated } from "@/lib/client/storage";
import { IconBook, IconChevron } from "@/components/ui/icons";

/** 시작 화면에서 내 기출문제은행으로 가는 길. 받은 문항 수를 같이 보여 준다. */
export function BankShortcut() {
    const hydrated = useHydrated();
    const bank = useBank();
    const count = hydrated ? bankQuestionIds(bank).length : 0;

    return (
        <Link
            href="/bank"
            className="press group mt-4 flex items-center gap-4 rounded-2xl bg-paper px-6 py-5 shadow-card hover:shadow-[0_2px_4px_rgba(25,31,40,0.05),0_10px_28px_rgba(25,31,40,0.08)] sm:px-7"
        >
            <span aria-hidden className="grid size-12 shrink-0 place-items-center rounded-full bg-blue-soft text-blue">
                <IconBook size={22} />
            </span>
            <span className="min-w-0 flex-1">
                <span className="block text-[17px] font-bold tracking-[-0.02em]">내 기출문제은행</span>
                {count > 0 && (
                    <span className="mt-0.5 block text-[14.5px] text-ink-3">받은 기출 {count}문항</span>
                )}
            </span>
            <IconChevron size={18} className="shrink-0 text-ink-4 group-hover:text-blue" />
        </Link>
    );
}
