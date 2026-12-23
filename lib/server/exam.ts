import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import sharp from "sharp";
import type { MaterialBlock, Problem } from "@/lib/types";
import { DATA_DIR } from "./data";
import { UserError } from "./claude";

function escapeXml(text: string) {
    return text.replace(/[^\t\n\r\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu, "")
        .replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

function runs(text: string, properties = '<w:sz w:val="18"/><w:szCs w:val="18"/>') {
    let underline = false;
    return text.split(/(<\/?u>|\r?\n)/).map(part => {
        if (part === "<u>" || part === "</u>") {
            underline = part === "<u>";
            return "";
        }
        if (part.endsWith("\n")) return "<w:r><w:br/></w:r>";
        const line = underline ? '<w:u w:val="single"/>' : "";
        return `<w:r><w:rPr>${properties}${line}</w:rPr><w:t xml:space="preserve">${escapeXml(part)}</w:t></w:r>`;
    }).join("");
}

function paragraph(content: string, style = "af0", keep = true, before = 0) {
    const indent = style === "af" ? 280 : style === "af1" ? 240 : 0;
    return `<w:p><w:pPr><w:pStyle w:val="${style}"/><w:keepNext w:val="${+keep}"/><w:keepLines/>
        <w:snapToGrid w:val="0"/><w:spacing w:before="${before}" w:after="0" w:line="256" w:lineRule="atLeast"/>
        <w:ind w:left="${indent}" w:hanging="${indent}"/>${style === "af4" ? '<w:jc w:val="center"/>' : ""}</w:pPr>${content}</w:p>`;
}

function table(rows: string[][], properties: string, header = false) {
    const columns = Math.max(1, ...rows.map(row => row.length));
    const width = Math.floor(4080 / columns);
    const grid = `<w:gridCol w:w="${width}"/>`.repeat(columns);
    return `<w:tbl>${properties}<w:tblGrid>${grid}</w:tblGrid>` + rows.map((row, i) =>
        "<w:tr>" + Array.from({ length: columns }, (_, j) =>
            `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/>${header && !i ? '<w:shd w:fill="EEEEEE"/>' : ""}</w:tcPr>${row[j] || "<w:p/>"}</w:tc>`
        ).join("") + "</w:tr>"
    ).join("") + "</w:tbl>";
}

async function picture(src: string, id: number, files: Record<string, Uint8Array>) {
    const data = /^data:image\/(?:png|jpe?g|webp);base64,([\w+/=]+)$/.exec(src);
    const input = data ? Buffer.from(data[1], "base64")
        : /^\/exams\/[\w-]+\/[\w-]+\.png$/.test(src) ? await readFile(path.join("public", src)) : null;
    if (!input) throw new UserError("문항의 그림을 불러올 수 없어요.");
    const png = await sharp(input, { limitInputPixels: 40000000 }).resize(1200, 1800, {fit:"inside", withoutEnlargement:true}).png().toBuffer({resolveWithObject:true});
    const size = Math.min(2400000 / png.info.width, 3800000 / png.info.height);
    const extent = `cx="${Math.round(size * png.info.width)}" cy="${Math.round(size * png.info.height)}"`;
    const rel = "word/_rels/document.xml.rels";
    const name = `media/exam${id}.png`;
    files["word/" + name] = png.data;
    files[rel] = strToU8(strFromU8(files[rel]).replace("</Relationships>",
        `<Relationship Id="exam${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="${name}"/></Relationships>`));
    return paragraph(`<w:r><w:drawing><wp:inline><wp:extent ${extent}/><wp:docPr id="${id}" name="자료 ${id}"/>
        <a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">
        <pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${id}" name="${name}"/><pic:cNvPicPr/></pic:nvPicPr>
        <pic:blipFill><a:blip r:embed="exam${id}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>
        <pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext ${extent}/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>
        </pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`);
}

export async function examDocx(problems: Pick<Problem, "stem" | "materials" | "choices" | "points">[], phrase: string) {
    const files = unzipSync(await readFile(path.join(DATA_DIR, "exam.docx")));
    const xml = strFromU8(files["word/document.xml"]);
    // The supplied template has a cover, fixed sample pages and a separate answer section.
    const cover = xml.slice(0, xml.indexOf('<w:p w14:paraId="74E40650"'));
    const section = xml.match(/<w:sectPr\b.*?<\/w:sectPr>/s)?.[0];
    const tables = [...xml.matchAll(/<w:tblPr>.*?<\/w:tblPr>/gs)].map(m => m[0]);
    const box = tables.find(t => t.includes('w:w="4080"') && t.includes('<w:insideV w:val="nil"'));
    const grid = tables.find(t => t.includes('w:w="4080"') && t.includes('<w:insideV w:val="single"'));
    const number = xml.match(/<w:r><w:rPr><w:rFonts w:ascii="HY견명조"[^<]*.*?<w:t xml:space="preserve">1\. <\/w:t><\/w:r>/s)?.[0];
    if (!cover.includes("[필적확인란 기입]") || !section || !box || !grid || !number) throw new Error("Invalid exam template");
    const heading = xml.match(/<w:rPr>(<w:rFonts [^>]+\/><w:sz w:val="16"\/><w:szCs w:val="16"\/>)<\/w:rPr><w:t>구분<\/w:t>/)?.[1];
    const cell = '<w:sz w:val="16"/><w:szCs w:val="16"/>';
    let imageId = 100;
    const line = (s: string) => paragraph(runs(s));
    async function block(b: MaterialBlock): Promise<string> {
        switch (b.kind) {
            case "text": return line(b.text);
            case "dialog": return b.lines.map(l => line(l.speaker + "：" + l.text)).join("");
            case "items": return b.items.map(item => line(item.label + " " + item.text)).join("");
            case "image": return picture(b.src, imageId++, files);
            case "table": {
                const { caption, headers, rows } = b.table;
                const cells = [...(headers ? [headers] : []), ...rows].map((row, i) =>
                    row.map(text => paragraph(runs(text, i === 0 && headers ? heading ?? cell : cell), "af4"))
                );
                return (caption ? line(caption) : "") + table(cells, grid!, !!headers)
                    + '<w:p><w:pPr><w:spacing w:line="20" w:lineRule="exact"/></w:pPr></w:p>';
            }
        }
    }
    let body = "";
    for (const [i, p] of problems.entries()) {
        const stem = p.stem + (p.points != null ? ` [${p.points}점]` : "");
        body += paragraph(number.replace(">1. ", `>${i+1}. `) + runs(stem), "af", true, i ? 400 : 0);
        for (const material of p.materials) {
            let content = material.label ? line(material.label) : "";
            for (const b of material.blocks) content += await block(b);
            body += table([[content]], box);
        }
        for (const [j, c] of p.choices.entries()) {
            body += paragraph(runs("①②③④⑤"[c.no - 1] + " " + c.text, ""), "af1", j < p.choices.length - 1, j ? 0 : 60);
        }
    }
    const front = cover.replace("[필적확인란 기입]", escapeXml(phrase)).replace(/<\/w:pPr><\/w:p>$/, section + "</w:pPr></w:p>");
    const columns = section.replace("<w:titlePg/>", "").replace('w:start="0"', 'w:start="1"')
        .replace("<w:cols ", '<w:cols w:num="2" w:sep="1" ');
    files["word/document.xml"] = strToU8(front + body + columns + "</w:body></w:document>");
    return zipSync(files, {level: 1});
}

export async function examPdf(bytes: Uint8Array) {
    const dir = await mkdtemp(path.join(tmpdir(), "hengzoo-exam-"));
    const executable = process.env.SOFFICE_PATH || (process.platform === "darwin" ? "/Applications/LibreOffice.app/Contents/MacOS/soffice"
        : process.platform === "win32" ? path.join(process.env.ProgramFiles || "C:\\Program Files", "LibreOffice/program/soffice.com") : "soffice");
    try {
        const input = path.join(dir, "exam.docx");
        await writeFile(input, bytes);
        await promisify(execFile)(executable, [
            "-env:UserInstallation=" + pathToFileURL(path.join(dir, "profile")).href,
            "--headless", "--convert-to", "pdf", "--outdir", dir, input,
        ], {timeout: 90000, windowsHide: true});
        return await readFile(path.join(dir, "exam.pdf"));
    } catch {
        throw new UserError("PDF 변환에 실패했어요. LibreOffice 설치와 실행 경로를 확인해 주세요. DOCX는 바로 저장할 수 있어요.", 503);
    } finally {
        await rm(dir, {recursive:true, force:true});
    }
}
