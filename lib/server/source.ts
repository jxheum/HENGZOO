/**
 * 근거로 쓰는 교과서 색인. 기본은 내장 「성공적인 직업생활」(천재), 선택과목은 올린 책.
 * 검색·검증·프롬프트는 전역 대신 이 값을 받아서 쓴다.
 */
import type { TextbookPage, TocUnit } from "@/lib/types";
import { getPages, getToc } from "./data";

export interface TextSource {
    /** 캐시 키. "builtin" 또는 "book:<id>" */
    key: string;
    kind: "builtin" | "book";
    /** 과목 이름 */
    subject: string;
    /** 교과서 이름 */
    title: string;
    pages(): TextbookPage[];
    toc(): TocUnit[];
    /** 올린 책: 인쇄 쪽 = pdf 쪽 + printedOffset. 내장 책은 null(쪽마다 printedPage 사용). */
    printedOffset: number | null;
    /** 올린 책 id */
    bookId?: string;
    /** 줄 위치를 모르는 책(스캔본) */
    pageOnly: boolean;
}

export const BUILTIN: TextSource = {
    key: "builtin",
    kind: "builtin",
    subject: "성공적인 직업생활",
    title: "성공적인 직업생활(천재교육)",
    pages: getPages,
    toc: getToc,
    printedOffset: null,
    pageOnly: false,
};

const pageMaps = new WeakMap<TextbookPage[], Map<number, TextbookPage>>();

export function pageOf(src: TextSource, pdfPage: number): TextbookPage | undefined {
    const pages = src.pages();
    let m = pageMaps.get(pages);
    if (!m) {
        m = new Map(pages.map((p) => [p.pdfPage, p]));
        pageMaps.set(pages, m);
    }
    return m.get(pdfPage);
}

let offsetFor: TextbookPage[] | null = null;
let offsetVal = 0;
/** 이 책에서 쪽 p 의 인쇄 쪽 번호 */
export function printedOf(src: TextSource, p: TextbookPage): number {
    if (src.printedOffset != null) {
        const v = p.pdfPage + src.printedOffset;
        return v >= 1 ? v : p.pdfPage;
    }
    if (p.printedPage != null) return p.printedPage;
    // 내장 책: 인쇄 쪽 번호가 없는 쪽은 (pdf - 인쇄) 최빈값으로
    const pages = src.pages();
    if (offsetFor !== pages) {
        const freq = new Map<number, number>();
        for (const q of pages) if (q.printedPage != null) freq.set(q.pdfPage - q.printedPage, (freq.get(q.pdfPage - q.printedPage) ?? 0) + 1);
        offsetVal = [...freq.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0;
        offsetFor = pages;
    }
    return p.pdfPage - offsetVal;
}

/** 단원 제목 경로 "대단원 > 중단원" */
export function unitTitleIn(toc: TocUnit[], unitId: string | null | undefined): string {
    if (!unitId) return "";
    const chain: string[] = [];
    let cur = toc.find((u) => u.id === unitId);
    let guard = 0;
    while (cur && guard++ < 10) {
        chain.unshift(cur.title);
        const pid: string | null = cur.parentId;
        cur = pid ? toc.find((u) => u.id === pid) : undefined;
    }
    return chain.join(" > ");
}

/** 쪽이 속한 가장 깊은 단원 */
export function unitOfPage(toc: TocUnit[], pdfPage: number): TocUnit | undefined {
    return toc
        .filter((u) => pdfPage >= u.pdfPageStart && pdfPage <= u.pdfPageEnd)
        .sort((a, b) => b.level - a.level)[0];
}
