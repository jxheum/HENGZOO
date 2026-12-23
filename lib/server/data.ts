/**
 * 서버 전용 데이터 로더. data/ 아래 JSON 을 fs 로 읽고 모듈 메모리에 캐시한다.
 * 파일이 아직 없거나 깨져 있으면 빈 값으로 돌려준다(빈 기출문제은행이어도 죽지 않게).
 * 데이터는 다른 작업자가 만드는 중일 수 있으므로 mtime 이 바뀌면 다시 읽는다.
 */
import fs from "node:fs";
import path from "node:path";
import type {
    Cluster,
    Exam,
    ExamQuestion,
    Law,
    TextbookPage,
    TocUnit,
} from "@/lib/types";

export const ROOT = process.cwd();
export const DATA_DIR = path.join(ROOT, "data");

interface CacheEntry {
    mtimeMs: number;
    size: number;
    value: unknown;
}
const cache = new Map<string, CacheEntry>();

/** JSON 파일을 읽는다. 없거나 깨졌으면 fallback. mtime 이 그대로면 캐시를 쓴다. */
export function readJson<T>(rel: string, fallback: T): T {
    const file = path.join(DATA_DIR, rel);
    let st: fs.Stats;
    try {
        st = fs.statSync(file);
    } catch {
        cache.delete(file);
        return fallback;
    }
    const hit = cache.get(file);
    if (hit && hit.mtimeMs === st.mtimeMs && hit.size === st.size) {
        return hit.value as T;
    }
    try {
        const value = JSON.parse(fs.readFileSync(file, "utf8")) as T;
        cache.set(file, { mtimeMs: st.mtimeMs, size: st.size, value });
        return value;
    } catch (e) {
        console.warn(`[data] ${rel} 를 읽지 못함:`, (e as Error).message);
        // 쓰는 중일 수 있으니 이전 값이 있으면 그것을 쓴다.
        return hit ? (hit.value as T) : fallback;
    }
}

// ───────── 교과서 ─────────

export function getPages(): TextbookPage[] {
    const v = readJson<TextbookPage[]>("textbook/pages.json", []);
    return Array.isArray(v) ? v : [];
}

let pageIndexFor: TextbookPage[] | null = null;
let pageIndex = new Map<number, TextbookPage>();
export function getPage(pdfPage: number): TextbookPage | undefined {
    const pages = getPages();
    if (pageIndexFor !== pages) {
        pageIndex = new Map(pages.map((p) => [p.pdfPage, p]));
        pageIndexFor = pages;
    }
    return pageIndex.get(pdfPage);
}

export function getToc(): TocUnit[] {
    const v = readJson<TocUnit[] | { units: TocUnit[] }>("textbook/toc.json", []);
    if (Array.isArray(v)) return v;
    if (v && Array.isArray((v as { units: TocUnit[] }).units)) return (v as { units: TocUnit[] }).units;
    return [];
}

// ───────── 법령 ─────────

export type LawSummary = Omit<Law, "articles">;

export function getLawIndex(): LawSummary[] {
    const v = readJson<LawSummary[]>("laws/index.json", []);
    if (Array.isArray(v) && v.length) return v;
    // index.json 이 없으면 폴더를 훑는다.
    try {
        return fs
            .readdirSync(path.join(DATA_DIR, "laws"))
            .filter((f) => f.endsWith(".json") && f !== "index.json")
            .map((f) => getLaw(f.replace(/\.json$/, "")))
            .filter((l): l is Law => !!l)
            .map(({ articles: _a, ...rest }) => rest);
    } catch {
        return [];
    }
}

export function getLaw(id: string): Law | undefined {
    if (!/^[a-z0-9-]+$/.test(id)) return undefined;
    const v = readJson<Law | null>(`laws/${id}.json`, null);
    return v && Array.isArray(v.articles) ? v : undefined;
}

export function getLaws(): Law[] {
    return getLawIndex()
        .map((s) => getLaw(s.id))
        .filter((l): l is Law => !!l);
}

// ───────── 기출 ─────────

export function getExams(): Exam[] {
    const v = readJson<Exam[]>("exams/exams.json", []);
    return Array.isArray(v) ? v : [];
}

export function getExamQuestions(examId: string): ExamQuestion[] {
    if (!/^[a-z0-9-]+$/.test(examId)) return [];
    const v = readJson<ExamQuestion[]>(`exams/${examId}.json`, []);
    return Array.isArray(v) ? v : [];
}

/** 모든 시험의 문항. exams.json 에 없는 시험 파일도 폴더에서 찾아 넣는다. */
export function getAllQuestions(): ExamQuestion[] {
    const ids = new Set(getExams().map((e) => e.id));
    try {
        for (const f of fs.readdirSync(path.join(DATA_DIR, "exams"))) {
            if (f.endsWith(".json") && f !== "exams.json") ids.add(f.replace(/\.json$/, ""));
        }
    } catch {
        /* 폴더 없음 */
    }
    const out: ExamQuestion[] = [];
    for (const id of [...ids].sort()) out.push(...getExamQuestions(id));
    return out;
}

export function getQuestion(id: string): ExamQuestion | undefined {
    const m = /^(.*)-(\d+)$/.exec(id);
    if (m) {
        const hit = getExamQuestions(m[1]).find((q) => q.id === id);
        if (hit) return hit;
    }
    return getAllQuestions().find((q) => q.id === id);
}

export function getClusters(): Cluster[] {
    const v = readJson<Cluster[] | { clusters: Cluster[] }>("clusters.json", []);
    if (Array.isArray(v)) return v;
    if (v && Array.isArray((v as { clusters: Cluster[] }).clusters)) return (v as { clusters: Cluster[] }).clusters;
    return [];
}

/** 저장소 기준 상대경로를 절대경로로. 저장소 밖으로 나가는 경로는 거부. */
export function repoPath(rel: string): string | null {
    const abs = path.resolve(ROOT, rel.replace(/^\/+/, ""));
    if (!abs.startsWith(ROOT + path.sep)) return null;
    return abs;
}
