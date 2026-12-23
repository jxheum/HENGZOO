"use client";

import { useSyncExternalStore } from "react";
import type {
    Analysis,
    BankSet,
    BankState,
    BookGenerateRequest,
    Problem,
    SimilarCandidate,
} from "@/lib/types";

/**
 * 데스크톱 파일 저장소 또는 브라우저 localStorage. 로그인 없이 이 기기에만 남는다.
 *
 *   hangzoo:bank:v1       내 기출문제은행 (BankState)
 *   hangzoo:bank-meta:v1  받을 때 본 요약(시험·번호·발문·상대 난이도). 목록을 바로 그리기 위한 캐시.
 *   hangzoo:problems:v1   넣은 문제와 그 분석 + 지금 보고 있는 문제 id
 *   hangzoo:sets:v1       선택과목에서 만든 문제 세트 (문제 id 묶음)
 *   hangzoo:prefs:v1      시작 화면에서 마지막으로 고른 과목 모드·교과서
 *   hangzoo:mock          "1" 이면 시연용 고정 데이터로 동작
 */
export const STORAGE_KEYS = {
    bank: "hangzoo:bank:v1",
    bankMeta: "hangzoo:bank-meta:v1",
    problems: "hangzoo:problems:v1",
    sets: "hangzoo:sets:v1",
    prefs: "hangzoo:prefs:v1",
    mock: "hangzoo:mock",
} as const;

declare global {
    interface Window {
        hengzoo?: {
            platform: string;
            appIcon(): Promise<string | null>;
            read(key: string): string | null;
            write(key: string, value: string): boolean;
        };
    }
}
/** 이보다 긴 data URL 그림은 지난 문제에서는 저장하지 않는다. */
const MAX_DATA_URL = 120_000;

// ───────────────────────── 저장소 한 칸 ─────────────────────────

interface Store<T> {
    get(): T;
    set(next: T): void;
    subscribe(fn: () => void): () => void;
    server(): T;
}

function createStore<T>(
    key: string,
    empty: T,
    isValid: (v: unknown) => v is T,
    toDisk: (v: T) => unknown = (v) => v,
): Store<T> {
    let cache: T | undefined;
    const listeners = new Set<() => void>();

    function read(): T {
        if (typeof window === "undefined") return empty;
        try {
            const raw = window.hengzoo ? window.hengzoo.read(key) : window.localStorage.getItem(key);
            if (!raw) return empty;
            const parsed: unknown = JSON.parse(raw);
            return isValid(parsed) ? parsed : empty;
        } catch {
            return empty;
        }
    }

    function write(value: T) {
        try {
            if (window.hengzoo) {
                if (!window.hengzoo.write(key, JSON.stringify(value))) throw new Error("write failed");
            } else window.localStorage.setItem(key, JSON.stringify(toDisk(value)));
        } catch {
            window.dispatchEvent(new Event("study-storage-error"));
        }
    }

    let listening = false;
    function listen() {
        if (listening || typeof window === "undefined") return;
        listening = true;
        window.addEventListener("storage", (e) => {
            if (e.key !== key && e.key !== null) return;
            cache = read();
            listeners.forEach((fn) => fn());
        });
    }

    return {
        get() {
            if (cache === undefined) cache = read();
            return cache;
        },
        set(next) {
            cache = next;
            if (typeof window !== "undefined") write(next);
            listeners.forEach((fn) => fn());
        },
        subscribe(fn) {
            listen();
            listeners.add(fn);
            return () => listeners.delete(fn);
        },
        server: () => empty,
    };
}

function useStore<T>(store: Store<T>): T {
    return useSyncExternalStore(store.subscribe, store.get, store.server);
}

function isObject(v: unknown): v is Record<string, unknown> {
    return typeof v === "object" && v !== null;
}

/** 서버에서 그릴 때와 첫 화면 맞춤(hydration) 동안은 false. */
export function useHydrated(): boolean {
    return useSyncExternalStore(
        () => () => {},
        () => true,
        () => false,
    );
}

function newId(prefix: string): string {
    const rand =
        typeof crypto !== "undefined" && "randomUUID" in crypto
            ? crypto.randomUUID().slice(0, 8)
            : Math.random().toString(36).slice(2, 10);
    return `${prefix}-${Date.now().toString(36)}-${rand}`;
}

// ───────────────────────── 내 기출문제은행 ─────────────────────────

const EMPTY_BANK: BankState = { version: 1, sets: [] };

const bankStore = createStore<BankState>(
    STORAGE_KEYS.bank,
    EMPTY_BANK,
    (v): v is BankState =>
        isObject(v) &&
        v.version === 1 &&
        Array.isArray(v.sets) &&
        v.sets.every(
            (s) => isObject(s) && typeof s.id === "string" && Array.isArray(s.questionIds),
        ),
);

/** 세트 id → 문항 id → 받을 때의 요약. */
export type BankMeta = Record<string, Record<string, SimilarCandidate>>;

const bankMetaStore = createStore<BankMeta>(STORAGE_KEYS.bankMeta, {}, (v): v is BankMeta =>
    isObject(v),
);

export function useBank(): BankState {
    return useStore(bankStore);
}

export function useBankMeta(): BankMeta {
    return useStore(bankMetaStore);
}

export function getBank(): BankState {
    return bankStore.get();
}

/** 은행에 이미 있는 문항 id (중복 없이). */
export function bankQuestionIds(state: BankState = bankStore.get()): string[] {
    return [...new Set(state.sets.flatMap((s) => s.questionIds))];
}

/** 받은 문항을 새 세트로 넣는다. 최신 세트가 맨 앞. */
export function addBankSet(fromLabel: string, candidates: SimilarCandidate[]): BankSet {
    const set: BankSet = {
        id: newId("set"),
        createdAt: new Date().toISOString(),
        fromLabel,
        questionIds: candidates.map((c) => c.id),
    };
    const state = bankStore.get();
    bankStore.set({ version: 1, sets: [set, ...state.sets] });
    bankMetaStore.set({
        ...bankMetaStore.get(),
        [set.id]: Object.fromEntries(candidates.map((c) => [c.id, c])),
    });
    return set;
}

export function removeBankSet(setId: string): void {
    const state = bankStore.get();
    bankStore.set({ version: 1, sets: state.sets.filter((s) => s.id !== setId) });
    const meta = { ...bankMetaStore.get() };
    delete meta[setId];
    bankMetaStore.set(meta);
}

// ───────────────────────── 넣은 문제 ─────────────────────────

/** 선택과목 문제에 붙는 이름표(화면 제목용). */
export interface ProblemMeta {
    subject?: string;
    bookTitle?: string;
}

export interface StoredProblem {
    /** problem.id 와 같다. */
    id: string;
    problem: Problem;
    /** 분석이 끝나기 전에는 null. */
    analysis: Analysis | null;
    createdAt: string;
    meta?: ProblemMeta;
}

export interface ProblemsState {
    version: 1;
    /** /analyze 가 (bank 없이) 열렸을 때 보여 줄 문제. */
    currentId: string | null;
    /** 최신이 맨 앞. */
    items: StoredProblem[];
}

const EMPTY_PROBLEMS: ProblemsState = { version: 1, currentId: null, items: [] };

function stripHeavyImages(problem: Problem): Problem {
    let changed = false;
    const materials = problem.materials.map((m) => ({
        ...m,
        blocks: m.blocks.map((b) => {
            if (b.kind === "image" && b.src.startsWith("data:") && b.src.length > MAX_DATA_URL) {
                changed = true;
                return { ...b, src: "" };
            }
            return b;
        }),
    }));
    return changed ? { ...problem, materials } : problem;
}

const problemsStore = createStore<ProblemsState>(
    STORAGE_KEYS.problems,
    EMPTY_PROBLEMS,
    (v): v is ProblemsState =>
        isObject(v) &&
        v.version === 1 &&
        Array.isArray(v.items) &&
        v.items.every((i) => isObject(i) && typeof i.id === "string" && isObject(i.problem)),
    (state) => ({
        ...state,
        items: state.items.map((i) =>
            i.id === state.currentId ? i : { ...i, problem: stripHeavyImages(i.problem) },
        ),
    }),
);

export function useProblems(): ProblemsState {
    return useStore(problemsStore);
}

export function getProblems(): ProblemsState {
    return problemsStore.get();
}

/** 새로 넣은 문제를 저장하고 지금 보는 문제로 삼는다. */
export function putCurrentProblem(
    problem: Problem,
    analysis: Analysis | null = null,
    meta?: ProblemMeta,
): void {
    const state = problemsStore.get();
    const prev = state.items.find((i) => i.id === problem.id);
    const item: StoredProblem = {
        id: problem.id,
        problem,
        analysis: analysis ?? prev?.analysis ?? null,
        createdAt: prev?.createdAt ?? new Date().toISOString(),
        ...(meta ?? prev?.meta ? { meta: meta ?? prev?.meta } : {}),
    };
    const rest = state.items.filter((i) => i.id !== problem.id);
    problemsStore.set({
        version: 1,
        currentId: problem.id,
        items: [item, ...rest],
    });
}

/** 분석 결과를 붙인다. 서버가 문제를 다듬어 돌려줬으면(정답 등) 그것으로 바꾼다. */
export function saveAnalysis(previousId: string, problem: Problem, analysis: Analysis): void {
    const state = problemsStore.get();
    const prev = state.items.find((i) => i.id === previousId || i.id === problem.id);
    const item: StoredProblem = {
        id: problem.id,
        problem,
        analysis,
        createdAt: prev?.createdAt ?? new Date().toISOString(),
        ...(prev?.meta ? { meta: prev.meta } : {}),
    };
    // 자리를 바꾸지 않는다(세트 안 순서와 최근 목록 순서를 지킨다).
    const at = state.items.findIndex((i) => i.id === previousId || i.id === problem.id);
    const rest = state.items.filter((i) => i.id !== previousId && i.id !== problem.id);
    const items = at === -1 ? [item, ...rest] : [...rest.slice(0, at), item, ...rest.slice(at)];
    const wasCurrent = state.currentId === previousId || state.currentId === problem.id;
    problemsStore.set({
        version: 1,
        currentId: wasCurrent ? problem.id : state.currentId,
        items,
    });
    // 서버가 문제 id 를 바꿔 돌려줬으면 세트 쪽 id 도 맞춘다.
    if (previousId !== problem.id) {
        const data = folders.get();
        const old = "p:" + previousId;
        if (data.locations[old] || data.stars[old]) {
            const next = "p:" + problem.id;
            const locations = { ...data.locations }, stars = { ...data.stars };
            if (locations[old]) locations[next] = locations[old];
            if (stars[old]) stars[next] = true;
            delete locations[old];
            delete stars[old];
            folders.set({ ...data, locations, stars });
        }
        const sets = setsStore.get();
        if (sets.sets.some((x) => x.problemIds.includes(previousId))) {
            setsStore.set({
                version: 1,
                sets: sets.sets.map((x) => ({
                    ...x,
                    problemIds: x.problemIds.map((id) => (id === previousId ? problem.id : id)),
                })),
            });
        }
    }
}

export function setCurrentProblem(id: string): void {
    const state = problemsStore.get();
    if (state.items.some((i) => i.id === id)) {
        problemsStore.set({ ...state, currentId: id });
    }
}

export function removeProblem(id: string): void {
    const state = problemsStore.get();
    problemsStore.set({
        version: 1,
        currentId: state.currentId === id ? null : state.currentId,
        items: state.items.filter((i) => i.id !== id),
    });
}

// ───────────────────────── 선택과목 문제 세트 ─────────────────────────

export interface StoredSet {
    practice?: boolean;
    examQuestions?: Record<string,Problem>;
    /** 서버가 준 세트 id (problem.source.setId 와 같다). */
    id: string;
    bookId: string;
    subject: string;
    bookTitle: string;
    /** 세트 안 순서대로. */
    problemIds: string[];
    createdAt: string;
    /** 화면에 보일 범위. 예: "스택, 큐 · 36쪽" */
    rangeLabel: string;
    /** "한 문제 더" 를 만들 때 다시 보낼 조건(필기 사진은 다시 보내지 않는다). */
    request: BookGenerateRequest;
}

export interface SetsState {
    version: 1;
    /** 최신이 맨 앞. */
    sets: StoredSet[];
}

const EMPTY_SETS: SetsState = { version: 1, sets: [] };

const setsStore = createStore<SetsState>(
    STORAGE_KEYS.sets,
    EMPTY_SETS,
    (v): v is SetsState =>
        isObject(v) &&
        v.version === 1 &&
        Array.isArray(v.sets) &&
        v.sets.every((x) => isObject(x) && typeof x.id === "string" && Array.isArray(x.problemIds)),
);

export function useSets(): SetsState {
    return useStore(setsStore);
}

export function getSets(): SetsState {
    return setsStore.get();
}

/** 만든 세트와 그 문제들을 저장하고 첫 문제를 지금 보는 문제로 삼는다. analyses 를 주면 분석도 같이 넣는다. */
export function putProblemSet(
    set: Omit<StoredSet, "problemIds" | "createdAt"> & { createdAt?: string },
    problems: Problem[],
    analyses?: (Analysis | null)[],
): StoredSet {
    const now = set.createdAt ?? new Date().toISOString();
    const stored: StoredSet = { ...set, createdAt: now, problemIds: problems.map((p) => p.id) };
    const state = problemsStore.get();
    const ids = new Set(stored.problemIds);
    const items: StoredProblem[] = problems.map((problem, i) => {
        const prev = state.items.find((x) => x.id === problem.id);
        return {
            id: problem.id,
            problem,
            analysis: analyses?.[i] ?? prev?.analysis ?? null,
            createdAt: now,
            meta: { subject: set.subject, bookTitle: set.bookTitle },
        };
    });
    const sets = [stored, ...setsStore.get().sets.filter((x) => x.id !== stored.id)];
    const rest = state.items.filter((x) => !ids.has(x.id));
    problemsStore.set({
        version: 1,
        currentId: stored.problemIds[0] ?? state.currentId,
        items: [...items, ...rest],
    });
    setsStore.set({ version: 1, sets });
    return stored;
}

/** 세트 끝에 문제를 하나 붙이고 그 문제로 옮긴다. */
export function appendToSet(setId: string, problem: Problem): void {
    const sets = setsStore.get();
    const set = sets.sets.find((x) => x.id === setId);
    if (!set) return;
    const state = problemsStore.get();
    const item: StoredProblem = {
        id: problem.id,
        problem,
        analysis: null,
        createdAt: new Date().toISOString(),
        meta: { subject: set.subject, bookTitle: set.bookTitle },
    };
    // 같은 세트의 마지막 문제 바로 뒤에 넣는다.
    const lastId = set.problemIds[set.problemIds.length - 1];
    const at = state.items.findIndex((x) => x.id === lastId);
    const rest = state.items.filter((x) => x.id !== problem.id);
    const items = at === -1 ? [item, ...rest] : [...rest.slice(0, at + 1), item, ...rest.slice(at + 1)];
    problemsStore.set({ version: 1, currentId: problem.id, items: items });
    setsStore.set({
        version: 1,
        sets: sets.sets.map((x) => (x.id === setId ? { ...x, problemIds: [...x.problemIds, problem.id] } : x)),
    });
}

export function removeSet(setId: string): void {
    const sets = setsStore.get();
    const set = sets.sets.find((x) => x.id === setId);
    if (!set) return;
    const state = problemsStore.get();
    if (set.practice) return forgetPractice(setId);
    const ids = new Set(set.problemIds);
    problemsStore.set({
        version: 1,
        currentId: state.currentId && ids.has(state.currentId) ? null : state.currentId,
        items: state.items.filter((x) => !ids.has(x.id)),
    });
    setsStore.set({ version: 1, sets: sets.sets.filter((x) => x.id !== setId) });
}

// ───────────────────────── 시작 화면에서 고른 것 ─────────────────────────

export interface Prefs {
    autoAnalyze?: boolean;
    version: 1;
    /** career: 성공적인 직업생활, elective: 선택과목 */
    mode: "career" | "elective";
    /** 선택과목에서 마지막으로 고른 과목·교과서. */
    subject: string | null;
    bookId: string | null;
}

const DEFAULT_PREFS: Prefs = { version: 1, mode: "career", subject: null, bookId: null };

const prefsStore = createStore<Prefs>(
    STORAGE_KEYS.prefs,
    DEFAULT_PREFS,
    (v): v is Prefs => isObject(v) && v.version === 1 && (v.mode === "career" || v.mode === "elective"),
);

export function usePrefs(): Prefs {
    return useStore(prefsStore);
}

export function setPrefs(patch: Partial<Omit<Prefs, "version">>): void {
    prefsStore.set({ ...prefsStore.get(), ...patch });
}

interface Folders {
    names: Record<string, string>;
    locations: Record<string, string>;
    stars: Record<string, boolean>;
}
const folders = createStore<Folders>("hangzoo:folders:v1", { names: {}, locations: {}, stars: {} },
    (v): v is Folders => isObject(v) && isObject(v.names) && isObject(v.locations) && isObject(v.stars));
export const useFolders = () => useStore(folders);

export function nameFolder(name: string, id = newId("folder")) {
    const data = folders.get();
    const clean = name.trim().slice(0, 48);
    if (!clean || Object.entries(data.names).some(([key, n]) => key !== id && n === clean)) return null;
    folders.set({ ...data, names: { ...data.names, [id]: clean } });
    return id;
}

export function removeFolder(id: string) {
    const data = folders.get();
    const names = { ...data.names };
    delete names[id];
    const locations = Object.fromEntries(Object.entries(data.locations).filter(([, value]) => value !== id));
    folders.set({ ...data, names, locations });
}

export function moveQuestions(keys: string[], id: string) {
    const data = folders.get();
    if (id && !data.names[id]) return;
    const locations = { ...data.locations };
    for (const key of keys) {
        if (id) locations[key] = id;
        else delete locations[key];
    }
    folders.set({ ...data, locations });
}

export function toggleStar(key: string) {
    const data = folders.get();
    const stars = { ...data.stars };
    if (stars[key]) delete stars[key];
    else stars[key] = true;
    folders.set({ ...data, stars });
}

export function backupStudy() {
    return JSON.stringify({ format: "hengzoo-1", problems: problemsStore.get(), sets: setsStore.get(),
        bank: bankStore.get(), meta: bankMetaStore.get(), folders: folders.get() });
}

export function importStudy(raw: string) {
    const data = JSON.parse(raw);
    if (data?.format !== "hengzoo-1" || !Array.isArray(data.problems?.items) || !Array.isArray(data.sets?.sets) ||
        !Array.isArray(data.bank?.sets) || !isObject(data.meta) || !isObject(data.folders?.names) ||
        !isObject(data.folders?.locations) || !isObject(data.folders?.stars) ||
        !data.problems.items.every((x: StoredProblem) => typeof x?.id === "string" && typeof x.problem?.stem === "string" &&
            Array.isArray(x.problem.materials) && Array.isArray(x.problem.choices) && typeof x.createdAt === "string") ||
        !data.sets.sets.every((x: StoredSet) => Array.isArray(x?.problemIds)) ||
        !data.bank.sets.every((x: BankSet) => Array.isArray(x?.questionIds))) throw new Error("invalid backup");
    function merge<T extends { id: string }>(current: T[], incoming: T[]) {
        const ids = new Set(current.map(i => i.id));
        return [...current, ...incoming.filter(i => !ids.has(i.id))];
    }
    const current = problemsStore.get();
    problemsStore.set({ ...current, items: merge(current.items, data.problems.items) });
    setsStore.set({ version: 1, sets: merge(setsStore.get().sets, data.sets.sets) });
    bankStore.set({ version: 1, sets: merge(bankStore.get().sets, data.bank.sets) });
    bankMetaStore.set({ ...data.meta, ...bankMetaStore.get() });
    const f = folders.get();
    folders.set({ names: { ...data.folders.names, ...f.names }, locations: { ...data.folders.locations, ...f.locations },
        stars: { ...data.folders.stars, ...f.stars } });
}

/** Keep the active analysis and any previous results intact when a sibling finishes. */
export function saveBatchItem(set: StoredSet, problem: Problem, meta?: ProblemMeta) {
    const state = problemsStore.get();
    const item: StoredProblem = {
        id:problem.id, problem, analysis:null, createdAt:set.createdAt,
        meta:meta ?? {subject:set.subject, bookTitle:set.bookTitle},
    };
    problemsStore.set({...state, items:[item,...state.items.filter(i=>i.id!==problem.id)]});
    const other = setsStore.get().sets.filter(s=>s.id!==set.id);
    setsStore.set({version:1,sets:[set,...other]});
}

export function savePractice(name: string, ids: string[], examQuestions:Record<string,Problem>) {
    const set:StoredSet={id:newId("practice"),subject:"기출",bookId:"",bookTitle:name,
        rangeLabel:name,createdAt:new Date().toISOString(),request:{count:ids.length}, problemIds:ids,practice:true,examQuestions};
    setsStore.set({version:1,sets:[set,...setsStore.get().sets]});
    return set.id;
}

export function forgetPractice(id:string) {
    setsStore.set({version:1,sets:setsStore.get().sets.filter(s=>!s.practice||s.id!==id)});
}
