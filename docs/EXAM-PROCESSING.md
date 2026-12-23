# 기출 한 회 처리 지침 (에이전트용)

한 회(20문항)를 **구조화 → 검수(수정본) → 분석**해서 `data/exams/<examId>.json` 을 만든다.
형태는 `lib/types.ts` 의 `ExamQuestion[]`. 먼저 `docs/DESIGN.md`, `lib/types.ts` 를 읽는다.

## 재료
- `data/exams/_layout/<examId>.json` : 문항별 공식 정답·배점·원문 텍스트(텍스트 층, 그림 속 글자는 빠져 있음)
- `public/exams/<examId>/q-NN.png` : 문항 이미지. **20문항 모두 Read 로 직접 본다.** 말풍선·그림·표 안 글자는 이미지에만 있다.
- 교과서: `python3 scripts/tb.py search "키워드"`, `python3 scripts/tb.py page <쪽>`, `python3 scripts/tb.py toc`
  (교과서 쪽 번호 = PDF 쪽 번호. 줄 번호는 그 쪽의 `page` 출력 그대로.)
- 법령(오늘 2026-11-23 현행): `python3 scripts/law.py list | search "키워드" [--law id] | show <lawId> <조>`,
  개정 이력 `python3 scripts/law.py changes`, 최저임금 `data/laws/minimum-wage.json`, 시행 예정 `data/laws/upcoming.json`

## 문항마다 쓰는 파일
`data/exams/_work/<examId>/q-NN.json` (문항 하나에 파일 하나, 한 번에 다 쓰지 말고 문항별로 저장):
```jsonc
{
  "original": { "stem": "...", "materials": [...], "choices": [{"no":1,"text":"..."}, ...5개] },
  "issues": [],                 // 검수에서 고칠 게 없으면 빈 배열
  "revised": { "stem": "...", "materials": [...], "choices": [...], "answer": 3 },  // issues 가 있을 때만
  "analysis": { ...Analysis },  // 보여 줄 판(수정본이 있으면 수정본)에 대한 분석. clusterIds 는 [] 로 둔다.
  "unitIds": ["5-1-2"],         // toc 의 소단원(없으면 중단원) id, 1~3개
  "tags": ["근로 계약서", "서면 명시 사항", "자료 해석형"]   // 개념 3~6개 + 유형 1~2개
}
```
id·examId·number·crops·image·original.answer·points·source 는 합칠 때 자동으로 채워진다.
끝나면 `python3 scripts/exams/merge.py <examId>` → `python3 scripts/exams/validate.py data/exams/<examId>.json --fix` 를 오류 0이 될 때까지 반복.

## 1. 구조화 (original)
- 원문 그대로. 한 글자도 다듬지 않는다. 밑줄은 `<u>…</u>`, ㉠·(가) 같은 기호는 글자 그대로.
- 발문 → `stem`. 상자·대화·표·<보기> → `materials` (id 는 m1, m2 …).
  - 말풍선 대화, 인터뷰, 기사 → `dialog`(말한 사람이 있을 때) 또는 `text`
  - 표 → `table` (머리행 구분)
  - <보기>의 ㄱ·ㄴ·ㄷ·ㄹ → `items`, material 의 label 은 "보기"
  - 글로 옮길 수 없는 그림(그래프, 표지 그림 등)만 `image`: `src` 는 그 문항 이미지 경로(`/exams/<examId>/q-NN.png`), `alt` 에 그림 내용을 빠짐없이 설명
- [8~9] 같은 묶음 문항은 공통 자료를 **각 문항의 materials 맨 앞**에 넣는다.
- 선지 5개. "ㄱ, ㄷ" 같은 조합형 선지도 글자 그대로. 표 모양 짝 선지는 "A 씨: 준법성, B 씨: 정직성" 처럼 한 줄로.
- 발문 끝의 "[3점]" 은 옮기지 않는다(배점은 자동으로 채워진다).
- 물결선 생략 표시는 "⋯⋯", 빈칸은 "(빈칸)".

## 2. 검수 (issues / revised)
수능은 교육과정 기준이고, 이 사이트의 교과서는 천재교육(강상욱) 한 권이다. 문항마다 두 가지를 확인한다.
1. **현행법과 다른가**: 문항에 나오는 숫자·기간·나이·금액·기관명·제도명·요건을 `law.py` 로 현행 조문과 대조한다. 시험 당시 기준으로는 맞았지만 지금은 틀린 내용(또는 지금 기준으로 정답이 달라지는 내용)이면 고친다. 문항 안의 날짜(예: "2021년 기준")가 상황을 그 시점으로 고정하고 있어도, 학생이 지금 배우는 내용과 어긋나면 현행 기준으로 바꾼다.
2. **교과서에 없는 개념인가**: 문제를 푸는 데 꼭 필요한 개념이 이 교과서에 없으면(`tb.py search` 를 동의어·띄어쓰기 바꿔 가며 여러 번 해 보고 판단) 고친다. 단순히 표현이 다르거나, 교과서 내용으로 추론할 수 있으면 고치지 않는다.

고칠 때 원칙:
- **최소한만** 고친다. 문항의 유형·의도·자료 형식은 유지. 가능하면 정답 번호도 유지(바뀌면 `revised.answer` 에 새 번호).
- 고친 뒤에도 정답이 **정확히 하나**여야 한다. 다섯 선지를 전부 다시 따져 본다.
- `issues` 에 고친 곳마다 한 건: `reason`(law-changed / not-in-textbook / outdated-data / other), `where`, `before`, `after`, `why`, `evidence`(현행 조문 또는 교과서 줄).
- 교과서에 없는 개념이라도 **오답 선지일 뿐이고 정답을 고르는 데 필요 없으면** 고치지 않고, 해설의 `extra` 에 "교과서에는 없는 내용"이라고 밝힌다. 법 조문만으로 풀리는 세부 요건 문항도 현행법과 맞으면 고치지 않고 조문을 근거로 단다. 정답을 고르는 데 꼭 필요한 개념이 교과서에 없을 때만 고친다(예: 상법상 회사 형태, 슈메너 매트릭스, 해비거스트 과업 목록, 노사협의회 설치 기준).
- 금액이 나오는 문항은 올해(2026년) 최저임금 10,320원(2027년 10,700원)보다 낮은 시급이 그대로 남지 않게 한다.
- 확실하지 않으면 고치지 않는다. 법 개정을 이유로 고칠 때는 반드시 `law.py show` 로 현행 조문을 직접 읽고, 그 조문을 evidence 로 단다. 기억에만 의존한 개정 주장은 금지.
- 고칠 게 없으면 `issues: []`, `revised` 없음. 대부분의 문항은 이쪽이다.

## 3. 분석 (analysis)
보여 줄 판(수정본이 있으면 수정본)에 대해 쓴다. 독자는 고등학생. 군말 없이 짧고 정확하게. 마크다운 금지.
- `focus`: 이 문제를 풀려면 무엇을 알아야 하는지 한 문장.
- `concepts`: 꼭 알아야 하는 개념 2~5개. `term` 은 칩에 들어갈 짧은 말, `definition` 한두 문장, 근거 필수(가능한 한).
- `choices`: "1"~"5" 전부. `verdict` 는 그 선지의 **진술 자체**가 맞으면 "true", 틀리면 "false". "ㄱ, ㄷ" 같은 조합형 선지나 단어만 있는 선지는 정답이면 "true", 아니면 "false". `summary` 한 줄, `explanation` 2~4문장.
- `items`: <보기> 항목마다 하나씩(전부). `materialId`, `label`("ㄱ"), `judgement`.
- `materials`: 자료마다 하나씩. `summary` 한 문장 + `points` 2~5개(표·상황을 어떻게 읽는지 단계별로, (가)가 무엇인지 등). 정답을 직접 말하지는 않는다.
- `answer`, `answerReason`.
- `difficulty` 1~5 와 `difficultyReason`:
  1 개념 하나를 그대로 묻는다 / 2 개념을 상황에 바로 적용 / 3 자료 해석 + 개념 2개 이상 / 4 법 조문의 세부 요건·계산·여러 단계 추론 / 5 복합 계산이나 함정이 있는 최고난도. 배점 3점이면 보통 3 이상.
- 근거(`evidence`) 쓰는 법:
  - 교과서: `{"type":"textbook","pdfPage":173,"lineStart":14,"lineEnd":16,"quote":"…"}`. `quote` 는 그 줄들에 **실제로 있는 문장을 그대로**(줄바꿈은 붙여도 됨, 줄 중간에서 끊지 말고 문장 단위로). 줄 범위는 1~6줄로 좁게: 사이트가 딱 그 줄만 잘라서 보여 준다. 줄 번호는 반드시 `tb.py page <쪽>` 출력으로 확인.
  - 법령: `{"type":"law","lawId":"labor-standards-act","article":"제17조","clause":"제1항","quote":"…"}`. `quote` 는 조문 원문 그대로의 일부.
  - printedPage·image·bbox·lawName·articleTitle·effectiveDate 는 `--fix` 가 채우니 안 써도 된다.
  - 선지마다 근거를 최소 1개 달려고 노력한다. 교과서가 1순위, 법 조문이 구체적 근거면 함께. 정말 근거를 찾을 수 없으면 빈 배열로 두고 설명만 쓴다(지어내지 않는다).
  - 교과서 서술과 현행법이 다르면 `extra` 에 "교과서는 …라고 쓰여 있지만 현행법은 …" 라고 밝히고 둘 다 근거로 단다.

## 품질
- 공식 정답과 내 분석의 정답이 같아야 한다(원본 기준). 다르면 내가 잘못 읽은 것이니 다시 본다.
- validate 오류 0. 마지막에 문항 3개를 골라 근거 줄을 `tb.py page` 로 다시 읽어 실제로 그 내용인지 확인.
