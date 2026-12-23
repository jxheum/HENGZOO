/** 기출문제은행: 문항 조회, 비슷한 유형 찾기. */
import type { Cluster, Difficulty, Exam, ExamQuestion, SimilarCandidate, SimilarResponse } from "@/lib/types";
import { getAllQuestions, getClusters, getExams, getQuestion } from "./data";
import { plain } from "./text";

export function getQuestionsByIds(ids: string[]): { questions: ExamQuestion[]; exams: Exam[] } {
    const questions: ExamQuestion[] = [];
    const seen = new Set<string>();
    for (const id of ids) {
        if (seen.has(id)) continue;
        seen.add(id);
        const q = getQuestion(id);
        if (q) questions.push(q);
    }
    const examIds = new Set(questions.map((q) => q.examId));
    const exams = getExams().filter((e) => examIds.has(e.id));
    // exams.json 에 없는 시험이면 최소 정보로 채운다
    for (const id of examIds) {
        if (!exams.some((e) => e.id === id)) exams.push(fallbackExam(id));
    }
    return { questions, exams };
}

export function fallbackExam(id: string): Exam {
    const m = /^(\d{4})-(csat|june|sept)$/.exec(id);
    const year = m ? Number(m[1]) : 0;
    const kind = (m?.[2] ?? "csat") as Exam["kind"];
    const kindName = { csat: "수능", june: "6월 모의평가", sept: "9월 모의평가" }[kind];
    return {
        id,
        year,
        kind,
        title: year ? `${year}학년도 ${kindName}` : id,
        pdf: `data/raw/exams/${id}/problem.pdf`,
        sourceUrl: "",
    };
}

export function examTitle(examId: string): string {
    return getExams().find((e) => e.id === examId)?.title ?? fallbackExam(examId).title;
}

/** 문항이 속한 묶음 id: clusters.json 의 questionIds ∪ 문항 analysis.clusterIds */
function clusterIndex(clusters: Cluster[], questions: ExamQuestion[]): Map<string, Set<string>> {
    const known = new Set(clusters.map((c) => c.id));
    const m = new Map<string, Set<string>>();
    const add = (q: string, c: string) => {
        if (!known.has(c)) return;
        if (!m.has(q)) m.set(q, new Set());
        m.get(q)!.add(c);
    };
    for (const c of clusters) for (const q of c.questionIds ?? []) add(q, c.id);
    for (const q of questions) for (const c of q.analysis?.clusterIds ?? []) add(q.id, c);
    return m;
}

function difficultyOf(q: ExamQuestion): Difficulty {
    const d = Math.round(q.analysis?.difficulty ?? 3);
    return Math.max(1, Math.min(5, d)) as Difficulty;
}

export interface SimilarQuery {
    clusterIds: string[];
    difficulty: number;
    excludeIds?: string[];
}

export function findSimilar(opts: SimilarQuery): SimilarResponse {
    return findSimilarIn(getAllQuestions(), getClusters(), opts);
}

/** 데이터를 직접 받는 판 (시험용) */
export function findSimilarIn(questions: ExamQuestion[], clusters: Cluster[], opts: SimilarQuery): SimilarResponse {
    const idx = clusterIndex(clusters, questions);
    const wanted = new Set(opts.clusterIds);
    const exclude = new Set(opts.excludeIds ?? []);
    const base = Number.isFinite(opts.difficulty) ? Math.max(1, Math.min(5, opts.difficulty)) : 3;

    // 유형(type) 묶음은 범위가 넓어서, 개념(concept) 묶음이 하나라도 겹쳐야 "비슷한 기출"로 본다.
    // 기준 문제에 개념 묶음이 없을 때만 유형 묶음만으로 찾는다.
    const kindOf = new Map(clusters.map((c) => [c.id, c.kind]));
    const needConcept = [...wanted].some((id) => kindOf.get(id) === "concept");

    const candidates: (SimilarCandidate & { _shared: number; _concept: number; _gap: number })[] = [];
    for (const q of questions) {
        if (exclude.has(q.id)) continue;
        const shared = [...(idx.get(q.id) ?? [])].filter((c) => wanted.has(c));
        if (!shared.length) continue;
        const sharedConcept = shared.filter((c) => kindOf.get(c) === "concept").length;
        if (needConcept && !sharedConcept) continue;
        const difficulty = difficultyOf(q);
        const shown = q.revised && q.issues?.length ? q.revised : q.original;
        candidates.push({
            id: q.id,
            examTitle: examTitle(q.examId),
            number: q.number,
            revised: (q.issues?.length ?? 0) > 0,
            difficulty,
            relative: difficulty < base ? "easier" : difficulty > base ? "harder" : "same",
            sharedClusterIds: shared,
            stem: plain(shown?.stem ?? ""),
            _shared: shared.length,
            _concept: sharedConcept,
            _gap: Math.abs(difficulty - base),
        });
    }
    candidates.sort(
        (a, b) => b._concept - a._concept || b._shared - a._shared || a._gap - b._gap || b.id.localeCompare(a.id),
    );

    const counts = new Map<string, number>();
    for (const c of candidates) for (const id of c.sharedClusterIds) counts.set(id, (counts.get(id) ?? 0) + 1);
    return {
        total: candidates.length,
        clusters: opts.clusterIds
            .filter((id, i, arr) => arr.indexOf(id) === i)
            .map((id) => {
                const c = clusters.find((x) => x.id === id);
                return c ? { id, title: c.title, count: counts.get(id) ?? 0 } : null;
            })
            .filter((x): x is { id: string; title: string; count: number } => !!x),
        candidates: candidates.map(({ _shared: _s, _concept: _c, _gap: _g, ...rest }) => rest),
    };
}
