/**
 * ChatGPT 플랜과 Claude API의 구조화 출력 호출 공통부.
 * - 스트리밍(max_tokens 16000 초과 허용, 타임아웃 회피) + zod 스키마로 파싱
 * - 안정적인 system 프롬프트에 cache_control → 같은 지시문을 쓰는 요청끼리 캐시 공유
 * - 선택한 연결과 모델을 요청 내에서 유지한다.
 * - 빠른 모드(speed: "fast") 기본 사용(CLAUDE_FAST=0 이면 끔). 안 되면 표준 속도로 다시.
 */
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { z } from "zod";
import { CLAUDE_MODEL } from "@/lib/anthropic";
import { selection } from "./ai-settings";
import { chatGPT } from "./chatgpt";
import { gptOutput } from "./gpt-output";

export type Effort = "low" | "medium" | "high" | "xhigh" | "max";

export interface CallUsage {
    label: string;
    ms: number;
    input: number;
    cacheRead: number;
    cacheWrite: number;
    output: number;
    speed?: string;
    model?: string;
}

/** 사용자에게 그대로 보여도 되는 오류 */
export class UserError extends Error {
    constructor(
        message: string,
        public status = 400,
    ) {
        super(message);
    }
}

export interface StructuredOpts<S extends z.ZodType> {
    label: string;
    task?: import("@/lib/generation").Task;
    onDelta?: (text: string) => void;
    system: string;
    content: Anthropic.Beta.BetaContentBlockParam[];
    schema: S;
    effort?: Effort;
    maxTokens?: number;
    signal?: AbortSignal;
    /** system 프롬프트 캐시 수명. 크고 잘 안 바뀌는 프롬프트는 "1h". */
    cacheTtl?: "5m" | "1h";
}

const usageLog: CallUsage[] = [];
/** 테스트 스크립트에서 토큰 사용량을 보려고 쓰는 기록 */
export function takeUsage(): CallUsage[] {
    return usageLog.splice(0, usageLog.length);
}

/** 빠른 모드: 기본 켬(시연에서 기다리는 시간이 절반 이하). CLAUDE_FAST=0 이면 끔. */
function wantFast(): boolean {
    return process.env.CLAUDE_FAST !== "0";
}

export async function structured<S extends z.ZodType>(opts: StructuredOpts<S>): Promise<{ output: z.infer<S>; usage: CallUsage }> {
    const selected = await selection(opts.task);
    if (!selected) throw new UserError("설정에서 연결과 모델을 확인해 주세요.", 403);
    if (selected.provider === "chatgpt") {
        try {
            const result = await gptOutput(chatGPT(), selected.model, opts);
            usageLog.push(result.usage);
            return result;
        } catch (error) {
            if (opts.signal?.aborted) throw new UserError("요청이 취소됐어요.", 499);
            const { status, code } = error as { status?: number; code?: string };
            if (status === 429 || code?.includes("usage_limit")) throw new UserError("ChatGPT 플랜 사용 한도를 확인해 주세요.", 429);
            if (status === 401 || status === 403 || /sharing_not_enabled|sign_in|reauth|not_connected/.test(code ?? "")) {
                throw new UserError("설정에서 ChatGPT 로그인과 플랜 사용 동의를 확인해 주세요.", 401);
            }
            throw new UserError("ChatGPT 응답을 처리하지 못했어요. 연결과 모델의 이미지·구조화 출력 지원을 확인해 주세요.", 502);
        }
    }
    const { ai, model } = selected;
    const fast = model === CLAUDE_MODEL && wantFast();
    try {
        return await run(opts, ai, model, fast);
    } catch (e) {
        // 빠른 모드를 못 쓰는 경우(권한·전용 한도) 표준 속도로 한 번 더.
        if (fast && e instanceof Anthropic.APIError && (e.status === 429 || e.status === 400 || e.status === 403)) {
            console.warn(`[claude] ${opts.label}: fast 모드 실패(${e.status}), 표준 속도로 재시도`);
            return run(opts, ai, model, false);
        }
        // 스트림 도중 연결이 끊기면(SDK 는 이 경우 다시 시도하지 않는다) 한 번 더
        if (isDropped(e) && !opts.signal?.aborted) {
            console.warn(`[claude] ${opts.label}: 연결 끊김, 다시 시도`);
            return run(opts, ai, model, fast);
        }
        throw e;
    }
}

async function run<S extends z.ZodType>(opts: StructuredOpts<S>, ai: Anthropic, model: string, fast: boolean): Promise<{ output: z.infer<S>; usage: CallUsage }> {

    const t0 = Date.now();
    opts.onDelta?.("");
    const stream = ai.beta.messages.stream(
        {
            model,
            max_tokens: opts.maxTokens ?? 32000,
            ...(fast ? { speed: "fast" as const } : {}),
            system: [{ type: "text", text: opts.system, cache_control: { type: "ephemeral", ...(opts.cacheTtl === "1h" ? { ttl: "1h" as const } : {}) } }],
            output_config: {
                ...(model === CLAUDE_MODEL ? { effort: opts.effort ?? "medium" } : {}),
                format: betaZodOutputFormat(opts.schema),
            },
            messages: [{ role: "user", content: opts.content }],
        },
        { signal: opts.signal },
    );
    if (opts.onDelta) stream.on("text", opts.onDelta);
    const msg = await stream.finalMessage();
    const u = msg.usage;
    const usage: CallUsage = {
        label: opts.label,
        ms: Date.now() - t0,
        input: u.input_tokens,
        cacheRead: u.cache_read_input_tokens ?? 0,
        cacheWrite: u.cache_creation_input_tokens ?? 0,
        output: u.output_tokens,
        speed: (u as { speed?: string }).speed ?? undefined,
        model: msg.model,
    };
    usageLog.push(usage);
    console.log(
        `[claude] ${usage.label} ${usage.ms}ms in=${usage.input} cacheR=${usage.cacheRead} cacheW=${usage.cacheWrite} out=${usage.output}${usage.speed ? ` speed=${usage.speed}` : ""}`,
    );
    if (msg.stop_reason === "refusal") {
        throw new UserError("AI가 이 요청을 처리하지 않았어요. 다른 문제로 다시 시도해 주세요.", 422);
    }
    if (msg.stop_reason === "max_tokens") {
        throw new UserError("AI 응답이 너무 길어져 중간에 끊겼어요. 다시 시도해 주세요.", 502);
    }
    const out = msg.parsed_output;
    if (out == null) throw new UserError("AI 응답을 해석하지 못했어요. 다시 시도해 주세요.", 502);
    return { output: out as z.infer<S>, usage };
}

/** 스트리밍 중 연결이 끊긴 오류 (API 오류 아님) */
function isDropped(e: unknown): boolean {
    if (!(e instanceof Anthropic.AnthropicError) || e instanceof Anthropic.APIError) return false;
    const text = `${e.message} ${String((e as { cause?: unknown }).cause ?? "")}`;
    return /terminated|ETIMEDOUT|ECONNRESET|socket|network/i.test(text);
}

/** 어떤 오류든 사용자용 한국어 문장과 HTTP 상태로 바꾼다. */
export function toUserError(e: unknown): { message: string; status: number } {
    if (e instanceof UserError) return { message: e.message, status: e.status };
    if (e instanceof Anthropic.APIError) {
        console.error("[claude] API 오류", e.status, e.message);
        if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) {
            return { message: "AI 서비스 인증에 실패했어요. 서버의 API 키 설정을 확인해 주세요.", status: 500 };
        }
        if (e instanceof Anthropic.RateLimitError) {
            return { message: "지금 요청이 많아요. 잠시 뒤에 다시 시도해 주세요.", status: 429 };
        }
        if (e instanceof Anthropic.APIConnectionTimeoutError) {
            return { message: "AI 응답이 너무 오래 걸려요. 잠시 뒤에 다시 시도해 주세요.", status: 504 };
        }
        if (e instanceof Anthropic.APIConnectionError) {
            return { message: "AI 서버에 연결하지 못했어요. 인터넷 연결을 확인하고 다시 시도해 주세요.", status: 502 };
        }
        if (e instanceof Anthropic.BadRequestError) {
            const m = e.message.toLowerCase();
            if (m.includes("image")) return { message: "사진을 읽지 못했어요. 다른 사진으로 다시 시도해 주세요.", status: 400 };
            if (m.includes("too long") || m.includes("too large")) {
                return { message: "요청이 너무 커서 처리하지 못했어요.", status: 413 };
            }
            return { message: "AI 요청 형식에 문제가 있어요. 잠시 뒤에 다시 시도해 주세요.", status: 500 };
        }
        if ((e.status ?? 0) >= 500) {
            return { message: "AI 서버가 잠시 불안정해요. 조금 뒤에 다시 시도해 주세요.", status: 503 };
        }
        return { message: "AI 요청 중 문제가 생겼어요. 다시 시도해 주세요.", status: 500 };
    }
    if (isDropped(e)) return { message: "AI 서버와 연결이 끊겼어요. 잠시 뒤에 다시 시도해 주세요.", status: 502 };
    const msg = e instanceof Error ? e.message : String(e);
    console.error("[server] 오류", e);
    if (msg.includes("ANTHROPIC_API_KEY")) return { message: msg, status: 500 };
    if (e instanceof Error && e.name === "AbortError") return { message: "요청이 취소됐어요.", status: 499 };
    return { message: "처리 중 알 수 없는 오류가 났어요. 다시 시도해 주세요.", status: 500 };
}

export function jsonError(e: unknown): Response {
    const { message, status } = toUserError(e);
    return Response.json({ error: message }, { status });
}
