/**
 * 모델 입출력용 zod 스키마 (구조화 출력). lib/types.ts 의 형태를 따르되,
 * 서버가 채우는 필드(id, printedPage, bbox, image, lawName …)는 빠져 있다.
 * 선택 필드는 optional 대신 nullable 로 둬서 모델이 항상 키를 쓰게 한다.
 */
import { z } from "zod";

// ───────── 문제 ─────────

const Rich = z.string();

export const BlockOut = z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("text"), text: Rich }),
    z.object({
        kind: z.literal("dialog"),
        lines: z.array(z.object({ speaker: z.string(), text: Rich })),
    }),
    z.object({
        kind: z.literal("table"),
        caption: z.string().nullable(),
        headers: z.array(Rich).nullable(),
        rows: z.array(z.array(Rich)),
    }),
    z.object({
        kind: z.literal("items"),
        items: z.array(z.object({ label: z.string(), text: Rich })),
    }),
    z.object({
        kind: z.literal("image"),
        alt: z.string(),
        /** 사진 안에서 그림이 있는 영역 [x0,y0,x1,y1] (0~1). 생성 문제에서는 쓰지 않음. */
        bbox: z.array(z.number()).nullable(),
    }),
]);
export type BlockOut = z.infer<typeof BlockOut>;

export const MaterialOut = z.object({
    label: z.string().nullable(),
    blocks: z.array(BlockOut),
});

export const ProblemOut = z.object({
    stem: Rich,
    materials: z.array(MaterialOut),
    /** 선지 다섯 개의 내용(①~⑤ 기호 없이) */
    choices: z.array(Rich),
    points: z.number().nullable(),
});
export type ProblemOut = z.infer<typeof ProblemOut>;

export const ExtractOut = z.object({
    /** 시험 문항 한 개가 읽을 수 있게 찍혔는지 */
    status: z.enum(["ok", "not_question", "unreadable", "multiple"]),
    /** status 가 ok 가 아닐 때 이유 (한국어 한 문장) */
    reason: z.string().nullable(),
    problem: ProblemOut.nullable(),
});

export const GenerateOut = z.object({
    concept: z.string(),
    /** 출제 의도: 어떤 교과서 내용(쪽·줄)을 묻는지 */
    plan: z.string(),
    problem: ProblemOut,
    answer: z.number().int(),
    /** 선지마다 정답인지와 근거(교과서 쪽·줄) — 정답이 하나뿐인지 스스로 점검 */
    check: z.array(
        z.object({
            no: z.number().int(),
            isAnswer: z.boolean(),
            why: z.string(),
        }),
    ),
});

// ───────── 검색 계획 ─────────

export const PlanOut = z.object({
    unitIds: z.array(z.string()),
    concepts: z.array(z.string()),
    terms: z.array(z.string()),
    targets: z.array(z.object({ key: z.string(), terms: z.array(z.string()) })),
    laws: z.array(z.object({ law: z.string(), articles: z.array(z.string()) })),
});

// ───────── 분석 ─────────

export const EvidenceOut = z.discriminatedUnion("type", [
    z.object({
        type: z.literal("textbook"),
        pdfPage: z.number().int(),
        lineStart: z.number().int(),
        lineEnd: z.number().int(),
        quote: z.string(),
    }),
    z.object({
        type: z.literal("law"),
        lawId: z.string(),
        article: z.string(),
        clause: z.string().nullable(),
        quote: z.string(),
    }),
]);
export type EvidenceOut = z.infer<typeof EvidenceOut>;

const Verdict = z.enum(["true", "false", "na"]);

const JudgementOut = z.object({
    verdict: Verdict,
    summary: z.string(),
    explanation: z.string(),
    extra: z.string().nullable(),
    evidence: z.array(EvidenceOut),
});

export const AnalysisOut = z.object({
    focus: z.string(),
    concepts: z.array(
        z.object({
            term: z.string(),
            definition: z.string(),
            detail: z.string().nullable(),
            evidence: z.array(EvidenceOut),
        }),
    ),
    // 선지 판정을 먼저 쓰게 한다(뒤에 두면 가끔 하나만 쓰고 끝내는 일이 있었다)
    choices: z.array(JudgementOut.extend({ no: z.number().int() })),
    materials: z.array(
        z.object({
            materialId: z.string(),
            summary: z.string(),
            points: z.array(z.string()),
            evidence: z.array(EvidenceOut),
        }),
    ),
    items: z.array(
        JudgementOut.extend({
            materialId: z.string(),
            label: z.string(),
        }),
    ),
    answer: z.number().int(),
    answerReason: z.string(),
    clusterIds: z.array(z.string()),
    difficulty: z.number().int(),
    difficultyReason: z.string(),
});
export type AnalysisOut = z.infer<typeof AnalysisOut>;
