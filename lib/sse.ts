import type { AnalyzeEvent } from "./types";

/**
 * /api/analyze 의 SSE 형식:
 *   event: <AnalyzeEvent.event>\n
 *   data: <JSON.stringify(AnalyzeEvent.data)>\n\n
 * 서버(encodeSSE)와 브라우저(parseSSE) 양쪽에서 쓴다. 서버 전용 코드는 넣지 않는다.
 */

export function encodeSSE(ev: {event:string; data:unknown}): string {
    return `event: ${ev.event}\ndata: ${JSON.stringify(ev.data)}\n\n`;
}

/** SSE 응답 본문을 AnalyzeEvent 로 하나씩 꺼낸다. */
export async function* parseSSE<T = AnalyzeEvent>(body: ReadableStream<Uint8Array>): AsyncGenerator<T> {
    const reader = body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    try {
        while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const chunks = buffer.split("\n\n");
            buffer = chunks.pop() ?? "";
            for (const chunk of chunks) {
                const parsed = parseChunk(chunk);
                if (parsed) yield parsed as T;
            }
        }
        buffer += decoder.decode();
        const tail = buffer.trim();
        if (tail) {
            const parsed = parseChunk(tail);
            if (parsed) yield parsed as T;
        }
    } finally {
        reader.releaseLock();
    }
}

function parseChunk(chunk: string): AnalyzeEvent | null {
    let event = "";
    const data: string[] = [];
    for (const line of chunk.split("\n")) {
        if (line.startsWith(":")) continue; // 주석(keep-alive)
        if (line.startsWith("event:")) event = line.slice(6).trim();
        else if (line.startsWith("data:")) data.push(line.slice(5).replace(/^ /, ""));
    }
    if (!event || !data.length) return null;
    try {
        return { event, data: JSON.parse(data.join("\n")) } as AnalyzeEvent;
    } catch {
        return null;
    }
}
