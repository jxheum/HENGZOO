"use client";

import { useEffect, useRef } from "react";
import { cn } from "@/lib/cn";
import { IconClose } from "./icons";

/**
 * 가운데 뜨는 창. 브라우저의 <dialog> 를 써서 초점 가두기·Esc 닫기를 그대로 얻는다.
 */
export function Dialog({
    open,
    onClose,
    title,
    children,
    className,
    wide,
}: {
    open: boolean;
    onClose: () => void;
    title: string;
    children: React.ReactNode;
    className?: string;
    wide?: boolean;
}) {
    const ref = useRef<HTMLDialogElement>(null);

    useEffect(() => {
        const el = ref.current;
        if (!el) return;
        if (open && !el.open) el.showModal();
        if (!open && el.open) el.close();
    }, [open]);

    return (
        <dialog
            ref={ref}
            aria-label={title}
            onClose={onClose}
            onCancel={(e) => {
                e.preventDefault();
                onClose();
            }}
            onClick={(e) => {
                if (e.target === ref.current) onClose();
            }}
            className={cn(
                "m-auto w-[calc(100vw-24px)] rounded-2xl bg-paper p-0 text-ink shadow-pop backdrop:bg-ink/45",
                "open:animate-rise max-h-[calc(100dvh-24px)] overflow-hidden",
                wide ? "max-w-[920px]" : "max-w-[460px]",
                className,
            )}
        >
            {open && (
                <div className="flex max-h-[calc(100dvh-24px)] flex-col">
                    <header className="flex shrink-0 items-center justify-between gap-3 pb-2 pl-6 pr-4 pt-5">
                        <h2 className="text-[18px] font-bold tracking-[-0.02em]">{title}</h2>
                        <button
                            type="button"
                            onClick={onClose}
                            aria-label="닫기"
                            className="press grid size-9 place-items-center rounded-full bg-canvas text-ink-3 hover:bg-rule hover:text-ink"
                        >
                            <IconClose />
                        </button>
                    </header>
                    <div className="scroll-quiet min-h-0 flex-1 overflow-y-auto">{children}</div>
                </div>
            )}
        </dialog>
    );
}
