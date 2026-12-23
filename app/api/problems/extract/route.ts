import { jsonError } from "@/lib/server/claude";
import { isBookId } from "@/lib/server/books/store";
import { EXTRACT_MAX_BYTES, extractProblem } from "@/lib/server/extract";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

export async function POST(req: Request) {
    let form: FormData;
    try {
        form = await req.formData();
    } catch {
        return Response.json({ error: "사진을 받지 못했어요. 다시 올려 주세요." }, { status: 400 });
    }
    const file = form.get("image");
    if (!(file instanceof File) || file.size === 0) {
        return Response.json({ error: "문제 사진을 한 장 올려 주세요." }, { status: 400 });
    }
    if (file.size > EXTRACT_MAX_BYTES) {
        return Response.json({ error: "사진 용량이 너무 커요. 25MB 이하로 올려 주세요." }, { status: 413 });
    }
    try {
        const buf = Buffer.from(await file.arrayBuffer());
        const rawBookId = form.get("bookId");
        const bookId = typeof rawBookId === "string" && rawBookId.trim() ? rawBookId.trim() : undefined;
        if (bookId && !isBookId(bookId)) return Response.json({ error: "교과서 정보가 올바르지 않아요." }, { status: 400 });
        const problem = await extractProblem(buf, file.type, file.name, { bookId });
        return Response.json({ problem });
    } catch (e) {
        return jsonError(e);
    }
}
