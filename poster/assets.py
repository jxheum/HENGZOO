#!/usr/bin/env python3
"""포스터용 준비물을 만든다.

1) 글꼴: node_modules/pretendard 의 woff2 를 poster/assets/fonts 로 복사 (없을 때만)
2) 교과서 근거 그림: stats.json 의 featured.proof 가 가리키는 줄을 교과서 PDF 에서 고해상도로 잘라
   poster/assets/proof-textbook.png 로 저장하고, 형광펜 위치를 assets/proof.json 에 적는다.
3) data.js: config.json + stats.json + proof.json 을 index.html 이 읽을 수 있게 묶는다.

    python3 poster/assets.py
"""
from __future__ import annotations

import json
import shutil
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
ASSETS = HERE / "assets"
FONTS = ASSETS / "fonts"
WEIGHTS = ["Regular", "Medium", "SemiBold", "Bold", "ExtraBold"]


def copy_fonts() -> None:
    FONTS.mkdir(parents=True, exist_ok=True)
    src = ROOT / "node_modules" / "pretendard" / "dist" / "web" / "static" / "woff2"
    for w in WEIGHTS:
        dst = FONTS / f"Pretendard-{w}.woff2"
        if dst.exists():
            continue
        s = src / dst.name
        if not s.exists():
            sys.exit(f"글꼴이 없어요: {s} (npm install 을 먼저 실행하세요)")
        shutil.copyfile(s, dst)


def textbook_pdf() -> Path | None:
    for p in sorted(ROOT.glob("*교과서.pdf")):
        if "발췌" not in p.name:
            return p
    return None


def crop_proof(stats: dict) -> dict | None:
    tb = ((stats.get("featured") or {}).get("proof") or {}).get("textbook")
    if not tb or not tb.get("lineBoxes"):
        return None
    boxes = tb["lineBoxes"]
    x0 = min(b[0] for b in boxes)
    y0 = min(b[1] for b in boxes)
    x1 = max(b[2] for b in boxes)
    y1 = max(b[3] for b in boxes)
    # 앞뒤 맥락이 조금 보이게 여유를 둔다 (위쪽은 소제목이 걸리도록 넉넉히)
    cx0, cy0 = max(0.0, x0 - 0.014), max(0.0, y0 - 0.036)
    cx1, cy1 = min(1.0, x1 + 0.020), min(1.0, y1 + 0.016)
    out = ASSETS / "proof-textbook.png"
    key = f"{tb['pdfPage']}:{cx0:.4f}:{cy0:.4f}:{cx1:.4f}:{cy1:.4f}"
    meta_path = ASSETS / "proof.json"
    old = json.loads(meta_path.read_text(encoding="utf-8")) if meta_path.exists() else {}

    if not (out.exists() and old.get("key") == key):
        pdf = textbook_pdf()
        if pdf and shutil.which("pdftoppm") and shutil.which("pdfinfo"):
            info = subprocess.run(["pdfinfo", "-f", str(tb["pdfPage"]), "-l", str(tb["pdfPage"]), str(pdf)], capture_output=True, text=True).stdout
            w_pt = h_pt = None
            for line in info.splitlines():
                if "size:" in line and "pts" in line:
                    parts = line.split(":", 1)[1].split()
                    w_pt, h_pt = float(parts[0]), float(parts[2])
            if not w_pt:
                sys.exit("교과서 PDF 쪽 크기를 읽지 못했어요.")
            dpi = 500
            W, H = w_pt / 72 * dpi, h_pt / 72 * dpi
            subprocess.run(
                [
                    "pdftoppm", "-cropbox", "-f", str(tb["pdfPage"]), "-l", str(tb["pdfPage"]), "-r", str(dpi),
                    "-x", str(round(cx0 * W)), "-y", str(round(cy0 * H)),
                    "-W", str(round((cx1 - cx0) * W)), "-H", str(round((cy1 - cy0) * H)),
                    "-png", "-singlefile", str(pdf), str(out.with_suffix("")),
                ],
                check=True,
            )
        else:
            # PDF 가 없으면 사이트가 쓰는 쪽 이미지에서 자른다 (해상도는 낮다)
            try:
                from PIL import Image
            except ImportError:
                if out.exists():
                    return old
                sys.exit("교과서 PDF(또는 Pillow)가 없어 근거 그림을 만들지 못했어요.")
            img = Image.open(ROOT / "public" / tb["image"].lstrip("/"))
            w, h = img.size
            img.crop((round(cx0 * w), round(cy0 * h), round(cx1 * w), round(cy1 * h))).save(out)

    cw, ch = cx1 - cx0, cy1 - cy0
    # 쪽 이미지의 가로세로 비 (자른 그림의 비율 계산용)
    page_ratio = None
    try:
        pages = json.loads((ROOT / "data" / "textbook" / "pages.json").read_text(encoding="utf-8"))
        pg = next(p for p in pages if p["pdfPage"] == tb["pdfPage"])
        page_ratio = pg["height"] / pg["width"]
    except Exception:
        page_ratio = 1954 / 1500
    meta = {
        "key": key,
        "src": "assets/proof-textbook.png",
        "aspect": round((ch * page_ratio) / cw, 5),
        # 형광펜: 자른 그림 안에서의 줄 상자 (0~1)
        "highlights": [
            [round((b[0] - cx0) / cw, 4), round((b[1] - cy0) / ch, 4), round((b[2] - cx0) / cw, 4), round((b[3] - cy0) / ch, 4)]
            for b in boxes
        ],
    }
    meta_path.write_text(json.dumps(meta, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return meta


def main() -> None:
    ASSETS.mkdir(exist_ok=True)
    copy_fonts()
    stats = json.loads((HERE / "stats.json").read_text(encoding="utf-8"))
    config = json.loads((HERE / "config.json").read_text(encoding="utf-8"))
    proof = crop_proof(stats)
    data = {"config": {k: v for k, v in config.items() if not k.startswith("_")}, "stats": stats, "proofImage": proof}
    (HERE / "data.js").write_text(
        "// build.sh 가 config.json + stats.json 으로 만든 파일. 직접 고치지 마세요.\n"
        "window.POSTER = " + json.dumps(data, ensure_ascii=False, indent=1) + ";\n",
        encoding="utf-8",
    )
    print("data.js, assets/ 준비 완료", file=sys.stderr)


if __name__ == "__main__":
    main()
