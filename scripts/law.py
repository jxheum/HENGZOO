#!/usr/bin/env python3
"""data/laws/ 의 현행 법령을 찾아보는 명령줄 도구 (표준 라이브러리만).

  python3 scripts/law.py list
  python3 scripts/law.py search "육아휴직 1년" [--law equal-employment-act] [--top 10]
  python3 scripts/law.py show labor-standards-act 17        # "제17조", "43의2", "제43조의2" 도 됨
  python3 scripts/law.py changes [--law <lawId>]
  python3 scripts/law.py upcoming

<lawId> 자리에는 id, 정식 명칭, 줄임말(예: 근기법) 모두 쓸 수 있다.
검색은 띄어쓰기를 무시하고, 가운뎃점(·, ㆍ)을 같은 글자로 본다. 여러 낱말은 모두 들어 있는 조문만(AND).
"""
import argparse
import json
import os
import re
import sys

LAWS_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "data", "laws")


def load_json(name):
    with open(os.path.join(LAWS_DIR, name), encoding="utf-8") as f:
        return json.load(f)


def index():
    return load_json("index.json")


def norm(s):
    s = re.sub(r"\s+", "", s)
    return re.sub(r"[·ㆍ・‧]", "ㆍ", s)


def find_law_id(key):
    key_n = norm(key)
    for e in index():
        if key == e["id"] or key_n in (norm(e["name"]), norm(e.get("short", ""))):
            return e["id"]
    cands = [e for e in index() if key_n and key_n in norm(e["name"])]
    if len(cands) == 1:
        return cands[0]["id"]
    sys.exit(f"법령을 찾지 못함: {key}" + (f" (후보: {', '.join(c['id'] for c in cands)})" if cands else ""))


def load_law(law_id):
    return load_json(f"{law_id}.json")


def article_no(s):
    s = s.strip().replace(" ", "")
    m = re.fullmatch(r"(?:제)?(\d+)(?:조)?(?:의(\d+))?", s)
    if not m:
        sys.exit(f"조 번호 형식이 이상함: {s} (예: 17, 제17조, 43의2)")
    return f"제{m.group(1)}조" + (f"의{m.group(2)}" if m.group(2) else "")


def cmd_list(a):
    rows = index()
    w = max(len(e["id"]) for e in rows)
    for e in rows:
        short = f" ({e['short']})" if e.get("short") else ""
        print(f"{e['id']:<{w}}  {e['effectiveDate']}  {e['articleCount']:>4}조  {e['name']}{short}")
    print(f"\n{len(rows)}개 법령")


def cmd_search(a):
    words = [norm(w) for w in a.keywords.split() if w.strip()]
    if not words:
        sys.exit("검색어가 없음")
    ids = [find_law_id(a.law)] if a.law else [e["id"] for e in index()]
    hits = []
    for lid in ids:
        law = load_law(lid)
        for art in law["articles"]:
            body = norm(art["text"])
            if not all(w in body for w in words):
                continue
            score = sum(body.count(w) for w in words)
            # 제목에 들어 있으면 가산
            score += 5 * sum(w in norm(art["title"]) for w in words)
            lines = [ln for ln in art["text"].split("\n") if any(w in norm(ln) for w in words)]
            hits.append((score, law, art, lines))
    hits.sort(key=lambda h: -h[0])
    if not hits:
        print("찾은 조문 없음")
        return
    for score, law, art, lines in hits[: a.top]:
        title = f"({art['title']})" if art["title"] else ""
        print(f"■ {law['name']} {art['no']}{title}  [{law['id']}, 시행 {law['effectiveDate']}]")
        for ln in lines[:8]:
            print("   " + (ln if len(ln) <= 220 else ln[:220] + "…"))
        if len(lines) > 8:
            print(f"   … 외 {len(lines) - 8}줄")
        print()
    print(f"{len(hits)}개 조문 중 {min(a.top, len(hits))}개 표시")


def cmd_show(a):
    lid = find_law_id(a.law_id)
    law = load_law(lid)
    no = article_no(a.no)
    for art in law["articles"]:
        if art["no"] == no:
            print(f"{law['name']} {art['no']}" + (f"({art['title']})" if art["title"] else ""))
            print(f"[시행 {law['effectiveDate']}] [{law['promulgation']}]  {law['sourceUrl']}")
            print("-" * 60)
            print(art["text"])
            return
    sys.exit(f"{law['name']}에 {no} 없음")


def cmd_changes(a):
    data = load_json("changes.json")
    items = data["verified"] if isinstance(data, dict) else data
    lid = find_law_id(a.law) if a.law else None
    names = {e["id"]: e["name"] for e in index()}
    items = [c for c in items if not lid or c["lawId"] == lid]
    for c in sorted(items, key=lambda c: (c["effectiveDate"], c["lawId"])):
        print(f"■ {c['effectiveDate']}  {names.get(c['lawId'], c['lawId'])} {c['article']}"
              + (f"  — {c['topic']}" if c.get("topic") else ""))
        print(f"   전: {c['before']}")
        print(f"   후: {c['after']}")
        print(f"   근거: {c['sourceNote']}")
        print()
    print(f"검증된 개정 {len(items)}건")
    if isinstance(data, dict) and data.get("unverified") and not lid:
        print(f"(미검증 {len(data['unverified'])}건은 changes.json 의 unverified 참고)")


def cmd_upcoming(a):
    for u in load_json("upcoming.json"):
        print(f"■ {u['effectiveDate']}  {u['law']}  [{u['promulgation']}]")
        print(f"   {u['summary'][:300]}")
        print()


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("list").set_defaults(f=cmd_list)
    p = sub.add_parser("search")
    p.add_argument("keywords")
    p.add_argument("--law")
    p.add_argument("--top", type=int, default=10)
    p.set_defaults(f=cmd_search)
    p = sub.add_parser("show")
    p.add_argument("law_id")
    p.add_argument("no")
    p.set_defaults(f=cmd_show)
    p = sub.add_parser("changes")
    p.add_argument("--law")
    p.set_defaults(f=cmd_changes)
    sub.add_parser("upcoming").set_defaults(f=cmd_upcoming)
    a = ap.parse_args()
    a.f(a)


if __name__ == "__main__":
    main()
