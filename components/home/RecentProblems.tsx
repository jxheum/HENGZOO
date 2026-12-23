"use client";

import { useRouter } from "next/navigation";
import { problemTitle, shortWhen, snippet } from "@/lib/client/format";
import {
    removeProblem,
    removeSet,
    setCurrentProblem,
    useProblems,
    useSets,
    type StoredProblem,
    type StoredSet,
} from "@/lib/client/storage";
import { Pill } from "@/components/ui/Card";
import { IconClose } from "@/components/ui/icons";

type Entry =
    | { kind: "problem"; at: string; item: StoredProblem }
    | { kind: "set"; at: string; set: StoredSet; items: StoredProblem[] };

const CARD =
    "press block w-full rounded-xl bg-paper p-5 pr-12 text-left shadow-card hover:shadow-[0_2px_4px_rgba(25,31,40,0.05),0_10px_28px_rgba(25,31,40,0.08)]";

/**
 * 최근에 넣은 문제. 누르면 그 문제의 분석 화면으로 간다. 없으면 아무것도 그리지 않는다.
 * 선택과목에서 만든 세트는 카드 하나("자료구조 · 5문제")로 묶어 보여 준다.
 */
export function RecentProblems() {
    const router = useRouter();
    const { items } = useProblems();
    const { sets } = useSets();

    const inSet = new Set(sets.flatMap((s) => s.problemIds));
    const entries: Entry[] = [
        ...sets
            .map((set): Entry => {
                const own = set.problemIds
                    .map((id) => items.find((i) => i.id === id))
                    .filter((i): i is StoredProblem => Boolean(i));
                return { kind: "set", at: set.createdAt, set, items: own };
            })
            .filter((e) => e.kind === "set" && e.items.length > 0),
        ...items.filter((i) => !inSet.has(i.id)).map((item): Entry => ({ kind: "problem", at: item.createdAt, item })),
    ].sort((a, b) => b.at.localeCompare(a.at));

    if (entries.length === 0) return null;

    const open = (id: string) => {
        setCurrentProblem(id);
        router.push("/analyze");
    };

    return (
        <section aria-labelledby="h-recent" className="pt-12">
            <h2 id="h-recent" className="mb-3.5 text-[20px] font-bold tracking-[-0.025em]">
                최근 문제
            </h2>
            <ul className="grid list-none gap-3 p-0 split:grid-cols-2">
                {entries.slice(0, 6).map((e) =>
                    e.kind === "set" ? (
                        <li key={`set-${e.set.id}`} className="relative">
                            <button
                                type="button"
                                // 아직 분석하지 않은 첫 문제부터, 다 했으면 처음부터
                                onClick={() => open((e.items.find((i) => !i.analysis) ?? e.items[0]).id)}
                                className={CARD}
                            >
                                <span className="flex flex-wrap items-center gap-2">
                                    <Pill tone="blue">
                                        {e.set.subject} · {e.items.length}문제
                                    </Pill>
                                    <span className="text-[13px] tabular-nums text-ink-3">{shortWhen(e.at)}</span>
                                </span>
                                <span className="mt-2.5 block truncate text-[15.5px] font-medium leading-[1.55] text-ink">
                                    {e.set.rangeLabel}
                                </span>
                                <span className="mt-0.5 block truncate text-[14px] text-ink-3">
                                    {e.set.bookTitle} · 분석 {e.items.filter((i) => i.analysis).length}/{e.items.length}
                                </span>
                            </button>
                            <RemoveButton label="이 세트 지우기" onClick={() => removeSet(e.set.id)} />
                        </li>
                    ) : (
                        <li key={e.item.id} className="relative">
                            <button type="button" onClick={() => open(e.item.id)} className={CARD}>
                                <span className="flex flex-wrap items-center gap-2">
                                    <Pill tone={e.item.problem.source.type === "upload" ? "blue" : "grey"}>
                                        {e.item.meta?.subject
                                            ? `${e.item.meta.subject} · ${problemTitle(e.item.problem)}`
                                            : problemTitle(e.item.problem)}
                                    </Pill>
                                    {!e.item.analysis && <Pill tone="amber">분석 전</Pill>}
                                    <span className="text-[13px] tabular-nums text-ink-3">{shortWhen(e.at)}</span>
                                </span>
                                <span className="mt-2.5 line-clamp-2 text-[15.5px] font-medium leading-[1.55] text-ink">
                                    {snippet(e.item.problem.stem, 110)}
                                </span>
                            </button>
                            <RemoveButton label="목록에서 지우기" onClick={() => removeProblem(e.item.id)} />
                        </li>
                    ),
                )}
            </ul>
        </section>
    );
}

function RemoveButton({ label, onClick }: { label: string; onClick: () => void }) {
    return (
        <button
            type="button"
            onClick={onClick}
            aria-label={label}
            className="press absolute right-3 top-3 grid size-9 place-items-center rounded-full text-ink-4 hover:bg-canvas hover:text-ink"
        >
            <IconClose size={14} />
        </button>
    );
}
