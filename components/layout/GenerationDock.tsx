"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { ArrowUpRight, CircleAlert, CircleCheck, LoaderCircle, X } from "lucide-react";
import { dismissBatch, useBatchNotices } from "@/lib/client/batches";

export function GenerationDock() {
    const pathname = usePathname();
    const jobs = useBatchNotices();
    const current = jobs.find((job) => pathname === "/results/" + job.id);
    const finishedHere = current && !current.running ? current.id : null;
    useEffect(() => {
        if (finishedHere) dismissBatch(finishedHere);
    }, [finishedHere]);

    const background = jobs.filter((job) => job !== current);
    if (!background.length) return null;
    return (
        <aside aria-label="백그라운드 출제" className="generation-dock">
            {background.map((job) => {
                const slots = job.slots.slice(job.offset);
                const ready = slots.filter((slot) => slot.problem).length;
                const failed = slots.filter((slot) => slot.error).length;
                const active = slots.find((slot) => !slot.error && !slot.problem);
                const status = job.running
                    ? "출제 중"
                    : job.controller.signal.aborted
                      ? "출제 취소됨"
                      : failed
                        ? ready
                            ? "일부 출제 실패"
                            : "출제 실패"
                        : "출제 완료";
                const Icon = job.running ? LoaderCircle : failed ? CircleAlert : CircleCheck;
                return (
                    <div key={job.id} className="generation-notice">
                        <Link href={"/results/" + job.id} className="block p-4">
                            <span className="flex items-center gap-2 text-sm font-semibold">
                                <Icon
                                    size={17}
                                    aria-hidden
                                    className={
                                        job.running
                                            ? "motion-safe:animate-spin text-blue"
                                            : failed
                                              ? "text-red"
                                              : "text-blue"
                                    }
                                />
                                <span aria-live="polite">
                                    {status} · {ready}/{slots.length}문항
                                </span>
                                {job.running && <ArrowUpRight size={16} className="ml-auto" aria-hidden />}
                            </span>
                            <span className="mt-1 block truncate text-sm" title={job.title}>
                                {job.title}
                            </span>
                            <span className="mt-1 block truncate text-xs text-ink-3">
                                {job.running ? (active?.stage ?? "결과 저장 중") : "결과 보기 →"}
                            </span>
                            {job.running && (
                                <span className="mt-3 block h-1 overflow-hidden rounded-full bg-blue-soft">
                                    <span
                                        className="block h-full rounded-full bg-blue transition-[width]"
                                        style={{ width: ((ready + failed) / slots.length) * 100 + "%" }}
                                    />
                                </span>
                            )}
                        </Link>
                        {!job.running && (
                            <button
                                type="button"
                                aria-label={job.title + " 출제 알림 닫기"}
                                className="absolute right-2 top-2 rounded-lg p-2 text-ink-3 hover:bg-blue-soft"
                                onClick={() => dismissBatch(job.id)}
                            >
                                <X size={16} />
                            </button>
                        )}
                    </div>
                );
            })}
        </aside>
    );
}
