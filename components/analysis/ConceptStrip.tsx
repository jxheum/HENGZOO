"use client";

import { useEffect, useState } from "react";
import { cn } from "@/lib/cn";
import type { Analysis } from "@/lib/types";
import { IconPencil, IconSpark } from "@/components/ui/icons";
import { EvidenceSources } from "./Evidence";

/**
 * 문제 위: 이 문제의 핵심 한 문장과 필수 개념 칩.
 * 사이트가 하는 말이라 문제지와 구분되게 옅은 파란 둥근 면에 담는다.
 * 칩을 누르면 바로 아래에 그 개념 설명이 펼쳐진다. (오른쪽 패널은 근거 전용)
 */
export function ConceptStrip({
    analysis,
    note,
}: {
    analysis: Analysis;
    /** 필기·수업 강조 내용을 반영한 문제면 무엇을 반영했는지 한 줄. */
    note?: string;
}) {
    const [openId, setOpenId] = useState<string | null>(null);
    const [noteOpen, setNoteOpen] = useState(false);

    // 주소에 ?note=1 이면 필기 반영 내용을, ?concept=k1 이면 그 개념을 펼쳐 둔다(시연·캡처용).
    useEffect(() => {
        const q = new URLSearchParams(window.location.search);
        if (q.get("note") === "1" && note) setNoteOpen(true);
        const c = q.get("concept");
        if (c && analysis.concepts.some((x) => x.id === c)) setOpenId(c);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    const open = analysis.concepts.find((c) => c.id === openId) ?? null;

    return (
        <section aria-labelledby="h-focus" className="rounded-xl bg-blue-wash px-4 py-3">
            <div className="flex items-center justify-between gap-2">
                <h2 id="h-focus" className="flex items-center gap-1 text-[12.5px] font-bold text-blue-strong">
                    <IconSpark size={13} />이 문제의 핵심
                </h2>
                {note && (
                    <button
                        type="button"
                        aria-expanded={noteOpen}
                        aria-controls="note-detail"
                        title={note}
                        onClick={() => setNoteOpen((v) => !v)}
                        className={cn(
                            "press -my-1 inline-flex h-6 items-center gap-1 rounded-full px-2 text-[12px] font-semibold text-amber",
                            noteOpen ? "bg-marker" : "bg-marker-soft hover:bg-marker",
                        )}
                    >
                        <IconPencil size={12} />
                        필기 반영
                    </button>
                )}
            </div>
            <div id="note-detail">
                {note && noteOpen && (
                    <p className="animate-rise mt-2 rounded-md bg-marker-soft px-3 py-2 text-[13.5px] font-medium leading-[1.55] text-amber">
                        {note}
                    </p>
                )}
            </div>
            <p className="mt-0.5 text-[15px] font-semibold leading-[1.5] tracking-[-0.015em] text-ink">
                {analysis.focus}
            </p>

            {analysis.concepts.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                    {analysis.concepts.map((c) => {
                        const pressed = c.id === openId;
                        return (
                            <button
                                key={c.id}
                                type="button"
                                aria-expanded={pressed}
                                aria-controls="concept-detail"
                                onClick={() => setOpenId(pressed ? null : c.id)}
                                className={cn(
                                    "press h-7 rounded-full px-3 text-[13px] font-semibold",
                                    pressed
                                        ? "bg-blue text-paper"
                                        : "bg-paper text-blue-strong shadow-[0_0_0_1px_rgba(42,111,237,0.16)] hover:bg-blue-soft",
                                )}
                            >
                                {c.term}
                            </button>
                        );
                    })}
                </div>
            )}

            <div id="concept-detail">
                {open && (
                    <div key={open.id} className="animate-rise mt-2.5 rounded-lg bg-paper px-4 py-3 shadow-card">
                        <p className="text-[14px] font-bold text-blue-strong">{open.term}</p>
                        <p className="mt-1 text-[14.5px] leading-[1.65] text-ink">{open.definition}</p>
                        {open.detail && (
                            <p className="mt-1.5 text-[14.5px] leading-[1.65] text-ink-2">{open.detail}</p>
                        )}
                        <EvidenceSources evidence={open.evidence} />
                    </div>
                )}
            </div>
        </section>
    );
}

export function ConceptStripSkeleton() {
    return (
        <div aria-hidden className="space-y-2 rounded-xl bg-blue-wash px-4 py-3">
            <div className="h-[13px] w-24 rounded-full bg-blue-soft" />
            <div className="h-[15px] w-[88%] rounded-full bg-blue-soft" />
            <div className="h-[15px] w-[52%] rounded-full bg-blue-soft" />
            <div className="flex gap-1.5 pt-1">
                <div className="h-7 w-16 rounded-full bg-paper" />
                <div className="h-7 w-24 rounded-full bg-paper" />
                <div className="h-7 w-20 rounded-full bg-paper" />
            </div>
        </div>
    );
}
