"use client";

import { useEffect, useState } from "react";

/**
 * 글자가 하나씩 써지는 글. 자리는 처음부터 다 차지해서(안 보이는 글자로) 화면이 밀리지 않는다.
 * 움직임 줄이기 설정이면 바로 다 보여 준다.
 */
export function TypeText({
    text,
    delay = 0,
    /** 전체를 다 쓰는 데 걸리는 시간의 상한(ms). 긴 글은 그만큼 빨리 쓴다. */
    maxDuration = 1400,
    /** 글자당 시간(ms). */
    perChar = 16,
    className,
}: {
    text: string;
    delay?: number;
    maxDuration?: number;
    perChar?: number;
    className?: string;
}) {
    const chars = Array.from(text);
    const [n, setN] = useState(0);

    useEffect(() => {
        const total = chars.length;
        if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
            setN(total);
            return;
        }
        setN(0);
        const duration = Math.min(maxDuration, total * perChar);
        let frame = 0;
        let start = 0;
        const tick = (t: number) => {
            if (!start) start = t;
            const elapsed = t - start - delay;
            const shown = elapsed <= 0 ? 0 : Math.min(total, Math.ceil((elapsed / duration) * total));
            setN(shown);
            if (shown < total) frame = requestAnimationFrame(tick);
        };
        frame = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(frame);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [text, delay, maxDuration, perChar]);

    const done = n >= chars.length;
    return (
        <span className={className} aria-label={text}>
            <span aria-hidden>{chars.slice(0, n).join("")}</span>
            {!done && <span aria-hidden className="type-caret" />}
            {!done && (
                <span aria-hidden className="opacity-0">
                    {chars.slice(n).join("")}
                </span>
            )}
        </span>
    );
}
