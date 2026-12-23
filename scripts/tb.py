#!/usr/bin/env python3
"""교과서 줄 색인 조회 (data/textbook/pages.json, toc.json). 표준 라이브러리만 사용.

    python3 scripts/tb.py search "근로기준법 연소자" [--top 10]
    python3 scripts/tb.py page 170
    python3 scripts/tb.py page --printed 170
    python3 scripts/tb.py toc

검색은 띄어쓰기·문장 부호를 무시한다("근로 기준법" == "근로기준법").
줄 끝에서 끊긴 낱말도 찾을 수 있게 앞뒤 줄을 이어 붙인 창(window)에서 찾고,
창 안에 검색어가 몇 개나 들어 있는지로 순위를 매긴다.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
PAGES = os.path.join(ROOT, "data", "textbook", "pages.json")
TOC = os.path.join(ROOT, "data", "textbook", "toc.json")

STRIP = re.compile(r"[\s·‧・·.,:;!?'\"‘’“”「」『』《》〈〉<>()\[\]{}\-–—~*•※]+")


def norm(s: str) -> str:
    return STRIP.sub("", s).lower()


def load():
    with open(PAGES, encoding="utf-8") as f:
        pages = json.load(f)
    with open(TOC, encoding="utf-8") as f:
        toc = json.load(f)
    return pages, toc


def unit_label(toc_by_id, uid):
    if not uid:
        return "-"
    u = toc_by_id.get(uid)
    return f"{uid} {u['title']}" if u else uid


def printed_label(p):
    return f"교과서 {p['printedPage']}쪽" if p["printedPage"] is not None else "쪽 번호 없음"


def cmd_search(args, pages, toc_by_id):
    terms = [norm(t) for t in args.query.split()]
    terms = [t for t in terms if t]
    if not terms:
        print("검색어가 없습니다.", file=sys.stderr)
        return 1
    terms = list(dict.fromkeys(terms))
    whole = norm(args.query) if len(terms) > 1 else None
    W = args.window  # 창 = 가운데 줄 ± W 줄

    results = []
    for p in pages:
        lines = p["lines"]
        normed = [norm(l["text"]) for l in lines]
        for i in range(len(lines)):
            lo, hi = max(0, i - W), min(len(lines), i + W + 1)
            win = "".join(normed[lo:hi])
            hits = [t for t in terms if t in win]
            if not hits:
                continue
            # 가운데 줄(앞뒤 한 줄과 이어 붙인 것)에 걸리는 검색어 수: 순위의 동점 처리용
            near = "".join(normed[max(0, i - 1):i + 2])
            center = sum(1 for t in terms if t in normed[i])
            center_near = sum(1 for t in terms if t in near)
            occ = sum(win.count(t) for t in hits)
            phrase = 1 if whole and whole in win else 0
            score = (len(hits), phrase, center_near, center, sum(len(t) for t in hits), occ)
            results.append((score, p["pdfPage"], i))

    results.sort(key=lambda r: (r[0], -r[1], -r[2]), reverse=True)
    # 같은 쪽에서 서로 겹치는 창은 하나만
    picked = []
    taken = {}
    for score, pdf, i in results:
        if any(abs(i - j) <= W + 1 for j in taken.get(pdf, [])):
            continue
        if score[3] == 0:  # 가운데 줄에 검색어가 하나도 없으면 다른 창이 대표
            continue
        taken.setdefault(pdf, []).append(i)
        picked.append((score, pdf, i))
        if len(picked) >= args.top:
            break

    if not picked:
        print("결과 없음")
        return 0
    by_pdf = {p["pdfPage"]: p for p in pages}
    for rank, (score, pdf, i) in enumerate(picked, 1):
        p = by_pdf[pdf]
        lines = p["lines"]
        lo, hi = max(0, i - 1), min(len(lines), i + 2)
        print(f"[{rank}] pdf {pdf} | {printed_label(p)} | {lines[i]['n']}번째 줄 | "
              f"단원 {unit_label(toc_by_id, p['unitId'])} | 검색어 {score[0]}/{len(terms)}")
        for j in range(lo, hi):
            mark = ">" if j == i else " "
            print(f"  {mark} {lines[j]['n']:>3}\t{lines[j]['text']}")
        print()
    return 0


def cmd_page(args, pages, toc_by_id):
    if args.printed is not None:
        cands = [p for p in pages if p["printedPage"] == args.printed]
        if not cands:
            print(f"인쇄 쪽 {args.printed} 없음", file=sys.stderr)
            return 1
        p = cands[0]
    else:
        if args.pdfPage is None or not (1 <= args.pdfPage <= len(pages)):
            print("pdfPage 범위 밖", file=sys.stderr)
            return 1
        p = pages[args.pdfPage - 1]
    print(f"# pdf {p['pdfPage']} | {printed_label(p)} | 단원 {unit_label(toc_by_id, p['unitId'])} | "
          f"{p['image']} ({p['width']}x{p['height']})")
    for l in p["lines"]:
        print(f"{l['n']}\t{l['text']}")
    return 0


def cmd_toc(args, pages, toc):
    pdf2printed = {p["pdfPage"]: p["printedPage"] for p in pages}
    for u in toc:
        indent = "  " * (u["level"] - 1)
        a, b = u["pdfPageStart"], u["pdfPageEnd"]
        print(f"{indent}{u['id']:<6} {u['title']}  pdf {a}-{b} (교과서 {pdf2printed.get(a)}-{pdf2printed.get(b)}쪽)")
    return 0


def main():
    ap = argparse.ArgumentParser(description="교과서 줄 색인 조회")
    sub = ap.add_subparsers(dest="cmd", required=True)
    s = sub.add_parser("search", help="검색어로 교과서 줄 찾기")
    s.add_argument("query")
    s.add_argument("--top", type=int, default=10)
    s.add_argument("--window", type=int, default=2, help="가운데 줄 앞뒤로 몇 줄까지 한 창으로 볼지 (기본 2)")
    pg = sub.add_parser("page", help="한 쪽의 줄 전체")
    pg.add_argument("pdfPage", type=int, nargs="?")
    pg.add_argument("--printed", type=int, help="인쇄 쪽 번호로 찾기")
    sub.add_parser("toc", help="단원 목차")
    args = ap.parse_args()

    pages, toc = load()
    toc_by_id = {u["id"]: u for u in toc}
    if args.cmd == "search":
        return cmd_search(args, pages, toc_by_id)
    if args.cmd == "page":
        return cmd_page(args, pages, toc_by_id)
    return cmd_toc(args, pages, toc)


if __name__ == "__main__":
    sys.exit(main())
