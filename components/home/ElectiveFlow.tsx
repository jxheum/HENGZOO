"use client";

import { MAX_COUNT } from "@/lib/generation";
import { useStartBatch } from "@/lib/client/batches";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { deleteBook, errorText, getBooks, isAbort, isMock, uploadBook, type UploadPhase } from "@/lib/client/api";
import { setPrefs, usePrefs } from "@/lib/client/storage";
import type { Book, BookGenerateRequest, Difficulty, TocUnit } from "@/lib/types";
import { Button } from "@/components/ui/Button";
import { Pill } from "@/components/ui/Card";
import { Spinner } from "@/components/ui/Spinner";
import { Stepper } from "@/components/ui/Stepper";
import { IconBook, IconCheck, IconChevron, IconClose, IconImage, IconPlus } from "@/components/ui/icons";
import { PhotoDrop } from "./PhotoDrop";

const SUBJECTS = ["컴퓨터네트워크", "자료구조", "인공지능 모델링", "프로그래밍", "데이터베이스"] as const;
const CUSTOM = "직접 입력";
const MAX_NOTES = 10;
const MAX_PDF_BYTES = 200 * 1024 * 1024;

const LEVELS: { value: Difficulty | 0; label: string }[] = [
    { value: 0, label: "섞어서" },
    { value: 1, label: "아주 쉽게" },
    { value: 2, label: "쉽게" },
    { value: 3, label: "보통" },
    { value: 4, label: "어렵게" },
    { value: 5, label: "아주 어렵게" },
];

interface Note {
    id: string;
    /** 미리보기 주소. */
    url: string;
    /** 시연용 예시 사진은 파일이 없다. */
    file: File | null;
}

/**
 * 선택과목: 교과서를 올리고 → 범위를 고르고 → 필기·강조 내용을 넣고 → 문제를 만든다.
 * 네 단계가 순서대로 이어지므로 번호를 붙인다.
 */
export function ElectiveFlow({ demo }: { demo?: string }) {
    const start = useStartBatch();
    const [picker, setPicker] = useState<"menu" | "upload" | "shelf" | null>(null);
    const prefs = usePrefs();

    // ── 1. 과목·교과서
    const [subject, setSubject] = useState<string>("");
    const [customSubject, setCustomSubject] = useState("");
    const [books, setBooks] = useState<Book[] | null>(null);
    const [booksError, setBooksError] = useState<string | null>(null);
    const [bookId, setBookId] = useState<string | null>(null);
    const [upload, setUpload] = useState<UploadPhase | null>(null);
    const [uploadError, setUploadError] = useState<string | null>(null);
    const [pdfDrag, setPdfDrag] = useState(false);
    const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
    const pdfRef = useRef<HTMLInputElement>(null);
    const uploadAbort = useRef<AbortController | null>(null);

    // ── 2. 범위
    const [units, setUnits] = useState<Set<string>>(() => new Set());
    const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
    const [pageFrom, setPageFrom] = useState("");
    const [pageTo, setPageTo] = useState("");

    // ── 3. 필기·강조
    const [notes, setNotes] = useState<Note[]>([]);
    const [noteDrag, setNoteDrag] = useState(false);
    const [noteError, setNoteError] = useState<string | null>(null);
    const [emphasis, setEmphasis] = useState("");
    const noteRef = useRef<HTMLInputElement>(null);

    // ── 4. 문제 수·난이도, 만들기
    const [count, setCount] = useState(5);
    const [level, setLevel] = useState<Difficulty | 0>(0);
    const realSubject = subject === CUSTOM ? customSubject.trim() : subject;
    const book = books?.find((b) => b.id === bookId) ?? null;

    // 책 목록. 지난번에 고른 책이 있으면 다시 고른다.
    const restored = useRef(false);
    const loadBooks = useCallback(() => {
        const ctrl = new AbortController();
        setBooksError(null);
        getBooks(ctrl.signal)
            .then((list) => setBooks(list.filter((b) => b.status !== "error")))
            .catch((err) => {
                if (isAbort(err)) return;
                setBooks([]);
                setBooksError(errorText(err, "교과서 목록을 불러오지 못했어요."));
            });
        return () => ctrl.abort();
    }, []);
    useEffect(() => loadBooks(), [loadBooks]);

    function chooseBook(b: Book | null) {
        setBookId(b?.id ?? null);
        setUnits(new Set());
        setExpanded(new Set());
        setPageFrom("");
        setPageTo("");
        if (b) {
            const known = (SUBJECTS as readonly string[]).includes(b.subject);
            setSubject(known ? b.subject : CUSTOM);
            if (!known) setCustomSubject(b.subject);
            setPrefs({ bookId: b.id, subject: b.subject });
        } else {
            setPrefs({ bookId: null });
        }
    }

    useEffect(() => {
        if (!books || restored.current) return;
        restored.current = true;
        // 시연용(mock 모드): 예시 책·범위·필기를 채워 둔다.
        if (demo === "filled" && isMock()) {
            const b = books[0];
            if (b) {
                chooseBook(b);
                setUnits(new Set(["2-2", "2-3"]));
                setExpanded(new Set(["2"]));
                setNotes([
                    { id: "demo-1", url: "/mock/books/notes/note-1.jpg", file: null },
                    { id: "demo-2", url: "/mock/books/notes/note-2.jpg", file: null },
                ]);
                setEmphasis("스택과 큐의 차이, 원형 큐에서 다음 위치 구하는 식은 시험에 꼭 나온다고 하셨어요.");
            }
            return;
        }
        const last = books.find((b) => b.id === prefs.bookId);
        if (last) chooseBook(last);
        else if (prefs.subject) {
            const known = (SUBJECTS as readonly string[]).includes(prefs.subject);
            setSubject(known ? prefs.subject : CUSTOM);
            if (!known) setCustomSubject(prefs.subject);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [books]);

    useEffect(
        () => () => {
            uploadAbort.current?.abort();
        },
        [],
    );

    // ── 교과서 올리기
    async function sendPdf(file: File) {
        if (!realSubject) {
            setUploadError("과목을 먼저 골라 주세요.");
            return;
        }
        if (file.type !== "application/pdf" && !/\.pdf$/i.test(file.name)) {
            setUploadError("PDF 파일만 올릴 수 있어요.");
            return;
        }
        if (file.size > MAX_PDF_BYTES) {
            setUploadError("파일이 너무 커요. 200MB 이하로 올려 주세요.");
            return;
        }
        uploadAbort.current?.abort();
        const ctrl = new AbortController();
        uploadAbort.current = ctrl;
        setUploadError(null);
        setUpload({ phase: "upload", percent: 0 });
        try {
            const made = await uploadBook(
                { pdf: file, subject: realSubject },
                { signal: ctrl.signal, onPhase: setUpload },
            );
            setBooks((prev) => [made, ...(prev ?? []).filter((b) => b.id !== made.id)]);
            chooseBook(made);
            setPicker(null);
        } catch (err) {
            if (!isAbort(err)) setUploadError(errorText(err, "교과서를 올리지 못했어요. 다시 시도해 주세요."));
        } finally {
            setUpload(null);
        }
    }

    async function removeBook(id: string) {
        setConfirmDelete(null);
        try {
            await deleteBook(id);
            setBooks((prev) => (prev ?? []).filter((b) => b.id !== id));
            if (bookId === id) chooseBook(null);
        } catch (err) {
            setBooksError(errorText(err, "교과서를 지우지 못했어요."));
        }
    }

    // ── 범위 계산
    const toc = book?.toc ?? [];
    const tops = toc.filter((u) => u.level === 1);
    const childrenOf = (id: string) => toc.filter((u) => u.parentId === id && u.level === 2);

    function toggleUnit(u: TocUnit) {
        setUnits((prev) => {
            const next = new Set(prev);
            if (u.level === 1) {
                const kids = childrenOf(u.id);
                if (next.has(u.id)) next.delete(u.id);
                else {
                    kids.forEach((k) => next.delete(k.id));
                    next.add(u.id);
                }
                return next;
            }
            const parent = u.parentId ?? "";
            const siblings = childrenOf(parent);
            if (next.has(parent)) {
                // 대단원 전체에서 하나를 뺀다.
                next.delete(parent);
                siblings.forEach((k) => k.id !== u.id && next.add(k.id));
            } else if (next.has(u.id)) next.delete(u.id);
            else {
                next.add(u.id);
                if (siblings.every((k) => next.has(k.id))) {
                    siblings.forEach((k) => next.delete(k.id));
                    next.add(parent);
                }
            }
            return next;
        });
    }

    const pageRange = useMemo<[number, number] | null>(() => {
        if (!book) return null;
        const a = Number.parseInt(pageFrom, 10);
        const b = Number.parseInt(pageTo, 10);
        if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
        const lo = Math.max(1, Math.min(a, b));
        const hi = Math.min(book.pageCount, Math.max(a, b));
        return lo <= hi ? [lo, hi] : null;
    }, [book, pageFrom, pageTo]);
    const rangeHalf = Boolean(pageFrom.trim()) !== Boolean(pageTo.trim());

    const selectedUnits = toc.filter((u) => units.has(u.id));
    const pagesSelected = useMemo(() => {
        if (!book) return 0;
        const spans: [number, number][] = selectedUnits.map((u) => [u.pdfPageStart, u.pdfPageEnd]);
        if (pageRange) spans.push(pageRange);
        if (spans.length === 0) return book.pageCount;
        const seen = new Set<number>();
        spans.forEach(([s, e]) => {
            for (let p = s; p <= e; p++) seen.add(p);
        });
        return seen.size;
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [book, units, pageRange]);
    const wholeBook = selectedUnits.length === 0 && !pageRange;

    function rangeLabel(): string {
        const names = selectedUnits.map((u) => u.title);
        if (pageRange) names.push(`${pageRange[0]}~${pageRange[1]}쪽`);
        const head =
            names.length === 0
                ? "책 전체"
                : names.length <= 2
                  ? names.join(", ")
                  : `${names[0]} 외 ${names.length - 1}`;
        return `${head} · ${pagesSelected}쪽`;
    }

    // ── 필기 사진
    function addNotes(files: File[]) {
        const images = files.filter((f) => f.type.startsWith("image/"));
        if (images.length === 0) {
            if (files.length) setNoteError("사진 파일만 넣을 수 있어요.");
            return;
        }
        setNotes((prev) => {
            const room = MAX_NOTES - prev.length;
            setNoteError(images.length > room ? `필기 사진은 ${MAX_NOTES}장까지 넣을 수 있어요.` : null);
            return [
                ...prev,
                ...images.slice(0, Math.max(0, room)).map((file) => ({
                    id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
                    url: URL.createObjectURL(file),
                    file,
                })),
            ];
        });
    }
    function removeNote(id: string) {
        setNotes((prev) => {
            const gone = prev.find((n) => n.id === id);
            if (gone?.file) URL.revokeObjectURL(gone.url);
            return prev.filter((n) => n.id !== id);
        });
        setNoteError(null);
    }
    // 붙여넣은 사진은 필기로 받는다.
    useEffect(() => {
        const onPaste = (e: ClipboardEvent) => {
            const files = Array.from(e.clipboardData?.files ?? []).filter((f) => f.type.startsWith("image/"));
            if (files.length && book) {
                e.preventDefault();
                addNotes(files);
            }
        };
        // 상자 밖에 놓은 파일을 브라우저가 열어 버리지 않게 한다.
        const stop = (e: DragEvent) => {
            if (Array.from(e.dataTransfer?.types ?? []).includes("Files")) e.preventDefault();
        };
        window.addEventListener("paste", onPaste);
        window.addEventListener("dragover", stop);
        window.addEventListener("drop", stop);
        return () => {
            window.removeEventListener("paste", onPaste);
            window.removeEventListener("dragover", stop);
            window.removeEventListener("drop", stop);
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [book]);

    function make() {
        if (!book) return;
        const req: BookGenerateRequest = { count };
        if (units.size) req.unitIds = toc.filter((u) => units.has(u.id)).map((u) => u.id);
        if (pageRange) req.pageRange = pageRange;
        if (level) req.difficulty = level;
        if (emphasis.trim()) req.emphasis = emphasis.trim();

        const title = rangeLabel();
        start({
            title,
            book,
            request: req,
            notes: notes.flatMap((n) => (n.file ? [n.file] : [])),
            items: Array.from({ length: count }, () => ({ title: book.title })),
        });
    }

    return (
        // 넓은 화면은 세 단(교과서 | 범위 | 필기·만들기), 중간은 두 단, 좁으면 한 줄로 쌓인다.
        <div className="grid items-start gap-4 split:grid-cols-2 xl:grid-cols-3">
            {/* ── 왼쪽: 과목과 교과서 ── */}
            <div className="space-y-4">
                <StepCard n={1} title="과목과 교과서" done={Boolean(book)}>
                    <div role="group" aria-label="과목" className="flex flex-wrap gap-1.5">
                        {[...SUBJECTS, CUSTOM].map((name) => (
                            <button
                                key={name}
                                type="button"
                                aria-pressed={subject === name}
                                onClick={() => {
                                    if (book && name !== subject) chooseBook(null);
                                    setSubject(name);
                                    setUploadError(null);
                                    if (name !== CUSTOM) setPrefs({ subject: name });
                                }}
                                className={cn(
                                    "press h-9 rounded-full px-3.5 text-[14px] font-semibold",
                                    subject === name
                                        ? "bg-blue text-paper"
                                        : "bg-canvas text-ink-2 hover:bg-rule hover:text-ink",
                                )}
                            >
                                {name}
                            </button>
                        ))}
                    </div>
                    {subject === CUSTOM && (
                        <input
                            value={customSubject}
                            onChange={(e) => setCustomSubject(e.target.value.slice(0, 30))}
                            onBlur={() => customSubject.trim() && setPrefs({ subject: customSubject.trim() })}
                            placeholder="과목 이름"
                            aria-label="과목 이름"
                            className="mt-2.5 h-11 w-full rounded-md border border-transparent bg-canvas px-3.5 text-[15px] font-medium placeholder:text-ink-4 focus-visible:border-blue focus-visible:bg-paper"
                        />
                    )}

                    <div className="mt-5 grid gap-3">
                        {book && (
                            <strong className="text-blue-strong">
                                {book.title} · {book.pageCount}쪽
                            </strong>
                        )}
                        <Button
                            variant="soft"
                            disabled={!!upload}
                            onClick={() => setPicker(picker ? null : "menu")}
                        >
                            교과서 선택
                        </Button>
                        {picker && (
                            <div className="grid grid-cols-2 gap-2">
                                <button
                                    className="control"
                                    aria-pressed={picker === "upload"}
                                    onClick={() => setPicker("upload")}
                                >
                                    업로드
                                </button>
                                <button
                                    className="control"
                                    aria-pressed={picker === "shelf"}
                                    onClick={() => setPicker("shelf")}
                                >
                                    보관함에서 선택
                                </button>
                            </div>
                        )}
                    </div>
                    {picker === "shelf" && (
                        <div className="mt-3">
                            {books?.length === 0 && (
                                <p>보관함에 선택과목 교과서가 없어요. PDF를 업로드해 주세요.</p>
                            )}
                            {books === null ? (
                                <p className="flex items-center gap-2 py-2 text-[14px] text-ink-3" role="status">
                                    <Spinner className="text-blue" />
                                    불러오고 있어요
                                </p>
                            ) : (
                                <ul className="list-none space-y-2 p-0">
                                    {books.map((b) => {
                                        const on = b.id === bookId;
                                        return (
                                            <li key={b.id} className="relative">
                                                <button
                                                    type="button"
                                                    aria-pressed={on}
                                                    disabled={b.status !== "ready"}
                                                    onClick={() => {
                                                        chooseBook(b);
                                                        setPicker(null);
                                                    }}
                                                    className={cn(
                                                        "press flex w-full items-center gap-3 rounded-lg p-3 pr-12 text-left",
                                                        on
                                                            ? "bg-blue-soft shadow-[0_0_0_2px_var(--color-blue)]"
                                                            : "bg-wash hover:bg-canvas",
                                                    )}
                                                >
                                                    <span
                                                        aria-hidden
                                                        className={cn(
                                                            "grid size-10 shrink-0 place-items-center rounded-md",
                                                            on
                                                                ? "bg-blue text-paper"
                                                                : "bg-paper text-ink-3 shadow-card",
                                                        )}
                                                    >
                                                        {on ? <IconCheck size={18} /> : <IconBook size={18} />}
                                                    </span>
                                                    <span className="min-w-0 flex-1">
                                                        <span className="block truncate text-[15px] font-bold">
                                                            {b.title}
                                                        </span>
                                                        <span className="mt-0.5 block truncate text-[13px] text-ink-3">
                                                            {b.subject} · {b.pageCount}쪽
                                                            {b.status === "indexing" && " · 읽는 중"}
                                                            {b.textSource === "none" && " · 쪽 단위 근거"}
                                                        </span>
                                                    </span>
                                                </button>
                                                {confirmDelete === b.id ? (
                                                    <span className="absolute right-2 top-1/2 flex -translate-y-1/2 items-center gap-1 rounded-md bg-paper p-1 shadow-card">
                                                        <Button
                                                            size="sm"
                                                            variant="danger"
                                                            onClick={() => removeBook(b.id)}
                                                        >
                                                            삭제
                                                        </Button>
                                                        <Button
                                                            size="sm"
                                                            variant="quiet"
                                                            onClick={() => setConfirmDelete(null)}
                                                        >
                                                            취소
                                                        </Button>
                                                    </span>
                                                ) : (
                                                    <button
                                                        type="button"
                                                        onClick={() => setConfirmDelete(b.id)}
                                                        aria-label={`${b.title} 지우기`}
                                                        className="press absolute right-2 top-1/2 grid size-9 -translate-y-1/2 place-items-center rounded-full text-ink-4 hover:bg-paper hover:text-ink"
                                                    >
                                                        <IconClose size={13} />
                                                    </button>
                                                )}
                                            </li>
                                        );
                                    })}
                                </ul>
                            )}
                            {booksError && (
                                <p role="alert" className="mt-2 text-[13.5px] font-medium text-red">
                                    {booksError}{" "}
                                    <button
                                        type="button"
                                        className="rounded-xs font-semibold underline underline-offset-2"
                                        onClick={loadBooks}
                                    >
                                        다시 불러오기
                                    </button>
                                </p>
                            )}
                        </div>
                    )}
                    {picker === "upload" && (
                        <>
                            <div
                                onDragOver={(e) => {
                                    e.preventDefault();
                                    setPdfDrag(true);
                                }}
                                onDragLeave={() => setPdfDrag(false)}
                                onDrop={(e) => {
                                    e.preventDefault();
                                    setPdfDrag(false);
                                    const file = e.dataTransfer.files[0];
                                    if (file && !upload) void sendPdf(file);
                                }}
                                className={cn(
                                    "mt-2 rounded-lg border-2 border-dashed px-4 py-3.5 transition-colors",
                                    pdfDrag ? "border-blue bg-blue-soft" : "border-rule-2",
                                    upload && "border-transparent bg-blue-wash",
                                )}
                            >
                                {upload ? (
                                    <div role="status" aria-live="polite">
                                        <div className="flex items-center justify-between gap-3 text-[14.5px] font-semibold">
                                            <span>
                                                {upload.phase === "upload"
                                                    ? "교과서를 올리고 있어요"
                                                    : "쪽마다 읽고 있어요"}
                                            </span>
                                            {upload.phase === "upload" ? (
                                                <span className="tabular-nums text-blue-strong">
                                                    {upload.percent}%
                                                </span>
                                            ) : (
                                                <Spinner className="text-blue" />
                                            )}
                                        </div>
                                        {upload.phase === "upload" ? (
                                            <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-rule">
                                                <div
                                                    className="h-full rounded-full bg-blue transition-[width] duration-200"
                                                    style={{ width: `${upload.percent}%` }}
                                                />
                                            </div>
                                        ) : (
                                            <div className="sweep mt-2.5 h-1.5 rounded-full" />
                                        )}
                                        <div className="mt-2 flex justify-end">
                                            <button
                                                type="button"
                                                onClick={() => uploadAbort.current?.abort()}
                                                className="rounded-xs text-[13px] font-semibold text-ink-3 hover:text-ink"
                                            >
                                                취소
                                            </button>
                                        </div>
                                    </div>
                                ) : (
                                    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
                                        {pdfDrag && <p className="text-[13.5px] text-ink-3">여기에 놓기</p>}
                                        <Button
                                            variant="soft"
                                            size="sm"
                                            className="flex-1"
                                            onClick={() => pdfRef.current?.click()}
                                        >
                                            <IconPlus size={14} />새 교과서 올리기
                                        </Button>
                                    </div>
                                )}
                            </div>
                            <input
                                ref={pdfRef}
                                type="file"
                                accept="application/pdf,.pdf"
                                className="sr-only"
                                tabIndex={-1}
                                aria-label="교과서 PDF"
                                onChange={(e) => {
                                    const file = e.target.files?.[0];
                                    e.target.value = "";
                                    if (file) void sendPdf(file);
                                }}
                            />
                            {uploadError && (
                                <p
                                    role="alert"
                                    className="mt-2 rounded-md bg-red-soft px-3.5 py-2.5 text-[14px] font-medium text-red"
                                >
                                    {uploadError}
                                </p>
                            )}
                        </>
                    )}
                </StepCard>

                {book && <BookPhotoCard book={book} className="max-split:hidden" />}
            </div>

            {/* ── 오른쪽: 범위 → 필기 → 만들기 ── */}
            <div className="space-y-4 xl:contents">
                <StepCard
                    n={2}
                    title="범위"
                    dim={!book}
                    done={Boolean(book)}
                    aside={
                        book ? (
                            <Pill tone="blue">
                                {wholeBook ? `책 전체 ${pagesSelected}쪽` : `${pagesSelected}쪽 선택`}
                            </Pill>
                        ) : null
                    }
                >
                    {!book ? (
                        <p className="text-[14.5px] text-ink-3">교과서 미선택</p>
                    ) : (
                        <>
                            {tops.length > 0 && (
                                <ul className="-mx-1.5 list-none p-0">
                                    {tops.map((u) => {
                                        const kids = childrenOf(u.id);
                                        const all = units.has(u.id);
                                        const some = !all && kids.some((k) => units.has(k.id));
                                        const open = expanded.has(u.id);
                                        return (
                                            <li key={u.id}>
                                                <div className="flex items-center">
                                                    <UnitRow
                                                        unit={u}
                                                        checked={all}
                                                        mixed={some}
                                                        onToggle={() => toggleUnit(u)}
                                                        bold
                                                    />
                                                    {kids.length > 0 && (
                                                        <button
                                                            type="button"
                                                            aria-expanded={open}
                                                            aria-label={`${u.title} 중단원 ${open ? "접기" : "펼치기"}`}
                                                            onClick={() =>
                                                                setExpanded((prev) => {
                                                                    const next = new Set(prev);
                                                                    if (next.has(u.id)) next.delete(u.id);
                                                                    else next.add(u.id);
                                                                    return next;
                                                                })
                                                            }
                                                            className="press grid size-9 shrink-0 place-items-center rounded-full text-ink-3 hover:bg-canvas hover:text-ink"
                                                        >
                                                            <IconChevron dir={open ? "up" : "down"} size={15} />
                                                        </button>
                                                    )}
                                                </div>
                                                {open && kids.length > 0 && (
                                                    <ul className="list-none p-0 pl-8">
                                                        {kids.map((k) => (
                                                            <li key={k.id} className="flex">
                                                                <UnitRow
                                                                    unit={k}
                                                                    checked={all || units.has(k.id)}
                                                                    onToggle={() => toggleUnit(k)}
                                                                />
                                                            </li>
                                                        ))}
                                                    </ul>
                                                )}
                                            </li>
                                        );
                                    })}
                                </ul>
                            )}
                            <div
                                className={cn(
                                    "flex flex-wrap items-center gap-2 text-[14px] text-ink-2",
                                    tops.length > 0 && "mt-3 border-t border-rule pt-3.5",
                                )}
                            >
                                <span className="font-semibold">
                                    {tops.length > 0 ? "쪽으로 더하기" : "쪽 범위"}
                                </span>
                                <PageInput
                                    value={pageFrom}
                                    onChange={setPageFrom}
                                    max={book.pageCount}
                                    label="시작 쪽"
                                />
                                <span aria-hidden>~</span>
                                <PageInput
                                    value={pageTo}
                                    onChange={setPageTo}
                                    max={book.pageCount}
                                    label="끝 쪽"
                                />
                                <span className="text-ink-3">/ {book.pageCount}쪽</span>
                            </div>
                            {rangeHalf && (
                                <p className="mt-2 text-[13px] text-ink-3">시작 쪽과 끝 쪽을 모두 넣어 주세요.</p>
                            )}
                        </>
                    )}
                </StepCard>

                <div className="space-y-4">
                    <StepCard
                        n={3}
                        title="필기와 수업 강조"
                        dim={!book}
                        optional
                        done={notes.length > 0 || Boolean(emphasis.trim())}
                        aside={notes.length > 0 ? <Pill tone="amber">사진 {notes.length}장</Pill> : null}
                    >
                        <div
                            onDragOver={(e) => {
                                e.preventDefault();
                                setNoteDrag(true);
                            }}
                            onDragLeave={() => setNoteDrag(false)}
                            onDrop={(e) => {
                                e.preventDefault();
                                setNoteDrag(false);
                                addNotes(Array.from(e.dataTransfer.files));
                            }}
                            className={cn(
                                "flex flex-wrap items-center gap-2 rounded-lg border-2 border-dashed p-2.5 transition-colors",
                                noteDrag ? "border-blue bg-blue-soft" : "border-rule-2",
                            )}
                        >
                            {notes.map((n, i) => (
                                <span key={n.id} className="relative">
                                    {/* 방금 고른 사진의 미리보기 */}
                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                    <img
                                        src={n.url}
                                        alt={`필기 사진 ${i + 1}`}
                                        className="size-16 rounded-md object-cover shadow-card"
                                    />
                                    <button
                                        type="button"
                                        onClick={() => removeNote(n.id)}
                                        aria-label={`필기 사진 ${i + 1} 빼기`}
                                        className="press absolute -right-1.5 -top-1.5 grid size-6 place-items-center rounded-full bg-ink text-paper"
                                    >
                                        <IconClose size={10} />
                                    </button>
                                </span>
                            ))}
                            {notes.length < MAX_NOTES && (
                                <button
                                    type="button"
                                    onClick={() => noteRef.current?.click()}
                                    className={cn(
                                        "press flex items-center gap-2 rounded-md text-[14px] font-semibold text-blue-strong hover:bg-blue-soft",
                                        notes.length > 0
                                            ? "size-16 flex-col justify-center gap-1 bg-blue-wash text-[12.5px]"
                                            : "h-16 flex-1 justify-center",
                                    )}
                                >
                                    <IconImage size={notes.length > 0 ? 18 : 20} />
                                    {notes.length > 0 ? "더 넣기" : "필기·판서 사진 넣기"}
                                </button>
                            )}
                        </div>
                        {noteError && (
                            <p role="alert" className="mt-1 text-[13px] font-medium text-red">
                                {noteError}
                            </p>
                        )}
                        <input
                            ref={noteRef}
                            type="file"
                            accept="image/*"
                            multiple
                            className="sr-only"
                            tabIndex={-1}
                            aria-label="필기 사진"
                            onChange={(e) => {
                                addNotes(Array.from(e.target.files ?? []));
                                e.target.value = "";
                            }}
                        />
                        <textarea
                            value={emphasis}
                            onChange={(e) => setEmphasis(e.target.value.slice(0, 1000))}
                            rows={2}
                            aria-label="수업에서 강조한 내용"
                            placeholder="수업에서 강조한 내용"
                            className="mt-3 block w-full resize-y rounded-md border border-transparent bg-canvas px-3.5 py-3 text-[15px] leading-[1.6] placeholder:text-ink-3 focus-visible:border-blue focus-visible:bg-paper"
                        />
                    </StepCard>

                    <StepCard n={4} title="문제 수와 난이도" dim={!book} done={false}>
                        <div className="space-y-3">
                            <Stepper
                                value={count}
                                min={1}
                                max={MAX_COUNT}
                                onChange={setCount}
                                label="문제 수"
                                unit="문제"
                            />
                            <div role="group" aria-label="난이도" className="flex flex-wrap gap-1.5">
                                {LEVELS.map((l) => (
                                    <button
                                        key={l.value}
                                        type="button"
                                        aria-pressed={level === l.value}
                                        onClick={() => setLevel(l.value)}
                                        className={cn(
                                            "press h-9 rounded-full px-3 text-[13.5px] font-semibold",
                                            level === l.value
                                                ? "bg-blue text-paper"
                                                : "bg-canvas text-ink-2 hover:bg-rule hover:text-ink",
                                        )}
                                    >
                                        {l.label}
                                    </button>
                                ))}
                            </div>
                        </div>
                        <Button size="lg" className="mt-4 w-full" disabled={!book || rangeHalf} onClick={make}>
                            문제 {count}개 만들기
                        </Button>
                    </StepCard>
                </div>
            </div>
            {/* 좁은 화면에서는 번호 붙은 단계가 끊기지 않게 맨 아래에 둔다. */}
            {book && <BookPhotoCard book={book} className="split:hidden" />}
        </div>
    );
}

/** 이 교과서를 근거로 문제 사진을 분석한다. */
function BookPhotoCard({ book, className }: { book: Book; className?: string }) {
    return (
        <section aria-label="문제 사진 올리기" className={cn("rounded-2xl bg-paper p-5 shadow-card", className)}>
            <h2 className="mb-3.5 text-[17px] font-bold tracking-[-0.02em]">문제 사진 분석</h2>
            <PhotoDrop
                bookId={book.id}
                meta={{ subject: book.subject, bookTitle: book.title }}
                scope="self"
                compact
            />
        </section>
    );
}

// ───────────────────────── 작은 조각들 ─────────────────────────

function StepCard({
    n,
    title,
    optional,
    done,
    dim,
    aside,
    children,
}: {
    n: number;
    title: string;
    optional?: boolean;
    done: boolean;
    /** 아직 쓸 수 없는 단계(교과서를 고르기 전). */
    dim?: boolean;
    aside?: React.ReactNode;
    children: React.ReactNode;
}) {
    return (
        <section
            aria-label={title}
            aria-disabled={dim || undefined}
            className={cn("rounded-2xl bg-paper p-5 shadow-card", dim && "pointer-events-none opacity-50")}
        >
            <header className="mb-3.5 flex items-center gap-2.5">
                <span
                    aria-hidden
                    className={cn(
                        "grid size-7 shrink-0 place-items-center rounded-full text-[13.5px] font-bold tabular-nums",
                        done ? "bg-blue text-paper" : "bg-blue-soft text-blue-strong",
                    )}
                >
                    {n}
                </span>
                <h2 className="text-[18px] font-bold tracking-[-0.02em]">{title}</h2>
                {optional && <span className="text-[13.5px] font-medium text-ink-3">선택</span>}
                {aside && <span className="ml-auto">{aside}</span>}
            </header>
            {children}
        </section>
    );
}

function UnitRow({
    unit,
    checked,
    mixed,
    onToggle,
    bold,
}: {
    unit: TocUnit;
    checked: boolean;
    mixed?: boolean;
    onToggle: () => void;
    bold?: boolean;
}) {
    return (
        <button
            type="button"
            role="checkbox"
            aria-checked={mixed ? "mixed" : checked}
            onClick={onToggle}
            className="press flex min-h-[38px] min-w-0 flex-1 items-center gap-2.5 rounded-md px-1.5 py-1 text-left hover:bg-wash"
        >
            <span
                aria-hidden
                className={cn(
                    "grid size-[22px] shrink-0 place-items-center rounded-[7px] border-2 transition-colors",
                    checked || mixed ? "border-blue bg-blue text-paper" : "border-rule-2 bg-paper",
                )}
            >
                {checked ? (
                    <IconCheck size={13} />
                ) : mixed ? (
                    <span className="h-0.5 w-2.5 rounded-full bg-paper" />
                ) : null}
            </span>
            <span
                className={cn(
                    "min-w-0 flex-1 truncate text-[15px]",
                    bold ? "font-bold" : "font-medium text-ink-2",
                )}
            >
                {unit.title}
            </span>
            <span className="shrink-0 text-[13px] tabular-nums text-ink-3">
                {unit.pdfPageStart}~{unit.pdfPageEnd}쪽
            </span>
        </button>
    );
}

function PageInput({
    value,
    onChange,
    max,
    label,
}: {
    value: string;
    onChange: (v: string) => void;
    max: number;
    label: string;
}) {
    return (
        <input
            value={value}
            onChange={(e) => onChange(e.target.value.replace(/\D/g, "").slice(0, 4))}
            inputMode="numeric"
            aria-label={label}
            placeholder={label === "시작 쪽" ? "1" : String(max)}
            className="h-10 w-[4.5rem] rounded-md border border-transparent bg-canvas px-2 text-center text-[15px] font-semibold tabular-nums placeholder:font-medium placeholder:text-ink-4 focus-visible:border-blue focus-visible:bg-paper"
        />
    );
}
