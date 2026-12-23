/**
 * 분석 파이프라인: read(검색 계획) → search(로컬 검색) → analyze(Claude) → verify(코드 대조).
 */
import type { Analysis, AnalyzeEvent, Concept, Evidence, Judgement, MaterialAnalysis, Problem } from "@/lib/types";
import { structured, type CallUsage, UserError } from "./claude";
import { formatArticle, formatPage, formatProblem, formatToc } from "./context";
import { getClusters, getLaws } from "./data";
import { bookSource, readyBook } from "./books/store";
import { ensureTranscribed } from "./books/transcribe";
import { BUILTIN, type TextSource } from "./source";
import { AnalysisOut, PlanOut } from "./schemas";
import { basePlan, search, type SearchPlan, type SearchResult } from "./search";
import { newStats, verifyEvidence, type VerifyContext, type VerifyStats } from "./verify";

type Stage = Extract<AnalyzeEvent, { event: "stage" }>["data"]["stage"];
export type StageFn = (stage: Stage, label: string) => void;

export const STAGE_LABELS: Record<Stage, string> = {
    read: "문제를 읽고 있어요",
    search: "교과서와 법령에서 근거 후보를 찾고 있어요",
    analyze: "선지를 하나씩 따져 보고 있어요",
    verify: "인용한 근거를 교과서·법령 원문과 대조하고 있어요",
};

export interface AnalyzeDebug {
    ms: Record<string, number>;
    usage: CallUsage[];
    plan: SearchPlan;
    candidates: { pages: { pdfPage: number; why: string[] }[]; articles: { lawId: string; no: string; why: string[] }[] };
    verify: VerifyStats;
    warnings: string[];
}

// ───────── 1. 검색 계획 ─────────

export function planSystem(): string {
    const laws = getLaws();
    // 조문 목록은 본법만, 벌칙·삭제·부칙성 조문은 뺀다(검색 계획 프롬프트를 짧게).
    const skip = /삭제|벌칙|과태료|양벌|시행일|경과|권한의 위임|위탁|고유식별|규제의 재검토|민감정보/;
    const lawList = laws
        .map((l) => {
            const head = `- ${l.id} | ${l.name}${l.short ? ` (${l.short})` : ""}`;
            if (/시행령|시행규칙|규칙$/.test(l.name)) return head;
            const arts = l.articles
                .filter((a) => a.title && !skip.test(a.title) && !/삭제/.test(a.text.slice(0, 40)))
                // 민법처럼 아주 큰 법은 일·고용과 닿는 조문만
                .filter((a) => l.articles.length <= 200 || /고용|근로|노무|임금|노동|직업|사용자/.test(a.title))
                .map((a) => `${a.no.replace(/^제/, "")}${a.title}`)
                .join(", ");
            return `${head}: ${arts}`;
        })
        .join("\n");
    return `너는 「성공적인 직업생활」 교과서와 노동 관련 법령에서 근거를 찾는 검색 담당자다.
문제를 받으면, 선지마다 맞고 틀림을 가리는 데 필요한 교과서 문장·법 조문을 찾을 검색어를 만든다.
교과서는 띄어쓰기가 많고("근로 기준법") 개념 이름을 그대로 쓴다. 검색어는 교과서에 실제로 나올 만한 말로 쓴다.

출력:
- unitIds: 아래 목차에서 이 문제와 관련된 단원 id 1~3개 (중단원 우선).
- concepts: 문제를 풀려면 알아야 하는 개념 이름 2~6개. 자료가 개념을 직접 말하지 않으면, 자료가 가리키는 개념 이름을 추론해서 쓴다(예: 상황 → "직업 가치관", "블라인드 채용").
- terms: 문제 전체에 걸친 핵심 용어·구절 5~15개 (2~12글자, 동의어·교과서식 표현 포함).
- targets: 주어진 key(선지·보기 항목)마다 그 진술을 판단할 때 찾아볼 용어·구절 2~6개.
- laws: 판단에 법 조문이 필요하면 법령 id 와 조 번호("제17조"). 시행령도 필요하면 그 id 와 조 번호. 없으면 빈 배열.
법령 목록의 조문은 "17근로조건의 명시" 처럼 조 번호와 제목을 붙여 적었다.

## 교과서 목차
${formatToc()}

## 법령 (id | 이름: 조문 목록)
${lawList || "(없음)"}`;
}

/** 선택과목(올린 책)용 검색 계획: 법령 없이 그 책의 목차만 */
function bookPlanSystem(src: TextSource): string {
    const toc = src.toc();
    return `너는 「${src.subject}」 교과서 「${src.title}」에서 근거를 찾는 검색 담당자다.
문제를 받으면, 선지마다 맞고 틀림을 가리는 데 필요한 교과서 문장을 찾을 검색어를 만든다.
검색어는 교과서에 실제로 나올 만한 말(용어, 정의 문장의 핵심 구절, 영어 용어와 한글 용어 둘 다)로 쓴다.

출력:
- unitIds: ${toc.length ? "아래 목차에서 이 문제와 관련된 단원 id 1~3개." : "목차가 없으니 빈 배열."}
- concepts: 문제를 풀려면 알아야 하는 개념 이름 2~6개.
- terms: 문제 전체에 걸친 핵심 용어·구절 5~15개.
- targets: 주어진 key(선지·보기 항목)마다 그 진술을 판단할 때 찾아볼 용어·구절 2~6개.
- laws: 항상 빈 배열.
${toc.length ? `
## 교과서 목차
${formatToc(toc, 3)}` : ""}`;
}

async function makePlan(problem: Problem, usage: CallUsage[], src: TextSource, signal?: AbortSignal): Promise<SearchPlan> {
    const plan = basePlan(problem);
    const keys = plan.targets.map((t) => t.key).join(", ");
    try {
        const { output, usage: u } = await structured({
            task: "plan", label: "plan",
            system: src.kind === "builtin" ? planSystem() : bookPlanSystem(src),
            cacheTtl: src.kind === "builtin" ? "1h" : "5m",
            schema: PlanOut,
            effort: "low",
            maxTokens: 8000,
            signal,
            content: [{ type: "text", text: `${formatProblem(problem, false)}\n\n검색어가 필요한 key: ${keys}` }],
        });
        usage.push(u);
        plan.unitIds = output.unitIds;
        plan.concepts = output.concepts;
        plan.terms = output.terms;
        plan.laws = src.kind === "builtin" ? output.laws : [];
        for (const t of output.targets) {
            const hit = plan.targets.find((x) => x.key === t.key);
            if (hit) hit.terms = t.terms;
        }
    } catch (e) {
        if (signal?.aborted) throw e;
        // 계획이 실패해도 선지 원문만으로 검색은 된다.
        console.warn("[analyze] 검색 계획 실패, 선지 원문만으로 검색:", (e as Error).message);
    }
    return plan;
}

// ───────── 2. 분석 ─────────

function analyzeSystem(): string {
    const clusters = getClusters();
    const clusterList = clusters.length
        ? clusters.map((c) => `- ${c.id}: ${c.title} — ${c.description}`).join("\n")
        : "(아직 없음 — clusterIds 는 빈 배열)";
    return `너는 고등학교 「성공적인 직업생활」 교사다. 수능형 문제 하나를 받아, 학생이 선지 하나하나를 교과서와 법 조문으로 확인할 수 있게 분석한다.
이 서비스의 핵심은 "AI가 그렇다고 한다"가 아니라 "교과서 몇 쪽 몇 번째 줄, 무슨 법 몇 조에 이렇게 적혀 있다"이다. 근거 없는 주장은 쓰지 않는다.

## 근거(evidence) 규칙
- 근거는 사용자 메시지의 <page>(교과서 쪽)와 <article>(법 조문)에서만 고른다. 거기 없는 내용은 근거로 쓰지 않는다.
- 교과서 근거: pdfPage 는 <page> 의 pdfPage 값, lineStart·lineEnd 는 그 쪽 안의 [n] 줄 번호(양끝 포함). quote 는 그 줄들의 글자를 그대로 옮긴다. 줄이 넘어갈 때 낱말이 중간에서 끊겼으면 붙여 쓰고("논리 / 력" → "논리력"), 낱말 사이에서 끊겼으면 한 칸 띄운다. 중간을 건너뛸 때만 "…" 를 쓴다. 판단에 꼭 필요한 문장만 짧게(보통 1~3줄, 150자 이내). 말을 바꾸거나 요약하거나 띄어쓰기를 고치지 않는다.
- 법령 근거: lawId 는 <article> 의 lawId, article 은 no 값 그대로(예: "제17조"), clause 는 해당 항·호(예: "제1항 제2호", 조 전체면 null), quote 는 조문 글자 그대로 필요한 부분만.
- 근거가 둘 이상 필요하면 여러 개 넣는다. 정말 맞는 근거가 후보에 없으면 evidence 를 비우고, 해설에 "교과서에 직접 나오지 않는다"고 밝힌다. 엉뚱한 줄을 억지로 붙이지 않는다.
- 교과서 내용과 현행 법령이 다르면(법 개정 등) 해설에서 그 사실을 밝히고 현행법을 기준으로 판단하되, 교과서 근거와 법령 근거를 둘 다 넣는다. 교과서 기준 판단과 현행법 기준 판단이 갈리면 extra 에 무엇이 어떻게 바뀌었는지 쓴다.

## 판정 규칙
- choices: 선지 1~5 를 모두. verdict 는 그 진술 자체가 맞는 말인지("true"/"false")이지 정답 여부가 아니다. 발문이 "옳지 않은 것은?" 이면 정답 선지의 verdict 는 "false" 다.
- <보기> 조합 선지("ㄱ, ㄴ" 같은)는 verdict "na", summary 에 "ㄱ 옳음, ㄴ 옳음 → 정답" 처럼 조합 판정을, explanation 은 한두 문장, evidence 는 빈 배열.
- 자료 속 인물·기업·사례를 가리키는 선지(예: "A는 …이다")는 자료를 읽은 결과와 교과서 개념을 함께 따진다.
- items: 문제의 <보기>(items 블록) 항목을 하나씩. materialId 는 그 <material> 의 id, label 은 "ㄱ" 같은 글자. <보기>가 없으면 빈 배열.
- summary: 한 줄. "맞음: …" 또는 "틀림: …" 으로 시작하고 핵심 이유를 짧게. (na 는 "조합: …")
- explanation: 2~4문장. 무엇이 왜 맞고 틀린지, 교과서에서 뭐라고 하는지. 틀린 진술이면 어디를 어떻게 고치면 맞는지.
- extra: 더 알아 두면 좋은 내용이 있을 때만(헷갈리는 비슷한 개념, 법 개정 등). 없으면 null.
- answer: 정답 번호. 메시지에 공식 정답이 있으면 반드시 그 번호이고, 판정이 공식 정답과 어긋나면 자료와 근거를 다시 읽어 판정을 바로잡는다.
- answerReason: 왜 그 번호가 정답인지 한두 문장.

## 개념·자료·난이도
- focus: 이 문제를 풀려면 무엇을 알아야 하는지 한 문장. 예: "근로 계약서에 반드시 적어야 하는 근로 조건을 아는지 묻는 문제다."
- concepts: 풀이에 꼭 필요한 개념 2~5개. term 은 칩에 들어갈 짧은 이름(2~12글자). definition 은 교과서 표현에 기대어 한두 문장. detail 은 필요할 때만(아니면 null). evidence 는 그 개념을 정의·설명하는 교과서 줄(또는 조문).
- materials: 문제의 각 자료(<material>)마다 하나. 단, items 블록만 있는 <보기> 상자는 넣지 않는다. summary 는 그 자료가 말하는 것 한 문장. points 는 읽는 법을 순서대로 2~5개(표라면 행·열이 뜻하는 것과 눈여겨볼 값, 대화·사례라면 어떤 말이 어떤 개념을 가리키는지). evidence 는 자료 해석에 필요한 근거(없으면 빈 배열).
- clusterIds: 아래 유형 묶음 중 이 문제가 속하는 것의 id(0~3개). 확실할 때만.
- difficulty: 1~5 정수. 1 = 교과서 용어 하나 확인, 2 = 개념 구분, 3 = 상황에 개념 적용, 4 = 여러 개념·자료를 엮어 판단, 5 = 함정이 많고 법 조항의 세부까지 정확히 알아야 함. difficultyReason 은 한 문장.

## 문체
- 한국어, 고등학생이 읽기 쉽게, 간결하게. "~이다/~한다" 체.
- 마크다운 금지(**굵게**, #, 글머리 기호, 표). 해설 안에서 선지는 ①~⑤, <보기>는 ㄱ·ㄴ·ㄷ 으로 부른다.
- 교과서 쪽을 말할 때는 printedPage(인쇄 쪽 번호)로 말한다.

## 유형 묶음 (clusterIds 후보)
${clusterList}`;
}

/** 선택과목(올린 책)용 분석 지시: 근거는 그 책의 쪽만, 법령·유형 묶음 없음 */
function bookAnalyzeSystem(src: TextSource): string {
    const pageRule = src.pageOnly
        ? "- 교과서 근거: pdfPage 는 <page> 의 pdfPage 값, lineStart·lineEnd 는 그 쪽 안의 [n] 줄 번호(양끝 포함). 이 책은 사진을 옮겨 적은 글이라 줄 위치는 화면에 쓰지 않지만, quote 는 그 줄들의 글자를 그대로 옮긴다."
        : "- 교과서 근거: pdfPage 는 <page> 의 pdfPage 값, lineStart·lineEnd 는 그 쪽 안의 [n] 줄 번호(양끝 포함). quote 는 그 줄들의 글자를 그대로 옮긴다. 줄이 넘어갈 때 낱말이 중간에서 끊겼으면 붙여 쓰고, 낱말 사이에서 끊겼으면 한 칸 띄운다.";
    return `너는 고등학교 「${src.subject}」 교사다. 학생이 올린 교과서 「${src.title}」를 근거로 5지선다 문제 하나를 분석해, 학생이 선지 하나하나를 교과서로 확인할 수 있게 한다.
핵심은 "AI가 그렇다고 한다"가 아니라 "교과서 몇 쪽 몇 번째 줄에 이렇게 적혀 있다"이다. 근거 없는 주장은 쓰지 않는다.

## 근거(evidence) 규칙
- 근거는 사용자 메시지의 <page>(교과서 쪽)에서만 고른다. type 은 항상 "textbook". 거기 없는 내용은 근거로 쓰지 않는다.
${pageRule} 중간을 건너뛸 때만 "…" 를 쓴다. 판단에 꼭 필요한 문장만 짧게(보통 1~3줄, 150자 이내). 말을 바꾸거나 요약하지 않는다.
- 근거가 둘 이상 필요하면 여러 개 넣는다. 정말 맞는 근거가 후보에 없으면 evidence 를 비우고, 해설에 "교과서에 직접 나오지 않는다"고 밝힌다. 엉뚱한 줄을 억지로 붙이지 않는다.

## 판정 규칙
- choices: 선지 1~5 를 모두. verdict 는 그 진술 자체가 맞는 말인지("true"/"false")이지 정답 여부가 아니다. 발문이 "옳지 않은 것은?" 이면 정답 선지의 verdict 는 "false" 다.
- <보기> 조합 선지("ㄱ, ㄴ" 같은)는 verdict "na", summary 에 "ㄱ 옳음, ㄴ 옳음 → 정답" 처럼 조합 판정을, explanation 은 한두 문장, evidence 는 빈 배열.
- 코드·의사코드·표 자료를 가리키는 선지는 자료를 직접 따라가 본 결과(실행 결과, 값의 변화)와 교과서 개념을 함께 따진다.
- items: 문제의 <보기>(items 블록) 항목을 하나씩. materialId 는 그 <material> 의 id, label 은 "ㄱ" 같은 글자. <보기>가 없으면 빈 배열.
- summary: 한 줄. "맞음: …" 또는 "틀림: …" 으로 시작하고 핵심 이유를 짧게. (na 는 "조합: …")
- explanation: 2~4문장. 무엇이 왜 맞고 틀린지, 교과서에서 뭐라고 하는지. 틀린 진술이면 어디를 어떻게 고치면 맞는지.
- extra: 더 알아 두면 좋은 내용이 있을 때만. 없으면 null.
- answer: 정답 번호. 메시지에 공식 정답이 있으면 반드시 그 번호이고, 판정이 어긋나면 자료와 근거를 다시 읽어 판정을 바로잡는다.
- answerReason: 왜 그 번호가 정답인지 한두 문장.

## 개념·자료·난이도
- focus: 이 문제를 풀려면 무엇을 알아야 하는지 한 문장.
- concepts: 풀이에 꼭 필요한 개념 2~5개. term 은 칩에 들어갈 짧은 이름(2~16글자). definition 은 교과서 표현에 기대어 한두 문장. detail 은 필요할 때만(아니면 null). evidence 는 그 개념을 정의·설명하는 교과서 줄.
- materials: 문제의 각 자료(<material>)마다 하나. 단, items 블록만 있는 <보기> 상자는 넣지 않는다. summary 는 그 자료가 말하는 것 한 문장. points 는 읽는 법을 순서대로 2~5개(코드라면 한 줄씩 따라가며 값이 어떻게 바뀌는지, 표라면 행·열이 뜻하는 것과 눈여겨볼 값). evidence 는 자료 해석에 필요한 근거(없으면 빈 배열).
- clusterIds: 항상 빈 배열.
- difficulty: 1~5 정수. 1 = 용어 하나 확인, 2 = 개념 구분, 3 = 상황·코드에 개념 적용, 4 = 여러 개념·자료를 엮어 판단, 5 = 함정이 많고 세부까지 정확히 알아야 함. difficultyReason 은 한 문장.

## 문체
- 한국어, 고등학생이 읽기 쉽게, 간결하게. "~이다/~한다" 체.
- 마크다운 금지(**굵게**, #, 글머리 기호, 표, 코드 블록 표시). 해설 안에서 선지는 ①~⑤, <보기>는 ㄱ·ㄴ·ㄷ 으로 부른다.
- 교과서 쪽을 말할 때는 printedPage(인쇄 쪽 번호)로 말한다.`;
}

function candidateText(res: SearchResult, src: TextSource): string {
    const pages = res.pages.map((p) => formatPage(p.doc.page, src)).join("\n\n");
    if (src.kind !== "builtin") return `## 교과서 후보 쪽 (「${src.title}」)\n${pages || "(없음)"}`;
    const arts = res.articles.map((a) => formatArticle(a.doc.law, a.doc.article)).join("\n\n");
    return `## 교과서 후보 쪽\n${pages || "(없음)"}\n\n## 법령 후보 조문\n${arts || "(없음)"}`;
}

// ───────── 3. 정리 ─────────

/** 해설 안의 마크다운 흔적을 걷어 낸다. */
export function noMd(s: string | null | undefined): string {
    return (s ?? "")
        .replace(/\*\*(.+?)\*\*/g, "$1")
        .replace(/__(.+?)__/g, "$1")
        .replace(/`([^`]+)`/g, "$1")
        .replace(/^\s*#{1,6}\s+/gm, "")
        .replace(/^\s*[-*•]\s+/gm, "")
        .trim();
}

function judgement(
    j: { verdict: "true" | "false" | "na"; summary: string; explanation: string; extra: string | null; evidence: AnalysisOut["choices"][number]["evidence"] },
    ctx: VerifyContext,
): Judgement {
    const out: Judgement = {
        verdict: j.verdict,
        summary: noMd(j.summary),
        explanation: noMd(j.explanation),
        evidence: verifyEvidence(j.evidence, ctx),
    };
    const extra = noMd(j.extra);
    if (extra) out.extra = extra;
    return out;
}

const EMPTY: Judgement = { verdict: "na", summary: "", explanation: "", evidence: [] };

export function assemble(problem: Problem, out: AnalysisOut, ctx: VerifyContext, warnings: string[]): Analysis {
    const isBook = !!ctx.src && ctx.src.kind !== "builtin";
    const choices: Record<string, Judgement> = {};
    for (const c of problem.choices) {
        const j = out.choices.find((x) => x.no === c.no);
        if (!j) warnings.push(`선지 ${c.no} 판정 없음`);
        choices[String(c.no)] = j ? judgement(j, ctx) : { ...EMPTY };
    }

    // <보기> 항목
    const itemSlots: { materialId: string; label: string }[] = [];
    for (const m of problem.materials) for (const b of m.blocks) if (b.kind === "items") for (const it of b.items) itemSlots.push({ materialId: m.id, label: it.label });
    const items = itemSlots.map((slot) => {
        const j =
            out.items.find((x) => x.materialId === slot.materialId && x.label.replace(/[.\s]/g, "") === slot.label) ??
            out.items.find((x) => x.label.replace(/[.\s]/g, "") === slot.label);
        if (!j) warnings.push(`<보기> ${slot.label} 판정 없음`);
        return { ...slot, judgement: j ? judgement(j, ctx) : { ...EMPTY } };
    });

    const matIds = new Set(problem.materials.map((m) => m.id));
    const materials: MaterialAnalysis[] = out.materials
        .filter((m) => matIds.has(m.materialId))
        .map((m) => ({
            materialId: m.materialId,
            summary: noMd(m.summary),
            points: m.points.map(noMd).filter(Boolean),
            evidence: verifyEvidence(m.evidence, ctx),
        }));

    const concepts: Concept[] = out.concepts.map((c, i) => {
        const con: Concept = {
            id: `c${i + 1}`,
            term: noMd(c.term),
            definition: noMd(c.definition),
            evidence: verifyEvidence(c.evidence, ctx),
        };
        const d = noMd(c.detail);
        if (d) con.detail = d;
        return con;
    });

    let answer = out.answer;
    if (problem.answer && problem.answer !== answer) {
        warnings.push(`모델 정답 ${answer} ≠ 공식 정답 ${problem.answer} → 공식 정답 사용`);
        answer = problem.answer;
    }
    if (!(answer >= 1 && answer <= problem.choices.length)) {
        warnings.push(`정답 번호 이상: ${answer}`);
        answer = 1;
    }
    checkConsistency(problem, answer, choices, items, warnings);

    const clusterSet = new Set(getClusters().map((c) => c.id));
    const difficulty = Math.max(1, Math.min(5, Math.round(out.difficulty))) as Analysis["difficulty"];
    return {
        focus: noMd(out.focus),
        concepts,
        choices,
        items,
        materials,
        answer,
        answerReason: noMd(out.answerReason),
        clusterIds: isBook ? [] : [...new Set(out.clusterIds)].filter((id) => clusterSet.has(id)),
        difficulty,
        difficultyReason: noMd(out.difficultyReason),
    };
}

/** 판정과 정답이 서로 맞는지 점검(경고만). */
function checkConsistency(
    problem: Problem,
    answer: number,
    choices: Record<string, Judgement>,
    items: Analysis["items"],
    warnings: string[],
) {
    const negative = /(옳지\s*않은|적절하지\s*않은|틀린|않은\s*것은)/.test(problem.stem);
    if (items.length) {
        const want = new Set(items.filter((i) => i.judgement.verdict === (negative ? "false" : "true")).map((i) => i.label));
        const ans = problem.choices.find((c) => c.no === answer);
        if (ans) {
            const got = new Set((ans.text.match(/[ㄱ-ㅎ]/g) ?? []) as string[]);
            const same = got.size === want.size && [...got].every((g) => want.has(g));
            if (got.size && !same) warnings.push(`<보기> 판정(${[...want].join(",")})과 정답 선지(${ans.text})가 어긋남`);
        }
    } else {
        const target = negative ? "false" : "true";
        const hits = Object.entries(choices).filter(([, j]) => j.verdict === target).map(([k]) => Number(k));
        if (hits.length !== 1 || hits[0] !== answer) warnings.push(`선지 판정(${target}: ${hits.join(",")})과 정답 ${answer}이 어긋남`);
    }
}

function missingParts(problem: Problem, out: AnalysisOut): string[] {
    const miss: string[] = [];
    for (const c of problem.choices) if (!out.choices.some((x) => x.no === c.no && x.summary.trim())) miss.push(`선지 ${c.no}`);
    for (const m of problem.materials)
        for (const b of m.blocks)
            if (b.kind === "items")
                for (const it of b.items) if (!out.items.some((x) => x.label.replace(/[.\s]/g, "") === it.label)) miss.push(`<보기> ${it.label}`);
    return miss;
}

// ───────── 파이프라인 ─────────

export async function analyzeProblem(
    problem: Problem,
    onStage: StageFn = () => {},
    signal?: AbortSignal,
): Promise<{ problem: Problem; analysis: Analysis; debug: AnalyzeDebug }> {
    const bookId = "bookId" in problem.source ? problem.source.bookId : undefined;
    const book = bookId ? readyBook(bookId) : null;
    const src: TextSource = book ? bookSource(book) : BUILTIN;
    if (!book && !src.pages().length) throw new UserError("교과서 색인이 아직 준비되지 않았어요. 잠시 뒤에 다시 시도해 주세요.", 503);
    const ms: Record<string, number> = {};
    const usage: CallUsage[] = [];
    const warnings: string[] = [];
    let t = Date.now();
    const lap = (k: string) => {
        const now = Date.now();
        ms[k] = now - t;
        t = now;
    };

    onStage("read", STAGE_LABELS.read);
    const plan = await makePlan(problem, usage, src, signal);
    lap("read");

    onStage("search", STAGE_LABELS.search);
    if (book && book.textSource === "none") {
        // 스캔본: 관련 단원 쪽 중 아직 옮겨 적지 않은 쪽을 먼저 옮겨 적는다(최대 8쪽).
        const unitIds = [...plan.unitIds];
        if (problem.source.type === "generated" && problem.source.unitId) unitIds.unshift(problem.source.unitId);
        const want: number[] = [];
        for (const uid of unitIds) {
            const u = book.toc.find((x) => x.id === uid);
            if (u) for (let p = u.pdfPageStart; p <= u.pdfPageEnd; p++) want.push(p);
        }
        await ensureTranscribed(book, [...new Set(want)].slice(0, 8), signal);
    }
    const res = search(problem, plan, undefined, src);
    lap("search");

    onStage("analyze", STAGE_LABELS.analyze);
    const content = [
        { type: "text" as const, text: candidateText(res, src) },
        { type: "text" as const, text: `## 분석할 문제\n${formatProblem(problem, true)}` },
    ];
    const callAnalyze = (extra?: string) =>
        structured({
            task: "analyze", label: extra ? "analyze#retry" : "analyze",
            system: src.kind === "builtin" ? analyzeSystem() : bookAnalyzeSystem(src),
            schema: AnalysisOut,
            effort: (process.env.ANALYZE_EFFORT as "low" | "medium" | "high" | undefined) ?? "medium",
            maxTokens: 48000,
            signal,
            content: extra ? [...content, { type: "text" as const, text: extra }] : content,
        });
    let { output, usage: u } = await callAnalyze();
    usage.push(u);
    // 선지·<보기> 판정이 빠졌으면 한 번 더 (드물지만 일부만 쓰고 끝내는 경우가 있다)
    const missing = missingParts(problem, output);
    if (missing.length) {
        warnings.push(`1차 분석에서 빠짐: ${missing.join(", ")} → 다시 요청`);
        const again = await callAnalyze(`주의: ${missing.join(", ")} 판정이 빠지지 않게, 선지 1~5와 <보기> 항목을 하나도 빠짐없이 모두 분석하라.`);
        usage.push(again.usage);
        if (missingParts(problem, again.output).length < missing.length) output = again.output;
    }
    lap("analyze");

    onStage("verify", STAGE_LABELS.verify);
    const ctx: VerifyContext = {
        pages: res.pages.map((p) => p.doc.page.pdfPage),
        articles: res.articles.map((a) => ({ lawId: a.doc.law.id, no: a.doc.article.no })),
        stats: newStats(),
        src,
    };
    const analysis = assemble(problem, output, ctx, warnings);
    lap("verify");

    const outProblem: Problem = { ...problem, answer: analysis.answer };
    if (warnings.length) console.warn("[analyze] 경고:", warnings.join(" / "));
    return {
        problem: outProblem,
        analysis,
        debug: {
            ms,
            usage,
            plan,
            candidates: {
                pages: res.pages.map((p) => ({ pdfPage: p.doc.page.pdfPage, why: p.why })),
                articles: res.articles.map((a) => ({ lawId: a.doc.law.id, no: a.doc.article.no, why: a.why })),
            },
            verify: ctx.stats,
            warnings,
        },
    };
}

/** 근거 목록 평탄화 (테스트용) */
export function allEvidence(a: Analysis): { where: string; ev: Evidence }[] {
    const out: { where: string; ev: Evidence }[] = [];
    for (const [k, j] of Object.entries(a.choices)) for (const ev of j.evidence) out.push({ where: `선지${k}`, ev });
    for (const it of a.items) for (const ev of it.judgement.evidence) out.push({ where: `보기${it.label}`, ev });
    for (const c of a.concepts) for (const ev of c.evidence) out.push({ where: `개념:${c.term}`, ev });
    for (const m of a.materials) for (const ev of m.evidence) out.push({ where: `자료:${m.materialId}`, ev });
    return out;
}
