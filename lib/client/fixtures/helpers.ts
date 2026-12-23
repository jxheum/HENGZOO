import type { BBox, Judgement, LawEvidence, TextbookEvidence, Evidence } from "@/lib/types";
import { TEXTBOOK_LINES } from "./textbookLines";

/** 교과서 근거: 쪽과 줄 범위만 주면 인용문·영역을 줄 색인에서 채운다. (이 쪽들은 PDF 쪽 = 인쇄 쪽) */
export function tb(pdfPage: number, lineStart: number, lineEnd: number = lineStart): TextbookEvidence {
    const lines = (TEXTBOOK_LINES[pdfPage] ?? []).filter(([n]) => n >= lineStart && n <= lineEnd);
    const bbox: BBox = lines.length
        ? [
              Math.min(...lines.map((l) => l[2][0])),
              Math.min(...lines.map((l) => l[2][1])),
              Math.max(...lines.map((l) => l[2][2])),
              Math.max(...lines.map((l) => l[2][3])),
          ]
        : [0.1, 0.1, 0.9, 0.2];
    return {
        type: "textbook",
        pdfPage,
        printedPage: pdfPage,
        lineStart,
        lineEnd,
        quote: lines.map((l) => l[1]).join(" "),
        image: `/textbook/p-${String(pdfPage).padStart(3, "0")}.jpg`,
        bbox,
    };
}

const LABOR = { lawId: "labor-standards-act", lawName: "근로기준법", effectiveDate: "2025-10-23" };
const EQUAL = {
    lawId: "equal-employment-act",
    lawName: "남녀고용평등과 일ㆍ가정 양립 지원에 관한 법률",
    effectiveDate: "2025-02-23",
};

export const LAW = {
    dismissalNotice: {
        type: "law",
        ...LABOR,
        article: "제26조",
        articleTitle: "해고의 예고",
        quote: "사용자는 근로자를 해고(경영상 이유에 의한 해고를 포함한다)하려면 적어도 30일 전에 예고를 하여야 하고, 30일 전에 예고를 하지 아니하였을 때에는 30일분 이상의 통상임금을 지급하여야 한다.",
    },
    dismissalWritten: {
        type: "law",
        ...LABOR,
        article: "제27조",
        articleTitle: "해고사유 등의 서면통지",
        clause: "제2항",
        quote: "근로자에 대한 해고는 제1항에 따라 서면으로 통지하여야 효력이 있다.",
    },
    paternityLeave: {
        type: "law",
        ...EQUAL,
        article: "제18조의2",
        articleTitle: "배우자 출산휴가",
        clause: "제1항",
        quote: "사업주는 근로자가 배우자의 출산을 이유로 휴가(이하 “배우자 출산휴가”라 한다)를 고지하는 경우에 20일의 휴가를 주어야 한다. 이 경우 사용한 휴가기간은 유급으로 한다.",
    },
    minorHours: {
        type: "law",
        ...LABOR,
        article: "제69조",
        articleTitle: "근로시간",
        quote: "15세 이상 18세 미만인 사람의 근로시간은 1일에 7시간, 1주에 35시간을 초과하지 못한다. 다만, 당사자 사이의 합의에 따라 1일에 1시간, 1주에 5시간을 한도로 연장할 수 있다.",
    },
} satisfies Record<string, LawEvidence>;

export function J(
    verdict: Judgement["verdict"],
    summary: string,
    explanation: string,
    evidence: Evidence[],
    extra?: string,
): Judgement {
    return extra ? { verdict, summary, explanation, evidence, extra } : { verdict, summary, explanation, evidence };
}
