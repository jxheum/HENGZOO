/**
 * 공백·문장부호를 무시하는 비교용 정규화.
 * 교과서는 "근로 기준법" 처럼 띄어 쓰고, 모델은 "근로기준법" 이라고 쓸 수 있으므로
 * 검색과 인용 대조는 전부 정규화한 문자열 위에서 한다.
 */

/** 비교에 쓰는 글자만 남길지 판단. 한글·영문·숫자·원문자(①, ㉠ 등)는 남긴다. */
function keep(ch: string): boolean {
    return /[\p{L}\p{N}]/u.test(ch) || /[①-⓿㈀-㋿]/.test(ch);
}

function fold(ch: string): string {
    // 전각 영숫자 → 반각, 소문자화
    const code = ch.charCodeAt(0);
    if (code >= 0xff01 && code <= 0xff5e) ch = String.fromCharCode(code - 0xfee0);
    return ch.toLowerCase();
}

export function norm(s: string): string {
    let out = "";
    for (const ch of s.normalize("NFC").replace(/<\/?u>/g, "")) {
        if (keep(ch)) out += fold(ch);
    }
    return out;
}

/** 여러 조각(줄)을 이어 붙인 정규화 문자열과, 정규화 글자 → (조각, 원문 위치) 대응표. */
export interface NormIndex {
    text: string;
    /** text[i] 가 몇 번째 조각에서 왔는지 */
    part: Int32Array;
    /** text[i] 가 그 조각 원문의 몇 번째 글자인지 */
    pos: Int32Array;
}

export function buildIndex(parts: string[]): NormIndex {
    let text = "";
    const part: number[] = [];
    const pos: number[] = [];
    parts.forEach((p, pi) => {
        const src = p.normalize("NFC");
        // 원문 위치를 지키려고 글자 단위로 돈다(서로게이트 쌍 포함).
        let i = 0;
        for (const ch of src) {
            if (keep(ch)) {
                const f = fold(ch);
                for (let k = 0; k < f.length; k++) {
                    text += f[k];
                    part.push(pi);
                    pos.push(i);
                }
            }
            i += ch.length;
        }
    });
    return { text, part: Int32Array.from(part), pos: Int32Array.from(pos) };
}

/** 모든 출현 위치 */
export function allIndexOf(hay: string, needle: string, limit = 50): number[] {
    const out: number[] = [];
    if (!needle) return out;
    let i = hay.indexOf(needle);
    while (i >= 0 && out.length < limit) {
        out.push(i);
        i = hay.indexOf(needle, i + 1);
    }
    return out;
}

export function countOf(hay: string, needle: string): number {
    return allIndexOf(hay, needle, 1000).length;
}

/** 인용문을 생략부호(…, ...) 기준으로 나눈 정규화 조각들. */
export function quoteParts(quote: string): string[] {
    return quote
        .split(/…|\.{2,}|⋯|\[중략\]|\(중략\)/)
        .map(norm)
        .filter((s) => s.length > 0);
}

/**
 * 정규화된 hay 안에서 조각들이 순서대로 나오는 가장 짧은 구간을 찾는다.
 * 조각 사이 간격은 maxGap 글자 이하.
 */
export function findParts(
    hay: string,
    parts: string[],
    maxGap = 400,
): { start: number; end: number }[] | null {
    if (!parts.length) return null;
    let best: { start: number; end: number }[] | null = null;
    const width = (sp: { start: number; end: number }[]) => sp[sp.length - 1].end - sp[0].start;
    for (const s of allIndexOf(hay, parts[0], 200)) {
        const spans = [{ start: s, end: s + parts[0].length }];
        let cur = s + parts[0].length;
        let ok = true;
        for (let k = 1; k < parts.length; k++) {
            const j = hay.indexOf(parts[k], cur);
            if (j < 0 || j - cur > maxGap) {
                ok = false;
                break;
            }
            cur = j + parts[k].length;
            spans.push({ start: j, end: cur });
        }
        if (ok && (!best || width(spans) < width(best))) best = spans;
    }
    return best;
}

/** 문자 2-gram Dice 유사도 (0~1) */
export function dice(a: string, b: string): number {
    if (a.length < 2 || b.length < 2) return a === b ? 1 : 0;
    const m = new Map<string, number>();
    for (const g of ngrams(a, 2)) m.set(g, (m.get(g) ?? 0) + 1);
    let hit = 0;
    for (const g of ngrams(b, 2)) {
        const c = m.get(g) ?? 0;
        if (c > 0) {
            hit++;
            m.set(g, c - 1);
        }
    }
    return (2 * hit) / (a.length - 1 + b.length - 1);
}

/**
 * 인용문을 hay 안에서 찾는다. 정확(생략부호 허용) → 느슨(가장 긴 공통 부분에서 인용문 길이만큼 창을 잡고 유사도 0.8 이상).
 * 돌려주는 구간은 hay 의 정규화 위치.
 */
export function locateQuote(hay: string, quote: string): { spans: { start: number; end: number }[]; exact: boolean } | null {
    const parts = quoteParts(quote);
    const total = parts.reduce((s, p) => s + p.length, 0);
    if (total < 4) return null;
    const exact = findParts(hay, parts);
    if (exact) return { spans: exact, exact: true };
    const q = parts.join("");
    if (q.length < 8) return null;
    const lc = longestCommon(hay, q);
    if (!lc || lc.len < Math.max(6, q.length * 0.35)) return null;
    let bestSpan: { start: number; end: number } | null = null;
    let bestSim = 0;
    const base = lc.start - lc.needleStart;
    // 창 위치·길이를 조금씩 흔들어 가장 비슷한 구간
    for (let dl = -3; dl <= 3; dl++) {
        for (let ds = -3; ds <= 3; ds++) {
            const s = Math.max(0, base + ds);
            const e = Math.min(hay.length, s + q.length + dl);
            if (e - s < 4) continue;
            const sim = dice(hay.slice(s, e), q);
            if (sim > bestSim) {
                bestSim = sim;
                bestSpan = { start: s, end: e };
            }
        }
    }
    if (bestSpan && bestSim >= 0.8) return { spans: [bestSpan], exact: false };
    return null;
}

/**
 * 모델 인용문이 원문과 조금 다를 때(조사 하나, 띄어쓰기 외 오탈자) 쓰는 느슨한 대조.
 * 인용문의 가장 긴 공통 부분 문자열을 찾는다. 길이가 충분하면 그 구간을 돌려준다.
 */
export function longestCommon(
    hay: string,
    needle: string,
): { start: number; len: number; needleStart: number } | null {
    if (!hay || !needle) return null;
    // 단순 DP (needle 은 보통 200자 이하, hay 는 수천 자)
    const n = needle.length;
    let prev = new Int32Array(n + 1);
    let cur = new Int32Array(n + 1);
    let best = 0;
    let bestEndH = 0;
    let bestEndN = 0;
    for (let i = 1; i <= hay.length; i++) {
        const hc = hay.charCodeAt(i - 1);
        for (let j = 1; j <= n; j++) {
            if (hc === needle.charCodeAt(j - 1)) {
                const v = prev[j - 1] + 1;
                cur[j] = v;
                if (v > best) {
                    best = v;
                    bestEndH = i;
                    bestEndN = j;
                }
            } else cur[j] = 0;
        }
        const t = prev;
        prev = cur;
        cur = t;
        cur.fill(0);
    }
    if (!best) return null;
    return { start: bestEndH - best, len: best, needleStart: bestEndN - best };
}

/** 문자 n-gram 집합 */
export function ngrams(s: string, n: number): string[] {
    const out: string[] = [];
    for (let i = 0; i + n <= s.length; i++) out.push(s.slice(i, i + n));
    return out;
}

/** "<u>밑줄</u>" 같은 마크업을 걷어 낸 평문 */
export function plain(s: string): string {
    return s.replace(/<\/?u>/g, "");
}
