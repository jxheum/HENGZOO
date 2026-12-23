"use client";

import { useEffect, type RefObject } from "react";

/**
 * 안쪽 내용이 바깥 영역 높이에 다 들어오도록 안쪽을 축소(zoom)한다.
 * 넓은 화면(좌우 분할)에서만 동작하고, 최소 배율보다 더 줄여야 하면 스크롤에 맡긴다.
 * 축소해도 보이는 너비는 그대로 두므로(레이아웃 너비를 늘림) 줄 수가 줄어 높이가 빨리 준다.
 */
export function useFitZoom(
    outerRef: RefObject<HTMLElement | null>,
    innerRef: RefObject<HTMLElement | null>,
    opts: { baseWidth: number; min?: number; query?: string },
) {
    const { baseWidth, min = 0.6, query = "(min-width: 900px)" } = opts;

    useEffect(() => {
        const outer = outerRef.current;
        const inner = innerRef.current;
        if (!outer || !inner) return;
        const mq = window.matchMedia(query);
        let frame = 0;
        let last = "";

        const apply = (z: number) => {
            inner.style.setProperty("zoom", String(z));
            inner.style.maxWidth = `${baseWidth / z}px`;
        };
        const fits = () => outer.scrollHeight <= outer.clientHeight + 1;

        const fit = () => {
            frame = 0;
            if (!mq.matches) {
                inner.style.removeProperty("zoom");
                inner.style.maxWidth = "";
                last = "";
                return;
            }
            apply(1);
            let z = 1;
            if (!fits()) {
                let lo = min;
                let hi = 1;
                apply(lo);
                if (fits()) {
                    for (let i = 0; i < 7; i++) {
                        const mid = (lo + hi) / 2;
                        apply(mid);
                        if (fits()) lo = mid;
                        else hi = mid;
                    }
                }
                z = Math.round(lo * 100) / 100;
                apply(z);
            }
            last = `${z}|${outer.clientHeight}|${outer.clientWidth}`;
        };

        const schedule = () => {
            if (!frame) frame = requestAnimationFrame(fit);
        };
        // 바깥 크기가 바뀌거나 안쪽 내용이 바뀌면 다시 맞춘다.
        const ro = new ResizeObserver(() => {
            // 우리가 방금 맞춘 결과로 생긴 크기 변화는 건너뛴다.
            const sig = `${inner.style.getPropertyValue("zoom") || 1}|${outer.clientHeight}|${outer.clientWidth}`;
            if (sig !== last) schedule();
        });
        ro.observe(outer);
        const mo = new MutationObserver(schedule);
        mo.observe(inner, { childList: true, subtree: true, characterData: true });
        const onLoad = (e: Event) => {
            if (e.target instanceof HTMLImageElement) schedule();
        };
        inner.addEventListener("load", onLoad, true);
        mq.addEventListener("change", schedule);
        document.fonts?.ready.then(schedule).catch(() => {});
        fit();

        return () => {
            if (frame) cancelAnimationFrame(frame);
            ro.disconnect();
            mo.disconnect();
            inner.removeEventListener("load", onLoad, true);
            mq.removeEventListener("change", schedule);
            inner.style.removeProperty("zoom");
            inner.style.maxWidth = "";
        };
    }, [outerRef, innerRef, baseWidth, min, query]);
}
