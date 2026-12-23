/**
 * 선택과목: 올린 교과서의 범위(단원·쪽) + 필기 사진 + 수업 강조 내용 → 5지선다 문제 세트.
 * 범위를 몇 조각으로 나눠 동시에 만들고(빠르고, 범위 전체에 고르게 퍼진다), 정답이 하나인지 스스로 점검하게 한다.
 */
import { randomUUID } from "node:crypto";
import { z } from "zod";
import type Anthropic from "@anthropic-ai/sdk";
import type { Book, BookGenerateRequest, Problem, TextbookPage } from "@/lib/types";
import { structured, UserError } from "../claude";
import { formatPage, formatToc } from "../context";
import { normalizeImage } from "../extract";
import { toProblem } from "../problem";
import { ProblemOut } from "../schemas";
import { unitOfPage } from "../source";
import { ensureTranscribed } from "./transcribe";
import { bookPages, bookSource, readyBook } from "./store";

export const NOTE_MAX_COUNT = 10;
export const NOTE_MAX_BYTES = 8 * 1024 * 1024;
const MAX_PAGES_TOTAL = 48; // 범위가 크면 고르게 뽑는다
const MAX_PAGES_SCANNED = 12; // 스캔본은 옮겨 적는 비용 때문에 더 적게
const PER_CALL = 3; // 한 번에 만들 문제 수

const BookGenOut = z.object({
    problems: z.array(
        z.object({
            /** 이 문제가 근거로 쓴 pdf 쪽 */
            pages: z.array(z.number().int()),
            /** 필기·강조 내용을 반영했으면 무엇을 반영했는지 한 줄, 아니면 null */
            note: z.string().nullable(),
            problem: ProblemOut,
            answer: z.number().int(),
            check: z.array(z.object({ no: z.number().int(), isAnswer: z.boolean(), why: z.string() })),
        }),
    ),
});
type GenItem = z.infer<typeof BookGenOut>["problems"][number];

export interface NoteImage {
    buf: Buffer;
    mime: string;
    name: string;
}

/** 요청 검사 + 범위 쪽 번호 */
export function resolveRange(book: Book, req: BookGenerateRequest): number[] {
    const set = new Set<number>();
    for (const uid of req.unitIds ?? []) {
        const u = book.toc.find((x) => x.id === uid);
        if (!u) throw new UserError("고른 단원을 목차에서 찾지 못했어요. 범위를 다시 골라 주세요.", 400);
        for (let p = u.pdfPageStart; p <= u.pdfPageEnd; p++) set.add(p);
    }
    if (req.pageRange) {
        const [a, b] = req.pageRange.map(Number);
        if (!Number.isInteger(a) || !Number.isInteger(b) || a < 1 || b < a || b > book.pageCount) {
            throw new UserError(`쪽 범위가 올바르지 않아요. 1~${book.pageCount}쪽 사이로 골라 주세요.`, 400);
        }
        for (let p = a; p <= b; p++) set.add(p);
    }
    if (!set.size) throw new UserError("문제를 낼 범위(단원 또는 쪽)를 골라 주세요.", 400);
    return [...set].sort((x, y) => x - y);
}

/** n개를 범위 전체에서 고르게 */
function spread(arr: number[], n: number): number[] {
    if (arr.length <= n) return arr;
    const out: number[] = [];
    for (let i = 0; i < n; i++) out.push(arr[Math.floor((i * arr.length) / n)]);
    return [...new Set(out)];
}

function systemPrompt(book: Book): string {
    return `너는 고등학교 「${book.subject}」 교사이고, 학생이 올린 교과서 「${book.title}」로 시험 문제를 만든다.
주어진 교과서 쪽(줄 번호 포함)과, 있으면 학생의 필기·판서 사진과 수업 강조 내용을 받아 5지선다 문제를 만든다.

반드시 지킬 것:
- 정답은 정확히 하나. 정답·오답은 주어진 교과서 쪽의 내용만으로 가려져야 한다(교과서 밖 지식이 필요하면 안 된다).
- 필기·강조 내용은 출제 비중을 높이는 데 쓴다. 다만 문제와 정답의 근거는 교과서 쪽에 있어야 한다. 필기에만 있고 교과서에 없는 내용은 묻지 않는다.
- 필기·강조 내용을 반영한 문제는 note 에 무엇을 반영했는지 한국어 한 줄(예: "필기에 별표 친 '후위 순회 순서'"). 반영하지 않았으면 null.
- 문제 유형을 섞는다: 개념 확인, 사례·상황 적용, 표·코드·의사코드 읽기, <보기>(ㄱ, ㄴ, ㄷ) 조합형. 같은 내용을 두 번 묻지 않는다. 범위 안에서 골고루 낸다.
- 발문은 "~에 대한 설명으로 옳은 것은?", "~으로 옳지 않은 것은?", "옳은 것만을 <보기>에서 있는 대로 고른 것은?" 같은 수능형 말투.
- 자료(materials): 표는 table 블록. 코드·의사코드는 text 블록에 줄바꿈(\\n)과 들여쓰기(공백)를 그대로 살려 넣는다. 그림(image 블록)은 쓰지 않는다. <보기>는 label "보기" 인 material 의 items 블록(label 은 "ㄱ" 처럼 글자만), 조합 선지는 "ㄱ, ㄴ" 처럼.
- choices 는 선지 다섯 개의 내용만(①~⑤ 없이). 오답은 교과서 내용을 한 군데 비틀어 만들고, 터무니없는 오답은 만들지 않는다.
- 밑줄이 필요한 곳만 <u>…</u>. 다른 마크업·마크다운은 쓰지 않는다. points 는 2 또는 3.
- answer 는 정답 번호(1~5). 정답 자리가 한쪽에 몰리지 않게 한다.
- check 에는 선지 1~5 각각 정답 여부(isAnswer)와 그 근거(몇 쪽 몇 번째 줄 때문인지)를 짧게. isAnswer 가 true 인 선지는 정확히 하나이고 answer 와 같아야 한다.
- pages 에는 그 문제가 근거로 쓴 pdf 쪽 번호.`;
}

function valid(it: GenItem): string | null {
    if (it.problem.choices.length !== 5) return `선지가 ${it.problem.choices.length}개`;
    const yes = it.check.filter((c) => c.isAnswer).map((c) => c.no);
    if (it.answer < 1 || it.answer > 5 || yes.length !== 1 || yes[0] !== it.answer) return `정답 점검 [${yes.join(",")}] ≠ ${it.answer}`;
    return null;
}

export async function generateBookSet(
    bookId: string,
    req: BookGenerateRequest,
    notes: NoteImage[],
    signal?: AbortSignal,
): Promise<{ setId: string; problems: Problem[] }> {
    const book = readyBook(bookId);
    const count = Math.round(Number(req.count));
    if (!Number.isInteger(count) || count < 1 || count > 10) throw new UserError("문제 수는 1~10개로 골라 주세요.", 400);
    if (req.difficulty != null && !(Number.isInteger(req.difficulty) && req.difficulty >= 1 && req.difficulty <= 5)) {
        throw new UserError("난이도는 1~5 중에서 골라 주세요.", 400);
    }
    if (notes.length > NOTE_MAX_COUNT) throw new UserError(`필기 사진은 ${NOTE_MAX_COUNT}장까지 올릴 수 있어요.`, 400);
    const emphasis = (req.emphasis ?? "").toString().trim().slice(0, 3000);
    const range = resolveRange(book, req);

    // 쪽 고르기 (스캔본이면 먼저 옮겨 적는다)
    const scanned = book.textSource === "none";
    let chosen = spread(range, scanned ? MAX_PAGES_SCANNED : MAX_PAGES_TOTAL);
    if (scanned) await ensureTranscribed(book, chosen, signal);
    const all = bookPages(book.id);
    let pages: TextbookPage[] = chosen.map((n) => all[n - 1]).filter((p): p is TextbookPage => !!p && p.lines.length > 0);
    // 글이 거의 없는 쪽(그림 쪽)은 빼되, 다 빠지면 그대로
    const texty = pages.filter((p) => p.lines.reduce((s, l) => s + l.text.length, 0) >= 60);
    if (texty.length) pages = texty;
    if (!pages.length) throw new UserError("고른 범위에서 글을 읽지 못했어요. 다른 범위를 골라 주세요.", 422);
    chosen = pages.map((p) => p.pdfPage);

    // 필기 사진
    const noteBlocks: Anthropic.Beta.BetaContentBlockParam[] = [];
    for (const nimg of notes) {
        if (nimg.buf.length > NOTE_MAX_BYTES) throw new UserError(`필기 사진 "${nimg.name}" 이(가) 너무 커요. 한 장에 8MB까지 올릴 수 있어요.`, 413);
        const { jpeg } = await normalizeImage(nimg.buf, nimg.mime, nimg.name);
        noteBlocks.push({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: jpeg.toString("base64") } });
    }

    // 조각 나누기: 쪽이 적으면 한 번에, 많으면 쪽 구간마다 따로(동시에)
    const nChunks = pages.length <= 6 ? 1 : Math.min(Math.ceil(count / PER_CALL), Math.ceil(pages.length / 3));
    const chunks: { pages: TextbookPage[]; count: number }[] = [];
    for (let k = 0; k < nChunks; k++) {
        const from = Math.floor((k * pages.length) / nChunks);
        const to = Math.floor(((k + 1) * pages.length) / nChunks);
        const c = Math.floor(count / nChunks) + (k < count % nChunks ? 1 : 0);
        if (c > 0) chunks.push({ pages: pages.slice(from, to), count: c });
    }

    const src = bookSource(book);
    const tocText = book.toc.length ? formatToc(book.toc, 3) : "";
    const difficulty = req.difficulty ? `난이도: ${req.difficulty}/5 (1 쉬움 ~ 5 어려움)에 맞춘다.` : "난이도: 쉬운 것부터 어려운 것까지 섞는다.";
    const sys = systemPrompt(book);

    const callChunk = async (chunk: { pages: TextbookPage[]; count: number }, label: string, extra = ""): Promise<GenItem[]> => {
        const text = [
            tocText ? `## 교과서 목차\n${tocText}` : "",
            `## 출제 범위 교과서 쪽 (pdf ${chunk.pages[0].pdfPage}~${chunk.pages[chunk.pages.length - 1].pdfPage}쪽 중)\n${chunk.pages.map((p) => formatPage(p, src)).join("\n\n")}`,
            noteBlocks.length ? `## 필기·판서 사진\n위에 붙인 사진 ${noteBlocks.length}장은 수업 필기·판서다. 강조 표시(밑줄, 별표, 동그라미)된 내용의 출제 비중을 높인다.` : "",
            emphasis ? `## 수업 강조 내용\n${emphasis}` : "",
            `## 이번에 만들 것\n- 문제 ${chunk.count}개. ${difficulty}${extra ? `\n- ${extra}` : ""}`,
        ]
            .filter(Boolean)
            .join("\n\n");
        const { output } = await structured({
            label,
            system: sys,
            schema: BookGenOut,
            effort: "medium",
            maxTokens: 48000,
            signal,
            content: [...noteBlocks, { type: "text", text }],
        });
        return output.problems;
    };

    const results = await Promise.all(chunks.map((c, i) => callChunk(c, `book-gen#${i + 1}`)));
    const good: GenItem[] = [];
    const short: { chunk: (typeof chunks)[number]; need: number; why: string[] }[] = [];
    results.forEach((items, i) => {
        const ok = items.filter((it) => !valid(it)).slice(0, chunks[i].count);
        good.push(...ok);
        if (ok.length < chunks[i].count) short.push({ chunk: chunks[i], need: chunks[i].count - ok.length, why: items.map(valid).filter((x): x is string => !!x) });
    });
    // 정답 점검을 통과 못 한 만큼만 한 번 더
    if (short.length) {
        const again = await Promise.all(
            short.map((s, i) =>
                callChunk(
                    { ...s.chunk, count: s.need },
                    `book-gen-retry#${i + 1}`,
                    `앞서 만든 문제 중 ${s.why.join("; ") || "일부"} 때문에 버린 것이 있다. 정답이 정확히 하나인 문제로 다시 만든다.`,
                ).catch(() => [] as GenItem[]),
            ),
        );
        again.forEach((items, i) => good.push(...items.filter((it) => !valid(it)).slice(0, short[i].need)));
    }
    if (!good.length) throw new UserError("정답이 하나뿐인 문제를 만들지 못했어요. 범위를 바꿔 다시 시도해 주세요.", 502);

    const setId = `set-${randomUUID().slice(0, 8)}`;
    const problems: Problem[] = [];
    for (const it of good.slice(0, count)) {
        const firstPage = it.pages.find((n) => n >= 1 && n <= book.pageCount) ?? chosen[0];
        const unit = unitOfPage(book.toc, firstPage);
        const note = it.note?.trim();
        const p = await toProblem(it.problem, {
            type: "generated",
            bookId: book.id,
            setId,
            ...(unit ? { unitId: unit.id } : {}),
            ...(note ? { note: note.slice(0, 120) } : {}),
        });
        p.answer = it.answer;
        if (!p.points) p.points = 2;
        problems.push(p);
    }
    return { setId, problems };
}
