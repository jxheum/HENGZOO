import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { AsyncEntry } from "@napi-rs/keyring";
import { createChatGPT, type CredentialEncryption } from "@/vendor/siwc";

export function localRequest(headers: Pick<Headers, "get">, write: boolean) {
    const host = headers.get("host");
    if (!host || !/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host)) return false;
    const origin = headers.get("origin");
    const site = headers.get("sec-fetch-site");
    return (!site || site === "same-origin") && ((!write && !origin) || origin === "http://" + host);
}

function keychain() {
    return new AsyncEntry("HENGZOO", "chatgpt-v1", { linux: { store: "secret-service" } });
}

// The DevKit holds the connection file lock during encryption and decryption.
const credentialEncryption: CredentialEncryption = {
    id: "hengzoo-keyring-v1",
    async isAvailable() {
        await keychain().getPassword();
        return true;
    },
    async encrypt(plaintext) {
        const entry = keychain();
        let key = await entry.getPassword();
        if (!key) {
            key = randomBytes(32).toString("base64");
            await entry.setPassword(key);
        }
        const iv = randomBytes(12);
        const cipher = createCipheriv("aes-256-gcm", Buffer.from(key, "base64"), iv);
        const data = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
        return Buffer.concat([iv, cipher.getAuthTag(), data]);
    },
    async decrypt(bytes) {
        const key = await keychain().getPassword();
        if (!key) throw new Error("Missing OS key");
        const cipher = createDecipheriv("aes-256-gcm", Buffer.from(key, "base64"), bytes.subarray(0, 12));
        cipher.setAuthTag(bytes.subarray(12, 28));
        return Buffer.concat([cipher.update(bytes.subarray(28)), cipher.final()]).toString("utf8");
    },
};

const runtime = globalThis as typeof globalThis & { hengzooGPT?: ReturnType<typeof createChatGPT> };
export function chatGPT() {
    return runtime.hengzooGPT ??= createChatGPT({
        appName: "문제은행.ZOO", appId: "hengzoo", redirectPort: 0, credentialEncryption,
    });
}
