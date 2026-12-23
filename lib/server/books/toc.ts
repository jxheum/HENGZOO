/**
 * 올린 교과서의 목차.
 * 1) PDF 책갈피(outline) — pdftohtml -xml 이 뽑아 준다.
 * 2) 없으면 Claude 한 번: 앞쪽의 '차례' 쪽 글 + 큰 글씨(제목 같은) 줄 목록 → 단원과 쪽.
 * 둘 다 검사(책 안의 쪽, 순서대로 증가, 형제끼리 안 겹침)를 통과해야 쓰고, 아니면 빈 배열.
 */
import { z } from "zod";
import type { TextbookPage, TocUnit } from "@/lib/types";
import { structured } from "../claude";
import { norm } from "../text";
import { run } from "./poppler";

export interface TocNode {
    level: number;
    title: string;
    pdfPage: number;
}

// ───────── 1. 책갈피 ─────────

export async function outlineFromPdf(file: string): Promise<TocNode[]> {
    let xml = "";
    try {
        xml = (await run("pdftohtml", ["-xml", "-i", "-q", "-stdout", "-f", "1", "-l", "1", file], { timeoutMs: 60_000 })).stdout;
    } catch {
        return [];
    }
    const start = xml.indexOf("<outline");
    if (start < 0) return [];
    const nodes: TocNode[] = [];
    let depth = 0;
    const re = /<outline>|<\/outline>|<item(?:\s+page="(\d+)")?\s*>([\s\S]*?)<\/item>/g;
    re.lastIndex = start;
    for (let m = re.exec(xml); m; m = re.exec(xml)) {
        if (m[0] === "<outline>") depth++;
        else if (m[0] === "</outline>") {
            depth--;
            if (depth <= 0) break;
        } else if (m[1]) {
            const title = m[2]
                .replace(/<[^>]+>/g, "")
                .replace(/&amp;/g, "&")
                .replace(/&lt;/g, "<")
                .replace(/&gt;/g, ">")
                .replace(/&quot;/g, '"')
                .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
                .replace(/\s+/g, " ")
                .trim();
            if (title) nodes.push({ level: depth, title, pdfPage: Number(m[1]) });
        }
    }
    // 맨 위가 책 제목 하나뿐이면 한 단계 내린다
    const tops = nodes.filter((n) => n.level === 1);
    if (tops.length === 1 && nodes.length > 2) return nodes.filter((n) => n.level > 1).map((n) => ({ ...n, level: n.level - 1 }));
    return nodes;
}

// ───────── 2. Claude ─────────

const TocOut = z.object({
    found: z.boolean(),
    units: z.array(
        z.object({
            level: z.number().int(),
            title: z.string(),
            printedPage: z.number().int().nullable(),
            pdfPage: z.number().int().nullable(),
        }),
    ),
});

function medianHeight(p: TextbookPage): number {
    const hs = p.lines.map((l) => l.bbox[3] - l.bbox[1]).sort((a, b) => a - b);
    return hs[Math.floor(hs.length / 2)] ?? 0;
}

/** 차례처럼 보이는 앞쪽 쪽들 */
function contentsPages(pages: TextbookPage[]): TextbookPage[] {
    return pages
        .slice(0, 20)
        .filter((p) => {
            const all = p.lines.map((l) => l.text).join("\n");
            if (/차\s*례|목\s*차|contents/i.test(all)) return true;
            return p.lines.filter((l) => /(\.{3,}|…{2,}|·{3,}|\s)\d{1,3}\s*$/.test(l.text)).length >= 6;
        })
        .slice(0, 4);
}

/** 제목 같은 줄: 그 쪽 보통 글씨보다 크거나 장·절 번호로 시작 */
function headingLines(pages: TextbookPage[]): string[] {
    const out: string[] = [];
    for (const p of pages) {
        const med = medianHeight(p);
        for (const l of p.lines) {
            const t = l.text.trim();
            const len = t.replace(/\s+/g, "").length;
            if (len < 2 || len > 45) continue;
            const big = med > 0 && l.bbox[3] - l.bbox[1] >= med * 1.3;
            const numbered = /^(제\s*\d+\s*[장절부편]|\d{1,2}(\.\d{1,2}){0,2}\.?\s+\S|[IVX]{1,4}\.\s|[Ⅰ-Ⅻ]\.?\s|chapter\s*\d+|단원\s*\d+|\d+\s*단원)/i.test(t);
            if (big || numbered) out.push(`pdf ${p.pdfPage}쪽: ${t}`);
            if (out.length >= 400) return out;
        }
    }
    return out;
}

const SYSTEM = `너는 교과서의 목차(단원 구조)를 정리하는 사람이다.
교과서 앞쪽의 '차례' 쪽 글과, 본문에서 큰 글씨·번호로 시작하는 제목 같은 줄 목록을 받는다.
단원 구조를 순서대로 units 에 적는다.
- level: 1 = 대단원(장), 2 = 중단원(절), 3 = 소단원. 보통 1~2단계면 충분하다. 학습 목표·탐구 활동·정리 문제 같은 꼭지는 넣지 않는다.
- title: 단원 번호를 포함한 제목 그대로(예: "1. 스택", "Ⅱ. 자료 구조의 기초").
- printedPage: 차례에 적힌 쪽 번호(책에 인쇄된 번호). 모르면 null.
- pdfPage: 제목 같은 줄 목록에서 그 단원 제목이 실제로 나오는 pdf 쪽을 찾을 수 있으면 그 쪽. 모르면 null.
- 차례도 없고 제목 줄로도 구조를 알 수 없으면 found 를 false, units 는 빈 배열로.
- 지어내지 않는다. 받은 글에 있는 단원만.`;

export async function tocFromClaude(pages: TextbookPage[], printedOffset: number, subject: string): Promise<TocNode[]> {
    const cps = contentsPages(pages);
    const heads = headingLines(pages);
    if (!cps.length && heads.length < 3) return [];
    const parts: string[] = [`과목: ${subject}\n총 ${pages.length}쪽. 인쇄 쪽 번호 = pdf 쪽 번호 + (${printedOffset}) 로 추정.`];
    if (cps.length) parts.push("## 차례로 보이는 쪽\n" + cps.map((p) => `<page pdf="${p.pdfPage}">\n${p.lines.map((l) => l.text).join("\n")}\n</page>`).join("\n"));
    if (heads.length) parts.push("## 제목 같은 줄\n" + heads.join("\n"));
    const { output } = await structured({
        task: "toc", label: "book-toc",
        system: SYSTEM,
        schema: TocOut,
        effort: "low",
        maxTokens: 16000,
        content: [{ type: "text", text: parts.join("\n\n") }],
    });
    if (!output.found) return [];
    // 쪽 번호 정하기: 제목 줄이 실제로 나오는 쪽 > 모델이 준 pdf 쪽 > 인쇄 쪽 - offset
    const pageNorm = pages.map((p) => p.lines.slice(0, 25).map((l) => norm(l.text)));
    const nodes: TocNode[] = [];
    for (const u of output.units) {
        const title = u.title.replace(/\s+/g, " ").trim();
        if (!title) continue;
        let pdf = u.pdfPage ?? (u.printedPage != null ? u.printedPage - printedOffset : null);
        const nt = norm(title);
        const bare = norm(title.replace(/^(제\s*\d+\s*[장절]|\d{1,2}(\.\d{1,2}){0,2}\.?|[IVX]{1,4}\.|[Ⅰ-Ⅻ]\.?)\s*/i, ""));
        const hits: number[] = [];
        if (nt.length >= 2) {
            pageNorm.forEach((ls, i) => {
                // 차례 쪽은 제외
                if (cps.some((c) => c.pdfPage === i + 1)) return;
                if (ls.some((l) => l === nt || (bare.length >= 2 && (l === bare || l.endsWith(bare)) && l.length <= bare.length + 6))) hits.push(i + 1);
            });
        }
        if (hits.length) {
            const target = pdf ?? hits[0];
            pdf = hits.sort((a, b) => Math.abs(a - target) - Math.abs(b - target))[0];
        }
        if (pdf == null) continue;
        nodes.push({ level: Math.max(1, Math.min(3, u.level)), title, pdfPage: pdf });
    }
    return nodes;
}

// ───────── 검사·변환 ─────────

/** 순서대로 나열된 마디 → TocUnit[]. 검사를 통과 못 하면 [] */
export function toTocUnits(nodes: TocNode[], pageCount: number): TocUnit[] {
    if (nodes.length < 2) return [];
    // 단계는 1부터 끊김 없이 (2 다음 바로 4 같은 건 3으로)
    const fixed: TocNode[] = [];
    for (const n of nodes) {
        const prevLevel = fixed.length ? fixed[fixed.length - 1].level : 0;
        fixed.push({ ...n, level: Math.max(1, Math.min(n.level, prevLevel + 1, 3)) });
    }
    if (fixed.some((n) => n.pdfPage < 1 || n.pdfPage > pageCount)) return [];
    // 문서 순서대로 쪽이 줄어들면 안 된다(조금이라도 거꾸로면 믿지 않는다)
    let bad = 0;
    for (let i = 1; i < fixed.length; i++) if (fixed[i].pdfPage < fixed[i - 1].pdfPage) bad++;
    if (bad > 0) return [];
    if (fixed.filter((n) => n.level === 1).length < 1) return [];

    const units: TocUnit[] = [];
    const counters = [0, 0, 0];
    const stack: TocUnit[] = [];
    for (const n of fixed) {
        counters[n.level - 1]++;
        for (let k = n.level; k < 3; k++) counters[k] = 0;
        const id = counters.slice(0, n.level).join("-");
        while (stack.length && stack[stack.length - 1].level >= n.level) stack.pop();
        const parent = stack[stack.length - 1];
        const u: TocUnit = {
            id,
            parentId: parent ? parent.id : null,
            level: n.level as 1 | 2 | 3,
            title: n.title,
            pdfPageStart: n.pdfPage,
            pdfPageEnd: pageCount,
        };
        units.push(u);
        stack.push(u);
    }
    // 끝 쪽: 같은 단계 이하의 다음 단원 시작 - 1 (같은 쪽에서 시작하면 그 쪽까지), 부모 범위 안
    units.forEach((u, i) => {
        const next = units.slice(i + 1).find((v) => v.level <= u.level);
        if (next) u.pdfPageEnd = Math.max(u.pdfPageStart, next.pdfPageStart - 1);
    });
    for (const u of units) {
        const parent = units.find((p) => p.id === u.parentId);
        if (parent) {
            u.pdfPageStart = Math.max(u.pdfPageStart, parent.pdfPageStart);
            u.pdfPageEnd = Math.min(u.pdfPageEnd, parent.pdfPageEnd);
        }
        if (u.pdfPageEnd < u.pdfPageStart) return [];
    }
    return units;
}
