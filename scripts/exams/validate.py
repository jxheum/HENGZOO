#!/usr/bin/env python3
"""Validate data/exams/<examId>.json (ExamQuestion[] per lib/types.ts).

usage: python3 scripts/exams/validate.py data/exams/<examId>.json [--fix] [--root DIR]

Checks
  * structure, field by field, against lib/types.ts (required fields, types, enums,
    choices 1..5, unique material ids, analysis.choices keys "1".."5",
    analysis.items / analysis.materials references, RichText only allows <u>…</u>)
  * revised present iff issues non-empty; analysis.answer == displayed answer;
    original.answer (and points) == official answer in data/exams/_layout/<examId>.json;
    crops / image == layout file
  * every Evidence: textbook → page/lines exist in data/textbook/pages.json and the quote
    occurs in those lines (whitespace removed, quote/punctuation variants normalized);
    law → data/laws/<lawId>.json, article exists, quote occurs in the article,
    lawName / articleTitle / effectiveDate match.
--fix
  textbook evidence: overwrite printedPage, image, bbox (union of cited lines, padded) from pages.json
  law evidence:      overwrite lawName, articleTitle, effectiveDate from the law file
  then writes the file back (indent 2, ensure_ascii=False).
Exit status 1 if any error remains. Python 3 standard library only.
"""
import argparse
import difflib
import json
import os
import re
import sys
from collections import Counter, OrderedDict

DEFAULT_ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

# ───────────────────────── normalization ─────────────────────────

_CHAR_MAP = {}
for group, canon in [
    # all quote marks and title/corner brackets are treated as one "quote" character
    ("‘’‚‛′`´'“”„‟″\"「『《〈<」』》〉>", "'"),
    ("·ㆍ･・∙•‧․", "·"),
    ("-‐‑‒–—―−ー", "-"),
    ("~～∼〜", "~"),
    ("…", "..."),
    ("，", ","),
    ("．", "."),
    ("：", ":"),
    ("；", ";"),
    ("（", "("),
    ("）", ")"),
    ("［", "["),
    ("］", "]"),
    ("！", "!"),
    ("？", "?"),
    ("％", "%"),
]:
    for ch in group:
        _CHAR_MAP[ord(ch)] = canon


def norm(s):
    s = re.sub(r"</?u>", "", s)
    s = s.translate(_CHAR_MAP)
    return re.sub(r"\s+", "", s)


def best_partial_ratio(needle, hay):
    """Best similarity of needle against any same-length window of hay (0..1)."""
    if not needle or not hay:
        return 0.0
    if len(hay) <= len(needle):
        return difflib.SequenceMatcher(None, needle, hay, autojunk=False).ratio()
    best, n = 0.0, len(needle)
    sm = difflib.SequenceMatcher(None, autojunk=False)
    sm.set_seq2(needle)
    step = max(1, n // 10)
    starts = set(range(0, len(hay) - n + 1, step)) | {len(hay) - n}
    # also anchor windows on the longest common block
    m = difflib.SequenceMatcher(None, hay, needle, autojunk=False).find_longest_match(0, len(hay), 0, n)
    if m.size:
        starts.add(max(0, min(len(hay) - n, m.a - m.b)))
    for i in sorted(starts):
        sm.set_seq1(hay[i:i + n])
        r = sm.ratio()
        if r > best:
            best = r
    return best


# ───────────────────────── reporting ─────────────────────────


class Report:
    def __init__(self):
        self.errors = OrderedDict()  # key -> [msg]
        self.warnings = OrderedDict()

    def err(self, key, msg):
        self.errors.setdefault(key, []).append(msg)

    def warn(self, key, msg):
        self.warnings.setdefault(key, []).append(msg)

    @property
    def n_errors(self):
        return sum(len(v) for v in self.errors.values())


# ───────────────────────── type helpers ─────────────────────────

# HTML-like tags only (ASCII tag names) — "<보기>" in a stem is ordinary text.
RICH_TAG_RE = re.compile(r"</?[A-Za-z][A-Za-z0-9]*(?:\s[^<>]*)?/?>")


def is_int(v):
    return isinstance(v, int) and not isinstance(v, bool)


def is_num(v):
    return (isinstance(v, (int, float))) and not isinstance(v, bool)


class Checker:
    def __init__(self, rep, key):
        self.rep, self.key = rep, key

    def e(self, path, msg):
        self.rep.err(self.key, f"{path}: {msg}")

    def w(self, path, msg):
        self.rep.warn(self.key, f"{path}: {msg}")

    def obj(self, v, path, required, optional=()):
        if not isinstance(v, dict):
            self.e(path, f"must be an object, got {type(v).__name__}")
            return False
        for k in required:
            if k not in v:
                self.e(path, f"missing required field '{k}'")
        extra = set(v) - set(required) - set(optional)
        if extra:
            self.w(path, f"unknown field(s) {sorted(extra)}")
        return True

    def string(self, v, path, nonempty=True):
        if not isinstance(v, str):
            self.e(path, f"must be a string, got {type(v).__name__}")
            return False
        if nonempty and not v.strip():
            self.e(path, "must not be empty")
            return False
        return True

    def rich(self, v, path, nonempty=True):
        if not self.string(v, path, nonempty):
            return
        tags = RICH_TAG_RE.findall(v)
        bad = [t for t in tags if t not in ("<u>", "</u>")]
        if bad:
            self.e(path, f"RichText may only contain <u>…</u>, found {bad[:3]}")
        depth = 0
        for t in tags:
            if t == "<u>":
                depth += 1
                if depth > 1:
                    self.e(path, "nested <u>")
                    break
            elif t == "</u>":
                depth -= 1
                if depth < 0:
                    self.e(path, "unbalanced </u>")
                    break
        if depth > 0:
            self.e(path, "unclosed <u>")

    def str_list(self, v, path, nonempty_items=True):
        if not isinstance(v, list):
            self.e(path, "must be an array")
            return
        for i, x in enumerate(v):
            self.string(x, f"{path}[{i}]", nonempty_items)

    def bbox(self, v, path):
        if not (isinstance(v, list) and len(v) == 4 and all(is_num(x) for x in v)):
            self.e(path, "BBox must be [x0,y0,x1,y1] numbers")
            return False
        x0, y0, x1, y1 = v
        if not all(0 <= x <= 1 for x in v):
            self.e(path, f"BBox values must be within 0..1: {v}")
        if not (x0 < x1 and y0 < y1):
            self.e(path, f"BBox must have x0<x1 and y0<y1: {v}")
        return True

    def enum(self, v, path, allowed):
        if v not in allowed:
            self.e(path, f"must be one of {list(allowed)}, got {v!r}")


# ───────────────────────── reference data ─────────────────────────


class Refs:
    def __init__(self, root):
        self.root = root
        self._pages = None
        self._laws = {}
        self._toc = None
        self._clusters = None

    def _load(self, *rel):
        p = os.path.join(self.root, *rel)
        if not os.path.exists(p):
            return None
        with open(p, encoding="utf-8") as f:
            return json.load(f)

    @property
    def pages(self):
        if self._pages is None:
            data = self._load("data", "textbook", "pages.json")
            self._pages = {} if data is None else {p["pdfPage"]: p for p in data}
            self.pages_missing = data is None
        return self._pages

    def law(self, law_id):
        if law_id not in self._laws:
            if not isinstance(law_id, str) or not re.fullmatch(r"[a-z0-9][a-z0-9-]*", law_id):
                self._laws[law_id] = None
            else:
                self._laws[law_id] = self._load("data", "laws", f"{law_id}.json")
        return self._laws[law_id]

    @property
    def unit_ids(self):
        if self._toc is None:
            data = self._load("data", "textbook", "toc.json")
            self._toc = None if data is None else {u["id"] for u in data}
            if self._toc is None:
                self._toc = False
        return self._toc or None

    @property
    def cluster_ids(self):
        if self._clusters is None:
            data = self._load("data", "clusters.json")
            self._clusters = False if data is None else {c["id"] for c in data}
        return self._clusters or None

    def layout(self, exam_id):
        return self._load("data", "exams", "_layout", f"{exam_id}.json")


# ───────────────────────── evidence ─────────────────────────

TEXTBOOK_FIELDS = ("type", "pdfPage", "printedPage", "lineStart", "lineEnd", "quote", "image", "bbox")
LAW_FIELDS_REQ = ("type", "lawId", "lawName", "article", "articleTitle", "quote", "effectiveDate")
LAW_FIELDS_OPT = ("clause",)
BBOX_PAD_X, BBOX_PAD_Y = 0.006, 0.004


def union_bbox(lines):
    x0 = min(l["bbox"][0] for l in lines) - BBOX_PAD_X
    y0 = min(l["bbox"][1] for l in lines) - BBOX_PAD_Y
    x1 = max(l["bbox"][2] for l in lines) + BBOX_PAD_X
    y1 = max(l["bbox"][3] for l in lines) + BBOX_PAD_Y
    return [round(min(1.0, max(0.0, v)), 4) for v in (x0, y0, x1, y1)]


class EvidenceStats:
    def __init__(self):
        self.by_type = Counter()
        self.fixed = Counter()


def check_evidence_list(ch, lst, path, refs, fix, stats):
    if not isinstance(lst, list):
        ch.e(path, "must be an array of Evidence")
        return
    for i, ev in enumerate(lst):
        check_evidence(ch, ev, f"{path}[{i}]", refs, fix, stats)


def check_evidence(ch, ev, path, refs, fix, stats):
    if not isinstance(ev, dict):
        ch.e(path, "Evidence must be an object")
        return
    t = ev.get("type")
    stats.by_type[t if t in ("textbook", "law") else "invalid"] += 1
    if t == "textbook":
        check_textbook(ch, ev, path, refs, fix, stats)
    elif t == "law":
        check_law(ch, ev, path, refs, fix, stats)
    else:
        ch.e(path, f"Evidence.type must be 'textbook' or 'law', got {t!r}")


def check_textbook(ch, ev, path, refs, fix, stats):
    # fields that --fix can fill are not required before fixing
    fixable = ("printedPage", "image", "bbox")  # reported below as mismatches ("run --fix")
    req = [k for k in TEXTBOOK_FIELDS if k not in fixable]
    ch.obj(ev, path, req, TEXTBOOK_FIELDS)
    for k in ("pdfPage", "lineStart", "lineEnd"):
        if k in ev and not is_int(ev[k]):
            ch.e(f"{path}.{k}", "must be an integer")
    if not ch.string(ev.get("quote"), f"{path}.quote"):
        quote = None
    else:
        quote = ev["quote"]
    pages = refs.pages
    if refs.pages_missing:
        ch.e(path, "data/textbook/pages.json not found; cannot verify textbook evidence")
        return
    pno = ev.get("pdfPage")
    page = pages.get(pno) if is_int(pno) else None
    if page is None:
        ch.e(f"{path}.pdfPage", f"page {pno!r} not in data/textbook/pages.json")
        return
    ls, le = ev.get("lineStart"), ev.get("lineEnd")
    if not (is_int(ls) and is_int(le)):
        return
    if ls > le:
        ch.e(path, f"lineStart {ls} > lineEnd {le}")
        return
    by_n = {l["n"]: l for l in page["lines"]}
    missing = [n for n in range(ls, le + 1) if n not in by_n]
    if missing:
        ch.e(path, f"p{pno} has no line(s) {missing[:5]} (page has lines 1..{max(by_n) if by_n else 0})")
        return
    lines = [by_n[n] for n in range(ls, le + 1)]
    if quote is not None:
        hay = norm("".join(l["text"] for l in lines))
        needle = norm(quote)
        if not needle:
            ch.e(f"{path}.quote", "empty after normalization")
        elif needle not in hay:
            r = best_partial_ratio(needle, hay)
            ch.e(f"{path}.quote", f"not found in p{pno} lines {ls}-{le} (best partial match {r:.0%}); "
                                  f"quote={quote[:60]!r} lines={''.join(l['text'] for l in lines)[:80]!r}")
    want = {"printedPage": page.get("printedPage"), "image": page.get("image"), "bbox": union_bbox(lines)}
    if fix:
        for k, v in want.items():
            if ev.get(k) != v:
                ev[k] = v
                stats.fixed["textbook"] += 1
    if want["printedPage"] is None:
        ch.w(f"{path}.printedPage", f"p{pno} has no printed page number in pages.json")
        if ev.get("printedPage") is None:
            ch.e(f"{path}.printedPage", "printedPage must be a number (pages.json has null for this page)")
    elif ev.get("printedPage") != want["printedPage"]:
        ch.e(f"{path}.printedPage", f"{ev.get('printedPage')!r} != pages.json {want['printedPage']} (run --fix)")
    if ev.get("image") != want["image"]:
        ch.e(f"{path}.image", f"{ev.get('image')!r} != pages.json {want['image']!r} (run --fix)")
    if "bbox" not in ev:
        ch.e(f"{path}.bbox", "missing (run --fix)")
    elif ch.bbox(ev["bbox"], f"{path}.bbox"):
        if any(abs(a - b) > 0.02 for a, b in zip(ev["bbox"], want["bbox"])):
            ch.e(f"{path}.bbox", f"{ev['bbox']} does not cover lines {ls}-{le} ({want['bbox']}) (run --fix)")


def check_law(ch, ev, path, refs, fix, stats):
    fixable = ("lawName", "articleTitle", "effectiveDate")  # reported below as mismatches ("run --fix")
    req = [k for k in LAW_FIELDS_REQ if k not in fixable]
    ch.obj(ev, path, req, LAW_FIELDS_REQ + LAW_FIELDS_OPT)
    for k in ("lawId", "article"):
        ch.string(ev.get(k), f"{path}.{k}")
    if "clause" in ev:
        ch.string(ev["clause"], f"{path}.clause")
    quote = ev.get("quote") if ch.string(ev.get("quote"), f"{path}.quote") else None
    law = refs.law(ev.get("lawId"))
    if law is None:
        ch.e(f"{path}.lawId", f"data/laws/{ev.get('lawId')}.json not found")
        return
    art = next((a for a in law.get("articles", []) if a.get("no") == ev.get("article")), None)
    if art is None:
        ch.e(f"{path}.article", f"{law.get('name')} has no article {ev.get('article')!r}")
        return
    if quote is not None:
        hay, needle = norm(art.get("text", "")), norm(quote)
        if not needle:
            ch.e(f"{path}.quote", "empty after normalization")
        elif needle not in hay:
            r = best_partial_ratio(needle, hay)
            ch.e(f"{path}.quote", f"not found in {law.get('name')} {art['no']} (best partial match {r:.0%}); quote={quote[:60]!r}")
    want = {"lawName": law.get("name"), "articleTitle": art.get("title"), "effectiveDate": law.get("effectiveDate")}
    if fix:
        for k, v in want.items():
            if ev.get(k) != v:
                ev[k] = v
                stats.fixed["law"] += 1
    for k, v in want.items():
        if ev.get(k) != v:
            ch.e(f"{path}.{k}", f"{ev.get(k)!r} != law file {v!r} (run --fix)")
    if isinstance(ev.get("effectiveDate"), str) and not re.fullmatch(r"\d{4}-\d{2}-\d{2}", ev["effectiveDate"]):
        ch.e(f"{path}.effectiveDate", "must be YYYY-MM-DD")


# ───────────────────────── problem / analysis ─────────────────────────

BLOCK_KINDS = ("text", "dialog", "table", "items", "image")


def check_problem(ch, p, path, exam_id, number, variant):
    if not ch.obj(p, path, ("id", "source", "stem", "materials", "choices"), ("answer", "points")):
        return
    ch.string(p.get("id"), f"{path}.id")
    src = p.get("source")
    if ch.obj(src, f"{path}.source", ("type",), ("examId", "number", "variant", "unitId")):
        if src.get("type") != "kice":
            ch.e(f"{path}.source.type", f"exam questions must have source.type 'kice', got {src.get('type')!r}")
        else:
            ch.obj(src, f"{path}.source", ("type", "examId", "number", "variant"))
            if src.get("examId") != exam_id:
                ch.e(f"{path}.source.examId", f"{src.get('examId')!r} != {exam_id!r}")
            if src.get("number") != number:
                ch.e(f"{path}.source.number", f"{src.get('number')!r} != {number}")
            ch.enum(src.get("variant"), f"{path}.source.variant", ("original", "revised"))
            if src.get("variant") in ("original", "revised") and src.get("variant") != variant:
                ch.e(f"{path}.source.variant", f"must be {variant!r} here")
    ch.rich(p.get("stem"), f"{path}.stem")

    mats = p.get("materials")
    items_labels = {}  # material id -> set(labels)
    mat_ids = []
    if not isinstance(mats, list):
        ch.e(f"{path}.materials", "must be an array")
        mats = []
    for i, m in enumerate(mats):
        mp = f"{path}.materials[{i}]"
        if not ch.obj(m, mp, ("id", "blocks"), ("label",)):
            continue
        if ch.string(m.get("id"), f"{mp}.id"):
            mat_ids.append(m["id"])
        if "label" in m:
            ch.string(m["label"], f"{mp}.label")
        blocks = m.get("blocks")
        if not isinstance(blocks, list) or not blocks:
            ch.e(f"{mp}.blocks", "must be a non-empty array")
            continue
        for j, b in enumerate(blocks):
            check_block(ch, b, f"{mp}.blocks[{j}]", items_labels, m.get("id"))
    dup = [k for k, c in Counter(mat_ids).items() if c > 1]
    if dup:
        ch.e(f"{path}.materials", f"duplicate material id(s) {dup}")

    chs = p.get("choices")
    if not isinstance(chs, list):
        ch.e(f"{path}.choices", "must be an array")
    else:
        nos = []
        for i, c in enumerate(chs):
            cp = f"{path}.choices[{i}]"
            if ch.obj(c, cp, ("no", "text")):
                nos.append(c.get("no"))
                ch.rich(c.get("text"), f"{cp}.text")
        if nos != [1, 2, 3, 4, 5]:
            ch.e(f"{path}.choices", f"choices must be numbered 1..5 in order, got {nos}")
    if "answer" not in p:
        ch.e(f"{path}.answer", "exam questions must have an answer")
    elif p["answer"] not in (1, 2, 3, 4, 5) or not is_int(p["answer"]):
        ch.e(f"{path}.answer", f"must be 1..5, got {p['answer']!r}")
    if "points" in p and p["points"] not in (2, 3):
        ch.e(f"{path}.points", f"must be 2 or 3, got {p['points']!r}")
    return {"materials": set(mat_ids), "items": items_labels}


def check_block(ch, b, path, items_labels, mat_id):
    if not isinstance(b, dict):
        ch.e(path, "block must be an object")
        return
    k = b.get("kind")
    if k not in BLOCK_KINDS:
        ch.e(f"{path}.kind", f"must be one of {list(BLOCK_KINDS)}, got {k!r}")
        return
    if k == "text":
        ch.obj(b, path, ("kind", "text"))
        ch.rich(b.get("text"), f"{path}.text")
    elif k == "dialog":
        ch.obj(b, path, ("kind", "lines"))
        lines = b.get("lines")
        if not isinstance(lines, list) or not lines:
            ch.e(f"{path}.lines", "must be a non-empty array")
            return
        for i, ln in enumerate(lines):
            if ch.obj(ln, f"{path}.lines[{i}]", ("speaker", "text")):
                ch.string(ln.get("speaker"), f"{path}.lines[{i}].speaker", nonempty=False)
                ch.rich(ln.get("text"), f"{path}.lines[{i}].text")
    elif k == "table":
        ch.obj(b, path, ("kind", "table"))
        t = b.get("table")
        if not ch.obj(t, f"{path}.table", ("rows",), ("caption", "headers")):
            return
        if "caption" in t:
            ch.string(t["caption"], f"{path}.table.caption")
        if "headers" in t:
            if not isinstance(t["headers"], list):
                ch.e(f"{path}.table.headers", "must be an array")
            else:
                for i, h in enumerate(t["headers"]):
                    ch.rich(h, f"{path}.table.headers[{i}]", nonempty=False)
        rows = t.get("rows")
        if not isinstance(rows, list) or not rows:
            ch.e(f"{path}.table.rows", "must be a non-empty array")
            return
        for i, r in enumerate(rows):
            if not isinstance(r, list):
                ch.e(f"{path}.table.rows[{i}]", "must be an array")
                continue
            for j, cell in enumerate(r):
                ch.rich(cell, f"{path}.table.rows[{i}][{j}]", nonempty=False)
    elif k == "items":
        ch.obj(b, path, ("kind", "items"))
        items = b.get("items")
        if not isinstance(items, list) or not items:
            ch.e(f"{path}.items", "must be a non-empty array")
            return
        labels = []
        for i, it in enumerate(items):
            if ch.obj(it, f"{path}.items[{i}]", ("label", "text")):
                ch.string(it.get("label"), f"{path}.items[{i}].label")
                ch.rich(it.get("text"), f"{path}.items[{i}].text")
                labels.append(it.get("label"))
        dup = [x for x, c in Counter(labels).items() if c > 1]
        if dup:
            ch.e(f"{path}.items", f"duplicate labels {dup}")
        items_labels.setdefault(mat_id, set()).update(labels)
    elif k == "image":
        ch.obj(b, path, ("kind", "src", "alt"))
        src = b.get("src")
        if ch.string(src, f"{path}.src") and not (src.startswith("/") or src.startswith("data:")):
            ch.e(f"{path}.src", "must be a public path (/exams/…) or a data URL")
        ch.string(b.get("alt"), f"{path}.alt")


def check_judgement(ch, j, path, refs, fix, stats):
    if not ch.obj(j, path, ("verdict", "summary", "explanation", "evidence"), ("extra",)):
        return
    ch.enum(j.get("verdict"), f"{path}.verdict", ("true", "false", "na"))
    ch.string(j.get("summary"), f"{path}.summary")
    ch.string(j.get("explanation"), f"{path}.explanation")
    if "extra" in j:
        ch.string(j["extra"], f"{path}.extra")
    check_evidence_list(ch, j.get("evidence"), f"{path}.evidence", refs, fix, stats)


def check_analysis(ch, a, path, shown, shown_info, refs, fix, stats):
    req = ("focus", "concepts", "choices", "items", "materials", "answer", "answerReason",
           "clusterIds", "difficulty", "difficultyReason")
    if not ch.obj(a, path, req):
        return
    ch.string(a.get("focus"), f"{path}.focus")
    concepts = a.get("concepts")
    if not isinstance(concepts, list):
        ch.e(f"{path}.concepts", "must be an array")
    else:
        cids = []
        for i, c in enumerate(concepts):
            cp = f"{path}.concepts[{i}]"
            if not ch.obj(c, cp, ("id", "term", "definition", "evidence"), ("detail",)):
                continue
            if ch.string(c.get("id"), f"{cp}.id"):
                cids.append(c["id"])
            ch.string(c.get("term"), f"{cp}.term")
            ch.string(c.get("definition"), f"{cp}.definition")
            if "detail" in c:
                ch.string(c["detail"], f"{cp}.detail")
            check_evidence_list(ch, c.get("evidence"), f"{cp}.evidence", refs, fix, stats)
        dup = [x for x, n in Counter(cids).items() if n > 1]
        if dup:
            ch.e(f"{path}.concepts", f"duplicate concept id(s) {dup}")

    chs = a.get("choices")
    if ch.obj(chs, f"{path}.choices", ("1", "2", "3", "4", "5")):
        for k in ("1", "2", "3", "4", "5"):
            if k in chs:
                check_judgement(ch, chs[k], f"{path}.choices[{k}]", refs, fix, stats)

    items = a.get("items")
    items_labels = shown_info["items"] if shown_info else {}
    if not isinstance(items, list):
        ch.e(f"{path}.items", "must be an array")
    else:
        seen = set()
        for i, it in enumerate(items):
            ip = f"{path}.items[{i}]"
            if not ch.obj(it, ip, ("materialId", "label", "judgement")):
                continue
            mid, lab = it.get("materialId"), it.get("label")
            if mid not in items_labels:
                ch.e(f"{ip}.materialId", f"{mid!r} is not a material with a kind:'items' block")
            elif lab not in items_labels[mid]:
                ch.e(f"{ip}.label", f"{lab!r} is not an item label of {mid} ({sorted(items_labels[mid])})")
            if (mid, lab) in seen:
                ch.e(ip, f"duplicate judgement for {mid}/{lab}")
            seen.add((mid, lab))
            check_judgement(ch, it.get("judgement"), f"{ip}.judgement", refs, fix, stats)
        for mid, labs in items_labels.items():
            for lab in sorted(labs):
                if (mid, lab) not in seen:
                    ch.e(f"{path}.items", f"no judgement for <보기> item {mid}/{lab}")

    mats = a.get("materials")
    mat_ids = shown_info["materials"] if shown_info else set()
    if not isinstance(mats, list):
        ch.e(f"{path}.materials", "must be an array")
    else:
        seen = set()
        for i, m in enumerate(mats):
            mp = f"{path}.materials[{i}]"
            if not ch.obj(m, mp, ("materialId", "summary", "points", "evidence")):
                continue
            if m.get("materialId") not in mat_ids:
                ch.e(f"{mp}.materialId", f"{m.get('materialId')!r} is not a material id of the displayed problem ({sorted(mat_ids)})")
            if m.get("materialId") in seen:
                ch.e(f"{mp}.materialId", "duplicate")
            seen.add(m.get("materialId"))
            ch.string(m.get("summary"), f"{mp}.summary")
            ch.str_list(m.get("points"), f"{mp}.points")
            check_evidence_list(ch, m.get("evidence"), f"{mp}.evidence", refs, fix, stats)

    ans = a.get("answer")
    if not is_int(ans) or ans not in (1, 2, 3, 4, 5):
        ch.e(f"{path}.answer", f"must be 1..5, got {ans!r}")
    elif isinstance(shown, dict) and ans != shown.get("answer"):
        ch.e(f"{path}.answer", f"{ans} != answer of the displayed version ({shown.get('answer')!r})")
    ch.string(a.get("answerReason"), f"{path}.answerReason")
    cl = a.get("clusterIds")
    ch.str_list(cl, f"{path}.clusterIds")
    if isinstance(cl, list) and refs.cluster_ids is not None:
        for c in cl:
            if c not in refs.cluster_ids:
                ch.e(f"{path}.clusterIds", f"{c!r} not in data/clusters.json")
    d = a.get("difficulty")
    if not is_int(d) or d not in (1, 2, 3, 4, 5):
        ch.e(f"{path}.difficulty", f"must be 1..5, got {d!r}")
    ch.string(a.get("difficultyReason"), f"{path}.difficultyReason")


def check_issue(ch, iss, path, refs, fix, stats):
    if not ch.obj(iss, path, ("reason", "where", "before", "after", "why", "evidence")):
        return
    ch.enum(iss.get("reason"), f"{path}.reason", ("law-changed", "not-in-textbook", "outdated-data", "other"))
    for k in ("where", "before", "after", "why"):
        ch.string(iss.get(k), f"{path}.{k}", nonempty=(k != "before" and k != "after"))
    check_evidence_list(ch, iss.get("evidence"), f"{path}.evidence", refs, fix, stats)


QUESTION_FIELDS = ("id", "examId", "number", "original", "crops", "image", "issues", "analysis", "unitIds", "tags")


def check_question(q, idx, exam_id, layout, refs, fix, rep, stats):
    num = q.get("number") if isinstance(q, dict) else None
    key = f"Q{num:02d}" if is_int(num) else f"[{idx}]"
    ch = Checker(rep, key)
    if not ch.obj(q, "", QUESTION_FIELDS, ("revised",)):
        return
    if not is_int(num) or not 1 <= num <= 20:
        ch.e("number", f"must be an integer 1..20, got {num!r}")
    if q.get("examId") != exam_id:
        ch.e("examId", f"{q.get('examId')!r} != {exam_id!r} (file name)")
    if is_int(num) and q.get("id") != f"{exam_id}-{num:02d}":
        ch.e("id", f"{q.get('id')!r} != {exam_id}-{num:02d}")

    orig_info = check_problem(ch, q.get("original"), "original", exam_id, num, "original")
    issues = q.get("issues")
    if not isinstance(issues, list):
        ch.e("issues", "must be an array")
        issues = []
    for i, iss in enumerate(issues):
        check_issue(ch, iss, f"issues[{i}]", refs, fix, stats)
    has_rev = "revised" in q and q["revised"] is not None
    if issues and not has_rev:
        ch.e("revised", "issues is non-empty but revised is missing")
    if has_rev and not issues:
        ch.e("revised", "revised is present but issues is empty")
    rev_info = None
    if has_rev:
        rev_info = check_problem(ch, q["revised"], "revised", exam_id, num, "revised")
        if isinstance(q.get("original"), dict) and isinstance(q["revised"], dict) and q["revised"].get("id") == q["original"].get("id"):
            ch.w("revised.id", "same id as original")
    shown = q["revised"] if has_rev else q.get("original")
    shown_info = rev_info if has_rev else orig_info
    check_analysis(ch, q.get("analysis"), "analysis", shown, shown_info, refs, fix, stats)

    ch.str_list(q.get("unitIds"), "unitIds")
    if isinstance(q.get("unitIds"), list):
        if not q["unitIds"]:
            ch.w("unitIds", "empty")
        if refs.unit_ids is not None:
            for u in q["unitIds"]:
                if u not in refs.unit_ids:
                    ch.e("unitIds", f"{u!r} not in data/textbook/toc.json")
    ch.str_list(q.get("tags"), "tags")

    # crops / image / official answer vs layout
    crops = q.get("crops")
    if not isinstance(crops, list) or not crops:
        ch.e("crops", "must be a non-empty array")
    else:
        for i, c in enumerate(crops):
            if ch.obj(c, f"crops[{i}]", ("pdfPage", "bbox")):
                if not is_int(c.get("pdfPage")) or c["pdfPage"] < 1:
                    ch.e(f"crops[{i}].pdfPage", "must be a positive integer")
                ch.bbox(c.get("bbox"), f"crops[{i}].bbox")
    ch.string(q.get("image"), "image")
    if layout is None:
        ch.e("layout", f"data/exams/_layout/{exam_id}.json not found; cannot check answer/crops/image")
        return
    lq = next((x for x in layout.get("questions", []) if x.get("number") == num), None)
    if lq is None:
        ch.e("number", f"question {num} not in layout file")
        return
    orig = q.get("original") if isinstance(q.get("original"), dict) else {}
    if orig.get("answer") != lq["answer"]:
        ch.e("original.answer", f"{orig.get('answer')!r} != official answer {lq['answer']}")
    if "points" in orig and orig["points"] != lq["points"]:
        ch.e("original.points", f"{orig['points']!r} != official points {lq['points']}")
    if isinstance(crops, list):
        want = [{"pdfPage": c["pdfPage"], "bbox": c["bbox"]} for c in lq["crops"]]
        got = [{"pdfPage": c.get("pdfPage"), "bbox": c.get("bbox")} for c in crops if isinstance(c, dict)]
        same = len(got) == len(want) and all(
            g["pdfPage"] == w["pdfPage"] and isinstance(g["bbox"], list) and len(g["bbox"]) == 4
            and all(is_num(a) and abs(a - b) < 1e-3 for a, b in zip(g["bbox"], w["bbox"]))
            for g, w in zip(got, want))
        if not same:
            ch.e("crops", f"do not match layout file: {want}")
    if q.get("image") != lq["image"]:
        ch.e("image", f"{q.get('image')!r} != layout {lq['image']!r}")


# ───────────────────────── main ─────────────────────────


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("file", help="data/exams/<examId>.json")
    ap.add_argument("--fix", action="store_true", help="fill textbook printedPage/image/bbox and law names/dates, write back")
    ap.add_argument("--root", default=DEFAULT_ROOT, help="repository root holding data/ (default: this repo)")
    args = ap.parse_args(argv)

    exam_id = os.path.splitext(os.path.basename(args.file))[0]
    try:
        with open(args.file, encoding="utf-8") as f:
            data = json.load(f)
    except (OSError, json.JSONDecodeError) as e:
        print(f"ERROR: cannot read {args.file}: {e}")
        return 1
    refs = Refs(args.root)
    rep = Report()
    stats = EvidenceStats()
    layout = refs.layout(exam_id)

    if not isinstance(data, list):
        rep.err("file", "top level must be an array of ExamQuestion")
        data = []
    nums = [q.get("number") for q in data if isinstance(q, dict)]
    dup = [n for n, c in Counter(nums).items() if c > 1]
    if dup:
        rep.err("file", f"duplicate question number(s) {dup}")
    if layout is not None:
        expected = {q["number"] for q in layout.get("questions", [])}
        missing = sorted(expected - set(n for n in nums if is_int(n)))
        if missing:
            rep.warn("file", f"{len(data)} of {len(expected)} questions present; missing {missing}")
    if nums != sorted(nums, key=lambda n: n if is_int(n) else 0):
        rep.warn("file", "questions are not sorted by number")

    for i, q in enumerate(data):
        check_question(q, i, exam_id, layout, refs, args.fix, rep, stats)

    if args.fix:
        with open(args.file, "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False, indent=2)
            f.write("\n")

    # report
    keys = list(OrderedDict.fromkeys(list(rep.errors) + list(rep.warnings)))
    for k in keys:
        errs, warns = rep.errors.get(k, []), rep.warnings.get(k, [])
        print(f"{k}: {len(errs)} error(s)" + (f", {len(warns)} warning(s)" if warns else ""))
        for m in errs:
            print(f"  ERROR {m}")
        for m in warns:
            print(f"  warn  {m}")
    revised = sum(1 for q in data if isinstance(q, dict) and q.get("revised"))
    print("─" * 60)
    print(f"{args.file}: {len(data)} question(s), {revised} revised, "
          f"evidence: {stats.by_type.get('textbook', 0)} textbook, {stats.by_type.get('law', 0)} law"
          + (f", {stats.by_type['invalid']} invalid" if stats.by_type.get("invalid") else ""))
    if args.fix:
        print(f"--fix: {stats.fixed.get('textbook', 0)} textbook field(s), {stats.fixed.get('law', 0)} law field(s) updated; file written")
    n = rep.n_errors
    print("OK" if n == 0 else f"FAILED: {n} error(s) in {len(rep.errors)} place(s)")
    return 0 if n == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
