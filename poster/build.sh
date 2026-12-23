#!/usr/bin/env bash
# 행ZOO 포스터 만들기 (A1 세로 594 × 841 mm)
#
#   bash poster/build.sh            # 숫자 다시 세기 → PDF + JPEG
#   bash poster/build.sh --shots    # 화면 캡처도 다시 (사이트가 http://localhost:3005 에 떠 있어야 함)
#
# 결과: poster/행ZOO_포스터_A1.pdf, poster/행ZOO_포스터_A1.jpg
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CHROME="${CHROME:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}"
NAME="행ZOO_포스터_A1"
PDF="$HERE/$NAME.pdf"
JPG="$HERE/$NAME.jpg"
JPG_DPI="${JPG_DPI:-200}"   # 200dpi → 4677 × 6622 px

for tool in python3 node pdfinfo pdftoppm; do
    command -v "$tool" >/dev/null || { echo "$tool 이(가) 필요해요 (brew install poppler)"; exit 1; }
done
[ -x "$CHROME" ] || { echo "Chrome 을 찾지 못했어요: $CHROME"; exit 1; }

if [ "${1:-}" = "--shots" ]; then
    echo "· 화면 캡처"
    node "$HERE/capture.mjs"
fi

echo "· 데이터 수치 세기"
python3 "$HERE/stats.py"
python3 "$HERE/assets.py"

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
URL="file://$HERE/index.html"
chrome() {
    "$CHROME" --headless=new --disable-gpu --hide-scrollbars --no-first-run \
        --user-data-dir="$TMP/profile" --allow-file-access-from-files \
        --virtual-time-budget=15000 "$@" 2>/dev/null
}

echo "· 넘침 점검"
chrome --window-size=2245,3179 --dump-dom "$URL" > "$TMP/dom.html" || true
python3 - "$TMP/dom.html" <<'PY'
import html, json, re, sys
m = re.search(r'data-fit="([^"]*)"', open(sys.argv[1], encoding="utf-8").read())
if not m:
    print("  (점검 정보를 읽지 못했어요)")
    sys.exit(0)
fit = json.loads(html.unescape(m.group(1)))
print("  구역 높이(mm):", " / ".join(f"{k} {v}" for k, v in fit["sections"].items()))
warn = []
if fit["free"] < -0.3:
    warn.append(f"내용이 아래로 {-fit['free']}mm 넘쳐요")
if fit["clipped"]:
    warn.append("잘린 글자: " + ", ".join(fit["clipped"]))
print("  " + ("! " + " · ".join(warn) if warn else f"넘침 없음 (아래 여유 {fit['free']}mm)"))
PY

echo "· PDF"
rm -f "$PDF"
chrome --no-pdf-header-footer --print-to-pdf="$PDF" "$URL" >/dev/null
[ -s "$PDF" ] || { echo "PDF 를 만들지 못했어요"; exit 1; }
# Chrome 이 1/60 인치 단위로 맞춘 쪽 크기를 정확한 A1 로 고친다
node "$HERE/fix-size.mjs" "$PDF" || echo "  ! 쪽 크기를 고치지 못했어요 (npm install 로 pdf-lib 을 설치하세요)"

PAGES="$(pdfinfo "$PDF" | awk '/^Pages:/ {print $2}')"
SIZE="$(pdfinfo "$PDF" | awk -F': *' '/^Page size:/ {print $2}')"
echo "  $PAGES쪽, $SIZE"
[ "$PAGES" = "1" ] || echo "  ! 한 쪽이 아니에요 ($PAGES쪽)"
case "$SIZE" in
    "1683.78 x 2383.94 pts"*) ;;
    *) echo "  ! A1(1683.78 × 2383.94 pt)이 아니에요" ;;
esac

echo "· JPEG (${JPG_DPI}dpi)"
pdftoppm -jpeg -jpegopt quality=92 -r "$JPG_DPI" -singlefile "$PDF" "$TMP/poster"
mv "$TMP/poster.jpg" "$JPG"
python3 - "$JPG" <<'PY' 2>/dev/null || sips -g pixelWidth -g pixelHeight "$JPG" | tail -2
import struct, sys
with open(sys.argv[1], "rb") as f:
    data = f.read()
i = 2
while i < len(data):
    marker, size = struct.unpack(">HH", data[i:i + 4])
    if 0xFFC0 <= marker <= 0xFFC3:
        h, w = struct.unpack(">HH", data[i + 5:i + 9])
        print(f"  {w} × {h} px")
        break
    i += 2 + size
PY

echo "완료: $PDF"
echo "      $JPG"
