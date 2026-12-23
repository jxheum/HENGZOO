/**
 * 올린 교과서 저장소: data/books/<id>/
 *   book.json   Book
 *   source.pdf  원본
 *   pages.json  TextbookPage[] (줄 색인)
 *   pages/p-NNN.jpg  쪽 이미지 (필요할 때 그려서 캐시)
 *   ocr/p-NNN.json   글자 층이 없는 책: Claude 로 옮겨 적은 쪽 글
 */
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { Book, TextbookLine, TextbookPage } from "@/lib/types";
import { UserError } from "../claude";
import { DATA_DIR } from "../data";
import type { TextSource } from "../source";

export const BOOKS_DIR = path.join(process.env.HENGZOO_DATA || DATA_DIR, "books");
export const BOOK_MAX_BYTES = 300 * 1024 * 1024;
export const BOOK_MAX_PAGES = 600;

const ID_RE = /^bk-[a-z0-9]{10}$/;

export function isBookId(id: unknown): id is string {
    return typeof id === "string" && ID_RE.test(id);
}

export function newBookId(): string {
    const alphabet = "abcdefghijklmnopqrstuvwxyz0123456789";
    const bytes = randomBytes(10);
    return "bk-" + [...bytes].map((b) => alphabet[b % alphabet.length]).join("");
}

export function bookDir(id: string): string {
    if (!isBookId(id)) throw new Error("bad book id");
    return path.join(BOOKS_DIR, id);
}

export function bookFile(id: string, name: "book.json" | "source.pdf" | "pages.json"): string {
    return path.join(bookDir(id), name);
}

export function pageImagePath(id: string, n: number): string {
    return path.join(bookDir(id), "pages", `p-${String(n).padStart(3, "0")}.jpg`);
}

export function transcriptPath(id: string, n: number): string {
    return path.join(bookDir(id), "ocr", `p-${String(n).padStart(3, "0")}.json`);
}

export function pageImageUrl(id: string, n: number): string {
    return `/api/books/${id}/page/${n}`;
}

/** 쓰는 도중에 읽히지 않게 임시 파일에 쓰고 이름을 바꾼다. */
export function writeJsonAtomic(file: string, value: unknown) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(value));
    fs.renameSync(tmp, file);
}

// ───────── 캐시 (mtime 기준) ─────────

const jsonCache = new Map<string, { mtimeMs: number; size: number; value: unknown }>();
function readJsonFile<T>(file: string): T | null {
    let st: fs.Stats;
    try {
        st = fs.statSync(file);
    } catch {
        jsonCache.delete(file);
        return null;
    }
    const hit = jsonCache.get(file);
    if (hit && hit.mtimeMs === st.mtimeMs && hit.size === st.size) return hit.value as T;
    try {
        const value = JSON.parse(fs.readFileSync(file, "utf8")) as T;
        jsonCache.set(file, { mtimeMs: st.mtimeMs, size: st.size, value });
        return value;
    } catch {
        return hit ? (hit.value as T) : null;
    }
}

export function getBook(id: string): Book | null {
    if (!isBookId(id)) return null;
    return readJsonFile<Book>(bookFile(id, "book.json"));
}

export function saveBook(book: Book) {
    writeJsonAtomic(bookFile(book.id, "book.json"), book);
}

export function listBooks(): Book[] {
    let ids: string[] = [];
    try {
        ids = fs.readdirSync(BOOKS_DIR).filter((d) => ID_RE.test(d));
    } catch {
        return [];
    }
    return ids
        .map((id) => getBook(id))
        .filter((b): b is Book => !!b)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function deleteBook(id: string): boolean {
    if (!isBookId(id)) return false;
    const dir = bookDir(id);
    if (!fs.existsSync(dir)) return false;
    fs.rmSync(dir, { recursive: true, force: true });
    return true;
}

// ───────── 쪽 색인 (+ 옮겨 적은 글 덧씌우기) ─────────

const overlayCache = new Map<string, { key: string; pages: TextbookPage[] }>();

/** 이 책의 쪽 색인. 글자 층이 없는 책은 옮겨 적은 쪽(ocr/)의 줄을 덧씌운다. */
export function bookPages(id: string): TextbookPage[] {
    if (!isBookId(id)) return [];
    const base = readJsonFile<TextbookPage[]>(bookFile(id, "pages.json")) ?? [];
    const ocrDir = path.join(bookDir(id), "ocr");
    let files: string[] = [];
    try {
        files = fs.readdirSync(ocrDir).filter((f) => /^p-\d{3,4}\.json$/.test(f)).sort();
    } catch {
        return base;
    }
    if (!files.length) return base;
    let key = `${files.length}`;
    try {
        key += `:${fs.statSync(ocrDir).mtimeMs}:${fs.statSync(bookFile(id, "pages.json")).mtimeMs}`;
    } catch {
        /* 무시 */
    }
    const hit = overlayCache.get(id);
    if (hit && hit.key === key) return hit.pages;
    const byPage = new Map<number, TextbookLine[]>();
    for (const f of files) {
        const n = Number(/p-(\d+)/.exec(f)![1]);
        const v = readJsonFile<{ lines: TextbookLine[] }>(path.join(ocrDir, f));
        if (v?.lines?.length) byPage.set(n, v.lines);
    }
    const pages = base.map((p) => (byPage.has(p.pdfPage) && !p.lines.length ? { ...p, lines: byPage.get(p.pdfPage)! } : p));
    overlayCache.set(id, { key, pages });
    return pages;
}

export function bookSource(book: Book): TextSource {
    return {
        key: `book:${book.id}`,
        kind: "book",
        subject: book.subject,
        title: book.title,
        pages: () => bookPages(book.id),
        toc: () => getBook(book.id)?.toc ?? book.toc,
        printedOffset: book.printedOffset,
        bookId: book.id,
        pageOnly: book.textSource === "none",
    };
}

/** bookId 로 책을 찾아 색인이 끝났는지 확인 */
export function readyBook(id: string): Book {
    const book = getBook(id);
    if (!book) throw new UserError("그 교과서를 찾지 못했어요. 교과서를 다시 올려 주세요.", 404);
    if (book.status === "indexing") throw new UserError("교과서를 아직 읽는 중이에요. 잠시 뒤에 다시 시도해 주세요.", 409);
    if (book.status === "error") throw new UserError(book.error || "이 교과서는 읽지 못했어요. 다시 올려 주세요.", 422);
    return book;
}
