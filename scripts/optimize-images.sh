#!/bin/zsh
# Rebuilds the optimized, web-ready images in public/img from the original
# high-resolution sources kept in assets-src/img (which are NOT published).
# Uses macOS `sips` only (no extra dependencies).
set -euo pipefail

ROOT="${0:A:h}/.."
SRC="$ROOT/assets-src/img"
OUT="$ROOT/public/img"
Q=72 # JPEG quality

mkdir -p "$OUT/hero" "$OUT/packages" "$OUT/work" "$OUT/brand"

jpg() { # jpg <src> <dest> <max-edge>
  sips -s format jpeg -s formatOptions "$Q" -Z "$3" "$1" --out "$2" >/dev/null
}

# --- Brand -----------------------------------------------------------------
# Emblem crop (van + skyline) from the 4096px transparent logo.
TMP="$(mktemp -d)"
sips -c 1760 2160 --cropOffset 660 968 "$SRC/logo_transp.png" --out "$TMP/emblem.png" >/dev/null
sips -Z 160 "$TMP/emblem.png" --out "$OUT/brand/logo-emblem.png" >/dev/null
sips -p 2160 2160 --padColor FFFFFF "$TMP/emblem.png" --out "$TMP/emblem-square.png" >/dev/null
sips -z 32 32 "$TMP/emblem-square.png" --out "$OUT/brand/favicon-32.png" >/dev/null
sips -z 180 180 "$TMP/emblem-square.png" --out "$OUT/brand/apple-touch-icon.png" >/dev/null
# Full logo with wordmark (cropped to content).
sips -c 2640 3560 --cropOffset 660 268 "$SRC/logo_transp.png" --out "$TMP/full.png" >/dev/null
sips -Z 420 "$TMP/full.png" --out "$OUT/brand/logo-full.png" >/dev/null
rm -rf "$TMP"

# --- Hero ------------------------------------------------------------------
jpg "$SRC/hero-mobile-wash-action.jpg"     "$OUT/hero/mobile-wash.jpg"      1100
jpg "$SRC/hero-interior-detailing.jpg"     "$OUT/hero/interior.jpg"          520
jpg "$SRC/hero-premium-finish-porsche.jpg" "$OUT/hero/premium-finish.jpg"    520

# Social sharing image 1200x630.
sips -s format jpeg -s formatOptions "$Q" --resampleWidth 1200 "$SRC/hero-car-cleaning-wide.jpg" --out "$OUT/og-image.jpg" >/dev/null
sips -c 630 1200 "$OUT/og-image.jpg" --out "$OUT/og-image.jpg" >/dev/null

# --- Packages (real photos only, no baked-in text) --------------------------
rm -f "$OUT/packages/"*.jpg
jpg "$SRC/extClean.png"                     "$OUT/packages/refresh.jpg"  720
jpg "$SRC/intDeep.jpg"                      "$OUT/packages/revive.jpg"   720
jpg "$SRC/hero-car-cleaning-wide.jpg"       "$OUT/packages/complete.jpg" 720

# --- Before / after gallery ------------------------------------------------
for n in 1 3 4 5 6 8 12 14; do
  b=$(ls "$SRC/work/" | grep -iE "^before${n}\.(jpg|jpeg|png)$" | head -1)
  a=$(ls "$SRC/work/" | grep -iE "^after${n}\.(jpg|jpeg|png)$" | head -1)
  jpg "$SRC/work/$b" "$OUT/work/before${n}.jpg" 720
  jpg "$SRC/work/$a" "$OUT/work/after${n}.jpg"  720
done

echo "Optimized images written to $OUT"
du -sh "$OUT"
