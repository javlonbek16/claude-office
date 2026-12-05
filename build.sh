#!/usr/bin/env bash
# Claude Office'ni tarqatish uchun yig'adi: faqat kerakli fayllar (source map'larsiz), npm/internet kerak emas.
# Foydalanish: ./build.sh [--commercial] <chiqish-papkasi>
#   --commercial (yoki COMMERCIAL=1): litsenziyasi tijoriy bo'lmagan paketlar (public/packs/*/pack.json license.commercial=false,
#                masalan OW personajlari) artefaktga kirmaydi — SaaS/hosted va tijoriy tarqatish uchun (ADR-0029);
#                eski sahna (public/src/scene/legacy), OW kodi va THIRD_PARTY_NOTICES dagi OW bo'limi ham.
#   CO_CHARACTER_PACK=<id>: faol personaj paketi (sukut — public/packs/index.json "active", quaternius-ubc). Shaxsiy jonli: ow.
set -euo pipefail
src="$(cd "$(dirname "$0")" && pwd)"
commercial="${COMMERCIAL:-}"
[ "${1:-}" = "--commercial" ] && { commercial=1; shift; }
out="${1:?Foydalanish: ./build.sh [--commercial] <chiqish-papkasi>}"
# Build profili qiymatlari (CO_BRAND_NAME ≤ 32 kod nuqtasi, rang, paket id...) — tools/deploy.sh bilan bir xil tekshiruv,
# bitta manbadan (tools/build-values.sh). Yaroqsiz qiymat — hech narsa o'chirilmay/yozilmay rad etiladi.
. "$src/tools/build-values.sh"
for k in "${BUILD_KEYS[@]}"; do
  why="$(build_value_ok "$k" "${!k:-}")" || { echo "build.sh: $k yaroqsiz — $why" >&2; exit 2; }
done
# rm -rf dan oldin himoya (T-11): bo'sh, "/", $HOME (yoki uning ota papkasi), manba repo, uning ota papkasi yoki
# ichidagi papka (.git, server, public...) — rad etiladi. Repo ichida faqat dist/ (va uning ichi) ruxsat.
# Yo'l symlink va ".." lar ochilib solishtiriladi (hali yo'q qismi eng yaqin mavjud ota papkadan quriladi).
# $HOME — env va os.userInfo() dan (ikkalasi ham); uy papkasi aniqlanmasa yoki node yiqilsa — rad (fail-closed).
[ -n "$out" ] || { echo "build.sh: chiqish papkasi bo'sh" >&2; exit 2; }
# Oxiridagi "/" lar olinadi: "link/" symlink tekshiruvini chetlab o'tmasin ("/" ning o'zi quyida rad etiladi)
while [ "${out%/}" != "$out" ] && [ "$out" != "/" ]; do out="${out%/}"; done
if ! bad="$(CO_OUT="$out" CO_SRC="$src" node -e '
const fs = require("fs"), os = require("os"), path = require("path");
const real = (p) => { p = path.resolve(p); const rest = [];
  for (;;) { try { return path.join(fs.realpathSync(p), ...rest); } catch { const d = path.dirname(p); if (d === p) return p; rest.unshift(path.basename(p)); p = d; } } };
let uh = ""; try { uh = os.userInfo().homedir || ""; } catch {}
const homes = [process.env.HOME || "", uh].filter(Boolean).map(real);
const o = real(process.env.CO_OUT), s = real(process.env.CO_SRC);
const within = (a, b) => a === b || a.startsWith(b + path.sep); // a — b ning ozi yoki ichida
const inSrcOk = within(o, s) && o !== s && path.relative(s, o).split(path.sep)[0] === "dist";
const bad = !homes.length || o === path.parse(o).root || within(s, o) || (within(o, s) && !inSrcOk) || homes.some((h) => within(h, o));
if (bad) { console.log(o); process.exit(1); }
')"; then
  echo "build.sh: chiqish papkasi xavfli, rad etildi: $out${bad:+ ($bad)} — ildiz, \$HOME, manba repo, uning ota yoki ichki papkasi bo'lmasin (repo ichida faqat dist/)" >&2
  exit 2
fi
# Faqat yo'q, bo'sh yoki avval build.sh yig'gan (.co-build belgisi bor) papka ustidan yoziladi (5-band).
# Fayl, symlink yoki belgisiz to'la papka — rad (ichidagilar sanab chiqilmaydi).
if [ -e "$out" ] || [ -L "$out" ]; then
  if [ -L "$out" ] || [ ! -d "$out" ]; then
    echo "build.sh: $out papka emas (fayl yoki symlink) — rad etildi. Yangi papka yo'lini bering." >&2
    exit 2
  fi
  if ! { [ -f "$out/.co-build" ] && [ ! -L "$out/.co-build" ]; }; then
    # find o'qiy olmasa ham rad (fail-closed)
    first="$(find "$out" -mindepth 1 -maxdepth 1 -print -quit)" || first="?"
    if [ -n "$first" ]; then
      echo "build.sh: $out bo'sh emas va unda .co-build belgisi yo'q — rad etildi. Yangi yoki bo'sh papka bering;" \
        "bu eski build ekaniga ishonchingiz komil bo'lsa, uni o'zingiz o'chirib qayta yurgizing." >&2
      exit 2
    fi
  fi
fi
rm -rf -- "$out"
mkdir -p "$out/node_modules/@xterm/xterm/lib" "$out/node_modules/@xterm/xterm/css"
# Belgi darhol: build yarmida yiqilsa ham shu papkaga qayta build qilish mumkin
echo "claude-office build.sh chiqishi (qayta build bu papkani to'liq almashtiradi)" >"$out/.co-build"
cp "$src/server.js" "$src/package.json" "$src/THIRD_PARTY_NOTICES" "$out/"
cp -r "$src/server" "$out/server"
cp -r "$src/public" "$out/public"
# Paketlar: manifest tekshiruvi, faol personaj paketi, tijoriy build'da notijoriy paketlar olib tashlanadi
packs_args=()
[ -n "$commercial" ] && [ "$commercial" != 0 ] && packs_args+=(--commercial)
[ -n "${CO_CHARACTER_PACK:-}" ] && packs_args+=(--active "$CO_CHARACTER_PACK")
node "$src/tools/packs-filter.mjs" "$out/public" ${packs_args[@]+"${packs_args[@]}"}
# Tijoriy build: eski sahna (rollback; ichida kompaniya nomi bor — decisions.md 2026-12-05, ADR-0016 istisnosi yopiladi) va
# notijoriy OW paketi kodi kirmaydi, THIRD_PARTY_NOTICES dan OW bo'limi olinadi. Shaxsiy build'da hammasi qoladi.
# Sahna ularni dinamik import qiladi (scene/index.js, new.js): yo'qligida yangi sahna/UBC ishlaydi, fallback — xato ekrani.
if [ -n "$commercial" ] && [ "$commercial" != 0 ]; then
  rm -rf "$out/public/src/scene/legacy" "$out/public/src/scene/characters/humans-ow.js" "$out/public/src/scene/characters/ow-roles.js"
  node "$src/tools/notices-filter.mjs" "$out/THIRD_PARTY_NOTICES"
fi
# Dev sahifalar tarqatilmaydi (ichida lokal yo'llar bor, mehmon ko'ra oladi)
rm -rf "$out/public/ui-dev.html" "$out/public/ui-dev-permit.html" "$out/public/src/ui3/dev"
# npm workspace manifesti (@co/public) ham — public/ statik xizmat qilinadi, /package.json ochilib qolmasin.
# node_modules/@co/* (workspace symlinklari) build'ga olinmaydi: server/ va public/ to'g'ridan-to'g'ri ko'chiriladi.
rm -f "$out/public/package.json"
# Devordagi brend belgisi (white-label): sukut bo'sh (tijoriy build'da kompaniya nomi yo'q). Shaxsiy jonli, masalan:
#   CO_BRAND_NAME="ISHONCH IT" [CO_BRAND_ACCENT=#F0916B] [CO_BRAND_LOGO=config/logo.png] ./build.sh <papka>
if [ -n "${CO_BRAND_NAME:-}${CO_BRAND_LOGO:-}" ]; then
  CO_OUT="$out" node -e 'const e = process.env; require("fs").writeFileSync(e.CO_OUT + "/public/config/brand.json",
    JSON.stringify({ name: e.CO_BRAND_NAME || "", accent: e.CO_BRAND_ACCENT || "", logo: e.CO_BRAND_LOGO || "" }, null, 2) + "\n")'
fi
cp -r "$src/node_modules/ws" "$out/node_modules/ws"
x="$src/node_modules/@xterm/xterm"
cp "$x/package.json" "$x/LICENSE" "$out/node_modules/@xterm/xterm/"
cp "$x/lib/xterm.js" "$out/node_modules/@xterm/xterm/lib/"
cp "$x/css/xterm.css" "$out/node_modules/@xterm/xterm/css/"
t="$src/node_modules/three"
# three.js fayllari ro'yxati bitta manbadan — server/config.js THREE_FILES (server shu ro'yxat bo'yicha xizmat qiladi)
three_files="$(cd "$src" && OFFICE_GUEST= node -e 'for (const f of Object.values(require("./server/config.js").THREE_FILES)) console.log(f)')"
[ -n "$three_files" ] || { echo "THREE_FILES ro'yxati bo'sh" >&2; exit 1; }
for f in $three_files; do
  mkdir -p "$out/node_modules/three/$(dirname "$f")"
  cp "$t/$f" "$out/node_modules/three/$f"
done
cp "$t/package.json" "$t/LICENSE" "$out/node_modules/three/"
# Tekshiruv: server whitelist'idagi har bir fayl natijada bo'lsin
missing=0
for f in $three_files; do [ -f "$out/node_modules/three/$f" ] || { echo "yo'q: node_modules/three/$f" >&2; missing=1; }; done
for f in node_modules/@xterm/xterm/lib/xterm.js node_modules/@xterm/xterm/css/xterm.css server.js server/index.js server/login.html server/owner.html public/index.html; do
  [ -f "$out/$f" ] || { echo "yo'q: $f" >&2; missing=1; }
done
[ "$missing" = 0 ] || { echo "Build to'liq emas" >&2; exit 1; }
echo "Yig'ildi: $out ($(du -sh "$out" | cut -f1))"
