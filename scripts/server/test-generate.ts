/** 문제 생성 시험: npx tsx scripts/server/test-generate.ts [unitId|-] [hint] */
import "./env";
import fs from "node:fs";
import path from "node:path";
import { OUT } from "./env";
import { takeUsage, toUserError } from "@/lib/server/claude";
import { formatProblem } from "@/lib/server/context";
import { generateProblem } from "@/lib/server/generate";

async function main() {
    const unitId = process.argv[2] && process.argv[2] !== "-" ? process.argv[2] : undefined;
    const t0 = Date.now();
    try {
        const p = await generateProblem({ unitId, hint: process.argv[3] });
        const file = path.join(OUT, `gen-${unitId ?? "random"}-${p.id}.json`);
        fs.writeFileSync(file, JSON.stringify(p, null, 2));
        console.log(`(${Date.now() - t0}ms) source=${JSON.stringify(p.source)} → ${file}\n`);
        console.log(formatProblem(p));
    } catch (e) {
        console.log("오류", toUserError(e), e);
    }
    console.log(takeUsage());
}
main();
