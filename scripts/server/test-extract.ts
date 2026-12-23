/** 사진 → Problem 시험: npx tsx scripts/server/test-extract.ts public/exams/2026-csat/q-03.png [...] */
import "./env";
import fs from "node:fs";
import path from "node:path";
import { OUT } from "./env";
import { takeUsage, toUserError } from "@/lib/server/claude";
import { extractProblem } from "@/lib/server/extract";

async function main() {
    for (const file of process.argv.slice(2)) {
        const t0 = Date.now();
        try {
            const buf = fs.readFileSync(file);
            const p = await extractProblem(buf, "", path.basename(file));
            const name = path.basename(file).replace(/\.[^.]+$/, "");
            const dir = path.basename(path.dirname(file));
            const out = path.join(OUT, `extract-${dir}-${name}.json`);
            fs.writeFileSync(out, JSON.stringify(p, null, 2));
            console.log(`\n=== ${file} (${Date.now() - t0}ms) → ${out}`);
            console.log(JSON.stringify({ ...p, materials: p.materials.map((m) => ({ ...m, blocks: m.blocks.map((b) => (b.kind === "image" ? { ...b, src: b.src.slice(0, 40) + "…" } : b)) })) }, null, 1));
        } catch (e) {
            console.log(`\n=== ${file} (${Date.now() - t0}ms) 오류:`, toUserError(e));
        }
    }
    console.log("usage", takeUsage());
}
main();
