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

import { visibleDraft } from "@/lib/server/draft";
import { prepareReferences, careerContext } from "@/lib/server/career";
import { getPages } from "@/lib/server/data";
import { defaultReferences, careerExams } from "@/lib/career";

test("both streaming formats render incomplete tables and never expose answers or checks", async () => {
    const base = {
        plan: "hidden",
        problem: {
            stem: "연습 문항",
            materials: [
                {
                    label: "자료",
                    blocks: [{ kind: "table", caption: null, headers: ["항목", "값"], rows: [["가", "시험 값"]] }],
                },
            ],
            choices: ["첫 번째", "두 번째"],
        },
        answer: 2,
        check: [{ why: "private" }],
    };
    for (const body of [base, { problems: [base] }]) {
        const json = JSON.stringify(body);
        const part = visibleDraft(json.slice(0, json.indexOf("험 값")));
        assert.equal(part?.stem, "연습 문항");
        const b = part?.materials[0].blocks[0];
        assert.ok(b?.kind === "table");
        assert.deepEqual(b.table.rows, [["가", "시"]]);
        const draft = visibleDraft(json);
        assert.equal(draft?.choices[1].text, "두 번째");
        assert.doesNotMatch(JSON.stringify(draft), /private|hidden|answer|check/);
        const events: GenerationEvent[] = [];
        await parallelQuestions(
            1,
            async (_, progress) => {
                progress.delta(json.slice(0, json.indexOf("험 값")));
                progress.delta(json.slice(json.indexOf("험 값")));
                return draft!;
            },
            undefined,
            (e) => events.push(e),
        );
        assert.deepEqual(
            events.map((e) => e.event),
            ["stage", "draft", "draft", "problem"],
        );
    }
});

test("career sources include the revised sample, respect exclusions and match the chosen unit", async () => {
    assert.equal(careerExams.length, 25);
    assert.equal(
        careerExams.reduce((n, e) => n + e.count, 0),
        505,
    );
    const page = getPages().find((p) => p.pdfPage === 12)!;
    const context = async (ids: string[]) =>
        careerContext(page, "직업의 의미", await prepareReferences(ids)).join("\n");
    const all = await context(defaultReferences);
    assert.match(all, /성직 01-01/);
    assert.match(all, /고2 10월 학평/);
    assert.equal(await context([]), "");
    const single = await context(["2027-csat"]);
    assert.match(single, /2027학년도 수능/);
    assert.doesNotMatch(single, /고2|2022 개정/);
    for (const exam of careerExams) assert.ok((await context([exam.id])).includes(exam.title), exam.id);
});
