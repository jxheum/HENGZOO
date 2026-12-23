import type { BBox } from "@/lib/types";

interface Band {
    y0: number;
    y1: number;
}

/** 배경보다 이만큼 어두우면 글자로 본다 (0~255). */
const INK_CONTRAST = 70;

/**
 * 쪽 이미지에서 근거 줄의 글자가 실제로 놓인 자리를 잰다. 줄마다 상자 하나, 위에서 아래로, 쪽 기준 0~1.
 *
 * PDF 글자 층의 줄 상자는 글꼴에 따라 실제 글자보다 훨씬 커서 위아래 줄까지 걸친다.
 * 그대로 칠하면 형광펜이 옆줄을 덮으므로, 픽셀을 보고 줄마다 딱 맞는 상자를 구한다.
 */
export function measureLines(img: HTMLImageElement, bbox: BBox, count: number): BBox[] | null {
    const W = img.naturalWidth;
    const H = img.naturalHeight;
    if (!W || !H || count < 1) return null;

    const left = Math.max(0, Math.floor((bbox[0] - 0.004) * W));
    const right = Math.min(W, Math.ceil((bbox[2] + 0.004) * W));
    const top = Math.max(0, Math.floor((bbox[1] - 0.03) * H));
    const bottom = Math.min(H, Math.ceil((bbox[3] + 0.03) * H));
    const w = right - left;
    const h = bottom - top;
    if (w < 8 || h < 8) return null;

    let data: Uint8ClampedArray;
    try {
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (!ctx) return null;
        ctx.drawImage(img, left, top, w, h, 0, 0, w, h);
        data = ctx.getImageData(0, 0, w, h).data;
    } catch {
        return null;
    }

    // 가장 흔한 밝기를 배경으로 본다.
    const lum = new Uint8Array(w * h);
    const hist = new Uint32Array(256);
    for (let i = 0; i < lum.length; i++) {
        const v = Math.round(data[i * 4] * 0.299 + data[i * 4 + 1] * 0.587 + data[i * 4 + 2] * 0.114);
        lum[i] = v;
        hist[v]++;
    }
    const paper = hist.indexOf(Math.max(...hist));
    const isInk = (x: number, y: number) => lum[y * w + x] < paper - INK_CONTRAST;

    // 표의 세로줄처럼 위아래로 길게 이어진 열은 글자가 아니다.
    const isRule = new Uint8Array(w);
    for (let x = 0; x < w; x++) {
        let run = 0;
        let longest = 0;
        for (let y = 0; y < h; y++) {
            run = isInk(x, y) ? run + 1 : 0;
            if (run > longest) longest = run;
        }
        if (longest > H * 0.03) isRule[x] = 1;
    }

    // 잉크가 있는 가로 띠. 가로로 꽉 찬 선은 글자가 아니다.
    const bands: Band[] = [];
    let open: Band | null = null;
    for (let y = 0; y < h; y++) {
        let ink = 0;
        for (let x = 0; x < w; x++) if (!isRule[x] && isInk(x, y)) ink++;
        const full = ink > w * 0.7;
        if (ink > 0 && !full) {
            if (open) open.y1 = y + 1;
            else open = { y0: y, y1: y + 1 };
        } else if (open) {
            bands.push(open);
            open = null;
        }
    }
    if (open) bands.push(open);

    // 받침·쉼표처럼 살짝 떨어진 조각은 붙이고, 너무 얇은 것은 버린다.
    const merged: Band[] = [];
    for (const b of bands) {
        const last = merged[merged.length - 1];
        if (last && b.y0 - last.y1 <= H * 0.0015) last.y1 = b.y1;
        else merged.push({ ...b });
    }
    const texts = merged.filter((b) => b.y1 - b.y0 >= H * 0.005);

    const picked = pickRows(texts, count, bbox[1] * H - top, bbox[3] * H - top, H);
    if (!picked) return null;

    return picked.map((b): BBox => {
        let x0 = w;
        let x1 = 0;
        for (let y = b.y0; y < b.y1; y++) {
            for (let x = 0; x < w; x++) {
                if (isRule[x] || !isInk(x, y)) continue;
                if (x < x0) x0 = x;
                if (x + 1 > x1) x1 = x + 1;
            }
        }
        return [(left + x0) / W, (top + b.y0) / H, (left + x1) / W, (top + b.y1) / H];
    });
}

/**
 * 근거에 해당하는 띠를 고른다. 줄 상자는 글자를 가운데 두고 커지므로 상자 안에 들어오면서 한가운데가 맞는 묶음을 찾는다.
 * 코드와 주석, 표의 칸처럼 두 줄이 같은 높이에 나란히 있으면 띠는 줄 수보다 적다.
 */
function pickRows(texts: Band[], count: number, y0: number, y1: number, H: number): Band[] | null {
    const mid = (y0 + y1) / 2;
    const slack = H * 0.003;
    for (let n = Math.min(count, texts.length); n >= 1; n--) {
        let found: Band[] | null = null;
        let best = H * 0.006;
        for (let i = 0; i + n <= texts.length; i++) {
            const rows = texts.slice(i, i + n);
            const start = rows[0].y0;
            const end = rows[n - 1].y1;
            if (start < y0 - slack || end > y1 + slack) continue;
            // 단이 바뀌며 멀리 떨어진 줄들이면 상자가 훨씬 크다. 가운데 줄만 칠하지 않는다.
            if (y1 - y0 - (end - start) > H * 0.036) continue;
            // 그림이나 표가 섞여 줄이 뭉쳤으면 쓰지 않는다.
            if (rows.some((r) => r.y1 - r.y0 > H * 0.035)) continue;
            const d = Math.abs((start + end) / 2 - mid);
            if (d < best) {
                best = d;
                found = rows;
            }
        }
        if (found) return found;
    }
    return null;
}
