import { visibleDraft } from "./draft";
import type { Emit } from "@/lib/generation";
import type { Problem } from "@/lib/types";
import { encodeSSE } from "@/lib/sse";
import { toUserError } from "./claude";

export function generationResponse(request: Request, run: (emit: Emit, signal: AbortSignal) => Promise<void>) {
    const abort = new AbortController();
    const signal = AbortSignal.any([request.signal, abort.signal]);
    const encoder = new TextEncoder();
    return new Response(
        new ReadableStream({
            async start(controller) {
                const send = (s: string) => {
                    if (!signal.aborted) controller.enqueue(encoder.encode(s));
                };
                const emit: Emit = (event) => send(encodeSSE(event));
                const ping = setInterval(() => send(": ping\n\n"), 15000);
                try {
                    emit({ event: "stage", data: { index: -1, label: "출제 범위 확인 중" } });
                    await run(emit, signal);
                } catch (e) {
                    emit({ event: "failed", data: { index: -1, message: toUserError(e).message } });
                } finally {
                    clearInterval(ping);
                    emit({ event: "done", data: null });
                    if (!abort.signal.aborted) controller.close();
                }
            },
            cancel() {
                abort.abort();
            },
        }),
        {
            headers: {
                "Content-Type": "text/event-stream; charset=utf-8",
                "Cache-Control": "no-store, no-transform",
                "X-Accel-Buffering": "no",
            },
        },
    );
}

export interface Progress {
    stage: (label: string) => void;
    delta: (text: string) => void;
}

// Each slot owns its position. A failed call never discards a sibling's output.
export async function parallelQuestions(
    count: number,
    build: (index: number, progress: Progress) => Promise<Problem>,
    signal?: AbortSignal,
    emit?: Emit,
) {
    let cursor = 0;
    const results: (Problem | undefined)[] = Array(count);
    let firstFailure: unknown;
    async function worker() {
        while (cursor < count && !signal?.aborted) {
            const index = cursor++;
            const stage = (label: string) => emit?.({ event: "stage", data: { index, label } });
            let json = "",
                last = 0,
                sent = "";
            function preview() {
                const draft = visibleDraft(json);
                if (!draft) return;
                const next = JSON.stringify(draft);
                if (next === sent) return;
                sent = next;
                emit?.({ event: "draft", data: { index, draft } });
            }
            try {
                stage("교과서 근거 찾는 중");
                const problem = await build(index, {
                    stage,
                    delta(text) {
                        if (!emit) return;
                        if (!text) {
                            if (sent) emit({ event: "draft", data: { index, draft: null } });
                            json = sent = "";
                            last = 0;
                            return;
                        }
                        json += text;
                        if (Date.now() - last < 48) return;
                        last = Date.now();
                        preview();
                    },
                });
                if (json) preview();
                results[index] = problem;
                emit?.({ event: "problem", data: { index, problem } });
            } catch (error) {
                firstFailure ??= error;
                if (emit && !signal?.aborted)
                    emit({ event: "failed", data: { index, message: toUserError(error).message } });
            }
        }
    }
    await Promise.all(Array.from({ length: Math.min(count, 4) }, worker));
    signal?.throwIfAborted();
    const valid = results.filter((p): p is Problem => !!p);
    if (!emit && !valid.length && firstFailure) throw firstFailure;
    return valid;
}
