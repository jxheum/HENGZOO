#!/usr/bin/env node
/**
 * 산출물 화면 캡처 (poster/shots/*.png).
 * 실행 중인 사이트(기본 http://localhost:3005)를 헤드리스 Chrome 으로 열고,
 * 필요하면 버튼을 눌러 준 뒤 2배 해상도로 찍는다. 의존 패키지 없음(Node 22+ 내장 WebSocket).
 *
 *   node poster/capture.mjs            # 전부
 *   node poster/capture.mjs revision   # 이름이 맞는 것만
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HERE, "shots");
const BASE = process.env.SITE_URL ?? "http://localhost:3005";
const CHROME = process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const PORT = 9333 + Math.floor(Math.random() * 500);

/**
 * size: 뷰포트(CSS px), scale: 배율(기본 3). 뷰포트를 작게 잡고 배율을 높이면 화면 속 글자가 포스터에서 크게 보인다.
 * click: 글자가 일치하는 button/a 를 누른다.
 * 실제 데이터 화면은 ?mock=0, 선택과목 시연 화면은 ?mock=1 (mock 값은 브라우저 저장소에 남으므로 매번 명시한다).
 */
const item = (s) => encodeURIComponent(s);
const SHOTS = [
    // 높이는 오른쪽 패널의 카드와 카드 사이에서 끝나도록 맞춘 값 (잘린 카드가 보이지 않게)
    { name: "analyze", url: `/analyze?mock=0&bank=2022-csat-10&sel=${item("item:m2:ㄴ")}`, size: [1120, 741] },
    { name: "elective-analyze", url: `/analyze?mock=1&demo=ds&n=2&sel=choice:3`, size: [1120, 705] },
    { name: "elective-setup", url: `/?mock=1&subject=elective&demo=filled`, size: [1440, 900] },
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
    const only = process.argv.slice(2);
    const list = only.length ? SHOTS.filter((s) => only.includes(s.name)) : SHOTS;
    fs.mkdirSync(OUT, { recursive: true });
    const profile = fs.mkdtempSync(path.join(os.tmpdir(), "hangzoo-poster-"));
    const chrome = spawn(
        CHROME,
        [
            "--headless=new",
            "--disable-gpu",
            "--hide-scrollbars",
            "--no-first-run",
            "--no-default-browser-check",
            `--user-data-dir=${profile}`,
            `--remote-debugging-port=${PORT}`,
            "about:blank",
        ],
        { stdio: "ignore" },
    );
    try {
        let version;
        for (let i = 0; i < 50; i++) {
            try {
                version = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json();
                break;
            } catch {
                await sleep(200);
            }
        }
        if (!version) throw new Error("Chrome 디버깅 포트에 연결하지 못했어요.");
        for (const shot of list) await capture(shot);
    } finally {
        chrome.kill();
        await sleep(300);
        fs.rmSync(profile, { recursive: true, force: true });
    }
}

async function capture(shot) {
    const target = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: "PUT" })).json();
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((res, rej) => {
        ws.onopen = res;
        ws.onerror = rej;
    });
    let seq = 0;
    const pending = new Map();
    ws.onmessage = (ev) => {
        const msg = JSON.parse(ev.data);
        if (msg.id && pending.has(msg.id)) {
            const { res, rej } = pending.get(msg.id);
            pending.delete(msg.id);
            msg.error ? rej(new Error(msg.error.message)) : res(msg.result);
        }
    };
    const send = (method, params = {}) =>
        new Promise((res, rej) => {
            const id = ++seq;
            pending.set(id, { res, rej });
            ws.send(JSON.stringify({ id, method, params }));
        });
    const evaluate = async (expression) =>
        (await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })).result?.value;

    const [width, height] = shot.size;
    await send("Page.enable");
    const scale = shot.scale ?? 3;
    await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: scale, mobile: false });
    await send("Page.navigate", { url: BASE + shot.url });
    // 화면 내용이 뜰 때까지 (불러오는 동안에는 머리글만 보인다)
    let loaded = false;
    for (let i = 0; i < 100 && !loaded; i++) {
        await sleep(250);
        loaded = await evaluate(
            `document.readyState === "complete" && !document.querySelector('[role="status"]') && document.body.innerText.replace(/\\s+/g, "").length > 150`,
        );
    }
    if (!loaded) console.warn(`  ! ${shot.name}: 화면 내용이 뜨지 않았어요 (빈 화면일 수 있음)`);
    // 오른쪽 패널은 타자기 효과로 글자가 찍히고(.type-caret) 카드가 서서히 뜬다(.reveal).
    // 실제 시간으로 기다려서, 글자가 다 찍히고 전부 불투명해진 뒤에 찍는다.
    const settle = async (maxMs = 15000) => {
        const t0 = Date.now();
        let calm = 0;
        while (Date.now() - t0 < maxMs) {
            await sleep(250);
            const busy = await evaluate(`(() => {
                if (document.querySelector(".type-caret")) return true;
                if (/불러오고 있어요|불러오는 중/.test(document.body.innerText)) return true;
                for (const el of document.querySelectorAll(".reveal, .reveal-pop")) {
                    if (parseFloat(getComputedStyle(el).opacity) < 0.99) return true;
                }
                return document.getAnimations().some((a) => a.playState === "running" && a.effect && a.effect.getTiming().iterations !== Infinity);
            })()`);
            calm = busy ? 0 : calm + 1;
            if (calm >= 4) return true; // 1초 동안 조용하면 끝
        }
        console.warn(`  ! ${shot.name}: 애니메이션이 ${maxMs / 1000}초 안에 끝나지 않았어요`);
        return false;
    };
    await sleep(1500);
    await settle();
    for (const label of shot.click ?? []) {
        const ok = await evaluate(`(() => {
            const want = ${JSON.stringify(label)};
            const els = [...document.querySelectorAll("button, a, [role=button]")];
            const el = els.find((e) => e.textContent.trim() === want) ?? els.find((e) => e.textContent.replace(/\\s+/g, " ").trim().includes(want));
            if (!el) return false;
            el.click();
            return true;
        })()`);
        if (!ok) console.warn(`  ! "${label}" 버튼을 찾지 못함 (${shot.name})`);
        await sleep(800);
        await settle();
    }
    await sleep(500);
    const { data } = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
    const file = path.join(OUT, `${shot.name}.png`);
    fs.writeFileSync(file, Buffer.from(data, "base64"));
    console.log(`  ${shot.name}.png  ${width}×${height} @${scale}x`);
    await send("Page.close").catch(() => {});
    ws.close();
}

main().catch((e) => {
    console.error(e.message);
    process.exit(1);
});
