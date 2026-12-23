#!/usr/bin/env python3
"""문항별 작업 파일(data/exams/_work/<examId>/q-NN.json)을 data/exams/<examId>.json 으로 합친다.

작업 파일은 ExamQuestion 에서 id·examId·number·crops·image 를 뺀 것(있어도 덮어씀).
그 값들과 original.answer·original.points 는 _layout 파일에서 채운다.
"""
import json, sys, pathlib

def main():
    exam_id = sys.argv[1]
    root = pathlib.Path(__file__).resolve().parents[2]
    layout = json.loads((root / "data/exams/_layout" / f"{exam_id}.json").read_text())
    work = root / "data/exams/_work" / exam_id
    out, missing = [], []
    for lq in layout["questions"]:
        n = lq["number"]
        f = work / f"q-{n:02d}.json"
        if not f.exists():
            missing.append(n)
            continue
        q = json.loads(f.read_text())
        q["id"] = f"{exam_id}-{n:02d}"
        q["examId"] = exam_id
        q["number"] = n
        q["crops"] = [{"pdfPage": c["pdfPage"], "bbox": c["bbox"]} for c in lq["crops"]]
        q["image"] = lq["image"]
        o = q["original"]
        o["id"] = f"{q['id']}-o"
        o["source"] = {"type": "kice", "examId": exam_id, "number": n, "variant": "original"}
        o["answer"] = lq["answer"]
        o["points"] = lq["points"]
        if q.get("revised"):
            r = q["revised"]
            r["id"] = f"{q['id']}-r"
            r["source"] = {"type": "kice", "examId": exam_id, "number": n, "variant": "revised"}
            r.setdefault("points", lq["points"])
        q.setdefault("issues", [])
        q.setdefault("unitIds", [])
        q.setdefault("tags", [])
        q["analysis"].setdefault("clusterIds", [])
        order = ["id", "examId", "number", "original", "crops", "image", "issues", "revised", "analysis", "unitIds", "tags"]
        out.append({k: q[k] for k in order if k in q})
    dest = root / "data/exams" / f"{exam_id}.json"
    dest.write_text(json.dumps(out, ensure_ascii=False, indent=2) + "\n")
    print(f"{dest}: {len(out)}문항" + (f" (없음: {missing})" if missing else ""))

if __name__ == "__main__":
    main()
