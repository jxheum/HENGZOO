import fs from "node:fs";
import { toUserError } from "@/lib/server/claude";
import { renderPage } from "@/lib/server/books/render";
import { isBookId } from "@/lib/server/books/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Ctx = { params: Promise<{ id: string; n: string }> };

export async function GET(req: Request, ctx: Ctx) {
    const { id, n } = await ctx.params;
    if (!isBookId(id) || !/^\d{1,4}$/.test(n)) return Response.json({ error: "없는 쪽이에요." }, { status: 404 });
    try {
        const file = await renderPage(id, Number(n));
        const st = fs.statSync(file);
        const etag = `"${id}-${n}-${st.size}-${Math.round(st.mtimeMs)}"`;
        const headers = {
            "Content-Type": "image/jpeg",
            // 책 id 마다 PDF 가 바뀌지 않으므로 오래 캐시해도 된다.
            "Cache-Control": "public, max-age=31536000, immutable",
            ETag: etag,
        };
        if (req.headers.get("if-none-match") === etag) return new Response(null, { status: 304, headers });
        return new Response(new Uint8Array(fs.readFileSync(file)), { headers: { ...headers, "Content-Length": String(st.size) } });
    } catch (e) {
        const { message, status } = toUserError(e);
        return Response.json({ error: message }, { status });
    }
}
