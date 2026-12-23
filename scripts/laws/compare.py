#!/usr/bin/env python3
"""과거 시점의 법령 본문과 현행(data/laws/<id>.json)을 조문별로 비교한다. changes.json 검증용.

  python3 scripts/laws/compare.py labor-standards-act 2021-01-01            # 바뀐 조문 목록
  python3 scripts/laws/compare.py labor-standards-act 2021-01-01 제60조 제74조   # 해당 조문 diff
  python3 scripts/laws/compare.py labor-standards-act 2021-01-01 --all       # 바뀐 조문 전부 diff
  python3 scripts/laws/compare.py labor-standards-act --versions             # 연혁 목록

과거 본문은 국가법령정보센터 lsInfoR.do 를 그 시점에 시행 중이던 버전(lsiSeq·시행일)으로 불러온다.
"""
import argparse
import difflib
import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fetch  # noqa: E402
from registry import LAWS  # noqa: E402


def norm_no(s):
    m = re.fullmatch(r"(?:제)?(\d+)(?:조)?(?:의(\d+))?", s.replace(" ", ""))
    return f"제{m.group(1)}조" + (f"의{m.group(2)}" if m.group(2) else "") if m else s


def strip_notes(t):
    # <개정 …> 같은 꼬리표는 비교에서 뺀다
    return re.sub(r"\s*<(개정|신설|전문개정|본조신설|삭제)[^>]*>", "", t)


def text_at(entry, date8):
    lsi, lsid = fetch.resolve(entry["name"])
    vers = fetch.history(lsi, lsid)
    v = next((v for v in vers if v["efYd"] <= date8), None)
    if not v:
        sys.exit("그 시점의 버전 없음")
    _, _, head, arts = fetch.parse_body(fetch.fetch_body(v["lsiSeq"], v["efYd"]))
    return v, head, {a["no"]: a for a in arts}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("law_id")
    ap.add_argument("date", nargs="?")
    ap.add_argument("articles", nargs="*")
    ap.add_argument("--all", action="store_true")
    ap.add_argument("--versions", action="store_true")
    ap.add_argument("--raw", action="store_true", help="<개정 …> 꼬리표도 비교")
    ap.add_argument("--timeline", action="store_true",
                    help="date 이후 버전을 차례로 불러와 지정 조문이 언제 어떻게 바뀌었는지 출력")
    a = ap.parse_args()
    entry = next((e for e in LAWS if e["id"] == a.law_id), None)
    if not entry:
        sys.exit("registry 에 없는 id")
    if a.versions:
        lsi, lsid = fetch.resolve(entry["name"])
        for v in fetch.history(lsi, lsid):
            print(v["efYd"], v["lsiSeq"], v["label"])
        return
    date8 = a.date.replace("-", "")
    if a.timeline:
        return timeline(entry, date8, [norm_no(x) for x in a.articles], a.raw)
    with open(os.path.join(fetch.OUT, f"{a.law_id}.json"), encoding="utf-8") as f:
        cur = json.load(f)
    v, head, old = text_at(entry, date8)
    new = {x["no"]: x for x in cur["articles"]}
    print(f"과거: {head} (lsiSeq {v['lsiSeq']}, 시행 {v['efYd']})")
    print(f"현행: [시행 {cur['effectiveDate']}] [{cur['promulgation']}]")
    f = (lambda t: t) if a.raw else strip_notes
    targets = [norm_no(x) for x in a.articles]
    if not targets:
        changed = [n for n in new if n not in old or f(old[n]["text"]) != f(new[n]["text"])]
        removed = [n for n in old if n not in new]
        print("바뀌거나 새로 생긴 조문:", " ".join(changed) or "없음")
        if removed:
            print("없어진 조문:", " ".join(removed))
        if not a.all:
            return
        targets = changed
    for n in targets:
        o = f(old[n]["text"]).split("\n") if n in old else []
        c = f(new[n]["text"]).split("\n") if n in new else []
        print(f"\n===== {n} =====")
        if o == c:
            print("(같음)")
            continue
        for ln in difflib.unified_diff(o, c, "과거", "현행", n=0, lineterm=""):
            if not ln.startswith(("---", "+++", "@@")):
                print(ln)


def timeline(entry, date8, targets, raw=False):
    f = (lambda t: t) if raw else strip_notes
    lsi, lsid = fetch.resolve(entry["name"])
    vers = fetch.history(lsi, lsid)
    start = next((v for v in vers if v["efYd"] <= date8), None)
    chain = sorted([v for v in vers if v["efYd"] > date8], key=lambda v: (v["efYd"], v["ancYd"]))
    chain = ([start] if start else []) + chain
    prev = None
    for v in chain:
        _, _, head, arts = fetch.parse_body(fetch.fetch_body(v["lsiSeq"], v["efYd"]))
        arts = {x["no"]: x for x in arts}
        if prev is None:
            print(f"기준: {head}")
        else:
            for n in targets or sorted(set(arts) | set(prev)):
                o = f(prev[n]["text"]).split("\n") if n in prev else []
                c = f(arts[n]["text"]).split("\n") if n in arts else []
                if o != c:
                    print(f"\n##### {dashed(v['efYd'])} 시행 {n}  ← {v['label']}")
                    for ln in difflib.unified_diff(o, c, n=0, lineterm=""):
                        if not ln.startswith(("---", "+++", "@@")):
                            print(ln)
        prev = arts


def dashed(d8):
    return f"{d8[:4]}-{d8[4:6]}-{d8[6:]}"


if __name__ == "__main__":
    main()
