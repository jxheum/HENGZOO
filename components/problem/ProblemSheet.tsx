"use client";

import { useState } from "react";
import { cn } from "@/lib/cn";
import { circled, plainText } from "@/lib/client/format";
import type { Judgement, Material, MaterialBlock, Problem, TableData } from "@/lib/types";
import { RichText } from "@/components/ui/RichText";
import { VerdictMark } from "@/components/ui/Marks";
import { selectionKey, type Selection } from "@/components/analysis/selection";

type Verdict = Judgement["verdict"];

export interface SheetInteraction {
    selection: Selection | null;
    onSelect: (s: Selection) => void;
    /** 이미 눌러 본 대상의 판정. 안 눌러 봤으면 undefined. */
    verdictOf: (s: Selection) => Verdict | undefined;
    /** 읽는 법 분석이 있는 자료 id. */
    readableMaterials: Set<string>;
    /** 정답을 보여 달라고 했을 때만 번호가 들어온다. */
    answer: number | null;
}

/**
 * 문제지 한 문항. 수능 문제지의 조판(명조, 테두리 상자, 〈보 기〉)을 따른다.
 * interaction 을 주면 선지·보기 항목·자료를 누를 수 있다.
 */
export function ProblemSheet({
    problem,
    number,
    interaction,
}: {
    problem: Problem;
    number?: number;
    interaction?: SheetInteraction;
}) {
    const short = problem.choices.every((c) => plainText(c.text).length <= 9);

    return (
        <article className="sheet">
            <h2 className="flex gap-[0.45em] font-[inherit] text-[1em] font-normal">
                {number !== undefined && (
                    <span className="shrink-0 font-sans font-bold tabular-nums">{number}.</span>
                )}
                <span>
                    <RichText text={problem.stem} />
                    {problem.points ? (
                        <span className="whitespace-nowrap"> [{problem.points}점]</span>
                    ) : null}
                </span>
            </h2>

            {problem.materials.map((m) => (
                <MaterialView key={m.id} material={m} interaction={interaction} />
            ))}

            <ol
                className={cn(
                    "mt-4 list-none p-0",
                    short ? "flex flex-wrap gap-x-7 gap-y-1" : "space-y-[0.2em]",
                )}
            >
                {problem.choices.map((c) => {
                    const sel: Selection = { kind: "choice", no: c.no };
                    const body = (
                        <>
                            <span className="relative shrink-0">
                                {circled(c.no)}
                                {interaction?.answer === c.no && <AnswerRing />}
                            </span>
                            <span>
                                <span className="hl">
                                    <RichText text={c.text} />
                                </span>
                                <Mark verdict={interaction?.verdictOf(sel)} />
                            </span>
                        </>
                    );
                    return (
                        <li key={c.no}>
                            {interaction ? (
                                <button
                                    type="button"
                                    className="hl-target flex gap-[0.4em] rounded-xs text-left"
                                    data-sel={selectionKey(sel)}
                                    aria-pressed={selectionKey(interaction.selection) === selectionKey(sel)}
                                    onClick={() => interaction.onSelect(sel)}
                                >
                                    {body}
                                </button>
                            ) : (
                                <div className="flex gap-[0.4em]">{body}</div>
                            )}
                        </li>
                    );
                })}
            </ol>
        </article>
    );
}

function Mark({ verdict }: { verdict: Verdict | undefined }) {
    if (!verdict || verdict === "na") return null;
    return <VerdictMark verdict={verdict} size={15} className="ml-[0.45em] inline-block align-[-0.12em]" />;
}

/** 정답 번호에 빨간펜으로 친 동그라미. */
function AnswerRing() {
    return (
        <svg
            viewBox="0 0 40 40"
            className="pointer-events-none absolute left-1/2 top-1/2 size-[2.1em] -translate-x-1/2 -translate-y-[52%] text-red"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            role="img"
            aria-label="정답"
        >
            <path
                d="M21 4.5c9.5 0.4 15.2 7 14.6 15.8C35 29.6 28.2 35.8 19 35.4 10.4 35 4.2 28.6 4.8 19.4 5.4 10.6 12.4 4.6 22.6 5.6"
                pathLength={100}
                strokeDasharray={100}
                className="animate-[draw_0.45s_ease-out_both]"
            />
        </svg>
    );
}

// ───────────────────────── 자료 ─────────────────────────

/** 서버는 꺾쇠를 떼고 "보기" 로 준다. 띄어 쓴 "보 기" 도 같은 것으로 본다. */
export function isBogi(label: string | undefined): boolean {
    return label?.replace(/[\s<>〈〉]/g, "") === "보기";
}

function isBareTable(m: Material): boolean {
    return !m.label && m.blocks.length === 1 && m.blocks[0].kind === "table";
}

function MaterialView({ material, interaction }: { material: Material; interaction?: SheetInteraction }) {
    const sel: Selection = { kind: "material", materialId: material.id };
    const readable = Boolean(interaction?.readableMaterials.has(material.id));
    const selected = readable && selectionKey(interaction?.selection ?? null) === selectionKey(sel);
    const bare = isBareTable(material);
    const label = isBogi(material.label) ? "〈보 기〉" : material.label;

    return (
        <div
            className={cn(
                "group/mat relative mt-4",
                !bare && "border border-ink px-[1em] pb-[0.6em] pt-[0.75em]",
                label && "mt-6",
                readable && "cursor-pointer",
                selected && (bare ? "" : "shadow-[0_0_0_3px_var(--color-marker)]"),
            )}
            onClick={
                readable
                    ? (e) => {
                          // 안쪽의 다른 단추(보기 항목)를 누른 것은 그쪽에서 처리한다.
                          if ((e.target as HTMLElement).closest("button")) return;
                          interaction?.onSelect(sel);
                      }
                    : undefined
            }
        >
            {label && (
                <span className="absolute left-1/2 top-0 -translate-x-1/2 -translate-y-1/2 whitespace-nowrap bg-paper px-[0.6em] leading-none">
                    {label}
                </span>
            )}
            {readable && (
                <button
                    type="button"
                    data-read
                    aria-pressed={selected}
                    onClick={() => interaction?.onSelect(sel)}
                    className={cn(
                        "press absolute right-2 top-0 -translate-y-1/2 rounded-full px-2.5 py-[5px] font-sans text-[12px] font-semibold leading-none tracking-normal",
                        // 테두리 선 위에 얹히므로 흰 띠로 선을 끊는다.
                        "shadow-[0_0_0_3px_var(--color-paper)]",
                        selected
                            ? "bg-marker text-ink"
                            : "bg-blue-soft text-blue-strong group-hover/mat:bg-[#d9eaff] hover:bg-[#d9eaff]",
                        bare && "right-0 -top-1.5 -translate-y-full",
                    )}
                >
                    읽는 법
                </button>
            )}
            <div className={cn("space-y-[0.35em]", bare && selected && "shadow-[0_0_0_3px_var(--color-marker)]")}>
                {material.blocks.map((b, i) => (
                    <BlockView key={i} block={b} materialId={material.id} interaction={interaction} />
                ))}
            </div>
        </div>
    );
}

function BlockView({
    block,
    materialId,
    interaction,
}: {
    block: MaterialBlock;
    materialId: string;
    interaction?: SheetInteraction;
}) {
    switch (block.kind) {
        case "text":
            return <TextBlock text={block.text} />;
        case "dialog":
            return (
                <div className="space-y-[0.15em]">
                    {block.lines.map((l, i) => (
                        <p key={i} className="flex gap-[0.5em]">
                            <span className="shrink-0 whitespace-nowrap">{l.speaker}:</span>
                            <span>
                                <RichText text={l.text} />
                            </span>
                        </p>
                    ))}
                </div>
            );
        case "table":
            return <TableView table={block.table} />;
        case "items":
            return (
                <ul className="list-none space-y-[0.1em] p-0">
                    {block.items.map((it) => {
                        const sel: Selection = { kind: "item", materialId, label: it.label };
                        const body = (
                            <>
                                <span className="shrink-0">{it.label}.</span>
                                <span>
                                    <span className="hl">
                                        <RichText text={it.text} />
                                    </span>
                                    <Mark verdict={interaction?.verdictOf(sel)} />
                                </span>
                            </>
                        );
                        return (
                            <li key={it.label}>
                                {interaction ? (
                                    <button
                                        type="button"
                                        className="hl-target flex gap-[0.4em] rounded-xs text-left"
                                    data-sel={selectionKey(sel)}
                                        aria-pressed={selectionKey(interaction.selection) === selectionKey(sel)}
                                        onClick={() => interaction.onSelect(sel)}
                                    >
                                        {body}
                                    </button>
                                ) : (
                                    <div className="flex gap-[0.4em]">{body}</div>
                                )}
                            </li>
                        );
                    })}
                </ul>
            );
        case "image":
            return <ImageBlock src={block.src} alt={block.alt} />;
    }
}

// ───────────────────────── 글 블록 (코드 포함) ─────────────────────────

const HANGUL = /[\u3131-\u318e\uac00-\ud7a3]/;
const CODE_START =
    /^(?:#include|import |from |def |class |return\b|if\b|else\b|elif\b|for\b|while\b|do\b|switch\b|case\b|break\b|continue\b|print\b|printf\b|int |char |float |double |void |long |struct |typedef |public |private |static |const |let |var |function |SELECT\b|INSERT\b|UPDATE\b|DELETE\b|CREATE\b|FROM\b|WHERE\b)/;

/** 한 줄이 코드처럼 보이는지. 뒤에 붙은 주석(// …, # …)은 빼고 본다. */
function looksLikeCode(line: string): boolean {
    const bare = line.replace(/\s*(?:\/\/|#(?!include)).*$/, "").trimEnd();
    const t = bare.trim();
    if (!t) return false;
    if (HANGUL.test(t)) return false;
    if (/^[{}]+;?$/.test(t)) return true;
    if (CODE_START.test(t)) return true;
    if (/[;{}:]$/.test(t)) return true;
    if (/^[\w.\[\]]+\s*(?:[-+*/%]?=|\+\+|--)/.test(t)) return true; // 대입
    if (/^[\w.]+\(.*\)$/.test(t)) return true; // 함수 호출
    return /^\s{2,}\S/.test(bare) && /[()=\[\]<>]/.test(t);
}

/** 글을 (보통 글 / 코드) 덩어리로 나눈다. 코드 사이의 빈 줄은 코드에 붙인다. */
function splitCode(text: string): { code: boolean; lines: string[] }[] {
    const lines = text.replace(/\t/g, "    ").split("\n");
    const flags = lines.map(looksLikeCode);
    // 대부분이 코드인 블록은 통째로 코드로 본다(주석만 있는 줄, 한글이 섞인 줄 포함).
    const filled = lines.filter((l) => l.trim()).length;
    const hits = flags.filter(Boolean).length;
    if (filled >= 2 && hits / filled >= 0.6) return [{ code: true, lines }];

    const groups: { code: boolean; lines: string[] }[] = [];
    lines.forEach((line, i) => {
        let code = flags[i];
        if (!line.trim()) {
            // 빈 줄: 앞뒤가 모두 코드면 코드에 포함
            const next = flags.slice(i + 1).find((_, k) => lines[i + 1 + k].trim());
            code = Boolean(groups.at(-1)?.code && next);
        }
        const last = groups.at(-1);
        if (last && last.code === code) last.lines.push(line);
        else groups.push({ code, lines: [line] });
    });
    return groups;
}

/**
 * 자료 속 글. 줄바꿈과 들여쓰기를 그대로 살리고(pre-wrap), 코드처럼 보이는 줄은 고정폭 글꼴로 보여 준다.
 * 코드 안에서는 밑줄 표시(<u>)를 해석하지 않는다(코드의 꺾쇠와 헷갈리지 않게).
 */
function TextBlock({ text }: { text: string }) {
    const groups = splitCode(text);
    if (groups.length === 1 && !groups[0].code) {
        return (
            <p className="whitespace-pre-wrap">
                <RichText text={text} />
            </p>
        );
    }
    return (
        <div className="space-y-[0.35em]">
            {groups.map((g, i) =>
                g.code ? (
                    <pre
                        key={i}
                        className="overflow-x-auto whitespace-pre font-mono text-[0.9em] leading-[1.6] tracking-normal [tab-size:4]"
                    >
                        {g.lines.join("\n")}
                    </pre>
                ) : g.lines.join("").trim() ? (
                    <p key={i} className="whitespace-pre-wrap">
                        <RichText text={g.lines.join("\n")} />
                    </p>
                ) : null,
            )}
        </div>
    );
}

function TableView({ table }: { table: TableData }) {
    const cell = "border border-ink px-[0.7em] py-[0.22em] align-middle";
    return (
        <div className="overflow-x-auto">
            <table className="w-full border-collapse text-[0.94em] leading-[1.6]">
                {table.caption && (
                    <caption className="caption-top pb-[0.4em] text-center font-semibold">
                        <RichText text={table.caption} />
                    </caption>
                )}
                {table.headers && (
                    <thead>
                        <tr>
                            {table.headers.map((h, i) => (
                                <th key={i} scope="col" className={cn(cell, "bg-wash text-center font-semibold")}>
                                    <RichText text={h} />
                                </th>
                            ))}
                        </tr>
                    </thead>
                )}
                <tbody>
                    {table.rows.map((row, r) => (
                        <tr key={r}>
                            {row.map((c, i) => {
                                const head = i === 0 && row.length > 1;
                                const centered = head || plainText(c).length <= 12;
                                return head ? (
                                    <th
                                        key={i}
                                        scope="row"
                                        className={cn(cell, "whitespace-nowrap text-center font-normal")}
                                    >
                                        <RichText text={c} />
                                    </th>
                                ) : (
                                    <td key={i} className={cn(cell, centered && "text-center")}>
                                        <RichText text={c} />
                                    </td>
                                );
                            })}
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
}

function ImageBlock({ src, alt }: { src: string; alt: string }) {
    const [failed, setFailed] = useState(false);
    if (!src || failed) {
        return (
            <p className="border border-dashed border-rule-2 px-3 py-2 font-sans text-[13px] text-ink-3">
                그림: {alt || "표시할 수 없음"}
            </p>
        );
    }
    // 문제지에서 잘라 온 그림. 크기를 미리 알 수 없어 next/image 대신 img 를 쓴다.
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={src} alt={alt} onError={() => setFailed(true)} className="mx-auto block max-h-[300px] w-auto" />;
}
