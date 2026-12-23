"use client";

/**
 * 왼쪽에서 누른 선지(또는 보기 항목)를 복제해 오른쪽 근거 패널 맨 위 자리로 날려 보낸다.
 * 날아가는 동안 패널 쪽 글은 숨겨 두었다가, 도착하면 그 자리에서 나타난다.
 * 반환값은 정리 함수(도중에 다른 것을 누르면 호출).
 */
export const FLY_MS = 520;

export function flySelection(source: HTMLElement, target: HTMLElement): () => void {
    const from = source.getBoundingClientRect();
    const to = target.getBoundingClientRect();
    if (!from.width || !to.width) return () => {};

    // 왼쪽 문제는 화면에 맞춰 축소(zoom)돼 있을 수 있다. 보이는 크기와 원래 크기의 비.
    const zoom = source.offsetWidth ? from.width / source.offsetWidth : 1;
    const srcStyle = getComputedStyle(source);
    const tgtStyle = getComputedStyle(target);
    const scaleEnd = parseFloat(tgtStyle.fontSize) / parseFloat(srcStyle.fontSize) || 1;

    const clone = source.cloneNode(true) as HTMLElement;
    clone.removeAttribute("data-sel");
    clone.setAttribute("aria-hidden", "true");
    clone.querySelectorAll("svg").forEach((n) => n.remove()); // ○/✕ 표시는 떼고 글만
    Object.assign(clone.style, {
        position: "fixed",
        left: "0px",
        top: "0px",
        width: `${source.offsetWidth}px`,
        margin: "0",
        zIndex: "60",
        pointerEvents: "none",
        transformOrigin: "0 0",
        fontFamily: srcStyle.fontFamily,
        fontSize: srcStyle.fontSize,
        lineHeight: srcStyle.lineHeight,
        letterSpacing: srcStyle.letterSpacing,
        color: srcStyle.color,
        willChange: "transform, opacity",
    } satisfies Partial<CSSStyleDeclaration>);
    document.body.appendChild(clone);

    target.style.transition = "none";
    target.style.opacity = "0";

    const anim = clone.animate(
        [
            { transform: `translate(${from.left}px, ${from.top}px) scale(${zoom})`, opacity: 1, offset: 0 },
            { opacity: 1, offset: 0.82 },
            { transform: `translate(${to.left}px, ${to.top}px) scale(${scaleEnd})`, opacity: 0, offset: 1 },
        ],
        { duration: FLY_MS, easing: "cubic-bezier(0.3, 0.7, 0.15, 1)", fill: "forwards" },
    );
    // 도착 직전에 진짜 글이 그 자리에서 떠오른다.
    const showAt = window.setTimeout(() => {
        target.style.transition = "opacity 180ms ease-out";
        target.style.opacity = "1";
    }, FLY_MS * 0.78);

    let done = false;
    const finish = () => {
        if (done) return;
        done = true;
        window.clearTimeout(showAt);
        clone.remove();
        target.style.opacity = "";
        target.style.transition = "";
    };
    anim.onfinish = finish;
    anim.oncancel = finish;
    return () => {
        anim.cancel();
        finish();
    };
}
