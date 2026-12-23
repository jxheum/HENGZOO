/** 올린 교과서 쪽 이미지: pdftoppm 으로 그려서 data/books/<id>/pages/ 에 캐시 */
import { desktopRender } from "./desktop-pdf";
import fs from "node:fs";
import path from "node:path";
import { UserError } from "../claude";
import { RENDER_WIDTH } from "./indexer";
import { run } from "./poppler";
import { bookFile, getBook, pageImagePath } from "./store";

const inflight = new Map<string, Promise<string>>();

/** PDF n쪽 이미지 파일 경로 (없으면 그린다) */
export async function renderPage(id: string, n: number): Promise<string> {
    const book = getBook(id);
    if (!book) throw new UserError("그 교과서를 찾지 못했어요.", 404);
    if (!Number.isInteger(n) || n < 1 || n > book.pageCount) throw new UserError("없는 쪽이에요.", 404);
    const out = pageImagePath(id, n);
    if (fs.existsSync(out)) return out;
    const key = `${id}:${n}`;
    const hit = inflight.get(key);
    if (hit) return hit;
    const job = (async () => {
        fs.mkdirSync(path.dirname(out), { recursive: true });
        const prefix = path.join(path.dirname(out), `.tmp-${n}-${process.pid}-${Date.now()}`);
        if (process.env.HENGZOO_DATA) {
            const image = await desktopRender(bookFile(id, "source.pdf"), n, RENDER_WIDTH);
            fs.writeFileSync(prefix + ".jpg", image);
        } else await run(
            "pdftoppm",
            ["-jpeg", "-jpegopt", "quality=85", "-scale-to-x", String(RENDER_WIDTH), "-scale-to-y", "-1", "-f", String(n), "-l", String(n), "-singlefile", bookFile(id, "source.pdf"), prefix],
            { timeoutMs: 60_000 },
        );
        fs.renameSync(`${prefix}.jpg`, out);
        return out;
    })().finally(() => inflight.delete(key));
    inflight.set(key, job);
    return job;
}
