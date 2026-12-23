import type { Problem } from "./types";

export type GenerationEvent =
    | { event: "draft"; data: { index: number; draft: Problem | null } }
    | { event: "stage"; data: { index: number; label: string } }
    | { event: "problem"; data: { index: number; problem: Problem } }
    | { event: "failed"; data: { index: number; message: string } }
    | { event: "done"; data: null };
export type Emit = (event: GenerationEvent) => void;
export const MAX_COUNT = 25;
export const AI_TASKS = {
    handwriting: "모의고사 필적 확인 문구",
    generate: "성공적인 직업생활 출제",
    book: "선택과목 출제",
    extract: "문제 사진 인식",
    toc: "교과서 목차 확인",
    ocr: "스캔 교과서 글자 인식",
    plan: "분석 근거 검색 계획",
    analyze: "문제 분석 및 해설",
};
export type Task = keyof typeof AI_TASKS;
