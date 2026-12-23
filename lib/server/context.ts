/** 모델에게 줄 교과서 쪽·법령 조문·단원 목록 텍스트. */
import type { Law, LawArticle, Problem, TextbookPage, TocUnit } from "@/lib/types";
import { getToc } from "./data";
import { BUILTIN, printedOf, type TextSource, unitTitleIn } from "./source";

export function unitTitle(unitId: string | null | undefined, src: TextSource = BUILTIN): string {
    return unitTitleIn(src.toc(), unitId);
}

export function formatPage(p: TextbookPage, src: TextSource = BUILTIN): string {
    const printed = src.kind === "builtin" ? (p.printedPage ?? "?") : printedOf(src, p);
    const head = `<page pdfPage="${p.pdfPage}" printedPage="${printed}" unit="${p.unitId ?? ""}${p.unitId ? ` ${unitTitle(p.unitId, src)}` : ""}">`;
    const lines = p.lines.map((l) => `[${l.n}] ${l.text}`);
    return [head, ...lines, "</page>"].join("\n");
}

export function formatArticle(law: Law, a: LawArticle): string {
    return `<article lawId="${law.id}" law="${law.name}" no="${a.no}" title="${a.title}" effective="${law.effectiveDate}">\n${a.text.trim()}\n</article>`;
}

export function formatToc(units: TocUnit[] = getToc(), maxLevel = 2): string {
    return units
        .filter((u) => u.level <= maxLevel)
        .map((u) => `${"  ".repeat(u.level - 1)}${u.id} ${u.title} (pdf ${u.pdfPageStart}–${u.pdfPageEnd}쪽)`)
        .join("\n");
}

const CIRCLED = "①②③④⑤";

/** 모델에게 보여 줄 문제 원문. 자료 id 와 <보기> 항목 이름표를 드러낸다. */
export function formatProblem(p: Problem, withAnswer = true): string {
    const out: string[] = [`발문: ${p.stem}${p.points ? ` [${p.points}점]` : ""}`];
    for (const m of p.materials) {
        out.push(`\n<material id="${m.id}"${m.label ? ` label="${m.label}"` : ""}>`);
        for (const b of m.blocks) {
            switch (b.kind) {
                case "text":
                    out.push(b.text);
                    break;
                case "dialog":
                    for (const l of b.lines) out.push(`${l.speaker}: ${l.text}`);
                    break;
                case "table": {
                    out.push("[표]" + (b.table.caption ? ` ${b.table.caption}` : ""));
                    if (b.table.headers) out.push("| " + b.table.headers.join(" | ") + " |");
                    for (const r of b.table.rows) out.push("| " + r.join(" | ") + " |");
                    break;
                }
                case "items":
                    for (const it of b.items) out.push(`${it.label}. ${it.text}`);
                    break;
                case "image":
                    out.push(`[그림] ${b.alt}`);
                    break;
            }
        }
        out.push("</material>");
    }
    out.push("");
    for (const c of p.choices) out.push(`${CIRCLED[c.no - 1]} ${c.text}`);
    if (withAnswer && p.answer) out.push(`\n(공식 정답: ${CIRCLED[p.answer - 1]})`);
    return out.join("\n");
}
