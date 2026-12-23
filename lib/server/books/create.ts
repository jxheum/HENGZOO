/** 교과서 PDF 올리기: 저장 → 글자 층 색인 → 목차 → book.json */
import { createHash } from "node:crypto";
import { desktopIndex, desktopInfo } from "./desktop-pdf";
import fs from "node:fs";
import type { Book } from "@/lib/types";
import { UserError } from "../claude";
import { buildPages, parseBBoxLayout } from "./indexer";
import { pdfInfo, run } from "./poppler";
import { outlineFromPdf, tocFromClaude, toTocUnits } from "./toc";
import { unitOfPage } from "../source";
import { BOOK_MAX_BYTES, BOOK_MAX_PAGES, bookDir, bookFile, getBook, listBooks, newBookId, saveBook, writeJsonAtomic } from "./store";

export interface CreateBookInput {
    pdf: Buffer;
    fileName: string;
    subject: string;
    title?: string;
    /** 이만큼 기다려도 색인이 안 끝나면 status:"indexing" 으로 먼저 돌려준다 */
    waitMs?: number;
}

const jobs = new Map<string, Promise<Book>>();

export interface IndexTimings {
    pdfinfo: number;
    pdftotext: number;
    build: number;
    toc: number;
    tocSource: "outline" | "claude" | "none";
}
export const lastTimings = new Map<string, IndexTimings>();

function cleanName(s: string, max: number): string {
    return s.replace(/[\u0000-\u001f<>]/g, "").replace(/\s+/g, " ").trim().slice(0, max);
}

export async function createBook(input: CreateBookInput): Promise<Book> {
    const { pdf } = input;
    if (pdf.length > BOOK_MAX_BYTES) throw new UserError("PDF가 너무 커요. 300MB 이하로 올려 주세요.", 413);
    if (pdf.length < 64 || pdf.subarray(0, 1024).indexOf("%PDF-") < 0) throw new UserError("PDF 파일이 아니에요. 교과서 PDF를 올려 주세요.", 400);
    const subject = cleanName(input.subject || "", 40);
    if (!subject) throw new UserError("과목 이름을 알려 주세요.", 400);
    const fileName = cleanName(input.fileName || "textbook.pdf", 200) || "textbook.pdf";
    const title = cleanName(input.title || "", 120) || fileName.replace(/\.pdf$/i, "");

    const fingerprint = createHash("sha256").update(pdf).digest("hex");
    const existing = listBooks().find(b => b.fingerprint === fingerprint && b.subject === subject && b.status === "ready");
    if (existing) return existing;
    const id = newBookId();
    fs.mkdirSync(bookDir(id), { recursive: true });
    fs.writeFileSync(bookFile(id, "source.pdf"), pdf);

    // 빨리 걸러야 할 오류(쪽수, 암호, 깨진 파일)는 폴더를 지우고 바로 알린다.
    let pageCount = 0;
    let info: Awaited<ReturnType<typeof pdfInfo>>;
    const t0 = Date.now();
    try {
        info = process.env.HENGZOO_DATA ? await desktopInfo(bookFile(id, "source.pdf")) : await pdfInfo(bookFile(id, "source.pdf"), BOOK_MAX_PAGES);
        pageCount = info.pages;
        if (!pageCount) throw new UserError("PDF를 읽지 못했어요. 파일이 손상되지 않았는지 확인해 주세요.", 400);
        if (pageCount > BOOK_MAX_PAGES) throw new UserError(`쪽수가 너무 많아요(${pageCount}쪽). ${BOOK_MAX_PAGES}쪽 이하로 나눠서 올려 주세요.`, 400);
    } catch (e) {
        fs.rmSync(bookDir(id), { recursive: true, force: true });
        throw e;
    }
    const book: Book = {
        fingerprint,
        id,
        subject,
        title,
        fileName,
        pageCount,
        textSource: "pdf",
        toc: [],
        printedOffset: 0,
        status: "indexing",
        createdAt: new Date().toISOString(),
    };
    saveBook(book);
    const pdfinfoMs = Date.now() - t0;

    const job = indexBook(book, info, pdfinfoMs)
        .catch((e) => {
            const msg = e instanceof UserError ? e.message : "교과서를 읽는 중에 문제가 생겼어요. 다시 올려 주세요.";
            console.error(`[books] ${id} 색인 실패`, e);
            const failed: Book = { ...book, status: "error", error: msg };
            saveBook(failed);
            return failed;
        })
        .finally(() => jobs.delete(id));
    jobs.set(id, job);

    const wait = input.waitMs ?? 50_000;
    const timeout = new Promise<null>((r) => setTimeout(() => r(null), wait));
    const done = await Promise.race([job, timeout]);
    return done ?? getBook(id) ?? book;
}

/** 다른 요청이 색인 완료를 기다리고 싶을 때 */
export function waitForBook(id: string): Promise<Book> | null {
    return jobs.get(id) ?? null;
}

async function indexBook(book: Book, info: Awaited<ReturnType<typeof pdfInfo>>, pdfinfoMs: number): Promise<Book> {
    const file = bookFile(book.id, "source.pdf");
    let t = Date.now();
    const desktop = process.env.HENGZOO_DATA ? await desktopIndex(file) : null;
    const raws = desktop?.raws ?? parseBBoxLayout((await run("pdftotext", ["-bbox-layout", "-enc", "UTF-8", file, "-"], { timeoutMs: 180_000 })).stdout);
    const pdftotextMs = Date.now() - t;
    t = Date.now();
    if (raws.length !== book.pageCount) console.warn(`[books] ${book.id}: pdftotext 쪽 수 ${raws.length} ≠ ${book.pageCount}`);
    // pdftotext 가 쪽을 덜 내놓으면 빈 쪽으로 채운다
    while (raws.length < book.pageCount) raws.push({ w: 612, h: 792, blocks: [] });
    const res = buildPages(raws.slice(0, book.pageCount), info.boxes, book.id);
    const buildMs = Date.now() - t;

    t = Date.now();
    let tocSource: IndexTimings["tocSource"] = "none";
    let toc = toTocUnits(desktop?.outline ?? await outlineFromPdf(file), book.pageCount);
    if (toc.length) tocSource = "outline";
    else if (res.textSource === "pdf") {
        try {
            toc = toTocUnits(await tocFromClaude(res.pages, res.printedOffset, book.subject), book.pageCount);
            if (toc.length) tocSource = "claude";
        } catch (e) {
            console.warn(`[books] ${book.id} 목차 뽑기 실패:`, (e as Error).message);
            toc = [];
        }
    }
    const tocMs = Date.now() - t;
    for (const p of res.pages) p.unitId = unitOfPage(toc, p.pdfPage)?.id ?? null;
    writeJsonAtomic(bookFile(book.id, "pages.json"), res.pages);

    const ready: Book = { ...book, textSource: res.textSource, printedOffset: res.printedOffset, toc, status: "ready" };
    saveBook(ready);
    lastTimings.set(book.id, { pdfinfo: pdfinfoMs, pdftotext: pdftotextMs, build: buildMs, toc: tocMs, tocSource });
    console.log(
        `[books] ${book.id} 색인 완료: ${book.pageCount}쪽 text=${res.textSource} (글자 있는 쪽 ${res.stats.textPages}, 유효 글자 ${(res.stats.validRatio * 100).toFixed(0)}%) offset=${res.printedOffset} (${res.stats.offsetVotes}표) toc=${toc.length}(${tocSource}) pdftotext ${pdftotextMs}ms build ${buildMs}ms toc ${tocMs}ms`,
    );
    return ready;
}
