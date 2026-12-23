import { jsonError } from "@/lib/server/claude";
import { createBook } from "@/lib/server/books/create";
import { BOOK_MAX_BYTES, listBooks } from "@/lib/server/books/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function GET() {
    return Response.json({ books: listBooks() });
}

export async function POST(req: Request) {
    const len = Number(req.headers.get("content-length") ?? 0);
    if (len > BOOK_MAX_BYTES + 1024 * 1024) return Response.json({ error: "PDF가 너무 커요. 300MB 이하로 올려 주세요." }, { status: 413 });
    let form: FormData;
    try {
        form = await req.formData();
    } catch {
        return Response.json({ error: "파일을 받지 못했어요. 다시 올려 주세요." }, { status: 400 });
    }
    const pdf = form.get("pdf");
    const subject = form.get("subject");
    const title = form.get("title");
    if (!(pdf instanceof File) || pdf.size === 0) return Response.json({ error: "교과서 PDF를 올려 주세요." }, { status: 400 });
    if (pdf.size > BOOK_MAX_BYTES) return Response.json({ error: "PDF가 너무 커요. 300MB 이하로 올려 주세요." }, { status: 413 });
    if (typeof subject !== "string" || !subject.trim()) return Response.json({ error: "과목을 골라 주세요." }, { status: 400 });
    try {
        const book = await createBook({
            pdf: Buffer.from(await pdf.arrayBuffer()),
            fileName: pdf.name,
            subject,
            title: typeof title === "string" ? title : undefined,
        });
        return Response.json({ book });
    } catch (e) {
        return jsonError(e);
    }
}
