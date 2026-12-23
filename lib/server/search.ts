/**
 * 교과서 줄 색인·법령 조문에 대한 로컬 어휘 검색.
 * - 검색어(모델이 뽑은 용어·구절) 출현: 정규화 문자열(공백·문장부호 무시) 위에서 센다.
 * - 선지 원문과의 문자 3-gram 겹침: 모델이 검색어를 놓쳐도 선지 문장 자체로 찾게 한다.
 * 결과는 쪽 단위 후보(교과서)와 조 단위 후보(법령).
 */
import type { Law, LawArticle, Problem, TextbookPage } from "@/lib/types";
import { getLaws } from "./data";
import { BUILTIN, type TextSource } from "./source";
import { buildIndex, countOf, ngrams, norm, plain, type NormIndex } from "./text";

// ───────── 색인 ─────────

export interface PageDoc {
    page: TextbookPage;
    idx: NormIndex;
    grams: Set<string>;
}

export interface ArticleDoc {
    law: Law;
    article: LawArticle;
    text: string; // 정규화(제목+본문)
    grams: Set<string>;
}

interface Corpus<T> {
    docs: T[];
    gramDf: Map<string, number>;
}

const pageCorpora = new WeakMap<TextbookPage[], Corpus<PageDoc>>();

/** 교과서 색인(src)의 쪽 문서. pages 배열이 바뀌면(파일 갱신) 다시 만든다. */
export function pageCorpusGet(src: TextSource = BUILTIN): Corpus<PageDoc> {
    const pages = src.pages();
    const hit = pageCorpora.get(pages);
    if (hit) return hit;
    const docs = pages.map((page) => {
        const idx = buildIndex(page.lines.map((l) => l.text));
        return { page, idx, grams: new Set(ngrams(idx.text, 3)) };
    });
    const corpus = { docs, gramDf: dfOf(docs) };
    pageCorpora.set(pages, corpus);
    return corpus;
}

let lawCorpusKey = "";
let lawCorpus: Corpus<ArticleDoc> = { docs: [], gramDf: new Map() };

export function lawCorpusGet(): Corpus<ArticleDoc> {
    const laws = getLaws();
    const key = laws.map((l) => `${l.id}:${l.effectiveDate}:${l.articles.length}`).join("|");
    if (key === lawCorpusKey) return lawCorpus;
    const docs: ArticleDoc[] = [];
    for (const law of laws) {
        for (const article of law.articles) {
            const text = norm(`${article.title} ${article.text}`);
            docs.push({ law, article, text, grams: new Set(ngrams(text, 3)) });
        }
    }
    lawCorpus = { docs, gramDf: dfOf(docs) };
    lawCorpusKey = key;
    return lawCorpus;
}

function dfOf(docs: { grams: Set<string> }[]): Map<string, number> {
    const df = new Map<string, number>();
    for (const d of docs) for (const g of d.grams) df.set(g, (df.get(g) ?? 0) + 1);
    return df;
}

// ───────── 점수 ─────────

function docText(d: PageDoc | ArticleDoc): string {
    return "idx" in d ? d.idx.text : d.text;
}

/** 검색어 묶음으로 문서 점수. idf × (1+log 출현수). */
function termScores<T extends PageDoc | ArticleDoc>(docs: T[], terms: string[]): Float64Array {
    const scores = new Float64Array(docs.length);
    const N = docs.length || 1;
    for (const raw of new Set(terms.map(norm))) {
        if (raw.length < 2) continue;
        const counts = docs.map((d) => countOf(docText(d), raw));
        const df = counts.filter((c) => c > 0).length;
        if (!df) continue;
        // 너무 흔한 말(전체의 40% 이상)은 거의 무시
        const idf = Math.log(1 + N / df) * (df / N > 0.4 ? 0.1 : 1);
        // 긴 구절일수록 더 믿는다
        const lenBoost = Math.min(2, 0.6 + raw.length / 6);
        counts.forEach((c, i) => {
            if (c > 0) scores[i] += idf * lenBoost * (1 + Math.log(c));
        });
    }
    return scores;
}

/** 문장 하나와 문서의 3-gram 겹침(idf 가중, 0~1). */
function gramScores<T extends PageDoc | ArticleDoc>(c: Corpus<T>, sentence: string): Float64Array {
    const scores = new Float64Array(c.docs.length);
    const grams = [...new Set(ngrams(norm(sentence), 3))];
    if (!grams.length) return scores;
    const N = c.docs.length || 1;
    let total = 0;
    const w = grams.map((g) => {
        const df = c.gramDf.get(g) ?? 0;
        const v = df ? Math.log(1 + N / df) : 0;
        total += v;
        return v;
    });
    if (!total) return scores;
    c.docs.forEach((d, i) => {
        let s = 0;
        grams.forEach((g, k) => {
            if (d.grams.has(g)) s += w[k];
        });
        scores[i] = s / total;
    });
    return scores;
}

function topK(scores: Float64Array, k: number, min = 1e-9): number[] {
    return [...scores.keys()]
        .filter((i) => scores[i] > min)
        .sort((a, b) => scores[b] - scores[a])
        .slice(0, k);
}

function maxOf(a: Float64Array): number {
    let m = 0;
    for (const v of a) if (v > m) m = v;
    return m;
}

/** 0~1 로 정규화 */
function scaled(a: Float64Array): Float64Array {
    const m = maxOf(a);
    return m > 0 ? a.map((v) => v / m) : a;
}

// ───────── 검색어 계획 ─────────

export interface SearchPlan {
    /** 문제 전체에 걸친 핵심 용어 */
    terms: string[];
    /** 꼭 알아야 할 개념 이름 */
    concepts: string[];
    /** 선지·<보기> 항목별 검색어 */
    targets: { key: string; text: string; terms: string[] }[];
    /** 관련 단원 id (TOC) */
    unitIds: string[];
    /** 직접 떠오르는 법령·조문 */
    laws: { law: string; articles: string[] }[];
}

/** 모델 없이도 돌아가는 기본 계획: 선지·보기 항목 원문만으로 검색. */
export function basePlan(problem: Problem): SearchPlan {
    // "ㄱ, ㄴ" 같은 <보기> 조합 선지는 검색할 내용이 없으니 뺀다.
    const targets: SearchPlan["targets"] = problem.choices
        .filter((c) => !/^[\sㄱ-ㅎ,·.및]+$/.test(plain(c.text)))
        .map((c) => ({ key: `choice:${c.no}`, text: plain(c.text), terms: [] }));
    for (const m of problem.materials) {
        for (const b of m.blocks) {
            if (b.kind === "items") {
                for (const it of b.items) targets.push({ key: `item:${m.id}:${it.label}`, text: plain(it.text), terms: [] });
            }
        }
    }
    return { terms: [], concepts: [], targets, unitIds: [], laws: [] };
}

export function problemText(problem: Problem): string {
    const out: string[] = [problem.stem];
    for (const m of problem.materials) {
        if (m.label) out.push(`<${m.label}>`);
        for (const b of m.blocks) {
            switch (b.kind) {
                case "text":
                    out.push(b.text);
                    break;
                case "dialog":
                    for (const l of b.lines) out.push(`${l.speaker}: ${l.text}`);
                    break;
                case "table":
                    if (b.table.caption) out.push(b.table.caption);
                    if (b.table.headers) out.push(b.table.headers.join(" | "));
                    for (const r of b.table.rows) out.push(r.join(" | "));
                    break;
                case "items":
                    for (const it of b.items) out.push(`${it.label}. ${it.text}`);
                    break;
                case "image":
                    out.push(`[그림: ${b.alt}]`);
                    break;
            }
        }
    }
    for (const c of problem.choices) out.push(`${"①②③④⑤"[c.no - 1]} ${c.text}`);
    return out.join("\n");
}

// ───────── 검색 ─────────

export interface SearchResult {
    pages: { doc: PageDoc; score: number; why: string[] }[];
    articles: { doc: ArticleDoc; score: number; why: string[] }[];
}

export interface SearchLimits {
    maxPages: number;
    maxArticles: number;
}

export function search(
    problem: Problem,
    plan: SearchPlan,
    limits: SearchLimits = { maxPages: 14, maxArticles: 15 },
    src: TextSource = BUILTIN,
): SearchResult {
    return {
        pages: searchPages(problem, plan, limits.maxPages, src),
        // 법령은 성공적인 직업생활(내장 책)에서만
        articles: src.kind === "builtin" ? searchArticles(problem, plan, limits.maxArticles) : [],
    };
}

function searchPages(problem: Problem, plan: SearchPlan, maxPages: number, src: TextSource): SearchResult["pages"] {
    const c = pageCorpusGet(src);
    if (!c.docs.length) return [];
    const picked = new Map<number, { score: number; why: Set<string> }>();
    const add = (i: number, score: number, why: string) => {
        const e = picked.get(i) ?? { score: 0, why: new Set<string>() };
        e.score = Math.max(e.score, score);
        e.why.add(why);
        picked.set(i, e);
    };

    // 단원 가산점
    const unitBoost = new Float64Array(c.docs.length);
    if (plan.unitIds.length) {
        c.docs.forEach((d, i) => {
            const u = d.page.unitId ?? "";
            if (plan.unitIds.some((id) => u === id || u.startsWith(id + "-"))) unitBoost[i] = 0.25;
        });
    }

    // 1) 전체 점수: 핵심 용어 + 개념 + 문제 전문 3-gram
    const global = scaled(termScores(c.docs, [...plan.terms, ...plan.concepts]));
    const fullGram = scaled(gramScores(c, problemText(problem)));
    const overall = global.map((v, i) => v + 0.5 * fullGram[i] + unitBoost[i]);

    // 2) 선지·항목마다 상위 2쪽은 반드시 넣는다(선지마다 근거 후보가 있게).
    const perTarget: { i: number; s: number; key: string }[][] = [];
    for (const t of plan.targets) {
        const ts = scaled(termScores(c.docs, t.terms));
        const gs = scaled(gramScores(c, t.text));
        const s = ts.map((v, i) => v + 0.7 * gs[i] + 0.5 * unitBoost[i] + 0.15 * global[i]);
        perTarget.push(topK(s, 2).map((i) => ({ i, s: s[i], key: t.key })));
    }
    // 3) 개념마다 상위 1쪽
    for (const concept of plan.concepts) {
        const s = termScores(c.docs, [concept]).map((v, i) => v * (1 + unitBoost[i]));
        for (const i of topK(s, 1)) add(i, overall[i], `concept:${concept}`);
    }
    // 선지별 1순위 → 2순위 순서로 채운다
    for (const rank of [0, 1]) {
        for (const list of perTarget) {
            const hit = list[rank];
            if (!hit) continue;
            if (picked.size >= maxPages && !picked.has(hit.i)) continue;
            add(hit.i, overall[hit.i] + hit.s * 0.01, hit.key);
        }
    }
    // 4) 남은 자리는 전체 점수 순
    for (const i of topK(overall, maxPages * 2)) {
        if (picked.size >= maxPages) break;
        add(i, overall[i], "overall");
    }
    return [...picked.entries()]
        .slice(0, maxPages)
        .map(([i, e]) => ({ doc: c.docs[i], score: e.score, why: [...e.why] }))
        .sort((a, b) => a.doc.page.pdfPage - b.doc.page.pdfPage);
}

/** "제17조", "17조", "제 43 조의 2" → "제17조" / "제43조의2" */
export function normArticleNo(s: string): string {
    const m = /제?\s*(\d+)\s*조(?:\s*의\s*(\d+))?/.exec(s);
    if (!m) return s.replace(/\s+/g, "");
    return `제${m[1]}조${m[2] ? `의${m[2]}` : ""}`;
}

export function findLaw(nameOrId: string): Law | undefined {
    const laws = getLaws();
    const n = norm(nameOrId);
    return (
        laws.find((l) => l.id === nameOrId) ??
        laws.find((l) => norm(l.name) === n) ??
        laws.find((l) => l.short && norm(l.short) === n) ??
        laws.find((l) => norm(l.name).startsWith(n) || n.startsWith(norm(l.name)))
    );
}

function searchArticles(problem: Problem, plan: SearchPlan, maxArticles: number): SearchResult["articles"] {
    const c = lawCorpusGet();
    if (!c.docs.length) return [];
    const picked = new Map<number, { score: number; why: Set<string> }>();
    const add = (i: number, score: number, why: string) => {
        const e = picked.get(i) ?? { score: 0, why: new Set<string>() };
        e.score = Math.max(e.score, score);
        e.why.add(why);
        picked.set(i, e);
    };

    // 1) 모델이 직접 짚은 조문
    for (const ref of plan.laws) {
        const law = findLaw(ref.law);
        if (!law) continue;
        for (const a of ref.articles) {
            const no = normArticleNo(a);
            const i = c.docs.findIndex((d) => d.law.id === law.id && d.article.no === no);
            if (i >= 0) add(i, 10, `ref:${law.id}:${no}`);
        }
    }
    // 2) 용어·문장 점수. 짚은 법령에 속한 조문은 가산.
    const lawBoost = new Float64Array(c.docs.length);
    const refLaws = new Set(plan.laws.map((r) => findLaw(r.law)?.id).filter(Boolean));
    c.docs.forEach((d, i) => {
        if (refLaws.has(d.law.id)) lawBoost[i] = 0.2;
    });
    const global = scaled(termScores(c.docs, [...plan.terms, ...plan.concepts]));
    const overall = global.map((v, i) => v + lawBoost[i]);
    for (const t of plan.targets) {
        const ts = scaled(termScores(c.docs, t.terms));
        const gs = gramScores(c, t.text);
        const s = ts.map((v, i) => v + 1.2 * gs[i] + lawBoost[i] + 0.1 * global[i]);
        const best = maxOf(s);
        // 법과 무관한 선지에는 억지로 조문을 붙이지 않는다.
        for (const i of topK(s, 2)) if (s[i] >= 0.6 && s[i] >= best * 0.6) add(i, overall[i] + 1, t.key);
    }
    const best = maxOf(overall);
    for (const i of topK(overall, maxArticles * 2)) {
        if (picked.size >= maxArticles) break;
        if (overall[i] < best * 0.35) break;
        add(i, overall[i], "overall");
    }
    return [...picked.entries()]
        .sort((a, b) => b[1].score - a[1].score)
        .slice(0, maxArticles)
        .map(([i, e]) => ({ doc: c.docs[i], score: e.score, why: [...e.why] }));
}
