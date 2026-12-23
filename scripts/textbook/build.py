#!/usr/bin/env python3
"""교과서 줄 색인 빌드.

    python3 scripts/textbook/build.py            # pages.json, toc.json 만 다시 만듦
    python3 scripts/textbook/build.py --images   # 쪽 이미지(public/textbook/p-NNN.jpg)도 다시 렌더링

필요: poppler (pdftotext, pdfinfo, pdftoppm). 이미지 회전에는 macOS sips 를 쓴다.
표준 라이브러리만 사용.

출력 형태는 lib/types.ts 의 TextbookPage / TextbookLine / TocUnit 을 따른다.
주의: 줄 번호(n)는 한번 공개되면 바뀌면 안 된다(다른 데이터가 "N쪽 M번째 줄"로 인용).
읽기 순서 로직을 고치면 data/textbook/pages.json 의 기존 번호와 비교해 볼 것.
"""
from __future__ import annotations

import html
import json
import os
import re
import shutil
import struct
import subprocess
import sys
import tempfile

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
PDF = os.path.join(ROOT, "천재_고등_성공적인직업생활(강상욱)_교과서.pdf")
OUT_DATA = os.path.join(ROOT, "data", "textbook")
OUT_IMG = os.path.join(ROOT, "public", "textbook")
IMG_WIDTH = 1500
JPEG_QUALITY = 80

# 앞부속(표지·머리말·구성·차례)과 뒷부속 집필진 소개: 인쇄 쪽 번호 없음.
FRONT_MATTER_LAST = 7      # PDF 1~7
UNNUMBERED_BACK = {280}    # 집필진 소개

# ───────────────────────── 차례 (교과서 6~7쪽에서 옮김, 인쇄 쪽 번호) ─────────────────────────
# (id, title, printedStart). 레벨은 id 의 '-' 개수로 정해진다.
TOC_SRC = [
    ("1", "일과 직업", 8),
    ("1-1", "일과 직업의 의미와 가치", 10),
    ("1-1-1", "일과 직업의 의미", 11),
    ("1-1-2", "직업의 가치", 14),
    ("1-2", "생애 발달과 직업적 성공", 18),
    ("1-2-1", "생애 발달의 개념과 과정", 19),
    ("1-2-2", "생애 발달 과정에서의 직업적 성공", 22),
    ("2", "진로 직업 설계와 직업 기초 능력", 32),
    ("2-1", "진로 직업 탐색과 설계", 34),
    ("2-1-1", "진로와 직업에 대한 정보 탐색", 35),
    ("2-1-2", "성공한 직업인의 진로 직업 설계", 38),
    ("2-1-3", "합리적인 진로 직업 설계", 42),
    ("2-2", "직업 기초 능력의 종류", 46),
    ("2-2-1", "직업 기초 능력의 의미", 47),
    ("2-2-2", "직업 기초 능력의 영역", 48),
    ("2-3", "직업 기초 능력의 개발", 58),
    ("2-3-1", "직업 기초 능력과 성공적인 직업 생활", 59),
    ("2-3-2", "직업 기초 능력의 향상", 60),
    ("3", "취업과 창업", 70),
    ("3-1", "합리적 의사 결정과 취업", 72),
    ("3-1-1", "합리적인 의사 결정", 73),
    ("3-1-2", "경력 개발 경로와 취업", 78),
    ("3-2", "취업 계획과 구직 활동", 82),
    ("3-2-1", "취업 계획의 수립", 83),
    ("3-2-2", "효과적인 구직 활동", 86),
    ("3-3", "면접과 이미지 메이킹", 94),
    ("3-3-1", "면접의 개념과 유형", 95),
    ("3-3-2", "이미지 메이킹의 의미와 요소", 102),
    ("3-4", "창업 절차와 실제", 110),
    ("3-4-1", "창업의 의미와 절차", 111),
    ("3-4-2", "창업의 실제", 118),
    ("4", "직업 생활과 직업 윤리", 128),
    ("4-1", "직업 생활에 대한 이해", 130),
    ("4-1-1", "다양한 직업 생활 모습", 131),
    ("4-1-2", "직업 생활의 의미와 중요성", 136),
    ("4-2", "직장에서의 인간관계", 140),
    ("4-2-1", "직업인의 기본자세", 141),
    ("4-2-2", "직장 내 인간관계 갈등과 극복", 144),
    ("4-3", "직업 윤리와 사회 문제", 150),
    ("4-3-1", "직업 윤리", 151),
    ("4-3-2", "직업 윤리와 사회 윤리", 154),
    ("5", "근로관계와 산업 안전", 166),
    ("5-1", "근로관계와 법", 168),
    ("5-1-1", "근로 관련 법", 169),
    ("5-1-2", "근로관계와 근로 계약 체결", 172),
    ("5-1-3", "권익의 침해와 차별 시정", 176),
    ("5-2", "고용 서비스와 사회 제도", 182),
    ("5-2-1", "고용 서비스의 의미와 중요성", 183),
    ("5-2-2", "고용 보험 제도", 186),
    ("5-3", "협력적 노사 관계", 192),
    ("5-3-1", "노사 관계의 의미와 중요성", 193),
    ("5-3-2", "노동조합과 사용자 단체", 196),
    ("5-3-3", "상생의 노사 문화", 200),
    ("5-4", "산업 안전과 재해 예방", 204),
    ("5-4-1", "안전사고 원인", 205),
    ("5-4-2", "산업 안전사고 형태별 안전 대책", 208),
    ("5-4-3", "산업 재해 예방 대책과 처리 방법", 211),
    ("6", "경력 관리와 평생 학습", 224),
    ("6-1", "경력 관리와 개발", 226),
    ("6-1-1", "경력의 의미와 중요성", 227),
    ("6-1-2", "경력 개발 방법", 232),
    ("6-2", "평생 학습", 240),
    ("6-2-1", "평생 학습의 의미와 중요성", 241),
    ("6-2-2", "평생 학습의 활성화 방안", 244),
    ("6-3", "미래 사회와 직업 세계의 변화", 252),
    ("6-3-1", "직업 세계의 변화 동향과 특징", 253),
    ("6-3-2", "미래 사회와 직업 세계의 변화", 256),
]
APPENDIX_PRINTED_START = 266  # 부록 (단원 아님)


def run(cmd: list[str]) -> str:
    return subprocess.run(cmd, check=True, capture_output=True).stdout.decode("utf-8", "replace")


# ───────────────────────── PDF 읽기 ─────────────────────────

def page_info(n_pages: int) -> list[dict]:
    """쪽마다 CropBox(왼쪽 위 원점, MediaBox 기준)와 회전."""
    out = run(["pdfinfo", "-box", "-f", "1", "-l", str(n_pages), PDF])
    info = [dict() for _ in range(n_pages)]
    for m in re.finditer(r"Page\s+(\d+)\s+(MediaBox|CropBox|rot):\s+(.*)", out):
        i = int(m.group(1)) - 1
        if m.group(2) == "rot":
            info[i]["rot"] = int(float(m.group(3)))
        else:
            info[i][m.group(2)] = [float(v) for v in m.group(3).split()]
    return info


def n_pages() -> int:
    return int(re.search(r"Pages:\s+(\d+)", run(["pdfinfo", PDF])).group(1))


ATTR = re.compile(r'(\w+)="([^"]*)"')


def parse_bbox_layout() -> list[dict]:
    with tempfile.TemporaryDirectory() as td:
        path = os.path.join(td, "bbox.html")
        subprocess.run(["pdftotext", "-bbox-layout", PDF, path], check=True, capture_output=True)
        doc = open(path, encoding="utf-8").read()
    pages = []
    for pm in re.finditer(r"<page ([^>]*)>(.*?)</page>", doc, re.S):
        pa = dict(ATTR.findall(pm.group(1)))
        blocks = []
        for bm in re.finditer(r"<block [^>]*>(.*?)</block>", pm.group(2), re.S):
            lines = []
            for lm in re.finditer(r"<line ([^>]*)>(.*?)</line>", bm.group(1), re.S):
                words = []
                for wm in re.finditer(r"<word ([^>]*)>(.*?)</word>", lm.group(2), re.S):
                    a = dict(ATTR.findall(wm.group(1)))
                    words.append((float(a["xMin"]), float(a["yMin"]), float(a["xMax"]), float(a["yMax"]),
                                  html.unescape(wm.group(2))))
                if words:
                    lines.append(words)
            if lines:
                blocks.append(lines)
        pages.append({"w": float(pa["width"]), "h": float(pa["height"]), "blocks": blocks})
    return pages


# ───────────────────────── 줄 정리 ─────────────────────────

JUNK = re.compile(r"indd|\d{4}-\d{2}-\d{2}\s*오[전후]|^\)\d*$")
ROMAN = "ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ"
FOOTER_LEFT = re.compile(rf"^(\d{{1,3}})\s*([{ROMAN}]\s*\..*|부록)$")
SYMBOLS_ONLY = re.compile(r"^[\W_]+$")
# 그림 속 말풍선·세로 글씨가 깨져서 생기는 한두 글자 조각
FRAGMENTS = set(
    "을 는 이 기 로 지 중 하 상 준 서 점 도 적 에 다 어 보 계 주 안 자 관 원 게 니 성 력 저 급 가 은 를 의 와 과 고 요 나 까 며 면 것 수 할 한 된 될 있 없 시 리 라 해 우 그 거 데 듯 네 죠 야".split()
) | set("에서 에게 에는 서는 있어 이지 로서 있는 어게 적로 이다 하는 하고 해요 어요 나요 까요 니다 습니 는데 지만 려고 으로 에도".split())
BUBBLE = set("이 가 을 를 는 은 다 까 요 에 의".split())
ROMAN_ASCII = re.compile(r"^(I|II|III|IV|V|VI)$")


def is_garbage(text: str, x0: float, crop_w: float, in_paragraph: bool = False) -> bool:
    c = re.sub(r"\s+", "", text)
    if not c:
        return True
    if SYMBOLS_ONLY.match(c) and not re.search(r"[①-⑳]", c):
        return True
    if len(c) <= 2 and not in_paragraph:
        core = re.sub(r"[.?!,~·]", "", c)
        if not core:
            return True
        if core in FRAGMENTS:
            return True
    # "이 다 까?" 처럼 한 글자씩 흩어진 말풍선 조각
    toks = [re.sub(r"[.?!,~·]", "", t) for t in text.split()]
    if 2 <= len(toks) <= 4 and all(len(t) <= 1 for t in toks) and not any(t.isdigit() for t in toks) \
            and ("?" in text or all(t in BUBBLE or not t for t in toks)):
        return True
    # 그림 속 말풍선에서 조사만 남은 조각: "는 에게", "는 것이", "있을까 ?"
    if len(c) <= 4 and len(toks) >= 2 and all(t in FRAGMENTS or not t for t in toks):
        return True
    if re.fullmatch(r"[가-힣]{0,2}까\?|\?", c):
        return True
    # 쪽 가장자리의 단원 탭 (I, II, … 세로 막대)
    if ROMAN_ASCII.match(c) and x0 > crop_w * 0.95:
        return True
    return False


def transform_word(w, rot: int, page_w: float, page_h: float):
    """회전된 쪽(/Rotate 90)의 좌표를 바로 세운 쪽 좌표로."""
    x0, y0, x1, y1, t = w
    if rot == 90:
        # 표시 좌표계 폭 page_w(=MediaBox 높이). 반시계 90° 돌려 세운다: (x, y) -> (y, W - x)
        return (y0, page_w - x1, y1, page_w - x0, t)
    if rot == 270:
        return (page_h - y1, x0, page_h - y0, x1, t)
    if rot == 180:
        return (page_w - x1, page_h - y1, page_w - x0, page_h - y0, t)
    return w


def union(boxes):
    return (min(b[0] for b in boxes), min(b[1] for b in boxes), max(b[2] for b in boxes), max(b[3] for b in boxes))


# ───────────────────────── 읽기 순서 (XY-cut) ─────────────────────────

def gaps(intervals, min_gap):
    """구간 목록을 합쳐서 그 사이 빈 틈 [(start, end)] 을 돌려준다."""
    iv = sorted(intervals)
    out = []
    cur_end = iv[0][1]
    for s, e in iv[1:]:
        if s - cur_end >= min_gap:
            out.append((cur_end, s))
        cur_end = max(cur_end, e)
    return out


def order_units(units, crop_w, margin_side=None):
    """units: [{'box':(x0,y0,x1,y1), ...}] (크롭 기준 좌표). 읽는 순서로 정렬해 돌려준다."""
    if len(units) <= 1:
        return list(units)
    eps = 0.8
    xs = [(u["box"][0] + eps, u["box"][2] - eps) for u in units]
    ys = [(u["box"][1] + eps, u["box"][3] - eps) for u in units]
    vgaps = gaps(xs, 6.0)
    hgaps = gaps(ys, 1.5)

    def split_v(g):
        mid = (g[0] + g[1]) / 2
        L = [u for u in units if (u["box"][0] + u["box"][2]) / 2 < mid]
        R = [u for u in units if (u["box"][0] + u["box"][2]) / 2 >= mid]
        return L, R

    # 1) 날개(바깥 여백 단) 분리: 본문 먼저, 날개 나중.
    for g in sorted(vgaps, key=lambda g: g[0] - g[1]):
        if g[1] - g[0] < 8:
            continue
        L, R = split_v(g)
        if not L or not R:
            continue
        lb, rb = union([u["box"] for u in L]), union([u["box"] for u in R])
        lw, rw = lb[2] - lb[0], rb[2] - rb[0]
        if margin_side == "right" and rb[0] >= 0.68 * crop_w and rw <= 0.25 * crop_w and lw >= 0.45 * crop_w:
            return order_units(L, crop_w, margin_side) + order_units(R, crop_w, margin_side)
        if margin_side == "left" and lb[2] <= 0.35 * crop_w and lw <= 0.25 * crop_w and rw >= 0.45 * crop_w:
            return order_units(R, crop_w, margin_side) + order_units(L, crop_w, margin_side)

    best_v = max(vgaps, key=lambda g: g[1] - g[0]) if vgaps else None
    best_h = max(hgaps, key=lambda g: g[1] - g[0]) if hgaps else None

    def is_column_split(g):
        # 좌우 모두 영역 높이의 대부분을 차지하면 '단 나눔'으로 본다 (그림 때문에 생긴 가로 틈보다 우선).
        if g[1] - g[0] < 12:
            return False
        L, R = split_v(g)
        if not L or not R:
            return False
        top = min(u["box"][1] for u in units)
        bot = max(u["box"][3] for u in units)
        hh = max(bot - top, 1)
        lb, rb = union([u["box"] for u in L]), union([u["box"] for u in R])
        return (lb[3] - lb[1]) >= 0.6 * hh and (rb[3] - rb[1]) >= 0.6 * hh

    use_v = False
    if best_v and (not best_h or (best_v[1] - best_v[0]) > (best_h[1] - best_h[0]) or is_column_split(best_v)):
        use_v = True
        if best_h:
            # 표처럼 좌우가 행 단위로 나란하면 행 먼저 읽는다.
            L, R = split_v(best_v)
            yl = [(u["box"][1] + u["box"][3]) / 2 for u in L]
            yr = [(u["box"][1] + u["box"][3]) / 2 for u in R]
            if len(L) >= 2 and len(R) >= 2:
                matched_l = sum(1 for a in yl if any(abs(a - b) < 3 for b in yr))
                matched_r = sum(1 for b in yr if any(abs(a - b) < 3 for a in yl))
                if os.environ.get("TBDEBUG"): print("ALIGN", len(L), len(R), matched_l, matched_r, round(best_v[1]-best_v[0],1), round(best_h[1]-best_h[0],1), file=sys.stderr)
                if matched_l >= 0.6 * len(L) and matched_r >= 0.6 * len(R):
                    use_v = False
    if use_v:
        L, R = split_v(best_v)
        return order_units(L, crop_w, margin_side) + order_units(R, crop_w, margin_side)
    if best_h:
        mid = (best_h[0] + best_h[1]) / 2
        T = [u for u in units if (u["box"][1] + u["box"][3]) / 2 < mid]
        B = [u for u in units if (u["box"][1] + u["box"][3]) / 2 >= mid]
        if T and B:
            return order_units(T, crop_w, margin_side) + order_units(B, crop_w, margin_side)
    # 더 못 자르면 위→아래, 왼→오.
    return sorted(units, key=lambda u: (round(u["box"][1] / 4), u["box"][0]))


# ───────────────────────── 쪽 처리 ─────────────────────────

def process_page(idx: int, page: dict, info: dict):
    rot = info.get("rot", 0)
    mb = info["MediaBox"]
    cb = info["CropBox"]
    # 줄 좌표는 '세운' 쪽(회전 전 MediaBox, 왼쪽 위 원점) 기준으로 맞춘 뒤 CropBox 로 자른다.
    # 쪽 이미지도 CropBox 로 렌더링하고, 회전된 쪽은 똑바로 세워 둔다(render_images).
    cx0, cy0 = cb[0] - mb[0], mb[3] - cb[3]
    cw, ch = cb[2] - cb[0], cb[3] - cb[1]

    # pdftotext 가 쓰는 '보이는 그대로' 좌표계의 크기
    disp_w, disp_h = (mb[3] - mb[1], mb[2] - mb[0]) if rot in (90, 270) else (mb[2] - mb[0], mb[3] - mb[1])
    footer_texts = []
    cand = []
    for bi, block in enumerate(page["blocks"]):
        kept = []
        for words in block:
            ws = [transform_word(w, rot, disp_w, disp_h) for w in words]
            text = " ".join(w[4] for w in ws).strip()
            text = re.sub(r"\s+", " ", text)
            text = re.sub(r"₩(?=\D)", "·", text)  # 이 PDF 는 가운뎃점 일부가 ₩ 로 매핑돼 있음
            x0, y0, x1, y1 = union([w[:4] for w in ws])
            # 크롭 기준 좌표
            x0, x1, y0, y1 = x0 - cx0, x1 - cx0, y0 - cy0, y1 - cy0
            xc, yc = (x0 + x1) / 2, (y0 + y1) / 2
            if not (0 <= xc <= cw and 0 <= yc <= ch):
                continue  # 재단선 밖 (indd 파일명, 날짜, 재단 표시)
            if JUNK.search(text):
                continue
            if y1 - y0 < 5.5:
                continue  # 구성 소개 쪽의 축소 썸네일 속 글씨
            # 쪽 아래 머리글/쪽 번호 띠 (크롭 기준 y ≈ 741~757)
            if y0 >= 736 / 793.7 * ch and y1 <= 760 / 793.7 * ch:
                if FOOTER_LEFT.match(text) or re.fullmatch(r"\d{1,3}", text) or x0 >= 0.75 * cw:
                    footer_texts.append((x0, text))
                    continue
            kept.append({"text": text, "box": (x0, y0, x1, y1), "bi": bi})
        cand.extend(kept)

    # 자간을 넓게 벌린 표 머리칸("주   소", "일   자")은 글자마다 따로 잡힌다. 같은 줄의 짧은 조각끼리 잇는다.
    def short(t):
        return len(re.sub(r"\s+", "", t)) <= 2
    merged = True
    while merged:
        merged = False
        cand.sort(key=lambda c: (c["box"][1], c["box"][0]))
        for a in cand:
            if not short(a["text"]) and len(a["text"].split()) < 2:
                continue
            for b in cand:
                if b is a or not short(b["text"]):
                    continue
                ah, bh = a["box"][3] - a["box"][1], b["box"][3] - b["box"][1]
                if abs(a["box"][1] - b["box"][1]) > 1.5 or abs(a["box"][3] - b["box"][3]) > 1.5:
                    continue
                gap = b["box"][0] - a["box"][2]
                if 0 <= gap <= 2.5 * max(ah, bh) and all(len(t) <= 2 for t in a["text"].split()):
                    a["text"] = a["text"] + " " + b["text"]
                    a["box"] = union([a["box"], b["box"]])
                    cand.remove(b)
                    merged = True
                    break
            if merged:
                break

    long_blocks = {c["bi"] for c in cand if len(re.sub(r"\s+", "", c["text"])) >= 10}
    blocks = {}
    for c in cand:
        tail = c["bi"] in long_blocks or any(
            len(re.sub(r"\s+", "", o["text"])) >= 10 and abs(o["box"][0] - c["box"][0]) <= 15
            and 0 <= c["box"][1] - o["box"][3] <= 1.2 * (c["box"][3] - c["box"][1])
            for o in cand)
        if is_garbage(c["text"], c["box"][0], cw, tail):
            continue
        blocks.setdefault(c["bi"], []).append(c)
    units = []
    for bi in sorted(blocks):
        kept = blocks[bi]
        units.append({"box": union([k["box"] for k in kept]), "lines": kept, "bi": bi})

    # 날개(여백 단)는 쪽 바깥쪽에 있다: 홀수 쪽은 오른쪽, 짝수 쪽은 왼쪽 (이 책은 PDF 쪽 = 인쇄 쪽).
    ordered = order_units(units, cw, "right" if (idx + 1) % 2 == 1 else "left")
    lines = []
    for u in ordered:
        for ln in u["lines"]:
            x0, y0, x1, y1 = ln["box"]
            bbox = [round(min(max(x0 / cw, 0), 1), 4), round(min(max(y0 / ch, 0), 1), 4),
                    round(min(max(x1 / cw, 0), 1), 4), round(min(max(y1 / ch, 0), 1), 4)]
            lines.append({"n": len(lines) + 1, "text": ln["text"], "bbox": bbox})

    printed = None
    for x0, t in footer_texts:
        m = FOOTER_LEFT.match(t) or re.fullmatch(r"(\d{1,3})", t)
        if m:
            printed = int(m.group(1))
    return {"lines": lines, "printed": printed, "rot": rot}


# ───────────────────────── 이미지 ─────────────────────────

def jpeg_size(path: str):
    with open(path, "rb") as f:
        data = f.read()
    i = 2
    while i < len(data):
        if data[i] != 0xFF:
            i += 1
            continue
        marker = data[i + 1]
        if marker in (0xC0, 0xC1, 0xC2, 0xC3, 0xC5, 0xC6, 0xC7, 0xC9, 0xCA, 0xCB, 0xCD, 0xCE, 0xCF):
            h, w = struct.unpack(">HH", data[i + 5:i + 9])
            return w, h
        if marker in (0xD8, 0x01) or 0xD0 <= marker <= 0xD7:
            i += 2
            continue
        seg = struct.unpack(">H", data[i + 2:i + 4])[0]
        i += 2 + seg
    raise ValueError("no SOF in " + path)


def render_images(npages: int, infos: list[dict]):
    os.makedirs(OUT_IMG, exist_ok=True)
    subprocess.run(["pdftoppm", "-cropbox", "-scale-to-x", str(IMG_WIDTH), "-scale-to-y", "-1", "-jpeg",
                    "-jpegopt", f"quality={JPEG_QUALITY}", PDF, os.path.join(OUT_IMG, "p")],
                   check=True, capture_output=True)
    for i, inf in enumerate(infos):
        rot = inf.get("rot", 0)
        if rot:
            # 잘못 회전돼 있는 쪽을 바로 세운다(텍스트 좌표도 같은 방향으로 돌림).
            path = os.path.join(OUT_IMG, f"p-{i + 1:03d}.jpg")
            # pdftoppm 은 /Rotate 를 적용한 상태로 그린다. 반대로 돌려 원래 방향으로.
            back = (360 - rot) % 360
            if shutil.which("sips"):
                subprocess.run(["sips", "-r", str(back), path], check=True, capture_output=True)
            else:
                print(f"warning: cannot rotate {path} (no sips)", file=sys.stderr)


# ───────────────────────── 차례 ─────────────────────────

def compact(s: str) -> str:
    return re.sub(r"[\s·.]", "", s)


def build_toc(pages_out: list[dict], printed_to_pdf: dict[int, int]):
    def top_text(pdf):
        p = pages_out[pdf - 1]
        return compact(" ".join(l["text"] for l in p["lines"] if l["bbox"][1] < 0.2))

    def has_midwrap(pdf):
        return "중단원마무리" in top_text(pdf)

    units = []
    for uid, title, pstart in TOC_SRC:
        level = uid.count("-") + 1
        units.append({"id": uid, "parentId": uid.rsplit("-", 1)[0] if level > 1 else None,
                      "level": level, "title": title, "pdfPageStart": printed_to_pdf[pstart], "pdfPageEnd": None})
    by_id = {u["id"]: u for u in units}
    last_pdf = printed_to_pdf[APPENDIX_PRINTED_START] - 1

    def siblings(parent, level):
        return [u for u in units if u["parentId"] == parent and u["level"] == level]

    # 대단원
    tops = siblings(None, 1)
    for i, u in enumerate(tops):
        u["pdfPageEnd"] = tops[i + 1]["pdfPageStart"] - 1 if i + 1 < len(tops) else last_pdf
    # 중단원: 다음 중단원 직전까지, 마지막 중단원은 자기 '중단원 마무리' 쪽까지
    for t in tops:
        mids = siblings(t["id"], 2)
        for i, u in enumerate(mids):
            end = mids[i + 1]["pdfPageStart"] - 1 if i + 1 < len(mids) else None
            if end is None:
                for p in range(u["pdfPageStart"], t["pdfPageEnd"] + 1):
                    if has_midwrap(p):
                        end = p
                        break
            u["pdfPageEnd"] = end if end is not None else t["pdfPageEnd"]
            # 소단원: 마지막 소단원은 '중단원 마무리' 직전까지
            subs = siblings(u["id"], 3)
            wrap = next((p for p in range(u["pdfPageStart"], u["pdfPageEnd"] + 1) if has_midwrap(p)), None)
            for j, s in enumerate(subs):
                if j + 1 < len(subs):
                    s["pdfPageEnd"] = subs[j + 1]["pdfPageStart"] - 1
                else:
                    s["pdfPageEnd"] = (wrap - 1) if wrap else u["pdfPageEnd"]

    # 검증: 소단원 시작 쪽에 제목이 실제로 있는지
    problems = []
    for u in units:
        if u["level"] == 1:
            continue
        txt = compact(" ".join(l["text"] for l in pages_out[u["pdfPageStart"] - 1]["lines"]))
        if compact(u["title"]) not in txt:
            problems.append(f"{u['id']} '{u['title']}' not found on pdf {u['pdfPageStart']}")
    return units, by_id, problems


# ───────────────────────── main ─────────────────────────

def main():
    np_ = n_pages()
    infos = page_info(np_)
    if "--images" in sys.argv:
        print("rendering images ...", file=sys.stderr)
        render_images(np_, infos)

    raw = parse_bbox_layout()
    assert len(raw) == np_, (len(raw), np_)

    processed = [process_page(i, raw[i], infos[i]) for i in range(np_)]

    # 인쇄 쪽 번호: 찾은 값들로 오프셋을 정하고 빈 곳을 채운다.
    offsets = {}
    for i, p in enumerate(processed):
        if p["printed"] is not None:
            off = p["printed"] - (i + 1)
            offsets[off] = offsets.get(off, 0) + 1
    offset = max(offsets, key=offsets.get)
    mismatches = [(i + 1, p["printed"]) for i, p in enumerate(processed)
                  if p["printed"] is not None and p["printed"] - (i + 1) != offset]
    printed_to_pdf = {}
    pages_out = []
    for i, p in enumerate(processed):
        pdf = i + 1
        printed = pdf + offset
        if pdf <= FRONT_MATTER_LAST or pdf in UNNUMBERED_BACK:
            printed = None
        if printed is not None:
            printed_to_pdf[printed] = pdf
        img = os.path.join(OUT_IMG, f"p-{pdf:03d}.jpg")
        w, h = jpeg_size(img) if os.path.exists(img) else (0, 0)
        pages_out.append({"pdfPage": pdf, "printedPage": printed, "unitId": None,
                          "image": f"/textbook/p-{pdf:03d}.jpg", "width": w, "height": h,
                          "lines": p["lines"]})

    units, by_id, problems = build_toc(pages_out, printed_to_pdf)
    for page in pages_out:
        best = None
        for u in units:
            if u["pdfPageStart"] <= page["pdfPage"] <= u["pdfPageEnd"]:
                if best is None or u["level"] > best["level"]:
                    best = u
        page["unitId"] = best["id"] if best else None

    os.makedirs(OUT_DATA, exist_ok=True)
    pages_path = os.path.join(OUT_DATA, "pages.json")
    if os.path.exists(pages_path):
        # 줄 번호는 이미 인용되고 있을 수 있다. 바뀐 쪽이 있으면 알린다.
        with open(pages_path, encoding="utf-8") as f:
            old = {p["pdfPage"]: [l["text"] for l in p["lines"]] for p in json.load(f)}
        changed = [p["pdfPage"] for p in pages_out if old.get(p["pdfPage"]) != [l["text"] for l in p["lines"]]]
        if changed:
            print(f"WARNING: line numbering changed on {len(changed)} page(s): {changed[:30]}"
                  " — 기존 인용(교과서 N쪽 M번째 줄)을 다시 확인할 것", file=sys.stderr)
    with open(pages_path, "w", encoding="utf-8") as f:
        json.dump(pages_out, f, ensure_ascii=False, separators=(",", ":"))
    with open(os.path.join(OUT_DATA, "toc.json"), "w", encoding="utf-8") as f:
        json.dump(units, f, ensure_ascii=False, indent=1)

    nlines = sum(len(p["lines"]) for p in pages_out)
    print(f"pages: {len(pages_out)}, lines: {nlines}, printed offset: {offset:+d}")
    if mismatches:
        print("printed-page mismatches:", mismatches[:20])
    missing_img = [p["pdfPage"] for p in pages_out if not p["width"]]
    if missing_img:
        print("missing images:", missing_img[:20], "(run with --images)")
    for pr in problems:
        print("toc check:", pr)


if __name__ == "__main__":
    main()
