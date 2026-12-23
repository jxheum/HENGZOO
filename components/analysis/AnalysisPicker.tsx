"use client";
import { useEffect, useReducer, useRef, useState } from "react";
import { ensureAnalysis, getAnalysisRun, observeAnalyses } from "@/lib/client/analysisRunner";
import type { Slot } from "@/lib/client/batches";
import { useProblems } from "@/lib/client/storage";

export function AnalysisPicker({ slots, running }: { slots: Slot[]; running: boolean }) {
    const { items } = useProblems();
    const dialog = useRef<HTMLDialogElement>(null);
    const [, refresh] = useReducer((n) => n + 1, 0);
    useEffect(() => observeAnalyses(refresh), []);
    const [skipped, skip] = useState<string[]>([]);
    const rows = slots.flatMap(({ problem }, index) => {
        if (!problem || problem.source.type === "kice") return [];
        const stored = items.find((i) => i.id === problem.id);
        if (!stored) return [];
        const run = getAnalysisRun(problem.id);
        return [{ index, problem, done: !!stored.analysis, error: run?.error, busy: !!run && !run.error }];
    });
    if (!rows.length) return null;
    const available = rows.filter((r) => !r.done && !r.busy);
    const selected = available.filter((r) => !skipped.includes(r.problem.id));
    const busy = rows.filter((r) => r.busy).length;
    const failed = rows.filter((r) => r.error).length;
    return (
        <section className="panel toolbar mt-4 p-4">
            <div role="status">
                선지 분석 {rows.filter((r) => r.done).length} / {rows.length} 완료{" "}
                {busy > 0 && " · " + busy + "개 분석 중"} {failed > 0 && " · " + failed + "개 실패"}
            </div>
            {available.length > 0 && (
                <button
                    className="control primary"
                    onClick={() => {
                        skip([]);
                        dialog.current?.showModal();
                    }}
                >
                    선지 해석하기
                </button>
            )}
            <dialog
                ref={dialog}
                className="m-auto w-[min(92vw,540px)] rounded-2xl bg-paper p-6 text-ink shadow-xl backdrop:bg-black/40"
            >
                <form
                    onSubmit={(e) => {
                        e.preventDefault();
                        selected.forEach((r) => ensureAnalysis(r.problem));
                        dialog.current?.close();
                    }}
                >
                    <h2 className="text-lg font-bold">선지를 해석할 문제 선택</h2>
                    <p className="my-2 text-sm text-ink-3">
                        {running ? "현재 출제가 끝난 문제를 선택할 수 있습니다. " : ""}선택한 문제마다 AI 사용량이
                        발생합니다.
                    </p>
                    <label className="flex gap-3 py-3 font-bold">
                        <input
                            type="checkbox"
                            checked={!!selected.length && selected.length === available.length}
                            onChange={(e) => skip(e.target.checked ? [] : available.map((r) => r.problem.id))}
                        />
                        전체 선택
                    </label>
                    <div className="max-h-[45vh] overflow-y-auto">
                        {rows.map(({ problem: p, index, done, busy, error }) => (
                            <label key={p.id} className="flex items-start gap-3 border-t border-rule py-3">
                                <input
                                    className="mt-1"
                                    aria-label={index + 1 + "번 문제"}
                                    type="checkbox"
                                    disabled={done || busy}
                                    checked={!done && !busy && !skipped.includes(p.id)}
                                    onChange={(e) =>
                                        skip(
                                            e.target.checked
                                                ? skipped.filter((id) => id !== p.id)
                                                : [...skipped, p.id],
                                        )
                                    }
                                />
                                <span>
                                    {index + 1}. {p.stem.replace(/<\/?u>/g, "")}{" "}
                                    <small className="text-blue">{done ? "완료" : busy ? "분석 중" : error}</small>
                                </span>
                            </label>
                        ))}
                    </div>
                    <div className="mt-5 flex justify-end gap-2">
                        <button className="control" type="button" onClick={() => dialog.current?.close()}>
                            취소
                        </button>
                        <button className="control primary" disabled={!selected.length}>
                            {selected.length}문항 분석 시작
                        </button>
                    </div>
                </form>
            </dialog>
        </section>
    );
}
