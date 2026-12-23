/**
 * 문제은행.ZOO 공용 데이터 규격 (단일 진실 원천).
 * 화면(app, components), 서버(app/api, lib/server), 데이터 스크립트(scripts, data)가
 * 전부 이 파일의 형태를 따른다. 필드를 지우거나 뜻을 바꾸지 말 것.
 */

// ───────────────────────── 문제 ─────────────────────────

/**
 * 문제 안의 글. 인라인 마크업은 밑줄 `<u>…</u>` 하나만 허용한다.
 * (㉠, ⓐ 같은 기호는 그냥 글자로 둔다.)
 */
export type RichText = string;

export interface TableData {
    caption?: string;
    /** 머리행. 없으면 생략. */
    headers?: RichText[];
    rows: RichText[][];
}

/** 자료 한 덩어리. 한 자료(Material) 안에 여러 블록이 순서대로 들어간다. */
export type MaterialBlock =
    | { kind: "text"; text: RichText }
    | { kind: "dialog"; lines: { speaker: string; text: RichText }[] }
    | { kind: "table"; table: TableData }
    /** <보기>의 ㄱ·ㄴ·ㄷ 처럼 항목별로 참/거짓을 따지는 목록. 항목 하나하나가 클릭 대상. */
    | { kind: "items"; items: { label: string; text: RichText }[] }
    /** 글로 옮기기 어려운 그림. src 는 public 기준 경로(/exams/…png) 또는 data URL. */
    | { kind: "image"; src: string; alt: string };

export interface Material {
    /** 문제 안에서 유일. "m1", "m2" … */
    id: string;
    /** 화면에 보이는 이름표. 예: "보기", "자료", "(가)". 없으면 테두리 상자만. */
    label?: string;
    blocks: MaterialBlock[];
}

export interface Choice {
    no: 1 | 2 | 3 | 4 | 5;
    text: RichText;
}

export type ProblemSource =
    | { type: "kice"; examId: string; number: number; variant: "original" | "revised" }
    /** bookId 가 있으면 선택과목(올린 교과서) 문제. 없으면 성공적인 직업생활. */
    | { type: "upload"; bookId?: string }
    | {
          type: "generated";
          unitId?: string;
          /** 선택과목일 때: 근거로 쓴 교과서(Book.id). */
          bookId?: string;
          /** 선택과목일 때: 같이 만든 문제 세트 id. */
          setId?: string;
          /** 이 문제가 필기·수업 강조 내용을 반영했다면 그 내용 한 줄. 화면에 "필기 반영" 으로 보여 준다. */
          note?: string;
      };

export interface Problem {
    id: string;
    source: ProblemSource;
    /** 발문. 예: "다음 자료에 대한 설명으로 옳은 것은?" */
    stem: RichText;
    materials: Material[];
    choices: Choice[];
    /** 정답 번호. 사진으로 넣은 문제는 분석 전까지 없을 수 있다. */
    answer?: number;
    points?: number;
}

// ───────────────────────── 근거 ─────────────────────────

/** 0~1 로 정규화한 쪽 안의 사각형 [x0, y0, x1, y1]. 원점은 왼쪽 위. */
export type BBox = [number, number, number, number];

export interface TextbookEvidence {
    type: "textbook";
    /** PDF 기준 쪽 (1부터). */
    pdfPage: number;
    /** 책에 인쇄된 쪽 번호. 화면에는 이 값을 "교과서 N쪽" 으로 보여 준다. */
    printedPage: number;
    /** 그 쪽 안에서 몇 번째 줄부터 몇 번째 줄까지 (1부터, 양끝 포함). */
    lineStart: number;
    lineEnd: number;
    /** 근거가 되는 교과서 원문 그대로. */
    quote: string;
    /** 쪽 이미지 경로. 예: "/textbook/p-012.jpg", 올린 교과서는 "/api/books/<id>/page/12" */
    image: string;
    /** 위 줄 범위를 감싸는 영역. 화면은 이 영역만 잘라서 보여 준다. */
    bbox: BBox;
    /** 올린 교과서(선택과목)일 때만: Book.id 와 화면에 보일 책 이름. */
    bookId?: string;
    bookTitle?: string;
    /** 줄 위치를 알 수 없는 책(글자 정보 없는 스캔본)이면 true. 이때 bbox 는 쪽 전체이고 줄 번호는 보여 주지 않는다. */
    pageOnly?: boolean;
}

export interface LawEvidence {
    type: "law";
    lawId: string;
    lawName: string;
    /** 예: "제17조" */
    article: string;
    articleTitle: string;
    /** 예: "제1항 제2호". 조 전체면 생략. */
    clause?: string;
    /** 조문 원문 그대로. */
    quote: string;
    /** 이 조문 내용의 시행일 (YYYY-MM-DD). */
    effectiveDate: string;
}

export type Evidence = TextbookEvidence | LawEvidence;

// ───────────────────────── 분석 ─────────────────────────

/** 선지·보기 항목 하나에 대한 판정과 해설. */
export interface Judgement {
    /** 그 진술 자체가 맞는 말인지. 정답 여부가 아니다. 판단 대상이 아니면 "na". */
    verdict: "true" | "false" | "na";
    /** 한 줄 판정. 예: "틀림: 연소 근로자는 15세 이상 18세 미만." */
    summary: string;
    /** 해설 본문. */
    explanation: string;
    evidence: Evidence[];
    /** 더 알아 두면 좋은 내용. 필요할 때만. */
    extra?: string;
}

export interface Concept {
    id: string;
    /** 칩에 보이는 말. 예: "NCS", "블라인드 채용" */
    term: string;
    /** 한두 문장 정의. */
    definition: string;
    /** 더 긴 설명. 필요할 때만. */
    detail?: string;
    evidence: Evidence[];
}

export interface MaterialAnalysis {
    materialId: string;
    /** 이 자료가 무엇을 말하는지 한 문장. */
    summary: string;
    /** 읽는 법을 단계별로. 표라면 행·열이 뜻하는 것, 눈여겨볼 값. */
    points: string[];
    evidence: Evidence[];
}

export interface Analysis {
    /** 이 문제를 풀려면 무엇을 알아야 하는지 한 문장. 문제 위에 띄운다. */
    focus: string;
    concepts: Concept[];
    /** 선지 번호("1"~"5") → 판정. */
    choices: Record<string, Judgement>;
    /** <보기> 항목별 판정. kind:"items" 블록이 있을 때만. */
    items: { materialId: string; label: string; judgement: Judgement }[];
    materials: MaterialAnalysis[];
    answer: number;
    /** 왜 그 번호가 정답인지 한두 문장. */
    answerReason: string;
    /** 이 문제가 속하는 유형 묶음 (data/clusters.json 의 id). */
    clusterIds: string[];
    /** 1(쉬움) ~ 5(어려움). */
    difficulty: Difficulty;
    difficultyReason: string;
}

export type Difficulty = 1 | 2 | 3 | 4 | 5;

// ───────────────────────── 기출 ─────────────────────────

export interface Exam {
    /** 예: "2026-csat" */
    id: string;
    /** 학년도. */
    year: number;
    kind: "csat" | "june" | "sept";
    /** 예: "2026학년도 수능" */
    title: string;
    /** 원본 문제지 PDF (저장소 기준 경로). */
    pdf: string;
    /** 출처 주소. */
    sourceUrl: string;
}

export type RevisionReason =
    | "law-changed" // 현행법과 달라짐
    | "not-in-textbook" // 교과서에 없는 개념
    | "outdated-data" // 통계·금액·제도 명칭 등이 바뀜
    | "other";

export interface RevisionIssue {
    reason: RevisionReason;
    /** 어디를 고쳤는지. 예: "선지 ③", "자료 2행" */
    where: string;
    before: string;
    after: string;
    /** 왜 고쳤는지. */
    why: string;
    evidence: Evidence[];
}

export interface ExamQuestion {
    /** 예: "2026-csat-07" */
    id: string;
    examId: string;
    number: number;
    /** 원본을 그대로 옮긴 것. */
    original: Problem;
    /** 원본 문제지에서 이 문항이 차지하는 영역 (PDF 쪽 + 정규화 bbox). 원본 PDF 를 만들 때 쓴다. */
    crops: { pdfPage: number; bbox: BBox }[];
    /** 원본 문항 이미지. 예: "/exams/2026-csat/q-07.png" */
    image: string;
    /** 검수 결과. issues 가 비어 있으면 원본 그대로 써도 되는 문항. */
    issues: RevisionIssue[];
    /** 고친 문항. issues 가 있을 때만. */
    revised?: Problem;
    /** 학생에게 보여 줄 판(수정본이 있으면 수정본, 없으면 원본)에 대한 분석. */
    analysis: Analysis;
    /** 교과서 단원 id (data/textbook/toc.json). */
    unitIds: string[];
    /** 자유 태그. 개념·유형. 묶음을 만들 때 쓴다. */
    tags: string[];
}

export interface Cluster {
    id: string;
    /** 예: "근로 계약서 필수 기재 사항" */
    title: string;
    /** 한 문장 설명. */
    description: string;
    kind: "concept" | "type";
    unitId?: string;
    /** 속한 기출 문항 id. 한 문항이 여러 묶음에 들어갈 수 있다. */
    questionIds: string[];
}

// ───────────────────────── 교과서·법령 색인 ─────────────────────────

export interface TextbookLine {
    /** 그 쪽 안에서의 줄 번호 (1부터, 읽는 순서). 한번 정하면 바꾸지 않는다. */
    n: number;
    text: string;
    bbox: BBox;
}

export interface TextbookPage {
    pdfPage: number;
    /** 인쇄된 쪽 번호. 없으면 null. */
    printedPage: number | null;
    /** 이 쪽이 속한 단원 id. */
    unitId: string | null;
    /** 쪽 이미지. "/textbook/p-012.jpg" */
    image: string;
    /** 이미지 픽셀 크기. */
    width: number;
    height: number;
    lines: TextbookLine[];
}

export interface TocUnit {
    /** 예: "5", "5-1", "5-1-2" */
    id: string;
    parentId: string | null;
    level: 1 | 2 | 3;
    title: string;
    /** PDF 쪽 범위 (양끝 포함). */
    pdfPageStart: number;
    pdfPageEnd: number;
}

export interface LawArticle {
    /** 예: "제17조", "제43조의2" */
    no: string;
    title: string;
    /** 조문 전문 (항·호 포함, 줄바꿈 유지). */
    text: string;
}

export interface Law {
    /** 영문 소문자 슬러그. 예: "labor-standards-act" */
    id: string;
    name: string;
    /** 줄임말. 예: "근기법" */
    short?: string;
    /** 현행 시행일 (YYYY-MM-DD). */
    effectiveDate: string;
    /** 공포번호·공포일 등. */
    promulgation: string;
    sourceUrl: string;
    fetchedAt: string;
    articles: LawArticle[];
}

// ───────────────────────── 선택과목: 올린 교과서 ─────────────────────────

/** 사용자가 올린 교과서 한 권. 서버의 data/books/<id>/ 에 저장된다. */
export interface Book {
    fingerprint?: string;
    id: string;
    /** 과목 이름. 예: "자료구조", "컴퓨터네트워크" */
    subject: string;
    /** 책 이름(없으면 파일 이름). */
    title: string;
    fileName: string;
    pageCount: number;
    /** 줄 단위 색인을 어떻게 만들었나. none 이면 쪽 단위 근거만 가능. */
    textSource: "pdf" | "ocr" | "none";
    /** 목차. 쪽 범위는 PDF 쪽 기준. 못 뽑았으면 빈 배열(쪽 범위를 직접 넣는다). */
    toc: TocUnit[];
    /** 인쇄된 쪽 번호 = PDF 쪽 번호 + printedOffset (알 수 없으면 0). */
    printedOffset: number;
    status: "indexing" | "ready" | "error";
    error?: string;
    createdAt: string;
}

/** POST /api/books/[id]/generate 요청의 json 부분. 필기 사진은 multipart 의 notes 필드로 따로 보낸다. */
export interface BookGenerateRequest {
    /** 범위: 목차 단원 id 들. */
    unitIds?: string[];
    /** 범위: PDF 쪽 [시작, 끝] (양끝 포함). unitIds 와 같이 오면 합친다. */
    pageRange?: [number, number];
    /** 만들 문제 수 (1~25). */
    count: number;
    /** 원하는 난이도 1~5. 없으면 섞어서. */
    difficulty?: Difficulty;
    /** 수업 강조 내용(글). */
    emphasis?: string;
}

// ───────────────────────── API ─────────────────────────

export interface SimilarCandidate {
    id: string;
    examTitle: string;
    number: number;
    /** 원본과 달라 고친 문항인지. */
    revised: boolean;
    difficulty: Difficulty;
    /** 기준 문제 대비. */
    relative: "easier" | "same" | "harder";
    /** 겹치는 묶음 id. */
    sharedClusterIds: string[];
    stem: string;
}

export interface SimilarResponse {
    total: number;
    clusters: { id: string; title: string; count: number }[];
    /** 관련도 높은 순. 화면은 사용자가 고른 개수만큼 앞에서부터 가져간다. */
    candidates: SimilarCandidate[];
}

/** /api/analyze 가 보내는 SSE 이벤트. */
export type AnalyzeEvent =
    | { event: "stage"; data: { stage: "read" | "search" | "analyze" | "verify"; label: string } }
    | { event: "done"; data: { problem: Problem; analysis: Analysis } }
    | { event: "error"; data: { message: string } };

/** 내 기출문제은행 (브라우저 localStorage). */
export interface BankSet {
    id: string;
    createdAt: string;
    /** 어떤 문제에서 받았는지. 화면 표시용. */
    fromLabel: string;
    questionIds: string[];
}

export interface BankState {
    version: 1;
    sets: BankSet[];
}
