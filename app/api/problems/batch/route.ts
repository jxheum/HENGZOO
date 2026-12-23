import { z } from "zod";
import { MAX_COUNT } from "@/lib/generation";
import { prepareReferences } from "@/lib/server/career";
import { CareerSet } from "@/lib/server/career-set";
import { getToc } from "@/lib/server/data";
import { generateProblem } from "@/lib/server/generate";
import { extractProblem, EXTRACT_MAX_BYTES } from "@/lib/server/extract";
import { generationResponse, parallelQuestions } from "@/lib/server/generation";
import { parseProblem } from "@/lib/server/problem";
import { formatProblem } from "@/lib/server/context";
import { generateBookSet } from "@/lib/server/books/generate";
import { UserError } from "@/lib/server/claude";

export const maxDuration = 600;
const spec = z
    .array(
        z.object({
            unitId: z.string().max(80).optional(),
            reference: z.unknown().optional(),
        }),
    )
    .min(1)
    .max(MAX_COUNT);

export async function POST(req: Request) {
    const form = await req.formData().catch(() => null);
    let raw: unknown;
    try {
        raw = JSON.parse(String(form?.get("items")));
    } catch {
        return Response.json({ error: "출제 요청을 읽지 못했어요." }, { status: 400 });
    }
    const items = spec.safeParse(raw);
    const photo = form?.get("image");
    if (!items.success || (photo != null && (!(photo instanceof File) || photo.size > EXTRACT_MAX_BYTES))) {
        return Response.json({ error: "문제 수와 사진 용량을 확인해 주세요." }, { status: 400 });
    }
    return generationResponse(req, async (emit, signal) => {
        if (photo) emit({ event: "stage", data: { index: -1, label: "사진에서 원문 읽는 중" } });
        const source = photo
            ? await extractProblem(Buffer.from(await photo.arrayBuffer()), photo.type, photo.name, { signal })
            : null;
        emit({ event: "stage", data: { index: -1, label: "출제 대기 중" } });
        const ids = form?.has("references") ? form.getAll("references").map(String).filter(Boolean) : undefined;
        let prepared: ReturnType<typeof prepareReferences> | undefined;
        // Mixed practice sets can include electives, which have their own difficulty settings.
        const set = new CareerSet();
        let careerCount = 0;
        const plan = items.data.map(item => {
            const reference = source ?? (item.reference ? parseProblem(item.reference) : undefined);
            const src = reference?.source;
            const bookId = src && src.type !== "kice" ? src.bookId : undefined;
            const unitId = reference === undefined ? set.chooseUnit(getToc(), item.unitId) : item.unitId;
            return { unitId, reference, bookId, careerIndex: reference === null || bookId ? undefined : careerCount++ };
        });
        await parallelQuestions(
            items.data.length,
            async (index, progress) => {
                const { unitId, reference, bookId, careerIndex } = plan[index];
                if (reference === null) throw new UserError("참고 문항을 읽을 수 없어요.");
                const src = reference?.source;
                if (reference && src && bookId) {
                    progress.stage("선택과목 변형 문항 작성 중");
                    const { problems } = await generateBookSet(
                        bookId,
                        {
                            count: 1,
                            unitIds: src.type === "generated" && src.unitId ? [src.unitId] : undefined,
                            emphasis:
                                "다음 문항의 핵심 개념은 유지하고 상황과 선지를 바꿔 새로 출제한다.\n" +
                                formatProblem(reference),
                        },
                        [],
                        signal,
                        (ev) => {
                            if (ev.event === "draft") emit({ event: "draft", data: { ...ev.data, index } });
                        },
                        index,
                    );
                    return problems[0];
                }
                prepared ??= prepareReferences(ids, signal);
                return generateProblem({
                    references: await prepared,
                    unitId,
                    set,
                    reference,
                    index,
                    careerIndex: careerCount === 1 ? undefined : careerIndex,
                    progress,
                    signal,
                });
            },
            signal,
            emit,
        );
    });
}
