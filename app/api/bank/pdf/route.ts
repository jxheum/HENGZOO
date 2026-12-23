import { getQuestionsByIds } from "@/lib/server/bank";
import { buildBankPdf } from "@/lib/server/pdf/build";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: Request) {
    let body: { ids?: unknown; variant?: unknown };
    try {
        body = await req.json();
    } catch {
        return Response.json({ error: "요청 형식이 올바르지 않아요." }, { status: 400 });
    }
    const ids = Array.isArray(body.ids) ? body.ids.filter((x): x is string => typeof x === "string").slice(0, 100) : [];
    const variant = body.variant === "revised" ? "revised" : body.variant === "original" ? "original" : null;
    if (!variant) return Response.json({ error: "원본(original)과 수정본(revised) 중 하나를 골라 주세요." }, { status: 400 });
    if (!ids.length) return Response.json({ error: "받을 문항을 하나 이상 골라 주세요." }, { status: 400 });
    const { questions } = getQuestionsByIds(ids);
    if (!questions.length) return Response.json({ error: "고른 문항을 찾지 못했어요." }, { status: 404 });
    try {
        const bytes = await buildBankPdf(questions, variant);
        const name = `question-bank-zoo-${variant === "original" ? "original" : "revised"}-${questions.length}.pdf`;
        const kname = `문제은행.ZOO_기출_${variant === "original" ? "원본" : "수정본"}_${questions.length}문항.pdf`;
        return new Response(Buffer.from(bytes), {
            headers: {
                "Content-Type": "application/pdf",
                "Content-Disposition": `attachment; filename="${name}"; filename*=UTF-8''${encodeURIComponent(kname)}`,
                "Cache-Control": "no-store",
            },
        });
    } catch (e) {
        console.error("[pdf] 만들기 실패", e);
        return Response.json({ error: "PDF를 만들지 못했어요. 잠시 뒤에 다시 시도해 주세요." }, { status: 500 });
    }
}
