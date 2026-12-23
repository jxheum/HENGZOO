import path from "node:path";
import type { PDFDocumentProxy } from "pdfjs-dist";
import type { RawPage } from "./indexer";
import type { TocNode } from "./toc";
import { UserError } from "../claude";

// Keep the worker, CMaps and native canvas next to PDF.js in the installed app.
async function withPdf<T>(file: string, action: (doc: PDFDocumentProxy) => Promise<T>) {
    const pdf = await import(/* webpackIgnore: true */ "pdfjs-dist/legacy/build/pdf.mjs");
    const asset = (name: string) => path.join(process.cwd(), "node_modules", "pdfjs-dist", name) + path.sep;
    const task = pdf.getDocument({
        url: file,
        cMapUrl: asset("cmaps"),
        cMapPacked: true,
        standardFontDataUrl: asset("standard_fonts"),
        wasmUrl: asset("wasm"),
        iccUrl: asset("iccs"),
        useSystemFonts: false,
    });
    try {
        const doc = await task.promise;
        return await action(doc);
    } catch (error) {
        if (error instanceof Error && error.name === "PasswordException")
            throw new UserError("암호를 푼 PDF를 올려 주세요.");
        throw new UserError("PDF를 읽지 못했어요. 다른 파일로 시도해 주세요.");
    } finally {
        await task.destroy();
    }
}

export function desktopInfo(file: string) {
    return withPdf(file, async (doc) => ({ pages: doc.numPages, boxes: [], encrypted: false }));
}

export function desktopIndex(file: string) {
    return withPdf(file, async (doc) => {
        const raws: RawPage[] = [];
        for (let n = 1; n <= doc.numPages; n++) {
            const page = await doc.getPage(n);
            const viewport = page.getViewport({ scale: 1 });
            const blocks: RawPage["blocks"] = [];
            let line: RawPage["blocks"][number][number] = [];
            const flush = () => {
                if (line.length) blocks.push([line]);
                line = [];
            };
            for (const item of (await page.getTextContent()).items) {
                if (!("str" in item)) continue;
                const [x, y] = viewport.convertToViewportPoint(item.transform[4], item.transform[5]);
                const h = Math.max(1, item.height);
                const last = line.at(-1);
                if (last && (Math.abs(last.y1 - y) > h * 0.5 || x - last.x1 > h * 2 || x < last.x0)) flush();
                if (item.str.trim())
                    line.push({ x0: x, y0: y - h, x1: x + item.width, y1: y, t: item.str.trim() });
                if (item.hasEOL) flush();
            }
            flush();
            raws.push({ w: viewport.width, h: viewport.height, blocks });
            page.cleanup();
        }
        const outline: TocNode[] = [];
        async function walk(nodes: Awaited<ReturnType<PDFDocumentProxy["getOutline"]>>, level: number) {
            if (level > 8) return;
            for (const node of nodes) {
                const dest = typeof node.dest === "string" ? await doc.getDestination(node.dest) : node.dest;
                if (dest?.length) {
                    const index = typeof dest[0] === "number" ? dest[0] : await doc.getPageIndex(dest[0]);
                    outline.push({ level, title: node.title, pdfPage: index + 1 });
                }
                if (node.items?.length) await walk(node.items, level + 1);
            }
        }
        try {
            await walk((await doc.getOutline()) ?? [], 1);
        } catch {
            outline.length = 0;
        }
        return { raws, outline };
    });
}

export function desktopRender(file: string, n: number, width: number) {
    return withPdf(file, async (doc) => {
        const { createCanvas } = await import(/* webpackIgnore: true */ "@napi-rs/canvas");
        const page = await doc.getPage(n);
        const size = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({ scale: Math.min(width / size.width, 6000 / size.height) });
        const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
        await page.render({ canvas: canvas as unknown as HTMLCanvasElement, viewport }).promise;
        return canvas.encode("jpeg", 85);
    });
}
