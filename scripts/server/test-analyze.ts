/**
 * 분석 파이프라인 시험. 인용 근거가 가리키는 교과서 줄을 실제로 찍어 본다.
 *   npx tsx scripts/server/test-analyze.ts <problem.json>[:정답] ...
 * 정답을 붙이면 모델이 고른 정답과 비교만 한다(문제에 넣지는 않음).
 */
import "./env";
import fs from "node:fs";
import path from "node:path";
import { OUT } from "./env";
import { allEvidence, analyzeProblem } from "@/lib/server/analyze";
import { toUserError } from "@/lib/server/claude";
import { getLaw, getPage } from "@/lib/server/data";
import type { Problem } from "@/lib/types";

async function one(arg: string) {
    const [file, ans] = arg.split(":");
    const problem = JSON.parse(fs.readFileSync(file, "utf8")) as Problem;
    const t0 = Date.now();
    const stages: string[] = [];
    try {
        const { analysis, debug } = await analyzeProblem(problem, (s, label) => stages.push(`${s}@${Date.now() - t0}ms ${label}`));
        const total = Date.now() - t0;
        fs.writeFileSync(path.join(OUT, `analysis-${path.basename(file)}`), JSON.stringify({ analysis, debug }, null, 2));
        console.log(`\n==================== ${file}`);
        console.log("stages:", stages.join(" | "));
        console.log("ms:", debug.ms, "total", total);
        console.log("usage:", debug.usage.map((u) => `${u.label} ${u.ms}ms in=${u.input}+cache${u.cacheRead}/${u.cacheWrite} out=${u.output}`).join(" ; "));
        console.log("plan:", JSON.stringify({ units: debug.plan.unitIds, concepts: debug.plan.concepts, laws: debug.plan.laws }));
        console.log("candidates pages:", debug.candidates.pages.map((p) => p.pdfPage).join(","), " articles:", debug.candidates.articles.map((a) => `${a.lawId}:${a.no}`).join(","));
        console.log("verify:", JSON.stringify(debug.verify));
        console.log("warnings:", debug.warnings);
        console.log(`answer: ${analysis.answer}${ans ? ` (기대 ${ans}) ${Number(ans) === analysis.answer ? "OK" : "MISMATCH"}` : ""}  difficulty ${analysis.difficulty}: ${analysis.difficultyReason}`);
        console.log("focus:", analysis.focus);
        console.log("concepts:", analysis.concepts.map((c) => `${c.term}(${c.evidence.length})`).join(", "));
        for (const [k, j] of Object.entries(analysis.choices)) console.log(`  선지${k} [${j.verdict}] ${j.summary} (근거 ${j.evidence.length})`);
        for (const it of analysis.items) console.log(`  보기${it.label} [${it.judgement.verdict}] ${it.judgement.summary} (근거 ${it.judgement.evidence.length})`);
        console.log("--- 근거 원문 대조");
        for (const { where, ev } of allEvidence(analysis)) {
            if (ev.type === "textbook") {
                const pg = getPage(ev.pdfPage)!;
                const lines = pg.lines.filter((l) => l.n >= ev.lineStart && l.n <= ev.lineEnd).map((l) => `[${l.n}] ${l.text}`);
                console.log(`  ${where}: 교과서 p${ev.printedPage}(pdf${ev.pdfPage}) ${ev.lineStart}-${ev.lineEnd} bbox=${ev.bbox.join(",")}\n     quote: ${ev.quote}\n     lines: ${lines.join(" / ")}`);
            } else {
                const law = getLaw(ev.lawId);
                const a = law?.articles.find((x) => x.no === ev.article);
                console.log(`  ${where}: ${ev.lawName} ${ev.article}${ev.clause ? " " + ev.clause : ""}(${ev.articleTitle}) ${ev.effectiveDate}\n     quote: ${ev.quote}\n     inArticle: ${a ? a.text.replace(/\s+/g, "").includes(ev.quote.replace(/\s+/g, "").replace(/…/g, "").slice(0, 20)) : false}`);
            }
        }
    } catch (e) {
        console.log(`\n=== ${file} 오류 (${Date.now() - t0}ms):`, toUserError(e), e);
    }
}

async function main() {
    for (const a of process.argv.slice(2)) await one(a);
}
main();
