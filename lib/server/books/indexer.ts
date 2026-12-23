/**
 * PDF 글자 층(pdftotext -bbox-layout) → TextbookPage[] 줄 색인.
 * 일반 규칙만 쓴다: 재단선 밖·인쇄용 찌꺼기·아주 작은 글씨·기호만 있는 줄·외톨이 조사 조각을 버리고,
 * 쪽 위아래 띠의 쪽 번호·반복 머리글을 걷어 내고, XY-cut 으로 읽는 순서를 잡는다.
 */
import type { BBox, TextbookLine, TextbookPage } from "@/lib/types";
import { pageImageUrl } from "./store";
import type { PageBox } from "./poppler";

export const RENDER_WIDTH = 1500;

interface Word {
    x0: number;
    y0: number;
    x1: number;
    y1: number;
    t: string;
}

export interface RawPage {
    w: number;
    h: number;
    blocks: Word[][][]; // block → line → word
}

function unescapeXml(s: string): string {
    return s
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'")
        .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
        .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
        .replace(/&amp;/g, "&");
}

function attrs(s: string): Record<string, string> {
    const out: Record<string, string> = {};
    for (const m of s.matchAll(/(\w+)="([^"]*)"/g)) out[m[1]] = m[2];
    return out;
}

/** pdftotext -bbox-layout 의 XHTML 을 쪽·블록·줄·낱말로 */
export function parseBBoxLayout(xhtml: string): RawPage[] {
    const pages: RawPage[] = [];
    for (const pm of xhtml.matchAll(/<page ([^>]*)>([\s\S]*?)<\/page>/g)) {
        const pa = attrs(pm[1]);
        const blocks: Word[][][] = [];
        for (const bm of pm[2].matchAll(/<block [^>]*>([\s\S]*?)<\/block>/g)) {
            const lines: Word[][] = [];
            for (const lm of bm[1].matchAll(/<line [^>]*>([\s\S]*?)<\/line>/g)) {
                const words: Word[] = [];
                for (const wm of lm[1].matchAll(/<word ([^>]*)>([\s\S]*?)<\/word>/g)) {
                    const a = attrs(wm[1]);
                    words.push({ x0: +a.xMin, y0: +a.yMin, x1: +a.xMax, y1: +a.yMax, t: unescapeXml(wm[2]) });
                }
                if (words.length) lines.push(words);
            }
            if (lines.length) blocks.push(lines);
        }
        pages.push({ w: Number(pa.width) || 612, h: Number(pa.height) || 792, blocks });
    }
    return pages;
}

// ───────── 줄 정리 ─────────

type Box = [number, number, number, number];

interface Cand {
    text: string;
    box: Box; // 쪽(크롭) 좌표, pt
    bi: number;
}

const JUNK = /\.indd\b|\.ai\b|\d{4}[-.]\s?\d{1,2}[-.]\s?\d{1,2}\.?\s*(오[전후]|[AP]M)\s*\d|\d{1,2}:\d{2}:\d{2}/i;
const SYMBOLS_ONLY = /^[^\p{L}\p{N}]+$/u;
const FRAGMENTS = new Set(
    "을 는 이 기 로 지 중 하 상 서 도 적 에 다 어 보 주 자 게 니 가 은 를 의 와 과 고 요 나 까 며 면 것 수 할 한 된 될 있 없 시 리 라 해 그 거 데 네 죠 야 에서 에게 에는 서는 있어 이지 로서 있는 이다 하는 하고 해요 어요 나요 까요 니다 습니 는데 지만 려고 으로 에도".split(" "),
);
const PAGE_NUM = [
    /^(\d{1,4})$/,
    /^[-–—·•]\s*(\d{1,4})\s*[-–—·•]$/,
    /^(\d{1,4})\s*[|ㅣ│·•]?\s+\S.{0,60}$/,
    /^.{0,60}\S\s+[|ㅣ│·•]?\s*(\d{1,4})$/,
];

function union(boxes: Box[]): Box {
    return [Math.min(...boxes.map((b) => b[0])), Math.min(...boxes.map((b) => b[1])), Math.max(...boxes.map((b) => b[2])), Math.max(...boxes.map((b) => b[3]))];
}

function compact(s: string): string {
    return s.replace(/\s+/g, "");
}

/** 가운뎃점이 ₩ 로 잘못 매핑된 PDF 가 있다(숫자 앞의 ₩ 는 원화 기호로 둔다). */
function fixGlyphs(s: string): string {
    return s
        .replace(/₩(?=[^\d\s,.])|₩$/g, "·")
        .replace(/­/g, "")
        .replace(/[​-‍﻿]/g, "")
        .replace(/\s+/g, " ")
        .trim();
}

export function pageNumberOf(text: string): number | null {
    for (const re of PAGE_NUM) {
        const m = re.exec(text.trim());
        if (m) return Number(m[1]);
    }
    return null;
}

// ───────── 읽는 순서 (XY-cut) ─────────

interface Unit {
    box: Box;
    lines: Cand[];
}

function gaps(intervals: [number, number][], minGap: number): [number, number][] {
    const iv = [...intervals].sort((a, b) => a[0] - b[0]);
    const out: [number, number][] = [];
    let end = iv[0][1];
    for (const [s, e] of iv.slice(1)) {
        if (s - end >= minGap) out.push([end, s]);
        end = Math.max(end, e);
    }
    return out;
}

function orderUnits(units: Unit[], depth = 0): Unit[] {
    if (units.length <= 1 || depth > 40) return units;
    const eps = 0.8;
    const vg = gaps(units.map((u) => [u.box[0] + eps, u.box[2] - eps]), 6);
    const hg = gaps(units.map((u) => [u.box[1] + eps, u.box[3] - eps]), 1.5);
    const bestV = vg.sort((a, b) => b[1] - b[0] - (a[1] - a[0]))[0];
    const bestH = hg.sort((a, b) => b[1] - b[0] - (a[1] - a[0]))[0];
    const splitV = (g: [number, number]) => {
        const mid = (g[0] + g[1]) / 2;
        return [units.filter((u) => (u.box[0] + u.box[2]) / 2 < mid), units.filter((u) => (u.box[0] + u.box[2]) / 2 >= mid)];
    };
    const isColumnSplit = (g: [number, number]) => {
        if (g[1] - g[0] < 12) return false;
        const [L, R] = splitV(g);
        if (!L.length || !R.length) return false;
        const top = Math.min(...units.map((u) => u.box[1]));
        const bot = Math.max(...units.map((u) => u.box[3]));
        const hh = Math.max(bot - top, 1);
        const lb = union(L.map((u) => u.box));
        const rb = union(R.map((u) => u.box));
        return lb[3] - lb[1] >= 0.6 * hh && rb[3] - rb[1] >= 0.6 * hh;
    };
    let useV = false;
    if (bestV && (!bestH || bestV[1] - bestV[0] > bestH[1] - bestH[0] || isColumnSplit(bestV))) {
        useV = true;
        if (bestH) {
            // 표처럼 좌우가 행 단위로 나란하면 행부터 읽는다
            const [L, R] = splitV(bestV);
            if (L.length >= 2 && R.length >= 2) {
                const yl = L.map((u) => (u.box[1] + u.box[3]) / 2);
                const yr = R.map((u) => (u.box[1] + u.box[3]) / 2);
                const ml = yl.filter((a) => yr.some((b) => Math.abs(a - b) < 3)).length;
                const mr = yr.filter((b) => yl.some((a) => Math.abs(a - b) < 3)).length;
                if (ml >= 0.6 * L.length && mr >= 0.6 * R.length) useV = false;
            }
        }
    }
    if (useV && bestV) {
        const [L, R] = splitV(bestV);
        if (L.length && R.length) return [...orderUnits(L, depth + 1), ...orderUnits(R, depth + 1)];
    }
    if (bestH) {
        const mid = (bestH[0] + bestH[1]) / 2;
        const T = units.filter((u) => (u.box[1] + u.box[3]) / 2 < mid);
        const B = units.filter((u) => (u.box[1] + u.box[3]) / 2 >= mid);
        if (T.length && B.length) return [...orderUnits(T, depth + 1), ...orderUnits(B, depth + 1)];
    }
    return [...units].sort((a, b) => Math.round(a.box[1] / 4) - Math.round(b.box[1] / 4) || a.box[0] - b.box[0]);
}

// ───────── 쪽 만들기 ─────────

export interface IndexResult {
    pages: TextbookPage[];
    printedOffset: number;
    textSource: "pdf" | "none";
    stats: { textPages: number; validRatio: number; offsetVotes: number };
}

interface PagePass {
    cands: Cand[];
    band: Cand[]; // 위아래 띠의 줄(쪽 번호·머리글 후보)
    cw: number;
    ch: number;
}

function firstPass(raw: RawPage, box: PageBox | undefined): PagePass {
    const rot = box?.rot ?? 0;
    // pdftotext 좌표는 MediaBox 기준. 쪽 이미지는 CropBox 로 그리므로 크롭 기준으로 옮긴다(회전 없는 쪽만).
    let cx0 = 0;
    let cy0 = 0;
    let cw = raw.w;
    let ch = raw.h;
    if (box && rot === 0) {
        const [mx0, , , my1] = box.media;
        const [x0, y0, x1, y1] = box.crop;
        if (Math.abs(raw.w - (box.media[2] - box.media[0])) < 1 && x1 - x0 > 10 && y1 - y0 > 10) {
            cx0 = x0 - mx0;
            cy0 = my1 - y1;
            cw = x1 - x0;
            ch = y1 - y0;
        }
    }
    const cands: Cand[] = [];
    const band: Cand[] = [];
    raw.blocks.forEach((block, bi) => {
        for (const words of block) {
            const text = fixGlyphs(words.map((w) => w.t).join(" "));
            if (!text) continue;
            let [x0, y0, x1, y1] = union(words.map((w) => [w.x0, w.y0, w.x1, w.y1] as Box));
            x0 -= cx0;
            x1 -= cx0;
            y0 -= cy0;
            y1 -= cy0;
            const xc = (x0 + x1) / 2;
            const yc = (y0 + y1) / 2;
            if (xc < 0 || xc > cw || yc < 0 || yc > ch) continue; // 재단선 밖
            if (JUNK.test(text)) continue;
            if (y1 - y0 < Math.max(3, ch * 0.0045)) continue; // 축소 그림 속 글씨
            const c = compact(text);
            if (SYMBOLS_ONLY.test(c) && !/[①-⑳㉠-㉿]/.test(c)) continue;
            const cand: Cand = { text, box: [x0, y0, x1, y1], bi };
            if (yc < ch * 0.075 || yc > ch * 0.925) band.push(cand);
            cands.push(cand);
        }
    });
    // 한 블록에 줄 하나뿐인 외톨이 조사 조각(그림 속 말풍선 깨짐)
    const perBlock = new Map<number, number>();
    for (const c of cands) perBlock.set(c.bi, (perBlock.get(c.bi) ?? 0) + 1);
    const kept = cands.filter((c) => {
        const t = compact(c.text).replace(/[.?!,~·]/g, "");
        return !(perBlock.get(c.bi) === 1 && t.length <= 2 && FRAGMENTS.has(t));
    });
    return { cands: kept, band: band.filter((b) => kept.includes(b)), cw, ch };
}

const VALID = /[가-힣a-zA-Z0-9]/u;

export function buildPages(raws: RawPage[], boxes: PageBox[], bookId: string): IndexResult {
    const passes = raws.map((r, i) => firstPass(r, boxes[i]));

    // 쪽 번호: 띠 안 줄에서 숫자 → (숫자 - pdf 쪽) 최빈값
    const votes = new Map<number, number>();
    let withNum = 0;
    const pageNums: (number | null)[] = passes.map((p, i) => {
        let best: { n: number; d: number } | null = null;
        for (const b of p.band) {
            const n = pageNumberOf(b.text);
            if (n == null || n > 2000) continue;
            const yc = (b.box[1] + b.box[3]) / 2;
            const d = Math.min(yc, p.ch - yc);
            if (!best || d < best.d) best = { n, d };
        }
        if (best) {
            withNum++;
            votes.set(best.n - (i + 1), (votes.get(best.n - (i + 1)) ?? 0) + 1);
        }
        return best?.n ?? null;
    });
    const [modeOffset, modeVotes] = [...votes.entries()].sort((a, b) => b[1] - a[1])[0] ?? [0, 0];
    const offsetOk = modeVotes >= Math.max(3, raws.length * 0.2) && modeVotes >= withNum * 0.5;
    const printedOffset = offsetOk ? modeOffset : 0;

    // 반복 머리글·꼬리글: 띠 안 글(숫자 뺀 것)이 여러 쪽에 되풀이
    const repeat = new Map<string, number>();
    for (const p of passes) {
        const seen = new Set<string>();
        for (const b of p.band) {
            const k = compact(b.text).replace(/\d+/g, "#");
            if (k.length >= 2 && !seen.has(k)) {
                seen.add(k);
                repeat.set(k, (repeat.get(k) ?? 0) + 1);
            }
        }
    }
    const repeated = new Set([...repeat.entries()].filter(([, n]) => raws.length >= 4 && n >= Math.max(3, raws.length * 0.2)).map(([k]) => k));

    let textPages = 0;
    let validChars = 0;
    let allChars = 0;
    const pages: TextbookPage[] = passes.map((p, i) => {
        const pdfPage = i + 1;
        const cands = p.cands.filter((c) => {
            if (!p.band.includes(c)) return true;
            const k = compact(c.text).replace(/\d+/g, "#");
            if (repeated.has(k)) return false;
            const n = pageNumberOf(c.text);
            if (n != null && (n === pageNums[i] || /^\d{1,4}$/.test(c.text.trim()))) return false;
            return true;
        });
        const blocks = new Map<number, Cand[]>();
        for (const c of cands) {
            if (!blocks.has(c.bi)) blocks.set(c.bi, []);
            blocks.get(c.bi)!.push(c);
        }
        const units: Unit[] = [...blocks.values()].map((ls) => ({ box: union(ls.map((l) => l.box)), lines: ls }));
        const ordered = orderUnits(units);
        // 읽는 순서로 이어지는 줄이 같은 높이에 왼쪽→오른쪽으로 놓여 있으면(표의 한 행, 띄엄띄엄 놓인 낱말) 한 줄로 합친다.
        const flat: Cand[] = [];
        for (const u of ordered) {
            for (const l of u.lines) {
                const prev = flat[flat.length - 1];
                if (prev) {
                    const h = Math.max(prev.box[3] - prev.box[1], l.box[3] - l.box[1]);
                    const dy = Math.abs((prev.box[1] + prev.box[3]) / 2 - (l.box[1] + l.box[3]) / 2);
                    const gap = l.box[0] - prev.box[2];
                    if (dy < h * 0.3 && gap > -1 && gap < p.cw * 0.5) {
                        flat[flat.length - 1] = { text: `${prev.text}${gap < h * 1.2 ? " " : " | "}${l.text}`, box: union([prev.box, l.box]), bi: prev.bi };
                        continue;
                    }
                }
                flat.push(l);
            }
        }
        const lines: TextbookLine[] = [];
        let chars = 0;
        {
            for (const l of flat) {
                const bbox = [l.box[0] / p.cw, l.box[1] / p.ch, l.box[2] / p.cw, l.box[3] / p.ch].map((v) => Math.round(Math.min(1, Math.max(0, v)) * 10000) / 10000) as BBox;
                lines.push({ n: lines.length + 1, text: l.text, bbox });
                for (const ch of compact(l.text)) {
                    allChars++;
                    if (VALID.test(ch)) {
                        validChars++;
                        chars++;
                    }
                }
            }
        }
        if (chars >= 30) textPages++;
        const printed = offsetOk ? pdfPage + printedOffset : null;
        return {
            pdfPage,
            printedPage: printed != null && printed >= 1 ? printed : null,
            unitId: null,
            image: pageImageUrl(bookId, pdfPage),
            width: RENDER_WIDTH,
            height: Math.ceil((RENDER_WIDTH * p.ch) / p.cw - 0.01), // pdftoppm 은 올림
            lines,
        };
    });
    const validRatio = allChars ? validChars / allChars : 0;
    const textual = textPages >= Math.max(1, raws.length * 0.4) && validRatio >= 0.6;
    if (!textual) for (const pg of pages) pg.lines = [];
    return { pages, printedOffset, textSource: textual ? "pdf" : "none", stats: { textPages, validRatio, offsetVotes: modeVotes } };
}
