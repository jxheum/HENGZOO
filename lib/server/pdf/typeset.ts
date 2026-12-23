/** 구조화된 Problem 을 시험지처럼 조판한다. 결과는 높이를 아는 블록 목록. */
import nodeFs from "node:fs";
import path from "node:path";
import { type PDFDocument, type PDFImage, type PDFPage, rgb } from "pdf-lib";
import type { Material, MaterialBlock, Problem } from "@/lib/types";
import { BLACK, drawLines, type Fonts, layout, type Line, rich, type Run, textWidth } from "./text";

export interface Block {
    height: number;
    /** 이 블록 앞에서 쪽을 넘겨도 되는지 */
    breakable?: boolean;
    draw: (page: PDFPage, x: number, top: number) => void;
}

export interface TypesetOpts {
    width: number;
    size: number;
    number?: number;
}

const CIRCLED = "①②③④⑤";
const LINE = 0.6;

function lh(size: number) {
    return size * 1.6;
}

/** 문단 블록 */
export function paragraph(runs: Run[], fonts: Fonts, width: number, size: number, opts: { firstIndent?: number; hang?: number; gapAfter?: number; color?: ReturnType<typeof rgb> } = {}): Block {
    const lines = layout(runs, width, size, fonts, opts);
    const h = lines.length * lh(size);
    return {
        height: h + (opts.gapAfter ?? 0),
        draw: (page, x, top) => drawLines(page, lines, x, top, lh(size), opts.color),
    };
}

export async function typesetProblem(doc: PDFDocument, p: Problem, fonts: Fonts, o: TypesetOpts): Promise<Block[]> {
    const { width, size } = o;
    const blocks: Block[] = [];

    // 발문: "7. 다음 … 것은? [3점]"
    const numStr = o.number != null ? `${o.number}. ` : "";
    const numW = textWidth([{ text: numStr, bold: true }], size, fonts);
    // 발문 끝에 이미 "[3점]" 이 붙어 있으면 떼고 points 로 다시 붙인다(두 번 찍히지 않게).
    const stemText = p.stem.replace(/\s*\[\s*\d\s*점\s*\]\s*$/, "");
    const stemRuns: Run[] = [{ text: numStr, bold: true }, ...rich(stemText)];
    if (p.points && p.points >= 3) stemRuns.push({ text: ` [${p.points}점]` });
    blocks.push(paragraph(stemRuns, fonts, width, size, { hang: numW, gapAfter: size * 0.6 }));

    for (const m of p.materials) {
        blocks.push(await materialBlock(doc, m, fonts, width, size));
    }
    blocks.push(choicesBlock(p, fonts, width, size));
    return blocks;
}

// ───────── 자료 상자 ─────────

async function materialBlock(doc: PDFDocument, m: Material, fonts: Fonts, width: number, size: number): Promise<Block> {
    const pad = size * 0.8;
    const inner = width - pad * 2;
    const parts: Block[] = [];
    for (const b of m.blocks) parts.push(await innerBlock(doc, b, fonts, inner, size));
    const gap = size * 0.4;
    const label = m.label?.trim();
    const labelText = label ? (/^[(<〈]/.test(label) ? label : `<${label}>`) : "";
    const topPad = pad + (labelText ? size * 0.3 : 0);
    const bodyH = parts.reduce((s, b) => s + b.height, 0) + gap * Math.max(0, parts.length - 1);
    const boxH = topPad + bodyH + pad;
    const outerGap = size * 0.7;
    return {
        height: boxH + outerGap + (labelText ? size * 0.5 : 0),
        draw: (page, x, top) => {
            const boxTop = top - (labelText ? size * 0.5 : 0);
            page.drawRectangle({ x, y: boxTop - boxH, width, height: boxH, borderColor: BLACK, borderWidth: LINE });
            if (labelText) {
                const lw = textWidth([{ text: labelText }], size, fonts) + size * 0.8;
                const lx = x + (width - lw) / 2;
                page.drawRectangle({ x: lx, y: boxTop - size * 0.6, width: lw, height: size * 1.2, color: rgb(1, 1, 1) });
                page.drawText(labelText, { x: lx + size * 0.4, y: boxTop - size * 0.35, size, font: fonts.reg, color: BLACK });
            }
            let y = boxTop - topPad;
            for (const b of parts) {
                b.draw(page, x + pad, y);
                y -= b.height + gap;
            }
        },
    };
}

async function innerBlock(doc: PDFDocument, b: MaterialBlock, fonts: Fonts, width: number, size: number): Promise<Block> {
    switch (b.kind) {
        case "text": {
            // 문단마다 따로 (글머리 기호가 있으면 내어쓰기)
            const paras = b.text.split(/\n/).filter((s) => s.trim());
            const blocks = paras.map((t) => {
                // 코드처럼 앞에 공백이 있으면 들여쓰기를 살린다
                const lead = /^ +/.exec(t)?.[0].length ?? 0;
                const indent = lead * fonts.reg.widthOfTextAtSize(" ", size) * 1.6;
                const body = t.slice(lead);
                const bullet = /^\s*([-•○·※▪◦]|\d+\)|\(\d+\)|[가-하]\.)\s*/.exec(body);
                const hang = indent + (bullet ? textWidth([{ text: bullet[0] }], size, fonts) : 0);
                return paragraph(rich(body), fonts, width, size, { firstIndent: indent, hang });
            });
            return stack(blocks, 0);
        }
        case "dialog": {
            const blocks = b.lines.map((l) => {
                const head = `${l.speaker}: `;
                const hw = textWidth([{ text: head, bold: true }], size, fonts);
                return paragraph([{ text: head, bold: true }, ...rich(l.text)], fonts, width, size, { hang: hw });
            });
            return stack(blocks, size * 0.15);
        }
        case "items": {
            const blocks = b.items.map((it) => {
                const head = `${it.label}. `;
                const hw = textWidth([{ text: head }], size, fonts);
                return paragraph([{ text: head }, ...rich(it.text)], fonts, width, size, { hang: hw });
            });
            return stack(blocks, size * 0.2);
        }
        case "table":
            return tableBlock(b.table, fonts, width, size);
        case "image":
            return imageBlock(doc, b, fonts, width, size);
    }
}

function stack(blocks: Block[], gap: number): Block {
    const h = blocks.reduce((s, b) => s + b.height, 0) + gap * Math.max(0, blocks.length - 1);
    return {
        height: h,
        draw: (page, x, top) => {
            let y = top;
            for (const b of blocks) {
                b.draw(page, x, y);
                y -= b.height + gap;
            }
        },
    };
}

// ───────── 표 ─────────

function tableBlock(t: Extract<MaterialBlock, { kind: "table" }>["table"], fonts: Fonts, width: number, size: number): Block {
    const fs = size * 0.95;
    const rows: { cells: string[]; head: boolean }[] = [];
    if (t.headers?.length) rows.push({ cells: t.headers, head: true });
    for (const r of t.rows) rows.push({ cells: r, head: false });
    const n = Math.max(1, ...rows.map((r) => r.cells.length));
    const cp = fs * 0.5; // 칸 안 여백
    // 칸 너비: 한 줄로 썼을 때 너비(natural)와 가장 긴 어절(min)
    const natural = new Array(n).fill(0);
    const minW = new Array(n).fill(fs * 2);
    for (const r of rows) {
        for (let c = 0; c < n; c++) {
            const s = (r.cells[c] ?? "").replace(/<\/?u>/g, "");
            const runs = [{ text: s, bold: r.head }];
            natural[c] = Math.max(natural[c], textWidth(runs, fs, fonts) + cp * 2);
            for (const w of s.split(/\s+/)) minW[c] = Math.max(minW[c], Math.min(width / n, textWidth([{ text: w, bold: r.head }], fs, fonts) + cp * 2));
        }
    }
    let colW: number[];
    const natSum = natural.reduce((a, b) => a + b, 0);
    if (natSum <= width) {
        colW = natural.map((v) => v + (width - natSum) / n);
    } else {
        const minSum = minW.reduce((a, b) => a + b, 0);
        const extra = Math.max(0, width - minSum);
        const want = natural.map((v, i) => Math.max(0, v - minW[i]));
        const wantSum = want.reduce((a, b) => a + b, 0) || 1;
        colW = minW.map((v, i) => v + (extra * want[i]) / wantSum);
        const s = colW.reduce((a, b) => a + b, 0);
        colW = colW.map((v) => (v * width) / s);
    }
    const lineH = fs * 1.45;
    const laid = rows.map((r) => {
        const cells = colW.map((w, c) => layout(rich(r.cells[c] ?? "", { bold: r.head }), w - cp * 2, fs, fonts));
        const h = Math.max(...cells.map((ls) => ls.length)) * lineH + cp * 1.4;
        return { cells, h, head: r.head };
    });
    const captionLines: Line[] = t.caption ? layout([{ text: t.caption, bold: true }], width, fs, fonts) : [];
    const capH = captionLines.length * lineH;
    const total = capH + laid.reduce((s, r) => s + r.h, 0);
    return {
        height: total,
        draw: (page, x, top) => {
            if (captionLines.length) drawLines(page, captionLines, x, top, lineH);
            let y = top - capH;
            for (const r of laid) {
                if (r.head) page.drawRectangle({ x, y: y - r.h, width, height: r.h, color: rgb(0.92, 0.92, 0.92) });
                let cx = x;
                r.cells.forEach((ls, c) => {
                    const textH = ls.length * lineH;
                    const centered = r.head || ls.length === 1;
                    const ty = y - (r.h - textH) / 2;
                    if (centered && ls.length === 1) {
                        const off = (colW[c] - ls[0].width) / 2;
                        drawLines(page, ls, cx + off, ty, lineH);
                    } else drawLines(page, ls, cx + cp, ty, lineH);
                    cx += colW[c];
                });
                y -= r.h;
            }
            // 격자
            const yTop = top - capH;
            const yBot = top - total;
            page.drawRectangle({ x, y: yBot, width, height: yTop - yBot, borderColor: BLACK, borderWidth: LINE });
            let yy = yTop;
            for (const r of laid.slice(0, -1)) {
                yy -= r.h;
                page.drawLine({ start: { x, y: yy }, end: { x: x + width, y: yy }, thickness: r.head ? LINE * 1.3 : LINE * 0.8, color: BLACK });
            }
            let xx = x;
            for (const w of colW.slice(0, -1)) {
                xx += w;
                page.drawLine({ start: { x: xx, y: yTop }, end: { x: xx, y: yBot }, thickness: LINE * 0.8, color: BLACK });
            }
        },
    };
}

// ───────── 그림 ─────────

async function imageBlock(doc: PDFDocument, b: Extract<MaterialBlock, { kind: "image" }>, fonts: Fonts, width: number, size: number): Promise<Block> {
    let img: PDFImage | null = null;
    try {
        let bytes: Buffer | null = null;
        let png = false;
        const m = /^data:image\/(png|jpe?g);base64,(.*)$/.exec(b.src);
        if (m) {
            bytes = Buffer.from(m[2], "base64");
            png = m[1] === "png";
        } else if (b.src.startsWith("/")) {
            const abs = path.join(process.cwd(), "public", b.src.replace(/^\/+/, ""));
            if (abs.startsWith(path.join(process.cwd(), "public")) && nodeFs.existsSync(abs)) {
                bytes = nodeFs.readFileSync(abs);
                png = /\.png$/i.test(abs);
            }
        }
        if (bytes) img = png ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);
    } catch {
        img = null;
    }
    if (!img) return paragraph([{ text: `[그림] ${b.alt}` }], fonts, width, size);
    const scale = Math.min(width / img.width, (size * 22) / img.height);
    const w = img.width * scale;
    const h = img.height * scale;
    const image = img;
    return {
        height: h,
        draw: (page, x, top) => page.drawImage(image, { x: x + (width - w) / 2, y: top - h, width: w, height: h }),
    };
}

// ───────── 선지 ─────────

function choicesBlock(p: Problem, fonts: Fonts, width: number, size: number): Block {
    const items = p.choices.map((c) => [{ text: `${CIRCLED[c.no - 1]} ` }, ...rich(c.text)] as Run[]);
    const widths = items.map((r) => textWidth(r, size, fonts));
    const gap = size * 0.8;
    const L = lh(size);
    for (const perRow of [5, 3]) {
        const cw = width / perRow;
        if (widths.every((w) => w <= cw - gap * 0.5)) {
            const rows = Math.ceil(items.length / perRow);
            const lines = items.map((r) => layout(r, cw, size, fonts)[0]);
            return {
                height: rows * L + size * 0.4,
                draw: (page, x, top) => {
                    lines.forEach((ln, i) => {
                        const row = Math.floor(i / perRow);
                        const col = i % perRow;
                        drawLines(page, [ln], x + col * cw, top - row * L, L);
                    });
                },
            };
        }
    }
    const hang = textWidth([{ text: "① " }], size, fonts);
    const blocks = items.map((r) => paragraph(r, fonts, width, size, { hang }));
    const s = stack(blocks, size * 0.1);
    return { height: s.height + size * 0.4, draw: s.draw };
}
