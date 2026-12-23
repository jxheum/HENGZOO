#!/usr/bin/env python3
"""최저임금위원회 '연도별 최저임금 결정현황' 표를 받아 data/laws/minimum-wage.json 에 저장한다.

  python3 scripts/laws/fetch_minimum_wage.py [--from 2017]
"""
import argparse
import datetime as dt
import html
import json
import os
import re
import urllib.request

URL = "https://www.minimumwage.go.kr/minWage/policy/decisionMain.do"
UA = ("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/124.0 Safari/537.36")
OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))),
                   "data", "laws", "minimum-wage.json")


def num(s):
    s = s.replace(",", "").strip()
    return int(s) if s.isdigit() else None


def d6(s):  # "26.07.14" → "2026-07-14"
    m = re.fullmatch(r"(\d\d)\.(\d\d)\.(\d\d)", s.strip())
    if not m:
        return None
    y = int(m.group(1))
    return f"{2000 + y if y < 80 else 1900 + y}-{m.group(2)}-{m.group(3)}"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--from", dest="since", type=int, default=2017)
    a = ap.parse_args()
    req = urllib.request.Request(URL, headers={"User-Agent": UA})
    s = urllib.request.urlopen(req, timeout=60).read().decode("utf-8", "replace")
    table = s[s.find("<table"): s.find("</table>")]
    items = []
    for tr in re.findall(r"<tr\b.*?</tr>", table, re.S):
        cells = [re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", c))).strip()
                 for c in re.findall(r"<t[dh]\b[^>]*>(.*?)</t[dh]>", tr, re.S)]
        if len(cells) < 7:
            continue
        m = re.match(r"'(\d\d)\.(\d\d)\.(\d\d)\s*~\s*'(\d\d)\.(\d\d)\.(\d\d)", cells[0])
        if not m:
            continue
        start_y = 2000 + int(m.group(1)) if int(m.group(1)) < 80 else 1900 + int(m.group(1))
        end_y = 2000 + int(m.group(4)) if int(m.group(4)) < 80 else 1900 + int(m.group(4))
        if m.group(2) != "01" or start_y < a.since:  # 연 단위로 바뀐 2007년 이후만
            continue
        rate = re.match(r"([\d.]+)\s*\(([\d,]+)\)", cells[4])
        items.append({
            "year": start_y,
            "period": f"{start_y}-{m.group(2)}-{m.group(3)} ~ {end_y}-{m.group(5)}-{m.group(6)}",
            "hourly": num(cells[1]),
            "daily8h": num(cells[2]),
            "monthly209h": num(cells[3]),
            "increaseRate": float(rate.group(1)) if rate else None,
            "increaseAmount": num(rate.group(2)) if rate else None,
            "decidedAt": d6(cells[5]),
            "noticedAt": d6(cells[6]),
            "sourceUrl": URL,
        })
    items.sort(key=lambda x: x["year"])
    out = {
        "source": "최저임금위원회 「연도별 최저임금 결정현황」",
        "sourceUrl": URL,
        "fetchedAt": dt.datetime.now(dt.timezone(dt.timedelta(hours=9))).isoformat(timespec="seconds"),
        "note": "시간급(원). 일급은 8시간, 월급은 주 40시간·유급 주휴 포함 월 209시간 기준(고시 기준). "
                "적용연도 최저임금은 전년도 8월 5일까지 고용노동부장관이 결정·고시한다(최저임금법 제8조).",
        "items": items,
    }
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
        f.write("\n")
    for x in items:
        print(x["year"], x["hourly"], x["monthly209h"], x["increaseRate"])


if __name__ == "__main__":
    main()
