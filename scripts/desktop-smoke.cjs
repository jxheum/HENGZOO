const { _electron: electron } = require("playwright-core");
const path = require("path"),
    fs = require("fs"),
    assert = require("node:assert/strict");
const prefix = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "hengzoo-e2e-"));
const packaged = process.env.HENGZOO_TEST_EXECUTABLE;
const config = {
    executablePath: packaged || require("electron"),
    args: [
        ...(packaged && process.platform === "darwin" ? [] : ["--disable-gpu"]),
        "--user-data-dir=" + prefix,
        ...(packaged ? [] : ["."]),
    ],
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
    assert.equal(await p.title(), "문제은행ZOO");
    const logo = p.getByRole("link", { name: "문제은행ZOO 처음으로" }).locator("img");
    assert.equal(await logo.getAttribute("src"), "/zoo.svg");
    await logo.evaluate(i => i.decode());
    assert.equal((await fetch(p.url())).status, 403);
    return { app, p };
}
(async () => {
    let { app, p } = await launch();
    try {
        if (process.argv.includes("--startup-only")) {
            assert.equal(await app.evaluate(({ app }) => app.isPackaged), true);
            console.log("Packaged app startup OK");
            return;
        }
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
        await p.locator("input[accept='.json']").setInputFiles({
            name: "기록.json",
            mimeType: "application/json",
            buffer: Buffer.from(JSON.stringify(data)),
        });
        await p.getByText(/기록을 합쳤습니다/).waitFor();
        await p
            .getByRole("link", { name: /라이브러리/ })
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
            .getByRole("link", { name: /라이브러리/ })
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
        const origin = new URL(p.url()).origin;
        const button = (name) => p.getByRole("button", { name, exact: true });
        await p.goto(origin + "/?mock=1&subject=career");
        await p.getByRole("button",{name:/출제 참고 자료/}).click();
        await p.locator("dialog summary").click();
        const revised=p.getByRole("checkbox",{name:/10월 고2 학평/});
        assert.ok(await revised.isChecked());
        await revised.uncheck();
        await button("선택 완료").click();
        await p.getByRole("button",{name:/기출 24회/}).waitFor();
        await button("단원 추가").click();
        await p.getByLabel("대단원", { exact: true }).first().selectOption({ index: 1 });
        await p.getByLabel("대단원", { exact: true }).last().selectOption({ index: 2 });
        await p.locator("form fieldset").first().getByRole("button", { name: "하나 늘리기" }).click();
        await button("문제 만들기 · 총 3문항").click();
        await p.locator(".wave").waitFor();
        await p.locator(".live-caret").waitFor();
        await p.getByText("3 / 3문항 완료").waitFor();
        await button("선지 해석하기").click();
        await button("3문항 분석 시작").waitFor();
        await p.getByRole("checkbox",{name:"2번 문제"}).uncheck();
        await button("2문항 분석 시작").click();
        await p.getByText(/선지 분석 2 \/ 3 완료/).waitFor();
        await button("2").click();
        assert.equal(await p.getByText("저장된 분석 보기").count(),0);
        await button("3").click();
        await p.getByText("저장된 분석 보기").waitFor();
        assert.equal(await button("3").getAttribute("aria-current"), "page");
        await p.getByRole("link", { name: "라이브러리", exact: true }).click();
        await p.getByRole("link", { name: "기출", exact: true }).click();
        await button("문제은행에서 문제 만들기").click();
        await p.getByRole("dialog").getByRole("checkbox").first().check();
        await p.getByRole("dialog").getByRole("checkbox").nth(1).check();
        await button("선택한 원문으로 시험지 만들기").click();
        await p.getByText("2 / 2문항 완료").waitFor();
        await p.getByRole("link", { name: "설정", exact: true }).click();
        await p.getByRole("switch",{name:"출제 후 선지 자동 분석"}).check();
        await button("다크").click();
        await p.reload();
        await p.locator('html[data-theme="dark"]').waitFor();
        await p.goto(origin + "/?subject=career");
        await p.locator('input[aria-label="문제 사진 파일"]').setInputFiles("public/textbook/p-001.jpg");
        await button("하나 늘리기").first().click();
        await button("문제 만들기 · 총 2문항").click();
        await p.locator(".wave").waitFor();
        const photoUrl = p.url();
        await p.getByRole("link", { name: "설정", exact: true }).click();
        const notice = p.getByRole("complementary", { name: "백그라운드 출제" });
        await notice.getByRole("link", { name: /출제 중/ }).waitFor();
        await notice.getByRole("link", { name: /출제 완료.*2\/2문항/ }).click();
        await p.waitForURL(photoUrl);
        await notice.waitFor({ state: "hidden" });
        console.log("background completion and return from settings OK");
        await p.getByText("2 / 2문항 완료").waitFor();
        await p.getByText(/선지 분석 2 \/ 2 완료/).waitFor();
        await p.goto(origin + "/?subject=elective");
        await button("교과서 선택").click();
        await button("보관함에서 선택").click();
        await p
            .getByRole("button", { name: /자료구조 교과서/ })
            .first()
            .click();
        await button("문제 5개 만들기").click();
        await p.locator(".wave").waitFor();
        const electiveUrl = p.url();
        await p.getByRole("link", { name: "문제은행ZOO 처음으로" }).click();
        const dock = p.getByRole("complementary", { name: "백그라운드 출제" });
        await dock.getByRole("link", { name: /출제 중/ }).click();
        await p.waitForURL(electiveUrl);
        await dock.waitFor({ state: "hidden" });
        await p.getByText("5 / 5문항 완료").waitFor();
        await p.getByText(/선지 분석 5 \/ 5 완료/).waitFor();
        await p.getByText("저장된 분석 보기").click();
        await p.getByRole("button",{name:/한 문제 더/}).click();
        await p.getByText("6 / 6문항 완료").waitFor();
        assert.equal(await button("6").getAttribute("aria-current"), "page");
        console.log("references, live draft, manual/auto analysis, append OK");
        console.log("multi-unit, pagination, practice, dark theme, photo, elective OK");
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
