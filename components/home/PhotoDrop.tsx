"use client";

import { Stepper } from "@/components/ui/Stepper";
import { useStartBatch } from "@/lib/client/batches";
import { MAX_COUNT } from "@/lib/generation";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { errorText, extractProblem, isAbort } from "@/lib/client/api";
import { photoProblem, shrinkPhoto } from "@/lib/client/image";
import { putCurrentProblem, type ProblemMeta } from "@/lib/client/storage";
import { Button } from "@/components/ui/Button";
import { IconCamera, IconImage } from "@/components/ui/icons";

/**
 * 문제 사진 넣기: 파일 고르기, 끌어다 놓기(창 어디든), 붙여넣기, 휴대폰 촬영.
 * 사진에서 문제를 읽어 오면 분석 화면으로 넘어간다.
 */
export function PhotoDrop({
    references,
    bookId,
    meta,
    scope = "window",
    compact,
}: {
    /** 선택과목: 이 교과서를 근거로 분석한다. */
    references?:string[];
    bookId?: string;
    meta?: ProblemMeta;
    /** window: 창 어디에 놓아도, 붙여넣어도 받는다. self: 이 상자에 놓은 것만 받는다(다른 놓는 곳과 같이 쓸 때). */
    scope?: "window" | "self";
    /** 좁은 자리용: 낮은 상자. */
    compact?: boolean;
} = {}) {
    const router = useRouter();
    const start = useStartBatch();
    const [photo, setPhoto] = useState<Blob | null>(null);
    const [count, setCount] = useState(1);
    const fileRef = useRef<HTMLInputElement>(null);
    const cameraRef = useRef<HTMLInputElement>(null);
    const abortRef = useRef<AbortController | null>(null);
    const [preview, setPreview] = useState<string | null>(null);
    useEffect(
        () => () => {
            if (preview) URL.revokeObjectURL(preview);
        },
        [preview],
    );
    const [reading, setReading] = useState(false);
    const [dragging, setDragging] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const read = useCallback(
        async (file: Blob, analyze = false) => {
            const problem = photoProblem(file);
            if (problem) {
                setError(problem);
                return;
            }
            abortRef.current?.abort();
            const ctrl = new AbortController();
            abortRef.current = ctrl;
            setError(null);
            setReading(!!bookId || analyze);
            const url = URL.createObjectURL(file);
            setPreview((old) => {
                if (old) URL.revokeObjectURL(old);
                return url;
            });
            if (!bookId && !analyze) {
                setPhoto(file);
                return;
            }
            try {
                const small = await shrinkPhoto(file);
                const extracted = await extractProblem(small, ctrl.signal, bookId);
                putCurrentProblem(extracted, null, bookId ? meta : undefined);
                router.push("/analyze");
            } catch (err) {
                if (isAbort(err)) return;
                setError(errorText(err, "사진에서 문제를 읽지 못했어요. 다시 올려 주세요."));
                setReading(false);
            }
        },
        [router, bookId, meta],
    );

    // 붙여넣기, 창 어디에나 끌어다 놓기
    useEffect(() => {
        if (scope !== "window") return;
        let depth = 0;
        const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes("Files");
        const onPaste = (e: ClipboardEvent) => {
            const file = Array.from(e.clipboardData?.files ?? []).find((f) => f.type.startsWith("image/"));
            if (file) {
                e.preventDefault();
                void read(file);
            }
        };
        const onEnter = (e: DragEvent) => {
            if (!hasFiles(e)) return;
            depth += 1;
            setDragging(true);
        };
        const onOver = (e: DragEvent) => {
            if (hasFiles(e)) e.preventDefault();
        };
        const onLeave = (e: DragEvent) => {
            if (!hasFiles(e)) return;
            depth = Math.max(0, depth - 1);
            if (depth === 0) setDragging(false);
        };
        const onDrop = (e: DragEvent) => {
            if (!hasFiles(e)) return;
            e.preventDefault();
            depth = 0;
            setDragging(false);
            const file = e.dataTransfer?.files[0];
            if (file) void read(file);
        };
        window.addEventListener("paste", onPaste);
        window.addEventListener("dragenter", onEnter);
        window.addEventListener("dragover", onOver);
        window.addEventListener("dragleave", onLeave);
        window.addEventListener("drop", onDrop);
        return () => {
            window.removeEventListener("paste", onPaste);
            window.removeEventListener("dragenter", onEnter);
            window.removeEventListener("dragover", onOver);
            window.removeEventListener("dragleave", onLeave);
            window.removeEventListener("drop", onDrop);
        };
    }, [read, scope]);

    useEffect(
        () => () => {
            abortRef.current?.abort();
        },
        [],
    );

    function onPick(e: React.ChangeEvent<HTMLInputElement>) {
        const file = e.target.files?.[0];
        e.target.value = "";
        if (file) void read(file);
    }

    function cancel() {
        abortRef.current?.abort();
        setReading(false);
        setPhoto(null);
        setPreview((old) => {
            if (old) URL.revokeObjectURL(old);
            return null;
        });
    }

    return (
        <div>
            <div
                onDragOver={
                    scope === "self"
                        ? (e) => {
                              e.preventDefault();
                              setDragging(true);
                          }
                        : undefined
                }
                onDragLeave={scope === "self" ? () => setDragging(false) : undefined}
                onDrop={
                    scope === "self"
                        ? (e) => {
                              e.preventDefault();
                              setDragging(false);
                              const file = e.dataTransfer.files[0];
                              if (file) void read(file);
                          }
                        : undefined
                }
                className={cn(
                    "relative grid place-items-center rounded-xl border-2 border-dashed px-5 text-center transition-colors",
                    compact ? "min-h-[132px] py-5" : "min-h-[220px] py-7",
                    dragging ? "border-blue bg-blue-soft" : "border-rule-2 bg-wash",
                    reading && "border-transparent bg-blue-wash",
                )}
            >
                {reading ? (
                    <div className="w-full max-w-[320px]" role="status" aria-live="polite">
                        {preview && (
                            // 방금 고른 사진의 미리보기 (blob 주소)
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                                src={preview}
                                alt="올린 사진"
                                className="mx-auto mb-4 block max-h-[140px] max-w-full rounded-md object-contain shadow-card"
                            />
                        )}
                        <p className="text-[16px] font-bold">문제를 읽고 있어요</p>
                        <div className="sweep mx-auto mt-3 h-1 w-full max-w-[220px] rounded-full" />
                        <Button variant="quiet" size="sm" className="mt-3" onClick={cancel}>
                            취소
                        </Button>
                    </div>
                ) : photo && preview ? (
                    <div>
                        <img src={preview} className="mx-auto mb-3 max-h-40" alt="출제 참고 사진" />
                        <button type="button" className="text-blue" onClick={cancel}>
                            사진 지우기
                        </button>
                    </div>
                ) : dragging ? (
                    <p className="text-[18px] font-bold text-blue-strong">여기에 놓아 주세요</p>
                ) : (
                    <div>
                        {!compact && (
                            <span
                                aria-hidden
                                className="mx-auto mb-4 grid size-14 place-items-center rounded-full bg-blue-soft text-blue"
                            >
                                <IconImage size={26} />
                            </span>
                        )}
                        <div className="flex flex-wrap justify-center gap-2">
                            <Button
                                size={compact ? "md" : "lg"}
                                variant={compact ? "soft" : "solid"}
                                onClick={() => fileRef.current?.click()}
                            >
                                사진 고르기
                            </Button>
                            <Button
                                size={compact ? "md" : "lg"}
                                variant="soft"
                                className="[@media(pointer:fine)]:hidden"
                                onClick={() => cameraRef.current?.click()}
                            >
                                <IconCamera size={18} />
                                촬영
                            </Button>
                        </div>
                    </div>
                )}
            </div>

            {!bookId && (
                <div className="mt-4 grid gap-3">
                    <Stepper
                        min={1}
                        max={MAX_COUNT}
                        value={count}
                        label="사진 기반 문항 수"
                        unit="문제"
                        onChange={setCount}
                    />
                    <Button
                        size="lg"
                        disabled={!photo || reading}
                        onClick={() => {
                            if (photo)
                                start({
                                    title: "사진 기반 변형 문제",
                                    photo,references,
                                    items: Array.from({ length: count }, () => ({ title: "사진 기반 변형 문제" })),
                                });
                        }}
                    >
                        문제 만들기 · 총 {count}문항
                    </Button>
                    {photo && (
                        <Button variant="soft" disabled={reading} onClick={() => read(photo, true)}>
                            사진 원문만 분석하기
                        </Button>
                    )}
                </div>
            )}
            <input
                ref={fileRef}
                type="file"
                accept="image/*"
                onChange={onPick}
                className="sr-only"
                tabIndex={-1}
                aria-label="문제 사진 파일"
            />
            <input
                ref={cameraRef}
                type="file"
                accept="image/*"
                capture="environment"
                onChange={onPick}
                className="sr-only"
                tabIndex={-1}
                aria-label="문제 촬영"
            />

            {error && (
                <p
                    role="alert"
                    className="mt-3 rounded-md bg-red-soft px-3.5 py-2.5 text-[14px] font-medium text-red"
                >
                    {error}
                </p>
            )}
        </div>
    );
}
