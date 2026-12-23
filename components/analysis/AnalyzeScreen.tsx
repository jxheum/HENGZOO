"use client";

import Link from "next/link";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { ensureAnalysis, getAnalysisRun, watchAnalysis } from "@/lib/client/analysisRunner";
import { errorText, generateFromBook, getBankQuestions, isAbort, isMock } from "@/lib/client/api";
import { circled, problemBookId, problemTitle, snippet } from "@/lib/client/format";
import {
    appendToSet,
    getProblems,
    putProblemSet,
    setCurrentProblem,
    useBank,
    useHydrated,
    useProblems,
    useSets,
} from "@/lib/client/storage";
import { FLY_MS, flySelection } from "@/lib/client/flySelection";
import { useFitZoom } from "@/lib/client/useFitZoom";
import type { Analysis, Exam, ExamQuestion, Judgement, Problem } from "@/lib/types";
import { Wordmark } from "@/components/layout/AppHeader";
import { isBogi, ProblemSheet, type SheetInteraction } from "@/components/problem/ProblemSheet";
import { Button, ButtonLink } from "@/components/ui/Button";
import { RevisedTag } from "@/components/ui/Marks";
import { Spinner } from "@/components/ui/Spinner";
import { IconChevron, IconClose } from "@/components/ui/icons";
import { ConceptStrip, ConceptStripSkeleton } from "./ConceptStrip";
import {
    AnswerView,
    choiceItemRefs,
    EmptyView,
    ErrorView,
    JudgementView,
    MaterialAnalysisView,
    ProgressView,
    RevisionView,
} from "./PanelViews";
import { SimilarDialog } from "./SimilarDialog";
import { selectionKey, type Selection } from "./selection";

/** /analyze. bankId 가 있으면 미리 분석된 기출, 없으면 방금 넣은 문제. */
export function AnalyzeScreen({
    bankId,
    setId,
    demo,
    demoIndex,
}: {
    bankId?: string;
    setId?: string;
    /** 시연용(mock 모드): "ds" 면 예시 자료구조 세트를 연다. */
    demo?: string;
    demoIndex?: number;
}) {
    return bankId ? (
        <BankAnalyze key={bankId} id={bankId} setId={setId} />
    ) : (
        <UserAnalyze demo={demo} demoIndex={demoIndex} />
    );
}

// ───────────────────────── 기출 ─────────────────────────

type BankLoad =
    | { status: "loading" }
    | { status: "error"; message: string }
    | { status: "ready"; question: ExamQuestion; exams: Exam[] };

function BankAnalyze({ id, setId }: { id: string; setId?: string }) {
    const [load, setLoad] = useState<BankLoad>({ status: "loading" });
    const [attempt, setAttempt] = useState(0);
    const bank = useBank();

    useEffect(() => {
        const ctrl = new AbortController();
        getBankQuestions([id], ctrl.signal)
            .then(({ questions, exams }) => {
                const question = questions.find((q) => q.id === id) ?? questions[0];
                if (!question) setLoad({ status: "error", message: "이 문항을 찾지 못했어요." });
                else setLoad({ status: "ready", question, exams });
            })
            .catch((err) => {
                if (isAbort(err)) return;
                setLoad({ status: "error", message: errorText(err, "문항을 불러오지 못했어요.") });
            });
        return () => ctrl.abort();
    }, [id, attempt]);

    // 같은 세트 안에서 앞뒤 문항으로 넘어가기
    const nav = useMemo(() => {
        const set =
            bank.sets.find((s) => s.id === setId && s.questionIds.includes(id)) ??
            bank.sets.find((s) => s.questionIds.includes(id));
        if (!set || set.questionIds.length < 2) return null;
        const i = set.questionIds.indexOf(id);
        const href = (qid: string | undefined) =>
            qid ? `/analyze?bank=${encodeURIComponent(qid)}&set=${encodeURIComponent(set.id)}` : null;
        return {
            index: i + 1,
            total: set.questionIds.length,
            prev: href(set.questionIds[i - 1]),
            next: href(set.questionIds[i + 1]),
        };
    }, [bank, id, setId]);

    if (load.status === "loading") {
        return (
            <Shell title="">
                <CenterNote>
                    <span className="inline-flex items-center gap-2.5 font-semibold text-ink-2" role="status">
                        <Spinner className="text-blue" />
                        문항을 불러오고 있어요
                    </span>
                </CenterNote>
            </Shell>
        );
    }
    if (load.status === "error") {
        return (
            <Shell title="">
                <CenterNote>
                    <p className="text-[19px] font-bold tracking-[-0.02em]" role="alert">
                        {load.message}
                    </p>
                    <div className="mt-6 grid grid-cols-2 gap-2">
                        <Button
                            onClick={() => {
                                setLoad({ status: "loading" });
                                setAttempt((n) => n + 1);
                            }}
                        >
                            다시 불러오기
                        </Button>
                        <ButtonLink href="/bank" variant="outline">
                            기출문제은행
                        </ButtonLink>
                    </div>
                </CenterNote>
            </Shell>
        );
    }

    const { question, exams } = load;
    const shown = question.revised ?? question.original;
    const title = problemTitle(question.original, exams);
    return (
        <Workspace
            title={title}
            number={question.number}
            problem={shown}
            analysis={question.analysis}
            question={question}
            nav={nav}
            fromLabel={title}
        />
    );
}

// ───────────────────────── 넣은 문제 ─────────────────────────

function UserAnalyze({ demo, demoIndex }: { demo?: string; demoIndex?: number }) {
    const hydrated = useHydrated();
    const problems = useProblems();
    const sets = useSets();
    const current = problems.items.find((i) => i.id === problems.currentId) ?? null;
    const [, bump] = useState(0);
    const [more, setMore] = useState<{ busy: boolean; error: string | null }>({ busy: false, error: null });

    // 시연용 바로가기(mock 모드에서만): ?demo=ds&n=2 → 예시 자료구조 세트를 분석까지 넣어 두고 n번째 문제를 연다.
    const [demoReady, setDemoReady] = useState(!demo);
    useEffect(() => {
        if (!demo) return;
        let alive = true;
        (async () => {
            if (demo === "ds" && isMock()) {
                const fx = await import("@/lib/client/fixtures/books");
                const ps = fx.mockBookProblems("demo-ds", 5);
                putProblemSet(
                    {
                        id: "demo-ds",
                        bookId: fx.MOCK_BOOK.id,
                        subject: fx.MOCK_BOOK.subject,
                        bookTitle: fx.MOCK_BOOK.title,
                        rangeLabel: "스택, 큐 · 36쪽",
                        request: { unitIds: ["2-2", "2-3"], count: 5 },
                    },
                    ps,
                    ps.map((p) => fx.mockBookAnalysis(p.id)),
                );
                const n = Math.min(ps.length, Math.max(1, demoIndex ?? 1));
                setCurrentProblem(ps[n - 1].id);
            }
            if (alive) setDemoReady(true);
        })();
        return () => {
            alive = false;
        };
    }, [demo, demoIndex]);

    const currentId = current?.id;
    const needsAnalysis = Boolean(current && !current.analysis);
    const problemRef = useRef<Problem | null>(null);
    problemRef.current = current?.problem ?? null;

    // 분석이 없으면 돌린다. 진행 상황은 analysisRunner 가 들고 있고 여기서는 구독만 한다.
    useEffect(() => {
        const problem = problemRef.current;
        if (!demoReady || !needsAnalysis || !currentId || !problem) return;
        ensureAnalysis(problem);
        return watchAnalysis(currentId, () => bump((n) => n + 1));
    }, [currentId, needsAnalysis, demoReady]);

    // 이 문제가 속한 세트(선택과목에서 만든 문제 묶음)와 앞뒤 문제
    const set = currentId ? (sets.sets.find((x) => x.problemIds.includes(currentId)) ?? null) : null;
    const setIndex = set && currentId ? set.problemIds.indexOf(currentId) : -1;
    const nextId = set && setIndex >= 0 ? set.problemIds[setIndex + 1] : undefined;

    // 지금 문제의 분석이 끝났으면 다음 문제를 미리 돌려 둔다(하나만).
    const hasAnalysis = Boolean(current?.analysis);
    useEffect(() => {
        if (!hasAnalysis || !nextId) return;
        const next = getProblems().items.find((i) => i.id === nextId);
        if (next && !next.analysis) ensureAnalysis(next.problem);
    }, [hasAnalysis, nextId]);

    if (!hydrated || !demoReady) return <Shell title="" />;

    if (!current) {
        return (
            <Shell title="">
                <CenterNote>
                    <p className="text-[19px] font-bold tracking-[-0.02em]">분석할 문제가 없어요</p>
                    <ButtonLink href="/" size="lg" className="mt-6 w-full">
                        문제 넣기
                    </ButtonLink>
                </CenterNote>
            </Shell>
        );
    }

    const bookId = problemBookId(current.problem);
    const subject = current.meta?.subject?.trim();
    const title = bookId && subject ? (set ? subject : `${subject} · ${problemTitle(current.problem)}`) : problemTitle(current.problem);
    const run = getAnalysisRun(current.id);
    const error = run?.error ?? null;
    const pending = current.analysis ? null : error ? (
        <ErrorView message={error} onRetry={() => ensureAnalysis(current.problem)} />
    ) : (
        <ProgressView stages={run?.stages ?? []} />
    );

    const go = (id: string | undefined) => (id ? () => setCurrentProblem(id) : null);
    const nav =
        set && set.problemIds.length > 1 && setIndex >= 0
            ? {
                  index: setIndex + 1,
                  total: set.problemIds.length,
                  prev: go(set.problemIds[setIndex - 1]),
                  next: go(set.problemIds[setIndex + 1]),
              }
            : null;

    // "이 범위에서 한 문제 더": 세트를 만들 때의 범위·강조 내용으로 하나만 더 만든다(필기 사진은 다시 보내지 않는다).
    const onMore =
        set && set.problemIds.length < 20
            ? async () => {
                  setMore({ busy: true, error: null });
                  try {
                      const { problems: made } = await generateFromBook(set.bookId, { ...set.request, count: 1 });
                      appendToSet(set.id, made[0]);
                      setMore({ busy: false, error: null });
                  } catch (err) {
                      setMore({ busy: false, error: errorText(err, "문제를 만들지 못했어요. 다시 시도해 주세요.") });
                  }
              }
            : undefined;

    return (
        <Workspace
            key={current.id}
            title={title}
            number={set && setIndex >= 0 ? setIndex + 1 : undefined}
            problem={current.problem}
            analysis={current.analysis}
            pending={pending}
            pendingKind={current.analysis ? undefined : error ? "error" : "progress"}
            nav={nav}
            fromLabel={`${title} 「${snippet(current.problem.stem, 24)}」`}
            book={bookId ? { onMore, moreBusy: more.busy, moreError: more.error } : undefined}
        />
    );
}

// ───────────────────────── 화면 틀 ─────────────────────────

function Shell({
    title,
    titleExtra,
    actions,
    children,
}: {
    title: string;
    titleExtra?: React.ReactNode;
    actions?: React.ReactNode;
    children?: React.ReactNode;
}) {
    return (
        <div className="flex h-dvh flex-col overflow-hidden bg-paper">
            {/* 좁은 화면에서는 두 줄: 윗줄에 이름과 단추, 아랫줄에 문제 이름. */}
            <header className="relative z-10 flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-rule bg-paper px-4 py-2 split:h-14 split:flex-nowrap split:px-6 split:py-0">
                <Wordmark />
                <div
                    className={cn(
                        "flex min-w-0 items-center gap-2 split:ml-2",
                        "max-split:order-3 max-split:basis-full",
                        !title && !titleExtra && "hidden",
                    )}
                >
                    {title && (
                        <h1 className="truncate text-[15.5px] font-bold tracking-[-0.02em]">{title}</h1>
                    )}
                    {titleExtra}
                </div>
                <div className="ml-auto flex shrink-0 items-center gap-2">{actions}</div>
            </header>
            {children}
        </div>
    );
}

function CenterNote({ children }: { children: React.ReactNode }) {
    return (
        <div className="grid min-h-0 flex-1 place-items-center bg-canvas px-5 text-center text-[15.5px]">
            <div className="w-full max-w-[380px] rounded-2xl bg-paper px-6 py-9 shadow-card">{children}</div>
        </div>
    );
}

// ───────────────────────── 좌우 반반 ─────────────────────────

function Workspace({
    title,
    number,
    problem,
    analysis,
    pending,
    pendingKind,
    question,
    nav,
    fromLabel,
    book,
}: {
    title: string;
    number?: number;
    /** 학생에게 보여 줄 판 (수정본이 있으면 수정본). */
    problem: Problem;
    analysis: Analysis | null;
    /** 분석이 아직 없을 때 오른쪽에 띄울 것 (진행 상황 또는 오류). */
    pending?: React.ReactNode;
    pendingKind?: "progress" | "error";
    /** 기출일 때만. */
    question?: ExamQuestion;
    nav?: { index: number; total: number; prev: NavTarget | null; next: NavTarget | null } | null;
    fromLabel: string;
    /** 선택과목(올린 교과서) 문제일 때만. 기출 받기 대신 "한 문제 더" 를 낸다. */
    book?: { onMore?: () => void; moreBusy: boolean; moreError: string | null };
}) {
    const [selection, setSelection] = useState<Selection | null>(null);
    const [visited, setVisited] = useState<Set<string>>(() => new Set());
    const [showAnswer, setShowAnswer] = useState(false);
    const [view, setView] = useState<"shown" | "original">("shown");
    const [similarOpen, setSimilarOpen] = useState(false);
    const panelRef = useRef<HTMLDivElement>(null);
    const mainRef = useRef<HTMLElement>(null);
    const fitRef = useRef<HTMLDivElement>(null);
    // 넓은 화면에서는 문제 전체가 한 화면에 들어오게 줄인다.
    useFitZoom(mainRef, fitRef, { baseWidth: 720, min: 0.6 });

    const issues = question?.issues ?? [];
    const revised = issues.length > 0 && Boolean(question?.revised);
    const original = view === "original";

    // 주소에 ?sel=choice:2 / item:m2:ㄴ / material:m1 이 있으면 그 대상을 미리 눌러 둔다(시연·캡처용).
    const preselected = useRef(false);
    useEffect(() => {
        if (preselected.current || !analysis) return;
        preselected.current = true;
        const raw = new URLSearchParams(window.location.search).get("sel");
        if (!raw) return;
        const [kind, a, b2] = raw.split(":");
        const s: Selection | null =
            kind === "choice" && Number(a) >= 1 && Number(a) <= 5
                ? { kind: "choice", no: Number(a) }
                : kind === "item" && a && b2
                  ? { kind: "item", materialId: a, label: b2 }
                  : kind === "material" && a
                    ? { kind: "material", materialId: a }
                    : null;
        if (s) select(s);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [analysis]);

    function select(s: Selection) {
        const flies =
            (s.kind === "choice" || s.kind === "item") &&
            typeof window !== "undefined" &&
            window.matchMedia("(min-width: 900px)").matches &&
            !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        // 날아가는 동안에는 패널 내용이 조금 기다렸다가 등장한다.
        setFlyBase(flies ? Math.round(FLY_MS * 0.7) : 0);
        setSelection(s);
        setVisited((prev) => {
            const key = selectionKey(s);
            if (prev.has(key)) return prev;
            const next = new Set(prev);
            next.add(key);
            return next;
        });
    }

    const key = selectionKey(selection);

    // 선지·보기 항목을 누르면 그 글이 오른쪽 패널 맨 위로 날아간다(넓은 화면에서만).
    const [flyBase, setFlyBase] = useState(0);
    useLayoutEffect(() => {
        if (!selection || (selection.kind !== "choice" && selection.kind !== "item")) return;
        const wide = window.matchMedia("(min-width: 900px)").matches;
        const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        if (!wide || calm) return;
        const source = mainRef.current?.querySelector<HTMLElement>(`[data-sel="${CSS.escape(key)}"]`);
        const target = panelRef.current?.querySelector<HTMLElement>("[data-fly-target]");
        if (!source || !target) return;
        panelRef.current?.scrollTo({ top: 0 });
        return flySelection(source, target);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key]);
    useEffect(() => {
        panelRef.current?.scrollTo({ top: 0 });
        // 좁은 화면: 아래에서 올라온 시트가 방금 누른 곳을 가리지 않게 문제 쪽을 올려 준다.
        const main = mainRef.current;
        if (!main || !key || window.matchMedia("(min-width: 900px)").matches) return;
        const pressed = main.querySelector<HTMLElement>(
            '.hl-target[aria-pressed="true"], [data-read][aria-pressed="true"]',
        );
        if (!pressed) return;
        const rect = pressed.getBoundingClientRect();
        const top = main.getBoundingClientRect().top; // 머리줄 바로 아래
        const visibleBottom = window.innerHeight * 0.38;
        if (rect.bottom > visibleBottom - 12 || rect.top < top) {
            main.scrollBy({ top: rect.top - (top + 16), behavior: "smooth" });
        }
    }, [key, view]);

    const itemJudgement = (materialId: string, label: string): Judgement | undefined =>
        analysis?.items.find((i) => i.materialId === materialId && i.label === label)?.judgement;

    const interaction: SheetInteraction | undefined =
        analysis && !original
            ? {
                  selection,
                  onSelect: select,
                  verdictOf: (s) => {
                      if (!visited.has(selectionKey(s))) return undefined;
                      if (s.kind === "choice") return analysis.choices[String(s.no)]?.verdict;
                      if (s.kind === "item") return itemJudgement(s.materialId, s.label)?.verdict;
                      return undefined;
                  },
                  readableMaterials: new Set(analysis.materials.map((m) => m.materialId)),
                  answer: showAnswer ? analysis.answer : null,
              }
            : undefined;

    // ── 오른쪽 패널에 무엇을 그릴지
    let panel: React.ReactNode;
    if (pending) {
        panel = pending;
    } else if (!analysis) {
        panel = null;
    } else if (original || selection?.kind === "revision") {
        panel = <RevisionView issues={issues} />;
    } else if (selection?.kind === "choice") {
        const choice = problem.choices.find((c) => c.no === selection.no);
        const judgement = analysis.choices[String(selection.no)];
        const refs = choice ? choiceItemRefs(problem, choice.text) : null;
        panel =
            choice && judgement ? (
                <JudgementView
                    marker={circled(choice.no)}
                    text={choice.text}
                    judgement={judgement}
                    base={flyBase}
                    refs={refs?.map((r) => {
                        const s: Selection = { kind: "item", materialId: r.materialId, label: r.label };
                        return {
                            label: r.label,
                            text: r.text,
                            verdict: visited.has(selectionKey(s))
                                ? itemJudgement(r.materialId, r.label)?.verdict
                                : undefined,
                            onOpen: () => select(s),
                        };
                    })}
                />
            ) : (
                <Missing />
            );
    } else if (selection?.kind === "item") {
        const material = problem.materials.find((m) => m.id === selection.materialId);
        const item = material?.blocks
            .flatMap((b) => (b.kind === "items" ? b.items : []))
            .find((it) => it.label === selection.label);
        const judgement = itemJudgement(selection.materialId, selection.label);
        panel =
            item && judgement ? (
                <JudgementView marker={`${item.label}.`} text={item.text} judgement={judgement} base={flyBase} />
            ) : (
                <Missing />
            );
    } else if (selection?.kind === "material") {
        const material = problem.materials.find((m) => m.id === selection.materialId);
        const ma = analysis.materials.find((m) => m.materialId === selection.materialId);
        const label =
            isBogi(material?.label)
                ? "〈보기〉"
                : (material?.label ?? (material?.blocks.some((b) => b.kind === "table") ? "표" : "자료"));
        panel = ma ? <MaterialAnalysisView label={label} analysis={ma} /> : <Missing />;
    } else if (selection?.kind === "answer") {
        panel = <AnswerView analysis={analysis} />;
    } else {
        panel = (
            <EmptyView />
        );
    }

    const sheetOpen = Boolean(pending) || original || selection !== null;
    const sheetClosable = !pending && !original;

    return (
        <Shell
            title={title}
            titleExtra={
                <>
                    {revised && (
                        <RevisedTag
                            className="shrink-0"
                            pressed={selection?.kind === "revision" || original}
                            onClick={() => select({ kind: "revision" })}
                        />
                    )}
                    {nav && (
                        <nav
                            aria-label="세트 안 이동"
                            className="flex h-8 shrink-0 items-center rounded-full bg-canvas px-0.5 text-ink-2"
                        >
                            <NavArrow to={nav.prev} dir="left" label="이전 문항" />
                            <span className="px-0.5 text-[13px] font-semibold tabular-nums">
                                {nav.index} / {nav.total}
                            </span>
                            <NavArrow to={nav.next} dir="right" label="다음 문항" />
                        </nav>
                    )}
                </>
            }
            actions={
                <>
                    <button
                        type="button"
                        aria-pressed={showAnswer}
                        disabled={!analysis || original}
                        onClick={() => {
                            const next = !showAnswer;
                            setShowAnswer(next);
                            if (next) setSelection({ kind: "answer" });
                            else if (selection?.kind === "answer") setSelection(null);
                        }}
                        className={cn(
                            "press h-10 rounded-full px-4 text-[14.5px] font-semibold disabled:opacity-45",
                            showAnswer ? "bg-red-soft text-red" : "bg-canvas text-ink-2 hover:bg-rule hover:text-ink",
                        )}
                    >
                        {showAnswer ? "정답 숨기기" : "정답 보기"}
                    </button>
                    {book ? (
                        book.onMore && (
                            <Button
                                size="sm"
                                className="h-10 rounded-full px-4 text-[14.5px]"
                                busy={book.moreBusy}
                                onClick={book.onMore}
                            >
                                <span className="max-sm:hidden">이 범위에서</span>한 문제 더
                            </Button>
                        )
                    ) : (
                        <Button
                            size="sm"
                            className="h-10 rounded-full px-4 text-[14.5px]"
                            disabled={!analysis}
                            onClick={() => setSimilarOpen(true)}
                        >
                            <span className="max-sm:hidden">비슷한 유형</span>기출 받기
                        </Button>
                    )}
                    <Link
                        href="/bank"
                        className={cn(
                            "ml-1 hidden h-10 items-center rounded-full px-2 text-[14px] font-semibold text-ink-3 hover:text-ink",
                            !book && "split:flex",
                        )}
                    >
                        내 기출문제은행
                    </Link>
                </>
            }
        >
            <div className="relative flex min-h-0 flex-1">
                {book?.moreError && (
                    <p
                        role="alert"
                        className="absolute right-4 top-3 z-30 max-w-[340px] rounded-lg bg-red-soft px-4 py-3 text-[14px] font-medium text-red shadow-card"
                    >
                        {book.moreError}
                    </p>
                )}
                {/* 왼쪽: 문제 */}
                <main
                    ref={mainRef}
                    className={cn(
                        "scroll-quiet min-w-0 flex-1 overflow-y-auto bg-paper split:basis-1/2",
                        sheetOpen && "max-split:pb-[62dvh]",
                    )}
                >
                    <div ref={fitRef} className="mx-auto max-w-[720px] px-5 py-6 sm:px-8 split:px-9 split:py-5">
                        {revised && (
                            <div
                                role="group"
                                aria-label="문항 판"
                                className="mb-3 inline-flex rounded-full bg-canvas p-1 text-[13.5px] font-semibold"
                            >
                                {(["shown", "original"] as const).map((v) => (
                                    <button
                                        key={v}
                                        type="button"
                                        aria-pressed={view === v}
                                        onClick={() => {
                                            setView(v);
                                            if (v === "original") setSelection(null);
                                        }}
                                        className={cn(
                                            "press h-8 rounded-full px-4",
                                            view === v ? "bg-paper text-ink shadow-card" : "text-ink-3 hover:text-ink",
                                        )}
                                    >
                                        {v === "shown" ? "수정본" : "원본"}
                                    </button>
                                ))}
                            </div>
                        )}

                        {original && question ? (
                            <OriginalView question={question} />
                        ) : (
                            <>
                                {analysis ? (
                                    <ConceptStrip
                                        analysis={analysis}
                                        note={problem.source.type === "generated" ? problem.source.note : undefined}
                                    />
                                ) : pendingKind === "progress" ? (
                                    <ConceptStripSkeleton />
                                ) : null}
                                <div className={cn((analysis || pendingKind === "progress") && "mt-4")}>
                                    <ProblemSheet problem={problem} number={number} interaction={interaction} />
                                </div>
                            </>
                        )}
                    </div>
                </main>

                {/* 오른쪽: 근거. 좁은 화면에서는 아래에서 올라오는 시트. */}
                <aside
                    ref={panelRef}
                    aria-label="근거"
                    className={cn(
                        "scroll-quiet overflow-y-auto bg-canvas",
                        "split:basis-1/2",
                        "max-split:fixed max-split:inset-x-0 max-split:bottom-0 max-split:z-20 max-split:max-h-[62dvh]",
                        "max-split:rounded-t-2xl max-split:shadow-sheet max-split:transition-transform max-split:duration-200",
                        sheetOpen ? "max-split:translate-y-0" : "max-split:invisible max-split:translate-y-full",
                    )}
                >
                    {sheetClosable && (
                        <div className="sticky top-0 z-10 flex items-center justify-end bg-canvas/95 px-3 pb-1.5 pt-2.5 backdrop-blur-sm split:hidden">
                            <span aria-hidden className="absolute left-1/2 top-2 h-1 w-9 -translate-x-1/2 rounded-full bg-rule-2" />
                            <button
                                type="button"
                                onClick={() => {
                                    setSelection(null);
                                }}
                                aria-label="근거 닫기"
                                className="press grid size-9 place-items-center rounded-full bg-paper text-ink-3 shadow-card hover:text-ink"
                            >
                                <IconClose />
                            </button>
                        </div>
                    )}
                    <div
                        key={`${view}:${key}:${pendingKind ?? ""}`}
                        className={cn(
                            "mx-auto min-h-full max-w-[640px] px-4 pb-8 sm:px-6 split:px-7 split:py-7",
                            sheetClosable ? "max-split:pt-1" : "max-split:pt-6",
                            !pending && "animate-fade",
                            (pending || (!selection && !original)) && "grid",
                        )}
                    >
                        {panel}
                    </div>
                </aside>
            </div>

            {analysis && !book && (
                <SimilarDialog
                    open={similarOpen}
                    onClose={() => setSimilarOpen(false)}
                    clusterIds={analysis.clusterIds}
                    difficulty={analysis.difficulty}
                    fromLabel={fromLabel}
                    selfId={question?.id}
                />
            )}
        </Shell>
    );
}

function Missing() {
    return (
        <p className="rounded-xl bg-paper px-5 py-4 text-[15px] text-ink-3 shadow-card">이 부분은 분석이 없어요.</p>
    );
}

/** 앞뒤 문항으로 가는 길: 주소(기출 세트)거나 함수(넣은 문제 세트). */
type NavTarget = string | (() => void);

function NavArrow({ to, dir, label }: { to: NavTarget | null; dir: "left" | "right"; label: string }) {
    const cls = "grid size-7 place-items-center rounded-full";
    const icon = <IconChevron dir={dir} size={14} />;
    if (!to) {
        return (
            <span aria-hidden className={cn(cls, "opacity-30")}>
                {icon}
            </span>
        );
    }
    return typeof to === "string" ? (
        <Link href={to} aria-label={label} className={cn(cls, "hover:bg-paper hover:text-ink")}>
            {icon}
        </Link>
    ) : (
        <button type="button" onClick={to} aria-label={label} className={cn(cls, "hover:bg-paper hover:text-ink")}>
            {icon}
        </button>
    );
}

/** 원본 보기: 문제지에서 잘라 온 그림. 그림이 없으면 옮겨 적은 원본. */
function OriginalView({ question }: { question: ExamQuestion }) {
    const [failed, setFailed] = useState(!question.image);
    if (failed) return <ProblemSheet problem={question.original} number={question.number} />;
    return (
        // 문제지에서 잘라 온 그림이라 크기를 미리 알 수 없다.
        // eslint-disable-next-line @next/next/no-img-element
        <img
            src={question.image}
            alt={`${question.number}번 원본 문항`}
            onError={() => setFailed(true)}
            // 넓은 화면에서는 한 화면에 다 들어오게 높이를 제한한다(그래야 자동 축소가 단추까지 줄이지 않는다).
            className="mx-auto block max-w-full rounded-md split:max-h-[calc(100dvh-10.5rem)]"
        />
    );
}
