"use client";
import { useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { parseSSE } from "@/lib/sse";
import type { Book, BookGenerateRequest, Problem } from "@/lib/types";
import type { GenerationEvent } from "@/lib/generation";
import { generateFromBook, generateProblem, isMock } from "./api";
import { shrinkPhoto } from "./image";
import { ensureAnalysis } from "./analysisRunner";
import { getProblems, appendToSet, usePrefs, saveBatchItem, type ProblemMeta, type StoredSet } from "./storage";

type Item = { unitId?: string; reference?: Problem; title: string; meta?: ProblemMeta };
type Input = {
    items: Item[];
    title: string;
    references?: string[];
    photo?: Blob;
    book?: Pick<Book, "id" | "subject" | "title">;
    append?: StoredSet;
    request?: BookGenerateRequest;
    notes?: File[];
};
export interface Slot {
    title: string;
    stage: string;
    problem?: Problem;
    draft?: Problem;
    error?: string;
}
interface Job {
    id: string;
    slots: Slot[];
    title: string;
    controller: AbortController;
    running: boolean;
    offset: number;
}
const jobs = new Map<string, Job>();
const listeners = new Set<() => void>();
function subscribe(fn: () => void) {
    listeners.add(fn);
    return () => {
        listeners.delete(fn);
    };
}
// The request and its snapshots live outside the route that started them.
const empty: Job[] = [];
let notices = empty;
const dismissed = new WeakSet<AbortController>();

function notify() {
    notices = Array.from(jobs.values()).filter((job) => !dismissed.has(job.controller));
    listeners.forEach((fn) => fn());
}

export function dismissBatch(id: string) {
    const job = jobs.get(id);
    if (!job || job.running || dismissed.has(job.controller)) return;
    dismissed.add(job.controller);
    notify();
}

function publish(job: Job) {
    jobs.set(job.id, { ...job, slots: [...job.slots] });
    if (!job.running) {
        for (const [id, old] of jobs) {
            if (jobs.size > 8 && !old.running && id !== job.id) jobs.delete(id);
        }
    }
    notify();
}
export function useBatch(id: string) {
    return useSyncExternalStore(
        subscribe,
        () => jobs.get(id),
        () => undefined,
    );
}
export function useBatchNotices() {
    return useSyncExternalStore(
        subscribe,
        () => notices,
        () => empty,
    );
}
export function useStartBatch() {
    const router = useRouter();
    const { autoAnalyze } = usePrefs();
    return (input: Input) => {
        const id = input.append?.id ?? "set-" + crypto.randomUUID().slice(0, 12);
        if (jobs.get(id)?.running) {
            router.push("/results/" + id);
            return;
        }
        const existing: Slot[] =
            input.append?.problemIds.map((key) => ({
                title: input.title,
                stage: "완료",
                problem: getProblems().items.find((i) => i.id === key)?.problem,
                error: "삭제된 문제입니다.",
            })) ?? [];
        const job: Job = {
            id,
            title: input.title,
            offset: existing.length,
            slots: [
                ...existing,
                ...input.items.map((item) => ({ title: item.title, stage: "출제 요청 준비 중" })),
            ],
            controller: new AbortController(),
            running: true,
        };
        publish(job);
        router.push("/results/" + id);
        void run(job, input, autoAnalyze);
    };
}
async function run(job: Job, input: Input, autoAnalyze = false) {
    const { signal } = job.controller;
    const createdAt = new Date().toISOString();
    function receive({ event, data }: GenerationEvent) {
        if (event === "done" || signal.aborted) return;
        const index = data.index < 0 ? -1 : data.index + job.offset;
        if (event === "draft") {
            const slot = job.slots[index];
            if (slot && !slot.problem && !slot.error)
                job.slots[index] = {
                    ...slot,
                    draft: data.draft ?? undefined,
                    stage: data.draft ? "문항과 선지 작성 중" : "문항 다시 작성 중",
                };
        } else if (event === "problem") {
            const slot = job.slots[index];
            if (!slot || slot.problem) return;
            const p = data.problem;
            if (p.source.type === "generated") p.source.setId = job.id;
            job.slots[index] = { title: slot.title, problem: p, stage: "완료" };
            const set: StoredSet = {
                id: job.id,
                createdAt,
                subject: input.book?.subject ?? (input.items[index].reference ? "변형 문제" : "성공적인 직업생활"),
                bookId: input.book?.id ?? "",
                bookTitle: input.book?.title ?? "",
                rangeLabel: input.title,
                problemIds: job.slots.flatMap((s) => (s.problem ? [s.problem.id] : [])),
                request: input.request ?? { count: job.slots.length },
            };
            if (input.append) appendToSet(job.id, p);
            else saveBatchItem(set, p, input.items[index].meta);
            if (autoAnalyze) ensureAnalysis(p);
        } else {
            job.slots = job.slots.map((slot, i) =>
                slot.problem || slot.error || (index !== -1 && i !== index)
                    ? slot
                    : event === "failed"
                      ? { ...slot, error: data.message }
                      : { ...slot, stage: data.label },
            );
        }
        publish(job);
    }
    try {
        if (isMock()) {
            await Promise.all(
                input.items.map(async (item, index) => {
                    receive({ event: "stage", data: { index, label: "문항과 선지 작성 중" } });
                    const p = input.book
                        ? (await generateFromBook(input.book.id, { ...input.request, count: 1 }, [], signal))
                              .problems[0]
                        : await generateProblem({ unitId: item.unitId }, signal);
                    for (const length of [0.4, 1]) {
                        receive({
                            event: "draft",
                            data: {
                                index,
                                draft: {
                                    ...p,
                                    answer: undefined,
                                    stem: p.stem.slice(0, Math.ceil(length * p.stem.length)),
                                    materials: length === 1 ? p.materials : [],
                                    choices: [],
                                },
                            },
                        });
                        await new Promise((r) => setTimeout(r, 350));
                    }
                    receive({
                        event: "problem",
                        data: { index, problem: { ...p, id: job.id + "-" + (index + job.offset) } },
                    });
                }),
            );
        } else {
            const form = new FormData();
            if (input.book) {
                form.set("json", JSON.stringify(input.request));
                for (const file of input.notes ?? []) form.append("notes", await shrinkPhoto(file), "note.jpg");
            } else {
                form.set(
                    "items",
                    JSON.stringify(input.items.map(({ unitId, reference }) => ({ unitId, reference }))),
                );
                if (input.references)
                    for (const id of input.references.length ? input.references : [""])
                        form.append("references", id);
                if (input.photo) form.set("image", await shrinkPhoto(input.photo), "photo.jpg");
            }
            const url = input.book
                ? "/api/books/" + encodeURIComponent(input.book.id) + "/generate"
                : "/api/problems/batch";
            const res = await fetch(url, {
                method: "POST",
                body: form,
                signal,
                headers: { Accept: "text/event-stream" },
            });
            if (!res.ok || !res.body)
                throw new Error((await res.json().catch(() => null))?.error || "출제 요청에 실패했어요.");
            for await (const ev of parseSSE<GenerationEvent>(res.body)) receive(ev);
        }
    } catch (e) {
        receive({
            event: "failed",
            data: { index: -1, message: e instanceof Error ? e.message : "연결이 끊겼어요." },
        });
    } finally {
        job.running = false;
        job.slots = job.slots.map((s) =>
            s.problem || s.error
                ? s
                : { ...s, error: signal.aborted ? "출제를 취소했어요." : "출제 도중 연결이 끊겼어요." },
        );
        publish(job);
    }
}
