"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, FilePlus2, Search, Trash2, X } from "lucide-react";
import { AppHeader } from "@/components/layout/AppHeader";
import { deleteBook, errorText, getBooks, uploadBook } from "@/lib/client/api";
import { setPrefs } from "@/lib/client/storage";
import type { Book } from "@/lib/types";

type Volume = Pick<Book, "title" | "subject" | "id" | "pageCount" | "status">;
const basic: Volume = {
    id: "career",
    title: "성공적인 직업생활",
    subject: "직업탐구",
    pageCount: 280,
    status: "ready",
};
function pageURL(book: Volume, n: number) {
    return book.id === basic.id
        ? "/textbook/p-" + String(n).padStart(3, "0") + ".jpg"
        : "/api/books/" + book.id + "/page/" + n;
}

function UseBook({ book }: { book: Volume }) {
    const career = book.id === basic.id;
    const mode = career ? "career" : "elective";
    return (
        <Link
            className="control primary"
            href={"/?subject=" + mode}
            onClick={() => {
                setPrefs(career ? { mode } : { mode, bookId: book.id, subject: book.subject });
            }}
        >
            이 책으로 문제 만들기
        </Link>
    );
}

export default function Library() {
    const [books, setBooks] = useState<Volume[]>([]);
    const [query, setQuery] = useState("");
    const [error, setError] = useState("");
    const [progress, setProgress] = useState("");
    const [current, setCurrent] = useState<Volume>(basic);
    const [page, setPage] = useState(1);
    const viewer = useRef<HTMLDialogElement>(null);
    const upload = useRef<HTMLDialogElement>(null);
    useEffect(() => {
        const ctrl = new AbortController();
        let timer: ReturnType<typeof setTimeout>;
        function load() {
            getBooks(ctrl.signal)
                .then((list) => {
                    if (ctrl.signal.aborted) return;
                    setBooks(list);
                    if (list.some((b) => b.status === "indexing")) timer = setTimeout(load, 2500);
                })
                .catch(() => {
                    if (!ctrl.signal.aborted) setError("보관함을 열지 못했어요.");
                });
        }
        load();
        return () => {
            ctrl.abort();
            clearTimeout(timer);
        };
    }, []);
    const visible = [basic, ...books].filter((b) =>
        (b.title + " " + b.subject).toLowerCase().includes(query.trim().toLowerCase()),
    );
    async function remove(book: Volume) {
        if (
            !confirm("이 책의 PDF와 색인을 지울까요? 저장된 문제는 남지만 교과서 근거 이미지를 볼 수 없게 됩니다.")
        )
            return;
        try {
            await deleteBook(book.id);
            setBooks((prev) => prev.filter((b) => b.id !== book.id));
        } catch (e) {
            setError(errorText(e, "파일을 지우지 못했어요."));
        }
    }
    return (
        <>
            <AppHeader current="library" />
            <main className="desk-main">
                <div className="toolbar">
                    <h1>
                        PDF 보관함 <small>{books.length + 1}</small>
                    </h1>
                    <button
                        className="control primary"
                        disabled={!!progress}
                        onClick={() => upload.current?.showModal()}
                    >
                        <FilePlus2 size={17} />
                        PDF 추가
                    </button>
                </div>
                <label className="search-box my-6">
                    <Search size={17} />
                    <input
                        type="search"
                        placeholder="교과서 제목, 과목 검색"
                        aria-label="교과서 검색"
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                    />
                </label>
                <p role="status" className="mb-3 text-blue">
                    {progress}
                </p>
                <p role="alert" className="text-red">
                    {error}
                </p>
                <div className="bookshelf">
                    {visible.map((book) => (
                        <article key={book.id} className="panel">
                            <button
                                className="cover"
                                disabled={book.status !== "ready"}
                                aria-label={book.title + " 펼쳐 보기"}
                                onClick={() => {
                                    setPage(1);
                                    setCurrent(book);
                                    viewer.current?.showModal();
                                }}
                            >
                                {book.status === "ready" ? (
                                    <img src={pageURL(book, 1)} alt={book.title} />
                                ) : book.status === "indexing" ? (
                                    "색인 중…"
                                ) : (
                                    "PDF 처리 실패"
                                )}
                            </button>
                            <div className="p-4">
                                <div className="toolbar text-sm text-ink-3">
                                    <span>
                                        {book.id === basic.id && "기본 · "}
                                        {book.subject} · {book.pageCount}쪽
                                    </span>
                                    {book.id !== basic.id && book.status !== "indexing" && (
                                        <button aria-label={book.title + " 삭제"} onClick={() => remove(book)}>
                                            <Trash2 size={16} />
                                        </button>
                                    )}
                                </div>
                                <h2 className="mt-1 mb-4 truncate text-lg font-bold" title={book.title}>
                                    {book.title}
                                </h2>
                                {book.status === "ready" && <UseBook book={book} />}
                            </div>
                        </article>
                    ))}
                </div>
                {!visible.length && <p className="empty-view">검색 결과가 없습니다.</p>}
                <dialog className="study-dialog compact" ref={upload}>
                    <form
                        className="grid gap-4"
                        onSubmit={async (e) => {
                            e.preventDefault();
                            const form = e.currentTarget;
                            const data = new FormData(form);
                            upload.current?.close();
                            setError("");
                            setProgress("PDF 저장 중…");
                            try {
                                const book = await uploadBook(
                                    {
                                        pdf: data.get("pdf") as File,
                                        subject: String(data.get("subject")),
                                        title: String(data.get("title")),
                                    },
                                    {
                                        onPhase: (phase) =>
                                            setProgress(
                                                phase.phase === "index"
                                                    ? "교과서 색인 중…"
                                                    : "저장 중 " + phase.percent + "%",
                                            ),
                                    },
                                );
                                setBooks((prev) => [book, ...prev.filter((b) => b.id !== book.id)]);
                                setQuery("");
                                form.reset();
                            } catch (e) {
                                setError(errorText(e, "PDF를 저장하지 못했어요."));
                            } finally {
                                setProgress("");
                            }
                        }}
                    >
                        <div className="toolbar">
                            <h2 className="text-lg font-bold">PDF 추가</h2>
                            <button type="button" aria-label="닫기" onClick={() => upload.current?.close()}>
                                <X />
                            </button>
                        </div>
                        <input
                            className="control"
                            required
                            name="subject"
                            maxLength={40}
                            placeholder="과목 이름"
                        />
                        <input className="control" name="title" maxLength={120} placeholder="책 제목 (선택)" />
                        <input
                            type="file"
                            name="pdf"
                            accept="application/pdf,.pdf"
                            required
                            className="max-w-full text-sm"
                        />
                        <p className="text-xs text-ink-3">
                            최대 300MB, 600쪽 · 목차가 없으면 선택한 AI로 목차를 추출할 수 있습니다.
                        </p>
                        <button className="control primary">보관함에 저장</button>
                    </form>
                </dialog>
                <dialog ref={viewer} className="study-dialog reader">
                    <div className="toolbar">
                        <b className="truncate">{current.title}</b>
                        <button aria-label="닫기" onClick={() => viewer.current?.close()}>
                            <X />
                        </button>
                    </div>
                    <div className="my-4 flex items-center justify-center gap-3">
                        <button aria-label="이전 쪽" disabled={page === 1} onClick={() => setPage(page - 1)}>
                            <ChevronLeft />
                        </button>
                        <input
                            aria-label="쪽 번호"
                            type="number"
                            className="control w-20"
                            min={1}
                            max={current.pageCount}
                            key={current.id + ":" + page}
                            defaultValue={page}
                            onKeyDown={(e) => {
                                if (e.key === "Enter") e.currentTarget.blur();
                            }}
                            onBlur={(e) => {
                                const n = Math.min(current.pageCount, Math.max(1, Math.floor(+e.target.value)));
                                e.target.value = String(n);
                                setPage(n);
                            }}
                        />
                        / {current.pageCount}
                        <button
                            aria-label="다음 쪽"
                            disabled={page === current.pageCount}
                            onClick={() => setPage(page + 1)}
                        >
                            <ChevronRight />
                        </button>
                        <UseBook book={current} />
                    </div>
                    <img
                        key={pageURL(current, page)}
                        src={pageURL(current, page)}
                        className="mx-auto max-h-[66vh]"
                        alt={page + "쪽"}
                    />
                </dialog>
            </main>
        </>
    );
}
