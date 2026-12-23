import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { strFromU8, unzipSync } from "fflate";
import { POST } from "../../app/api/exam/route";
import { MAX_COUNT } from "../../lib/generation";
import { careerSlot } from "../../lib/server/career-difficulty";
import { questionStyle } from "../../lib/server/question-style";

const phrase = "산길을 따라 새벽빛이 번진다";
const request = (count: number) => new Request("http://localhost/api/exam", {
    method: "POST",
    headers: {host: "localhost", origin: "http://localhost"},
    body: JSON.stringify({
        format: "docx", phrase,
        problems: Array.from({length:count}, (_, i) => ({
            stem: `문항${i + 1} <보기> & <u>밑줄</u>`, points: careerSlot(i).points,
            materials: [{id:"m1",blocks:[{kind:"table",table:{rows:[["갑","을"]]}}]}],
            choices: [{no:1,text:"선택 가"},{no:2,text:"선택 나"}],answer:1,
        })),
    }),
});

test("25 distinct format and task combinations", () => {
    assert.equal(MAX_COUNT, 25);
    assert.equal(new Set(Array.from({length:25}, (_, i) => questionStyle(i).split("번. ")[1])).size, 25);
});

test("exam download validates the count and retains the supplied template", async () => {
    for (const count of [0,26]) assert.equal((await POST(request(count))).status,400);
    const response = await POST(request(25));
    assert.equal(response.status,200);
    const original = unzipSync(await readFile("data/exam.docx"));
    const files = unzipSync(new Uint8Array(await response.arrayBuffer()));
    for (const name of Object.keys(original)) {
        if (name !== "word/document.xml") assert.deepEqual(files[name], original[name], name);
    }
    const xml = strFromU8(files["word/document.xml"]);
    const cover = strFromU8(original["word/document.xml"]).split('<w:p w14:paraId="13FD3B99"')[0];
    assert.ok(xml.startsWith(cover.replace("[필적확인란 기입]",phrase)));
    assert.equal(xml.match(/<w:sectPr\b/g)?.length,2);
    assert.equal(xml.match(/선택 나/g)?.length,25);
    assert.ok(xml.includes("문항25 &lt;보기&gt; &amp;"));
    assert.ok(xml.includes('<w:u w:val="single"/>'));
    const scores = [...xml.matchAll(/\[([\d.]+)점\]/g)].map(m => Number(m[1]));
    assert.equal(scores.length, 25);
    assert.equal(scores.reduce((sum, n) => sum + n, 0), 50);
    assert.ok(!xml.includes("정답 및 해설"));
});
