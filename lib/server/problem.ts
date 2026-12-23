/** 모델 출력 ↔ Problem 변환, 요청으로 들어온 Problem 검사. */
import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Choice, Material, MaterialBlock, Problem, ProblemSource } from "@/lib/types";
import type { BlockOut, ProblemOut } from "./schemas";

/** 밑줄 <u> 외의 태그는 지우고, 짝이 안 맞는 <u> 를 정리한다. */
export function cleanRich(s: string): string {
    let t = (s ?? "")
        // HTML 태그만 지운다(<보기> 같은 한글 꺾쇠는 문제 글자이므로 남긴다).
        .replace(/<\/?(?!u>)[a-zA-Z][a-zA-Z0-9]*(?:\s[^<>]*)?\/?>/g, "")
        .replace(/\*\*(.+?)\*\*/g, "$1")
        .replace(/[ \t]+\n/g, "\n")
        .trim();
    // 열고 닫는 수가 다르면 밑줄을 전부 걷어 낸다.
    const open = (t.match(/<u>/g) ?? []).length;
    const close = (t.match(/<\/u>/g) ?? []).length;
    if (open !== close) t = t.replace(/<\/?u>/g, "");
    return t;
}

/** 선지 앞의 ①, (1), 1. 같은 번호를 뗀다. */
export function stripChoiceNo(s: string): string {
    return s.replace(/^\s*(?:[①②③④⑤]|\(\s*[1-5]\s*\)|[1-5]\s*[.)])\s*/, "");
}

export type ImageCropper = (bbox: number[] | null) => Promise<string | null>;

export async function toProblem(out: ProblemOut, source: ProblemSource, crop?: ImageCropper): Promise<Problem> {
    const materials: Material[] = [];
    for (const [mi, m] of out.materials.entries()) {
        const blocks: MaterialBlock[] = [];
        for (const b of m.blocks) {
            const conv = await toBlock(b, crop);
            if (conv) blocks.push(conv);
        }
        if (!blocks.length) continue;
        const label = m.label?.replace(/^[<〈《\s]+|[>〉》\s]+$/g, "").trim();
        materials.push({ id: `m${mi + 1}`, ...(label ? { label } : {}), blocks });
    }
    // id 를 순서대로 다시 매긴다
    materials.forEach((m, i) => (m.id = `m${i + 1}`));
    const choices: Choice[] = out.choices.slice(0, 5).map((c, i) => ({
        no: (i + 1) as Choice["no"],
        text: cleanRich(stripChoiceNo(c)),
    }));
    // 발문 끝의 "[3점]" 은 points 로 옮긴다(화면이 따로 붙인다).
    let stem = cleanRich(out.stem).replace(/^\s*\d+\s*\.\s*/, "");
    let points = out.points ?? undefined;
    const pm = /\s*\[\s*(\d+(?:\.\d+)?)\s*점\s*\]\s*$/.exec(stem);
    if (pm) {
        stem = stem.slice(0, pm.index).trim();
        points = points ?? Number(pm[1]);
    }
    return {
        id: `${source.type === "generated" ? "gen" : source.type === "upload" ? "up" : "q"}-${randomUUID().slice(0, 8)}`,
        source,
        stem,
        materials,
        choices,
        ...(points ? { points } : {}),
    };
}

async function toBlock(b: BlockOut, crop?: ImageCropper): Promise<MaterialBlock | null> {
    switch (b.kind) {
        case "text":
            return b.text.trim() ? { kind: "text", text: cleanRich(b.text) } : null;
        case "dialog":
            return {
                kind: "dialog",
                lines: b.lines.map((l) => ({ speaker: l.speaker.trim(), text: cleanRich(l.text) })),
            };
        case "table": {
            const table: Extract<MaterialBlock, { kind: "table" }>["table"] = {
                rows: b.rows.map((r) => r.map(cleanRich)),
            };
            if (b.caption) table.caption = b.caption.trim();
            if (b.headers && b.headers.length) table.headers = b.headers.map(cleanRich);
            return { kind: "table", table };
        }
        case "items":
            return {
                kind: "items",
                items: b.items.map((it) => ({
                    label: it.label.replace(/[.\s)]/g, ""),
                    text: cleanRich(it.text),
                })),
            };
        case "image": {
            const src = crop ? await crop(b.bbox) : null;
            if (!src) return { kind: "text", text: `[그림] ${b.alt}` };
            return { kind: "image", src, alt: b.alt };
        }
    }
}

// ───────── 요청 검사 ─────────

const RichIn = z.string().max(5000);
const BlockIn = z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("text"), text: RichIn }),
    z.object({ kind: z.literal("dialog"), lines: z.array(z.object({ speaker: z.string().max(100), text: RichIn })).max(50) }),
    z.object({
        kind: z.literal("table"),
        table: z.object({
            caption: z.string().max(500).optional(),
            headers: z.array(RichIn).max(20).optional(),
            rows: z.array(z.array(RichIn).max(20)).max(50),
        }),
    }),
    z.object({ kind: z.literal("items"), items: z.array(z.object({ label: z.string().max(10), text: RichIn })).max(10) }),
    z.object({ kind: z.literal("image"), src: z.string(), alt: z.string().max(2000) }),
]);

export const ProblemIn = z.object({
    id: z.string().max(100),
    source: z.union([
        z.object({
            type: z.literal("kice"),
            examId: z.string(),
            number: z.number(),
            variant: z.enum(["original", "revised"]),
        }),
        z.object({ type: z.literal("upload"), bookId: z.string().regex(/^bk-[a-z0-9]{10}$/).optional() }),
        z.object({
            type: z.literal("generated"),
            unitId: z.string().max(40).optional(),
            bookId: z.string().regex(/^bk-[a-z0-9]{10}$/).optional(),
            setId: z.string().max(40).optional(),
            note: z.string().max(300).optional(),
        }),
    ]),
    stem: RichIn,
    materials: z
        .array(z.object({ id: z.string().max(20), label: z.string().max(50).optional(), blocks: z.array(BlockIn).max(20) }))
        .max(10),
    choices: z
        .array(z.object({ no: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5)]), text: RichIn }))
        .min(2)
        .max(5),
    answer: z.number().int().min(1).max(5).optional(),
    points: z.number().optional(),
});

export function parseProblem(v: unknown): Problem | null {
    const r = ProblemIn.safeParse(v);
    return r.success ? (r.data as Problem) : null;
}
