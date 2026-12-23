"""Parse a KICE (suneung.re.kr) board list page: print rows as JSON lines.
usage: python3 parse_board.py list.html"""
import json, re, sys
h = open(sys.argv[1], encoding="utf-8", errors="replace").read()
for tr in re.findall(r"<tr[^>]*>(.*?)</tr>", h, re.S):
    tds = re.findall(r"<td[^>]*>(.*?)</td>", tr, re.S)
    if len(tds) < 5:
        continue
    files = re.findall(r"fn_fileDown\('(\w+)'\);\" title='([^']+)'", tr)
    view = re.findall(r"goView\('(\d+)','(\d+)'", tr)
    print(json.dumps({"seq": tds[0].strip(), "year": tds[1].strip(), "area": tds[2].strip(),
                      "title": re.sub("<[^>]+>", "", tds[3]).strip(), "date": tds[4].strip(),
                      "view": view[:1], "files": files}, ensure_ascii=False))
