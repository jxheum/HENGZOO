import { z } from "zod";
import { MAX_COUNT } from "@/lib/generation";
import { localRequest } from "@/lib/server/chatgpt";
import { structured, toUserError } from "@/lib/server/claude";
import { examDocx, examPdf } from "@/lib/server/exam";
import { ProblemIn } from "@/lib/server/problem";

export const maxDuration = 180;
const phrase = z.string().trim().min(10).max(18).regex(/^[가-힣]+(?: [가-힣]+)+$/);
const input = z.object({
    problems: z.array(ProblemIn.pick({stem:true, materials:true, choices:true, points:true})).min(1).max(MAX_COUNT),
    format: z.enum(["docx","pdf"]),
    phrase: phrase.optional(),
});

async function handwriting(signal: AbortSignal) {
    try {
        const { output } = await structured({
            task: "handwriting",
            label: "handwriting",
            system: "수능 필적 확인란에 어울리는 짧고 서정적인 한국어 문장을 직접 창작한다. 기존 문학 작품과 기출 문구를 인용하지 않는다.",
            content: [{ type:"text", text:"자연의 한 장면에 희망을 담아 한글과 띄어쓰기만으로 공백 포함 12~16자의 한 문장을 써라. 문장 부호는 생략한다." }],
            schema: z.object({phrase:z.string()}),
            effort: "low",
            maxTokens: 1500,
            signal,
        });
        return phrase.parse(output.phrase);
    } catch {
        signal.throwIfAborted();
        return undefined;
    }
}

export async function POST(req: Request) {
    if (!localRequest(req.headers, true)) return Response.json({error:"이 PC에서 열어 주세요."}, {status:403});
    const parsed = input.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return Response.json({error:`시험지 문항과 개수(1~${MAX_COUNT}개)를 확인해 주세요.`}, {status:400});
    const { problems, format } = parsed.data;
    try {
        const generated = parsed.data.phrase ?? await handwriting(req.signal);
        const text = generated ?? "햇살이 고요한 숲길을 비춘다";
        const doc = await examDocx(problems, text);
        const bytes = format === "pdf" ? await examPdf(doc) : doc;
        return new Response(new Uint8Array(bytes), {headers:{
            "Content-Type":format === "pdf" ? "application/pdf" : "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            "Content-Disposition":`attachment; filename="exam.${format}"`,
            "Cache-Control":"no-store",
            "X-Exam-Phrase":encodeURIComponent(text),
            "X-Exam-Fallback":generated ? "0" : "1",
        }});
    } catch (e) {
        const {message,status} = toUserError(e);
        return Response.json({error:message},{status});
    }
}
