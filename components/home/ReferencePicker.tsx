"use client";
import { useEffect, useRef, useState } from "react";
import { LibraryBig, Plus, ChevronDown } from "lucide-react";
import { careerExams, careerSubject, defaultReferences } from "@/lib/career";
import { getBooks, uploadBook, errorText } from "@/lib/client/api";
import type { Book } from "@/lib/types";

export function ReferencePicker({ value, onChange }: { value?: string[]; onChange: (ids: string[]) => void }) {
    const [books, setBooks] = useState<Book[]>([]);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const input = useRef<HTMLInputElement>(null);
    const dialog = useRef<HTMLDialogElement>(null);
    useEffect(() => {
        const ctrl = new AbortController();
        getBooks(ctrl.signal)
            .then((list) => {
                if (!ctrl.signal.aborted) setBooks(list.filter((b) => b.status === "ready"));
            })
            .catch(() => {
                if (!ctrl.signal.aborted) setError("보관함을 불러오지 못했습니다.");
            });
        return () => ctrl.abort();
    }, []);
    const defaults = [...defaultReferences, ...books.filter((b) => careerSubject(b.subject)).map((b) => b.id)];
    const ids = value ?? defaults;
    function toggle(keys: string[], checked: boolean) {
        onChange(checked ? [...new Set([...ids, ...keys])] : ids.filter((id) => !keys.includes(id)));
    }
    const choice = (id: string, title: string) => (
        <label key={id} className="flex cursor-pointer items-center gap-2 py-2 text-sm">
            <input
                type="checkbox"
                className="accent-blue"
                checked={ids.includes(id)}
                onChange={(e) => toggle([id], e.target.checked)}
            />
            {title}
        </label>
    );
    async function add(files: File[]) {
        setBusy(true);
        setError("");
        let next = ids;
        try {
            for (const pdf of files) {
                const b = await uploadBook({ pdf, subject: "성공적인 직업생활" });
                setBooks((list) => [b, ...list.filter((x) => x.id !== b.id)]);
                next = [...new Set([...next, b.id])];
                onChange(next);
            }
        } catch (e) {
            setError(errorText(e, "PDF를 추가하지 못했습니다."));
        } finally {
            setBusy(false);
        }
    }
    const exams = careerExams.map((e) => e.id);
    const count = exams.filter((id) => ids.includes(id)).length;
    return (
        <>
            <button
                type="button"
                className="panel mb-4 flex w-full items-center gap-3 px-5 py-4 text-left"
                onClick={() => dialog.current?.showModal()}
            >
                <LibraryBig className="text-blue" size={20} />
                <strong>출제 참고 자료</strong>
                <span className="ml-auto text-sm text-ink-3">
                    기본 교과서{ids.includes("curriculum") ? " · 교육과정" : ""} · 기출 {count}회 · 추가 PDF{" "}
                    {ids.filter((id) => !defaultReferences.includes(id)).length}개
                </span>
                <ChevronDown size={17} />
            </button>
            <dialog
                ref={dialog}
                onCancel={(e) => {
                    if (busy) e.preventDefault();
                }}
                className="m-auto w-[min(94vw,600px)] rounded-2xl bg-paper p-6 text-ink shadow-xl backdrop:bg-black/40"
            >
                <h2 className="text-xl font-bold">출제 참고 자료</h2>
                <p className="mt-2 text-sm text-ink-3">
                    기본 교과서는 정답 검증에 항상 사용합니다. 선택한 자료에서 관련 내용을 골라 AI에 전달합니다.
                </p>
                <fieldset disabled={busy} className="my-4 max-h-[54vh] overflow-auto pr-2">
                    {choice("curriculum", "2022 개정 교육과정 · 성취기준 19개")}
                    <details className="border-y border-rule py-3">
                        <summary className="cursor-pointer font-bold">기출 {count} / 25회</summary>
                        <label className="mt-3 flex gap-2 text-sm">
                            <input
                                type="checkbox"
                                checked={count === exams.length}
                                onChange={(e) => toggle(exams, e.target.checked)}
                            />
                            기출 전체 선택
                        </label>
                        <div className="grid sm:grid-cols-2">
                            {careerExams.map((e) =>
                                choice(e.id, e.title + (e.id === "2610_고2" ? " · 개정 25문항" : "")),
                            )}
                        </div>
                    </details>
                    <div className="toolbar my-3">
                        <strong>PDF 보관함</strong>
                        <button className="control" onClick={() => input.current?.click()}>
                            <Plus size={15} />
                            PDF 추가
                        </button>
                    </div>
                    <input
                        ref={input}
                        hidden
                        type="file"
                        multiple
                        accept="application/pdf"
                        onChange={(e) => {
                            void add(Array.from(e.target.files ?? []));
                            e.target.value = "";
                        }}
                    />
                    <p className="text-sm text-ink-3">
                        성직 자료는 기본으로 선택됩니다. 다른 과목의 PDF는 직접 선택하세요. 스캔본은 최대 8쪽을
                        골라 AI로 읽습니다.
                    </p>
                    {books.map((b) => choice(b.id, b.title + " · " + b.subject))}
                </fieldset>
                {busy && <p role="status">PDF를 보관함에 추가하고 있습니다…</p>}
                {error && <p role="alert">{error}</p>}
                <div className="toolbar">
                    <button disabled={busy} className="control" onClick={() => onChange(defaults)}>
                        기본값 복원
                    </button>
                    <button disabled={busy} className="control primary" onClick={() => dialog.current?.close()}>
                        선택 완료
                    </button>
                </div>
            </dialog>
        </>
    );
}
