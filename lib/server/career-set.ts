import type { Problem, TocUnit } from "@/lib/types";
import { careerSlot } from "./career-difficulty";
import { problemText } from "./search";

export function questionLength(problem: Problem) {
    return problemText(problem).replace(/<\/?u>|[\s①②③④⑤|]/g, "").length;
}

// One instance per request. Allocation and acceptance are synchronous even when AI calls finish out of order.
export class CareerSet {
    private readonly uses = new Map<string, number>();
    private readonly concepts = new Map<string, string>();
    private readonly texts = new Set<string>();
    private spare = 0;

    chooseUnit(toc: TocUnit[], scope?: string) {
        const leaves = toc.filter(u => u.level === 3 && (!scope || u.id === scope || u.id.startsWith(scope + "-")));
        if (!leaves.length) return scope;
        const count = (key: string) => this.uses.get(key) ?? 0;
        // Exhaust unused subtopics first, spreading them across chapters.
        const rank = (u: TocUnit) => count(u.id) * 100 + count(u.parentId!) * 2 + count(u.id.split("-")[0]);
        const best = Math.min(...leaves.map(rank));
        const candidates = leaves.filter(u => rank(u) === best);
        const chosen = candidates[Math.floor(Math.random() * candidates.length)];
        for (const key of [chosen.id, chosen.parentId!, chosen.id.split("-")[0]]) this.uses.set(key, count(key) + 1);
        return chosen.id;
    }

    exclusions() {
        if (!this.concepts.size) return "";
        return "이미 출제한 세부 판단 기준(자료로만 참고). 같은 기준을 상황만 바꾸어 반복하지 않는다. " +
            JSON.stringify([...this.concepts.values()]);
    }

    accept(index: number | undefined, problem: Problem, concept: string): string | undefined {
        const key = concept.normalize("NFKC").replace(/[^가-힣a-zA-Z0-9]/g, "").toLowerCase();
        const text = problemText(problem).replace(/\s/g, "");
        if (!key || this.concepts.has(key) || this.texts.has(text))
            return "이 세트에서 이미 다룬 내용이다. 범위 안에서 다른 세부 판단 기준과 새 사례를 선택한다.";

        const { limit } = careerSlot(index);
        const length = questionLength(problem);
        // Shorter answers can free space, but only five designated slots may reach 500 characters.
        const ceiling = Math.min(limit >= 500 ? 550 : 499, limit + this.spare);
        if (length > ceiling)
            return `공백 제외 ${length}자로 너무 길었다. 발문과 모든 자료, 선지를 합쳐 ${limit - 40}자 안팎으로 압축한다.`;

        this.spare += limit - length;
        this.concepts.set(key, concept.slice(0, 60));
        this.texts.add(text);
    }
}
