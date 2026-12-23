/** PDF 빌더 시험: npx tsx scripts/server/test-pdf.ts [id,id,...] */
import "./env";
import fs from "node:fs";
import path from "node:path";
import { OUT } from "./env";
import { getAllQuestions } from "@/lib/server/data";
import { buildBankPdf } from "@/lib/server/pdf/build";
import { fixtureQuestions } from "./fixtures/questions";

async function main() {
    const ids = process.argv[2]?.split(",");
    const real = getAllQuestions();
    let qs = real.length ? real : fixtureQuestions();
    if (process.env.FIXTURE === "1") qs = fixtureQuestions();
    if (ids) qs = qs.filter((q) => ids.includes(q.id));
    else if (real.length && process.env.FIXTURE !== "1") {
        // 고친 문항 몇 개 + 그대로인 문항 몇 개
        const rev = qs.filter((q) => q.issues?.length && q.revised).slice(0, 4);
        const orig = qs.filter((q) => !q.issues?.length).slice(0, 3);
        qs = [...orig, ...rev];
    }
    console.log("문항:", qs.map((q) => q.id).join(", "), real.length ? "(실데이터)" : "(fixture)");
    for (const v of ["original", "revised"] as const) {
        const t0 = Date.now();
        const bytes = await buildBankPdf(qs, v);
        const file = path.join(OUT, `bank-${v}.pdf`);
        fs.writeFileSync(file, bytes);
        console.log(v, `${bytes.length} bytes`, `${Date.now() - t0}ms`, file);
    }
}
main().catch((e) => {
    console.error(e);
    process.exit(1);
});
