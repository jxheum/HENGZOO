import { partialParse } from "openai/_vendor/partial-json-parser/parser";
import { z } from "zod";
import type { Problem, MaterialBlock, Choice } from "@/lib/types";
import { cleanRich, stripChoiceNo } from "./problem";

// Whitelist only the visible question, never the model's plan, answer or checks.
const text = z.string().catch("");
const block = z
    .discriminatedUnion("kind", [
        z.object({ kind: z.literal("text"), text }),
        z.object({ kind: z.literal("items"), items: z.array(z.object({ label: text, text })).catch([]) }),
        z.object({ kind: z.literal("dialog"), lines: z.array(z.object({ speaker: text, text })).catch([]) }),
        z.object({
            kind: z.literal("table"),
            caption: text,
            headers: z.array(text).catch([]),
            rows: z.array(z.array(text)).catch([]),
        }),
    ])
    .catch({ kind: "text", text: "" });
const draft = z.object({
    stem: z.string(),
    materials: z.array(z.object({ label: text, blocks: z.array(block).catch([]) })).catch([]),
    choices: z.array(text).catch([]),
});
export function visibleDraft(json: string): Problem | undefined {
    let root;
    try {
        root = partialParse(json);
    } catch {
        return;
    }
    const result = draft.safeParse(root?.problem ?? root?.problems?.[0]?.problem);
    if (!result.success || !result.data.stem) return;
    const q = result.data;
    return {
        id: "draft",
        source: { type: "generated" },
        stem: cleanRich(q.stem),
        materials: q.materials.map((m, i) => ({
            id: "m" + i,
            label: m.label || undefined,
            blocks: m.blocks.map((b): MaterialBlock =>
                b.kind === "table"
                    ? {
                          kind: "table",
                          table: {
                              caption: b.caption,
                              headers: b.headers.length ? b.headers : undefined,
                              rows: b.rows,
                          },
                      }
                    : b,
            ),
        })),
        choices: q.choices
            .slice(0, 5)
            .map((c, i) => ({ no: (i + 1) as Choice["no"], text: cleanRich(stripChoiceNo(c)) })),
    };
}
