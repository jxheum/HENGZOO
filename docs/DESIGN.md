# 문제은행.ZOO 설계서 (2026-11-23 재구축)

## 무엇을 만드나

수능 직업탐구 **「성공적인 직업생활」** 문제를 **교과서와 현행 법령을 근거로** 분석해 주는 사이트.
AI가 "그럴듯하게" 해설하는 것이 아니라, 선지 하나하나에 대해 **교과서 몇 쪽 몇 번째 줄**, **어느 법 몇 조**가 근거인지 보여 주고, 그 부분만 잘라서 띄운다.

대상: 성공적인 직업생활을 공부하는 고등학생. 단원진로학술제(12/13)에서 시연한다.

## 사용 흐름

1. **문제 넣기**: 사진을 찍어 올리거나, 단원을 골라 문제를 생성한다.
2. **분석 화면** (전체 화면, 좌우 반반, 양쪽 다 흰 배경)
   - **왼쪽**: 문제. 문제 위에 "이 문제의 핵심"(focus) 한 문장과 필수 개념 칩(예: NCS, 블라인드 채용).
     - 개념 칩을 누르면 **왼쪽**(칩 바로 아래)에 그 개념 설명이 펼쳐진다.
   - **오른쪽**: 근거 패널.
     - 선지(또는 <보기>의 ㄱ·ㄴ·ㄷ 항목)를 누르면: "교과서 N쪽 M번째 줄" + 그 부분만 자른 교과서 이미지 + 해설 + (있으면) 추가 설명. 법령 근거면 조문 카드.
     - 자료(보기 상자·표)를 누르면: 그 자료를 읽는 법.
3. **비슷한 유형 기출 받기**: 같은 묶음의 기출이 몇 개 있는지 알려 주고, 몇 개 받을지 묻는다.
   받으면 **원본 PDF**와 **수정본 PDF**를 내려받을 수 있고, 같은 문항이 **내 기출문제은행**에 들어간다.
   각 문항에는 방금 분석한 문제 대비 난이도(더 쉬움 / 비슷 / 더 어려움)를 붙인다.
4. **내 기출문제은행**: 받은 기출 목록. 언제든 눌러서 같은 분석 화면으로 본다(미리 분석해 둔 결과라 바로 뜬다).

## 데이터 (미리 만들어 두는 것)

| 경로 | 내용 | 형태 (`lib/types.ts`) |
|---|---|---|
| `data/textbook/pages.json` | 교과서 쪽별 줄 색인 | `TextbookPage[]` |
| `data/textbook/toc.json` | 단원 목차 | `TocUnit[]` |
| `public/textbook/p-NNN.jpg` | 교과서 쪽 이미지 (PDF 쪽 번호 3자리) | |
| `data/laws/index.json` | 법령 목록 (articles 뺀 요약) | `Omit<Law,"articles">[]` |
| `data/laws/<lawId>.json` | 법령 한 개 | `Law` |
| `data/exams/exams.json` | 시험 목록 | `Exam[]` |
| `data/exams/<examId>.json` | 시험 한 회의 문항 | `ExamQuestion[]` |
| `data/raw/exams/<examId>/` | 원본 문제지·정답표 PDF | |
| `public/exams/<examId>/q-NN.png` | 문항별 원본 이미지 | |
| `data/clusters.json` | 유형 묶음 | `Cluster[]` |

기출 범위: 수능 최근 5개년(2022~2026학년도) 성공적인 직업생활, 회당 20문항.

기출은 미리 전부 구조화·검수해 둔다.
- **원본**: 문제지 그대로.
- **수정본**: 교과서에 없는 개념이 쓰였거나, 법 개정으로 지금은 틀린 내용이 된 문항을 고친 판. 무엇을 왜 고쳤는지(`issues`)를 근거와 함께 남긴다.
- 문항마다 분석(`analysis`)을 미리 만들어 둔다.

## 명령줄 도구 (데이터 작업용)

- `python3 scripts/tb.py search "키워드" [--top 10]` : 교과서에서 찾기 → 쪽·줄 번호·문장
- `python3 scripts/tb.py page <pdfPage>` : 그 쪽의 줄을 번호와 함께 출력
- `python3 scripts/law.py list` / `search "키워드"` / `show <lawId> <조>` : 법령 찾기
- `python3 scripts/exams/validate.py data/exams/<examId>.json [--fix]` : 규격 검사, 인용문이 실제 교과서 줄·조문과 맞는지 검사, `--fix` 는 교과서 근거의 `printedPage`·`image`·`bbox` 를 줄 범위로부터 채운다.

## API

| 메서드·경로 | 입력 | 출력 |
|---|---|---|
| `GET /api/textbook/toc` | | `{ units: TocUnit[] }` |
| `POST /api/problems/extract` | multipart `image` (사진 1장) | `{ problem: Problem }` |
| `POST /api/problems/generate` | `{ unitId?: string, hint?: string }` | `{ problem: Problem }` |
| `POST /api/analyze` | `{ problem: Problem }` | SSE `AnalyzeEvent` |
| `GET /api/bank/questions?ids=a,b` | | `{ questions: ExamQuestion[], exams: Exam[] }` |
| `POST /api/bank/similar` | `{ clusterIds: string[], difficulty: number, excludeIds?: string[] }` | `SimilarResponse` |
| `POST /api/bank/pdf` | `{ ids: string[], variant: "original" \| "revised" }` | `application/pdf` |
| `GET /api/bank/clusters` | | `{ clusters: Cluster[] }` |

오류는 `{ error: string }` + 4xx/5xx. 메시지는 한국어, 사용자에게 그대로 보여도 되는 문장.

### 분석 파이프라인 (`POST /api/analyze`)

1. **search**: 문제에서 검색어를 뽑아 교과서 줄 색인과 법령 조문에서 후보를 찾는다.
2. **analyze**: 후보 쪽(줄 번호 포함)과 조문을 Claude에게 주고 `Analysis` 를 구조화 출력으로 받는다. 근거는 반드시 주어진 줄 번호·조문에서만 고르게 한다.
3. **verify**: 서버가 인용문(`quote`)이 실제 그 줄·조문에 있는지 대조한다. 안 맞는 근거는 버린다. 교과서 근거의 `bbox`·`image`·`printedPage` 는 서버가 줄 범위로 계산해 채운다.

모델은 `claude-opus-5-5`. 키는 `.env.local` 의 `ANTHROPIC_API_KEY`.

## 화면

- `/` : 시작. 문제 사진 올리기 / 문제 생성 / 내 기출문제은행. 군말 없이.
- `/analyze` : 분석 화면. `?bank=<questionId>` 면 기출(미리 분석됨), 아니면 방금 넣은 문제(브라우저 저장소에 보관).
- `/bank` : 내 기출문제은행.

내 기출문제은행과 최근 분석한 문제는 로그인 없이 브라우저 `localStorage` 에 둔다.

## 파일 소유 (동시에 작업할 때 서로 건드리지 않기)

- `lib/types.ts`, `docs/DESIGN.md` : 읽기 전용.
- 교과서: `scripts/textbook/`, `scripts/tb.py`, `data/textbook/`, `public/textbook/`
- 법령: `scripts/laws/`, `scripts/law.py`, `data/laws/`
- 기출 원본: `scripts/exams/`, `data/raw/exams/`, `data/exams/`, `public/exams/`
- 화면: `app/` (단 `app/api/` 제외), `components/`, `lib/client/`
- 서버: `app/api/`, `lib/server/`, `lib/anthropic.ts`, `lib/sse.ts`, `package.json`

## 선택과목: 교과서를 올려서 쓰기 (2026-11-23 추가)

성공적인 직업생활 말고도 **컴퓨터네트워크, 자료구조 같은 전문 교과**를 쓸 수 있다.
학생이 교과서 PDF를 올리고, 범위를 고르고, 필기 사진·수업 강조 내용을 넣으면 그것을 바탕으로 문제를 만든다.
만든 문제는 같은 분석 화면에서 열리고, **선지를 누르면 올린 교과서의 해당 쪽·줄을 잘라서** 근거로 보여 준다.
법령 근거와 기출 받기(유형 묶음)는 성공적인 직업생활 전용이다. 선택과목은 올린 교과서(와 필기)만 근거로 쓴다.

### 흐름
1. 시작 화면 → "선택과목" → 과목 고르기(컴퓨터네트워크, 자료구조, 인공지능 모델링, 프로그래밍, 데이터베이스, 직접 입력) → 교과서 PDF 올리기. 한번 올린 책은 서버에 남아 다음에 다시 고를 수 있다.
2. 범위: 목차에서 단원 고르기(여러 개), 또는 쪽 범위 직접 입력.
3. 필기·판서 사진(최대 10장, 선택)과 수업 강조 내용(글, 선택).
4. 문제 수(1~10)·난이도 → 문제 세트 생성 → 첫 문제가 분석 화면으로 열리고, 세트 안에서 앞뒤로 넘긴다. 문제마다 분석(근거 포함)을 돌린다.
5. 선택과목 책을 고른 상태에서는 **문제 사진 올리기**도 그 책을 근거로 분석한다.

### 저장
- `data/books/<bookId>/book.json` (`Book`), `source.pdf`, `pages.json` (`TextbookPage[]`, 줄 색인), `pages/p-NNN.jpg` (필요할 때 그려서 캐시). `data/books/` 는 git 에 넣지 않는다.
- 줄 색인은 PDF 글자 층(`pdftotext -bbox-layout`)으로 만든다. 글자 층이 없는 스캔본은 OCR(tesseract)로 시도하고, 그것도 안 되면 `textSource: "none"`: 근거는 쪽 단위(`pageOnly: true`, bbox 는 쪽 전체)로만 단다.
- 서버 컴퓨터에 poppler(pdftotext, pdftoppm)가 있어야 한다(이 맥에는 있다).

### API
| 메서드·경로 | 입력 | 출력 |
|---|---|---|
| `GET /api/books` | | `{ books: Book[] }` (최근 순) |
| `POST /api/books` | multipart `pdf`, `subject`, `title?` | `{ book: Book }` (색인이 끝난 뒤 응답. 오래 걸리면 `status:"indexing"` 으로 먼저 응답하고 `GET` 으로 확인) |
| `GET /api/books/[id]` | | `{ book: Book }` |
| `DELETE /api/books/[id]` | | `{ ok: true }` |
| `GET /api/books/[id]/page/[n]` | | `image/jpeg` (PDF n쪽 이미지, 너비 약 1500px) |
| `POST /api/books/[id]/generate` | multipart `json`(`BookGenerateRequest`) + `notes`(사진 여러 장) | `{ setId: string, problems: Problem[] }` |
| `POST /api/problems/extract` | 기존 + 선택 필드 `bookId` | `{ problem }` (`source: {type:"upload", bookId}`) |
| `POST /api/analyze` | 기존 그대로. `problem.source.bookId` 가 있으면 그 책을 근거로 분석 | SSE `AnalyzeEvent` |

- 만든 문제의 `source` 는 `{ type:"generated", bookId, setId, unitId?, note? }`. 필기·강조 내용을 반영한 문제는 `note` 에 무엇을 반영했는지 한 줄.
- 선택과목 분석의 교과서 근거에는 `bookId`, `bookTitle`, `image: "/api/books/<id>/page/<n>"` 가 들어간다. `clusterIds` 는 빈 배열, 법령 근거는 없다.
- 문제 형식은 지금과 같은 5지선다 `Problem`. 과목 특성상 코드·표가 자료로 나올 수 있다: 코드는 `text` 블록에 줄바꿈과 들여쓰기를 그대로 담는다(화면은 들여쓰기를 보존해 보여 준다).
