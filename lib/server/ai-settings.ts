import { AsyncEntry } from "@napi-rs/keyring";
import Anthropic from "@anthropic-ai/sdk";
import { cookies, headers } from "next/headers";
import { CLAUDE_MODEL, getAnthropic } from "@/lib/anthropic";
import { localRequest } from "./chatgpt";

export const defaultProvider = () => process.env.ANTHROPIC_API_KEY ? "claude" : "chatgpt";
export const modelPattern = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,199}$/;
export function claudeEntry() {
    return new AsyncEntry("HENGZOO", "claude-api-key", { linux: { store: "secret-service" } });
}

export function localClaude(key: string) {
    return new Anthropic({ apiKey: key, baseURL: "https://api.anthropic.com", maxRetries: 2, timeout: 180_000 });
}

export async function selection(task?: import("@/lib/generation").Task) {
    let requestHeaders;
    try {
        requestHeaders = await headers();
    } catch (error) {
        // Standalone dataset scripts have no Next.js request.
        if (error instanceof Error && error.message.includes("outside a request scope")) {
            return { provider: "claude", model: CLAUDE_MODEL, ai: getAnthropic() } as const;
        }
        throw error;
    }
    if (!localRequest(requestHeaders, true)) return null;
    const prefs = await cookies();
    const provider = prefs.get("ai-provider")?.value ?? defaultProvider();
    const model = (task && prefs.get("ai-" + provider + "-" + task)?.value) || prefs.get("ai-" + provider)?.value;
    if (!model || !modelPattern.test(model)) return null;
    if (provider === "chatgpt") return { provider, model } as const;
    if (provider !== "claude") return null;
    const key = process.env.ANTHROPIC_API_KEY || await claudeEntry().getPassword().catch(() => null);
    if (!key) return null;
    return { provider, model, ai: localClaude(key) } as const;
}
