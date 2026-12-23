import type {
    Analysis,
    Book,
    BookGenerateRequest,
    Cluster,
    Difficulty,
    Exam,
    ExamQuestion,
    Problem,
    SimilarCandidate,
    SimilarResponse,
    TocUnit,
} from "@/lib/types";
import type { AnalyzeStage, UploadPhase } from "./api";
import { ApiError } from "./api";
import { MOCK_BOOK, MOCK_BOOK_ID, mockBookAnalysis, mockBookProblems } from "./fixtures/books";
import { CLUSTERS, EXAMS, TOC } from "./fixtures/catalog";
import { QUESTIONS } from "./fixtures/questions";
import {
    GENERATED_ANALYSIS,
    GENERATED_PROBLEM,
    UPLOAD_ANALYSIS,
    UPLOAD_PROBLEM,
} from "./fixtures/userProblems";
import { plainText } from "./format";

/** 시연용 고정 데이터로 서버와 같은 모양을 돌려준다. (api.ts 가 mock 모드일 때만 불러온다) */

function wait(ms: number, signal?: AbortSignal): Promise<void> {
    return new Promise((resolve, reject) => {
        if (signal?.aborted) return reject(new DOMException("Aborted", "AbortError"));
        const t = window.setTimeout(resolve, ms);
        signal?.addEventListener(
            "abort",
            () => {
                window.clearTimeout(t);
                reject(new DOMException("Aborted", "AbortError"));
            },
            { once: true },
        );
    });
}

export async function mockToc(): Promise<TocUnit[]> {
    await wait(250);
    return TOC;
}

export async function mockExtract(bookId?: string): Promise<Problem> {
    await wait(1100);
    if (bookId) {
        // 선택과목: 예시 교과서의 코드 문제를 사진으로 넣은 것처럼 돌려준다.
        const [p] = mockBookProblems(`u-${Date.now().toString(36)}`, 2, bookId).slice(1);
        return { ...p, source: { type: "upload", bookId } };
    }
    return { ...UPLOAD_PROBLEM, id: `u-${Date.now().toString(36)}` };
}

export async function mockGenerate(input: { unitId?: string }): Promise<Problem> {
    await wait(1300);
    return {
        ...GENERATED_PROBLEM,
        id: `g-${Date.now().toString(36)}`,
        source: { type: "generated", unitId: input.unitId },
    };
}

const STAGES: AnalyzeStage[] = [
    { stage: "read", label: "문제 읽기" },
    { stage: "search", label: "교과서·법령에서 찾기" },
    { stage: "analyze", label: "선지별 근거 분석" },
    { stage: "verify", label: "인용문 대조" },
];

export async function mockAnalyze(
    problem: Problem,
    opts: { onStage?: (stage: AnalyzeStage) => void; signal?: AbortSignal },
): Promise<{ problem: Problem; analysis: Analysis }> {
    const isBook = problem.source.type !== "kice" && Boolean(problem.source.bookId);
    for (const stage of STAGES) {
        const s = isBook && stage.stage === "search" ? { ...stage, label: "올린 교과서에서 찾기" } : stage;
        opts.onStage?.(s);
        await wait(s.stage === "analyze" ? 1500 : 700, opts.signal);
    }
    const bookAnalysis =
        problem.source.type !== "kice" && problem.source.bookId ? mockBookAnalysis(problem.id) : null;
    const analysis =
        bookAnalysis ?? (problem.source.type === "generated" ? GENERATED_ANALYSIS : UPLOAD_ANALYSIS);
    return { problem: { ...problem, answer: analysis.answer }, analysis };
}

export async function mockBankQuestions(
    ids: string[],
): Promise<{ questions: ExamQuestion[]; exams: Exam[] }> {
    await wait(350);
    const questions = ids
        .map((id) => QUESTIONS.find((q) => q.id === id))
        .filter((q): q is ExamQuestion => Boolean(q));
    const examIds = new Set(questions.map((q) => q.examId));
    return { questions, exams: EXAMS.filter((e) => examIds.has(e.id)) };
}

export async function mockSimilar(input: {
    clusterIds: string[];
    difficulty: number;
    excludeIds?: string[];
}): Promise<SimilarResponse> {
    await wait(600);
    const exclude = new Set(input.excludeIds ?? []);
    const shared = new Map<string, string[]>();
    const clusters: SimilarResponse["clusters"] = [];

    for (const cid of input.clusterIds) {
        const cluster = CLUSTERS.find((c) => c.id === cid);
        if (!cluster) continue;
        const ids = cluster.questionIds.filter((id) => !exclude.has(id));
        ids.forEach((id) => shared.set(id, [...(shared.get(id) ?? []), cid]));
        if (ids.length) clusters.push({ id: cid, title: cluster.title, count: ids.length });
    }

    const candidates: SimilarCandidate[] = [...shared.entries()]
        .map(([id, sharedClusterIds]) => {
            const q = QUESTIONS.find((x) => x.id === id);
            if (!q) return null;
            const d: Difficulty = q.analysis.difficulty;
            const shown = q.revised ?? q.original;
            const candidate: SimilarCandidate = {
                id,
                examTitle: EXAMS.find((e) => e.id === q.examId)?.title ?? q.examId,
                number: q.number,
                revised: q.issues.length > 0,
                difficulty: d,
                relative: d < input.difficulty ? "easier" : d > input.difficulty ? "harder" : "same",
                sharedClusterIds,
                stem: plainText(shown.stem),
            };
            return candidate;
        })
        .filter((c): c is SimilarCandidate => c !== null)
        .sort(
            (a, b) =>
                b.sharedClusterIds.length - a.sharedClusterIds.length ||
                Math.abs(a.difficulty - input.difficulty) - Math.abs(b.difficulty - input.difficulty),
        );

    return { total: candidates.length, clusters, candidates };
}

export async function mockClusters(): Promise<Cluster[]> {
    await wait(200);
    return CLUSTERS;
}

/** 글자 몇 줄만 든 가장 작은 PDF. 내려받기 흐름을 확인하는 용도다. */
export async function mockPdf(ids: string[], variant: "original" | "revised"): Promise<Blob> {
    await wait(900);
    if (ids.length === 0) throw new ApiError("문항이 없어요.", 400);
    const lines = [
        `HangZOO mock PDF (${variant})`,
        ...ids.map((id, i) => `${i + 1}. ${id}`),
    ];
    const text = lines
        .map((l, i) => `BT /F1 ${i === 0 ? 16 : 12} Tf 72 ${760 - i * 26} Td (${l.replace(/[()\\]/g, "")}) Tj ET`)
        .join("\n");
    const objects = [
        "<< /Type /Catalog /Pages 2 0 R >>",
        "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
        `<< /Length ${text.length} >>\nstream\n${text}\nendstream`,
        "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ];
    let pdf = "%PDF-1.4\n";
    const offsets: number[] = [];
    objects.forEach((body, i) => {
        offsets.push(pdf.length);
        pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
    });
    const xref = pdf.length;
    pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
    offsets.forEach((o) => {
        pdf += `${String(o).padStart(10, "0")} 00000 n \n`;
    });
    pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
    return new Blob([pdf], { type: "application/pdf" });
}

// ───────────────────────── 선택과목 ─────────────────────────

/** 이 탭에서 "올린" 책. 새로 고치면 예시 책 한 권만 남는다. */
let uploaded: Book[] = [];
let removedDefault = false;

export async function mockBooks(): Promise<Book[]> {
    await wait(250);
    return [...uploaded, ...(removedDefault ? [] : [MOCK_BOOK])];
}

export async function mockBook(id: string): Promise<Book> {
    await wait(150);
    const book = [...uploaded, MOCK_BOOK].find((b) => b.id === id);
    if (!book) throw new ApiError("교과서를 찾지 못했어요.", 404);
    return book;
}

export async function mockDeleteBook(id: string): Promise<void> {
    await wait(200);
    if (id === MOCK_BOOK_ID) removedDefault = true;
    uploaded = uploaded.filter((b) => b.id !== id);
}

export async function mockUploadBook(
    input: { pdf: File; subject: string; title?: string },
    opts: { onPhase?: (p: UploadPhase) => void; signal?: AbortSignal },
): Promise<Book> {
    for (const percent of [0, 18, 41, 67, 88, 100]) {
        opts.onPhase?.({ phase: "upload", percent });
        await wait(260, opts.signal);
    }
    opts.onPhase?.({ phase: "index" });
    await wait(1800, opts.signal);
    const book: Book = {
        ...MOCK_BOOK,
        id: `mock-${Date.now().toString(36)}`,
        subject: input.subject,
        title: input.title?.trim() || input.pdf.name.replace(/\.pdf$/i, ""),
        fileName: input.pdf.name,
        createdAt: new Date().toISOString(),
    };
    uploaded = [book, ...uploaded];
    return book;
}

export async function mockBookGenerate(
    bookId: string,
    req: BookGenerateRequest,
    signal?: AbortSignal,
): Promise<{ setId: string; problems: Problem[] }> {
    await wait(req.count === 1 ? 1600 : 4200, signal);
    const setId = `set-${Date.now().toString(36)}`;
    if (req.count === 1) {
        // "한 문제 더": 다섯 개 가운데 아무거나 하나.
        const all = mockBookProblems(setId, 5, bookId);
        return { setId, problems: [all[Math.floor(Math.random() * all.length)]] };
    }
    return { setId, problems: mockBookProblems(setId, req.count, bookId) };
}
