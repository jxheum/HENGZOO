const { _electron: electron } = require("playwright-core");
const path = require("path"),
    fs = require("fs"),
    assert = require("node:assert/strict");
const prefix = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "hengzoo-e2e-"));
const packaged = process.env.HENGZOO_TEST_EXECUTABLE;
const config = {
    executablePath: packaged || require("electron"),
    args: ["--disable-gpu", "--user-data-dir=" + prefix, ...(packaged ? [] : ["."])],
    env: { ...process.env, HOME: prefix, ANTHROPIC_API_KEY: "" },
    timeout: 20000,
};
async function launch() {
    const app = await electron.launch(config);
    const p = await app.firstWindow({ timeout: 18000 });
    p.on("pageerror", (e) => console.error("page error:", e.message));
    p.on("response", (r) => {
        if (r.status() >= 400) console.log(r.status(), r.url());
    });
    p.setDefaultTimeout(13000);
    await p.getByRole("link", { name: "PDF 보관함" }).waitFor();
    assert.equal((await fetch(p.url())).status, 403);
    return { app, p };
}
(async () => {
    let { app, p } = await launch();
    try {
        await p.getByRole("link", { name: "PDF 보관함" }).click();
        await p.getByRole("button", { name: "성공적인 직업생활 펼쳐 보기" }).click();
        await p.getByRole("button", { name: "다음 쪽" }).click();
        await p.getByRole("img", { name: "2쪽" }).evaluate((i) => i.decode());
        await p.getByRole("button", { name: "닫기" }).click();
        await p.getByRole("button", { name: "PDF 추가" }).click();
        await p.getByPlaceholder("과목 이름").fill("테스트");
        await p.getByPlaceholder("책 제목", { exact: false }).fill("연습문제");
        await p.locator("input[type=file]").setInputFiles("data/raw/exams/2022-csat/problem.pdf");
        await p.getByRole("button", { name: "보관함에 저장" }).click();
        await p.getByRole("button", { name: "연습문제 펼쳐 보기" }).click();
        await p
            .getByRole("dialog")
            .getByRole("img")
            .evaluate((i) => i.decode());
        await p.getByRole("dialog").getByRole("link").click();
        await p.getByRole("heading", { name: "교과서로 문제 만들기" }).waitFor();
        await p.getByText("연습문제", { exact: false }).first().waitFor();
        console.log("PDF OK");
        await p.getByRole("link", { name: "설정", exact: true }).click();
        const question = {
            id: "example",
            problem: {
                id: "example",
                source: { type: "generated" },
                stem: "실습 문항 확인",
                materials: [],
                choices: [{ no: 1, text: "정답" }],
                answer: 1,
            },
            analysis: null,
            createdAt: new Date().toISOString(),
        };
        const data = {
            format: "hengzoo-1",
            problems: { items: [question] },
            sets: { sets: [] },
            bank: { sets: [] },
            meta: {},
            folders: { names: {}, stars: {}, locations: {} },
        };
        await p
            .locator("input[accept='.json']")
            .setInputFiles({
                name: "기록.json",
                mimeType: "application/json",
                buffer: Buffer.from(JSON.stringify(data)),
            });
        await p.getByText(/기록을 합쳤습니다/).waitFor();
        await p
            .getByRole("link", { name: /문제은행/ })
            .first()
            .click();
        await p.getByRole("checkbox", { name: /모두 선택/ }).check();
        await p.getByRole("button", { name: "새 폴더" }).click();
        await p.getByPlaceholder("폴더 이름").fill("복습");
        await p.getByRole("button", { name: "1개 이동" }).click();
        await p.getByRole("button", { name: "즐겨찾기", exact: true }).last().click();
        await app.close();
        ({ app, p } = await launch());
        await p
            .getByRole("link", { name: /문제은행/ })
            .first()
            .click();
        await p.getByRole("button", { name: "복습", exact: true }).click();
        await p.getByRole("searchbox").fill("실습");
        assert.equal(
            await p.getByRole("button", { name: "즐겨찾기", exact: true }).last().getAttribute("aria-pressed"),
            "true",
        );
        await p.getByRole("button", { name: /실습 문항 확인/ }).click();
        await p.getByText("정답 확인").click();
        await p.getByRole("dialog").getByText("1번").waitFor();
        await p.getByRole("button", { name: "닫기" }).click();

        await p.getByRole("link", { name: "PDF 보관함" }).click();
        await p.getByRole("button", { name: "연습문제 펼쳐 보기" }).waitFor();
        await p.getByRole("img", { name: "연습문제" }).evaluate((i) => i.decode());

        console.log("restart, search, folder, preview, PDF restore OK");
    } catch (e) {
        console.error(e);
        console.log((await p.locator("body").innerText()).slice(0, 700));
        process.exitCode = 1;
    } finally {
        await app.close();
        fs.rmSync(prefix, { recursive: true, force: true });
    }
})().catch((e) => {
    console.error(e);
    process.exit(1);
});
