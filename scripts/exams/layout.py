"""Build the per-question layout of a KICE 「성공적인 직업생활」 paper.

usage: python3 scripts/exams/layout.py <examId> [<examId> ...]

Reads  data/raw/exams/<examId>/problem.pdf and answer.pdf
Writes data/exams/_layout/<examId>.json
       public/exams/<examId>/page-N.png  (200 dpi)
       public/exams/<examId>/q-NN.png    (200 dpi, white margin)

Needs poppler (pdftotext, pdftoppm) and Pillow.
Question starts come from the text layer: "N." words at a column's left edge,
taken in reading order (page, left column, right column) and matched against
the expected sequence 1..20. Set headers like "[8～9]" open a shared passage that
is prepended (as extra crops) to every question of that set.
"""
import json
import os
import re
import subprocess
import sys
from html import unescape

from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
DPI = 200
SCALE = DPI / 72.0
INK = 200  # gray level below which a pixel counts as ink
MARGIN_PX = 16
N_QUESTIONS = 20

WORD_RE = re.compile(r'<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([^<]*)</word>')
PAGE_RE = re.compile(r'<page width="([\d.]+)" height="([\d.]+)">')
QNUM_RE = re.compile(r"^(\d{1,2})\.$")
SET_RE = re.compile(r"^\[(\d{1,2})[～~\-–](\d{1,2})\]")
CIRCLED = "①②③④⑤"


def run(cmd):
    return subprocess.run(cmd, check=True, capture_output=True).stdout.decode("utf-8", "replace")


def read_words(pdf):
    html = run(["pdftotext", "-bbox", pdf, "-"])
    pages = []
    for chunk in html.split("<page ")[1:]:
        m = PAGE_RE.match("<page " + chunk)
        w, h = float(m.group(1)), float(m.group(2))
        words = [(float(a), float(b), float(c), float(d), unescape(t)) for a, b, c, d, t in WORD_RE.findall(chunk)]
        pages.append({"w": w, "h": h, "words": words})
    return pages


def group_lines(words, tol=3.0):
    """Group words into lines by y (rough)."""
    lines = []
    for wd in sorted(words, key=lambda t: (round(t[1]), t[0])):
        for ln in lines:
            if abs(ln["y0"] - wd[1]) < tol:
                ln["words"].append(wd)
                break
        else:
            lines.append({"y0": wd[1], "words": [wd]})
    for ln in lines:
        ln["words"].sort(key=lambda t: t[0])
        ln["text"] = " ".join(t[4] for t in ln["words"])
        ln["x0"] = min(t[0] for t in ln["words"])
        ln["y1"] = max(t[3] for t in ln["words"])
    return sorted(lines, key=lambda l: l["y0"])


EDGES = [88.0, 437.0]  # set per document by detect_edges()


def detect_edges(pages):
    """Column left edges = smallest x0 (per column) shared by >=3 question-number words."""
    from collections import Counter
    mid = pages[0]["w"] / 2
    edges = []
    for ci in (0, 1):
        xs = Counter(round(t[0]) for pg in pages for t in pg["words"]
                     if QNUM_RE.match(t[4]) and ((t[0] < mid) == (ci == 0)))
        good = sorted(x for x, c in xs.items() if c >= 3)
        edges.append(float(good[0]))
    EDGES[:] = edges


def page_geometry(page, pno):
    """Column x ranges, content top/bottom (pt)."""
    w, h = page["w"], page["h"]
    mid = w / 2
    cols = [(60.0, mid - 3), (mid + 3, w - 78)]  # right edge stops before the subject tab (x≈768+)
    words = page["words"]
    # footer: copyright line and the centered page-number box
    foot = [t for t in words if t[1] > h * 0.85 and ("저작권" in t[4] or (abs((t[0] + t[2]) / 2 - mid) < 60 and re.fullmatch(r"\d+", t[4])))]
    bottom = min(t[1] for t in foot) - 4 if foot else h - 120
    # header: everything above the first column-left-edge question/set start, else fixed
    starts = [t[1] for t in words if (QNUM_RE.match(t[4]) or t[4].startswith("[")) and any(abs(t[0] - e) <= 3 for e in EDGES)]
    header_words = [t for t in words if t[3] < h * 0.22 and t[1] < (min(starts) if starts else h * 0.2)]
    top = max(t[3] for t in header_words) + 6 if header_words else 150
    if starts:
        top = min(top, min(starts) - 4)
    return cols, top, bottom


def find_starts(pages):
    """Return list of start markers in reading order: dict(kind, n, page, col, y)."""
    cands = []
    for pi, page in enumerate(pages):
        cols, top, bottom = page_geometry(page, pi + 1)
        for ci, (cx0, cx1) in enumerate(cols):
            cw = [t for t in page["words"] if cx0 <= t[0] < cx1 and top - 6 <= t[1] < bottom]
            edge = EDGES[ci]
            for ln in group_lines(cw):
                t = ln["words"][0]
                if abs(t[0] - edge) > 3:
                    continue
                y = min(w[1] for w in ln["words"])
                m = QNUM_RE.match(t[4])
                if m:
                    cands.append({"kind": "q", "n": int(m.group(1)), "page": pi + 1, "col": ci, "y": y, "x": t[0]})
                    continue
                # set header, possibly split into several words: "[", "5～6", "]"
                m = SET_RE.match(ln["text"].replace(" ", ""))
                if m:
                    cands.append({"kind": "set", "n": int(m.group(1)), "to": int(m.group(2)), "page": pi + 1, "col": ci, "y": y, "x": t[0]})
    cands.sort(key=lambda c: (c["page"], c["col"], c["y"]))
    # keep the sequence 1..N (greedy in reading order)
    out, expect = [], 1
    for c in cands:
        if c["kind"] == "q" and c["n"] == expect:
            out.append(c)
            expect += 1
        elif c["kind"] == "set" and c["n"] == expect:
            out.append(c)
    if expect != N_QUESTIONS + 1:
        raise SystemExit(f"found questions only up to {expect - 1}")
    return out


def stop_marker(pages):
    """'※ 확인 사항' box on the last page → (page, col, y) or None."""
    pi = len(pages) - 1
    page = pages[pi]
    cols, top, bottom = page_geometry(page, pi + 1)
    for ci, (cx0, cx1) in enumerate(cols):
        cw = [t for t in page["words"] if cx0 <= t[0] < cx1]
        for ln in group_lines(cw):
            if re.match(r"^[※*]\s*확인\s*사항", ln["text"]):
                return {"page": pi + 1, "col": ci, "y": ln["y0"]}
    return None


class Renderer:
    def __init__(self, pdf, outdir):
        self.pdf, self.outdir, self.cache = pdf, outdir, {}

    def page(self, pno):
        if pno not in self.cache:
            path = os.path.join(self.outdir, f"page-{pno}.png")
            prefix = os.path.join(self.outdir, f"_tmp-page-{pno}")
            subprocess.run(["pdftoppm", "-r", str(DPI), "-png", "-singlefile", "-f", str(pno), "-l", str(pno), self.pdf, prefix], check=True)
            os.replace(prefix + ".png", path)
            self.cache[pno] = Image.open(path).convert("L")
        return self.cache[pno]


def _runs(reg, bb):
    """Vertical ink runs (y0, y1, x0, x1) inside bb of a binarized region (ink=255)."""
    w = reg.width
    rows = []
    data = reg.load()
    for y in range(bb[1], bb[3]):
        xs = [x for x in range(bb[0], bb[2], 2) if data[x, y]]
        rows.append((min(xs), max(xs)) if xs else None)
    runs, cur = [], None
    for i, r in enumerate(rows):
        y = bb[1] + i
        if r:
            if cur and y - cur[1] <= 1:
                cur = [cur[0], y, min(cur[2], r[0]), max(cur[3], r[1])]
            else:
                if cur:
                    runs.append(cur)
                cur = [y, y, r[0], r[1]]
    if cur:
        runs.append(cur)
    return runs


def strip_stray_rules(reg, bb):
    """Drop a thin, wide, isolated horizontal line at the top or bottom of the crop
    (top edge of the next box, e.g. the '※ 확인 사항' frame, or the header rule)."""
    runs = _runs(reg, bb)
    width = bb[2] - bb[0]

    def is_rule(r):
        return r[1] - r[0] <= 6 and r[3] - r[2] > 0.5 * width

    while len(runs) > 1 and is_rule(runs[-1]) and runs[-1][0] - runs[-2][1] > 8:
        runs.pop()
    while len(runs) > 1 and is_rule(runs[0]) and runs[1][0] - runs[0][1] > 8:
        runs.pop(0)
    if not runs:
        return None
    sub = reg.crop((bb[0], runs[0][0], bb[2], runs[-1][1] + 1)).getbbox()
    return (bb[0] + sub[0], runs[0][0] + sub[1], bb[0] + sub[2], runs[0][0] + sub[3])


def trim(img, box_pt):
    """Trim blank space inside box (pt). Return trimmed box in pt or None if empty."""
    x0, y0, x1, y1 = [int(round(v * SCALE)) for v in box_pt]
    x0, y0 = max(0, x0), max(0, y0)
    x1, y1 = min(img.width, x1), min(img.height, y1)
    if x1 <= x0 or y1 <= y0:
        return None
    reg = img.crop((x0, y0, x1, y1)).point(lambda p: 255 if p < INK else 0)
    bb = reg.getbbox()
    if not bb:
        return None
    # ignore specks: require at least a few ink pixels
    if (bb[2] - bb[0]) * (bb[3] - bb[1]) < 30:
        return None
    bb = strip_stray_rules(reg, bb)
    if bb is None:
        return None
    pad = 2
    return ((x0 + bb[0] - pad) / SCALE, (y0 + bb[1] - pad) / SCALE, (x0 + bb[2] + pad) / SCALE, (y0 + bb[3] + pad) / SCALE)


def segments_between(start, end, segs):
    """Regions (page, col, ytop, ybot) from start position to end position in reading order."""
    out = []
    si = next(i for i, s in enumerate(segs) if (s["page"], s["col"]) == (start["page"], start["col"]))
    ei = next(i for i, s in enumerate(segs) if (s["page"], s["col"]) == (end["page"], end["col"])) if end else len(segs) - 1
    for i in range(si, ei + 1):
        s = segs[i]
        ytop = start["y"] - 3 if i == si else s["top"]
        ybot = (end["y"] - 3) if (end and i == ei) else s["bottom"]
        if ybot > ytop + 2:
            out.append((s["page"], s["col"], ytop, ybot))
    return out


def crop_text(pdf, pno, box):
    x0, y0, x1, y1 = box
    return run(["pdftotext", "-layout", "-f", str(pno), "-l", str(pno), "-x", str(int(x0)), "-y", str(int(y0)),
                "-W", str(int(x1 - x0) + 1), "-H", str(int(y1 - y0) + 1), pdf, "-"]).replace("\f", "").rstrip()


def parse_answers(exam_id):
    manual = os.path.join(ROOT, "scripts", "exams", "answers_manual.json")
    if os.path.exists(manual):
        m = json.load(open(manual, encoding="utf-8"))
        if exam_id in m:
            return {int(k): tuple(v) for k, v in m[exam_id].items()}, "manual"
    pdf = os.path.join(ROOT, "data", "raw", "exams", exam_id, "answer.pdf")
    txt = run(["pdftotext", "-layout", pdf, "-"])
    # split into subject sections; pick 성공적인 직업생활
    parts = re.split(r"(?=\(\s*[^()\n]+\s*\)\s*과목)", txt)
    sec = [p for p in parts if re.match(r"\(\s*성공적인\s*직업생활\s*\)", p)]
    if len(sec) != 1:
        raise SystemExit(f"{exam_id}: cannot find 성공적인 직업생활 section in answer.pdf")
    ans = {}
    for n, c, pts in re.findall(r"(\d{1,2})\s+([①②③④⑤])\s+(\d)", sec[0]):
        ans[int(n)] = (CIRCLED.index(c) + 1, int(pts))
    return ans, "pdf"


def build(exam_id):
    pdf = os.path.join(ROOT, "data", "raw", "exams", exam_id, "problem.pdf")
    outdir = os.path.join(ROOT, "public", "exams", exam_id)
    os.makedirs(outdir, exist_ok=True)
    pages = read_words(pdf)
    detect_edges(pages)
    rend = Renderer(pdf, outdir)
    for p in range(1, len(pages) + 1):
        rend.page(p)

    segs = []
    for pi, page in enumerate(pages):
        cols, top, bottom = page_geometry(page, pi + 1)
        for ci, (cx0, cx1) in enumerate(cols):
            segs.append({"page": pi + 1, "col": ci, "x0": cx0, "x1": cx1, "top": top, "bottom": bottom})
    stop = stop_marker(pages)
    if stop:
        for s in segs:
            if (s["page"], s["col"]) == (stop["page"], stop["col"]):
                s["bottom"] = stop["y"] - 3
                # the notice sits in a frame: move above the frame's top edge (a wide line within ~30pt)
                img = rend.page(stop["page"]).point(lambda p: 255 if p < INK else 0)
                x0, x1 = int(s["x0"] * SCALE), int(s["x1"] * SCALE)
                for ypx in range(int(s["bottom"] * SCALE), int((stop["y"] - 30) * SCALE), -1):
                    row = img.crop((x0, ypx, x1, ypx + 1))
                    if row.histogram()[255] > 0.5 * (x1 - x0):
                        s["bottom"] = ypx / SCALE - 2
                        break
    seg_of = {(s["page"], s["col"]): s for s in segs}

    starts = find_starts(pages)
    answers, ans_src = parse_answers(exam_id)
    if sorted(answers) != list(range(1, N_QUESTIONS + 1)):
        raise SystemExit(f"{exam_id}: answers for {sorted(answers)}")
    total = sum(p for _, p in answers.values())
    if total != 50:
        raise SystemExit(f"{exam_id}: points sum {total}")

    def regions_to_crops(regions):
        crops = []
        for pno, col, ytop, ybot in regions:
            s = seg_of[(pno, col)]
            t = trim(rend.page(pno), (s["x0"], ytop, s["x1"], ybot))
            if t:
                crops.append((pno, t))
        return crops

    passages = {}  # question number -> crops of shared passage
    questions = []
    for i, st in enumerate(starts):
        nxt = starts[i + 1] if i + 1 < len(starts) else None
        crops = regions_to_crops(segments_between(st, nxt, segs))
        if st["kind"] == "set":
            for n in range(st["n"], st["to"] + 1):
                passages[n] = crops
            continue
        questions.append({"n": st["n"], "own": crops})

    pw, ph = pages[0]["w"], pages[0]["h"]
    out_q = []
    for q in questions:
        allcrops = passages.get(q["n"], []) + q["own"]
        # image: stack crops vertically
        tiles = []
        for pno, (x0, y0, x1, y1) in allcrops:
            img = rend.page(pno)
            tiles.append(img.crop(tuple(int(round(v * SCALE)) for v in (x0, y0, x1, y1))))
        W = max(t.width for t in tiles) + 2 * MARGIN_PX
        gap = MARGIN_PX
        H = sum(t.height for t in tiles) + gap * (len(tiles) - 1) + 2 * MARGIN_PX
        canvas = Image.new("L", (W, H), 255)
        y = MARGIN_PX
        for t in tiles:
            canvas.paste(t, (MARGIN_PX, y))
            y += t.height + gap
        name = f"q-{q['n']:02d}.png"
        canvas.save(os.path.join(outdir, name), optimize=True)
        text = "\n\n".join(crop_text(pdf, pno, box) for pno, box in allcrops)
        text = re.sub(r"\n[ \t]*(\n[ \t]*){2,}", "\n\n", text).strip("\n")
        ans, pts = answers[q["n"]]
        out_q.append({
            "number": q["n"],
            "answer": ans,
            "points": pts,
            "crops": [{"pdfPage": pno, "bbox": [round(max(0, min(1, v)), 4) for v in (x0 / pw, y0 / ph, x1 / pw, y1 / ph)]}
                      for pno, (x0, y0, x1, y1) in allcrops],
            "image": f"/exams/{exam_id}/{name}",
            "text": text,
            **({"sharedPassage": True} if q["n"] in passages else {}),
        })
    layout = {"examId": exam_id, "pageCount": len(pages), "pageSize": [pw, ph], "answerSource": ans_src, "questions": out_q}
    os.makedirs(os.path.join(ROOT, "data", "exams", "_layout"), exist_ok=True)
    with open(os.path.join(ROOT, "data", "exams", "_layout", f"{exam_id}.json"), "w", encoding="utf-8") as f:
        json.dump(layout, f, ensure_ascii=False, indent=2)
        f.write("\n")

    # sanity
    problems = []
    if len(out_q) != N_QUESTIONS:
        problems.append(f"{len(out_q)} questions")
    for q in out_q:
        missing = [c for c in CIRCLED if c not in q["text"]]
        if missing:
            problems.append(f"q{q['number']}: missing {''.join(missing)}")
        if not q["text"].lstrip().startswith((f"{q['number']}.", "[")):
            problems.append(f"q{q['number']}: text starts {q['text'][:12]!r}")
        if len(q["crops"]) > 1:
            problems.append(f"(info) q{q['number']}: {len(q['crops'])} crops")
    print(exam_id, f"answers from {ans_src};", "; ".join(problems) or "ok")


if __name__ == "__main__":
    for e in sys.argv[1:]:
        build(e)
