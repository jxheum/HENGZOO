import type { Cluster, Exam, TocUnit } from "@/lib/types";

/** 시연용 고정 데이터. 실제 목차·시험 목록은 서버가 준다. */

function exam(year: number): Exam {
    return {
        id: `${year}-csat`,
        year,
        kind: "csat",
        title: `${year}학년도 수능`,
        pdf: `data/raw/exams/${year}-csat/paper.pdf`,
        sourceUrl: "https://www.suneung.re.kr/",
    };
}

export const EXAMS: Exam[] = [2026, 2025, 2024, 2023, 2022].map(exam);

export const CLUSTERS: Cluster[] = [
    {
        id: "c-contract",
        title: "근로 계약과 근로 조건",
        description: "근로 계약서에 적어야 할 사항과 근로 시간·휴일·휴가 기준을 묻는다.",
        kind: "concept",
        unitId: "5-1",
        questionIds: ["2026-csat-07", "2026-csat-11", "2024-csat-12", "2022-csat-14"],
    },
    {
        id: "c-dismissal",
        title: "해고와 권익 침해 구제",
        description: "해고 요건, 직장 내 괴롭힘, 구제 절차를 묻는다.",
        kind: "concept",
        unitId: "5-1",
        questionIds: ["2024-csat-12", "2025-csat-09"],
    },
    {
        id: "c-interview",
        title: "면접 유형",
        description: "면접 방식별 특징과 대응 전략을 구분한다.",
        kind: "concept",
        unitId: "3-3",
        questionIds: ["2023-csat-05"],
    },
    {
        id: "t-table-bogi",
        title: "표 + <보기> 판단형",
        description: "표를 읽고 <보기>의 진술을 하나씩 가려낸다.",
        kind: "type",
        questionIds: ["2026-csat-07", "2022-csat-14"],
    },
    {
        id: "t-case",
        title: "사례 적용형",
        description: "대화·공고 같은 사례에 개념을 대입한다.",
        kind: "type",
        questionIds: ["2024-csat-12", "2025-csat-09", "2023-csat-05", "2026-csat-11"],
    },
];

function unit(id: string, title: string, start: number, end: number): TocUnit {
    const parts = id.split("-");
    return {
        id,
        parentId: parts.length > 1 ? parts.slice(0, -1).join("-") : null,
        level: parts.length as 1 | 2 | 3,
        title,
        pdfPageStart: start,
        pdfPageEnd: end,
    };
}

export const TOC: TocUnit[] = [
    unit("1", "직업 생활과 직업 윤리", 10, 43),
    unit("1-1", "일과 직업", 12, 21),
    unit("1-2", "직업 윤리", 22, 33),
    unit("1-3", "직업 세계의 변화", 34, 43),
    unit("2", "진로 직업 설계와 직업 기초 능력", 44, 79),
    unit("2-1", "진로 직업 탐색", 46, 53),
    unit("2-2", "진로 직업 설계", 54, 57),
    unit("2-3", "직업 기초 능력의 개발", 58, 79),
    unit("3", "취업과 창업", 80, 123),
    unit("3-1", "채용 정보와 구직 활동", 82, 89),
    unit("3-2", "입사 서류 작성", 90, 95),
    unit("3-3", "면접과 이미지 메이킹", 96, 109),
    unit("3-4", "창업의 이해", 110, 123),
    unit("4", "직장 생활과 자기 관리", 124, 165),
    unit("4-1", "직장 예절과 의사소통", 126, 141),
    unit("4-2", "경력 개발과 자기 관리", 142, 165),
    unit("5", "근로관계와 산업 안전", 166, 223),
    unit("5-1", "근로관계와 법", 168, 195),
    unit("5-1-1", "근로 관련 법", 168, 171),
    unit("5-1-2", "근로관계와 근로 계약 체결", 172, 175),
    unit("5-1-3", "권익의 침해와 차별 시정", 176, 195),
    unit("5-2", "산업 안전과 재해 예방", 196, 223),
];
