/**
 * 글자 층이 없는 책(스캔본): 쪽 이미지를 Claude 로 옮겨 적어 ocr/p-NNN.json 에 캐시한다.
 * 줄 위치는 모르므로 bbox 는 쪽 전체.
 */
import fs from "node:fs";
import { z } from "zod";
import type { Book, TextbookLine } from "@/lib/types";
import { structured } from "../claude";
import { renderPage } from "./render";
import { transcriptPath, writeJsonAtomic } from "./store";

const TranscriptOut = z.object({ lines: z.array(z.string()) });

function system(book: Book) {
    return `너는 「${book.subject}」 교과서 쪽 사진을 글로 옮겨 적는 사람이다.
- 읽는 순서대로, 인쇄된 줄 하나를 lines 의 한 항목으로 옮긴다. 단이 나뉘어 있으면 왼쪽 단을 끝까지 읽고 오른쪽 단을 읽는다.
- 글자를 바꾸거나 요약하지 않는다. 띄어쓰기·문장부호도 보이는 그대로.
- 표는 행마다 한 줄로, 칸은 " | " 로 구분한다. 코드는 들여쓰기를 공백으로 살린다.
- 쪽 번호, 반복되는 머리글·꼬리글, 그림 속 장식 글자는 옮기지 않는다. 그림 설명 글(캡션)은 옮긴다.
- 빈 쪽이면 lines 는 빈 배열.`;
}

async function transcribeOne(book: Book, n: number): Promise<void> {
    const file = transcriptPath(book.id, n);
    if (fs.existsSync(file)) return;
    const img = fs.readFileSync(await renderPage(book.id, n));
    const { output } = await structured({
        task: "ocr", label: `transcribe p${n}`,
        system: system(book),
        schema: TranscriptOut,
        effort: "low",
        maxTokens: 12000,
        content: [
            { type: "image", source: { type: "base64", media_type: "image/jpeg", data: img.toString("base64") } },
            { type: "text", text: `PDF ${n}쪽을 옮겨 적어 줘.` },
        ],
    });
    const lines: TextbookLine[] = output.lines
        .map((t) => t.replace(/\s+$/g, ""))
        .filter((t) => t.trim())
        .map((text, i) => ({ n: i + 1, text, bbox: [0, 0, 1, 1] }));
    writeJsonAtomic(file, { lines, at: new Date().toISOString() });
}

/** 아직 옮겨 적지 않은 쪽만, 동시에 4쪽씩 */
export async function ensureTranscribed(book: Book, pages: number[], signal?: AbortSignal): Promise<void> {
    if (book.textSource !== "none") return;
    const todo = [...new Set(pages)].filter((n) => n >= 1 && n <= book.pageCount && !fs.existsSync(transcriptPath(book.id, n)));
    let i = 0;
    const worker = async () => {
        while (i < todo.length) {
            if (signal?.aborted) return;
            const n = todo[i++];
            try {
                await transcribeOne(book, n);
            } catch (e) {
                console.warn(`[books] ${book.id} ${n}쪽 옮겨 적기 실패:`, (e as Error).message);
            }
        }
    };
    await Promise.all([worker(), worker(), worker(), worker()]);
}
