import { findSimilar } from "@/lib/server/bank";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
    let body: { clusterIds?: unknown; difficulty?: unknown; excludeIds?: unknown };
    try {
        body = await req.json();
    } catch {
        return Response.json({ error: "요청 형식이 올바르지 않아요." }, { status: 400 });
    }
    const strs = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, 50) : []);
    const difficulty = typeof body.difficulty === "number" ? body.difficulty : Number(body.difficulty);
    return Response.json(
        findSimilar({
            clusterIds: strs(body.clusterIds),
            difficulty: Number.isFinite(difficulty) ? difficulty : 3,
            excludeIds: strs(body.excludeIds),
        }),
    );
}
