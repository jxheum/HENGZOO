import { zodTextFormat } from "openai/helpers/zod";
import type { z } from "zod";
import type { StructuredOpts, CallUsage } from "./claude";
import type { ChatGPTClient } from "@/vendor/siwc";

export async function gptOutput<S extends z.ZodType>(client: ChatGPTClient, model: string, opts: StructuredOpts<S>) {
    const start = Date.now();
    const content = opts.content.map(block => {
        if (block.type === "text") return { type: "input_text", text: block.text } as const;
        if (block.type === "image" && block.source.type === "base64" && block.source.media_type === "image/jpeg") {
            return { type: "input_image", image_url: "data:image/jpeg;base64," + block.source.data, detail: "auto" } as const;
        }
        throw new Error("Unsupported input");
    });
    opts.onDelta?.("");
    const result = await client.streamResponse({
        model, input: [{ role: "user", content }], instructions: opts.system,
        format: zodTextFormat(opts.schema, "result"), signal: opts.signal, onDelta: opts.onDelta,
    });
    const u = result.usage;
    const usage: CallUsage = {
        model, label: opts.label, ms: Date.now() - start, input: u?.input_tokens ?? 0,
        output: u?.output_tokens ?? 0, cacheRead: u?.input_tokens_details?.cached_tokens ?? 0, cacheWrite: 0,
    };
    return { output: opts.schema.parse(JSON.parse(result.text)) as z.infer<S>, usage };
}
