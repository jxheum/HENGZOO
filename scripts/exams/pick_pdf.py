"""Copy the 「성공적인 직업생활」 PDF out of a KICE zip (or pass through a PDF).
Only the matching member is read; nothing else is extracted. Contents are checked to be a PDF.
usage: python3 -I pick_pdf.py <zip-or-pdf> <out.pdf> [keyword]"""
import sys, zipfile, shutil

src, out = sys.argv[1], sys.argv[2]
kw = sys.argv[3] if len(sys.argv) > 3 else "성공적인 직업생활"


def name_of(info):
    n = info.filename
    if not info.flag_bits & 0x800:
        try:
            n = n.encode("cp437").decode("cp949")
        except Exception:
            pass
    return n


if zipfile.is_zipfile(src):
    z = zipfile.ZipFile(src)
    hits = [i for i in z.infolist() if kw.replace(" ", "") in name_of(i).replace(" ", "") and name_of(i).lower().endswith(".pdf")]
    if len(hits) != 1:
        sys.exit(f"expected 1 match for {kw}, got {[name_of(i) for i in hits]}; members: {[name_of(i) for i in z.infolist()]}")
    data = z.read(hits[0])
    print("picked", name_of(hits[0]))
else:
    data = open(src, "rb").read()
if not data.startswith(b"%PDF"):
    sys.exit("not a PDF")
open(out, "wb").write(data)
print("wrote", out, len(data))
