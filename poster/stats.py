#!/usr/bin/env python3
"""포스터에 들어가는 숫자를 data/ 에서 직접 센다 → poster/stats.json

기출은 계속 추가되는 중이라, 포스터의 데이터 수치는 전부 여기서 계산한 값을 쓴다.
(쓰는 중이라 깨진 파일은 건너뛰고 skipped 에 적는다.)

    python3 poster/stats.py
"""
from __future__ import annotations

import datetime as dt
import json
import re
import sys
import unicodedata
from collections import Counter
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
DATA = ROOT / "data"

skipped: list[str] = []


def load(path: Path, fallback):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return fallback
    except Exception as e:  # 쓰는 중인 파일
        skipped.append(f"{path.relative_to(ROOT)}: {type(e).__name__}")
        return fallback


# ───────── 인용 대조 (lib/server/text.ts 의 norm 과 같은 규칙) ─────────

def keep(ch: str) -> bool:
    cat = unicodedata.category(ch)
    return cat[0] in "LN" or "①" <= ch <= "⓿" or "㈀" <= ch <= "㋿"


def norm(s: str) -> str:
    s = unicodedata.normalize("NFC", re.sub(r"</?u>", "", s or ""))
    out = []
    for ch in s:
        if not keep(ch):
            continue
        code = ord(ch)
        if 0xFF01 <= code <= 0xFF5E:
            ch = chr(code - 0xFEE0)
        out.append(ch.lower())
    return "".join(out)


def quote_parts(quote: str) -> list[str]:
    return [p for p in (norm(x) for x in re.split(r"…|\.{2,}|⋯|\[중략\]|\(중략\)", quote or "")) if p]


def contains_in_order(hay: str, parts: list[str]) -> bool:
    if not parts:
        return False
    cur = 0
    for p in parts:
        i = hay.find(p, cur)
        if i < 0:
            return False
        cur = i + len(p)
    return True


# ───────── 교과서 ─────────

pages = load(DATA / "textbook" / "pages.json", [])
toc = load(DATA / "textbook" / "toc.json", [])
if isinstance(toc, dict):
    toc = toc.get("units", [])
page_by_no = {p["pdfPage"]: p for p in pages}
lines_total = sum(len(p.get("lines", [])) for p in pages)

textbook = {
    "pages": len(pages),
    "pagesWithLines": sum(1 for p in pages if p.get("lines")),
    "lines": lines_total,
    "chars": sum(len(l.get("text", "")) for p in pages for l in p.get("lines", [])),
    "units": {
        "level1": sum(1 for u in toc if u.get("level") == 1),
        "level2": sum(1 for u in toc if u.get("level") == 2),
        "level3": sum(1 for u in toc if u.get("level") == 3),
    },
}

# ───────── 법령 ─────────

law_index = load(DATA / "laws" / "index.json", [])
law_files: dict[str, dict] = {}
articles_total = 0
for item in law_index:
    law = load(DATA / "laws" / f"{item['id']}.json", None)
    if isinstance(law, dict) and isinstance(law.get("articles"), list):
        law_files[item["id"]] = law
        articles_total += len(law["articles"])
    else:
        articles_total += int(item.get("articleCount") or 0)

changes = load(DATA / "laws" / "changes.json", {})
verified = changes.get("verified", []) if isinstance(changes, dict) else []
upcoming = load(DATA / "laws" / "upcoming.json", [])
minwage = load(DATA / "laws" / "minimum-wage.json", {})
law_name = {i["id"]: i.get("name", i["id"]) for i in law_index}

by_year = Counter((v.get("effectiveDate") or "")[:4] for v in verified)
by_law = Counter(v.get("lawId") for v in verified)

laws = {
    "laws": len(law_index),
    "articles": articles_total,
    "verifiedAmendments": len(verified),
    "unverifiedAmendments": len(changes.get("unverified", [])) if isinstance(changes, dict) else 0,
    "amendmentsSince": min((v.get("effectiveDate") for v in verified if v.get("effectiveDate")), default=None),
    "amendmentsByYear": [{"year": y, "count": by_year[y]} for y in sorted(by_year) if y],
    "amendmentsByLaw": [
        {"lawId": k, "name": law_name.get(k, k), "count": c} for k, c in by_law.most_common()
    ],
    "upcoming": len(upcoming) if isinstance(upcoming, list) else 0,
    "minimumWage": [
        {"year": i["year"], "hourly": i["hourly"]} for i in (minwage.get("items") or []) if "hourly" in i
    ],
}

# ───────── 기출 ─────────

exam_list = load(DATA / "exams" / "exams.json", [])
exam_title = {e["id"]: e.get("title", e["id"]) for e in exam_list}
KIND = {"csat": "수능", "june": "6월 모의평가", "sept": "9월 모의평가"}


def title_of(exam_id: str) -> str:
    if exam_id in exam_title:
        return exam_title[exam_id]
    m = re.match(r"^(\d{4})-(csat|june|sept)$", exam_id)
    return f"{m.group(1)}학년도 {KIND[m.group(2)]}" if m else exam_id


questions: list[dict] = []
exams_out = []
answers_total = answers_match = 0
for f in sorted((DATA / "exams").glob("*.json")):
    if f.name == "exams.json" or f.name.startswith("_"):
        continue
    qs = load(f, None)
    if not isinstance(qs, list) or not qs:
        continue
    qs = [q for q in qs if isinstance(q, dict) and q.get("analysis") and q.get("original")]
    if not qs:
        continue
    exam_id = f.stem
    layout = load(DATA / "exams" / "_layout" / f"{exam_id}.json", {})
    official = {q["number"]: q.get("answer") for q in (layout.get("questions") or [])} if isinstance(layout, dict) else {}
    matched = 0
    checked = 0
    for q in qs:
        off = official.get(q.get("number"))
        if off is None:
            continue
        checked += 1
        if q["original"].get("answer") == off:
            matched += 1
    answers_total += checked
    answers_match += matched
    kind = exam_id.split("-")[-1]
    exams_out.append(
        {
            "id": exam_id,
            "title": title_of(exam_id),
            "kind": kind,
            "questions": len(qs),
            "expected": len(official) or None,
            "complete": bool(official) and len(qs) >= len(official),
            "revised": sum(1 for q in qs if q.get("issues")),
            "officialAnswersChecked": checked,
            "officialAnswersMatched": matched,
        }
    )
    questions += qs

REASONS = ["law-changed", "not-in-textbook", "outdated-data", "other"]
REASON_LABEL = {
    "law-changed": "법이 바뀜",
    "not-in-textbook": "교과서에 없는 개념",
    "outdated-data": "바뀐 수치·명칭",
    "other": "그 밖",
}
issue_reason = Counter()
question_reason = Counter()
revised_questions = 0
issues_total = 0
for q in questions:
    iss = q.get("issues") or []
    if not iss:
        continue
    revised_questions += 1
    issues_total += len(iss)
    for i in iss:
        issue_reason[i.get("reason", "other")] += 1
    for r in {i.get("reason", "other") for i in iss}:
        question_reason[r] += 1


# ───────── 근거(인용) ─────────

def walk_evidence(q: dict):
    a = q.get("analysis") or {}
    for j in (a.get("choices") or {}).values():
        for ev in j.get("evidence") or []:
            yield "analysis", ev
    for it in a.get("items") or []:
        for ev in (it.get("judgement") or {}).get("evidence") or []:
            yield "analysis", ev
    for c in a.get("concepts") or []:
        for ev in c.get("evidence") or []:
            yield "analysis", ev
    for m in a.get("materials") or []:
        for ev in m.get("evidence") or []:
            yield "analysis", ev
    for i in q.get("issues") or []:
        for ev in i.get("evidence") or []:
            yield "issue", ev


def check(ev: dict) -> bool:
    parts = quote_parts(ev.get("quote", ""))
    if ev.get("type") == "textbook":
        page = page_by_no.get(ev.get("pdfPage"))
        if not page:
            return False
        text = norm("".join(l["text"] for l in page["lines"] if ev.get("lineStart", 0) <= l["n"] <= ev.get("lineEnd", 0)))
        return contains_in_order(text, parts)
    law = law_files.get(ev.get("lawId"))
    if not law:
        return False
    art = next((x for x in law["articles"] if x.get("no") == ev.get("article")), None)
    return bool(art) and contains_in_order(norm(art.get("text", "")), parts)


ev_type = Counter()
ev_where = Counter()
ev_pass = Counter()
cited_pages: set[int] = set()
cited_articles: set[tuple[str, str]] = set()
judged = 0
with_evidence = 0
concepts_total = 0
for q in questions:
    a = q["analysis"]
    js = list((a.get("choices") or {}).values()) + [it.get("judgement") or {} for it in a.get("items") or []]
    # "ㄱ, ㄷ" 같은 조합 선지는 따질 진술이 없으니 뺀다
    js = [j for j in js if j.get("explanation") or j.get("evidence")]
    judged += len(js)
    with_evidence += sum(1 for j in js if j.get("evidence"))
    concepts_total += len(a.get("concepts") or [])
    for where, ev in walk_evidence(q):
        t = ev.get("type")
        ev_type[t] += 1
        ev_where[where] += 1
        if check(ev):
            ev_pass[t] += 1
        if t == "textbook":
            cited_pages.add(ev.get("pdfPage"))
        elif t == "law":
            cited_articles.add((ev.get("lawId"), ev.get("article")))

evidence_total = sum(ev_type.values())
evidence = {
    "total": evidence_total,
    "textbook": ev_type["textbook"],
    "law": ev_type["law"],
    "inAnalysis": ev_where["analysis"],
    "inIssues": ev_where["issue"],
    "quoteChecked": evidence_total,
    "quotePassed": sum(ev_pass.values()),
    "quotePassedTextbook": ev_pass["textbook"],
    "quotePassedLaw": ev_pass["law"],
    "citedTextbookPages": len(cited_pages),
    "citedLawArticles": len(cited_articles),
    "citedLaws": len({l for l, _ in cited_articles}),
    "judgements": judged,
    "judgementsWithEvidence": with_evidence,
    "concepts": concepts_total,
}

# ───────── 유형 묶음·난이도 ─────────

clusters = load(DATA / "clusters.json", [])
qid = {q["id"] for q in questions}
membership = Counter()
for c in clusters:
    for i in c.get("questionIds") or []:
        membership[i] += 1
kinds = Counter(c.get("kind") for c in clusters)
in_cluster = [i for i in membership if i in qid]
clusters_out = {
    "total": len(clusters),
    "concept": kinds["concept"],
    "type": kinds["type"],
    "memberships": sum(membership.values()),
    "questionsInAnyCluster": len(in_cluster),
    "questionsInMultiple": sum(1 for i in in_cluster if membership[i] >= 2),
    "avgPerQuestion": round(sum(membership[i] for i in in_cluster) / len(in_cluster), 2) if in_cluster else 0,
    "largest": sorted(
        ({"id": c["id"], "title": c.get("title", ""), "kind": c.get("kind"), "count": len(c.get("questionIds") or [])} for c in clusters),
        key=lambda x: -x["count"],
    )[:6],
}

diff = Counter(int(round(q["analysis"].get("difficulty") or 0)) for q in questions)
difficulty = [{"level": n, "count": diff[n]} for n in range(1, 6)]

# ───────── 포스터에 예시로 싣는 문항 (config.json 의 featured) ─────────

config = load(HERE / "config.json", {})
feat_cfg = (config.get("featured") or {}) if isinstance(config, dict) else {}
by_id = {q["id"]: q for q in questions}


def won(text: str) -> int | None:
    m = re.search(r"시간당\s*([\d,]+)\s*원", text or "")
    return int(m.group(1).replace(",", "")) if m else None


def exam_label(q: dict) -> str:
    return f"{title_of(q['examId'])} {q['number']}번"


featured: dict = {}

pc = feat_cfg.get("proof") or {}
pq = by_id.get(pc.get("questionId"))
if pq:
    shown = pq.get("revised") or pq["original"]
    for it in pq["analysis"].get("items") or []:
        if it.get("label") != pc.get("item"):
            continue
        text = ""
        for m in shown.get("materials") or []:
            for b in m.get("blocks") or []:
                if b.get("kind") == "items":
                    for x in b["items"]:
                        if x["label"] == it["label"] and m["id"] == it["materialId"]:
                            text = x["text"]
        j = it["judgement"]
        tb = next((e for e in j["evidence"] if e["type"] == "textbook"), None)
        lw = next((e for e in j["evidence"] if e["type"] == "law"), None)
        if tb:
            page = page_by_no.get(tb["pdfPage"]) or {}
            tb = {
                **tb,
                "lineBoxes": [l["bbox"] for l in page.get("lines", []) if tb["lineStart"] <= l["n"] <= tb["lineEnd"]],
                "firstLine": next(
                    ({"n": l["n"], "text": l["text"], "bbox": l["bbox"]} for l in page.get("lines", []) if l["n"] == tb["lineStart"]),
                    None,
                ),
            }
        featured["proof"] = {
            "questionId": pq["id"],
            "exam": exam_label(pq),
            "label": it["label"],
            "text": re.sub(r"</?u>", "", text),
            "verdict": j.get("verdict"),
            "summary": j.get("summary"),
            "textbook": tb,
            "law": lw,
        }

rc = feat_cfg.get("revision") or {}
rq = by_id.get(rc.get("questionId"))
if rq and rq.get("issues"):
    i0 = rq["issues"][0]
    featured["revision"] = {
        "questionId": rq["id"],
        "exam": exam_label(rq),
        "examYear": int(rq["examId"][:4]),
        "reason": i0.get("reason"),
        "reasonLabel": REASON_LABEL.get(i0.get("reason"), ""),
        "where": i0.get("where"),
        "before": i0.get("before"),
        "after": i0.get("after"),
        "why": i0.get("why"),
        "hourlyBefore": won(i0.get("before")),
        "hourlyAfter": won(i0.get("after")),
    }

csat = [e for e in exams_out if e["kind"] == "csat"]
stats = {
    "generatedAt": dt.datetime.now().astimezone().isoformat(timespec="seconds"),
    "textbook": textbook,
    "laws": laws,
    "exams": {
        "listed": len(exam_list),
        "processed": len(exams_out),
        "complete": sum(1 for e in exams_out if e["complete"]),
        "questions": len(questions),
        "csatProcessed": len(csat),
        "csatComplete": sum(1 for e in csat if e["complete"]),
        "csatQuestions": sum(e["questions"] for e in csat),
        "mockProcessed": len(exams_out) - len(csat),
        "mockQuestions": sum(e["questions"] for e in exams_out if e["kind"] != "csat"),
        "yearMin": min((int(e["id"][:4]) for e in exams_out), default=None),
        "yearMax": max((int(e["id"][:4]) for e in exams_out), default=None),
        "officialAnswersChecked": answers_total,
        "officialAnswersMatched": answers_match,
        "byExam": exams_out,
    },
    "revisions": {
        "questions": revised_questions,
        "issues": issues_total,
        "share": round(revised_questions / len(questions), 4) if questions else 0,
        "byReason": [
            {"reason": r, "label": REASON_LABEL[r], "issues": issue_reason[r], "questions": question_reason[r]}
            for r in REASONS
        ],
    },
    "evidence": evidence,
    "clusters": clusters_out,
    "difficulty": difficulty,
    "featured": featured,
    "skipped": skipped,
}

out = HERE / "stats.json"
out.write_text(json.dumps(stats, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

e = stats["exams"]
print(
    f"stats.json: 교과서 {textbook['pages']}쪽 {textbook['lines']:,}줄 / 법령 {laws['laws']}개 {laws['articles']:,}조 / "
    f"개정 {laws['verifiedAmendments']}건 / 기출 {e['processed']}회 {e['questions']}문항 (수정 {revised_questions}) / "
    f"근거 {evidence_total:,}건 (대조 통과 {evidence['quotePassed']:,}) / 묶음 {len(clusters)}개",
    file=sys.stderr,
)
if skipped:
    print("건너뜀:", "; ".join(skipped), file=sys.stderr)
