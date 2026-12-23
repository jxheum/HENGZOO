/**
 * 근거 검증: 모델이 낸 인용문이 실제로 그 교과서 줄·조문에 있는지 코드로 대조한다.
 * 맞으면 줄 범위를 정확히 다시 잡고, 인용문을 원문 그대로 바꾸고, bbox·이미지·쪽 번호·법령 정보를 채운다.
 * 못 찾으면 이웃 쪽·다른 후보에서 찾아 고치고, 그래도 없으면 버린다.
 */
import type { BBox, Law, LawArticle, LawEvidence, TextbookEvidence, TextbookPage } from "@/lib/types";
import type { EvidenceOut } from "./schemas";
import { findLaw, normArticleNo, pageCorpusGet, type PageDoc } from "./search";
import { BUILTIN, pageOf, printedOf, type TextSource } from "./source";
import { buildIndex, locateQuote, type NormIndex } from "./text";

export interface VerifyStats {
    total: number;
    exact: number;
    repaired: number;
    fuzzy: number;
    dropped: number;
    droppedSamples: string[];
}

export function newStats(): VerifyStats {
    return { total: 0, exact: 0, repaired: 0, fuzzy: 0, dropped: 0, droppedSamples: [] };
}

export interface VerifyContext {
    /** 후보로 준 교과서 쪽 */
    pages: number[];
    /** 후보로 준 조문 (lawId, 조 번호) */
    articles: { lawId: string; no: string }[];
    stats: VerifyStats;
    /** 어느 교과서 색인으로 대조하나 (기본: 내장 책) */
    src?: TextSource;
}

// ───────── 교과서 ─────────

function pageDoc(src: TextSource, pdfPage: number): PageDoc | undefined {
    const c = pageCorpusGet(src);
    return c.docs.find((d) => d.page.pdfPage === pdfPage);
}

function clamp01(v: number): number {
    return Math.max(0, Math.min(1, v));
}

export function linesBBox(page: TextbookPage, lineStart: number, lineEnd: number): BBox {
    const ls = page.lines.filter((l) => l.n >= lineStart && l.n <= lineEnd);
    if (!ls.length) return [0, 0, 1, 1];
    let [x0, y0, x1, y1] = [1, 1, 0, 0];
    for (const l of ls) {
        x0 = Math.min(x0, l.bbox[0]);
        y0 = Math.min(y0, l.bbox[1]);
        x1 = Math.max(x1, l.bbox[2]);
        y1 = Math.max(y1, l.bbox[3]);
    }
    const px = 0.012;
    const py = 0.006;
    return [clamp01(x0 - px), clamp01(y0 - py), clamp01(x1 + px), clamp01(y1 + py)].map((v) => Math.round(v * 10000) / 10000) as BBox;
}

/**
 * 줄을 이을 때 띄어 쓸지. 교과서는 어절 중간에서도 줄을 바꾸므로("논리 / 력"),
 * 모델 인용문에서 그 자리가 붙어 있으면 붙이고, 아니면 띄운다.
 */
function joiner(prev: string, next: string, hint: string): string {
    const a = prev.replace(/\s+$/, "").slice(-2);
    const b = next.replace(/^\s+/, "").slice(0, 2);
    if (!a || !b) return " ";
    if (hint.includes(`${a} ${b}`)) return " ";
    if (hint.includes(`${a}${b}`)) return "";
    return " ";
}

/** 정규화 구간 → 원문 조각. fuzzy 면 어절 경계까지 넓힌다. hint 는 모델 인용문(줄 잇기 판단용). */
function originalText(parts: string[], idx: NormIndex, start: number, end: number, widen: boolean, hint = ""): string {
    const p0 = idx.part[start];
    const p1 = idx.part[end - 1];
    let c0 = idx.pos[start];
    let c1 = idx.pos[end - 1] + 1;
    // 시작 글자 앞에 붙은 여는 문장부호(「, ‘, “, ( 등)는 같이 가져간다.
    while (c0 > 0 && /[「『“‘(〈<\["']/.test(parts[p0][c0 - 1])) c0--;
    if (widen) {
        while (c0 > 0 && !/\s/.test(parts[p0][c0 - 1])) c0--;
        while (c1 < parts[p1].length && !/\s/.test(parts[p1][c1])) c1++;
    }
    // 끝 글자 뒤에 붙은 닫는 문장부호(., ”, ’, ), 」)는 같이 가져간다.
    while (c1 < parts[p1].length && /[.,”’)」』\]?!"']/.test(parts[p1][c1])) c1++;
    const out: string[] = [];
    for (let p = p0; p <= p1; p++) {
        const s = p === p0 ? c0 : 0;
        const e = p === p1 ? c1 : parts[p].length;
        out.push(parts[p].slice(s, e).trim());
    }
    let joined = "";
    for (const seg of out.filter(Boolean)) joined = joined ? joined + joiner(joined, seg, hint) + seg : seg;
    return joined;
}

function tryPage(doc: PageDoc, quote: string, near?: { start: number; end: number }) {
    const hint = quote.replace(/\s+/g, " ");
    const texts = doc.page.lines.map((l) => l.text);
    // 1) 모델이 말한 줄 범위 ±2줄 안
    if (near) {
        const lo = doc.page.lines.findIndex((l) => l.n >= near.start - 2);
        let hi = -1;
        doc.page.lines.forEach((l, i) => {
            if (l.n <= near.end + 2) hi = i;
        });
        if (lo >= 0 && hi >= lo) {
            const sub = buildIndex(texts.slice(lo, hi + 1));
            const hit = locateQuote(sub.text, quote);
            if (hit?.exact) return finish(doc, texts.slice(lo, hi + 1), sub, hit, lo, hint);
        }
    }
    // 2) 쪽 전체
    const hit = locateQuote(doc.idx.text, quote);
    if (hit) return finish(doc, texts, doc.idx, hit, 0, hint);
    return null;
}

function finish(
    doc: PageDoc,
    texts: string[],
    idx: NormIndex,
    hit: { spans: { start: number; end: number }[]; exact: boolean },
    lineOffset: number,
    hint: string,
) {
    const first = hit.spans[0];
    const last = hit.spans[hit.spans.length - 1];
    const li0 = idx.part[first.start] + lineOffset;
    const li1 = idx.part[last.end - 1] + lineOffset;
    const quote = hit.spans.map((s) => originalText(texts, idx, s.start, s.end, !hit.exact, hint)).join(" … ");
    return {
        page: doc.page,
        lineStart: doc.page.lines[li0].n,
        lineEnd: doc.page.lines[li1].n,
        quote,
        exact: hit.exact,
    };
}

export function verifyTextbook(ev: Extract<EvidenceOut, { type: "textbook" }>, ctx: VerifyContext): TextbookEvidence | null {
    ctx.stats.total++;
    const order: number[] = [];
    const src = ctx.src ?? BUILTIN;
    const push = (n: number) => {
        if (!order.includes(n) && pageOf(src, n)) order.push(n);
    };
    push(ev.pdfPage);
    push(ev.pdfPage - 1);
    push(ev.pdfPage + 1);
    for (const p of ctx.pages) push(p);

    let found: ReturnType<typeof tryPage> = null;
    // 정확 일치를 먼저 모든 후보에서, 그다음 느슨한 일치
    for (const pass of ["exact", "fuzzy"] as const) {
        for (const n of order) {
            const doc = pageDoc(src, n);
            if (!doc) continue;
            const r = tryPage(doc, ev.quote, n === ev.pdfPage ? { start: ev.lineStart, end: ev.lineEnd } : undefined);
            if (r && (pass === "fuzzy" || r.exact)) {
                found = r;
                break;
            }
        }
        if (found) break;
    }
    if (!found) {
        ctx.stats.dropped++;
        if (ctx.stats.droppedSamples.length < 8) ctx.stats.droppedSamples.push(`p${ev.pdfPage}[${ev.lineStart}-${ev.lineEnd}] ${ev.quote.slice(0, 60)}`);
        return null;
    }
    const sameSpot = found.page.pdfPage === ev.pdfPage && found.lineStart === ev.lineStart && found.lineEnd === ev.lineEnd;
    if (!found.exact) ctx.stats.fuzzy++;
    else if (sameSpot) ctx.stats.exact++;
    else ctx.stats.repaired++;
    const p = found.page;
    const out: TextbookEvidence = {
        type: "textbook",
        pdfPage: p.pdfPage,
        printedPage: printedOf(src, p),
        lineStart: found.lineStart,
        lineEnd: found.lineEnd,
        quote: found.quote,
        image: p.image,
        bbox: src.pageOnly ? [0, 0, 1, 1] : linesBBox(p, found.lineStart, found.lineEnd),
    };
    if (src.kind === "book") {
        out.bookId = src.bookId;
        out.bookTitle = src.title;
        if (src.pageOnly) out.pageOnly = true;
    }
    return out;
}

// ───────── 법령 ─────────

const CIRCLED = "①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳";

/** 원문 위치(글자)가 속한 항·호·목 */
export function clauseAt(text: string, charPos: number): string | undefined {
    const lines = text.split("\n");
    let pos = 0;
    let hang = "";
    let ho = "";
    let mok = "";
    for (const line of lines) {
        if (pos > charPos) break;
        const t = line.trim().replace(/^제\d+조(?:의\d+)?(?:\([^)]*\))?\s*/, "");
        const c = t ? CIRCLED.indexOf(t[0]) : -1;
        if (c >= 0) {
            hang = `제${c + 1}항`;
            ho = "";
            mok = "";
        } else {
            const mh = /^(\d+)(?:의(\d+))?\.\s/.exec(t);
            if (mh) {
                ho = `제${mh[1]}호${mh[2] ? `의${mh[2]}` : ""}`;
                mok = "";
            } else {
                const mm = /^([가-하])\.\s/.exec(t);
                if (mm) mok = `${mm[1]}목`;
            }
        }
        pos += line.length + 1;
    }
    const out = [hang, ho, mok].filter(Boolean).join(" ");
    return out || undefined;
}

function tryArticle(law: Law, a: LawArticle, quote: string) {
    const texts = [a.text];
    const idx = buildIndex(texts);
    const hit = locateQuote(idx.text, quote);
    if (!hit) return null;
    const q = hit.spans.map((s) => originalText(texts, idx, s.start, s.end, !hit.exact)).join(" … ");
    return { law, article: a, quote: q, exact: hit.exact, charPos: idx.pos[hit.spans[0].start] };
}

export function verifyLaw(ev: Extract<EvidenceOut, { type: "law" }>, ctx: VerifyContext): LawEvidence | null {
    ctx.stats.total++;
    // 선택과목(올린 책)에는 법령 근거를 달지 않는다.
    if (ctx.src && ctx.src.kind !== "builtin") {
        ctx.stats.dropped++;
        return null;
    }
    const law = findLaw(ev.lawId);
    const no = normArticleNo(ev.article);
    const tries: { law: Law; a: LawArticle }[] = [];
    const add = (l: Law | undefined, a: LawArticle | undefined) => {
        if (l && a && !tries.some((t) => t.law.id === l.id && t.a.no === a.no)) tries.push({ law: l, a });
    };
    if (law) {
        add(law, law.articles.find((a) => a.no === no));
        for (const c of ctx.articles) if (c.lawId === law.id) add(law, law.articles.find((a) => a.no === c.no));
    }
    for (const c of ctx.articles) {
        const l = findLaw(c.lawId);
        add(l, l?.articles.find((a) => a.no === c.no));
    }
    if (law) for (const a of law.articles) add(law, a);

    let found: ReturnType<typeof tryArticle> = null;
    for (const pass of ["exact", "fuzzy"] as const) {
        for (const t of tries) {
            const r = tryArticle(t.law, t.a, ev.quote);
            if (r && (pass === "fuzzy" || r.exact)) {
                found = r;
                break;
            }
        }
        if (found) break;
    }
    if (!found) {
        ctx.stats.dropped++;
        if (ctx.stats.droppedSamples.length < 8) ctx.stats.droppedSamples.push(`${ev.lawId} ${ev.article}: ${ev.quote.slice(0, 60)}`);
        return null;
    }
    const sameSpot = found.law.id === law?.id && found.article.no === no;
    if (!found.exact) ctx.stats.fuzzy++;
    else if (sameSpot) ctx.stats.exact++;
    else ctx.stats.repaired++;
    const clause = clauseAt(found.article.text, found.charPos);
    return {
        type: "law",
        lawId: found.law.id,
        lawName: found.law.name,
        article: found.article.no,
        articleTitle: found.article.title,
        ...(clause ? { clause } : {}),
        quote: found.quote,
        effectiveDate: found.law.effectiveDate,
    };
}

export function verifyEvidence(list: EvidenceOut[], ctx: VerifyContext): (TextbookEvidence | LawEvidence)[] {
    const out: (TextbookEvidence | LawEvidence)[] = [];
    const seen = new Set<string>();
    for (const ev of list) {
        const v = ev.type === "textbook" ? verifyTextbook(ev, ctx) : verifyLaw(ev, ctx);
        if (!v) continue;
        const key = v.type === "textbook" ? `t:${v.pdfPage}:${v.lineStart}:${v.lineEnd}` : `l:${v.lawId}:${v.article}:${v.quote}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push(v);
    }
    return out;
}
