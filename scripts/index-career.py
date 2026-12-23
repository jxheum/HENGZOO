"""Rebuild the generation-only reference index from 성직 수능 (PyMuPDF)."""
import csv
import json
import re
from pathlib import Path
import fitz

root = Path(__file__).resolve().parents[1]
src = root / '성직 수능'
research = src / '2028_출제연구_v3'
papers = src / '기출(최신5개년)'
bank = root / 'data/exams'
existing = {e['id'] for e in json.loads((bank / 'exams.json').read_text())}
with (research / '통합대장_505.csv').open(encoding='utf-8-sig') as f:
    rows = list(csv.reader(f))[1:]
with fitz.open(next(src.glob('*39*pdf'))) as doc:
    text = '\n'.join(doc[n].get_text() for n in range(22,26))
criteria = dict(re.findall(r'(?ms)^(\[성직 \d\d-\d\d\])\s*(.*?다\.)',text))
standards = []
for line in next(research.glob('07*md')).read_text().splitlines():
    if not line.startswith('| [성직 '): continue
    code, page, span, summary, _, tip = map(str.strip,line.strip('|').split('|'))
    start,end = map(int,span.split('–'))
    standards.append(dict(code=code,start=start,end=end,goal=' '.join(criteria[code].split()),tip=tip))
assert len(standards)==19
catalog, questions = [], []
for pdf in sorted(papers.glob('*.pdf')):
    key = pdf.stem
    if key.endswith('_답'): continue
    assert pdf.with_name(key+'_답.pdf').exists()
    year = int(key[:2])+2000
    kind = {'06':'june','09':'sept','수능':'csat'}.get(key[2:])
    exam = f'{year+1}-{kind}' if kind else key
    title = f'{year}년 10월 고{"2" if key.endswith("고2") else "3"} 학평'
    if kind: title = f'{year+1}학년도 '+{'06':'6월 모평','09':'9월 모평','수능':'수능'}[key[2:]]
    entries = [r for r in rows if r[0]==key]
    assert len(entries)==(25 if key=='2610_고2' else 20)
    catalog.append(dict(id=exam,title=title,count=len(entries)))
    if exam in existing:
        old = json.loads((bank / (exam+'.json')).read_text())
        assert [q['number'] for q in old]==list(range(1,21))
    else:
        with fitz.open(pdf) as doc:
            text = '\n'.join(p.get_text() for p in doc)
        starts = list(re.finditer(r'(?m)^(\d{1,2})\.\s*(?=다음|위 |표|그림|그래프)',text))
        assert [int(m[1]) for m in starts]==list(range(1,len(entries)+1)),key
    for i,r in enumerate(entries):
        assert int(r[2])==i+1
        excerpt = ''
        if exam not in existing:
            end = starts[i+1].start() if i+1<len(starts) else len(text)
            excerpt = ' '.join(text[starts[i].end():end].split()).split('①')[0][:360]
        questions.append(dict(exam=exam,no=i+1,topic=r[8],codes=r[10],link=r[11],form=r[15],excerpt=excerpt))
assert len(questions)==len(rows)==505
for path,obj in [(root/'data/textbook/career-references.json',dict(standards=standards,questions=questions)),(root/'lib/career-catalog.json',catalog)]:
    path.write_text(json.dumps(obj,ensure_ascii=False,indent=2)+'\n')
print(len(existing),len(catalog),len(questions),len(standards))
