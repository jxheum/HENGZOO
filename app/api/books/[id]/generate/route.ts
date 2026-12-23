import { generationResponse } from "@/lib/server/generation";
import type { BookGenerateRequest } from "@/lib/types";
import { jsonError } from "@/lib/server/claude";
import { generateBookSet, NOTE_MAX_BYTES, NOTE_MAX_COUNT, type NoteImage } from "@/lib/server/books/generate";
import { isBookId } from "@/lib/server/books/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

type Ctx = { params: Promise<{ id: string }> };

const NOTE_TYPES = /^image\/(jpeg|png|webp|heic|heif)$/i;

export async function POST(req: Request, ctx: Ctx) {
    const { id } = await ctx.params;
    if (!isBookId(id)) return Response.json({ error: "그 교과서를 찾지 못했어요." }, { status: 404 });
    let form: FormData;
    try {
        form = await req.formData();
    } catch {
        return Response.json({ error: "요청 형식이 올바르지 않아요." }, { status: 400 });
    }
    let body: BookGenerateRequest;
    try {
        const raw = form.get("json");
        body = JSON.parse(typeof raw === "string" ? raw : "{}");
        if (!body || typeof body !== "object") throw new Error();
    } catch {
        return Response.json({ error: "문제 만들기 옵션을 읽지 못했어요." }, { status: 400 });
    }
    const files = form.getAll("notes").filter((v): v is File => v instanceof File && v.size > 0);
    if (files.length > NOTE_MAX_COUNT) return Response.json({ error: `필기 사진은 ${NOTE_MAX_COUNT}장까지 올릴 수 있어요.` }, { status: 400 });
    const notes: NoteImage[] = [];
    for (const f of files) {
        if (f.size > NOTE_MAX_BYTES) return Response.json({ error: `필기 사진 "${f.name}" 이(가) 너무 커요. 한 장에 8MB까지 올릴 수 있어요.` }, { status: 413 });
        if (f.type && !NOTE_TYPES.test(f.type) && !/\.(jpe?g|png|webp|hei[cf])$/i.test(f.name)) {
            return Response.json({ error: `"${f.name}": JPG·PNG·WEBP·HEIC 사진만 올릴 수 있어요.` }, { status: 400 });
        }
        notes.push({ buf: Buffer.from(await f.arrayBuffer()), mime: f.type, name: f.name });
    }
    const req2: BookGenerateRequest = {
        count: Number(body.count),
        ...(Array.isArray(body.unitIds) ? { unitIds: body.unitIds.filter((x): x is string => typeof x === "string").slice(0, 50) } : {}),
        ...(Array.isArray(body.pageRange) && body.pageRange.length === 2 ? { pageRange: [Number(body.pageRange[0]), Number(body.pageRange[1])] as [number, number] } : {}),
        ...(body.difficulty != null ? { difficulty: Number(body.difficulty) as BookGenerateRequest["difficulty"] } : {}),
        ...(typeof body.emphasis === "string" ? { emphasis: body.emphasis } : {}),
    };
    try {
        if (req.headers.get("accept") === "text/event-stream") {
            return generationResponse(req, async (emit, signal) => {
                emit({event:"stage", data:{index:-1,label:"교과서와 필기 읽는 중"}});
                await generateBookSet(id, req2, notes, signal, emit);
            });
        }
        return Response.json(await generateBookSet(id, req2, notes, req.signal));
    } catch (e) {
        return jsonError(e);
    }
}
