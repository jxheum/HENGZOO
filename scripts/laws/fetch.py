#!/usr/bin/env python3
"""국가법령정보센터(www.law.go.kr) 공개 화면에서 현행 법령 본문을 받아 data/laws/ 에 저장한다.

표준 라이브러리만 쓴다. Open API(DRF)는 OC(계정 id)가 필요해서 쓰지 않고,
웹 화면이 불러오는 HTML 조각 엔드포인트를 그대로 쓴다.

  /법령/<법령명>           → 현행 lsiSeq, lsId
  /LSW/lsHstListR.do       → 연혁(버전) 목록: lsiSeq·공포일·공포번호·시행일
  /LSW/lsInfoR.do          → 특정 버전·시행일 기준 본문 (nwJoYnInfo=N: 앞으로 시행될 조문 상자 제외)
  /LSW/lsRvsDocInfoR.do    → 제정·개정이유 + 제정·개정문

사용:
  python3 scripts/laws/fetch.py                 # 전부
  python3 scripts/laws/fetch.py labor-standards-act minimum-wage-act
  python3 scripts/laws/fetch.py --today 2026-11-23 --no-history

기준일(--today, 기본: 오늘)에 시행 중인 버전 = 연혁 목록에서 시행일 <= 기준일 인 것 중 가장 최근.
기준일 이후 시행 예정인 버전은 data/laws/upcoming.json 에 남긴다.
--history 를 켜면(기본) 2021-01-01 이후 연혁별 개정이유·개정문을 data/laws/history/<id>.json 에 남긴다.
"""
import argparse
import datetime as dt
import html
import json
import os
import re
import sys
import tempfile
import time
import urllib.parse
import urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from registry import LAWS  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, "data", "laws")
BASE = "https://www.law.go.kr"
UA = ("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/124.0 Safari/537.36")
CACHE = os.path.join(tempfile.gettempdir(), "hangzoo-law-cache")
DELAY = 1.0
HISTORY_SINCE = "20210101"

_last = [0.0]


def http(url, data=None, cache_key=None, refresh=False):
    """GET(data=None) 또는 POST(form). 결과는 임시 캐시에 둔다(같은 요청 반복 방지)."""
    path = None
    if cache_key:
        os.makedirs(CACHE, exist_ok=True)
        path = os.path.join(CACHE, re.sub(r"[^\w.-]", "_", cache_key) + ".html")
        if not refresh and os.path.exists(path):
            with open(path, encoding="utf-8") as f:
                return f.read()
    wait = DELAY - (time.time() - _last[0])
    if wait > 0:
        time.sleep(wait)
    body = urllib.parse.urlencode(data).encode() if data is not None else None
    req = urllib.request.Request(url, data=body, headers={
        "User-Agent": UA,
        "Referer": BASE + "/LSW/main.html",
        "Accept-Language": "ko-KR,ko;q=0.9",
    })
    for attempt in range(4):
        try:
            with urllib.request.urlopen(req, timeout=180) as r:
                text = r.read().decode("utf-8", "replace")
            break
        except Exception as e:  # 네트워크 오류는 잠깐 쉬고 다시
            if attempt == 3:
                raise
            print(f"  ! {e} — retry", file=sys.stderr)
            time.sleep(3 * (attempt + 1))
    _last[0] = time.time()
    if path:
        with open(path, "w", encoding="utf-8") as f:
            f.write(text)
    return text


def hidden(s, key):
    m = re.search(r'id="%s"[^>]*value="([^"]*)"' % re.escape(key), s)
    return m.group(1) if m else None


def resolve(name, refresh=False):
    url = BASE + "/" + urllib.parse.quote("법령/" + name)
    s = http(url, cache_key="main_" + name, refresh=refresh)
    lsi, lsid = hidden(s, "lsiSeq"), hidden(s, "lsId")
    if not lsi or not lsid:
        raise RuntimeError(f"법령을 찾지 못함: {name}")
    return lsi, lsid


def ymd(s):
    """'2026. 4. 7.' → '2026-04-07'"""
    m = re.search(r"(\d{4})\.\s*(\d{1,2})\.\s*(\d{1,2})", s)
    return f"{m.group(1)}-{int(m.group(2)):02d}-{int(m.group(3)):02d}" if m else None


def dash(d8):
    return f"{d8[:4]}-{d8[4:6]}-{d8[6:8]}"


def history(lsi, lsid, refresh=False):
    s = http(BASE + "/LSW/lsHstListR.do",
             {"lsiSeq": lsi, "lsId": lsid, "ancYnChk": "0", "chrClsCd": "010202"},
             cache_key=f"hst_{lsid}", refresh=refresh)
    # 한국어 연혁 탭만 (영문 연혁 탭은 뒤에 나온다)
    i = s.find('<div data-id="KO"')
    j = s.find('<div data-id="ENG"', i + 1)
    ko = s[i:j if j > 0 else len(s)] if i >= 0 else s
    out = []
    for m in re.finditer(r"lsViewLsHst2\('(\d+)',\s*'(\d+)',\s*'(\d+)',\s*'(\d+)'[^)]*\).*?"
                         r'<div class="subtit1_1">\s*(.*?)\s*</div>', ko, re.S):
        label = re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", "", m.group(5)))).strip()
        out.append({"lsiSeq": m.group(1), "ancYd": m.group(2), "ancNo": m.group(3),
                    "efYd": m.group(4), "label": label})
    return out


def promulgation_from_label(label):
    # "[시행2026. 10. 8.] [법률 제21533호 2026. 4. 7., 일부개정]" → "법률 제21533호, 2026. 4. 7., 일부개정"
    parts = re.findall(r"\[([^\]]*)\]", label)
    p = parts[1] if len(parts) > 1 else label
    p = p.replace("고용노동부...", "고용노동부령")
    return re.sub(r"(제\d+호)\s+(\d{4}\.)", r"\1, \2", p).strip()


def promulgation_from_head(head):
    # 본문 머리 "[시행 2026. 10. 8.] [법률 제21533호, 2026. 4. 7., 일부개정]" 의 두 번째 괄호
    parts = re.findall(r"\[([^\]]*)\]", head or "")
    return parts[1].strip() if len(parts) > 1 else None


# ───────────── 본문 파싱 ─────────────

def clean_inline(fragment):
    x = fragment
    x = re.sub(r"<input[^>]*>", "", x)
    x = re.sub(r"<img[^>]*alt=\"([^\"]*)\"[^>]*>", lambda m: "" if "버튼" in m.group(1) else f"[{m.group(1)}]", x)
    x = re.sub(r"<br\s*/?>", "\n", x)
    x = re.sub(r"<[^>]+>", "", x)
    x = html.unescape(x).replace("\xa0", " ")
    lines = [re.sub(r"[ \t]+", " ", ln).strip() for ln in x.split("\n")]
    return "\n".join(ln for ln in lines if ln)


def block_lines(seg):
    """조문 한 덩어리(HTML)에서 줄 목록을 뽑는다. <p> 하나 = 한 줄, 표는 칸을 ' | ' 로."""
    seg = re.sub(r'<div class="pgroup babl".*', "", seg, flags=re.S)  # 앞으로 시행될 조문 상자 제외
    seg = re.sub(r'<ul class="lawico01">.*?</ul>', "", seg, flags=re.S)
    lines = []
    for m in re.finditer(r"<p\b[^>]*>(.*?)</p>|<table\b.*?</table>", seg, re.S):
        if m.group(0).startswith("<table"):
            for tr in re.findall(r"<tr\b.*?</tr>", m.group(0), re.S):
                cells = [clean_inline(td) for td in re.findall(r"<t[dh]\b[^>]*>(.*?)</t[dh]>", tr, re.S)]
                row = " | ".join(c.replace("\n", " ") for c in cells)
                if row.strip(" |"):
                    lines.append(row)
            continue
        t = clean_inline(m.group(1))
        if t:
            lines.extend(t.split("\n"))
    return lines


ART_HEAD = re.compile(r"^(제\d+조(?:의\d+)?)\s*(?:\(([^)]*(?:\([^)]*\)[^)]*)*)\))?\s*(.*)$")


def parse_body(s):
    head = re.search(r'<div class="ct_sub">\s*<span>(.*?)</span>', s, re.S)
    head = clean_inline(head.group(1)) if head else ""
    h2 = re.search(r"<h2>(.*?)</h2>", s, re.S)
    official = clean_inline(h2.group(1)) if h2 else ""
    m = re.search(r"\s*\(\s*약칭\s*:\s*([^)]*?)\s*\)\s*$", official)
    abbr = m.group(1).strip() if m else ""
    official = official[: m.start()].strip() if m else official.strip()
    anchors = list(re.finditer(r'<a name="([^"]+)" id="[^"]*"></a>', s))
    articles = []
    for i, a in enumerate(anchors):
        m = re.fullmatch(r"J(\d+):(\d+)", a.group(1))
        if not m:
            continue
        end = anchors[i + 1].start() if i + 1 < len(anchors) else len(s)
        lines = block_lines(s[a.end():end])
        if not lines:
            continue
        jo, br = int(m.group(1)), int(m.group(2))
        no = f"제{jo}조" + (f"의{br}" if br else "")
        hm = ART_HEAD.match(lines[0])
        if not hm or hm.group(1) != no:
            raise RuntimeError(f"조문 머리 불일치: {no} / {lines[0][:60]}")
        title = (hm.group(2) or "").strip()
        rest = hm.group(3).strip()
        if not title and re.match(r"^삭제\b", rest):
            title = "삭제"
        bm = re.match(r"^\[([^\]]+)\]\s*(.*)$", rest) if not title else None
        if bm and not re.search(r"이동|시행일|유효", bm.group(1)):  # 민법 제50조 처럼 [제목] 꼴
            title, rest = bm.group(1).strip(), bm.group(2).strip()
            lines[0] = f"{no}({title})" + (" " + rest if rest else "")
            articles.append({"no": no, "title": title, "text": "\n".join(lines)})
            continue
        lines[0] = no + (f"({hm.group(2)})" if hm.group(2) is not None else "") + (" " + rest if rest else "")
        articles.append({"no": no, "title": title, "text": "\n".join(lines)})
    return official, abbr, head, articles


def fetch_body(lsi, efyd, refresh=False):
    return http(BASE + "/LSW/lsInfoR.do",
                {"lsiSeq": lsi, "efYd": efyd, "chrClsCd": "010202", "ancYnChk": "0",
                 "nwJoYnInfo": "N", "efGubun": "Y"},
                cache_key=f"body_{lsi}_{efyd}", refresh=refresh)


def fetched_at(lsi, efyd):
    """본문을 실제로 내려받은 시각(캐시 파일 수정 시각), KST."""
    p = os.path.join(CACHE, f"body_{lsi}_{efyd}.html")
    ts = os.path.getmtime(p) if os.path.exists(p) else time.time()
    return dt.datetime.fromtimestamp(ts, dt.timezone(dt.timedelta(hours=9))).isoformat(timespec="seconds")


def fetch_reason(lsi, refresh=False):
    s = http(BASE + "/LSW/lsRvsDocInfoR.do", {"lsiSeq": lsi, "chrClsCd": "010202"},
             cache_key=f"rvs_{lsi}", refresh=refresh)
    s = re.sub(r"<script.*?</script>", "", s, flags=re.S)
    s = re.sub(r"</p>|<br\s*/?>|</div>|</li>", "\n", s)
    t = html.unescape(re.sub(r"<[^>]+>", "", s)).replace("\xa0", " ")
    t = "\n".join(re.sub(r"[ \t]+", " ", ln).strip() for ln in t.split("\n"))
    t = re.sub(r"\n{2,}", "\n", t).strip()
    reason, text = t, ""
    if "【제정·개정문】" in t:
        reason, text = t.split("【제정·개정문】", 1)
    reason = reason.split("【제정·개정이유】", 1)[-1]
    for junk in ("제정·개정문보기", "전체 제정·개정문보기", "제정·개정이유보기"):
        reason = reason.replace(junk, "")
        text = text.replace(junk, "")
    return reason.strip(), text.strip()


# ───────────── 메인 ─────────────

def run(entry, today8, refresh=False, with_history=True):
    lid, name = entry["id"], entry["name"]
    print(f"- {lid}: {name}", file=sys.stderr)
    lsi0, lsid = resolve(name, refresh)
    vers = history(lsi0, lsid, refresh)
    if not vers:
        raise RuntimeError(f"연혁 없음: {name}")
    current = next((v for v in vers if v["efYd"] <= today8), None)
    if current is None:
        raise RuntimeError(f"현행 버전 없음: {name}")
    s = fetch_body(current["lsiSeq"], current["efYd"], refresh)
    official, abbr, head, articles = parse_body(s)
    if official and official != name:
        print(f"  ! 공식 명칭: {official}", file=sys.stderr)
        name = official
    if not articles:
        raise RuntimeError(f"조문 0개: {name}")
    if entry.get("only"):
        keep = set(entry["only"])
        articles = [a for a in articles if a["no"] in keep]
    if f"[시행 {int(current['efYd'][:4])}. {int(current['efYd'][4:6])}. {int(current['efYd'][6:])}.]" not in head:
        print(f"  ! 머리글 시행일 확인 필요: {head}", file=sys.stderr)
    law = {
        "id": lid,
        "name": name,
        **({"short": abbr or entry["short"]} if (abbr or entry.get("short")) else {}),
        "effectiveDate": dash(current["efYd"]),
        "promulgation": promulgation_from_head(head) or promulgation_from_label(current["label"]),
        "sourceUrl": f"{BASE}/LSW/lsInfoP.do?lsiSeq={current['lsiSeq']}&efYd={current['efYd']}&ancYnChk=0",
        "fetchedAt": fetched_at(current["lsiSeq"], current["efYd"]),
        "articles": articles,
    }
    with open(os.path.join(OUT, f"{lid}.json"), "w", encoding="utf-8") as f:
        json.dump(law, f, ensure_ascii=False, indent=1)
        f.write("\n")

    upcoming = []
    for v in vers:
        if v["efYd"] > today8:
            reason, text = fetch_reason(v["lsiSeq"], refresh)
            upcoming.append({
                "lawId": lid, "law": name, "effectiveDate": dash(v["efYd"]),
                "promulgation": promulgation_from_label(v["label"]),
                "summary": summarize(reason),
                "effectiveClause": addenda_effective(text),
                "sourceUrl": f"{BASE}/LSW/lsInfoP.do?lsiSeq={v['lsiSeq']}&efYd={v['efYd']}&ancYnChk=0",
            })

    if with_history:
        hist = []
        seen = {}
        for v in vers:
            if v["efYd"] < HISTORY_SINCE:
                continue
            if v["lsiSeq"] not in seen:
                seen[v["lsiSeq"]] = fetch_reason(v["lsiSeq"], refresh)
            reason, text = seen[v["lsiSeq"]]
            hist.append({"lsiSeq": v["lsiSeq"], "effectiveDate": dash(v["efYd"]),
                         "promulgation": promulgation_from_label(v["label"]),
                         "reason": reason, "amendmentText": text})
        os.makedirs(os.path.join(OUT, "history"), exist_ok=True)
        with open(os.path.join(OUT, "history", f"{lid}.json"), "w", encoding="utf-8") as f:
            json.dump({"lawId": lid, "name": name, "lsId": lsid, "versions": hist},
                      f, ensure_ascii=False, indent=1)
            f.write("\n")
    return law, upcoming


def addenda_effective(text):
    """제정·개정문의 부칙 시행일 조항(단계 시행이면 어느 조문이 언제 시행되는지 알 수 있다)."""
    i = text.rfind("부칙")
    seg = text[i:] if i >= 0 else ""
    m = re.search(r"(제1조\s*\(시행일\).*?)(?=\n?제2조\s*\(|$)", seg, re.S) or \
        re.search(r"(①?\s*\(?시행일\)?.*?)(?=\n②|\n제2조|$)", seg, re.S)
    return re.sub(r"\s+", " ", m.group(1)).strip()[:800] if m else ""


def summarize(reason, limit=600):
    r = re.sub(r"\s+", " ", reason)
    r = re.sub(r"<법[^>]{0,4}제공>", "", r).strip()
    r = re.sub(r"^전체\s*", "", r)
    r = re.sub(r"^\[[^\]]*\]\s*", "", r)
    r = r.replace("◇ 개정이유 및 주요내용", "").replace("◇ 개정이유", "").strip()
    return r if len(r) <= limit else r[:limit].rstrip() + "…"


def write_index():
    items = []
    for e in LAWS:
        p = os.path.join(OUT, f"{e['id']}.json")
        if not os.path.exists(p):
            continue
        with open(p, encoding="utf-8") as f:
            law = json.load(f)
        arts = law.pop("articles")
        law["articleCount"] = len(arts)
        items.append(law)
    with open(os.path.join(OUT, "index.json"), "w", encoding="utf-8") as f:
        json.dump(items, f, ensure_ascii=False, indent=1)
        f.write("\n")
    return items


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("ids", nargs="*")
    ap.add_argument("--today", default=dt.date.today().isoformat())
    ap.add_argument("--refresh", action="store_true", help="임시 캐시 무시")
    ap.add_argument("--no-history", action="store_true")
    a = ap.parse_args()
    today8 = a.today.replace("-", "")
    os.makedirs(OUT, exist_ok=True)
    todo = [e for e in LAWS if not a.ids or e["id"] in a.ids]
    up_path = os.path.join(OUT, "upcoming.json")
    upcoming = []
    if os.path.exists(up_path) and a.ids:
        with open(up_path, encoding="utf-8") as f:
            upcoming = [u for u in json.load(f) if u["lawId"] not in a.ids]
    failed = []
    for e in todo:
        try:
            law, up = run(e, today8, a.refresh, not a.no_history)
            upcoming.extend(up)
            print(f"  {law['effectiveDate']} {len(law['articles'])}조", file=sys.stderr)
        except Exception as ex:
            failed.append((e["id"], str(ex)))
            print(f"  ! 실패: {ex}", file=sys.stderr)
    order = {e["id"]: i for i, e in enumerate(LAWS)}
    upcoming.sort(key=lambda u: (order.get(u["lawId"], 999), u["effectiveDate"]))
    with open(up_path, "w", encoding="utf-8") as f:
        json.dump(upcoming, f, ensure_ascii=False, indent=1)
        f.write("\n")
    write_index()
    if failed:
        print("실패:", failed, file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
