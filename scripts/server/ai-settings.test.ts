import test from "node:test";
import assert from "node:assert/strict";
import { z } from "zod";
import { localRequest } from "@/lib/server/chatgpt";
import { gptOutput } from "@/lib/server/gpt-output";
import { streamResponse } from "@/vendor/siwc/responses";
import type { ChatGPTClient } from "@/vendor/siwc";

test("settings and inference require a local same-origin request", () => {
    const local = new Headers({ host: "127.0.0.1:3000", origin: "http://127.0.0.1:3000" });
    assert.equal(localRequest(local, true), true);
    local.set("origin", "https://example.org");
    assert.equal(localRequest(local, true), false);
    local.delete("origin");
    assert.equal(localRequest(local, true), false);
    assert.equal(localRequest(new Headers({ host: "example.org", origin: "http://example.org" }), true), false);
});

test("OAuth Responses preserves the selected model, JPEG, schema, and token counts", async t => {
    let called = false;
    t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
        called = true;
        assert.equal(String(url), "https://api.openai.com/v1/responses");
        assert.equal(new Headers(init.headers).get("authorization"), "Bearer fixture");
        const body = JSON.parse(String(init.body));
        assert.equal(body.model, "chosen-test-model");
        assert.equal(body.store, false);
        assert.equal(body.text.format.type, "json_schema");
        assert.equal(body.input[0].content[0].image_url, "data:image/jpeg;base64,YQ==");
        assert.equal(body.input[0].content[1].text, "question");
        const events = [
            { type: "response.output_text.delta", delta: '{"answer":3}' },
            { type: "response.completed", response: { usage: { input_tokens: 30, output_tokens: 4 } } },
        ];
        return new Response(events.map(event => "data: " + JSON.stringify(event) + "\n\n").join(""), {
            headers: { "Content-Type": "text/event-stream" },
        });
    });
    const client = { streamResponse: options => streamResponse("fixture", options, new AbortController().signal) } as ChatGPTClient;
    const result = await gptOutput(client, "chosen-test-model", {
        system: "solve", label: "test", schema: z.object({ answer: z.number() }),
        content: [{ type: "image", source: { type: "base64", media_type: "image/jpeg", data: "YQ==" } }, { type: "text", text: "question" }],
    });
    assert.ok(called);
    assert.equal(result.output.answer, 3);
    assert.equal(result.usage.input, 30);
    assert.equal(result.usage.output, 4);
});

test("provider selection keeps each model separate and never substitutes a missing model", async t => {
    const next = await import("node:module").then(m => m.createRequire(import.meta.url)("next/headers"));
    const { selection } = await import("@/lib/server/ai-settings");
    const prefs = new Map([["ai-provider", "chatgpt"], ["ai-chatgpt", "gpt-example"], ["ai-claude", "claude-example"]]);
    t.mock.method(next, "headers", async () => new Headers({ host: "localhost:3000", origin: "http://localhost:3000" }));
    t.mock.method(next, "cookies", async () => ({ get: (name: string) => ({ value: prefs.get(name) }) }));
    const original = process.env.ANTHROPIC_API_KEY;
    process.env.ANTHROPIC_API_KEY = "fixture";
    try {
        assert.equal((await selection())?.model, "gpt-example");
        prefs.set("ai-chatgpt-toc","luna");
        prefs.set("ai-chatgpt-generate","astra");
        assert.equal((await selection("toc"))?.model,"luna");
        assert.equal((await selection("generate"))?.model,"astra");
        assert.equal((await selection("ocr"))?.model,"gpt-example");
        prefs.set("ai-provider", "claude");
        assert.equal((await selection())?.model, "claude-example");
        assert.equal((await selection("toc"))?.model,"claude-example");
        prefs.delete("ai-claude");
        assert.equal(await selection(), null);
    } finally {
        if (original === undefined) delete process.env.ANTHROPIC_API_KEY;
        else process.env.ANTHROPIC_API_KEY = original;
    }
});
