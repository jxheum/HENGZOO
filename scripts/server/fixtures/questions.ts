/**
 * 실제 기출 데이터(data/exams/<id>.json)가 아직 없을 때 PDF·은행 테스트용으로 쓰는 손수 만든 ExamQuestion.
 * 원본 영역(crops)과 이미지는 data/exams/_layout/2026-csat.json 의 실제 값을 쓴다.
 */
import fs from "node:fs";
import path from "node:path";
import type { Analysis, ExamQuestion, Problem } from "@/lib/types";

interface LayoutQ {
    number: number;
    answer: number;
    points: number;
    crops: ExamQuestion["crops"];
    image: string;
    text: string;
}

const layout: { questions: LayoutQ[] } = JSON.parse(
    fs.readFileSync(path.join(process.cwd(), "data/exams/_layout/2026-csat.json"), "utf8"),
);

function analysis(answer: number, difficulty: 1 | 2 | 3 | 4 | 5, clusterIds: string[]): Analysis {
    const j = { verdict: "na" as const, summary: "", explanation: "", evidence: [] };
    return {
        focus: "",
        concepts: [],
        choices: { "1": j, "2": j, "3": j, "4": j, "5": j },
        items: [],
        materials: [],
        answer,
        answerReason: "",
        clusterIds,
        difficulty,
        difficultyReason: "",
    };
}

function stub(n: number): Problem {
    const q = layout.questions.find((x) => x.number === n)!;
    const stem = q.text.split("\n")[0].replace(/^\d+\.\s*/, "");
    return {
        id: `2026-csat-${String(n).padStart(2, "0")}-o`,
        source: { type: "kice", examId: "2026-csat", number: n, variant: "original" },
        stem,
        materials: [],
        choices: [1, 2, 3, 4, 5].map((no) => ({ no: no as 1, text: `선지 ${no}` })),
        answer: q.answer,
        points: q.points,
    };
}

function base(n: number, difficulty: 1 | 2 | 3 | 4 | 5, clusterIds: string[]): ExamQuestion {
    const q = layout.questions.find((x) => x.number === n)!;
    return {
        id: `2026-csat-${String(n).padStart(2, "0")}`,
        examId: "2026-csat",
        number: n,
        original: stub(n),
        crops: q.crops,
        image: q.image,
        issues: [],
        analysis: analysis(q.answer, difficulty, clusterIds),
        unitIds: [],
        tags: [],
    };
}

const revised12: Problem = {
    id: "2026-csat-12-r",
    source: { type: "kice", examId: "2026-csat", number: 12, variant: "revised" },
    stem: "다음 라디오 청취자 A, B의 사연을 통해 알 수 있는 내용으로 적절한 것만을 <보기>에서 있는 대로 고른 것은?",
    points: 3,
    materials: [
        {
            id: "m1",
            blocks: [
                {
                    kind: "dialog",
                    lines: [
                        { speaker: "진행자", text: "오늘은 근무 방식에 관한 사연을 소개해 드리겠습니다. 먼저 A 씨의 사연입니다." },
                        {
                            speaker: "A",
                            text: "저는 택배 회사에서 일해요. 이번 주는 물량이 많아서 <u>㉠ 월요일부터 수요일까지는 하루 10시간씩, 목요일과 금요일에는 하루 5시간씩</u> 일하기로 했어요.",
                        },
                        {
                            speaker: "B",
                            text: "저는 보험 회사에 다니는데, 출근과 퇴근 시각을 제가 정할 수 있어요. 다만 오전 10시부터 오후 3시까지는 꼭 회사에 있어야 해요 「근로기준법」 → 확인 · ①②③ ㉠㉡ ⓐ ∼",
                        },
                    ],
                },
            ],
        },
        {
            id: "m2",
            label: "(가)",
            blocks: [
                {
                    kind: "table",
                    table: {
                        caption: "A 씨의 이번 주 근로 시간",
                        headers: ["요일", "월", "화", "수", "목", "금", "합계"],
                        rows: [
                            ["근로 시간", "10시간", "10시간", "10시간", "5시간", "5시간", "40시간"],
                            ["비고", "", "", "", "", "", "탄력적 근로 시간제(2주 이내 단위) 적용"],
                        ],
                    },
                },
                { kind: "text", text: "∙ 위 표는 사용자와 근로자대표가 서면으로 합의한 내용이다.\n∙ 1주 평균 근로 시간은 40시간을 넘지 않는다." },
            ],
        },
        {
            id: "m3",
            label: "보기",
            blocks: [
                {
                    kind: "items",
                    items: [
                        { label: "ㄱ", text: "㉠과 같이 근무하기 위해서는 취업규칙에서 정해야 한다." },
                        { label: "ㄴ", text: "B는 선택적 근로시간제를 활용하여 근무하고 있다." },
                        { label: "ㄷ", text: "클라크(Clark, C. G.)의 산업 분류에 따르면 A, B가 근무하고 있는 회사의 업종은 모두 3차 산업에 해당한다." },
                    ],
                },
            ],
        },
    ],
    choices: [
        { no: 1, text: "ㄱ" },
        { no: 2, text: "ㄴ" },
        { no: 3, text: "ㄱ, ㄷ" },
        { no: 4, text: "ㄴ, ㄷ" },
        { no: 5, text: "ㄱ, ㄴ, ㄷ" },
    ],
    answer: 5,
};

const revised3: Problem = {
    id: "2026-csat-03-r",
    source: { type: "kice", examId: "2026-csat", number: 3, variant: "revised" },
    stem: "다음 채용 공고를 통해 알 수 있는 내용에 대한 설명으로 적절하지 <u>않은</u> 것은?",
    points: 2,
    materials: [
        {
            id: "m1",
            blocks: [
                {
                    kind: "text",
                    text: "(주)○○ 기업 채용 공고\n본사는 NCS(국가직무능력표준) 중심의 블라인드 채용을 실시합니다.\n1) 서류 전형: 자기소개서와 경험 기술서\n2) 1차 면접: 손실 발생이 우려되는 상황을 기꺼이 받아들이는 자세를 주제로 발표",
                },
            ],
        },
    ],
    choices: [
        { no: 1, text: "서류 전형에서 출신지, 가족 관계, 학력을 평가에 활용하지 않는다." },
        { no: 2, text: "1차 면접의 주제는 기업가 정신 중 ‘위험 감수성’에 해당한다." },
        { no: 3, text: "직무 수행에 필요한 능력을 중심으로 평가한다." },
        { no: 4, text: "발표 면접은 지원자의 논리성과 표현력을 평가할 수 있다." },
        { no: 5, text: "블라인드 채용에서는 지원자의 사진을 반드시 제출하게 한다." },
    ],
    answer: 5,
};

export function fixtureQuestions(): ExamQuestion[] {
    const q3 = base(3, 3, ["fx-hiring"]);
    q3.issues = [
        {
            reason: "outdated-data",
            where: "자료 첫 문단",
            before: "자산총액 90억 원의 IT 기업으로, 「독점규제 및 공정거래에 관한 법률」에 따른 상호출자제한기업집단의 소속 회사",
            after: "(해당 문장 삭제)",
            why: "중소기업 판단 기준이 시행령 개정으로 바뀌어 <보기> ㄹ의 판단이 달라질 수 있으므로 해당 자료를 빼고 선지형으로 고쳤다.",
            evidence: [
                {
                    type: "law",
                    lawId: "labor-standards-act",
                    lawName: "근로기준법",
                    article: "제17조",
                    articleTitle: "근로조건의 명시",
                    clause: "제1항",
                    quote: "사용자는 근로계약을 체결할 때에 근로자에게 다음 각 호의 사항을 명시하여야 한다.",
                    effectiveDate: "2026-10-08",
                },
            ],
        },
    ];
    q3.revised = revised3;
    const q8 = base(8, 2, ["fx-hiring", "fx-ethics"]);
    const q12 = base(12, 4, ["fx-worktime"]);
    q12.issues = [
        {
            reason: "law-changed",
            where: "<보기> ㄱ",
            before: "A가 이번 주와 같이 근무하기 위해서는 근로자대표와 사용자의 서면 합의가 필요하다.",
            after: "㉠과 같이 근무하기 위해서는 취업규칙에서 정해야 한다.",
            why: "2주 이내 단위 탄력적 근로시간제는 취업규칙으로 정할 수 있다(근로기준법 제51조 제1항). 자료에 표를 넣어 단위 기간을 분명히 했다.",
            evidence: [
                {
                    type: "textbook",
                    pdfPage: 120,
                    printedPage: 118,
                    lineStart: 3,
                    lineEnd: 5,
                    quote: "탄력적 근로 시간제는 일이 많을 때에는 근로 시간을 늘리고 적을 때에는 줄이는 제도이다.",
                    image: "/textbook/p-120.jpg",
                    bbox: [0.1, 0.2, 0.9, 0.3],
                },
            ],
        },
    ];
    q12.revised = revised12;
    const q7 = base(7, 1, ["fx-ethics"]);
    return [q3, q7, q8, q12];
}
