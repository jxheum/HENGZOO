/**
 * 선택과목(올린 교과서) 흐름 시험. lib 함수를 직접 부른다.
 *   npx tsx scripts/server/test-book.ts create [pdf] [subject]   → 책 만들기, 색인·목차 출력, 줄 잘라 보기
 *   npx tsx scripts/server/test-book.ts crop <bookId> <pdfPage> <lineStart> <lineEnd>
 *   npx tsx scripts/server/test-book.ts gen <bookId> <count> [from-to] [emphasis]
 *   npx tsx scripts/server/test-book.ts analyze <problem.json>
 *   npx tsx scripts/server/test-book.ts extract <bookId> <problem.json>   (문제를 조판해 사진으로 만든 뒤 bookId 로 옮겨 적기)
 *   npx tsx scripts/server/test-book.ts delete <bookId>
 */
import "./env";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { PDFDocument } from "pdf-lib";
import { OUT } from "./env";
import type { BBox, Problem } from "@/lib/types";
import { allEvidence, analyzeProblem } from "@/lib/server/analyze";
import { takeUsage, toUserError } from "@/lib/server/claude";
import { createBook, lastTimings } from "@/lib/server/books/create";
import { generateBookSet } from "@/lib/server/books/generate";
import { renderPage } from "@/lib/server/books/render";
import { bookPages, deleteBook, getBook } from "@/lib/server/books/store";
import { extractProblem } from "@/lib/server/extract";
import { loadFonts } from "@/lib/server/pdf/text";
import { typesetProblem } from "@/lib/server/pdf/typeset";
import { linesBBox } from "@/lib/server/verify";

async function crop(bookId: string, n: number, bbox: BBox, name: string) {
    const file = await renderPage(bookId, n);
    const meta = await sharp(file).metadata();
    const W = meta.width!;
    const H = meta.height!;
    const left = Math.round(bbox[0] * W);
    const top = Math.round(bbox[1] * H);
    const out = path.join(OUT, name);
    await sharp(file)
        .extract({ left, top, width: Math.max(4, Math.round((bbox[2] - bbox[0]) * W)), height: Math.max(4, Math.round((bbox[3] - bbox[1]) * H)) })
        .png()
        .toFile(out);
    return { out, W, H };
}

async function main() {
    const [cmd, ...a] = process.argv.slice(2);
    const t0 = Date.now();
    try {
        if (cmd === "create") {
            const pdf = a[0] ?? "scripts/server/fixtures/ds-mini-textbook.pdf";
            const book = await createBook({ pdf: fs.readFileSync(pdf), fileName: path.basename(pdf), subject: a[1] ?? "자료구조" });
            console.log(`(${Date.now() - t0}ms)`, JSON.stringify({ ...book, toc: undefined }), "\ntimings", lastTimings.get(book.id));
            console.log("toc:\n" + book.toc.map((u) => `  ${"  ".repeat(u.level - 1)}${u.id} ${u.title} [${u.pdfPageStart}-${u.pdfPageEnd}] parent=${u.parentId}`).join("\n"));
            const pages = bookPages(book.id);
            for (const p of pages.slice(0, 5)) {
                console.log(`--- pdf ${p.pdfPage} printed ${p.printedPage} unit ${p.unitId} ${p.width}x${p.height} lines ${p.lines.length}`);
                for (const l of p.lines.slice(0, 14)) console.log(`  [${l.n}] ${l.text}  ${l.bbox.join(",")}`);
            }
            if (book.textSource === "pdf") {
                const p = pages[2];
                const r = await crop(book.id, 3, linesBBox(p, 3, 5), "book-crop-p3-l3-5.png");
                const img = await sharp(await renderPage(book.id, 3)).metadata();
                console.log("render size", img.width, img.height, "vs index", p.width, p.height, r.out);
                await crop(book.id, 4, linesBBox(pages[3], 2, 8), "book-crop-p4-l2-8.png");
                await crop(book.id, 7, linesBBox(pages[6], 6, 15), "book-crop-p7-l6-15.png");
            }
        } else if (cmd === "crop") {
            const [id, n, s, e] = a;
            const p = bookPages(id)[Number(n) - 1];
            console.log(p.lines.filter((l) => l.n >= +s && l.n <= +e).map((l) => `[${l.n}] ${l.text}`).join("\n"));
            console.log((await crop(id, +n, linesBBox(p, +s, +e), `book-crop-p${n}-l${s}-${e}.png`)).out);
        } else if (cmd === "gen") {
            const [id, count, range, emphasis] = a;
            const pr = range ? (range.split("-").map(Number) as [number, number]) : undefined;
            const res = await generateBookSet(id, { count: Number(count), ...(pr ? { pageRange: pr } : { unitIds: getBook(id)!.toc.filter((u) => u.level === 1).map((u) => u.id) }), ...(emphasis ? { emphasis } : {}) }, []);
            console.log(`(${Date.now() - t0}ms) setId ${res.setId}`);
            res.problems.forEach((p, i) => {
                const f = path.join(OUT, `book-gen-${i + 1}.json`);
                fs.writeFileSync(f, JSON.stringify(p, null, 2));
                console.log(`\n#${i + 1} ${f} source=${JSON.stringify(p.source)} answer=${p.answer}`);
                console.log(p.stem);
                for (const m of p.materials) console.log(`  <${m.label ?? ""}> ` + JSON.stringify(m.blocks));
                p.choices.forEach((c) => console.log(`  ${c.no}) ${c.text}`));
            });
        } else if (cmd === "analyze") {
            const problem = JSON.parse(fs.readFileSync(a[0], "utf8")) as Problem;
            const { analysis, debug } = await analyzeProblem(problem);
            console.log(`(${Date.now() - t0}ms) ms`, debug.ms, "verify", JSON.stringify(debug.verify), "warnings", debug.warnings);
            console.log("candidates", debug.candidates.pages.map((p) => p.pdfPage).join(","), "articles", debug.candidates.articles.length, "clusterIds", analysis.clusterIds);
            console.log(`answer ${analysis.answer} (problem.answer ${problem.answer}) difficulty ${analysis.difficulty}`);
            for (const [k, j] of Object.entries(analysis.choices)) console.log(`  선지${k} [${j.verdict}] ${j.summary} (${j.evidence.length})`);
            for (const it of analysis.items) console.log(`  보기${it.label} [${it.judgement.verdict}] ${it.judgement.summary} (${it.judgement.evidence.length})`);
            let k = 0;
            for (const { where, ev } of allEvidence(analysis)) {
                if (ev.type !== "textbook") {
                    console.log("  !! 법령 근거", where, ev);
                    continue;
                }
                const pg = bookPages(ev.bookId!)[ev.pdfPage - 1];
                const lines = pg.lines.filter((l) => l.n >= ev.lineStart && l.n <= ev.lineEnd).map((l) => `[${l.n}] ${l.text}`);
                console.log(`  ${where}: ${ev.bookTitle} p${ev.printedPage}(pdf${ev.pdfPage}) ${ev.lineStart}-${ev.lineEnd} pageOnly=${!!ev.pageOnly} img=${ev.image} bbox=${ev.bbox.join(",")}\n     quote: ${ev.quote}\n     lines: ${lines.join(" / ")}`);
                if (k < 4 && !ev.pageOnly) console.log("     crop:", (await crop(ev.bookId!, ev.pdfPage, ev.bbox, `book-ev-${++k}.png`)).out);
            }
            fs.writeFileSync(path.join(OUT, `book-analysis-${path.basename(a[0])}`), JSON.stringify({ analysis, debug }, null, 2));
        } else if (cmd === "extract") {
            const [id, file] = a;
            const problem = JSON.parse(fs.readFileSync(file, "utf8")) as Problem;
            // 문제를 시험지처럼 조판 → PNG → 사진으로 올린 것처럼
            const doc = await PDFDocument.create();
            const fonts = await loadFonts(doc, JSON.stringify(problem));
            const blocks = await typesetProblem(doc, problem, fonts, { width: 460, size: 11, number: 3 });
            const h = blocks.reduce((s, b) => s + b.height, 0) + 60;
            const page = doc.addPage([520, h]);
            let y = h - 30;
            for (const b of blocks) {
                b.draw(page, 30, y);
                y -= b.height;
            }
            const pdfFile = path.join(OUT, "book-q.pdf");
            fs.writeFileSync(pdfFile, await doc.save());
            execFileSync("pdftoppm", ["-png", "-r", "150", "-singlefile", pdfFile, path.join(OUT, "book-q")]);
            const img = fs.readFileSync(path.join(OUT, "book-q.png"));
            const p = await extractProblem(img, "image/png", "book-q.png", { bookId: id });
            console.log(`(${Date.now() - t0}ms)`, JSON.stringify(p, null, 1));
            fs.writeFileSync(path.join(OUT, "book-extracted.json"), JSON.stringify(p, null, 2));
        } else if (cmd === "delete") {
            console.log("deleted", deleteBook(a[0]), "exists after", !!getBook(a[0]));
        } else {
            console.log("usage: create|crop|gen|analyze|extract|delete");
        }
    } catch (e) {
        console.log("오류", toUserError(e), e);
    }
    const u = takeUsage();
    if (u.length) console.log("usage", u.map((x) => `${x.label} ${x.ms}ms in=${x.input}+c${x.cacheRead}/${x.cacheWrite} out=${x.output} ${x.speed}`).join(" ; "));
}
main();
