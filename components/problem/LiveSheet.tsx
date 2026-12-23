"use client";
import { useLayoutEffect, useRef } from "react";
import type { Problem } from "@/lib/types";
import { ProblemSheet } from "./ProblemSheet";

export function LiveSheet({ problem, number, stage }: { problem: Problem; number: number; stage: string }) {
    const sheet = useRef<HTMLDivElement>(null);
    const caret = useRef<HTMLSpanElement>(null);
    useLayoutEffect(() => {
        const el = sheet.current!,
            marker = caret.current!;
        const move = () => {
            const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
            let last: Node | undefined;
            while (walker.nextNode()) if (walker.currentNode.textContent?.trim()) last = walker.currentNode;
            if (!last) return;
            const range = document.createRange();
            range.selectNodeContents(last);
            const boxes = range.getClientRects(),
                box = boxes[boxes.length - 1];
            if (!box) return;
            const base = el.getBoundingClientRect();
            marker.style.transform =
                "translate(" + (box.right - base.left + 2) + "px," + (box.top - base.top) + "px)";
            marker.style.height = box.height + "px";
        };
        move();
        const observer = new ResizeObserver(move);
        observer.observe(el);
        return () => observer.disconnect();
    }, [problem]);
    return (
        <div className="mx-auto max-w-[640px]">
            <div className="mb-5 flex items-center gap-2 text-sm text-blue" role="status">
                <span className="live-dot" />
                {stage} · 검증 전 초안
            </div>
            <div className="relative" ref={sheet} aria-busy="true">
                <ProblemSheet problem={problem} number={number} />
                <span aria-hidden ref={caret} className="live-caret" />
            </div>
        </div>
    );
}
