/** 검색 계획 system 프롬프트 토큰 수 확인: npx tsx scripts/server/count-plan.ts */
import "./env";
import { CLAUDE_MODEL, getAnthropic } from "@/lib/anthropic";
import { planSystem } from "@/lib/server/analyze";

getAnthropic()
    .messages.countTokens({ model: CLAUDE_MODEL, system: planSystem(), messages: [{ role: "user", content: "x" }] })
    .then((r) => console.log(r));
