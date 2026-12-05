# shellcheck shell=bash
# Build profili kalitlari va qiymat tekshiruvi — bitta manba: tools/deploy.sh (build.env + muhit) va build.sh (muhit) source qiladi.
# Faqat funksiya/o'zgaruvchi e'lon qiladi, hech narsa ishga tushirmaydi.
BUILD_KEYS=(CO_BRAND_NAME CO_BRAND_ACCENT CO_BRAND_LOGO CO_CHARACTER_PACK)

# UTF-8 kod nuqtalari soni, locale'ga bog'liq emas (C locale'da ${#v} baytni sanardi): davom baytlari (0x80–0xBF) tashlanadi.
# brand.js dagi Array.from(name).length bilan bir xil ta'rif.
cp_len() { local LC_ALL=C s="$1"; s="${s//[$'\x80'-$'\xbf']/}"; printf '%s' "${#s}"; }
# Yaroqli UTF-8 (RFC 3629: ortiqcha uzun shakl, surrogat, > U+10FFFF yo'q) — aks holda cp_len yolg'iz davom baytlarini sanamay qolardi.
utf8_ok() {
  local LC_ALL=C t=$'[\x80-\xbf]'
  local re=$'^([\x01-\x7f]|[\xc2-\xdf]'"$t"$'|\xe0[\xa0-\xbf]'"$t"$'|[\xe1-\xec\xee\xef]'"$t$t"$'|\xed[\x80-\x9f]'"$t"$'|\xf0[\x90-\xbf]'"$t$t"$'|[\xf1-\xf3]'"$t$t$t"$'|\xf4[\x80-\x8f]'"$t$t"')*$'
  [[ "$1" =~ $re ]]
}

build_value_ok() {
  local k="$1" v="$2"
  [ -n "$v" ] || return 0
  case "$v" in *[[:cntrl:]]*) echo "boshqaruv belgisi bor"; return 1 ;; esac
  case "$k" in
    # domain/pack.js ID bilan bir xil (build.sh → tools/packs-filter.mjs --active paket borligini o'zi tekshiradi)
    CO_CHARACTER_PACK) [[ "$v" =~ ^[a-z0-9][a-z0-9-]{1,40}$ ]] || { echo "paket id [a-z0-9-] emas"; return 1; } ;;
    CO_BRAND_ACCENT) [[ "$v" =~ ^#([0-9A-Fa-f]{3}|[0-9A-Fa-f]{6})$ ]] || { echo "rang #rgb yoki #rrggbb emas"; return 1; } ;;
    # public/src/scene/world/brand.js NAME_MAX bilan bir xil, kod nuqtalarida (test/deploy/build-profile.test.js tekshiradi)
    CO_BRAND_NAME) utf8_ok "$v" || { echo "yaroqli UTF-8 emas"; return 1; }
      [ "$(cp_len "$v")" -le 32 ] || { echo "32 belgidan uzun"; return 1; } ;;
    CO_BRAND_LOGO) [ "${#v}" -le 1024 ] || { echo "1024 belgidan uzun"; return 1; } ;;
  esac
}
