import { encodeSSE } from "@/lib/sse";
import type { AnalyzeEvent } from "@/lib/types";
import { analyzeProblem } from "@/lib/server/analyze";
import { toUserError } from "@/lib/server/claude";
import { parseProblem } from "@/lib/server/problem";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function POST(req: Request) {
    let body: { problem?: unknown };
    try {
        body = await req.json();
    } catch {
        return Response.json({ error: "요청 형식이 올바르지 않아요." }, { status: 400 });
    }
    const problem = parseProblem(body.problem);
    if (!problem) return Response.json({ error: "문제 형식이 올바르지 않아요." }, { status: 400 });

    const encoder = new TextEncoder();
    const abort = new AbortController();
    req.signal.addEventListener("abort", () => abort.abort());

    const stream = new ReadableStream<Uint8Array>({
        async start(controller) {
            let closed = false;
            const send = (ev: AnalyzeEvent) => {
                if (!closed) controller.enqueue(encoder.encode(encodeSSE(ev)));
            };
            // 프록시가 연결을 끊지 않게 15초마다 주석 한 줄
            const ping = setInterval(() => {
                if (!closed) controller.enqueue(encoder.encode(": ping\n\n"));
            }, 15_000);
            try {
                const { problem: p, analysis } = await analyzeProblem(
                    problem,
                    (stage, label) => send({ event: "stage", data: { stage, label } }),
                    abort.signal,
                );
                send({ event: "done", data: { problem: p, analysis } });
            } catch (e) {
                if (!abort.signal.aborted) send({ event: "error", data: { message: toUserError(e).message } });
            } finally {
                clearInterval(ping);
                closed = true;
                try {
                    controller.close();
                } catch {
                    /* 이미 닫힘 */
                }
            }
        },
        cancel() {
            abort.abort();
        },
    });

    return new Response(stream, {
        headers: {
            "Content-Type": "text/event-stream; charset=utf-8",
            "Cache-Control": "no-cache, no-transform",
            Connection: "keep-alive",
            "X-Accel-Buffering": "no",
        },
    });
}
