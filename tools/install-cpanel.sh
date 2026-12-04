#!/usr/bin/env bash
# Panel CLI (runner/cpanel/) ni ~/.local/bin ga o'rnatish.
#
# Sukut — dry-run: hech narsa o'zgarmaydi, faqat repo nusxasi va o'rnatilgan fayllar solishtiriladi.
# --apply FAQAT system-architect tomonidan, foydalanuvchining "ha"si bilan ishga tushiriladi:
#   farqli fayl avval <fayl>.bak-YYYY-MM-DD ga zaxiralanadi (bor bo'lsa -HHMMSS qo'shiladi), keyin nusxa qo'yiladi.
# CPANEL_BIN_DIR — maqsad papka (standart ~/.local/bin; testlar sandbox papka beradi).
#
# Foydalanish: tools/install-cpanel.sh [--apply] [--help]
set -euo pipefail

REPO="$(cd "$(dirname "$(readlink -f "$0")")/.." && pwd)"
SRC="$REPO/runner/cpanel"
DEST="${CPANEL_BIN_DIR:-$HOME/.local/bin}"
FILES=(cpanel cpanel-lib cpanel-state cpanel-team cpanel-wake cpanel-zzz cpanel-nap cpanel-hire cpanel-fire
  cpanel-hook cpanel-office cpanel-offices cpanel-sessions cpanel-view cpanel-srv cpanel-menu cpanel-style
  cpanel-kind cpanel-compact)

usage() {
  cat <<EOF
Foydalanish: tools/install-cpanel.sh [--apply]
  (argumentsiz)  dry-run: $SRC va \$CPANEL_BIN_DIR (standart ~/.local/bin) solishtiriladi
  --apply        farqli/yo'q fayllarni o'rnatadi (avval .bak-<sana> zaxira) — faqat SA, foydalanuvchi "ha"si bilan
  --help         shu yordam
EOF
}

apply=0
for a in "$@"; do
  case "$a" in
    --apply) apply=1 ;;
    -h|--help) usage; exit 0 ;;
    *) echo "noma'lum argument: $a" >&2; usage >&2; exit 2 ;;
  esac
done

for f in "${FILES[@]}"; do
  [ -f "$SRC/$f" ] || { echo "repo'da yo'q: $SRC/$f" >&2; exit 1; }
done

echo "Manba: $SRC"
echo "Maqsad: $DEST$([ "$apply" = 1 ] && echo " (APPLY)" || echo " (dry-run)")"

backup_name() { # <fayl> — band bo'lmagan zaxira nomi
  local b
  b="$1.bak-$(date +%F)"
  [ -e "$b" ] || [ -L "$b" ] || { echo "$b"; return; }
  b="$b-$(date +%H%M%S)"
  local n=1 c="$b"
  while [ -e "$c" ] || [ -L "$c" ]; do c="$b-$n"; n=$((n + 1)); done
  echo "$c"
}

same=0; diff=0; missing=0
for f in "${FILES[@]}"; do
  t="$DEST/$f"
  link=""
  [ -L "$t" ] && link=" (symlink -> $(readlink "$t"))"
  if [ ! -e "$t" ]; then
    st="yo'q (yangi)"; missing=$((missing + 1))
  elif cmp -s "$SRC/$f" "$t"; then
    st="bir xil"; same=$((same + 1))
  else
    st="farq bor"; diff=$((diff + 1))
  fi
  printf '  %-14s %s%s\n' "$st" "$f" "$link"
  [ "$apply" = 1 ] && [ "$st" != "bir xil" ] || continue
  mkdir -p "$DEST"
  if [ -e "$t" ] || [ -L "$t" ]; then
    b="$(backup_name "$t")"
    cp -pP "$t" "$b"
    echo "    zaxira: $b"
    # symlink orqali yozilmasin (u ko'rsatgan faylni buzmaslik uchun) — avval link olib tashlanadi
    [ -L "$t" ] && rm -f "$t"
  fi
  cp -p "$SRC/$f" "$t"
  echo "    o'rnatildi: $t"
done

if [ $((diff + missing)) -eq 0 ]; then
  echo "farq yo'q"
elif [ "$apply" = 1 ]; then
  echo "o'rnatildi: $((diff + missing)) ta (farq bor: $diff, yangi: $missing), bir xil: $same"
else
  echo "jami farq: $((diff + missing)) ta (farq bor: $diff, yo'q: $missing), bir xil: $same — o'rnatish: --apply (faqat SA, foydalanuvchi \"ha\"si bilan)"
fi
