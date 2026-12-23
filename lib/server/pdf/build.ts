/**
 * 기출 모음 PDF.
 * - original: 평가원 문제지 PDF 에서 문항 영역(crops)을 그대로 잘라 붙인다(벡터 그대로).
 * - revised: 고친 문항(issues 있음)만 구조화된 revised 로 다시 조판하고 "수정" 표시, 끝에 고친 내용과 근거.
 * HTTP 와 무관하게 스크립트에서 바로 부를 수 있다.
 */
import fs from "node:fs";
import { PDFDocument, type PDFEmbeddedPage, PDFObjectCopier, PDFPage, type PDFPageLeaf, rgb } from "pdf-lib";
import type { Evidence, Exam, ExamQuestion, Problem } from "@/lib/types";
import { examTitle, fallbackExam } from "../bank";
import { getExams, repoPath } from "../data";
import { BLACK, drawLines, type Fonts, GRAY, layout, loadFonts, type Run, textWidth } from "./text";
import { type Block, typesetProblem } from "./typeset";

const A4: [number, number] = [595.28, 841.89];
const M = { top: 54, bottom: 50, left: 44, right: 44 };
const COL_W = A4[0] - M.left - M.right;
const BODY = 10.5;
const RED = rgb(0.78, 0.13, 0.13);
const CIRCLED = "①②③④⑤";

export type PdfVariant = "original" | "revised";

/** 이 파일이 직접 쓰는 글자(글꼴 줄이기용) */
const STATIC_TEXT =
    "문제은행.ZOO 기출 모음 · 성공적인 직업생활 · 원본 수정본 비슷한 유형 기출 문항 평가원 문제지 원본 그대로 현행 법령과 교과서에 맞게 고친 판 " +
    "(고친 문항은 “수정” 표시, 고친 내용은 맨 뒤에) 문항 출처: 한국교육과정평가원 대학수학능력시험 직업탐구 영역 정답 순서 번 쪽 줄 번째 " +
    "원본 문항의 저작권은 한국교육과정평가원에 있습니다. 수정본의 고친 문항은 학습용으로 문제은행.ZOO가 다시 쓴 것입니다. 무엇을 왜 고쳤나 " +
    "법 개정 교과서에 없는 개념 바뀐 자료·제도 기타 원래 고친 뒤 이유 교과서 시행 「」 “” [그림] [점] ~ 학년도 수능 6월 9월 모의평가 제 항 호 조";

class Flow {
    page!: PDFPage;
    y = 0;
    pageNo = 0;
    constructor(
        private doc: PDFDocument,
        private fonts: Fonts,
        private headerText: string,
    ) {}

    get bottom() {
        return M.bottom;
    }
    get fullHeight() {
        return A4[1] - M.top - M.bottom;
    }

    newPage() {
        this.page = this.doc.addPage(A4);
        this.pageNo++;
        this.y = A4[1] - M.top;
        const f = this.fonts;
        this.page.drawText(this.headerText, { x: M.left, y: A4[1] - 32, size: 8, font: f.reg, color: GRAY });
        this.page.drawLine({ start: { x: M.left, y: A4[1] - 38 }, end: { x: A4[0] - M.right, y: A4[1] - 38 }, thickness: 0.4, color: GRAY });
        const foot = `${this.pageNo}`;
        const fw = f.reg.widthOfTextAtSize(foot, 8.5);
        this.page.drawText(foot, { x: (A4[0] - fw) / 2, y: 26, size: 8.5, font: f.reg, color: GRAY });
        const src = "문항 출처: 한국교육과정평가원 대학수학능력시험";
        const sw = f.reg.widthOfTextAtSize(src, 7);
        this.page.drawText(src, { x: A4[0] - M.right - sw, y: 26, size: 7, font: f.reg, color: GRAY });
    }

    room() {
        return this.y - M.bottom;
    }

    ensure(h: number) {
        if (!this.page || h > this.room()) this.newPage();
    }

    place(b: Block, x = M.left) {
        this.ensure(b.height);
        b.draw(this.page, x, this.y);
        this.y -= b.height;
    }

    gap(h: number) {
        this.y -= h;
    }

    /** 줄 단위로 쪽을 넘기며 문단을 흘린다 */
    text(runs: Run[], size: number, opts: { indent?: number; hang?: number; gapAfter?: number; color?: ReturnType<typeof rgb> } = {}) {
        const x = M.left + (opts.indent ?? 0);
        const lines = layout(runs, COL_W - (opts.indent ?? 0), size, this.fonts, { hang: opts.hang });
        const L = size * 1.6;
        for (const l of lines) {
            this.ensure(L);
            drawLines(this.page, [l], x, this.y, L, opts.color);
            this.y -= L;
        }
        this.y -= opts.gapAfter ?? 0;
    }
}

/** 문항 머리말: "2026학년도 수능 · 7번" (+ 수정 표시) */
function captionBlock(q: ExamQuestion, fonts: Fonts, revisedMark: boolean): Block {
    const text = `${examTitle(q.examId)} · ${q.number}번`;
    const size = 9;
    const w = fonts.bold.widthOfTextAtSize(text, size);
    return {
        height: size * 2.1,
        draw: (page, x, top) => {
            const base = top - size * 1.15;
            page.drawRectangle({ x, y: base - 3, width: 2.2, height: size + 3, color: BLACK });
            page.drawText(text, { x: x + 7, y: base, size, font: fonts.bold, color: BLACK });
            if (revisedMark) {
                const tag = "수정";
                const tw = fonts.bold.widthOfTextAtSize(tag, size - 1);
                const tx = x + 7 + w + 8;
                page.drawRectangle({ x: tx - 4, y: base - 3, width: tw + 8, height: size + 4, borderColor: RED, borderWidth: 0.8 });
                page.drawText(tag, { x: tx, y: base, size: size - 1, font: fonts.bold, color: RED });
            }
        },
    };
}

/**
 * 원본 문제지 쪽을 우리 문서로 옮겨 온다. 시험마다 복사기(copier) 하나를 같이 써서
 * 같은 쪽·글꼴·그림을 여러 번 잘라 붙여도 한 번만 들어가게 한다.
 */
interface SourcePages {
    page(exam: Exam, pdfPage: number): Promise<PDFPage | null>;
}

function sourcePages(doc: PDFDocument): SourcePages {
    const srcs = new Map<string, Promise<{ src: PDFDocument; copier: PDFObjectCopier } | null>>();
    const pages = new Map<string, PDFPage>();
    return {
        async page(exam, pdfPage) {
            const key = `${exam.id}:${pdfPage}`;
            const hit = pages.get(key);
            if (hit) return hit;
            if (!srcs.has(exam.id)) {
                srcs.set(
                    exam.id,
                    (async () => {
                        const abs = repoPath(exam.pdf);
                        if (!abs || !fs.existsSync(abs)) return null;
                        const src = await PDFDocument.load(fs.readFileSync(abs), { ignoreEncryption: true });
                        return { src, copier: PDFObjectCopier.for(src.context, doc.context) };
                    })().catch(() => null),
                );
            }
            const s = await srcs.get(exam.id)!;
            if (!s || pdfPage < 1 || pdfPage > s.src.getPageCount()) return null;
            const leaf = s.copier.copy(s.src.getPage(pdfPage - 1).node) as PDFPageLeaf;
            const page = PDFPage.of(leaf, doc.context.register(leaf), doc);
            pages.set(key, page);
            return page;
        },
    };
}

/** 원본 문항 영역을 잘라 붙인 블록들 (crops 가 여러 개면 이어서) */
async function originalBlocks(doc: PDFDocument, q: ExamQuestion, exam: Exam, src: SourcePages, maxH: number): Promise<Block[] | null> {
    if (!q.crops?.length) return null;
    const pieces: { emb: PDFEmbeddedPage; w: number; h: number }[] = [];
    for (const c of q.crops) {
        const page = await src.page(exam, c.pdfPage);
        if (!page) return null;
        const mb = page.getMediaBox();
        const [x0, y0, x1, y1] = c.bbox;
        const left = mb.x + Math.min(x0, x1) * mb.width;
        const right = mb.x + Math.max(x0, x1) * mb.width;
        const top = mb.y + mb.height - Math.min(y0, y1) * mb.height;
        const bottom = mb.y + mb.height - Math.max(y0, y1) * mb.height;
        const emb = await doc.embedPage(page, { left, bottom, right, top });
        pieces.push({ emb, w: right - left, h: top - bottom });
    }
    const maxW = Math.max(...pieces.map((p) => p.w));
    let scale = Math.min(1.15, COL_W / maxW);
    // 한 쪽에 다 들어가지 않으면(조각이 하나일 때) 줄인다
    if (pieces.length === 1 && pieces[0].h * scale > maxH) scale = maxH / pieces[0].h;
    return pieces.map((p) => {
        const s = Math.min(scale, maxH / p.h);
        return {
            height: p.h * s + 6,
            draw: (page, x, top) => page.drawPage(p.emb, { x, y: top - p.h * s, xScale: s, yScale: s }),
        };
    });
}

/** 원문 이미지(public/exams/…png)로 대신 */
async function imageFallback(doc: PDFDocument, q: ExamQuestion, maxH: number): Promise<Block[] | null> {
    if (!q.image) return null;
    const abs = repoPath(`public/${q.image.replace(/^\/+/, "")}`);
    if (!abs || !fs.existsSync(abs)) return null;
    const bytes = fs.readFileSync(abs);
    const img = /\.png$/i.test(abs) ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);
    const scale = Math.min(COL_W / img.width, maxH / img.height, 0.6);
    return [
        {
            height: img.height * scale + 6,
            draw: (page, x, top) => page.drawImage(img, { x, y: top - img.height * scale, width: img.width * scale, height: img.height * scale }),
        },
    ];
}

function evidenceLabel(ev: Evidence): string {
    if (ev.type === "textbook") {
        return `교과서 ${ev.printedPage}쪽 ${ev.lineStart === ev.lineEnd ? `${ev.lineStart}번째 줄` : `${ev.lineStart}~${ev.lineEnd}번째 줄`}: “${ev.quote}”`;
    }
    return `「${ev.lawName}」 ${ev.article}${ev.clause ? ` ${ev.clause}` : ""}(${ev.articleTitle}, ${ev.effectiveDate} 시행): “${ev.quote}”`;
}

function answerOf(q: ExamQuestion, variant: PdfVariant): number | undefined {
    const useRevised = variant === "revised" && q.issues?.length && q.revised;
    if (useRevised) return q.revised!.answer ?? q.analysis?.answer;
    return q.original?.answer ?? (q.issues?.length ? undefined : q.analysis?.answer);
}

export async function buildBankPdf(questions: ExamQuestion[], variant: PdfVariant): Promise<Uint8Array> {
    const doc = await PDFDocument.create();
    const titleText = questions.map((q) => examTitle(q.examId)).join(" ");
    const fonts = await loadFonts(doc, STATIC_TEXT + titleText + JSON.stringify(questions));
    const title = `문제은행.ZOO 기출 모음 · 성공적인 직업생활 · ${variant === "original" ? "원본" : "수정본"}`;
    doc.setTitle(title);
    doc.setAuthor("문제은행.ZOO");
    doc.setSubject("문항 출처: 한국교육과정평가원 대학수학능력시험 직업탐구 영역(성공적인 직업생활)");
    doc.setCreator("문제은행.ZOO");
    doc.setProducer("문제은행.ZOO (pdf-lib)");

    const flow = new Flow(doc, fonts, title);
    const pdfs = sourcePages(doc);
    const exams = new Map<string, Exam>(getExams().map((e) => [e.id, e]));
    flow.newPage();

    // 표지 줄
    flow.text([{ text: "성공적인 직업생활 · 비슷한 유형 기출", bold: true }], 15, { gapAfter: 2 });
    flow.text(
        [
            {
                text:
                    variant === "original"
                        ? `${questions.length}문항 · 평가원 문제지 원본 그대로`
                        : `${questions.length}문항 · 현행 법령과 교과서에 맞게 고친 판 (고친 문항은 “수정” 표시, 고친 내용은 맨 뒤에)`,
            },
        ],
        9,
        { color: GRAY, gapAfter: 10 },
    );

    for (const q of questions) {
        const exam = exams.get(q.examId) ?? fallbackExam(q.examId);
        const useRevised = variant === "revised" && (q.issues?.length ?? 0) > 0 && !!q.revised;
        const cap = captionBlock(q, fonts, useRevised);
        let blocks: Block[] | null = null;
        if (useRevised) {
            blocks = await typesetProblem(doc, q.revised as Problem, fonts, { width: COL_W, size: BODY, number: q.number });
        } else {
            blocks =
                (await originalBlocks(doc, q, exam, pdfs, flow.fullHeight - cap.height - 10)) ??
                (await imageFallback(doc, q, flow.fullHeight - cap.height - 10));
            if (!blocks) {
                // 원본 영역 정보가 없으면 구조화된 원문을 조판
                blocks = await typesetProblem(doc, q.original, fonts, { width: COL_W, size: BODY, number: q.number });
            }
        }
        // 머리말 + 첫 블록은 같은 쪽에. 문항 전체가 한 쪽에 들어가면 쪼개지 않는다.
        const total = cap.height + blocks.reduce((s, b) => s + b.height, 0);
        if (total <= flow.fullHeight) flow.ensure(total);
        else flow.ensure(cap.height + (blocks[0]?.height ?? 0));
        flow.place(cap);
        for (const b of blocks) flow.place(b);
        flow.gap(18);
    }

    // ───────── 정답 ─────────
    flow.newPage();
    flow.text([{ text: "정답", bold: true }], 14, { gapAfter: 6 });
    const rows = questions.map((q, i) => ({
        i: i + 1,
        label: `${examTitle(q.examId)} ${q.number}번`,
        ans: answerOf(q, variant),
        mark: variant === "revised" && (q.issues?.length ?? 0) > 0 && !!q.revised,
    }));
    const rowH = 17;
    const colsX = [M.left, M.left + 40, M.left + 300];
    const headerRow = () => {
        flow.ensure(rowH * 2);
        const p = flow.page;
        p.drawRectangle({ x: M.left, y: flow.y - rowH, width: 360, height: rowH, color: rgb(0.92, 0.92, 0.92) });
        ["순서", "문항", "정답"].forEach((t, k) => p.drawText(t, { x: colsX[k] + 6, y: flow.y - rowH + 5, size: 9, font: fonts.bold }));
        flow.y -= rowH;
    };
    headerRow();
    for (const r of rows) {
        if (flow.room() < rowH) {
            flow.newPage();
            headerRow();
        }
        const p = flow.page;
        const base = flow.y - rowH + 5;
        p.drawText(String(r.i), { x: colsX[0] + 6, y: base, size: 9, font: fonts.reg });
        p.drawText(r.label, { x: colsX[1] + 6, y: base, size: 9, font: fonts.reg });
        if (r.mark) {
            const lw = fonts.reg.widthOfTextAtSize(r.label, 9);
            p.drawText("수정", { x: colsX[1] + 12 + lw, y: base, size: 8, font: fonts.bold, color: RED });
        }
        const ans = r.ans ? CIRCLED[r.ans - 1] : "-";
        p.drawText(ans, { x: colsX[2] + 10, y: base, size: 10, font: fonts.reg });
        p.drawLine({ start: { x: M.left, y: flow.y - rowH }, end: { x: M.left + 360, y: flow.y - rowH }, thickness: 0.3, color: GRAY });
        flow.y -= rowH;
    }
    flow.gap(14);
    flow.text(
        [{ text: "문항 출처: 한국교육과정평가원. 원본 문항의 저작권은 한국교육과정평가원에 있습니다. 수정본의 고친 문항은 학습용으로 문제은행.ZOO가 다시 쓴 것입니다." }],
        8,
        { color: GRAY },
    );

    // ───────── 고친 내용 ─────────
    if (variant === "revised") {
        const changed = questions.filter((q) => (q.issues?.length ?? 0) > 0 && q.revised);
        if (changed.length) {
            flow.gap(18);
            flow.ensure(80);
            flow.text([{ text: "무엇을 왜 고쳤나", bold: true }], 14, { gapAfter: 6 });
            const reasonName: Record<string, string> = {
                "law-changed": "법 개정",
                "not-in-textbook": "교과서에 없는 개념",
                "outdated-data": "바뀐 자료·제도",
                other: "기타",
            };
            for (const q of changed) {
                flow.ensure(60);
                flow.place(captionBlock(q, fonts, true));
                for (const iss of q.issues) {
                    const S = 9.5;
                    const lab = (t: string): Run => ({ text: t, bold: true });
                    flow.text([lab(`${iss.where}`), { text: ` (${reasonName[iss.reason] ?? iss.reason})` }], S, { indent: 8 });
                    const hang = textWidth([{ text: "고친 뒤  " }], S, fonts);
                    flow.text([lab("원래  "), { text: iss.before }], S, { indent: 8, hang });
                    flow.text([lab("고친 뒤  "), { text: iss.after }], S, { indent: 8, hang });
                    flow.text([lab("이유  "), { text: iss.why }], S, { indent: 8, hang });
                    for (const ev of iss.evidence ?? []) {
                        flow.text([{ text: "· " + evidenceLabel(ev).replace(/<\/?u>/g, "") }], 8.5, { indent: 8 + hang, hang: 8, color: rgb(0.25, 0.25, 0.25) });
                    }
                    flow.gap(6);
                }
                flow.gap(8);
            }
        }
    }

    return doc.save();
}

