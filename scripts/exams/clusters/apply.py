#!/usr/bin/env python3
"""유형 묶음(scripts/exams/clusters/assignments.json)을 데이터에 반영한다.

usage:
  python3 scripts/exams/clusters/apply.py               # 반영 + 보고
  python3 scripts/exams/clusters/apply.py --check       # 파일은 쓰지 않고 보고만
  python3 scripts/exams/clusters/apply.py --summary 2027-sept
      # 그 시험 문항을 묶음 배정용으로 짧게 출력 (발문·focus·개념·태그·난이도)

반영 내용
  (a) data/clusters.json 을 assignments.json 의 clusters 정의 + assignments 로 다시 만든다
      (questionIds 는 실제 시험 파일에 있는 문항만, 시험·번호 순).
  (b) assignments 에 문항이 하나라도 있는 시험 파일(data/exams/<examId>.json)마다
      모든 문항의 analysis.clusterIds 를 assignments 값으로 쓴다(배정 없는 문항은 []).
      배정이 하나도 없는 시험 파일은 건드리지 않고 "아직 배정 안 됨"으로 보고한다.
  (c) difficulty 보정(difficulty, difficultyReason)을 적용한다.
  (d) 반영하는 시험 파일의 original.stem / revised.stem 에서 "[2점]"·"[3점]" 표시를 지운다
      (배점은 points 필드로 보여 준다).
  (e) 묶음 크기, 문항당 묶음 수 분포, 묶음 2개 미만 문항, 난이도 분포, 미배정 시험을 출력한다.
여러 번 돌려도 결과가 같다. Python 3 표준 라이브러리만 쓴다.
"""
import argparse
import json
import re
import sys
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
SRC = Path(__file__).resolve().parent / "assignments.json"
EXAMS = ROOT / "data" / "exams"
OUT = ROOT / "data" / "clusters.json"

POINTS_RE = re.compile(r"\s*\[\s*[23]\s*점\s*\]")
ID_RE = re.compile(r"^[ct]-[a-z0-9]+(?:-[a-z0-9]+)*$")


def dump(path, data):
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n")


def exam_files():
    """data/exams/<examId>.json (exams.json 과 _ 로 시작하는 것 제외)."""
    return sorted(p for p in EXAMS.glob("*.json") if p.stem != "exams" and not p.stem.startswith("_"))


def strip_points(stem):
    return POINTS_RE.sub("", stem).strip() if isinstance(stem, str) else stem


def summary(exam_id):
    qs = json.loads((EXAMS / f"{exam_id}.json").read_text())
    for q in qs:
        p = q.get("revised") or q["original"]
        a = q.get("analysis", {})
        print(f"## {q['id']} [{p.get('points')}점] d={a.get('difficulty')} units={q.get('unitIds')} "
              f"rev={'Y' if q.get('revised') else 'N'} clusters={a.get('clusterIds')}")
        print("  STEM:", strip_points(p.get("stem", "")))
        print("  FOCUS:", a.get("focus", ""))
        print("  CONC:", ", ".join(c.get("term", "") for c in a.get("concepts", [])))
        print("  TAGS:", ", ".join(q.get("tags", [])))
        print("  DR:", a.get("difficultyReason", ""))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--check", action="store_true", help="쓰지 않고 보고만")
    ap.add_argument("--summary", metavar="EXAM_ID", help="시험 문항 요약 출력")
    args = ap.parse_args()
    if args.summary:
        summary(args.summary)
        return 0

    src = json.loads(SRC.read_text())
    defs = src["clusters"]
    assign = src["assignments"]
    overrides = src.get("difficulty", {})
    errors, notes = [], []

    # ── 묶음 정의 검사
    ids = [c["id"] for c in defs]
    known = set(ids)
    for c in defs:
        if not ID_RE.match(c["id"]):
            errors.append(f"묶음 id 형식: {c['id']}")
        if c["kind"] not in ("concept", "type"):
            errors.append(f"{c['id']}: kind 는 concept/type")
        elif (c["kind"] == "concept") != c["id"].startswith("c-"):
            errors.append(f"{c['id']}: concept 는 c-, type 은 t- 로 시작")
        for k in ("title", "description"):
            if not str(c.get(k, "")).strip():
                errors.append(f"{c['id']}: {k} 비어 있음")
    for i, n in Counter(ids).items():
        if n > 1:
            errors.append(f"묶음 id 중복: {i}")
    kind_of = {c["id"]: c["kind"] for c in defs}
    for qid, cl in assign.items():
        for c in cl:
            if c not in known:
                errors.append(f"{qid}: 모르는 묶음 {c}")
        if len(set(cl)) != len(cl):
            errors.append(f"{qid}: 묶음 중복")
    if errors:
        print("오류:\n  " + "\n  ".join(errors))
        return 1

    # ── 시험 파일
    files = exam_files()
    exams = {p.stem: json.loads(p.read_text()) for p in files}
    all_q = {q["id"]: q for qs in exams.values() for q in qs}
    for qid in assign:
        if qid not in all_q:
            notes.append(f"배정은 있는데 시험 파일에 없는 문항: {qid} (clusters.json 에서 뺌)")
    for qid in overrides:
        if qid not in all_q:
            notes.append(f"난이도 보정 대상이 시험 파일에 없음: {qid}")

    assigned_exams = sorted({qid.rsplit("-", 1)[0] for qid in assign if qid in all_q})
    unassigned_exams = sorted(e for e in exams if e not in assigned_exams)

    before = Counter()
    after = Counter()
    changed_files = []
    stems_fixed = 0
    for exam_id in assigned_exams:
        qs = exams[exam_id]
        orig_text = json.dumps(qs, ensure_ascii=False, indent=2) + "\n"
        for q in qs:
            a = q["analysis"]
            ov = overrides.get(q["id"])
            # 보정 전 = 분석 에이전트가 매긴 값 (이미 보정이 들어가 있으면 was)
            before[ov.get("was") if ov and a.get("difficulty") == ov["difficulty"] else a.get("difficulty")] += 1
            a["clusterIds"] = list(assign.get(q["id"], []))
            if q["id"] not in assign:
                notes.append(f"배정 없는 문항(clusterIds=[]): {q['id']}")
            if ov:
                if a.get("difficulty") not in (ov.get("was"), ov["difficulty"]):
                    notes.append(f"{q['id']}: 현재 난이도 {a.get('difficulty')} 가 보정 전 값 {ov.get('was')} 와 다름 — 그래도 {ov['difficulty']} 로 덮음")
                a["difficulty"] = ov["difficulty"]
                a["difficultyReason"] = ov["reason"]
            after[a["difficulty"]] += 1
            for v in ("original", "revised"):
                p = q.get(v)
                if p and isinstance(p.get("stem"), str):
                    s = strip_points(p["stem"])
                    if s != p["stem"]:
                        p["stem"] = s
                        stems_fixed += 1
        if json.dumps(qs, ensure_ascii=False, indent=2) + "\n" != orig_text:
            changed_files.append(exam_id)
            if not args.check:
                dump(EXAMS / f"{exam_id}.json", qs)

    # ── clusters.json
    order = {qid: i for i, qid in enumerate(sorted(all_q))}
    members = {c: [] for c in ids}
    for qid, cl in assign.items():
        if qid in all_q:
            for c in cl:
                members[c].append(qid)
    out = []
    for c in defs:
        item = {"id": c["id"], "title": c["title"], "description": c["description"], "kind": c["kind"]}
        if c.get("unitId"):
            item["unitId"] = c["unitId"]
        item["questionIds"] = sorted(members[c["id"]], key=order.get)
        out.append(item)
    old = OUT.read_text() if OUT.exists() else None
    new = json.dumps(out, ensure_ascii=False, indent=2) + "\n"
    if not args.check and old != new:
        OUT.write_text(new)

    # ── 보고
    print(f"{'(--check, 쓰지 않음) ' if args.check else ''}data/clusters.json: 묶음 {len(out)}개"
          f"{' (변경)' if old != new else ' (그대로)'}")
    print(f"반영한 시험: {', '.join(assigned_exams) or '-'}  / 바뀐 파일: {', '.join(changed_files) or '-'}"
          f"  / 배점 표시 지운 발문: {stems_fixed}")
    print(f"아직 배정 안 된 시험: {', '.join(unassigned_exams) or '-'}")
    for kind, label in (("concept", "개념 묶음"), ("type", "유형 묶음")):
        rows = [c for c in out if c["kind"] == kind]
        print(f"\n[{label} {len(rows)}개]")
        for c in rows:
            print(f"  {len(c['questionIds']):3d}  {c['id']:28s} {c['title']}")
    in_scope = [qid for qid in all_q if qid.rsplit("-", 1)[0] in assigned_exams]
    per_q = {qid: assign.get(qid, []) for qid in in_scope}
    hist = Counter(len(v) for v in per_q.values())
    print("\n[문항당 묶음 수] " + ", ".join(f"{k}개: {hist[k]}문항" for k in sorted(hist)))
    conc = Counter(sum(kind_of[c] == "concept" for c in v) for v in per_q.values())
    typ = Counter(sum(kind_of[c] == "type" for c in v) for v in per_q.values())
    print("[개념 묶음 수] " + ", ".join(f"{k}개: {conc[k]}" for k in sorted(conc))
          + "   [유형 묶음 수] " + ", ".join(f"{k}개: {typ[k]}" for k in sorted(typ)))
    few = [qid for qid, v in per_q.items() if len(v) < 2]
    print("[묶음 2개 미만 문항] " + (", ".join(sorted(few)) or "없음"))
    noconcept = [qid for qid, v in per_q.items() if not any(kind_of[c] == "concept" for c in v)]
    if noconcept:
        print("[개념 묶음 없는 문항] " + ", ".join(sorted(noconcept)))
    print("[난이도 분포] 보정 전 " + " ".join(f"{d}:{before[d]}" for d in range(1, 6))
          + "  →  보정 후 " + " ".join(f"{d}:{after[d]}" for d in range(1, 6))
          + f"  (보정 {sum(1 for q in overrides if q in all_q)}건)")
    if notes:
        print("\n[참고]\n  " + "\n  ".join(notes))
    return 0


if __name__ == "__main__":
    sys.exit(main())
