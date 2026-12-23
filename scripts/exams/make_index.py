"""Write data/exams/exams.json (Exam[]) from scripts/exams/sources.json, for exams whose problem.pdf exists."""
import json, os
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
KIND = {"csat": "수능", "june": "6월 모의평가", "sept": "9월 모의평가"}
ORDER = {"june": 0, "sept": 1, "csat": 2}
src = json.load(open(os.path.join(ROOT, "scripts", "exams", "sources.json"), encoding="utf-8"))["exams"]
out = []
for e in sorted(src, key=lambda e: (-e["year"], -ORDER[e["kind"]])):
    pdf = f"data/raw/exams/{e['id']}/problem.pdf"
    if not os.path.exists(os.path.join(ROOT, pdf)):
        continue
    out.append({
        "id": e["id"], "year": e["year"], "kind": e["kind"],
        "title": f"{e['year']}학년도 {KIND[e['kind']]}",
        "pdf": pdf,
        "sourceUrl": f"https://www.suneung.re.kr/boardCnts/view.do?boardID={e['boardID']}&boardSeq={e['boardSeq']}&lev=0&m={e['m']}&s=suneung",
    })
with open(os.path.join(ROOT, "data", "exams", "exams.json"), "w", encoding="utf-8") as f:
    json.dump(out, f, ensure_ascii=False, indent=2)
    f.write("\n")
print(len(out), "exams")
