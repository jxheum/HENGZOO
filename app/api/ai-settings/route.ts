import { AI_TASKS } from "@/lib/generation";
import { cookies } from "next/headers";
import { chatGPT, localRequest } from "@/lib/server/chatgpt";
import { claudeEntry, defaultProvider, localClaude, modelPattern } from "@/lib/server/ai-settings";

export const maxDuration = 300;

export async function POST(req: Request) {
    if (!localRequest(req.headers, true)) return Response.json({ error: "이 PC의 127.0.0.1 주소에서 열어 주세요." }, { status: 403 });
    const prefs = await cookies();
    const { action, provider = prefs.get("ai-provider")?.value ?? defaultProvider(), key } = await req.json().catch(() => ({})) ?? {};
    if (!["chatgpt", "claude"].includes(provider)) return new Response(null, { status: 400 });
    const model = prefs.get("ai-" + provider)?.value;
    const overrides=Object.fromEntries(Object.keys(AI_TASKS).map(task=>[task,prefs.get(`ai-${provider}-${task}`)?.value??""]));
    const reply = (data: object) => Response.json({ provider, model, overrides, ...data }, { headers: { "Cache-Control": "no-store" } });
    try {
        if (provider === "claude") {
            const env = process.env.ANTHROPIC_API_KEY;
            if (!env && action === "disconnect") {
                await claudeEntry().deleteCredential();
                return reply({});
            }
            const save = !env && action === "save";
            if (save && (typeof key !== "string" || !/^sk-ant-\S{10,500}$/.test(key))) return reply({ error: "Claude API 키 형식을 확인해 주세요." });
            const secret = env || (save ? key : await claudeEntry().getPassword());
            if (!secret) return reply({});
            const models = [];
            for await (const item of localClaude(secret).models.list({ limit: 100 }, { signal: req.signal })) {
                if (item.capabilities?.structured_outputs?.supported !== false && modelPattern.test(item.id)) {
                    models.push({ slug: item.id, displayName: item.display_name });
                }
            }
            if (save) await claudeEntry().setPassword(secret);
            return reply({ connected: true, env: !!env, models });
        }
        const client = chatGPT();
        if (action === "disconnect") await client.disconnect();
        if (action === "login" || action === "consent") {
            await client.signIn({ signal: req.signal, reconsent: action === "consent" });
        }
        const state = await client.getSession();
        const connected = state.status === "connected";
        const account = { connected, sharing: state.sharing, name: connected ? state.identity?.email ?? state.identity?.name : undefined };
        if (state.sharing) {
            try {
                const models = (await client.listModels({ signal: req.signal })).filter(m => modelPattern.test(m.slug));
                return reply({ ...account, models });
            } catch {
                return reply({ ...account, error: "모델을 불러오지 못했어요. 플랜 권한과 연결을 확인해 주세요." });
            }
        }
        return reply({ ...account, error: state.error?.code.startsWith("storage") ? "운영체제의 자격 증명 저장소를 확인해 주세요." : undefined });
    } catch (error) {
        const code = (error as { code?: string })?.code ?? "";
        return reply({ env: provider === "claude" && !!process.env.ANTHROPIC_API_KEY,
            error: provider === "claude" ? "Claude API 키와 네트워크, 운영체제의 자격 증명 저장소를 확인해 주세요."
            : code.startsWith("storage") ? "운영체제의 자격 증명 저장소를 확인해 주세요."
            : code === "revocation_failed" ? "로컬 연결을 해제했어요. ChatGPT 설정에서도 연결을 확인해 주세요."
            : "ChatGPT 연결을 완료하지 못했어요. 다시 시도해 주세요." });
    }
}
