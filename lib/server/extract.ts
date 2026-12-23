/** 시험 문항 사진 한 장 → Problem (source: upload). */
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import sharp from "sharp";
import type { Problem } from "@/lib/types";
import { structured, UserError } from "./claude";
import { readyBook } from "./books/store";
import { toProblem } from "./problem";
import { ExtractOut } from "./schemas";

const execFileP = promisify(execFile);

export const EXTRACT_MAX_BYTES = 25 * 1024 * 1024;
const MAX_EDGE = 2000;

function looksHeic(buf: Buffer, mime: string, name: string): boolean {
    if (/hei[cf]/i.test(mime) || /\.hei[cf]$/i.test(name)) return true;
    const brand = buf.subarray(4, 12).toString("latin1");
    return /^ftyp(heic|heix|hevc|hevx|mif1|msf1)/.test(brand);
}

async function heicToJpeg(buf: Buffer): Promise<Buffer> {
    // sharp 기본 빌드는 HEVC(HEIC)를 못 푼다. macOS 라면 sips 로 바꾼다.
    if (process.platform !== "darwin") {
        throw new UserError("HEIC 사진은 변환하지 못했어요. 사진을 JPG로 바꿔 다시 올려 주세요.");
    }
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "hangzoo-heic-"));
    try {
        const src = path.join(dir, "in.heic");
        const dst = path.join(dir, "out.jpg");
        await fs.writeFile(src, buf);
        await execFileP("/usr/bin/sips", ["-s", "format", "jpeg", src, "--out", dst], { timeout: 20_000 });
        return await fs.readFile(dst);
    } catch (e) {
        if (e instanceof UserError) throw e;
        throw new UserError("HEIC 사진을 변환하지 못했어요. 사진을 JPG로 바꿔 다시 올려 주세요.");
    } finally {
        await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
    }
}

/** 어떤 사진이든 EXIF 회전을 반영하고 긴 변 2000px 이하 JPEG 로. */
export async function normalizeImage(buf: Buffer, mime = "", name = ""): Promise<{ jpeg: Buffer; width: number; height: number }> {
    let input = buf;
    let img: sharp.Sharp;
    try {
        img = sharp(input, { failOn: "none" });
        await img.metadata();
    } catch {
        if (!looksHeic(buf, mime, name)) {
            throw new UserError("사진 파일을 열지 못했어요. JPG·PNG·WEBP·HEIC 사진을 올려 주세요.");
        }
        input = await heicToJpeg(buf);
        img = sharp(input, { failOn: "none" });
    }
    try {
        const out = await img
            .rotate()
            .resize({ width: MAX_EDGE, height: MAX_EDGE, fit: "inside", withoutEnlargement: true })
            .flatten({ background: "#ffffff" })
            .jpeg({ quality: 88 })
            .toBuffer({ resolveWithObject: true });
        if (out.info.width < 200 || out.info.height < 120) {
            throw new UserError("사진이 너무 작아요. 문제가 화면에 꽉 차게 다시 찍어 주세요.");
        }
        return { jpeg: out.data, width: out.info.width, height: out.info.height };
    } catch (e) {
        if (e instanceof UserError) throw e;
        if (looksHeic(buf, mime, name) && input === buf) {
            return normalizeImage(await heicToJpeg(buf), "image/jpeg", "x.jpg");
        }
        throw new UserError("사진 파일을 열지 못했어요. JPG·PNG·WEBP·HEIC 사진을 올려 주세요.");
    }
}

const SYSTEM = `너는 한국 수능 직업탐구 「성공적인 직업생활」 시험지를 옮겨 적는 전사(轉寫) 담당자다.
사용자가 시험 문항 한 개를 찍은 사진을 준다. 사진 속 문항을 한 글자도 바꾸지 말고 구조화해서 옮긴다.

판정(status):
- ok: 객관식 시험 문항 한 개가 읽을 수 있게 찍혀 있다.
- multiple: 문항이 여러 개 찍혔다. 이때도 가장 크게(가장 온전하게) 찍힌 문항 하나를 problem 에 옮기고 status 는 ok 로 둔다. 어느 것도 온전하지 않을 때만 multiple.
- unreadable: 흐리거나 잘리거나 너무 기울어 글자를 믿고 옮길 수 없다.
- not_question: 시험 문항이 아니다(교과서 본문, 풍경, 사람 등).
ok 가 아니면 reason 에 학생에게 보여 줄 한국어 한 문장을 쓰고 problem 은 null.

옮기는 규칙:
- stem(발문): 문항 번호(예: "7.")는 빼고, 배점 표시 "[3점]" 도 빼서 points 에 숫자로 넣는다. 배점 표시가 없으면 points 는 null.
- materials: 발문과 선지 사이의 자료를 나타나는 순서대로. 상자 하나(또는 <보기> 하나)가 material 하나다.
  - label: 상자 위에 붙은 이름표("보기", "자료", "(가)" 등, 꺾쇠 없이). 이름표 없는 상자는 null.
  - 블록 종류:
    - text: 줄글. 문단은 줄바꿈(\\n)으로 나눈다. 글머리 기호(•, -, ○)와 번호는 그대로 둔다.
    - dialog: "갑: …", "교사: …" 처럼 말하는 사람이 있는 대화. speaker 와 text 로 나눈다.
    - table: 표. headers 는 머리행(없으면 null), rows 는 나머지 행. 칸 수를 맞춘다. 병합된 칸은 같은 글자를 반복하지 말고 첫 칸에만 쓰고 나머지는 빈 문자열.
    - items: <보기> 안의 ㄱ. ㄴ. ㄷ. ㄹ. 처럼 하나씩 참·거짓을 따지는 항목. label 은 "ㄱ" 처럼 글자만.
    - image: 그래프·그림·도표처럼 글로 옮길 수 없는 것만. 글로 옮길 수 있는 표·글 상자는 절대 image 로 두지 않는다. alt 에는 그림이 보여 주는 내용(축, 값, 인물, 말풍선 글 등)을 문제를 푸는 데 필요한 만큼 자세히 쓰고, bbox 는 사진 전체를 0~1 로 본 그림 영역 [x0, y0, x1, y1]. 그림의 도형·선·그림 안 글자가 하나도 잘리지 않게 전체를 딱 맞게 감싸고, 그림 위아래의 줄글이나 선지는 넣지 않는다.
    - 벤 다이어그램·순서도·조직도처럼 도형 안에 글자가 들어 있는 그림도 image 로 두고, 도형 안 글자는 alt 에 빠짐없이 옮긴다.
- choices: 선지 다섯 개의 내용만. ①~⑤ 기호는 뺀다. <보기> 조합 선지는 "ㄱ, ㄴ" 처럼 쓴다.
- 밑줄 친 부분만 <u>…</u> 로 감싼다. 다른 마크업(굵게, 마크다운, HTML)은 쓰지 않는다.
- ㉠, ㉡, ⓐ, (가), A, B 같은 기호는 보이는 그대로 쓴다. 「」, ‘’, “”, · 같은 문장부호도 그대로.
- 맞춤법을 고치거나 띄어쓰기를 바꾸거나 내용을 요약하지 않는다. 안 보이는 글자를 지어내지 않는다.`;

/** 선택과목(올린 교과서) 문제 사진용: 과목을 가리지 않고, 코드는 줄바꿈·들여쓰기를 살린다. */
function bookSystem(subject: string): string {
    return (
        SYSTEM.replace(
            "너는 한국 수능 직업탐구 「성공적인 직업생활」 시험지를 옮겨 적는 전사(轉寫) 담당자다.",
            `너는 고등학교 「${subject}」 시험지·문제집을 옮겨 적는 전사(轉寫) 담당자다.`,
        ) +
        `
- 코드·의사코드는 text 블록에 넣고, 줄바꿈(\\n)과 들여쓰기(공백)를 보이는 그대로 살린다. 코드 안의 글자·기호는 고치지 않는다.
- 수식은 보이는 그대로 글자로 옮긴다(예: O(n log n), 2^10).`
    );
}

export async function extractProblem(buf: Buffer, mime = "", name = "", opts: { bookId?: string; signal?: AbortSignal } = {}): Promise<Problem> {
    if (buf.length > EXTRACT_MAX_BYTES) throw new UserError("사진 용량이 너무 커요. 25MB 이하로 올려 주세요.", 413);
    const book = opts.bookId ? readyBook(opts.bookId) : null;
    const { jpeg } = await normalizeImage(buf, mime, name);
    const { output } = await structured({
        task: "extract", signal: opts.signal, label: "extract",
        system: book ? bookSystem(book.subject) : SYSTEM,
        schema: ExtractOut,
        effort: "medium",
        maxTokens: 16000,
        content: [
            { type: "image", source: { type: "base64", media_type: "image/jpeg", data: jpeg.toString("base64") } },
            { type: "text", text: "이 사진 속 시험 문항을 규칙대로 옮겨 줘." },
        ],
    });
    if (output.status !== "ok" || !output.problem) {
        const fallback: Record<string, string> = {
            not_question: "시험 문제 사진이 아닌 것 같아요. 문제 한 개가 잘 보이게 찍어 주세요.",
            unreadable: "사진이 흐리거나 잘려서 문제를 읽지 못했어요. 밝은 곳에서 문제 한 개가 꽉 차게 다시 찍어 주세요.",
            multiple: "문제가 여러 개 찍혀 있어요. 문제 한 개만 나오게 다시 찍어 주세요.",
        };
        throw new UserError(output.reason?.trim() || fallback[output.status] || fallback.unreadable, 422);
    }
    if (output.problem.choices.length < 5) {
        throw new UserError("선지 다섯 개가 다 보이지 않아요. 선지까지 모두 나오게 다시 찍어 주세요.", 422);
    }
    const crop = async (bbox: number[] | null): Promise<string | null> => {
        if (!bbox || bbox.length !== 4) return null;
        return cropToDataUrl(jpeg, bbox);
    };
    return toProblem(output.problem, book ? { type: "upload", bookId: book.id } : { type: "upload" }, crop);
}

/**
 * 사진의 잉크(글자·선) 지도. 조명 얼룩이 있어도 되도록, 흐리게 만든 배경보다 뚜렷이 어두운 곳만 잉크로 본다.
 */
async function inkMap(jpeg: Buffer): Promise<{ ink: Uint8Array; W: number; H: number }> {
    const gray = sharp(jpeg).greyscale();
    const { data, info } = await gray.clone().raw().toBuffer({ resolveWithObject: true });
    const bg = await gray.clone().blur(25).raw().toBuffer();
    const ink = new Uint8Array(data.length);
    for (let i = 0; i < data.length; i++) ink[i] = bg[i] - data[i] > 38 ? 1 : 0;
    return { ink, W: info.width, H: info.height };
}

type Box = { left: number; top: number; right: number; bottom: number };

/**
 * 모델이 준 그림 영역은 몇 %씩 어긋나서 글자나 도형이 잘리거나 옆 줄이 딸려 오곤 한다.
 * 1) 네 변을 각각, 글자·선을 가로지르지 않는 빈 띠가 나올 때까지 옮긴다(자료 상자의 테두리 선은 넘지 않는다).
 * 2) 영역 가장자리 쪽에 상자 테두리 선이 들어와 있으면 그 선에서 자른다(선 바깥은 그림이 아니다).
 * 3) 남은 빈 여백을 걷어 낸다.
 */
export function snapToWhitespace(ink: Uint8Array, W: number, H: number, box: Box): Box {
    const b = { ...box };
    const at = (x: number, y: number) => (x >= 0 && x < W && y >= 0 && y < H ? ink[y * W + x] : 0);
    // 사진이 살짝 기울어도 선을 잡도록 위아래(좌우) 2px 을 함께 본다.
    const thick = (x: number, y: number, vertical: boolean) =>
        vertical
            ? at(x - 2, y) | at(x - 1, y) | at(x, y) | at(x + 1, y) | at(x + 2, y)
            : at(x, y - 2) | at(x, y - 1) | at(x, y) | at(x, y + 1) | at(x, y + 2);
    /** 그 세로줄이 영역 높이의 대부분을 잇는 선(상자 옆 테두리)인가 */
    const isVRule = (x: number) => {
        if (x < 0 || x >= W) return false;
        let n = 0;
        for (let y = b.top; y < b.bottom; y++) n += thick(x, y, true);
        return n >= (b.bottom - b.top) * 0.72;
    };
    /** 그 가로줄이 영역 너비의 대부분을 잇는 선(상자 위아래 테두리)인가 */
    const isHRule = (y: number) => {
        if (y < 0 || y >= H) return false;
        let n = 0;
        for (let x = b.left; x < b.right; x++) n += thick(x, y, false);
        return n >= (b.right - b.left) * 0.72;
    };

    const seekAll = () => {
        const outY = Math.round(H * 0.14);
        const outX = Math.round(W * 0.14);
        const x0 = Math.max(0, b.left - outX);
        const x1 = Math.min(W, b.right + outX);
        const y0 = Math.max(0, b.top - outY);
        const y1 = Math.min(H, b.bottom + outY);
        const vRule = new Uint8Array(W);
        const hRule = new Uint8Array(H);
        for (let x = x0; x < x1; x++) vRule[x] = isVRule(x) ? 1 : 0;
        for (let y = y0; y < y1; y++) hRule[y] = isHRule(y) ? 1 : 0;

        // 테두리 선은 빼고 센다. 잡음 몇 점은 허용.
        const blankRow = (y: number) => {
            if (y < 0 || y >= H) return true;
            let n = 0;
            for (let x = b.left; x < b.right; x++) if (!vRule[x]) n += ink[y * W + x];
            return n <= Math.max(1, (b.right - b.left) * 0.004);
        };
        const blankCol = (x: number) => {
            if (x < 0 || x >= W) return true;
            let n = 0;
            for (let y = b.top; y < b.bottom; y++) if (!hRule[y]) n += ink[y * W + x];
            return n <= Math.max(1, (b.bottom - b.top) * 0.004);
        };
        /** pos 에서 dir 쪽으로 가며 두께 gap 이상의 빈 띠(또는 테두리 선)를 찾는다. */
        const seek = (
            pos: number,
            dir: 1 | -1,
            limit: number,
            gap: number,
            blank: (p: number) => boolean,
            rule: Uint8Array,
            max: number,
        ): number | null => {
            let run = 0;
            for (let step = 0; step <= limit; step++) {
                const p = pos + dir * step;
                if (p <= 0) return 0;
                if (p >= max) return max;
                if (rule[p]) return p; // 테두리 선: 여기서 멈춘다
                if (blank(p)) {
                    run++;
                    if (run >= gap) return p - dir * Math.floor(gap / 2);
                } else run = 0;
            }
            return null;
        };
        const pick = (out: number | null, inn: number | null, cur: number) => {
            if (out === null && inn === null) return cur;
            if (out === null) return inn as number;
            if (inn === null) return out;
            // 안쪽이 확실히 가까울 때만 안쪽으로. 애매하면 바깥(잘리는 것보다 낫다).
            return Math.abs(inn - cur) * 2 < Math.abs(out - cur) ? inn : out;
        };
        const gapY = Math.max(3, Math.round(H * 0.006));
        const gapX = Math.max(3, Math.round(W * 0.006));
        const inY = Math.round(H * 0.03);
        const inX = Math.round(W * 0.03);
        const next: Box = {
            top: pick(seek(b.top, -1, outY, gapY, blankRow, hRule, H), seek(b.top, 1, inY, gapY, blankRow, hRule, H), b.top),
            bottom: pick(
                seek(b.bottom, 1, outY, gapY, blankRow, hRule, H),
                seek(b.bottom, -1, inY, gapY, blankRow, hRule, H),
                b.bottom,
            ),
            left: pick(seek(b.left, -1, outX, gapX, blankCol, vRule, W), seek(b.left, 1, inX, gapX, blankCol, vRule, W), b.left),
            right: pick(
                seek(b.right, 1, outX, gapX, blankCol, vRule, W),
                seek(b.right, -1, inX, gapX, blankCol, vRule, W),
                b.right,
            ),
        };
        assign(next);
    };
    const assign = (n: Box) => {
        b.top = Math.max(0, Math.min(n.top, H - 2));
        b.bottom = Math.max(b.top + 1, Math.min(n.bottom, H));
        b.left = Math.max(0, Math.min(n.left, W - 2));
        b.right = Math.max(b.left + 1, Math.min(n.right, W));
    };

    seekAll();
    seekAll();

    // 가장자리 쪽에 들어와 있는 테두리 선에서 자른다.
    const h = b.bottom - b.top;
    const w = b.right - b.left;
    const cut: Box = { ...b };
    for (let y = b.bottom - 1; y >= b.bottom - Math.round(h * 0.35); y--) if (isHRule(y)) cut.bottom = y - 2;
    for (let y = b.top; y < b.top + Math.round(h * 0.2); y++) if (isHRule(y)) cut.top = y + 3;
    for (let x = b.right - 1; x >= b.right - Math.round(w * 0.2); x--) if (isVRule(x)) cut.right = x - 2;
    for (let x = b.left; x < b.left + Math.round(w * 0.2); x++) if (isVRule(x)) cut.left = x + 3;
    if (cut.bottom - cut.top > h * 0.4 && cut.right - cut.left > w * 0.4) assign(cut);

    // 빈 여백 걷어 내기
    const rowEmpty = (y: number) => {
        let n = 0;
        for (let x = b.left; x < b.right; x++) n += ink[y * W + x];
        return n <= Math.max(1, (b.right - b.left) * 0.003);
    };
    const colEmpty = (x: number) => {
        let n = 0;
        for (let y = b.top; y < b.bottom; y++) n += ink[y * W + x];
        return n <= Math.max(1, (b.bottom - b.top) * 0.003);
    };
    while (b.bottom - b.top > 20 && rowEmpty(b.top)) b.top++;
    while (b.bottom - b.top > 20 && rowEmpty(b.bottom - 1)) b.bottom--;
    while (b.right - b.left > 20 && colEmpty(b.left)) b.left++;
    while (b.right - b.left > 20 && colEmpty(b.right - 1)) b.right--;
    return b;
}

async function cropToDataUrl(jpeg: Buffer, bbox: number[]): Promise<string | null> {
    const { ink, W, H } = await inkMap(jpeg);
    if (!W || !H) return null;
    const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
    const raw = {
        left: Math.round(clamp01(Math.min(bbox[0], bbox[2])) * W),
        top: Math.round(clamp01(Math.min(bbox[1], bbox[3])) * H),
        right: Math.round(clamp01(Math.max(bbox[0], bbox[2])) * W),
        bottom: Math.round(clamp01(Math.max(bbox[1], bbox[3])) * H),
    };
    if (raw.right - raw.left < 20 || raw.bottom - raw.top < 20) return null;
    const snapped = snapToWhitespace(ink, W, H, raw);
    const pad = Math.round(Math.max(W, H) * 0.008);
    const left = Math.max(0, snapped.left - pad);
    const top = Math.max(0, snapped.top - pad);
    const width = Math.min(W, snapped.right + pad) - left;
    const height = Math.min(H, snapped.bottom + pad) - top;
    if (width < 20 || height < 20) return null;
    const out = await sharp(jpeg)
        .extract({ left, top, width, height })
        .resize({ width: 1100, withoutEnlargement: true })
        .jpeg({ quality: 84 })
        .toBuffer();
    return `data:image/jpeg;base64,${out.toString("base64")}`;
}
