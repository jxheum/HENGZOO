"use client";

import { useStartBatch } from "@/lib/client/batches";
import { MAX_COUNT } from "@/lib/generation";
import { Stepper } from "@/components/ui/Stepper";
import { Plus, X } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { errorText, getToc, isAbort } from "@/lib/client/api";

import type { TocUnit } from "@/lib/types";
import { Button } from "@/components/ui/Button";
import { IconChevron } from "@/components/ui/icons";

type Toc = { status: "loading" } | { status: "error"; message: string } | { status: "ready"; units: TocUnit[] };

/** 단원(대단원 → 중단원, 둘 다 선택 사항)을 골라 문제를 생성한다. */
export function GenerateForm({references}:{references?:string[]}) {
    const start = useStartBatch();
    const [toc, setToc] = useState<Toc>({ status: "loading" });
    const [attempt, setAttempt] = useState(0);
    const blank = { major: "", minor: "", count: 1 };
    const [rows, setRows] = useState([blank]);
    const total = rows.reduce((n, r) => n + r.count, 0);
    function change(i: number, patch: Partial<typeof blank>) {
        setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
    }
    useEffect(() => {
        const ctrl = new AbortController();
        getToc(ctrl.signal)
            .then((units) => setToc({ status: "ready", units }))
            .catch((err) => {
                if (isAbort(err)) return;
                setToc({ status: "error", message: errorText(err, "단원 목록을 불러오지 못했어요.") });
            });
        return () => ctrl.abort();
    }, [attempt]);

    const units = toc.status === "ready" ? toc.units : [];
    const majors = units.filter((u) => u.level === 1);
    function generate() {
        const items = rows.flatMap((row) => {
            const unitId = row.minor || row.major || undefined;
            const title = units.find((u) => u.id === unitId)?.title || "전체 단원";
            return Array.from({ length: row.count }, () => ({ unitId, title }));
        });
        start({ references,items, title: [...new Set(items.map((i) => i.title))].join(" · ") });
    }
    return (
        <form
            onSubmit={(e) => {
                e.preventDefault();
                generate();
            }}
        >
            {rows.map((row, i) => {
                const minors = units.filter((u) => u.level === 2 && u.parentId === row.major);
                return (
                    <fieldset key={i} className="mb-4 grid gap-3 border-b border-rule pb-4">
                        {rows.length > 1 && (
                            <div className="toolbar">
                                <b>출제 범위 {i + 1}</b>
                                <button
                                    type="button"
                                    aria-label={`범위 ${i + 1} 삭제`}
                                    onClick={() => setRows(rows.filter((_, j) => i !== j))}
                                >
                                    <X size={18} />
                                </button>
                            </div>
                        )}
                        <UnitSelect
                            label="대단원"
                            value={row.major}
                            onChange={(major) => change(i, { major, minor: "" })}
                            disabled={toc.status !== "ready"}
                            placeholder="전체 단원"
                            options={majors}
                        />
                        <UnitSelect
                            label="중단원"
                            value={row.minor}
                            onChange={(minor) => change(i, { minor })}
                            disabled={!minors.length}
                            placeholder="대단원 전체"
                            options={minors}
                        />
                        <Stepper
                            value={row.count}
                            min={1}
                            max={MAX_COUNT - total + row.count}
                            onChange={(count) => change(i, { count })}
                            label={`범위 ${i + 1} 문항 수`}
                            unit="문제"
                        />
                    </fieldset>
                );
            })}
            <button
                type="button"
                className="control w-full"
                disabled={total >= MAX_COUNT}
                onClick={() => setRows([...rows, blank])}
            >
                <Plus size={16} />
                단원 추가
            </button>
            {toc.status === "error" && (
                <p className="mt-3 text-[13.5px] text-ink-3" role="status">
                    {toc.message}{" "}
                    <button
                        type="button"
                        className="rounded-xs font-semibold text-blue-strong underline underline-offset-2"
                        onClick={() => {
                            setToc({ status: "loading" });
                            setAttempt((n) => n + 1);
                        }}
                    >
                        다시 불러오기
                    </button>
                </p>
            )}

            <Button type="submit" size="lg" disabled={toc.status !== "ready"} className="mt-4 w-full">
                문제 만들기 · 총 {total}문항
            </Button>
        </form>
    );
}

function UnitSelect({
    label,
    value,
    onChange,
    disabled,
    placeholder,
    options,
}: {
    label: string;
    value: string;
    onChange: (v: string) => void;
    disabled: boolean;
    placeholder: string;
    options: TocUnit[];
}) {
    const id = useId();
    return (
        <div>
            <label htmlFor={id} className="mb-1.5 block text-[13.5px] font-semibold text-ink-2">
                {label}
            </label>
            <div className="relative">
                <select
                    id={id}
                    value={value}
                    disabled={disabled}
                    onChange={(e) => onChange(e.target.value)}
                    className="h-[52px] w-full cursor-pointer appearance-none truncate rounded-lg border border-transparent bg-canvas pl-4 pr-10 text-[16px] font-medium transition-colors hover:bg-rule focus-visible:border-blue focus-visible:bg-paper disabled:cursor-default disabled:text-ink-4 disabled:hover:bg-canvas"
                >
                    <option value="">{placeholder}</option>
                    {options.map((u) => (
                        <option key={u.id} value={u.id}>
                            {u.title}
                        </option>
                    ))}
                </select>
                <IconChevron
                    dir="down"
                    size={16}
                    className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-ink-3"
                />
            </div>
        </div>
    );
}
