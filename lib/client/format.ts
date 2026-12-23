import type {
    Evidence,
    Exam,
    LawEvidence,
    Problem,
    RevisionReason,
    RichText,
    SimilarCandidate,
    TextbookEvidence,
} from "@/lib/types";

export const CIRCLED = ["①", "②", "③", "④", "⑤"] as const;

export function circled(no: number): string {
    return CIRCLED[no - 1] ?? String(no);
}

/** `<u>` 표시를 걷어 낸 글. */
export function plainText(text: RichText): string {
    return text.replace(/<\/?u>/g, "");
}

export function snippet(text: RichText, max = 60): string {
    const s = plainText(text).replace(/\s+/g, " ").trim();
    return s.length > max ? `${s.slice(0, max).trimEnd()}…` : s;
}

/**
 * "교과서 12쪽 · 3~5번째 줄". 올린 교과서(선택과목)면 책 이름을 붙인다: "자료구조 교과서 34쪽 · 3~5번째 줄".
 * 줄 위치를 모르는 책(pageOnly)은 쪽까지만.
 */
export function textbookLabel(e: TextbookEvidence): string {
    const { title, where } = textbookLabelParts(e);
    return `${title} ${where}`;
}

/** 책 이름과 자리를 따로. { title: "자료구조 교과서", where: "34쪽 · 3~5번째 줄" } */
export function textbookLabelParts(e: TextbookEvidence): { title: string; where: string } {
    const title = e.bookTitle?.trim() || "교과서";
    const page = `${e.printedPage}쪽`;
    if (e.pageOnly) return { title, where: page };
    const lines =
        e.lineStart === e.lineEnd
            ? `${e.lineStart}번째 줄`
            : `${e.lineStart}~${e.lineEnd}번째 줄`;
    return { title, where: `${page} · ${lines}` };
}

/** 선택과목(올린 교과서) 문제면 그 책의 id. */
export function problemBookId(problem: Problem): string | undefined {
    return problem.source.type === "kice" ? undefined : problem.source.bookId;
}

/** "제26조(해고의 예고) 제1항" */
export function lawArticleLabel(e: LawEvidence): string {
    const title = e.articleTitle ? `(${e.articleTitle})` : "";
    return `${e.article}${title}${e.clause ? ` ${e.clause}` : ""}`;
}

export function evidenceLabel(e: Evidence): string {
    return e.type === "textbook" ? textbookLabel(e) : `${e.lawName} ${lawArticleLabel(e)}`;
}

/** "2025-02-23" → "2025.02.23" */
export function dotDate(iso: string): string {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
    return m ? `${m[1]}.${m[2]}.${m[3]}` : iso;
}

/** 저장 시각을 짧게. 오늘이면 시:분, 아니면 월.일 */
export function shortWhen(iso: string, now = new Date()): string {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "";
    const sameDay =
        d.getFullYear() === now.getFullYear() &&
        d.getMonth() === now.getMonth() &&
        d.getDate() === now.getDate();
    if (sameDay) {
        return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
    }
    const y = d.getFullYear() === now.getFullYear() ? "" : `${d.getFullYear()}.`;
    return `${y}${d.getMonth() + 1}.${d.getDate()}`;
}

export const RELATIVE_LABEL: Record<SimilarCandidate["relative"], string> = {
    easier: "더 쉬움",
    same: "비슷",
    harder: "더 어려움",
};

export const REASON_LABEL: Record<RevisionReason, string> = {
    "law-changed": "법 개정",
    "not-in-textbook": "교과서 밖 개념",
    "outdated-data": "바뀐 수치·명칭",
    other: "기타",
};

/** 문제의 이름표. 기출이면 "2026학년도 수능 7번". */
export function problemTitle(problem: Problem, exams?: Exam[]): string {
    const s = problem.source;
    if (s.type === "kice") {
        const exam = exams?.find((e) => e.id === s.examId);
        return `${exam?.title ?? examTitleFromId(s.examId)} ${s.number}번`;
    }
    return s.type === "upload" ? "올린 문제" : "만든 문제";
}

export function examTitleFromId(examId: string): string {
    const m = /^(\d{4})-(csat|june|sept)$/.exec(examId);
    if (!m) return examId;
    const kind = m[2] === "csat" ? "수능" : m[2] === "june" ? "6월 모의평가" : "9월 모의평가";
    return `${m[1]}학년도 ${kind}`;
}

/**
 * 선지가 "ㄱ, ㄷ" 처럼 보기 항목의 조합뿐이면 그 항목 이름들을 돌려준다.
 * 다른 글이 섞여 있으면 null.
 */
export function itemRefs(text: RichText, labels: string[]): string[] | null {
    if (labels.length === 0) return null;
    const parts = plainText(text)
        .split(/[\s,，、·]+/)
        .map((p) => p.replace(/\.$/, ""))
        .filter(Boolean);
    if (parts.length === 0) return null;
    return parts.every((p) => labels.includes(p)) ? parts : null;
}

export function todayStamp(now = new Date()): string {
    return `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}${String(now.getDate()).padStart(2, "0")}`;
}
