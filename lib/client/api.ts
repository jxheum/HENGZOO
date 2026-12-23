import type {
    Analysis,
    AnalyzeEvent,
    Book,
    BookGenerateRequest,
    Cluster,
    Exam,
    ExamQuestion,
    Problem,
    SimilarResponse,
    TocUnit,
} from "@/lib/types";
import { STORAGE_KEYS } from "./storage";

/**
 * 서버 API 창구. docs/DESIGN.md 의 표와 1:1.
 * mock 모드에서는 lib/client/mock.ts 의 고정 데이터로 같은 모양을 돌려준다.
 */

export type AnalyzeStage = Extract<AnalyzeEvent, { event: "stage" }>["data"];

export class ApiError extends Error {
    status: number;
    constructor(message: string, status = 0) {
        super(message);
        this.name = "ApiError";
        this.status = status;
    }
}

const OFFLINE = "서버에 연결하지 못했어요. 잠시 뒤에 다시 시도해 주세요.";

// ───────────────────────── mock 모드 ─────────────────────────

/**
 * 켜는 법 (기본은 꺼짐):
 *   - 주소에 `?mock=1` (그 뒤로 이 브라우저에 기억. `?mock=0` 으로 끔)
 *   - 또는 `NEXT_PUBLIC_MOCK=1` 로 빌드·실행
 */
export function isMock(): boolean {
    if (process.env.NEXT_PUBLIC_MOCK === "1") return true;
    if (typeof window === "undefined") return false;
    try {
        const q = new URLSearchParams(window.location.search).get("mock");
        if (q === "1") window.localStorage.setItem(STORAGE_KEYS.mock, "1");
        if (q === "0") window.localStorage.removeItem(STORAGE_KEYS.mock);
        return window.localStorage.getItem(STORAGE_KEYS.mock) === "1";
    } catch {
        return false;
    }
}

const mock = () => import("./mock");

// ───────────────────────── 공통 ─────────────────────────

async function request(input: string, init?: RequestInit): Promise<Response> {
    let res: Response;
    try {
        res = await fetch(input, init);
    } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") throw err;
        throw new ApiError(OFFLINE);
    }
    if (!res.ok) throw new ApiError(await errorMessage(res), res.status);
    return res;
}

async function errorMessage(res: Response): Promise<string> {
    try {
        const body: unknown = await res.clone().json();
        if (typeof body === "object" && body !== null && "error" in body) {
            const msg = (body as { error: unknown }).error;
            if (typeof msg === "string" && msg.trim()) return msg;
        }
    } catch {
        // JSON 이 아니면 아래 기본 문장
    }
    if (res.status === 404) return "아직 준비되지 않은 기능이에요.";
    if (res.status === 413) return "파일이 너무 커요.";
    return "요청을 처리하지 못했어요. 다시 시도해 주세요.";
}

async function getJson<T>(url: string, signal?: AbortSignal): Promise<T> {
    const res = await request(url, { signal, headers: { Accept: "application/json" } });
    return (await res.json()) as T;
}

async function postJson<T>(url: string, body: unknown, signal?: AbortSignal): Promise<T> {
    const res = await request(url, {
        method: "POST",
        signal,
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(body),
    });
    return (await res.json()) as T;
}

// ───────────────────────── 교과서 ─────────────────────────

/** GET /api/textbook/toc → { units } */
export async function getToc(signal?: AbortSignal): Promise<TocUnit[]> {
    if (isMock()) return (await mock()).mockToc();
    const { units } = await getJson<{ units: TocUnit[] }>("/api/textbook/toc", signal);
    return units;
}

// ───────────────────────── 문제 넣기 ─────────────────────────

/**
 * POST /api/problems/extract (multipart, 필드 이름 `image`, 선택 `bookId`) → { problem }
 * bookId 를 주면 선택과목: 그 교과서를 근거로 분석할 문제가 된다.
 */
export async function extractProblem(image: Blob, signal?: AbortSignal, bookId?: string): Promise<Problem> {
    if (isMock()) return (await mock()).mockExtract(bookId);
    const form = new FormData();
    const name = image instanceof File && image.name ? image.name : "problem.jpg";
    form.append("image", image, name);
    if (bookId) form.append("bookId", bookId);
    const res = await request("/api/problems/extract", { method: "POST", body: form, signal });
    const { problem } = (await res.json()) as { problem: Problem };
    return problem;
}

/** POST /api/problems/generate { unitId?, hint? } → { problem } */
export async function generateProblem(
    input: { unitId?: string; hint?: string },
    signal?: AbortSignal,
): Promise<Problem> {
    if (isMock()) return (await mock()).mockGenerate(input);
    const body: { unitId?: string; hint?: string } = {};
    if (input.unitId) body.unitId = input.unitId;
    if (input.hint?.trim()) body.hint = input.hint.trim();
    const { problem } = await postJson<{ problem: Problem }>("/api/problems/generate", body, signal);
    return problem;
}

// ───────────────────────── 분석 (SSE) ─────────────────────────

/**
 * POST /api/analyze { problem } → `event: <name>\ndata: <json>\n\n` 의 흐름.
 * stage 가 올 때마다 onStage 를 부르고, done 이 오면 그 값을 돌려준다.
 */
export async function analyzeProblem(
    problem: Problem,
    opts: { onStage?: (stage: AnalyzeStage) => void; signal?: AbortSignal } = {},
): Promise<{ problem: Problem; analysis: Analysis }> {
    if (isMock()) return (await mock()).mockAnalyze(problem, opts);

    const res = await request("/api/analyze", {
        method: "POST",
        signal: opts.signal,
        headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
        body: JSON.stringify({ problem }),
    });
    if (!res.body) throw new ApiError("분석 결과를 받지 못했어요.");

    for await (const ev of readEvents(res.body)) {
        if (ev.event === "stage") opts.onStage?.(ev.data);
        else if (ev.event === "done") return ev.data;
        else if (ev.event === "error") {
            throw new ApiError(ev.data.message || "분석하지 못했어요. 다시 시도해 주세요.");
        }
    }
    throw new ApiError("분석이 끝나기 전에 연결이 끊겼어요. 다시 시도해 주세요.");
}

async function* readEvents(body: ReadableStream<Uint8Array>): AsyncGenerator<AnalyzeEvent> {
    const reader = body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    try {
        for (;;) {
            const { value, done } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true }).replace(/\r\n?/g, "\n");
            let cut: number;
            while ((cut = buffer.indexOf("\n\n")) !== -1) {
                const ev = parseEvent(buffer.slice(0, cut));
                buffer = buffer.slice(cut + 2);
                if (ev) yield ev;
            }
        }
        buffer += decoder.decode().replace(/\r\n?/g, "\n");
        const tail = parseEvent(buffer);
        if (tail) yield tail;
    } finally {
        reader.cancel().catch(() => {});
    }
}

export function parseEvent(block: string): AnalyzeEvent | null {
    let event = "";
    const data: string[] = [];
    for (const line of block.split("\n")) {
        if (!line || line.startsWith(":")) continue;
        const colon = line.indexOf(":");
        const field = colon === -1 ? line : line.slice(0, colon);
        const value = colon === -1 ? "" : line.slice(colon + 1).replace(/^ /, "");
        if (field === "event") event = value;
        else if (field === "data") data.push(value);
    }
    if (!event || data.length === 0) return null;
    if (event !== "stage" && event !== "done" && event !== "error") return null;
    try {
        return { event, data: JSON.parse(data.join("\n")) } as AnalyzeEvent;
    } catch {
        return null;
    }
}

// ───────────────────────── 기출문제은행 ─────────────────────────

const ID_BATCH = 40;

/** GET /api/bank/questions?ids=a,b → { questions, exams } */
export async function getBankQuestions(
    ids: string[],
    signal?: AbortSignal,
): Promise<{ questions: ExamQuestion[]; exams: Exam[] }> {
    const unique = [...new Set(ids)];
    if (unique.length === 0) return { questions: [], exams: [] };
    if (isMock()) return (await mock()).mockBankQuestions(unique);

    const batches: string[][] = [];
    for (let i = 0; i < unique.length; i += ID_BATCH) batches.push(unique.slice(i, i + ID_BATCH));
    const parts = await Promise.all(
        batches.map((batch) =>
            getJson<{ questions: ExamQuestion[]; exams: Exam[] }>(
                `/api/bank/questions?ids=${batch.map(encodeURIComponent).join(",")}`,
                signal,
            ),
        ),
    );
    const exams = new Map<string, Exam>();
    parts.forEach((p) => p.exams.forEach((e) => exams.set(e.id, e)));
    return { questions: parts.flatMap((p) => p.questions), exams: [...exams.values()] };
}

/** POST /api/bank/similar { clusterIds, difficulty, excludeIds? } → SimilarResponse */
export async function getSimilar(
    input: { clusterIds: string[]; difficulty: number; excludeIds?: string[] },
    signal?: AbortSignal,
): Promise<SimilarResponse> {
    if (isMock()) return (await mock()).mockSimilar(input);
    const body: { clusterIds: string[]; difficulty: number; excludeIds?: string[] } = {
        clusterIds: input.clusterIds,
        difficulty: input.difficulty,
    };
    if (input.excludeIds?.length) body.excludeIds = input.excludeIds;
    return postJson<SimilarResponse>("/api/bank/similar", body, signal);
}

/** POST /api/bank/pdf { ids, variant } → application/pdf */
export async function getBankPdf(
    ids: string[],
    variant: "original" | "revised",
    signal?: AbortSignal,
): Promise<Blob> {
    if (isMock()) return (await mock()).mockPdf(ids, variant);
    const res = await request("/api/bank/pdf", {
        method: "POST",
        signal,
        headers: { "Content-Type": "application/json", Accept: "application/pdf" },
        body: JSON.stringify({ ids, variant }),
    });
    const blob = await res.blob();
    if (blob.size === 0) throw new ApiError("빈 PDF를 받았어요. 다시 시도해 주세요.");
    return blob;
}

/** GET /api/bank/clusters → { clusters } */
export async function getClusters(signal?: AbortSignal): Promise<Cluster[]> {
    if (isMock()) return (await mock()).mockClusters();
    const { clusters } = await getJson<{ clusters: Cluster[] }>("/api/bank/clusters", signal);
    return clusters;
}

// ───────────────────────── 선택과목: 올린 교과서 ─────────────────────────

/** GET /api/books → { books } (최근 순) */
export async function getBooks(signal?: AbortSignal): Promise<Book[]> {
    if (isMock()) return (await mock()).mockBooks();
    const { books } = await getJson<{ books: Book[] }>("/api/books", signal);
    return books;
}

/** GET /api/books/[id] → { book } */
export async function getBook(id: string, signal?: AbortSignal): Promise<Book> {
    if (isMock()) return (await mock()).mockBook(id);
    const { book } = await getJson<{ book: Book }>(`/api/books/${encodeURIComponent(id)}`, signal);
    return book;
}

/** DELETE /api/books/[id] → { ok: true } */
export async function deleteBook(id: string): Promise<void> {
    if (isMock()) return (await mock()).mockDeleteBook(id);
    await request(`/api/books/${encodeURIComponent(id)}`, { method: "DELETE" });
}

export type UploadPhase =
    | { phase: "upload"; percent: number } // 파일을 보내는 중 (0~100)
    | { phase: "index" }; // 서버가 쪽을 읽어 색인을 만드는 중

/**
 * POST /api/books (multipart `pdf`, `subject`, `title?`) → { book }
 * 보내는 동안은 진행률을, 다 보낸 뒤에는 색인 중임을 알려 준다.
 * 서버가 `status: "indexing"` 으로 먼저 답하면 끝날 때까지 GET 으로 확인한다.
 */
export async function uploadBook(
    input: { pdf: File; subject: string; title?: string },
    opts: { onPhase?: (p: UploadPhase) => void; signal?: AbortSignal } = {},
): Promise<Book> {
    if (isMock()) return (await mock()).mockUploadBook(input, opts);

    const form = new FormData();
    form.append("pdf", input.pdf, input.pdf.name);
    form.append("subject", input.subject);
    if (input.title?.trim()) form.append("title", input.title.trim());

    // fetch 는 올리는 진행률을 알려 주지 않아서 XMLHttpRequest 를 쓴다.
    let book = await new Promise<Book>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open("POST", "/api/books");
        xhr.responseType = "json";
        xhr.setRequestHeader("Accept", "application/json");
        xhr.upload.onprogress = (e) => {
            if (e.lengthComputable) {
                opts.onPhase?.({ phase: "upload", percent: Math.round((e.loaded / e.total) * 100) });
            }
        };
        xhr.upload.onload = () => opts.onPhase?.({ phase: "index" });
        xhr.onload = () => {
            const body = xhr.response as { book?: Book; error?: string } | null;
            if (xhr.status >= 200 && xhr.status < 300 && body?.book) resolve(body.book);
            else {
                const fallback =
                    xhr.status === 413 ? "파일이 너무 커요." : "교과서를 올리지 못했어요. 다시 시도해 주세요.";
                reject(new ApiError(body?.error?.trim() || fallback, xhr.status));
            }
        };
        xhr.onerror = () => reject(new ApiError(OFFLINE));
        xhr.onabort = () => reject(new DOMException("Aborted", "AbortError"));
        opts.signal?.addEventListener("abort", () => xhr.abort(), { once: true });
        opts.onPhase?.({ phase: "upload", percent: 0 });
        xhr.send(form);
    });

    // 색인이 오래 걸리는 책: 끝날 때까지 2초마다 확인 (최대 15분).
    const deadline = Date.now() + 15 * 60_000;
    while (book.status === "indexing") {
        opts.onPhase?.({ phase: "index" });
        if (Date.now() > deadline) throw new ApiError("교과서를 읽는 데 너무 오래 걸려요. 잠시 뒤에 다시 확인해 주세요.");
        await sleep(2000, opts.signal);
        book = await getBook(book.id, opts.signal);
    }
    if (book.status === "error") {
        throw new ApiError(book.error?.trim() || "교과서를 읽지 못했어요. 다른 PDF로 시도해 주세요.");
    }
    return book;
}

/**
 * POST /api/books/[id]/generate (multipart `json` = BookGenerateRequest, `notes` = 필기 사진 여러 장)
 * → { setId, problems }
 */
export async function generateFromBook(
    bookId: string,
    req: BookGenerateRequest,
    notes: Blob[] = [],
    signal?: AbortSignal,
): Promise<{ setId: string; problems: Problem[] }> {
    if (isMock()) return (await mock()).mockBookGenerate(bookId, req, signal);
    const form = new FormData();
    form.append("json", JSON.stringify(req));
    notes.forEach((n, i) => {
        const name = n instanceof File && n.name ? n.name : `note-${i + 1}.jpg`;
        form.append("notes", n, name);
    });
    const res = await request(`/api/books/${encodeURIComponent(bookId)}/generate`, {
        method: "POST",
        body: form,
        signal,
    });
    const body = (await res.json()) as { setId: string; problems: Problem[] };
    if (!Array.isArray(body.problems) || body.problems.length === 0) {
        throw new ApiError("문제를 만들지 못했어요. 범위를 바꿔 다시 시도해 주세요.");
    }
    return body;
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
    return new Promise((resolve, reject) => {
        if (signal?.aborted) return reject(new DOMException("Aborted", "AbortError"));
        const t = setTimeout(resolve, ms);
        signal?.addEventListener(
            "abort",
            () => {
                clearTimeout(t);
                reject(new DOMException("Aborted", "AbortError"));
            },
            { once: true },
        );
    });
}

// ───────────────────────── 내려받기 ─────────────────────────

export function saveBlob(blob: Blob, filename: string): void {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function errorText(err: unknown, fallback = "문제가 생겼어요. 다시 시도해 주세요."): string {
    if (err instanceof ApiError) return err.message;
    return fallback;
}

export function isAbort(err: unknown): boolean {
    return err instanceof DOMException && err.name === "AbortError";
}

export async function downloadExam(id: string, title: string, problems: Problem[], format: "docx" | "pdf") {
    const key = "exam-phrase:" + id;
    const res = await request("/api/exam", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
            problems: problems.map(({stem, materials, choices, points}) => ({stem, materials, choices, points})),
            format,
            phrase: localStorage.getItem(key) ?? undefined,
        }),
    });
    const phrase = decodeURIComponent(res.headers.get("X-Exam-Phrase") ?? "");
    const fallback = res.headers.get("X-Exam-Fallback") === "1";
    saveBlob(await res.blob(), title.replace(/[\\/:*?"<>|]/g, "_").slice(0, 60) + "." + format);
    if (phrase) localStorage.setItem(key, phrase);
    return fallback;
}
