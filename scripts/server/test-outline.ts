/** 책갈피(outline) 목차 읽기 시험 (API 호출 없음): npx tsx scripts/server/test-outline.ts */
import "./env";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PDFDocument, PDFName, PDFNumber, PDFHexString, type PDFRef, PDFDict, PDFArray } from "pdf-lib";
import { outlineFromPdf, toTocUnits } from "@/lib/server/books/toc";

async function main() {
    const src = fs.readFileSync("scripts/server/fixtures/ds-mini-textbook.pdf");
    const doc = await PDFDocument.load(src);
    const ctx = doc.context;
    const items: { title: string; page: number; kids?: { title: string; page: number }[] }[] = [
        { title: "1. 스택", page: 3, kids: [{ title: "1.1 스택의 개념", page: 3 }, { title: "1.2 스택의 연산", page: 3 }] },
        { title: "2. 큐", page: 5, kids: [{ title: "2.1 큐의 개념", page: 5 }, { title: "2.3 큐의 활용", page: 6 }] },
        { title: "3. 연결 리스트", page: 7 },
        { title: "4. 트리와 순회", page: 9 },
        { title: "5. 정렬", page: 11 },
    ];
    const outlinesRef = ctx.nextRef();
    const mk = (list: { title: string; page: number; kids?: { title: string; page: number }[] }[], parent: PDFRef): PDFRef[] => {
        const refs = list.map(() => ctx.nextRef());
        list.forEach((it, i) => {
            const d = PDFDict.withContext(ctx);
            d.set(PDFName.of("Title"), PDFHexString.fromText(it.title));
            d.set(PDFName.of("Parent"), parent);
            const dest = PDFArray.withContext(ctx);
            dest.push(doc.getPage(it.page - 1).ref);
            dest.push(PDFName.of("Fit"));
            d.set(PDFName.of("Dest"), dest);
            if (i > 0) d.set(PDFName.of("Prev"), refs[i - 1]);
            if (i < list.length - 1) d.set(PDFName.of("Next"), refs[i + 1]);
            if (it.kids?.length) {
                const kr = mk(it.kids, refs[i]);
                d.set(PDFName.of("First"), kr[0]);
                d.set(PDFName.of("Last"), kr[kr.length - 1]);
                d.set(PDFName.of("Count"), PDFNumber.of(kr.length));
            }
            ctx.assign(refs[i], d);
        });
        return refs;
    };
    const top = mk(items, outlinesRef);
    const o = PDFDict.withContext(ctx);
    o.set(PDFName.of("Type"), PDFName.of("Outlines"));
    o.set(PDFName.of("First"), top[0]);
    o.set(PDFName.of("Last"), top[top.length - 1]);
    o.set(PDFName.of("Count"), PDFNumber.of(top.length));
    ctx.assign(outlinesRef, o);
    doc.catalog.set(PDFName.of("Outlines"), outlinesRef);
    const file = path.join(os.tmpdir(), "hz-outline.pdf");
    fs.writeFileSync(file, await doc.save());
    const nodes = await outlineFromPdf(file);
    console.log("nodes", nodes);
    console.log("toc", toTocUnits(nodes, doc.getPageCount()));
}
main();
