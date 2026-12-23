/** poppler 명령(pdfinfo, pdftotext, pdftoppm, pdftohtml)을 셸 없이 실행한다. */
import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { UserError } from "../claude";

const DIRS = ["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin"];
const resolved = new Map<string, string>();

function bin(name: string): string {
    const hit = resolved.get(name);
    if (hit) return hit;
    for (const d of [...(process.env.PATH ?? "").split(path.delimiter), ...DIRS]) {
        if (!d) continue;
        const p = path.join(d, process.platform === "win32" ? name + ".exe" : name);
        try {
            fs.accessSync(p, fs.constants.X_OK);
            resolved.set(name, p);
            return p;
        } catch {
            /* 다음 */
        }
    }
    throw new UserError("PDF 처리에 Poppler가 필요해요. 설치 후 앱을 다시 실행해 주세요.", 500);
}

export interface RunResult {
    stdout: string;
    stderr: string;
}

export function run(name: string, args: string[], opts: { timeoutMs?: number; maxBuffer?: number; encoding?: "utf8" } = {}): Promise<RunResult> {
    const file = bin(name);
    return new Promise((resolve, reject) => {
        execFile(
            file,
            args,
            { timeout: opts.timeoutMs ?? 120_000, maxBuffer: opts.maxBuffer ?? 512 * 1024 * 1024, encoding: "utf8" },
            (err, stdout, stderr) => {
                if (err) {
                    const e = err as NodeJS.ErrnoException & { killed?: boolean };
                    if (e.code === "ENOENT") return reject(new UserError("서버에 PDF 처리 도구(poppler)가 없어요.", 500));
                    const msg = `${stderr || ""}`.toLowerCase();
                    if (msg.includes("incorrect password") || msg.includes("encrypted")) {
                        return reject(new UserError("암호가 걸린 PDF는 읽을 수 없어요. 암호를 푼 PDF를 올려 주세요.", 400));
                    }
                    if (e.killed) return reject(new UserError("PDF 처리 시간이 너무 오래 걸려요. 쪽수를 줄여서 올려 주세요.", 504));
                    const ue = new UserError("PDF를 읽지 못했어요. 파일이 손상되지 않았는지 확인해 주세요.", 400);
                    (ue as Error & { detail?: string }).detail = `${name} ${err.message} ${stderr}`;
                    return reject(ue);
                }
                resolve({ stdout, stderr });
            },
        );
    });
}

export interface PageBox {
    /** MediaBox [x0,y0,x1,y1] */
    media: number[];
    /** CropBox */
    crop: number[];
    rot: number;
}

export interface PdfInfo {
    pages: number;
    encrypted: boolean;
    boxes: PageBox[];
}

export async function pdfInfo(file: string, maxPages: number): Promise<PdfInfo> {
    const head = await run("pdfinfo", [file], { timeoutMs: 30_000 });
    const pages = Number(/Pages:\s+(\d+)/.exec(head.stdout)?.[1] ?? 0);
    const encrypted = /Encrypted:\s+yes/.test(head.stdout);
    const boxes: PageBox[] = [];
    if (pages > 0 && pages <= maxPages) {
        const out = await run("pdfinfo", ["-box", "-f", "1", "-l", String(pages), file], { timeoutMs: 60_000 });
        for (let i = 0; i < pages; i++) boxes.push({ media: [0, 0, 612, 792], crop: [0, 0, 612, 792], rot: 0 });
        for (const m of out.stdout.matchAll(/Page\s+(\d+)\s+(MediaBox|CropBox|rot):\s+(.*)/g)) {
            const i = Number(m[1]) - 1;
            if (!boxes[i]) continue;
            if (m[2] === "rot") boxes[i].rot = ((Math.round(Number(m[3])) % 360) + 360) % 360;
            else {
                const v = m[3].trim().split(/\s+/).map(Number);
                if (v.length === 4 && v.every(Number.isFinite)) {
                    if (m[2] === "MediaBox") boxes[i].media = v;
                    else boxes[i].crop = v;
                }
            }
        }
    }
    return { pages, encrypted, boxes };
}
