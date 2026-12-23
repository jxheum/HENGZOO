#!/usr/bin/env node
/**
 * Chrome 은 쪽 크기를 1/60 인치 단위로 맞춰서 A1 이 1684.08 × 2383.92 pt 로 나온다.
 * 쪽 상자를 정확한 A1 (594 × 841 mm = 1683.78 × 2383.94 pt) 로 고쳐 쓴다. (차이는 0.1mm, 내용은 그대로)
 *
 *   node poster/fix-size.mjs <pdf>
 */
import fs from "node:fs";
import { PDFDocument } from "pdf-lib";

const file = process.argv[2];
const MM = 72 / 25.4;
const W = 594 * MM;
const H = 841 * MM;

const doc = await PDFDocument.load(fs.readFileSync(file));
for (const page of doc.getPages()) {
    page.setMediaBox(0, 0, W, H);
    page.setCropBox(0, 0, W, H);
    page.setBleedBox(0, 0, W, H);
    page.setTrimBox(0, 0, W, H);
    page.setArtBox(0, 0, W, H);
}
doc.setTitle("행ZOO 포스터 (A1)");
doc.setProducer("행ZOO poster/build.sh");
fs.writeFileSync(file, await doc.save());
