import { MAX_COUNT } from "@/lib/generation";
import type { Analysis, BBox, Book, Choice, Problem, TextbookEvidence, TocUnit } from "@/lib/types";
import { BOOK_LINES } from "./bookLines";
import { J } from "./helpers";

/**
 * 시연용 선택과목 데이터 (mock 모드 전용).
 * 예시 자료구조 교과서 한 권과, 그 책으로 만든 문제 다섯 개·분석.
 * 쪽 그림은 public/mock/books/ds/ 에 있는, 직접 그린 일반적인 교과서 모양이다.
 */

export const MOCK_BOOK_ID = "mock-ds";

function unit(id: string, title: string, start: number, end: number): TocUnit {
    const parts = id.split("-");
    return {
        id,
        parentId: parts.length > 1 ? parts.slice(0, -1).join("-") : null,
        level: parts.length as 1 | 2 | 3,
        title,
        pdfPageStart: start,
        pdfPageEnd: end,
    };
}

export const MOCK_BOOK: Book = {
    id: MOCK_BOOK_ID,
    subject: "자료구조",
    title: "자료구조 교과서",
    fileName: "자료구조_교과서.pdf",
    pageCount: 184,
    textSource: "pdf",
    toc: [
        unit("1", "자료구조와 알고리즘", 8, 41),
        unit("1-1", "자료구조의 개념", 8, 21),
        unit("1-2", "알고리즘과 성능 분석", 22, 41),
        unit("2", "선형 자료구조", 42, 97),
        unit("2-1", "배열과 연결 리스트", 42, 61),
        unit("2-2", "스택", 62, 77),
        unit("2-3", "큐", 78, 97),
        unit("3", "비선형 자료구조", 98, 149),
        unit("3-1", "트리", 98, 123),
        unit("3-2", "그래프", 124, 149),
        unit("4", "정렬과 탐색", 150, 184),
        unit("4-1", "정렬", 150, 169),
        unit("4-2", "탐색", 170, 184),
    ],
    printedOffset: 0,
    status: "ready",
    createdAt: "2026-11-21T10:12:00.000Z",
};

/** 예시 교과서의 근거: 쪽과 줄 범위만 주면 인용문·영역을 줄 색인에서 채운다. */
function bk(pdfPage: number, lineStart: number, lineEnd: number = lineStart): TextbookEvidence {
    const lines = (BOOK_LINES[pdfPage] ?? []).filter(([n]) => n >= lineStart && n <= lineEnd);
    const bbox: BBox = lines.length
        ? [
              Math.min(...lines.map((l) => l[2][0])),
              Math.min(...lines.map((l) => l[2][1])),
              Math.max(...lines.map((l) => l[2][2])),
              Math.max(...lines.map((l) => l[2][3])),
          ]
        : [0, 0, 1, 1];
    return {
        type: "textbook",
        pdfPage,
        printedPage: pdfPage,
        lineStart,
        lineEnd,
        quote: lines.map((l) => l[1].trim()).join(" "),
        image: `/mock/books/ds/p-${String(pdfPage).padStart(3, "0")}.jpg`,
        bbox,
        bookId: MOCK_BOOK_ID,
        bookTitle: MOCK_BOOK.title,
    };
}

function choices(...texts: string[]): Choice[] {
    return texts.map((text, i) => ({ no: (i + 1) as Choice["no"], text }));
}

const STACK_CODE = `int stack[5];
int top = -1;

void push(int x) {
    if (top == 4) return;       // 가득 참
    stack[++top] = x;
}

int pop(void) {
    if (top == -1) return -1;   // 비어 있음
    return stack[top--];
}`;

/** 문제 틀. id 와 source 는 세트를 만들 때 채운다. */
type Draft = Omit<Problem, "id" | "source"> & { unitId: string; note?: string };

export const MOCK_DRAFTS: Draft[] = [
    {
        unitId: "2-2",
        note: "필기에서 별표 친 ‘스택 = LIFO, 넣고 빼는 건 top에서만’을 물었어요.",
        stem: "스택에 대한 설명으로 옳은 것은?",
        materials: [],
        choices: choices(
            "먼저 넣은 자료가 먼저 나오는 선입선출 구조이다.",
            "자료를 넣는 것과 꺼내는 것이 모두 top에서 일어난다.",
            "스택의 중간에 있는 자료를 바로 꺼낼 수 있다.",
            "비어 있는 스택에서 pop을 하면 오버플로가 발생한다.",
            "push에 걸리는 시간은 들어 있는 자료의 개수에 비례한다.",
        ),
        answer: 2,
    },
    {
        unitId: "2-2",
        stem: "다음은 배열로 구현한 스택이다. push(3), push(7), pop(), push(5), push(9), pop()을 차례로 실행한 뒤에 대한 설명으로 옳은 것은?",
        materials: [{ id: "m1", blocks: [{ kind: "text", text: STACK_CODE }] }],
        choices: choices(
            "top의 값은 2이다.",
            "마지막 pop()이 돌려준 값은 5이다.",
            "stack[top]의 값은 5이다.",
            "스택에 남아 있는 자료는 3개이다.",
            "이어서 pop()을 세 번 더 호출하면 프로그램이 멈춘다.",
        ),
        answer: 3,
    },
    {
        unitId: "2-3",
        note: "필기의 ‘넣기는 rear, 빼기는 front. 반대로 내면 틀림’을 보기 ㄴ으로 냈어요.",
        stem: "큐에 대한 옳은 설명만을 <보기>에서 있는 대로 고른 것은?",
        materials: [
            {
                id: "m1",
                label: "보기",
                blocks: [
                    {
                        kind: "items",
                        items: [
                            { label: "ㄱ", text: "먼저 넣은 자료가 먼저 나오는 선입선출 구조이다." },
                            { label: "ㄴ", text: "삽입은 front에서, 삭제는 rear에서 일어난다." },
                            { label: "ㄷ", text: "원형 큐는 배열 앞쪽의 빈 공간을 다시 사용할 수 있다." },
                        ],
                    },
                ],
            },
        ],
        choices: choices("ㄱ", "ㄴ", "ㄱ, ㄷ", "ㄴ, ㄷ", "ㄱ, ㄴ, ㄷ"),
        answer: 3,
    },
    {
        unitId: "2-3",
        stem: "크기가 5인 배열로 만든 원형 큐에서 front가 3, rear가 4일 때 자료를 하나 삽입하였다. 삽입한 뒤 rear의 값은?",
        materials: [],
        choices: choices("0", "1", "4", "5", "6"),
        answer: 1,
    },
    {
        unitId: "2-2",
        stem: "스택으로 구현하기에 알맞은 것만을 <보기>에서 있는 대로 고른 것은?",
        materials: [
            {
                id: "m1",
                label: "보기",
                blocks: [
                    {
                        kind: "items",
                        items: [
                            { label: "ㄱ", text: "괄호의 짝이 맞는지 검사하기" },
                            { label: "ㄴ", text: "먼저 요청한 문서부터 인쇄하는 인쇄 대기열" },
                            { label: "ㄷ", text: "방금 한 작업부터 되돌리는 실행 취소(undo)" },
                        ],
                    },
                ],
            },
        ],
        choices: choices("ㄱ", "ㄴ", "ㄱ, ㄴ", "ㄱ, ㄷ", "ㄱ, ㄴ, ㄷ"),
        answer: 4,
    },
];

export const MOCK_BOOK_ANALYSES: Analysis[] = [
    // 1. 스택의 개념
    {
        focus: "스택이 후입선출 구조이고, 넣기와 꺼내기가 모두 top 한쪽에서만 일어난다는 것을 알아야 해요.",
        concepts: [
            {
                id: "k1",
                term: "스택",
                definition: "자료를 한쪽 끝에서만 넣고 꺼내는 선형 자료구조예요.",
                detail: "넣고 꺼내는 쪽 끝을 top이라고 해요. 중간 자료에는 바로 접근할 수 없어요.",
                evidence: [bk(64, 3), bk(64, 6, 7)],
            },
            {
                id: "k2",
                term: "후입선출(LIFO)",
                definition: "가장 나중에 넣은 자료가 가장 먼저 나오는 방식이에요.",
                evidence: [bk(64, 4, 5)],
            },
            {
                id: "k3",
                term: "오버플로·언더플로",
                definition: "가득 찬 스택에 push하면 오버플로, 빈 스택에서 pop하면 언더플로가 발생해요.",
                evidence: [bk(64, 9, 12)],
            },
        ],
        choices: {
            "1": J("false", "틀림. 스택은 후입선출(LIFO)이에요.", "먼저 넣은 자료가 먼저 나오는 선입선출은 큐의 특징이에요. 스택은 가장 나중에 넣은 자료가 가장 먼저 나와요.", [bk(64, 4, 5)]),
            "2": J(
                "true",
                "옳음. 넣기와 꺼내기가 모두 top에서 일어나요.",
                "스택은 자료를 한쪽 끝에서만 넣고 꺼내요. 그 끝이 top이에요.",
                [bk(64, 3, 5)],
                "큐는 넣는 쪽(rear)과 꺼내는 쪽(front)이 달라요. 이 차이를 묻는 문제가 자주 나와요.",
            ),
            "3": J("false", "틀림. 반드시 top에 있는 자료부터 꺼내야 해요.", "스택의 중간에 있는 자료에는 직접 접근할 수 없어요.", [bk(64, 6, 7)]),
            "4": J("false", "틀림. 빈 스택에서 pop하면 언더플로예요.", "오버플로는 가득 찬 스택에 push할 때 발생해요. 둘을 바꿔 놓은 선지예요.", [bk(64, 9, 12)]),
            "5": J("false", "틀림. push는 O(1)에 끝나요.", "push와 pop은 자료의 개수와 관계없이 일정한 시간에 수행돼요.", [bk(64, 14)]),
        },
        items: [],
        materials: [],
        answer: 2,
        answerReason: "스택은 top 한쪽에서만 자료를 넣고 꺼내요. 나머지는 큐의 특징이거나 용어를 바꿔 놓았어요.",
        clusterIds: [],
        difficulty: 2,
        difficultyReason: "교과서 한 쪽의 정의를 그대로 확인하는 문제예요.",
    },
    // 2. 코드 읽기
    {
        focus: "배열 스택에서 top이 push 때는 먼저 늘고, pop 때는 값을 돌려준 뒤 줄어든다는 것을 따라갈 수 있어야 해요.",
        concepts: [
            {
                id: "k1",
                term: "top",
                definition: "스택의 맨 위 자료가 있는 배열 위치예요. 빈 스택은 -1이에요.",
                detail: "들어 있는 자료의 개수는 항상 top + 1이에요.",
                evidence: [bk(66, 2, 3), bk(66, 18, 19)],
            },
            {
                id: "k2",
                term: "++top 과 top--",
                definition: "push는 top을 먼저 1 늘린 뒤 값을 넣고, pop은 값을 돌려준 뒤 top을 1 줄여요.",
                evidence: [bk(66, 14, 15)],
            },
        ],
        choices: {
            "1": J("false", "틀림. top은 1이에요.", "push 네 번(+4), pop 두 번(-2)이므로 top은 -1 + 4 - 2 = 1이에요.", [bk(66, 14, 15)]),
            "2": J("false", "틀림. 마지막 pop()은 9를 돌려줘요.", "마지막 pop() 직전의 스택은 3, 5, 9예요. pop은 top 자리의 값을 돌려주므로 9가 나와요.", [bk(66, 10, 13), bk(66, 15)]),
            "3": J(
                "true",
                "옳음. top은 1이고 stack[1]은 5예요.",
                "실행이 끝난 뒤 스택에는 3, 5가 남아요. top은 1이고 그 자리에 5가 있어요.",
                [bk(66, 6, 9), bk(66, 14, 15)],
                "배열에는 stack[2] 자리에 9가 그대로 남아 있지만, top보다 위에 있으므로 스택의 자료가 아니에요.",
            ),
            "4": J("false", "틀림. 남은 자료는 2개예요.", "자료의 개수는 top + 1이에요. top이 1이므로 2개예요.", [bk(66, 18, 19)]),
            "5": J("false", "틀림. 이 구현은 -1을 돌려줘요.", "두 번 꺼내면 스택이 비고, 세 번째 pop()은 top == -1이므로 -1을 돌려줘요. 프로그램이 멈추지 않아요.", [bk(66, 10, 13), bk(66, 16, 17)]),
        },
        items: [],
        materials: [
            {
                materialId: "m1",
                summary: "크기 5인 배열과 top 하나로 만든 스택이에요. 호출을 하나씩 따라가며 top과 배열을 적어 보세요.",
                points: [
                    "push(3), push(7): top이 0, 1로 늘고 스택은 3, 7이 돼요.",
                    "pop(): 7을 돌려주고 top은 0이 돼요.",
                    "push(5), push(9): top이 1, 2로 늘고 스택은 3, 5, 9가 돼요.",
                    "pop(): 9를 돌려주고 top은 1이 돼요. 남은 것은 3, 5예요.",
                ],
                evidence: [bk(66, 4, 13)],
            },
        ],
        answer: 3,
        answerReason: "실행 뒤 스택에는 3, 5가 남고 top은 1이에요. 그래서 stack[top]은 5예요.",
        clusterIds: [],
        difficulty: 3,
        difficultyReason: "코드를 한 줄씩 따라가며 top의 변화를 직접 계산해야 해요.",
    },
    // 3. 큐 <보기>
    {
        focus: "큐가 선입선출 구조이고, 넣는 쪽(rear)과 꺼내는 쪽(front)이 다르다는 것, 원형 큐가 왜 필요한지 알아야 해요.",
        concepts: [
            {
                id: "k1",
                term: "큐",
                definition: "한쪽 끝에서 넣고 반대쪽 끝에서 꺼내는 선입선출(FIFO) 구조예요.",
                evidence: [bk(80, 3, 5)],
            },
            {
                id: "k2",
                term: "front와 rear",
                definition: "넣는 쪽이 rear, 꺼내는 쪽이 front예요.",
                evidence: [bk(80, 6, 7)],
            },
            {
                id: "k3",
                term: "원형 큐",
                definition: "배열의 처음과 끝이 이어져 있다고 보고 앞쪽 빈 공간을 다시 쓰는 큐예요.",
                evidence: [bk(80, 11, 12)],
            },
        ],
        choices: {
            "1": J("false", "ㄱ은 옳지만 ㄷ이 빠졌어요.", "ㄷ도 옳은 설명이라 ‘있는 대로’ 고르면 ㄷ까지 들어가야 해요.", []),
            "2": J("false", "ㄴ이 틀려서 답이 아니에요.", "삽입은 rear, 삭제는 front에서 일어나요. ㄴ은 반대로 말했어요.", []),
            "3": J("true", "ㄱ, ㄷ이 모두 옳아요.", "큐는 선입선출 구조이고(ㄱ), 원형 큐는 앞쪽 빈 공간을 다시 써요(ㄷ). 틀린 것은 ㄴ뿐이에요.", []),
            "4": J("false", "ㄴ이 틀려서 답이 아니에요.", "ㄷ은 옳지만 ㄴ이 틀렸어요.", []),
            "5": J("false", "ㄴ이 틀려서 답이 아니에요.", "ㄱ, ㄷ은 옳지만 ㄴ이 틀렸어요.", []),
        },
        items: [
            { materialId: "m1", label: "ㄱ", judgement: J("true", "옳음. 큐는 선입선출(FIFO) 구조예요.", "먼저 넣은 자료가 먼저 나와요.", [bk(80, 3, 5)]) },
            {
                materialId: "m1",
                label: "ㄴ",
                judgement: J(
                    "false",
                    "틀림. 삽입은 rear, 삭제는 front에서 일어나요.",
                    "넣는 쪽이 rear, 꺼내는 쪽이 front예요. ㄴ은 둘을 바꿔 놓았어요.",
                    [bk(80, 6, 7)],
                    "필기에도 ‘반대로 내면 틀림’이라고 적어 둔 부분이에요.",
                ),
            },
            {
                materialId: "m1",
                label: "ㄷ",
                judgement: J("true", "옳음. 원형 큐는 앞쪽 빈 공간을 다시 써요.", "배열로 만든 큐는 삭제가 반복되면 앞쪽이 비어요. 원형 큐는 처음과 끝이 이어져 있다고 보고 그 공간을 다시 사용해요.", [bk(80, 9, 10), bk(80, 11, 12)]),
            },
        ],
        materials: [
            {
                materialId: "m1",
                summary: "ㄱ은 큐의 정의, ㄴ은 넣고 꺼내는 위치, ㄷ은 원형 큐를 묻고 있어요.",
                points: ["ㄴ처럼 front와 rear를 바꿔 놓는 함정이 가장 흔해요.", "‘있는 대로’이므로 옳은 것이 하나라도 빠지면 답이 아니에요."],
                evidence: [],
            },
        ],
        answer: 3,
        answerReason: "틀린 것은 ㄴ뿐이에요. 옳은 ㄱ, ㄷ을 모두 담은 ③이 답이에요.",
        clusterIds: [],
        difficulty: 2,
        difficultyReason: "교과서 한 쪽 안에서 모두 확인할 수 있어요.",
    },
    // 4. 원형 큐 계산
    {
        focus: "원형 큐에서 다음 위치를 (rear + 1) % (배열의 크기)로 구한다는 것을 알아야 해요.",
        concepts: [
            {
                id: "k1",
                term: "원형 큐",
                definition: "배열의 처음과 끝이 이어져 있다고 보는 큐예요. 다음 위치는 (rear + 1) % (배열의 크기)예요.",
                evidence: [bk(80, 11, 12)],
            },
        ],
        choices: {
            "1": J("true", "옳음. (4 + 1) % 5 = 0이에요.", "rear가 배열의 마지막 칸(4)에 있으므로 다음 위치는 맨 앞 칸인 0이에요.", [bk(80, 11, 12)]),
            "2": J("false", "틀림. 0이에요.", "(4 + 1) % 5를 계산하면 0이에요.", [bk(80, 11, 12)]),
            "3": J("false", "틀림. 삽입하면 rear가 움직여요.", "삽입할 때마다 rear는 다음 위치로 옮겨 가요.", [bk(80, 6, 7)]),
            "4": J("false", "틀림. 크기 5인 배열에는 5번 칸이 없어요.", "원형 큐가 아닌 큐라면 여기서 더 넣을 수 없어요. 원형 큐는 나머지 연산으로 0으로 돌아가요.", [bk(80, 9, 10), bk(80, 11, 12)]),
            "5": J("false", "틀림. 0이에요.", "배열의 크기를 넘는 위치는 없어요.", [bk(80, 11, 12)]),
        },
        items: [],
        materials: [],
        answer: 1,
        answerReason: "다음 위치는 (rear + 1) % 5 = (4 + 1) % 5 = 0이에요.",
        clusterIds: [],
        difficulty: 3,
        difficultyReason: "식 하나를 알고 있으면 바로 계산돼요.",
    },
    // 5. 스택의 활용
    {
        focus: "‘가장 나중 것부터 처리’하면 스택, ‘먼저 온 것부터 처리’하면 큐라는 기준으로 활용 예를 가를 수 있어야 해요.",
        concepts: [
            {
                id: "k1",
                term: "스택의 활용",
                definition: "함수 호출, 괄호의 짝 검사, 실행 취소(undo), 뒤로 가기에 써요.",
                evidence: [bk(64, 16, 18)],
            },
            {
                id: "k2",
                term: "큐의 활용",
                definition: "인쇄 대기열, 번호표, 작업 스케줄링처럼 먼저 온 것을 먼저 처리하는 곳에 써요.",
                evidence: [bk(80, 14, 15)],
            },
        ],
        choices: {
            "1": J("false", "ㄱ은 옳지만 ㄷ이 빠졌어요.", "ㄷ도 스택으로 구현해요.", []),
            "2": J("false", "ㄴ은 큐로 구현해요.", "먼저 요청한 문서부터 인쇄하려면 선입선출 구조가 필요해요.", []),
            "3": J("false", "ㄴ이 틀려서 답이 아니에요.", "ㄱ은 옳지만 ㄴ은 큐의 활용이에요.", []),
            "4": J("true", "ㄱ, ㄷ이 스택의 활용이에요.", "괄호 검사와 실행 취소는 모두 ‘가장 나중 것부터’ 처리해요.", []),
            "5": J("false", "ㄴ이 틀려서 답이 아니에요.", "ㄴ은 큐의 활용이에요.", []),
        },
        items: [
            { materialId: "m1", label: "ㄱ", judgement: J("true", "옳음. 괄호의 짝 검사는 스택으로 해요.", "가장 나중에 열린 괄호가 가장 먼저 닫혀야 하므로 후입선출 구조가 맞아요.", [bk(64, 16, 18)]) },
            { materialId: "m1", label: "ㄴ", judgement: J("false", "틀림. 인쇄 대기열은 큐예요.", "먼저 온 것을 먼저 처리해야 하므로 선입선출 구조인 큐를 써요.", [bk(80, 14, 15)]) },
            { materialId: "m1", label: "ㄷ", judgement: J("true", "옳음. 실행 취소는 스택으로 해요.", "가장 나중에 한 작업부터 되돌리므로 후입선출 구조가 맞아요.", [bk(64, 16, 18)]) },
        ],
        materials: [],
        answer: 4,
        answerReason: "ㄱ, ㄷ은 나중 것부터 처리하므로 스택, ㄴ은 먼저 온 것부터 처리하므로 큐예요.",
        clusterIds: [],
        difficulty: 2,
        difficultyReason: "두 자료구조의 활용 예를 구분하면 돼요.",
    },
];

/** 세트 id 를 받아 문제 다섯 개(또는 count 개)를 만든다. id 끝의 번호로 분석을 찾는다. */
export function mockBookProblems(setId: string, count: number, bookId = MOCK_BOOK_ID): Problem[] {
    return Array.from({ length: Math.max(1, Math.min(MAX_COUNT, count)) }, (_, i) => {
        const { unitId, note, ...rest } = MOCK_DRAFTS[i % MOCK_DRAFTS.length];
        return {
            ...rest,
            id: `${setId}-q${i + 1}`,
            source: { type: "generated", bookId, setId, unitId, ...(note ? { note } : {}) },
        };
    });
}

/** 문제 id 끝의 번호(-qN)로 그 문제의 분석을 찾는다. */
export function mockBookAnalysis(problemId: string): Analysis | null {
    const m = /-q(\d+)$/.exec(problemId);
    if (!m) return null;
    return MOCK_BOOK_ANALYSES[(Number(m[1]) - 1) % MOCK_BOOK_ANALYSES.length] ?? null;
}
