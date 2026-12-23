/** 테스트 스크립트용: .env.local 을 process.env 로 읽어 들인다. */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const file = path.join(process.cwd(), ".env.local");
if (fs.existsSync(file)) {
    for (const line of fs.readFileSync(file, "utf8").split("\n")) {
        const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
        if (!m || line.trim().startsWith("#")) continue;
        const v = m[2].replace(/^["']|["']$/g, "");
        if (!(m[1] in process.env)) process.env[m[1]] = v;
    }
}

export const OUT = process.env.OUT_DIR ?? path.join(os.tmpdir(), "hangzoo-server-test");
fs.mkdirSync(OUT, { recursive: true });
