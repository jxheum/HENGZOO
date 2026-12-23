/**
 * 선택과목 시험용 작은 교과서 PDF 만들기 (글자 층 있는 한국어 PDF).
 *   npx tsx scripts/server/make-fixture-book.ts
 * → scripts/server/fixtures/ds-mini-textbook.pdf (12쪽: 표지, 차례, 본문 10쪽)
 * → scripts/server/fixtures/ds-mini-scanned.pdf (본문 2쪽을 그림으로만 담은 스캔본 흉내)
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PDFDocument, type PDFPage, rgb } from "pdf-lib";
import { drawLines, type Fonts, layout, loadFonts, type Run } from "@/lib/server/pdf/text";

const OUT_DIR = path.join(process.cwd(), "scripts/server/fixtures");
const W = 595.28;
const H = 841.89;
const M = 64;
const COL = W - M * 2;

type Item =
    | { k: "h1"; t: string }
    | { k: "h2"; t: string }
    | { k: "p"; t: string }
    | { k: "code"; lines: string[] }
    | { k: "table"; head: string[]; rows: string[][] }
    | { k: "box"; title: string; t: string };

interface PageSpec {
    items: Item[];
    /** 오른쪽 날개(곁단) 글 */
    side?: { title: string; t: string };
}

const CHAPTERS: { title: string; pages: PageSpec[] }[] = [
    {
        title: "1. 스택",
        pages: [
            {
                items: [
                    { k: "h1", t: "1. 스택" },
                    { k: "h2", t: "1.1 스택의 개념" },
                    { k: "p", t: "스택(stack)은 자료를 차곡차곡 쌓아 올린 형태의 자료 구조로, 가장 나중에 들어간 자료가 가장 먼저 나오는 후입선출(LIFO, Last In First Out) 구조이다. 접시를 쌓아 두었다가 맨 위의 접시부터 꺼내 쓰는 것과 같다." },
                    { k: "p", t: "스택에서 자료가 들어가고 나오는 곳은 한쪽 끝뿐이며, 이 끝을 톱(top)이라고 한다. 톱은 가장 최근에 들어간 자료의 위치를 가리킨다. 스택이 비어 있을 때 톱의 값은 보통 -1로 둔다." },
                    { k: "h2", t: "1.2 스택의 연산" },
                    { k: "p", t: "스택에 자료를 넣는 연산을 푸시(push), 자료를 꺼내는 연산을 팝(pop)이라고 한다. 꺼내지 않고 맨 위의 자료를 확인만 하는 연산은 피크(peek)이다." },
                    { k: "p", t: "가득 찬 스택에 다시 푸시하면 오버플로(overflow)가 일어나고, 빈 스택에서 팝을 하면 언더플로(underflow)가 일어난다. 따라서 푸시 전에는 스택이 가득 찼는지, 팝 전에는 스택이 비었는지 검사해야 한다." },
                ],
                side: { title: "생활 속 스택", t: "웹 브라우저의 뒤로 가기 기능은 방문한 페이지를 스택에 쌓아 두고 가장 최근 페이지부터 꺼내어 보여 준다." },
            },
            {
                items: [
                    { k: "p", t: "다음은 배열로 스택을 구현한 의사 코드이다. 배열의 크기는 MAX이고, top은 처음에 -1이다." },
                    {
                        k: "code",
                        lines: [
                            "procedure push(x)",
                            "    if top = MAX - 1 then",
                            "        print \"overflow\"",
                            "    else",
                            "        top ← top + 1",
                            "        stack[top] ← x",
                            "",
                            "procedure pop()",
                            "    if top = -1 then",
                            "        print \"underflow\"",
                            "    else",
                            "        x ← stack[top]",
                            "        top ← top - 1",
                            "        return x",
                        ],
                    },
                    { k: "p", t: "스택은 함수 호출의 관리, 수식의 괄호 검사, 후위 표기식의 계산, 실행 취소(undo) 기능 등에 쓰인다. 예를 들어 괄호 검사에서는 여는 괄호를 만나면 푸시하고, 닫는 괄호를 만나면 팝하여 짝이 맞는지 확인한다." },
                    { k: "box", title: "확인 문제", t: "빈 스택에 1, 2, 3을 차례로 푸시한 뒤 팝을 두 번 하면 스택에 남는 자료는 1이다." },
                ],
            },
        ],
    },
    {
        title: "2. 큐",
        pages: [
            {
                items: [
                    { k: "h1", t: "2. 큐" },
                    { k: "h2", t: "2.1 큐의 개념" },
                    { k: "p", t: "큐(queue)는 한쪽 끝에서 자료가 들어가고 반대쪽 끝에서 자료가 나오는 자료 구조로, 먼저 들어간 자료가 먼저 나오는 선입선출(FIFO, First In First Out) 구조이다. 은행 창구에서 줄을 선 순서대로 업무를 보는 것과 같다." },
                    { k: "p", t: "큐에서 자료가 들어가는 쪽을 리어(rear), 자료가 나가는 쪽을 프런트(front)라고 한다. 자료를 넣는 연산은 인큐(enqueue), 자료를 꺼내는 연산은 디큐(dequeue)이다." },
                    { k: "h2", t: "2.2 원형 큐" },
                    { k: "p", t: "배열로 만든 선형 큐는 디큐를 반복하면 배열의 앞부분이 비어 있어도 리어가 배열의 끝에 닿아 더 이상 자료를 넣지 못하는 문제가 생긴다. 이를 해결하기 위해 배열의 처음과 끝을 이어 붙인 것처럼 쓰는 것이 원형 큐이다." },
                ],
                side: { title: "생활 속 큐", t: "프린터는 인쇄 요청을 큐에 넣어 두고 먼저 요청한 문서부터 차례로 인쇄한다." },
            },
            {
                items: [
                    { k: "p", t: "원형 큐에서는 인덱스를 증가시킬 때 나머지 연산을 사용한다. 크기가 N인 원형 큐에서 리어의 다음 위치는 (rear + 1) mod N으로 구한다." },
                    { k: "p", t: "원형 큐에서 front와 rear가 같으면 큐가 빈 상태이다. 큐가 가득 찬 상태와 빈 상태를 구분하기 위해 보통 한 칸을 비워 두고, (rear + 1) mod N이 front와 같으면 가득 찬 것으로 판단한다." },
                    { k: "h2", t: "2.3 큐의 활용" },
                    { k: "p", t: "큐는 운영 체제의 작업 스케줄링, 너비 우선 탐색(BFS), 네트워크의 패킷 대기열 등에 쓰인다. 너비 우선 탐색에서는 시작 정점을 큐에 넣은 뒤, 큐에서 정점을 하나 꺼낼 때마다 방문하지 않은 이웃 정점을 모두 큐에 넣는다." },
                    { k: "box", title: "확인 문제", t: "빈 큐에 A, B, C를 차례로 인큐한 뒤 디큐를 한 번 하면 꺼내지는 자료는 A이다." },
                ],
            },
        ],
    },
    {
        title: "3. 연결 리스트",
        pages: [
            {
                items: [
                    { k: "h1", t: "3. 연결 리스트" },
                    { k: "h2", t: "3.1 연결 리스트의 구조" },
                    { k: "p", t: "연결 리스트(linked list)는 자료를 담은 노드들을 포인터로 이어 놓은 자료 구조이다. 각 노드는 자료를 저장하는 데이터 필드와 다음 노드의 주소를 저장하는 링크 필드로 이루어진다." },
                    { k: "p", t: "연결 리스트의 첫 번째 노드를 가리키는 포인터를 헤드(head)라고 하며, 마지막 노드의 링크 필드에는 다음 노드가 없음을 뜻하는 널(null)을 저장한다." },
                    { k: "h2", t: "3.2 배열과 연결 리스트의 비교" },
                    {
                        k: "table",
                        head: ["구분", "배열", "연결 리스트"],
                        rows: [
                            ["저장 위치", "연속된 메모리", "흩어진 메모리"],
                            ["i번째 자료 접근", "O(1)", "O(n)"],
                            ["중간 삽입·삭제", "O(n)", "O(1) (위치를 알 때)"],
                            ["크기 변경", "어려움", "쉬움"],
                        ],
                    },
                ],
            },
            {
                items: [
                    { k: "h2", t: "3.3 노드의 삽입과 삭제" },
                    { k: "p", t: "노드 p 다음에 새 노드 q를 삽입하려면, 먼저 q의 링크가 p의 다음 노드를 가리키게 한 뒤 p의 링크가 q를 가리키게 한다. 순서를 바꾸면 p의 다음 노드의 주소를 잃어버린다." },
                    { k: "p", t: "노드 p 다음의 노드를 삭제하려면 p의 링크가 삭제할 노드의 다음 노드를 가리키게 하면 된다. 연결 리스트에서는 자료를 옮기지 않고 링크만 바꾸므로 삽입과 삭제가 빠르다." },
                    { k: "p", t: "마지막 노드가 다시 첫 번째 노드를 가리키는 것을 원형 연결 리스트라 하고, 각 노드가 앞 노드와 뒤 노드를 모두 가리키는 것을 이중 연결 리스트라고 한다. 이중 연결 리스트는 양방향으로 탐색할 수 있지만 링크를 저장할 공간이 더 필요하다." },
                ],
                side: { title: "더 알아보기", t: "연결 리스트로 스택을 만들면 크기 제한 없이 푸시할 수 있다. 이때 헤드가 톱의 역할을 한다." },
            },
        ],
    },
    {
        title: "4. 트리와 순회",
        pages: [
            {
                items: [
                    { k: "h1", t: "4. 트리와 순회" },
                    { k: "h2", t: "4.1 트리의 용어" },
                    { k: "p", t: "트리(tree)는 노드들이 부모와 자식 관계로 연결된 계층 구조의 자료 구조이다. 부모가 없는 맨 위의 노드를 루트(root), 자식이 없는 노드를 단말 노드 또는 리프(leaf)라고 한다." },
                    { k: "p", t: "모든 노드의 자식이 최대 두 개인 트리를 이진 트리라고 한다. 노드의 수가 n인 트리의 간선 수는 항상 n - 1이다. 루트에서 어떤 노드까지 가는 간선의 수를 그 노드의 깊이라고 한다." },
                    { k: "h2", t: "4.2 이진 트리의 순회" },
                    { k: "p", t: "트리의 모든 노드를 한 번씩 방문하는 것을 순회라고 한다. 이진 트리의 순회에는 방문 순서에 따라 전위 순회, 중위 순회, 후위 순회가 있다." },
                ],
            },
            {
                items: [
                    {
                        k: "table",
                        head: ["순회 방법", "방문 순서"],
                        rows: [
                            ["전위 순회", "루트 → 왼쪽 서브트리 → 오른쪽 서브트리"],
                            ["중위 순회", "왼쪽 서브트리 → 루트 → 오른쪽 서브트리"],
                            ["후위 순회", "왼쪽 서브트리 → 오른쪽 서브트리 → 루트"],
                        ],
                    },
                    { k: "p", t: "예를 들어 루트가 A이고, A의 왼쪽 자식이 B, 오른쪽 자식이 C, B의 왼쪽 자식이 D인 이진 트리를 생각해 보자. 이 트리를 전위 순회하면 A, B, D, C 순서로, 중위 순회하면 D, B, A, C 순서로, 후위 순회하면 D, B, C, A 순서로 방문한다." },
                    { k: "p", t: "이진 탐색 트리를 중위 순회하면 노드의 값이 오름차순으로 정렬된 순서로 방문된다. 이진 탐색 트리에서는 왼쪽 서브트리의 모든 값이 루트보다 작고, 오른쪽 서브트리의 모든 값이 루트보다 크다." },
                ],
                side: { title: "생각해 보기", t: "후위 순회는 하위 폴더를 먼저 지운 뒤 상위 폴더를 지우는 폴더 삭제에 알맞다." },
            },
        ],
    },
    {
        title: "5. 정렬",
        pages: [
            {
                items: [
                    { k: "h1", t: "5. 정렬" },
                    { k: "h2", t: "5.1 선택 정렬과 버블 정렬" },
                    { k: "p", t: "선택 정렬은 정렬되지 않은 부분에서 가장 작은 값을 찾아 정렬되지 않은 부분의 맨 앞 자료와 교환하는 과정을 반복한다. 비교 횟수는 자료의 상태와 관계없이 항상 n(n - 1)/2번이다." },
                    { k: "p", t: "버블 정렬은 서로 이웃한 두 자료를 비교하여 순서가 맞지 않으면 교환하는 과정을 반복한다. 한 회전이 끝나면 가장 큰 값이 맨 뒤로 이동한다. 한 회전 동안 교환이 한 번도 일어나지 않으면 정렬이 끝난 것이다." },
                    { k: "h2", t: "5.2 삽입 정렬" },
                    { k: "p", t: "삽입 정렬은 자료를 하나씩 꺼내어 이미 정렬된 부분의 알맞은 위치에 끼워 넣는다. 자료가 거의 정렬되어 있을 때 매우 빠르며, 이미 정렬된 자료에서는 비교 횟수가 n - 1번이다." },
                ],
            },
            {
                items: [
                    { k: "h2", t: "5.3 정렬 알고리즘의 비교" },
                    {
                        k: "table",
                        head: ["정렬", "최선", "평균", "최악"],
                        rows: [
                            ["선택 정렬", "O(n²)", "O(n²)", "O(n²)"],
                            ["버블 정렬", "O(n)", "O(n²)", "O(n²)"],
                            ["삽입 정렬", "O(n)", "O(n²)", "O(n²)"],
                            ["퀵 정렬", "O(n log n)", "O(n log n)", "O(n²)"],
                        ],
                    },
                    { k: "p", t: "퀵 정렬은 기준 값(피벗)을 정하고 피벗보다 작은 값은 왼쪽, 큰 값은 오른쪽으로 나눈 뒤 각 부분을 다시 정렬하는 분할 정복 방식이다. 평균적으로 가장 빠르지만, 피벗을 계속 최솟값이나 최댓값으로 고르면 최악의 경우 O(n²)이 된다." },
                    { k: "box", title: "확인 문제", t: "[5, 3, 4, 1]을 버블 정렬로 오름차순 정렬할 때 첫 번째 회전이 끝나면 [3, 4, 1, 5]가 된다." },
                ],
            },
        ],
    },
];

function allText(): string {
    return JSON.stringify(CHAPTERS) + "자료구조 기초 차례 고등학교 정보 교과 시험용 미니 교과서 문제은행.ZOO 확인 문제 0123456789-.";
}

async function build(): Promise<Uint8Array> {
    const doc = await PDFDocument.create();
    const fonts = await loadFonts(doc, allText());
    doc.setTitle("자료구조 기초");

    // 표지
    {
        const p = doc.addPage([W, H]);
        p.drawText("자료구조 기초", { x: M, y: H - 260, size: 36, font: fonts.bold });
        p.drawText("고등학교 정보 교과 · 시험용 미니 교과서", { x: M, y: H - 300, size: 14, font: fonts.reg, color: rgb(0.3, 0.3, 0.3) });
        p.drawText("문제은행.ZOO", { x: M, y: 90, size: 12, font: fonts.reg, color: rgb(0.4, 0.4, 0.4) });
    }
    // 차례 (인쇄 쪽 번호 = pdf 쪽 - 2)
    const tocPage = doc.addPage([W, H]);
    // 본문
    let printed = 1;
    const tocEntries: { t: string; printed: number; level: number }[] = [];
    for (const ch of CHAPTERS) {
        for (const spec of ch.pages) {
            const p = doc.addPage([W, H]);
            for (const it of spec.items) {
                if (it.k === "h1") tocEntries.push({ t: it.t, printed, level: 1 });
                if (it.k === "h2") tocEntries.push({ t: it.t, printed, level: 2 });
            }
            drawContentPage(p, spec, fonts, printed);
            printed++;
        }
    }
    // 차례 그리기
    tocPage.drawText("차례", { x: M, y: H - 110, size: 26, font: fonts.bold });
    let y = H - 170;
    for (const e of tocEntries) {
        const size = e.level === 1 ? 14 : 11.5;
        const font = e.level === 1 ? fonts.bold : fonts.reg;
        const x = M + (e.level === 1 ? 0 : 18);
        tocPage.drawText(e.t, { x, y, size, font });
        const num = String(e.printed);
        const nw = font.widthOfTextAtSize(num, size);
        tocPage.drawText(num, { x: W - M - nw, y, size, font });
        // 점선
        const tw = font.widthOfTextAtSize(e.t, size);
        for (let dx = x + tw + 8; dx < W - M - nw - 8; dx += 6) tocPage.drawCircle({ x: dx, y: y + 3, size: 0.6, color: rgb(0.5, 0.5, 0.5) });
        y -= e.level === 1 ? 30 : 22;
    }
    return doc.save();
}

function drawContentPage(p: PDFPage, spec: PageSpec, fonts: Fonts, printed: number) {
    const gray = rgb(0.45, 0.45, 0.45);
    // 머리글(반복) + 쪽 번호
    p.drawText("자료구조 기초", { x: M, y: H - 40, size: 9, font: fonts.reg, color: gray });
    p.drawLine({ start: { x: M, y: H - 46 }, end: { x: W - M, y: H - 46 }, thickness: 0.5, color: gray });
    const num = String(printed);
    p.drawText(num, { x: (W - fonts.reg.widthOfTextAtSize(num, 10)) / 2, y: 36, size: 10, font: fonts.reg });

    const sideW = spec.side ? 130 : 0;
    const bodyW = COL - (spec.side ? sideW + 18 : 0);
    let y = H - 80;
    const para = (runs: Run[], size: number, x: number, width: number, gapAfter: number, lh = 1.65) => {
        const lines = layout(runs, width, size, fonts);
        drawLines(p, lines, x, y, size * lh);
        y -= lines.length * size * lh + gapAfter;
    };
    for (const it of spec.items) {
        switch (it.k) {
            case "h1":
                para([{ text: it.t, bold: true }], 22, M, bodyW, 12, 1.4);
                break;
            case "h2":
                para([{ text: it.t, bold: true }], 14, M, bodyW, 6, 1.5);
                break;
            case "p":
                para([{ text: it.t }], 10.5, M, bodyW, 8);
                break;
            case "code": {
                const size = 9.5;
                const lh = size * 1.5;
                const h = it.lines.length * lh + 16;
                p.drawRectangle({ x: M, y: y - h, width: bodyW, height: h, color: rgb(0.95, 0.95, 0.95), borderColor: gray, borderWidth: 0.5 });
                let yy = y - 8;
                for (const ln of it.lines) {
                    // 들여쓰기는 공백 너비만큼 x 를 밀어서 그린다(글자 층에는 낱말 위치로 남는다)
                    const indent = ln.length - ln.trimStart().length;
                    const t = ln.trim();
                    if (t) p.drawText(t, { x: M + 10 + indent * size * 0.55, y: yy - size, size, font: fonts.reg });
                    yy -= lh;
                }
                y -= h + 10;
                break;
            }
            case "table": {
                const size = 10;
                const n = it.head.length;
                const colW = it.head.map((_, i) => (i === 0 ? bodyW * 0.26 : (bodyW * 0.74) / (n - 1)));
                const rows = [it.head, ...it.rows];
                const rh = size * 2;
                p.drawRectangle({ x: M, y: y - rh, width: bodyW, height: rh, color: rgb(0.9, 0.92, 0.96) });
                rows.forEach((r, ri) => {
                    let x = M;
                    r.forEach((c, ci) => {
                        p.drawText(c, { x: x + 6, y: y - rh + size * 0.65, size, font: ri === 0 ? fonts.bold : fonts.reg });
                        x += colW[ci];
                    });
                    p.drawLine({ start: { x: M, y: y - rh }, end: { x: M + bodyW, y: y - rh }, thickness: 0.5, color: gray });
                    y -= rh;
                });
                y -= 12;
                break;
            }
            case "box": {
                const lines = layout([{ text: it.t }], bodyW - 20, 10, fonts);
                const h = 22 + lines.length * 16 + 10;
                p.drawRectangle({ x: M, y: y - h, width: bodyW, height: h, borderColor: rgb(0.2, 0.4, 0.7), borderWidth: 1 });
                p.drawText(it.title, { x: M + 10, y: y - 18, size: 10.5, font: fonts.bold, color: rgb(0.2, 0.4, 0.7) });
                drawLines(p, lines, M + 10, y - 26, 16);
                y -= h + 10;
                break;
            }
        }
    }
    if (spec.side) {
        const x = W - M - sideW;
        let sy = H - 120;
        p.drawRectangle({ x: x - 8, y: 120, width: sideW + 8, height: H - 240, color: rgb(0.96, 0.97, 0.99) });
        p.drawText(spec.side.title, { x, y: sy, size: 11, font: fonts.bold });
        sy -= 22;
        const lines = layout([{ text: spec.side.t }], sideW - 4, 9.5, fonts);
        drawLines(p, lines, x, sy, 15);
    }
}

async function main() {
    fs.mkdirSync(OUT_DIR, { recursive: true });
    const bytes = await build();
    const out = path.join(OUT_DIR, "ds-mini-textbook.pdf");
    fs.writeFileSync(out, bytes);
    console.log("wrote", out, bytes.length);

    // 스캔본 흉내: 본문 3~4쪽(pdf 5~6쪽: 큐)을 그림으로만
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "hz-scan-"));
    execFileSync("pdftoppm", ["-jpeg", "-r", "110", "-f", "5", "-l", "6", out, path.join(tmp, "s")]);
    const scan = await PDFDocument.create();
    for (const f of fs.readdirSync(tmp).filter((x) => x.endsWith(".jpg")).sort()) {
        const img = await scan.embedJpg(fs.readFileSync(path.join(tmp, f)));
        const page = scan.addPage([W, H]);
        page.drawImage(img, { x: 0, y: 0, width: W, height: H });
    }
    const sb = await scan.save();
    const sout = path.join(OUT_DIR, "ds-mini-scanned.pdf");
    fs.writeFileSync(sout, sb);
    fs.rmSync(tmp, { recursive: true, force: true });
    console.log("wrote", sout, sb.length);
}
main();
