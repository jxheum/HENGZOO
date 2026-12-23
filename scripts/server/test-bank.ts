/** 기출문제은행 함수 시험 (API 호출 없음): npx tsx scripts/server/test-bank.ts */
import "./env";
import { findSimilar, findSimilarIn, getQuestionsByIds } from "@/lib/server/bank";
import { getAllQuestions, getClusters, getExams, getToc } from "@/lib/server/data";
import type { Cluster } from "@/lib/types";
import { fixtureQuestions } from "./fixtures/questions";

console.log("toc units:", getToc().length, "exams:", getExams().length, "questions:", getAllQuestions().length, "clusters:", getClusters().length);
console.log("questions?ids (실데이터):", JSON.stringify(getQuestionsByIds(["2026-csat-03", "없는-id"])).slice(0, 300));
console.log("similar (실데이터):", JSON.stringify(findSimilar({ clusterIds: ["x"], difficulty: 3 })));

const qs = fixtureQuestions();
const clusters: Cluster[] = [
    { id: "fx-hiring", title: "채용·면접", description: "", kind: "concept", questionIds: ["2026-csat-03"] },
    { id: "fx-ethics", title: "직업 윤리", description: "", kind: "concept", questionIds: [] },
    { id: "fx-worktime", title: "근로 시간", description: "", kind: "concept", questionIds: ["2026-csat-12"] },
];
const r = findSimilarIn(qs, clusters, { clusterIds: ["fx-hiring", "fx-ethics"], difficulty: 2, excludeIds: ["2026-csat-07"] });
console.log("similar (fixture):", JSON.stringify(r, null, 1));
