import { careerExams, careerSubject, defaultReferences } from "../career";
import type { TextbookPage } from "../types";
import { readJson, getExamQuestions } from "./data";
import { formatProblem } from "./context";
import { UserError } from "./claude";
import { bookPages, readyBook, isBookId, listBooks } from "./books/store";
import { ensureTranscribed } from "./books/transcribe";

interface Index {
    standards: { code: string; start: number; end: number; goal: string; tip: string }[];
    questions: {
        exam: string;
        no: number;
        topic: string;
        codes: string;
        link: string;
        form: string;
        excerpt: string;
    }[];
}
type Source = { title: string; pages: { page: number; text: string }[] };
export interface References {
    ids: Set<string>;
    sources: Source[];
}
export async function prepareReferences(ids?: string[], signal?: AbortSignal): Promise<References> {
    const selected = new Set(
        ids ?? [
            ...defaultReferences,
            ...listBooks()
                .filter((b) => careerSubject(b.subject) && b.status === "ready")
                .map((b) => b.id),
        ],
    );
    const sources: Source[] = [];
    for (const id of selected) {
        if (defaultReferences.includes(id)) continue;
        if (!isBookId(id)) throw new UserError("참고 자료를 다시 선택해 주세요.", 400);
        const b = readyBook(id);
        if (b.textSource === "none") {
            const count = Math.min(8, b.pageCount);
            await ensureTranscribed(
                b,
                Array.from({ length: count }, (_, i) => 1 + Math.floor(((i + 0.5) * b.pageCount) / count)),
                signal,
            );
        }
        signal?.throwIfAborted();
        const pages = bookPages(id)
            .map((p) => ({
                page: p.pdfPage,
                text: p.lines
                    .map((l) => l.text)
                    .join(" ")
                    .trim(),
            }))
            .filter((p) => p.text);
        if (!pages.length)
            throw new UserError(
                b.title + "에서 내용을 읽을 수 없어요. 참고 자료에서 제외하거나 다시 올려 주세요.",
                422,
            );
        sources.push({ title: b.title, pages });
    }
    return { ids: selected, sources };
}
export function careerContext(focus: TextbookPage, title: string, refs: References, index = 0) {
    const data = readJson<Index>("textbook/career-references.json", { standards: [], questions: [] });
    const n = focus.printedPage ?? focus.pdfPage;
    const standard =
        data.standards.find((s) => n >= s.start && n <= s.end) ??
        data.standards.find(
            (s) =>
                s.code ===
                "[성직 " +
                    focus.unitId
                        ?.split("-")
                        .slice(0, 2)
                        .map((v) => v.padStart(2, "0"))
                        .join("-") +
                    "]",
        );
    const parts: string[] = [];
    if (standard && refs.ids.has("curriculum"))
        parts.push(
            "## 2022 개정 성취기준 " + standard.code + " " + standard.goal + "\n설계 참고: " + standard.tip,
        );
    const pool = data.questions
        .filter((q) => refs.ids.has(q.exam))
        .map((q) => ({
            q,
            rank:
                (standard && q.codes.includes(standard.code) ? 10 : 0) +
                (q.link === "주제 대응" || q.link === "편집 후보" ? 2 : 0) +
                Math.random(),
        }))
        .sort((a, b) => b.rank - a.rank);
    const updated = pool.find((x) => x.q.exam === "2610_고2");
    const examples = [...(updated ? [updated] : []), ...pool.filter((x) => x.q.exam !== "2610_고2")];
    if (examples.length < 3) examples.push(...pool.filter((x) => x !== updated && x.q.exam === "2610_고2"));
    if (updated)
        parts.push(
            "2026년 고2 10월 학평은 2028학년도 개정 형식의 한 사례다. 자료를 해석해서 개념을 적용하는 방식을 우선 참고한다. 특정 회차의 비중은 일반화하지 않는다.",
        );
    for (const { q } of examples.slice(0, 3)) {
        const source = q.excerpt || getExamQuestions(q.exam).find((e) => e.number === q.no)?.original;
        if (source)
            parts.push(
                "## 형식 예시 · " +
                    careerExams.find((e) => e.id === q.exam)?.title +
                    " " +
                    q.no +
                    "번 · " +
                    q.topic +
                    " " +
                    q.form +
                    "\n" +
                    (typeof source === "string" ? source : formatProblem(source)),
            );
    }
    const terms = [
        ...new Set((title + " " + focus.lines.map((l) => l.text).join(" ")).match(/[가-힣a-zA-Z0-9]{2,}/g) ?? []),
    ].slice(0, 60);
    for (const source of refs.sources) {
        const ranked = source.pages
            .map((p) => ({
                ...p,
                score: terms.reduce((v, t, i) => v + (p.text.includes(t) ? (i < 3 ? 6 : 1) : 0), 0),
            }))
            .sort((a, b) => b.score - a.score);
        const best =
            ranked[index % Math.max(1, ranked.slice(0, 3).filter((p) => p.score === ranked[0].score).length)];
        const limit = Math.max(180, Math.min(2400, Math.floor(12000 / refs.sources.length)));
        parts.push("## 보조 교재 " + source.title + " " + best.page + "쪽\n" + best.text.slice(0, limit));
    }
    return parts;
}
