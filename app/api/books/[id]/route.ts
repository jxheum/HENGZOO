import { deleteBook, getBook, isBookId } from "@/lib/server/books/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: Request, ctx: Ctx) {
    const { id } = await ctx.params;
    const book = isBookId(id) ? getBook(id) : null;
    if (!book) return Response.json({ error: "그 교과서를 찾지 못했어요." }, { status: 404 });
    return Response.json({ book });
}

export async function DELETE(_req: Request, ctx: Ctx) {
    const { id } = await ctx.params;
    if (!isBookId(id) || !deleteBook(id)) return Response.json({ error: "그 교과서를 찾지 못했어요." }, { status: 404 });
    return Response.json({ ok: true });
}
