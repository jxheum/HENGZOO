"use client";

import { IconMinus, IconPlus } from "./icons";

/** 개수 고르기. −/+ 단추와 방향키로 바꾼다. */
export function Stepper({
    value,
    min,
    max,
    onChange,
    label,
    unit,
}: {
    value: number;
    min: number;
    max: number;
    onChange: (next: number) => void;
    label: string;
    unit?: string;
}) {
    const clamp = (n: number) => Math.min(max, Math.max(min, n));
    const btn =
        "press grid size-12 place-items-center rounded-full bg-paper text-ink shadow-card hover:text-blue-strong disabled:text-ink-4 disabled:shadow-none disabled:bg-transparent";
    return (
        <div className="flex items-center justify-between gap-3 rounded-xl bg-canvas p-2">
            <button
                type="button"
                className={btn}
                onClick={() => onChange(clamp(value - 1))}
                disabled={value <= min}
                aria-label="하나 줄이기"
            >
                <IconMinus size={18} />
            </button>
            <div className="text-center">
                <div
                    role="spinbutton"
                    tabIndex={0}
                    aria-label={label}
                    aria-valuenow={value}
                    aria-valuemin={min}
                    aria-valuemax={max}
                    aria-valuetext={`${value}${unit ?? ""}`}
                    onKeyDown={(e) => {
                        if (e.key === "ArrowUp" || e.key === "ArrowRight") {
                            e.preventDefault();
                            onChange(clamp(value + 1));
                        } else if (e.key === "ArrowDown" || e.key === "ArrowLeft") {
                            e.preventDefault();
                            onChange(clamp(value - 1));
                        } else if (e.key === "Home") {
                            e.preventDefault();
                            onChange(min);
                        } else if (e.key === "End") {
                            e.preventDefault();
                            onChange(max);
                        }
                    }}
                    className="min-w-[6rem] rounded-md px-2 text-center tabular-nums"
                >
                    <span className="text-[32px] font-bold leading-none tracking-tight">{value}</span>
                    {unit && <span className="ml-1 text-[15px] font-semibold text-ink-2">{unit}</span>}
                </div>
                {max > 1 && unit === "문제" && (
                    <button
                        type="button"
                        className="mt-1 text-sm font-medium text-blue-strong disabled:text-ink-3"
                        disabled={value >= max}
                        onClick={() => onChange(max)}
                    >
                        최대 {max}개
                    </button>
                )}
            </div>
            <button
                type="button"
                className={btn}
                onClick={() => onChange(clamp(value + 1))}
                disabled={value >= max}
                aria-label="하나 늘리기"
            >
                <IconPlus size={18} />
            </button>
        </div>
    );
}
