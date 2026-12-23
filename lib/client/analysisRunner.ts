"use client";

import type { Problem } from "@/lib/types";
import { analyzeProblem, errorText, type AnalyzeStage } from "./api";
import { getProblems, saveAnalysis } from "./storage";

/**
 * 문제 하나의 분석 실행. 같은 문제를 두 번 돌리지 않도록 진행 중인 것을 문제 id 로 기억한다.
 * (화면이 바뀌어도 끝까지 돌려 저장한다. 세트의 다음 문제를 미리 돌려 둘 때도 같은 통로를 쓴다.)
 */
export interface AnalysisRun {
    stages: AnalyzeStage[];
    /** 실패했으면 사용자에게 보일 문장. */
    error: string | null;
    done: boolean;
}

interface Entry {
    run: AnalysisRun;
    listeners: Set<() => void>;
}

const runs = new Map<string, Entry>();

const observers = new Set<() => void>();
export function observeAnalyses(fn: () => void) {
    observers.add(fn);
    return () => {
        observers.delete(fn);
    };
}
function emit(entry: Entry) {
    observers.forEach((fn) => fn());
    entry.listeners.forEach((fn) => fn());
}

/** 이 문제의 분석을 시작한다(이미 돌고 있으면 그대로 둔다). */
export function ensureAnalysis(problem: Problem): void {
    if (getProblems().items.find((i) => i.id === problem.id)?.analysis) return;
    const existing = runs.get(problem.id);
    if (existing && !existing.run.error) return;

    const entry: Entry = existing ?? { run: { stages: [], error: null, done: false }, listeners: new Set() };
    entry.run = { stages: [], error: null, done: false };
    runs.set(problem.id, entry);
    emit(entry);

    queue.push({ problem, entry });
    pump();
}

let active = 0;
const queue: { problem: Problem; entry: Entry }[] = [];
function pump() {
    while (active < 4 && queue.length) {
        const { problem, entry } = queue.shift()!;
        if (!getProblems().items.some((i) => i.id === problem.id && !i.analysis)) {
            runs.delete(problem.id);
            emit(entry);
            continue;
        }
        active++;
        void run(problem, entry).finally(() => {
            active--;
            pump();
        });
    }
}
function run(problem: Problem, entry: Entry) {
    return analyzeProblem(problem, {
        onStage: (s) => {
            entry.run = { ...entry.run, stages: [...entry.run.stages.filter((p) => p.stage !== s.stage), s] };
            emit(entry);
        },
    })
        .then((result) => {
            if (getProblems().items.some((i) => i.id === problem.id))
                saveAnalysis(problem.id, result.problem, result.analysis);
            entry.run = { ...entry.run, done: true };
            runs.delete(problem.id);
            emit(entry);
        })
        .catch((err) => {
            entry.run = { ...entry.run, error: errorText(err, "분석하지 못했어요. 다시 시도해 주세요.") };
            emit(entry);
        });
}

export function getAnalysisRun(problemId: string): AnalysisRun | null {
    return runs.get(problemId)?.run ?? null;
}

/** 진행 상황이 바뀔 때마다 불린다. 돌려주는 함수로 구독을 끊는다. */
export function watchAnalysis(problemId: string, fn: () => void): () => void {
    const entry = runs.get(problemId);
    if (!entry) return () => {};
    entry.listeners.add(fn);
    return () => entry.listeners.delete(fn);
}
