"use client";

import {usePendingBatch} from "@/lib/client/batches";
import Link from "next/link";
import { useEffect, useState } from "react";
import { FileStack, Library, PenLine, Settings2, GraduationCap, HardDrive } from "lucide-react";
import { cn } from "@/lib/cn";
import { bankQuestionIds, useBank, useProblems } from "@/lib/client/storage";

export function Wordmark({ className }: { className?: string }) {
    return (
        <Link href="/" aria-label="행ZOO 처음으로" className={cn("brand", className)}>
            <span>
                <GraduationCap size={21} strokeWidth={2.2} />
            </span>
            행ZOO
        </Link>
    );
}

const nav = [
    ["home", "/", "문제 만들기", PenLine],
    ["history", "/history", "라이브러리", Library],
    ["library", "/library", "PDF 보관함", FileStack],

    ["settings", "/settings", "설정", Settings2],
] as const;

export function AppHeader({ current }: { current: (typeof nav)[number][0]; widthClass?: string }) {
    const [failed, setFailed] = useState(false);
    const pending=usePendingBatch();
    const count = useProblems().items.length + bankQuestionIds(useBank()).length;
    useEffect(() => {
        const report = () => setFailed(true);
        window.addEventListener("study-storage-error", report);
        return () => window.removeEventListener("study-storage-error", report);
    }, []);
    return (
        <header className="study-sidebar">
            <Wordmark />
            <nav aria-label="주 메뉴">
                {nav.map(([id, url, title, Icon]) => (
                    <Link key={id} href={url} aria-current={current === id ? "page" : undefined}>
                        <Icon size={18} />
                        {title}
                        {id === "history" && <small>{count}</small>}
                    </Link>
                ))}
            </nav>
            {pending && <Link className="control text-sm" href={"/results/"+pending.id}>출제 중 · {pending.slots.filter(s=>s.problem).length}/{pending.slots.length}</Link>}
            <span className="local-indicator">
                <HardDrive size={15} /> 이 기기에 저장
            </span>
            {failed && (
                <p role="alert" className="text-red">
                    저장 실패 · 저장 공간을 확인하고 설정에서 기록을 내보내세요.
                </p>
            )}
        </header>
    );
}
