import { test } from "node:test";
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { generationResponse, parallelQuestions } from "@/lib/server/generation";
import { UserError } from "@/lib/server/claude";
import { parseSSE } from "@/lib/sse";
import type { GenerationEvent } from "@/lib/generation";
import type { Problem } from "@/lib/types";

test("streams partial success by slot, limits concurrency, preserves input order", async () => {
    let active = 0,
        peak = 0;
    let completed: Problem[] = [];
    const response = generationResponse(new Request("http://localhost"), async (emit, signal) => {
        completed = await parallelQuestions(
            7,
            async (index, progress) => {
                active++;
                peak = Math.max(peak, active);
                progress.delta("fixture");
                await delay(index === 0 ? 70 : 3);
                active--;
                if (index === 2) throw new UserError("시험 오류");
                return { id: String(index) } as Problem;
            },
            signal,
            emit,
        );
    });
    assert.match(response.headers.get("content-type")!, /text\/event-stream/);
    const events: GenerationEvent[] = [];
    for await (const event of parseSSE<GenerationEvent>(response.body!)) events.push(event);
    assert.equal(peak, 4);
    assert.deepEqual(
        completed.map((p) => p.id),
        ["0", "1", "3", "4", "5", "6"],
    );
    assert.notEqual(events.find((ev) => ev.event === "problem")?.data.index, 0);
    assert.equal(events.filter((ev) => ev.event === "problem").length, 6);
    assert.equal(events.find((ev) => ev.event === "failed")?.data.index, 2);
    assert.equal(events.at(-1)?.event, "done");
});

test("cancel stops queued requests", async () => {
    const controller = new AbortController();
    let calls = 0;
    await assert.rejects(
        parallelQuestions(
            10,
            async () => {
                calls++;
                controller.abort();
                return {} as Problem;
            },
            controller.signal,
        ),
        { name: "AbortError" },
    );
    assert.equal(calls, 1);
});
