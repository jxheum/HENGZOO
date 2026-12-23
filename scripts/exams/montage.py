"""Debug helper: lay question crops out in a grid (with frames) for visual checking.
usage: python3 scripts/exams/montage.py <out.png> <scale> [--cols N] <img> [<img> ...]"""
import sys
from PIL import Image, ImageDraw
args = sys.argv[1:]
out, scale = args[0], float(args[1])
rest = args[2:]
cols = 5
if rest and rest[0] == "--cols":
    cols, rest = int(rest[1]), rest[2:]
ims = [Image.open(p).convert("L") for p in rest]
ims = [im.resize((int(im.width * scale), int(im.height * scale))) for im in ims]
rows = [ims[i:i + cols] for i in range(0, len(ims), cols)]
W = max(sum(im.width for im in r) + 10 * (len(r) + 1) for r in rows)
H = sum(max(im.height for im in r) + 10 for r in rows) + 10
c = Image.new("L", (W, H), 160)
y = 10
for r in rows:
    x = 10
    for im in r:
        c.paste(im, (x, y))
        ImageDraw.Draw(c).rectangle([x - 1, y - 1, x + im.width, y + im.height], outline=0)
        x += im.width + 10
    y += max(im.height for im in r) + 10
c.save(out)
