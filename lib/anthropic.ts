import Anthropic from "@anthropic-ai/sdk";

/**
 * 서버 전용 Anthropic(Claude) 클라이언트. ANTHROPIC_API_KEY 는 절대 브라우저로
 * 나가면 안 되므로 app/api 와 lib/server 안에서만 import 한다.
 */
let client: Anthropic | null = null;

export function getAnthropic(): Anthropic {
    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) {
        throw new Error(
            "ANTHROPIC_API_KEY가 설정되지 않았어요. .env.local에 키를 넣고 서버를 다시 시작해 주세요.",
        );
    }
    if (!client) client = new Anthropic({ apiKey, maxRetries: 2, timeout: 180_000 });
    return client;
}

export const CLAUDE_MODEL = "claude-opus-5-5";
