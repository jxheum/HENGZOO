/**
 * pdf-lib 위에 얹은 작은 한국어 조판기.
 * - <u> 밑줄, 굵게, 어절 단위 줄바꿈(긴 어절은 글자 단위), 내어쓰기
 * - 글꼴에 없는 글자(㉠, ⓐ 등)는 동그라미를 직접 그려서 대신한다
 */
import fontkit from "@pdf-lib/fontkit";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { PDFDocument, type PDFFont, type PDFPage, rgb, type RGB } from "pdf-lib";

export const BLACK = rgb(0, 0, 0);
export const GRAY = rgb(0.45, 0.45, 0.45);

// ───────── 글꼴 ─────────

export interface Fonts {
    reg: PDFFont;
    bold: PDFFont;
    has: Set<number>;
}

// Pretendard TrueType 판을 harfbuzz(subset-font)로 쓰는 글자만 남겨 넣는다.
// (pdf-lib 의 fontkit 부분 글꼴은 이 글꼴에서 글자가 빠지는 문제가 있어 쓰지 않는다.)
const FONT_DIR = path.join(process.cwd(), "node_modules", "pretendard", "dist", "public", "static", "alternative");
const fontBytes = new Map<string, Buffer>();
function readFont(name: string): Buffer {
    let b = fontBytes.get(name);
    if (!b) {
        b = fs.readFileSync(path.join(FONT_DIR, name));
        fontBytes.set(name, b);
    }
    return b;
}

declare const __non_webpack_require__: NodeJS.Require | undefined;

type SubsetFn = (font: Buffer, text: string, opts?: { targetFormat?: string; dropTables?: string[] }) => Promise<Buffer>;
let subsetFn: SubsetFn | null | undefined;
function getSubset(): SubsetFn | null {
    if (subsetFn !== undefined) return subsetFn;
    try {
        // 번들러(webpack)가 wasm 경로를 건드리지 않게 런타임 require 로 읽는다.
        // webpack 안에서는 __non_webpack_require__, tsx·node 에서는 createRequire.
        const req = typeof __non_webpack_require__ === "function" ? __non_webpack_require__ : createRequire(path.join(process.cwd(), "package.json"));
        subsetFn = req(path.join(process.cwd(), "node_modules", "subset-font")) as SubsetFn;
    } catch (e) {
        console.warn("[pdf] subset-font 를 못 읽어 글꼴 전체를 넣습니다:", (e as Error).message);
        subsetFn = null;
    }
    return subsetFn;
}

/** 늘 넣어 둘 글자: 영숫자·문장부호·원문자·자모 */
const BASE_CHARS =
    " !\"#$%&'()*+,-./0123456789:;<=>?@ABCDEFGHIJKLMNOPQRSTUVWXYZ[\\]^_`abcdefghijklmnopqrstuvwxyz{|}~" +
    "①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳ㄱㄴㄷㄹㅁㅂㅅㅇㅈㅊㅋㅌㅍㅎ가나다라마바사아자차카타파하" +
    "「」『』‘’“”·…→←↔○●□■△▲▶※~–—";

async function embed(doc: PDFDocument, file: string, text: string): Promise<PDFFont> {
    const full = readFont(file);
    const subset = getSubset();
    if (subset) {
        try {
            // 글자 바꿈·자간 표(GSUB/GPOS)는 뺀다. pdf-lib 은 너비를 잴 때만 자간을 반영하고
            // 그릴 때는 반영하지 않아 글자가 겹치기 때문.
            const bytes = await subset(full, text, { targetFormat: "truetype", dropTables: ["GSUB", "GPOS", "GDEF", "kern"] });
            return await doc.embedFont(bytes, { subset: false, features: NO_FEATURES });
        } catch (e) {
            console.warn("[pdf] 글꼴 줄이기 실패, 전체를 넣습니다:", (e as Error).message);
        }
    }
    return doc.embedFont(full, { subset: false, features: NO_FEATURES });
}

const NO_FEATURES = { kern: false, liga: false, calt: false, clig: false, dlig: false };

/** text: 문서에 쓰일 모든 글자(대충 모아도 됨. 빠진 글자는 □ 로 대신 그려진다). */
export async function loadFonts(doc: PDFDocument, text: string): Promise<Fonts> {
    doc.registerFontkit(fontkit);
    const chars = [...new Set(BASE_CHARS + text)].join("");
    const [reg, bold] = await Promise.all([embed(doc, "Pretendard-Regular.ttf", chars), embed(doc, "Pretendard-Bold.ttf", chars)]);
    return { reg, bold, has: new Set(reg.getCharacterSet()) };
}

// ───────── 글자 대체 ─────────

const CONSONANTS = "ㄱㄴㄷㄹㅁㅂㅅㅇㅈㅊㅋㅌㅍㅎ";
const SYLLABLES = "가나다라마바사아자차카타파하";

/** 글꼴에 없는 글자를 어떻게 그릴지. circled 면 동그라미 안에 inner. */
export function substitute(ch: string): { text: string; circled?: boolean } {
    const cp = ch.codePointAt(0)!;
    if (cp >= 0x3260 && cp <= 0x326d) return { text: CONSONANTS[cp - 0x3260], circled: true };
    if (cp >= 0x326e && cp <= 0x327b) return { text: SYLLABLES[cp - 0x326e], circled: true };
    if (cp >= 0x24d0 && cp <= 0x24e9) return { text: String.fromCharCode(0x61 + cp - 0x24d0), circled: true };
    if (cp >= 0x24b6 && cp <= 0x24cf) return { text: String.fromCharCode(0x41 + cp - 0x24b6), circled: true };
    if (cp >= 0x2460 && cp <= 0x2473) return { text: String(cp - 0x2460 + 1), circled: true };
    if (cp >= 0x3200 && cp <= 0x320d) return { text: `(${CONSONANTS[cp - 0x3200]})` };
    if (cp >= 0x320e && cp <= 0x321b) return { text: `(${SYLLABLES[cp - 0x320e]})` };
    const table: Record<string, string> = {
        "∼": "~",
        "◎": "○",
        "ㆍ": "·",
        "⋅": "·",
        "∙": "·",
        " ": " ",
        "​": "",
        "\t": " ",
    };
    if (ch in table) return { text: table[ch] };
    return { text: "□" };
}

// ───────── 글자열 ─────────

export interface Run {
    text: string;
    bold?: boolean;
    underline?: boolean;
    color?: RGB;
}

/** RichText("<u>밑줄</u>") → Run[] */
export function rich(s: string, base: Omit<Run, "text"> = {}): Run[] {
    const out: Run[] = [];
    const re = /<u>([\s\S]*?)<\/u>/g;
    let last = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(s))) {
        if (m.index > last) out.push({ ...base, text: s.slice(last, m.index) });
        out.push({ ...base, text: m[1], underline: true });
        last = m.index + m[0].length;
    }
    if (last < s.length) out.push({ ...base, text: s.slice(last) });
    return out.filter((r) => r.text.length > 0);
}

/** 한 줄 안의 그리기 조각 */
interface Piece {
    text: string;
    font: PDFFont;
    size: number;
    x: number;
    w: number;
    underline?: boolean;
    circled?: boolean;
    color?: RGB;
}

export interface Line {
    pieces: Piece[];
    width: number;
}

/** 글꼴에 있는 글자/없는 글자로 나눈 조각 */
function glyphPieces(text: string, font: PDFFont, size: number, fonts: Fonts): { text: string; w: number; circled?: boolean }[] {
    const out: { text: string; w: number; circled?: boolean }[] = [];
    let buf = "";
    const flush = () => {
        if (buf) out.push({ text: buf, w: font.widthOfTextAtSize(buf, size) });
        buf = "";
    };
    for (const ch of text) {
        if (ch === "\n") continue;
        if (fonts.has.has(ch.codePointAt(0)!)) {
            buf += ch;
            continue;
        }
        const sub = substitute(ch);
        if (sub.circled) {
            flush();
            out.push({ text: sub.text, w: size * 0.98, circled: true });
        } else {
            for (const c2 of sub.text) buf += fonts.has.has(c2.codePointAt(0)!) ? c2 : "?";
        }
    }
    flush();
    return out;
}

export function textWidth(runs: Run[], size: number, fonts: Fonts): number {
    let w = 0;
    for (const r of runs) for (const g of glyphPieces(r.text, r.bold ? fonts.bold : fonts.reg, size, fonts)) w += g.w;
    return w;
}

interface Token {
    run: Run;
    text: string;
    space: boolean;
}

function tokenize(runs: Run[]): (Token | "br")[] {
    const out: (Token | "br")[] = [];
    for (const run of runs) {
        const parts = run.text.split(/(\n)/);
        for (const part of parts) {
            if (part === "\n") {
                out.push("br");
                continue;
            }
            for (const m of part.matchAll(/(\s+)|([^\s]+)/g)) {
                if (m[1]) out.push({ run, text: " ", space: true });
                else out.push({ run, text: m[2], space: false });
            }
        }
    }
    return out;
}

/**
 * 어절 단위로 줄을 나눈다. 같은 어절 안에서 글자 모양이 바뀌면(밑줄 경계) 붙여서 다룬다.
 * firstIndent: 첫 줄 들여쓰기, hang: 둘째 줄부터 들여쓰기.
 */
export function layout(runs: Run[], width: number, size: number, fonts: Fonts, opts: { firstIndent?: number; hang?: number } = {}): Line[] {
    const lines: Line[] = [];
    const first = opts.firstIndent ?? 0;
    const hang = opts.hang ?? 0;
    let cur: Piece[] = [];
    let x = first;
    let pendingSpace: { run: Run; w: number } | null = null;
    const lineStart = () => (lines.length === 0 ? first : hang);
    const newLine = () => {
        lines.push({ pieces: cur, width: x });
        cur = [];
        x = lineStart();
        pendingSpace = null;
    };

    // 공백 없이 이어진 토큰들을 한 어절로 묶는다
    const tokens = tokenize(runs);
    const words: (Token[] | "br" | { space: Run })[] = [];
    let word: Token[] = [];
    for (const t of tokens) {
        if (t === "br" || t.space) {
            if (word.length) words.push(word);
            word = [];
            words.push(t === "br" ? "br" : { space: t.run });
        } else word.push(t);
    }
    if (word.length) words.push(word);

    const piecesOf = (w: Token[]) =>
        w.flatMap((t) => {
            const font = t.run.bold ? fonts.bold : fonts.reg;
            return glyphPieces(t.text, font, size, fonts).map((g) => ({ ...g, font, run: t.run }));
        });

    for (const w of words) {
        if (w === "br") {
            newLine();
            continue;
        }
        if ("space" in w) {
            if (cur.length) pendingSpace = { run: w.space, w: fonts.reg.widthOfTextAtSize(" ", size) };
            continue;
        }
        const ps = piecesOf(w);
        const ww = ps.reduce((s, p) => s + p.w, 0);
        const sp = pendingSpace ? pendingSpace.w : 0;
        if (cur.length && x + sp + ww > width) newLine();
        else if (pendingSpace && cur.length) {
            // 밑줄 친 구간 안의 공백은 밑줄을 잇는다
            const prev = cur[cur.length - 1];
            cur.push({ text: " ", font: fonts.reg, size, x, w: sp, underline: !!(prev.underline && pendingSpace.run.underline) });
            x += sp;
        }
        pendingSpace = null;
        if (ww > width - lineStart()) {
            // 너무 긴 어절: 글자 단위로 끊는다
            for (const p of ps) {
                for (const ch of p.circled ? [p.text] : [...p.text]) {
                    const cw = p.circled ? p.w : p.font.widthOfTextAtSize(ch, size);
                    if (cur.length && x + cw > width) newLine();
                    cur.push({ text: ch, font: p.font, size, x, w: cw, underline: p.run.underline, circled: p.circled, color: p.run.color });
                    x += cw;
                }
            }
            continue;
        }
        for (const p of ps) {
            cur.push({ text: p.text, font: p.font, size, x, w: p.w, underline: p.run.underline, circled: p.circled, color: p.run.color });
            x += p.w;
        }
    }
    if (cur.length || !lines.length) lines.push({ pieces: cur, width: x });
    return lines;
}

/** 줄 하나를 그린다. top 은 줄 상자의 위쪽 y(PDF 좌표), lh 는 줄 높이. */
export function drawLine(page: PDFPage, line: Line, x: number, top: number, lh: number, color: RGB = BLACK) {
    for (const p of line.pieces) {
        const size = p.size;
        const baseline = top - (lh - size) / 2 - size * 0.82;
        const c = p.color ?? color;
        if (p.circled) {
            const cx = x + p.x + p.w / 2;
            const cy = baseline + size * 0.34;
            const r = size * 0.43;
            page.drawEllipse({ x: cx, y: cy, xScale: r, yScale: r, borderColor: c, borderWidth: Math.max(0.45, size * 0.05) });
            const inner = p.text;
            const isize = inner.length > 1 ? size * 0.5 : size * 0.62;
            const iw = p.font.widthOfTextAtSize(inner, isize);
            page.drawText(inner, { x: cx - iw / 2, y: cy - isize * 0.36, size: isize, font: p.font, color: c });
        } else if (p.text.trim()) {
            page.drawText(p.text, { x: x + p.x, y: baseline, size, font: p.font, color: c });
        }
        if (p.underline) {
            const uy = baseline - size * 0.16;
            page.drawLine({ start: { x: x + p.x, y: uy }, end: { x: x + p.x + p.w, y: uy }, thickness: Math.max(0.5, size * 0.055), color: c });
        }
    }
}

export function drawLines(page: PDFPage, lines: Line[], x: number, top: number, lh: number, color?: RGB): number {
    let y = top;
    for (const l of lines) {
        drawLine(page, l, x, y, lh, color);
        y -= lh;
    }
    return top - y;
}
