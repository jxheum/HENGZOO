import { getQuestionsByIds } from "@/lib/server/bank";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
    const raw = new URL(req.url).searchParams.get("ids") ?? "";
    const ids = raw
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 200);
    return Response.json(getQuestionsByIds(ids));
}
