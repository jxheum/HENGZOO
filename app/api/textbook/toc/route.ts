import { getToc } from "@/lib/server/data";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
    return Response.json({ units: getToc() });
}
