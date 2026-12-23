"use client";

import {LibraryTabs} from "@/components/bank/LibraryTabs";
import Link from "next/link";
import { useRef, useState } from "react";
import { Camera, FileText, Folder, FolderPlus, PenLine, Search, Star, Trash2, X, BookOpen } from "lucide-react";
import { AppHeader } from "@/components/layout/AppHeader";
import { ProblemSheet } from "@/components/problem/ProblemSheet";
import {
    moveQuestions,
    nameFolder,
    removeFolder,
    setCurrentProblem,
    toggleStar,
    useBank,
    useBankMeta,
    useFolders,
    useProblems,
    useSets,
} from "@/lib/client/storage";
import { snippet } from "@/lib/client/format";
import type { Problem } from "@/lib/types";

interface Row {
    key: string;
    kind: string;
    title: string;
    detail: string;
    at: string;
    href: string;
    problem?: Problem;
    analyzed?: boolean;
}

function useRows() {
    const { items } = useProblems();
    const sets = useSets().sets.filter(s=>!s.practice);
    const ranges = new Map(sets.flatMap((s) => s.problemIds.map((id) => [id, s.rangeLabel] as const)));
    const bank = useBank();
    const meta = useBankMeta();
    const rows: Row[] = items.map(({ problem, meta, id, createdAt, analysis }) => ({
        key: "p:" + id,
        problem,
        analyzed: !!analysis,
        at: createdAt,
        href: "/analyze",
        kind: problem.source.type === "upload" ? "사진" : "제작",
        title: snippet(problem.stem, 180),
        detail: [meta?.subject || "성공적인 직업생활", meta?.bookTitle, ranges.get(id)]
            .filter(Boolean)
            .join(" · "),
    }));
    const seen = new Set<string>();
    for (const set of bank.sets)
        for (const id of set.questionIds) {
            if (seen.has(id)) continue;
            seen.add(id);
            const q = meta[set.id]?.[id];
            rows.push({
                key: "b:" + id,
                at: set.createdAt,
                kind: "기출",
                title: q?.stem || set.fromLabel,
                detail: q ? q.examTitle + " · " + q.number + "번" : id,
                href: "/analyze?bank=" + encodeURIComponent(id) + "&set=" + encodeURIComponent(set.id),
            });
        }
    return rows.sort((a, b) => b.at.localeCompare(a.at));
}

export default function History() {
    const rows = useRows();
    const { names, locations, stars } = useFolders();
    const [filter, setFilter] = useState("");
    const [kind, setKind] = useState("");
    const [term, setTerm] = useState("");
    const [oldest, setOldest] = useState(false);
    const [checked, setChecked] = useState<string[]>([]);
    const [view, setView] = useState<Row>();
    const preview = useRef<HTMLDialogElement>(null);
    const editor = useRef<HTMLDialogElement>(null);
    const [editing, setEditing] = useState("");
    const [name, setName] = useState("");
    const [error, setError] = useState("");
    const visible = rows.filter(
        (row) =>
            (!filter ||
                (filter === "star"
                    ? stars[row.key]
                    : filter === "none"
                      ? !locations[row.key]
                      : locations[row.key] === filter)) &&
            (!kind || row.kind === kind) &&
            [
                row.title,
                row.detail,
                row.problem?.stem,
                names[locations[row.key]],
                ...(row.problem?.choices.map((c) => c.text) ?? []),
            ]
                .join(" ")
                .toLowerCase()
                .includes(term.trim().toLowerCase()),
    );
    if (oldest) visible.reverse();
    const selected = visible.filter((row) => checked.includes(row.key)).map((row) => row.key);
    const folders = Object.entries(names);
    function edit(id = "") {
        setEditing(id);
        setName(names[id] || "");
        setError("");
        editor.current?.showModal();
    }
    function move(folder: string) {
        moveQuestions(selected, folder);
        setChecked([]);
    }
    return (
        <>
            <AppHeader current="history" />
            <main className="desk-main">
                <LibraryTabs tab="history"/>
                <div className="toolbar">
                    <h2 className="text-lg font-bold">문제은행 · {rows.length}문항</h2>
                    <button className="control primary" onClick={() => edit()}>
                        <FolderPlus size={17} />새 폴더
                    </button>
                </div>
                <div className="folder-strip">
                    {[["", "전체"], ["star", "즐겨찾기"], ["none", "미분류"], ...folders].map(([id, label]) => (
                        <button
                            key={id}
                            aria-pressed={filter === id}
                            onClick={() => {
                                setFilter(id);
                                setChecked([]);
                            }}
                        >
                            {id === "star" ? <Star size={15} /> : id && <Folder size={16} />}
                            {label}
                        </button>
                    ))}
                </div>
                {names[filter] && (
                    <div className="flex items-center gap-4 pb-4 text-sm text-ink-3">
                        <button onClick={() => edit(filter)}>이름 변경</button>
                        <button
                            className="flex items-center gap-1"
                            onClick={() => {
                                if (confirm("폴더를 삭제할까요? 안의 문제는 미분류에 남아요.")) {
                                    removeFolder(filter);
                                    setFilter("");
                                }
                            }}
                        >
                            <Trash2 size={14} />
                            폴더 삭제
                        </button>
                    </div>
                )}
                <div className="toolbar mb-4">
                    <label className="search-box">
                        <Search size={17} />
                        <input
                            type="search"
                            value={term}
                            placeholder="문제, 선지, 과목, 교과서 검색"
                            aria-label="문제 검색"
                            onChange={(e) => setTerm(e.target.value)}
                        />
                    </label>
                    <select
                        className="control"
                        aria-label="문제 유형"
                        value={kind}
                        onChange={(e) => setKind(e.target.value)}
                    >
                        <option value="">모든 유형</option>
                        {["제작", "사진", "기출"].map((k) => (
                            <option key={k}>{k}</option>
                        ))}
                    </select>
                    <button className="control" onClick={() => setOldest(!oldest)}>
                        {oldest ? "오래된순 ↑" : "최신순 ↓"}
                    </button>
                </div>
                <section className="panel overflow-hidden">
                    <div className="list-head">
                        <input
                            type="checkbox"
                            aria-label="보이는 문제 모두 선택"
                            disabled={!visible.length}
                            checked={!!visible.length && selected.length === visible.length}
                            onChange={(e) => setChecked(e.target.checked ? visible.map((r) => r.key) : [])}
                        />
                        {selected.length ? (
                            <>
                                <b>{selected.length}개 선택</b>
                                <select
                                    className="control"
                                    aria-label="폴더로 이동"
                                    value=""
                                    onChange={(e) => move(e.target.value === "none" ? "" : e.target.value)}
                                >
                                    <option value="" disabled>
                                        폴더로 이동
                                    </option>
                                    <option value="none">미분류</option>
                                    {folders.map(([id, label]) => (
                                        <option key={id} value={id}>
                                            {label}
                                        </option>
                                    ))}
                                </select>
                                <button onClick={() => setChecked([])}>취소</button>
                            </>
                        ) : (
                            <span>{visible.length}문항</span>
                        )}
                    </div>
                    {visible.map((row) => {
                        const Icon = row.kind === "사진" ? Camera : row.kind === "제작" ? PenLine : BookOpen;
                        const content = (
                            <>
                                <span className="row-icon">
                                    <Icon size={18} />
                                </span>
                                <span className="min-w-0 flex-1">
                                    <strong className="block truncate">{row.title}</strong>
                                    <span className="mt-1 block truncate text-[13px] text-ink-3">
                                        {row.kind} · {row.detail}
                                        {locations[row.key] && " · " + names[locations[row.key]]}
                                    </span>
                                </span>
                                <time>{new Date(row.at).toLocaleDateString("ko-KR")}</time>
                            </>
                        );
                        return (
                            <div key={row.key} className="study-row">
                                <input
                                    type="checkbox"
                                    aria-label={row.title + " 선택"}
                                    checked={checked.includes(row.key)}
                                    onChange={(e) =>
                                        setChecked(
                                            e.target.checked
                                                ? [...checked, row.key]
                                                : checked.filter((k) => k !== row.key),
                                        )
                                    }
                                />
                                {row.problem ? (
                                    <button
                                        onClick={() => {
                                            setView(row);
                                            preview.current?.showModal();
                                        }}
                                    >
                                        {content}
                                    </button>
                                ) : (
                                    <Link href={row.href}>{content}</Link>
                                )}
                                <button
                                    aria-pressed={!!stars[row.key]}
                                    aria-label="즐겨찾기"
                                    onClick={() => toggleStar(row.key)}
                                >
                                    <Star
                                        size={18}
                                        color={stars[row.key] ? "#d18b08" : "#8894a6"}
                                        fill={stars[row.key] ? "#ffcd53" : "none"}
                                    />
                                </button>
                            </div>
                        );
                    })}
                    {!visible.length && (
                        <div className="empty-view">
                            <FileText size={34} />
                            <b>{rows.length ? "조건에 맞는 문제가 없어요" : "아직 저장된 문제가 없어요"}</b>
                            <Link className="text-blue" href="/">
                                문제 만들기
                            </Link>
                        </div>
                    )}
                </section>
                <dialog ref={preview} className="study-dialog">
                    {view?.problem && (
                        <>
                            <div className="toolbar">
                                <b>{view.detail}</b>
                                <button aria-label="닫기" onClick={() => preview.current?.close()}>
                                    <X />
                                </button>
                            </div>
                            <div className="my-6">
                                <ProblemSheet problem={view.problem} />
                            </div>
                            <div className="toolbar">
                                {view.problem.answer && (
                                    <details>
                                        <summary className="cursor-pointer">정답 확인</summary>
                                        {view.problem.answer}번
                                    </details>
                                )}
                                <Link
                                    href="/analyze"
                                    onClick={() => setCurrentProblem(view.problem!.id)}
                                    className="control primary"
                                >
                                    {view.analyzed ? "저장된 분석 보기" : "AI로 분석하기"}
                                </Link>
                            </div>
                        </>
                    )}
                </dialog>
                <dialog ref={editor} className="study-dialog compact">
                    <form
                        onSubmit={(e) => {
                            e.preventDefault();
                            const id = nameFolder(name, editing || undefined);
                            if (!id) return setError("다른 폴더 이름을 입력해 주세요.");
                            if (!editing && selected.length) move(id);
                            setFilter(id);
                            editor.current?.close();
                        }}
                    >
                        <h2 className="text-lg font-bold">{editing ? "폴더 이름 변경" : "새 폴더"}</h2>
                        <input
                            required
                            autoFocus
                            maxLength={48}
                            className="control my-4 w-full"
                            placeholder="폴더 이름"
                            value={name}
                            onChange={(e) => setName(e.target.value)}
                        />
                        <p role="alert" className="text-sm text-red">
                            {error}
                        </p>
                        <div className="flex justify-end gap-2">
                            <button type="button" className="control" onClick={() => editor.current?.close()}>
                                취소
                            </button>
                            <button className="control primary">
                                {!editing && selected.length ? selected.length + "개 이동" : "저장"}
                            </button>
                        </div>
                    </form>
                </dialog>
            </main>
        </>
    );
}
