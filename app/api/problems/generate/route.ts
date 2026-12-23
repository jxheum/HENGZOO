import { jsonError } from "@/lib/server/claude";
import { generateProblem } from "@/lib/server/generate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 180;

export async function POST(req: Request) {
    let body: { unitId?: unknown; hint?: unknown } = {};
    try {
        const text = await req.text();
        if (text.trim()) body = JSON.parse(text);
    } catch {
        return Response.json({ error: "요청 형식이 올바르지 않아요." }, { status: 400 });
    }
    try {
        const problem = await generateProblem({
            unitId: typeof body.unitId === "string" && body.unitId.trim() ? body.unitId.trim() : undefined,
            hint: typeof body.hint === "string" ? body.hint : undefined,
        });
        return Response.json({ problem });
    } catch (e) {
        return jsonError(e);
    }
}
