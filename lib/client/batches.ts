"use client";
import { useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { parseSSE } from "@/lib/sse";
import type { Book, BookGenerateRequest, Problem } from "@/lib/types";
import type { GenerationEvent } from "@/lib/generation";
import { generateFromBook, generateProblem, isMock } from "./api";
import { shrinkPhoto } from "./image";
import { saveBatchItem, type ProblemMeta, type StoredSet } from "./storage";

type Item = { unitId?: string; reference?: Problem; title: string; meta?: ProblemMeta };
type Input = {
    items: Item[];
    title: string;
    photo?: Blob;
    book?: Book;
    request?: BookGenerateRequest;
    notes?: File[];
};
export interface Slot {
    title: string;
    stage: string;
    problem?: Problem;
    error?: string;
}
interface Job {
    id: string;
    slots: Slot[];
    title: string;
    controller: AbortController;
    running: boolean;
}
const jobs = new Map<string, Job>();
const listeners = new Set<() => void>();
function subscribe(fn: () => void) {
    listeners.add(fn);
    return () => {
        listeners.delete(fn);
    };
}
function publish(job: Job) {
    jobs.set(job.id, { ...job, slots: [...job.slots] });
    listeners.forEach((fn) => fn());
}
export function useBatch(id: string) {
    return useSyncExternalStore(
        subscribe,
        () => jobs.get(id),
        () => undefined,
    );
}
export function usePendingBatch() {
    return useSyncExternalStore(
        subscribe,
        () => Array.from(jobs.values()).find((j) => j.running),
        () => undefined,
    );
}
export function useStartBatch() {
    const router = useRouter();
    return (input: Input) => {
        const id = "set-" + crypto.randomUUID().slice(0, 12);
        const job: Job = {
            id,
            title: input.title,
            slots: input.items.map((item) => ({ title: item.title, stage: "출제 요청 준비 중" })),
            controller: new AbortController(),
            running: true,
        };
        publish(job);
        router.push("/results/" + id);
        void run(job, input);
    };
}
async function run(job: Job, input: Input) {
    const { signal } = job.controller;
    const createdAt = new Date().toISOString();
    function receive({ event, data }: GenerationEvent) {
        if (event === "done" || signal.aborted) return;
        const index = data.index;
        if (event === "problem") {
            const slot = job.slots[index];
            if (!slot || slot.problem) return;
            const p = data.problem;
            if (p.source.type === "generated") p.source.setId = job.id;
            job.slots[index] = { ...slot, problem: p, stage: "완료" };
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
            saveBatchItem(set, p, input.items[index].meta);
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
                    receive({ event: "problem", data: { index, problem: { ...p, id: job.id + "-" + index } } });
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
        for (const [id, old] of jobs) if (jobs.size > 8 && !old.running && id !== job.id) jobs.delete(id);
    }
}
