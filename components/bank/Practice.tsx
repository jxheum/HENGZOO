"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Plus, X, Trash2 } from "lucide-react";
import { getBankQuestions } from "@/lib/client/api";
import { useStartBatch } from "@/lib/client/batches";
import {
    useProblems,
    useSets,
    useFolders,
    useBank,
    useBankMeta,
    savePractice,
    forgetPractice,
} from "@/lib/client/storage";
import { snippet } from "@/lib/client/format";
import { MAX_COUNT } from "@/lib/generation";
import type { Problem } from "@/lib/types";

export function Practice() {
    const { items } = useProblems();
    const bank = useBank();
    const meta = useBankMeta();
    const sets = useSets().sets.filter((s) => s.practice);
    const { names, locations } = useFolders();
    const [picked, pick] = useState<string[]>([]);
    const [folder, setFolder] = useState("");
    const [title, setTitle] = useState("");
    const [query, setQuery] = useState("");
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const dialog = useRef<HTMLDialogElement>(null);
    const router = useRouter();
    const start = useStartBatch();
    const candidates = items.map((item) => ({
        key: "p:" + item.id,
        title: snippet(item.problem.stem, 120),
        subject: item.meta?.subject ?? "성공적인 직업생활",
    }));
    const seen = new Set<string>();
    for (const set of bank.sets)
        for (const id of set.questionIds) {
            if (seen.has(id)) continue;
            seen.add(id);
            const q = meta[set.id]?.[id];
            candidates.push({ key: "b:" + id, title: q?.stem ?? set.fromLabel, subject: q?.examTitle ?? "기출" });
        }
    async function create(variant: boolean) {
        setBusy(true);
        setError("");
        try {
            const ids = picked.filter((k) => k.startsWith("b:")).map((k) => k.slice(2));
            const { questions } = await getBankQuestions(ids);
            const exams: Record<string, Problem> = {};
            for (const q of questions) exams["b:" + q.id] = q.revised ?? q.original;
            const name = title.trim() || "나의 시험지 " + (sets.length + 1);
            const refs = picked.map((key) => {
                const item = items.find((i) => "p:" + i.id === key);
                const reference = item?.problem ?? exams[key];
                if (!reference) throw new Error("문항을 찾지 못했어요. 다시 선택해 주세요.");
                return { title: item?.meta?.subject ?? "기출 변형", reference, meta: item?.meta };
            });
            dialog.current?.close();
            if (variant) start({ title: name + " · 변형", items: refs });
            else
                router.push(
                    "/results/" +
                        savePractice(
                            name,
                            picked.map((k) => (k.startsWith("p:") ? k.slice(2) : k)),
                            exams,
                        ),
                );
        } catch (e) {
            setError(e instanceof Error ? e.message : "문제 불러오기에 실패했어요.");
        } finally {
            setBusy(false);
        }
    }
    return (
        <section>
            <div className="toolbar">
                <h2 className="text-lg font-bold">나의 시험지</h2>
                <button className="control primary" onClick={() => dialog.current?.showModal()}>
                    <Plus size={16} />
                    문제은행에서 문제 만들기
                </button>
            </div>
            {!sets.length && (
                <p className="mt-4 text-ink-3">
                    문제은행에서 문항을 선택해 시험지를 구성하거나 AI로 변형 문제를 만들 수 있어요.
                </p>
            )}
            {sets.map((s) => (
                <div key={s.id} className="panel toolbar mt-3 p-4">
                    <Link className="flex-1" href={"/results/" + s.id}>
                        {s.bookTitle} · {s.problemIds.length}문항
                    </Link>
                    <button
                        aria-label="시험지 삭제"
                        onClick={() => {
                            if (confirm("시험지만 삭제할까요? 원문은 문제은행에 남아요.")) forgetPractice(s.id);
                        }}
                    >
                        <Trash2 size={17} />
                    </button>
                </div>
            ))}
            <dialog className="study-dialog" ref={dialog}>
                <div className="toolbar mb-4">
                    <b>
                        문제은행에서 선택 · {picked.length}/{MAX_COUNT}
                    </b>
                    <button aria-label="닫기" onClick={() => dialog.current?.close()}>
                        <X />
                    </button>
                </div>
                <input
                    className="control mb-3 w-full"
                    maxLength={60}
                    placeholder="시험지 이름"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                />
                <div className="toolbar">
                    <input
                        className="control min-w-0 flex-1"
                        type="search"
                        placeholder="과목 또는 문제 검색"
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                    />
                    <select
                        className="control"
                        aria-label="폴더"
                        value={folder}
                        onChange={(e) => setFolder(e.target.value)}
                    >
                        <option value="">전체 폴더</option>
                        {Object.entries(names).map(([id, n]) => (
                            <option key={id} value={id}>
                                {n}
                            </option>
                        ))}
                    </select>
                </div>
                <div className="my-4 max-h-[40vh] overflow-auto">
                    {!candidates.length && <p className="p-4">먼저 문제를 만들거나 기출을 받아 주세요.</p>}
                    {candidates
                        .filter(
                            (c) =>
                                (!folder || locations[c.key] === folder) &&
                                (c.subject + c.title).toLowerCase().includes(query.trim().toLowerCase()),
                        )
                        .map((c) => (
                            <label
                                key={c.key}
                                className="flex cursor-pointer items-center gap-3 border-b border-rule py-3"
                            >
                                <input
                                    className="shrink-0"
                                    type="checkbox"
                                    checked={picked.includes(c.key)}
                                    disabled={!picked.includes(c.key) && picked.length >= MAX_COUNT}
                                    onChange={(e) =>
                                        pick(
                                            e.target.checked
                                                ? [...picked, c.key]
                                                : picked.filter((k) => k !== c.key),
                                        )
                                    }
                                />
                                <span>
                                    <small className="block text-ink-3">
                                        {picked.includes(c.key) ? picked.indexOf(c.key) + 1 + "번 · " : ""}
                                        {c.subject}
                                    </small>
                                    {c.title}
                                </span>
                            </label>
                        ))}
                </div>
                <div className="toolbar">
                    <button className="control" disabled={!picked.length || busy} onClick={() => create(false)}>
                        선택한 원문으로 시험지 만들기
                    </button>
                    <button
                        className="control primary"
                        disabled={!picked.length || busy}
                        onClick={() => create(true)}
                    >
                        AI 변형 문제 만들기
                    </button>
                </div>
                <p role="alert" className="text-red">
                    {error}
                </p>
            </dialog>
        </section>
    );
}
