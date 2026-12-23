/** 사진 → Problem 후 그림 블록을 파일로 저장: npx tsx scripts/server/test-crop.ts <사진> <출력 폴더> */
import "./env";
import fs from "node:fs";
import path from "node:path";
import { extractProblem } from "@/lib/server/extract";

async function main() {
    const [file, outDir] = process.argv.slice(2);
    fs.mkdirSync(outDir, { recursive: true });
    const p = await extractProblem(fs.readFileSync(file), "", path.basename(file));
    let n = 0;
    for (const m of p.materials)
        for (const b of m.blocks) {
            if (b.kind === "image" && b.src.startsWith("data:")) {
                const out = path.join(outDir, `${path.basename(file).replace(/\.[^.]+$/, "")}-img${++n}.jpg`);
                fs.writeFileSync(out, Buffer.from(b.src.split(",")[1], "base64"));
                console.log("image →", out, "| alt:", b.alt.slice(0, 80));
            } else console.log(m.id, b.kind, JSON.stringify(b).slice(0, 120));
        }
    console.log("stem:", p.stem);
}
main();
