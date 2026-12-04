#!/usr/bin/env bash
# Jonli nusxani yangilash — docs/deploy-checklist.md ning skript ko'rinishi.
#
# Tekshiruv natijasi (2026-12-03, faqat o'qib):
#   - systemd user unit YO'Q (`systemctl --user list-units/list-unit-files` da office/cpanel bo'yicha faqat
#     cpanel-nap.timer/service bor, u ofis serveriga aloqasiz).
#   - Jonli server ~/.local/bin/cpanel-office orqali ishga tushadi:
#       OFFICE_PORT=7788 setsid nohup node ~/.local/share/claude-office/server.js >>~/.cache/claude-office.log 2>&1 </dev/null &
#     pid fayli: ~/.cache/claude-office-7788.pid ($!, ya'ni node'ning o'zi), keyin disown.
#     Jarayon: `node /home/.../claude-office/server.js` (PPID — systemd --user, o'z sessiyasi/guruhi).
#   - `cpanel-office restart` = `stop` (pid fayldagi jarayonga kill) + /health o'chguncha 5 s kutish + `start`.
#     DIQQAT: pid fayli yo'q/eskirgan bo'lsa `stop` hech narsani to'xtatmaydi, `start` esa /health javob
#     berayotganini ko'rib hech narsa qilmaydi — restart "muvaffaqiyatli" ko'rinadi, lekin eski jarayon qoladi.
#     Shuning uchun skript restartdan oldin 7788 ni tinglayotgan pid pid fayldagisi bilan bir xilligini,
#     restartdan keyin esa pid o'zgarganini tekshiradi.
#   - `cpanel-office status` — faqat /health ("Ishlayapti: <url>" / "Ishlamayapti").
#   - Log: ~/.cache/claude-office.log (mehmon: ~/.cache/claude-office-guest.log, pid: claude-office-guest.pid).
#   - Mehmon serveri (7799, Funnel /office) ham shu papkadan ishlaydi. `cpanel-office guest status` faqat o'qimaydi:
#     mehmon serveri yo'q bo'lsa Funnel'ni o'chiradi. Shuning uchun skript uni chaqirmaydi — mehmonni o'zi
#     (ss + /proc, cpanel-office'dagi gours() kabi) faqat o'qib aniqlaydi va oxirida eslatma chiqaradi.
#     --with-guest: ishlayotgan mehmonni ulashish fayli (claude-office-guest.json) bo'yicha `guest start` bilan
#     qayta ishga tushiradi (guest start Funnel'ni ham qayta yoqadi); ishlamayotganini hech qachon ishga tushirmaydi.
#   - Jonli papkada build.sh chiqarmaydigan fayllar: eski public/humans.js, public/office3d.js, public/office.js
#     (eski klient kodi). Foydalanuvchi ma'lumotlari papkada emas (checklist). Qaror: ular yangi nusxaga
#     ko'chirilmaydi (build — yagona manba), zaxirada qoladi; skript har safar ro'yxatini ko'rsatadi.
#
# Zaxira/almashtirish checklist §3 dagidek: staging → <live>.new-TS (cp -a, shu fayl tizimida), keyin
# live → <live>.bak-TS va .new-TS → live (ikkalasi rename). Zaxira — asl papkaning o'zi (rename), alohida nusxa emas.
#
# Foydalanish: tools/deploy.sh --help
set -euo pipefail

SRC="$(cd "$(dirname "$0")/.." && pwd)"
# DEPLOY_* — faqat test/deploy (soxta jonli nusxa) uchun; berilmasa qiymatlar avvalgidek.
# cpanel-office o'z yo'llarini o'zi hisoblaydi, shuning uchun DEPLOY_* yo'l/port berilsa DEPLOY_CPANEL_OFFICE ham shart.
LIVE="${DEPLOY_LIVE_DIR:-${CLAUDE_OFFICE_HOME:-$HOME/.local/share/claude-office}}"
LIVE_PORT="${DEPLOY_LIVE_PORT:-${OFFICE_PORT:-7788}}"
GUEST_PORT="${DEPLOY_GUEST_PORT:-${OFFICE_GUEST_PORT:-7799}}"
CACHE="${DEPLOY_CACHE_DIR:-${XDG_CACHE_HOME:-$HOME/.cache}}"
# Jonli loglar (restartdan keyingi qatorlar tekshiriladi): stdout/stderr — "Error" (eski relizlar, stack trace),
# serverning JSON logi (o'zi aylantiradi) — "level":"error". Yo'q fayl jim o'tkaziladi (eski reliz / rollback).
LOG="${DEPLOY_LIVE_LOG:-$CACHE/claude-office.log}"
SERVER_LOG="${DEPLOY_LIVE_SERVER_LOG:-$CACHE/claude-office.server.log}"
PIDF="$CACHE/claude-office-$LIVE_PORT.pid"
GUEST_PIDF="$CACHE/claude-office-guest.pid"
GUEST_SHAREF="$CACHE/claude-office-guest.json"
CPANEL="${DEPLOY_CPANEL_OFFICE:-$(command -v cpanel-office || echo "$HOME/.local/bin/cpanel-office")}"
SANDBOX="$SRC/tools/qa/sandbox.sh"
SMOKE_PORT="${DEPLOY_SMOKE_PORT:-}"
# Jonli serverning egasi tokeni fayli (cpanel-office bilan bir xil yo'l); faqat o'qiladi, hech qachon chiqarilmaydi
LIVE_TOKEN_FILE="${DEPLOY_LIVE_TOKEN_FILE:-${OFFICE_OWNER_TOKEN_FILE:-${XDG_CONFIG_HOME:-$HOME/.config}/cpanel/office-owner.token}}"
MAX_LOAD="${DEPLOY_MAX_LOAD:-14}"
# Jonli build profili (docs/ops.md): build.sh ga env orqali beriladigan oq ro'yxatdagi kalitlar; fayl source qilinmaydi
BUILD_ENV="${DEPLOY_BUILD_ENV:-${XDG_CONFIG_HOME:-$HOME/.config}/claude-office/build.env}"
BUILD_KEYS=(CO_BRAND_NAME CO_BRAND_ACCENT CO_BRAND_LOGO CO_CHARACTER_PACK)
BUILD_PROFILE=()
TS="$(date +%Y%m%d-%H%M%S)"

APPLY=0 YES=0 WITH_SMOKE=0 WITH_GUEST=0 ACTION=deploy ROLLBACK_DIR=""
# Mehmon serveri (guest_detect): ishlayaptimi, eski pid, guest start argumentlari, qayta ishga tushirib bo'lmasa — sabab
GUEST_WAS=0 GUEST_PID="" GUEST_ARGS=() GUEST_SHARE_OK=0 GUEST_SKIP="" GUEST_FAIL=0
PREFLIGHT_BAD=0
STAGE_PARENT="" STAGE="" SMOKE_PID="" SANDBOX_STARTED=0
# --ref: ref git archive bilan /tmp ga eksport qilinadi, build/testlar o'sha daraxtdan (ishchi daraxtga tegilmaydi)
REF="" COMMIT="HEAD" BUILD_SRC="$SRC" EXPORT_PARENT=""

usage() {
  cat <<EOF
Claude Office jonli nusxasini yangilash ($LIVE, port $LIVE_PORT).

  tools/deploy.sh                      DRY-RUN: faqat o'qiydigan tekshiruvlar, qolgan buyruqlar faqat chiqariladi
  tools/deploy.sh --dry-run --with-smoke
                                       DRY-RUN + staging build (/tmp) va staging smoke (7803..7809 dagi bo'sh port, QA sandbox)
  tools/deploy.sh --apply [--yes]      haqiqiy yangilash ("ha" tasdig'i so'raladi; --yes bilan so'ralmaydi)
  tools/deploy.sh --ref <git-ref> ...  ishchi daraxt/HEAD o'rniga berilgan ref (tag, commit, branch) chiqariladi:
                                       git archive → /tmp, node_modules — $SRC/node_modules ga symlink
                                       (teg lock'idagi runtime paket versiyalari o'rnatilganidan farq qilsa —
                                       xato, tools/lockcheck.cjs), build va testlar
                                       ref'ning o'z build.sh va test/server i bilan. Masalan:
                                       tools/deploy.sh --ref reliz-a --dry-run --with-smoke
  tools/deploy.sh --rollback [<zaxira>] [--apply [--yes]]
                                       zaxirani (berilmasa — oxirgi $LIVE.bak-*) qaytarish va restart
  ... --with-guest                     mehmon serveri ishlayotgan bo'lsa, jonli tekshiruvdan (yoki rollback'dan) keyin
                                       uni $GUEST_SHAREF dagi ofislar va --show-branch bilan
                                       "cpanel-office guest start" orqali qayta ishga tushirib tekshiradi
                                       (yangi pid, faqat 127.0.0.1, GET / → 200, /health); ishlamayotgan bo'lsa — tegilmaydi

Qadamlar: preflight (--ref eksporti; --ref siz: git toza, main; depcheck — o'rnatilgan node_modules versiyalari =
package-lock.json; testlar, load < $MAX_LOAD) → staging build → buildcheck (tools/buildcheck.cjs, joriy repodan; lock —
build manbasidagi package-lock.json) → staging smoke → cpanel-office stop (eski pid chiqmasa — to'xtaydi,
almashtirishsiz) → zaxira + almashtirish (ikkita rename, soniyadan kam; nusxa stop'dan oldin olingan) → cpanel-office start → $LIVE_PORT da tekshiruv → xato bo'lsa avtomatik rollback.
--ref berilmasa ishchi daraxt (HEAD) ishlatiladi — ogohlantirish chiqadi.
/tmp dagi eksport va staging papkalari chiqishda (har qanday rejimda) o'chiriladi.
--with-guest siz mehmon serveri/Funnel'ga tegilmaydi: ishlayotgan bo'lsa oxirida "cpanel-office guest start" eslatiladi.

Muhit: DEPLOY_SMOKE_PORT (7803..7809, standart — birinchi bo'sh), CLAUDE_OFFICE_HOME, OFFICE_PORT, OFFICE_GUEST_PORT.
Build profili: $BUILD_ENV (bo'lsa; source qilinmaydi) — faqat ${BUILD_KEYS[*]};
muhitda berilgan (bo'sh bo'lsa ham) kalit fayldagidan ustun. Profil preflight va dry-run'da ko'rsatiladi.
Egasi tokeni: staging smoke WS'ga sandbox HOME'dagi, jonli tekshiruv — $LIVE_TOKEN_FILE dan X-Office-Token yuboradi
(fayl bo'lsa; token chiqarilmaydi). Smoke serveriga OFFICE_OWNER_TOKEN va OFFICE_OWNER_TOKEN_FILE uzatilmaydi.
Faqat testlar uchun (test/deploy): DEPLOY_LIVE_DIR, DEPLOY_LIVE_PORT, DEPLOY_GUEST_PORT, DEPLOY_CACHE_DIR,
DEPLOY_CPANEL_OFFICE, DEPLOY_MAX_LOAD, DEPLOY_LIVE_LOG, DEPLOY_LIVE_SERVER_LOG, DEPLOY_LIVE_TOKEN_FILE, DEPLOY_BUILD_ENV.
tools/deploy.sh --print-config — hisoblangan yo'llar va portlar.
EOF
}

say() { printf '%s\n' "$*"; }
step() { printf '\n== %s\n' "$*"; }
warn() { printf 'OGOHLANTIRISH: %s\n' "$*" >&2; }
die() { printf 'XATO: %s\n' "$*" >&2; exit 1; }
q() { local s; s="$(printf '%q ' "$@")"; printf '%s' "${s% }"; }

# O'zgartiruvchi buyruq: dry-run da faqat chiqariladi
run() {
  if [ "$APPLY" = 1 ]; then say "+ $(q "$@")"; "$@"; else say "[dry-run] $(q "$@")"; fi
}

# Preflight xatosi: --apply da to'xtatadi, dry-run da ogohlantirib davom etadi
bad() {
  if [ "$APPLY" = 1 ]; then die "$*"; fi
  warn "$* (--apply rejimida shu yerda to'xtardi)"
  PREFLIGHT_BAD=1
}

while [ $# -gt 0 ]; do
  case "$1" in
    -h|--help) usage; exit 0 ;;
    --print-config) ACTION=print-config ;;
    --dry-run) APPLY=0 ;;
    --apply) APPLY=1 ;;
    -y|--yes) YES=1 ;;
    --with-smoke) WITH_SMOKE=1 ;;
    --with-guest) WITH_GUEST=1 ;;
    --ref)
      [ $# -gt 1 ] && [ -n "$2" ] && [ "${2#-}" = "$2" ] || { usage >&2; die "--ref uchun git ref kerak"; }
      REF="$2"; shift ;;
    --rollback)
      ACTION=rollback
      if [ $# -gt 1 ] && [ "${2#-}" = "$2" ]; then ROLLBACK_DIR="$2"; shift; fi ;;
    *) usage >&2; die "noma'lum argument: $1" ;;
  esac
  shift
done
[ -z "$REF" ] || [ "$ACTION" = deploy ] || die "--ref faqat yangilash uchun (--rollback bilan emas)"

if [ "$ACTION" = print-config ]; then
  printf '%s=%s\n' SRC "$SRC" LIVE "$LIVE" LIVE_PORT "$LIVE_PORT" GUEST_PORT "$GUEST_PORT" CACHE "$CACHE" LOG "$LOG" SERVER_LOG "$SERVER_LOG" \
    PIDF "$PIDF" GUEST_PIDF "$GUEST_PIDF" GUEST_SHAREF "$GUEST_SHAREF" CPANEL "$CPANEL" SANDBOX "$SANDBOX" MAX_LOAD "$MAX_LOAD" \
    LIVE_TOKEN_FILE "$LIVE_TOKEN_FILE" BUILD_ENV "$BUILD_ENV"
  exit 0
fi
# DEPLOY_* yo'l/port berilib, cpanel-office berilmasa — haqiqiy cpanel-office boshqa (jonli) nusxani restart qilardi
if [ -n "${DEPLOY_LIVE_DIR:-}${DEPLOY_LIVE_PORT:-}${DEPLOY_GUEST_PORT:-}${DEPLOY_CACHE_DIR:-}" ] && [ -z "${DEPLOY_CPANEL_OFFICE:-}" ]; then
  die "DEPLOY_LIVE_DIR/DEPLOY_LIVE_PORT/DEPLOY_GUEST_PORT/DEPLOY_CACHE_DIR bilan DEPLOY_CPANEL_OFFICE ham bering"
fi

# Smoke porti: DEPLOY_SMOKE_PORT yoki 7803..7809 dagi birinchi bo'sh port (7788/7799 hech qachon)
if [ -z "$SMOKE_PORT" ]; then
  for p in 7803 7804 7805 7806 7807 7808 7809; do
    if ! ss -ltnH "sport = :$p" 2>/dev/null | grep -q .; then SMOKE_PORT="$p"; break; fi
  done
  [ -n "$SMOKE_PORT" ] || die "7803..7809 da bo'sh port yo'q"
fi
case "$SMOKE_PORT" in 780[3-9]) ;; *) die "smoke porti 7803..7809 oralig'ida bo'lsin (berilgan: $SMOKE_PORT)" ;; esac
[ "$SMOKE_PORT" != "$LIVE_PORT" ] && [ "$SMOKE_PORT" != "$GUEST_PORT" ] || die "smoke porti jonli/mehmon porti bilan bir xil"

cleanup() {
  local rc=$?
  if [ -n "$SMOKE_PID" ]; then stop_smoke || true; fi
  if [ "$SANDBOX_STARTED" = 1 ]; then "$SANDBOX" down >/dev/null 2>&1 || warn "sandbox o'chirilmadi: $SANDBOX down"; fi
  if [ -n "$STAGE_PARENT" ] && [ -d "$STAGE_PARENT" ]; then rm -rf "$STAGE_PARENT"; fi
  if [ -n "$EXPORT_PARENT" ] && [ -d "$EXPORT_PARENT" ]; then rm -rf "$EXPORT_PARENT"; fi
  exit "$rc"
}
trap cleanup EXIT
trap 'exit 130' INT TERM

# --- yordamchilar ---------------------------------------------------------------

http_code() { curl -s -o /dev/null -w '%{http_code}' --max-time 5 "$@" || true; }

# WS hello (egasi serveri): $1 — ws moduli, $2 — URL, $3 — token fayli. Fayl bo'lsa X-Office-Token bilan (tokenni node
# o'zi fayldan o'qiydi — argument, ps va logga tushmaydi); fayl yo'q bo'lsa (egasi tokenidan oldingi ref) — sarlavhasiz.
# Chiqish: hello JSON
ws_hello() {
  node -e '
    const WebSocket = require(process.argv[1]);
    const headers = {};
    try { headers["X-Office-Token"] = require("fs").readFileSync(process.argv[3], "utf8").trim(); }
    catch (e) { if (e.code !== "ENOENT") { console.error(`token fayli o'"'"'qilmadi: ${e.code || e.message}`); process.exit(1); } }
    const ws = new WebSocket(process.argv[2], { headers });
    const t = setTimeout(() => { console.error("hello kelmadi (5 s)"); process.exit(1); }, 5000);
    ws.on("message", (d) => {
      let m; try { m = JSON.parse(d); } catch { return; }
      if (m.t === "hello") { clearTimeout(t); console.log(JSON.stringify(m)); ws.terminate(); process.exit(m.guest ? 1 : 0); }
    });
    ws.on("error", (e) => {
      if (/\b403\b/.test(e.message)) console.error(headers["X-Office-Token"]
        ? "403: token mos kelmadi (" + process.argv[3] + " eskirganmi?)"
        : "403: token fayli topilmadi (" + process.argv[3] + ") — server egasi tokenini talab qilyapti");
      else console.error(e.message);
      process.exit(1);
    });
  ' "$1" "$2" "$3"
}
tok_label() { if [ -f "$1" ]; then echo "X-Office-Token"; else echo "tokensiz"; fi; }

# Portni tinglayotgan pid(lar)
listen_pids() { ss -ltnpH "sport = :$1" 2>/dev/null | grep -o 'pid=[0-9]*' | cut -d= -f2 | sort -u | paste -sd' ' || true; }

# Mehmon serveri ishlayaptimi — faqat o'qib (cpanel-office gours() bilan bir xil mezon)
guest_running() {
  local pids p
  pids="$(listen_pids "$GUEST_PORT")"
  [ -n "$pids" ] || return 1
  for p in $pids; do
    tr '\0' ' ' <"/proc/$p/cmdline" 2>/dev/null | grep -qF "$LIVE/server.js" || return 1
    tr '\0' '\n' <"/proc/$p/environ" 2>/dev/null | grep -qx 'OFFICE_GUEST=1' || return 1
  done
}

guest_reminder() {
  [ "$WITH_GUEST" = 0 ] || return 0
  if guest_running; then
    say "ESLATMA: mehmon serveri ($GUEST_PORT) ishlayapti va eski kod bilan qoldi — qayta ishga tushiring: cpanel-office guest start"
    say "  yoki keyingi safar --with-guest bering — skript uni o'sha ulashish bilan qayta ishga tushiradi: $(guest_manual)"
  fi
}

# guest start buyrug'i (OFFICE_GUEST_LAN olib tashlanadi — mehmon faqat 127.0.0.1 da)
guest_cmd() { q env -u OFFICE_GUEST_LAN "$CPANEL" guest start ${GUEST_ARGS[@]+"${GUEST_ARGS[@]}"}; }
guest_manual() {
  if [ "$GUEST_SHARE_OK" = 1 ]; then q "$CPANEL" guest start ${GUEST_ARGS[@]+"${GUEST_ARGS[@]}"}
  else printf '%s guest start <cp-ofis>… [--show-branch]' "$(q "$CPANEL")"; fi
}

# Mehmon serveri holati — faqat o'qib (guest status chaqirilmaydi: u Funnel'ni o'chirishi mumkin):
# guest_running + pid fayl (guest start eski jarayonni shu bo'yicha to'xtatadi) + ulashish fayli (node bilan)
guest_detect() {
  GUEST_WAS=0 GUEST_PID="" GUEST_ARGS=() GUEST_SHARE_OK=0 GUEST_SKIP=""
  local lp fp out a offices="" branch=false
  lp="$(listen_pids "$GUEST_PORT")"
  fp="$(cat "$GUEST_PIDF" 2>/dev/null || true)"
  if ! guest_running; then
    say "Mehmon serveri ($GUEST_PORT): ishlamayapti${lp:+ (portda boshqa jarayon: $lp)}"
    return 0
  fi
  GUEST_WAS=1
  if [ -n "$fp" ] && kill -0 "$fp" 2>/dev/null && [ "$lp" = "$fp" ]; then
    GUEST_PID="$fp"
    say "Mehmon serveri ($GUEST_PORT): ishlayapti, pid $fp, $(ss -ltnH "sport = :$GUEST_PORT" | awk '{print $4}' | sort -u | paste -sd' ')"
  else
    GUEST_SKIP="$GUEST_PORT dagi mehmon jarayoni ($lp) pid fayldagi (${fp:-mavjud emas}) emas — guest start uni to'xtata olmaydi"
    say "Mehmon serveri ($GUEST_PORT): ishlayapti, pid $lp; $GUEST_SKIP"
  fi
  # Ulashish fayli: {enabled, port, offices, showBranch, since} → guest start argumentlari (har qatorda bittadan).
  # OFFICE_PROTECTED (vergul bilan, standart bo'sh) dagi ofislar ham yaroqsiz (guest start ularni o'zi ham rad etadi)
  if out="$(node -e '
    const bad = (m) => { console.error(m); process.exit(1); };
    let j;
    try { j = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")); }
    catch (e) { bad(e.code === "ENOENT" ? "fayl yo'"'"'q" : "o'"'"'qilmadi: " + e.message); }
    if (!j || j.enabled !== true) bad("enabled true emas");
    if (String(j.port) !== process.argv[2]) bad(`port ${j.port}, kutilgan ${process.argv[2]}`);
    if (!Array.isArray(j.offices)) bad("offices massiv emas");
    const prot = String(process.env.OFFICE_PROTECTED || "").split(",").map((s) => s.trim()).filter(Boolean);
    for (const o of j.offices)
      if (typeof o !== "string" || !/^cp-[A-Za-z0-9._-]+$/.test(o) || prot.includes(o)) bad(`noto'"'"'g'"'"'ri ofis: ${o}`);
    if (typeof j.showBranch !== "boolean") bad("showBranch boolean emas");
    for (const o of j.offices) console.log(o);
    if (j.showBranch) console.log("--show-branch");
  ' "$GUEST_SHAREF" "$GUEST_PORT" 2>&1)"; then
    while IFS= read -r a; do
      [ -n "$a" ] || continue
      GUEST_ARGS+=("$a")
      if [ "$a" = --show-branch ]; then branch=true; else offices="${offices:+$offices }$a"; fi
    done <<<"$out"
    GUEST_SHARE_OK=1
    say "  ulashish fayli ($GUEST_SHAREF): ofislar: ${offices:-hech biri (0 ofis)}; showBranch: $branch"
  else
    GUEST_SKIP="${GUEST_SKIP:+$GUEST_SKIP; }ulashish fayli ($GUEST_SHAREF) yaroqsiz: $(printf '%s' "$out" | tail -1)"
    say "  ulashish fayli: yaroqsiz — $(printf '%s' "$out" | tail -1)"
  fi
  if [ "$WITH_GUEST" = 0 ]; then say "  --with-guest berilmagan — mehmonga tegilmaydi, oxirida eslatiladi"
  elif [ -n "$GUEST_SKIP" ]; then warn "--with-guest: mehmon qayta ishga tushirilmaydi — $GUEST_SKIP"
  else say "  --with-guest: jonli tekshiruvdan keyin qayta ishga tushiriladi: $(guest_cmd)"; fi
}

confirm() {
  [ "$APPLY" = 1 ] || return 0
  [ "$YES" = 1 ] && return 0
  [ -t 0 ] || die "tasdiq kerak: terminal yo'q, --yes bering"
  local ans
  read -r -p "$1 Davom etish uchun 'ha' deb yozing: " ans
  [ "$ans" = ha ] || die "bekor qilindi"
}

# Jonli serverni tekshirish (retry bilan). Xato bo'lsa 1 qaytaradi (die emas — rollback uchun)
live_health() {
  local base="http://127.0.0.1:$LIVE_PORT" i ok=0 code
  for i in $(seq 1 40); do
    if [ "$(curl -s --max-time 2 "$base/health" 2>/dev/null || true)" = ok ]; then ok=1; break; fi
    sleep 0.5
  done
  [ "$ok" = 1 ] || { warn "$base/health javob bermadi (20 s)"; return 1; }
  say "  /health → ok"
  code="$(http_code "$base/")"; say "  GET / → $code"; [ "$code" = 200 ] || return 1
  [ "${1:-}" = full ] || return 0
  # Host-guard (checklist §5)
  code="$(http_code -H "Host: evil.test:$LIVE_PORT" "$base/")"; say "  Host: evil.test → $code"; [ "$code" = 403 ] || return 1
  code="$(http_code -H 'X-Forwarded-For: 1.2.3.4' "$base/")"; say "  X-Forwarded-For → $code"; [ "$code" = 403 ] || return 1
  code="$(http_code -H 'Tailscale-Funnel-Request: ?1' "$base/")"; say "  Tailscale-Funnel-Request → $code"; [ "$code" = 403 ] || return 1
  live_ws
}

# WS hello: haqiqiy HOME'dagi egasi tokeni bilan (fayl faqat o'qiladi; egasi tokenisiz eski reliz sarlavhani e'tiborsiz qoldiradi)
live_ws() {
  local hello
  hello="$(ws_hello "$LIVE/node_modules/ws" "ws://127.0.0.1:$LIVE_PORT/" "$LIVE_TOKEN_FILE")" || { warn "WS hello olinmadi"; return 1; }
  say "  WS ($(tok_label "$LIVE_TOKEN_FILE")) → $hello"
}

wait_down() {
  local i
  for i in $(seq 1 20); do curl -fs --max-time 1 "http://127.0.0.1:$LIVE_PORT/health" >/dev/null 2>&1 || return 0; sleep 0.25; done
  return 1
}

# Log belgisi: "inode hajm" (fayl yo'q — bo'sh)
log_mark() { stat -c '%i %s' "$1" 2>/dev/null || true; }
# Belgidan ($2) keyin yozilgan, $3 (awk ERE) ga mos qatorlar (ko'pi bilan 5). Fayl yo'q — hech narsa. Fayl aylantirilgan
# bo'lsa (boshqa inode yoki kichraygan) — yangi fayl boshidan. awk kirishni oxirigacha o'qiydi: `| grep -q` pipefail
# bilan xatoni yo'qotardi (grep birinchi moslikda chiqadi → 64 KiB dan ko'p qolgan bo'lsa tail SIGPIPE, 141)
log_errors() {
  local f="$1" mark="$2" cur from=0
  [ -f "$f" ] || return 0
  cur="$(log_mark "$f")"
  if [ -n "$mark" ] && [ "${cur%% *}" = "${mark%% *}" ] && [ "${cur##* }" -ge "${mark##* }" ]; then from="${mark##* }"; fi
  tail -c +"$((from + 1))" "$f" 2>/dev/null | awk -v re="$3" '$0 ~ re && n < 5 { print; n++ }' || true
}

latest_backup() { ls -1d "$LIVE".bak-* 2>/dev/null | sort | tail -1 || true; }

# --ref ni /tmp ga eksport qilish: git archive (worktree emas, ishchi daraxtga tegilmaydi), node_modules — symlink
export_ref() {
  COMMIT="$(git -C "$SRC" rev-parse -q --verify "$REF^{commit}")" || die "ref topilmadi: $REF"
  say "Ref: $REF → $(git -C "$SRC" rev-parse --short "$COMMIT") ($(git -C "$SRC" log -1 --format=%s "$COMMIT"))"
  local nm
  nm="$(readlink -f "$SRC/node_modules" 2>/dev/null || true)"
  [ -n "$nm" ] && [ -d "$nm" ] || die "node_modules topilmadi: $SRC/node_modules"
  EXPORT_PARENT="$(mktemp -d "/tmp/co-ref-$TS.XXXXXX")"
  BUILD_SRC="$EXPORT_PARENT/src"
  mkdir "$BUILD_SRC"
  git -C "$SRC" archive "$COMMIT" | tar -x -C "$BUILD_SRC"
  say "Eksport: $BUILD_SRC"
  # Bog'liqliklar mos bo'lsin — aks holda symlink qilingan node_modules ref'ga mos kelmaydi. Semantik tekshiruv (F-3):
  # teg lock'idagi runtime paketlar (nom → versiya) = $SRC/node_modules; package.json/lock bayt-ma-bayt solishtirilmaydi,
  # shuning uchun workspace'siz eski teglar (reliz-f.1 va oldingi) versiyalar bir xil bo'lsa chiqariladi; @co/* e'tiborsiz
  say "Bog'liqliklar (teg lock'i ↔ o'rnatilgan): node tools/lockcheck.cjs"
  node "$SRC/tools/lockcheck.cjs" "$BUILD_SRC/package-lock.json" "$SRC" | sed 's/^/  /' \
    || die "$REF runtime bog'liqliklari $SRC/node_modules ga mos emas — bu tegga --rollback (zaxira) bilan qayting"
  [ ! -e "$BUILD_SRC/node_modules" ] || die "eksportda node_modules bor: $BUILD_SRC/node_modules"
  # Diqqat: node_modules/@co/* (workspace symlinklari, nisbiy ../../server va h.k.) $nm ichida yechiladi, ya'ni
  # eksportga emas, $SRC ishchi daraxtiga olib boradi. Shuning uchun build/buildcheck/testlar kodni hech qachon
  # node_modules/@co orqali o'qimaydi: build.sh server/ va public/ ni $BUILD_SRC dan to'g'ridan-to'g'ri ko'chiradi.
  ln -s "$nm" "$BUILD_SRC/node_modules"
  say "runtime bog'liqliklar mos; node_modules → $nm"
}

# Jonli build profili: $BUILD_ENV qatorma-qator o'qiladi (source/eval yo'q), xato bo'lsa — har rejimda to'xtaydi (fail-closed).
# Qator: bo'sh, # izoh (oldida bo'sh joy bo'lishi mumkin) yoki KALIT=QIYMAT (KALIT — BUILD_KEYS dan, oldida bo'sh joy/export yo'q,
# har kalit bir marta). Qiymat aynan matn: $VAR, $(...), `...`, \ ochilmaydi, qator ichidagi # izoh emas; bir juft tashqi
# qo'shtirnoq ("..." yoki '...') olib tashlanadi, qo'shtirnoq bilan boshlanib shunday tugamasa — xato (ichidagilari — matn).
# Boshqaruv belgilari (CR, tab, NUL) — xato.
# Ustunlik: muhitda o'rnatilgan kalit (${K+x}, bo'sh bo'lsa ham — bo'sh = sukut) fayldagidan ustun. Natija — BUILD_PROFILE
# ("KALIT=qiymat<tab>manba"); fayldan olingan kalitlar export qilinadi (build.sh, --ref eksportidagisi ham, env'dan o'qiydi).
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

load_build_profile() {
  local f="$BUILD_ENV" line k v n=0 why from_env=0 tab=$'\t'
  local -A fval=() fline=()
  BUILD_PROFILE=()
  if [ -e "$f" ]; then
    [ -f "$f" ] && [ -r "$f" ] || die "build profili o'qilmadi: $f"
    [ "$(tr -d '\000' <"$f" | wc -c)" = "$(wc -c <"$f")" ] || die "$f: NUL bayt bor"
    while IFS= read -r line || [ -n "$line" ]; do
      n=$((n + 1))
      [[ "$line" != *$'\r'* ]] || die "$f:$n: CR belgisi (Windows qator oxiri) — fayl LF bilan bo'lsin"
      [[ "$line" =~ ^[[:space:]]*(#.*)?$ ]] && continue
      [[ "$line" =~ ^[A-Z][A-Z0-9_]*= ]] || die "$f:$n: noto'g'ri qator — KALIT=QIYMAT kutilgan (oldida bo'sh joy/export yo'q)"
      k="${line%%=*}" v="${line#*=}"
      [[ " ${BUILD_KEYS[*]} " == *" $k "* ]] || die "$f:$n: noma'lum kalit $k — ruxsat: ${BUILD_KEYS[*]}"
      [ -z "${fline[$k]+x}" ] || die "$f:$n: $k takror (birinchisi $f:${fline[$k]})"
      if [[ "$v" =~ ^\"(.*)\"$ || "$v" =~ ^\'(.*)\'$ ]]; then v="${BASH_REMATCH[1]}"
      elif [[ "$v" == [\"\']* ]]; then die "$f:$n: $k qiymatida juftsiz qo'shtirnoq"; fi
      why="$(build_value_ok "$k" "$v")" || die "$f:$n: $k yaroqsiz — $why"
      fval[$k]="$v" fline[$k]="$n"
    done <"$f"
  fi
  for k in "${BUILD_KEYS[@]}"; do
    if [ -n "${!k+x}" ]; then
      why="$(build_value_ok "$k" "${!k}")" || die "muhitdagi $k yaroqsiz — $why"
      why="env"; [ -z "${fline[$k]+x}" ] || why="env; $(basename "$f"):${fline[$k]} e'tiborsiz"
      BUILD_PROFILE+=("$k=${!k}$tab$why") from_env=1
    elif [ -n "${fline[$k]+x}" ]; then
      export "$k=${fval[$k]}"
      BUILD_PROFILE+=("$k=${fval[$k]}$tab$(basename "$f"):${fline[$k]}")
    else
      BUILD_PROFILE+=("$k=${tab}sukut")
    fi
  done
  if [ ! -e "$f" ] && [ "$from_env" = 0 ]; then say "Build profili: $f yo'q — sukut"; return 0; fi
  say "Build profili ($f$([ -e "$f" ] || echo ", yo'q")):"
  for line in "${BUILD_PROFILE[@]}"; do say "  ${line%%"$tab"*} (${line#*"$tab"})"; done
}

# build.sh buyrug'i (ko'rsatish uchun): profildagi bo'sh bo'lmagan qiymatlar env prefiksi sifatida
build_cmd() {
  local e=() line
  for line in ${BUILD_PROFILE[@]+"${BUILD_PROFILE[@]}"}; do line="${line%%$'\t'*}"; [ -z "${line#*=}" ] || e+=("$line"); done
  if [ ${#e[@]} -gt 0 ]; then q env "${e[@]}" "$BUILD_SRC/build.sh" "$1"; else q "$BUILD_SRC/build.sh" "$1"; fi
}

# --- preflight -----------------------------------------------------------------

preflight() {
  step "0. Preflight"
  say "Rejim: $([ "$APPLY" = 1 ] && echo APPLY || echo DRY-RUN), manba: $SRC, jonli: $LIVE (port $LIVE_PORT)"
  local branch load out
  for c in git node curl ss tar; do command -v "$c" >/dev/null || die "$c topilmadi"; done
  [ -x "$CPANEL" ] || die "cpanel-office topilmadi: $CPANEL"
  [ -f "$LIVE/server.js" ] || die "jonli nusxa topilmadi: $LIVE"
  load_build_profile

  if [ -n "$REF" ]; then
    export_ref
    say "Build manbasi — ref eksporti; ishchi daraxt (branch, o'zgarishlar) build'ga ta'sir qilmaydi"
  else
    warn "--ref berilmadi: ishchi daraxt (HEAD) chiqariladi — reliz uchun --ref <tag> bering"
    say "Commit: $(git -C "$SRC" log -1 --format='%h %s') (HEAD)"
    branch="$(git -C "$SRC" rev-parse --abbrev-ref HEAD)"
    [ "$branch" = main ] || bad "branch main emas: $branch"
    # Kuzatiladigan fayllarda o'zgarish bo'lmasin; build kirishlarida (server.js, package.json, server/, public/,
    # build.sh; workspace manifestlari va lock — depcheck ularni o'qiydi) kuzatilmagan fayl ham bo'lmasin — ular build'ga tushib qoladi. Boshqa joydagi kuzatilmaganlar — ogohlantirish.
    git -C "$SRC" diff --quiet HEAD -- || bad "git toza emas (commit qilinmagan o'zgarishlar bor)"
    out="$(git -C "$SRC" status --porcelain --untracked-files=all -- server.js package.json package-lock.json server public runner/package.json domain/package.json build.sh)"
    [ -z "$out" ] || bad "build kirishlarida kuzatilmagan fayllar: $(printf '%s' "$out" | head -5 | paste -sd' ')"
    out="$(git -C "$SRC" status --porcelain)"
    [ -z "$out" ] || warn "kuzatilmagan fayllar (build'ga tushmaydi): $(printf '%s' "$out" | head -5 | paste -sd' ')"
  fi

  # build.sh paketlarni $BUILD_SRC/node_modules dan ko'chiradi — o'rnatilgan versiyalar lock'dagidek bo'lsin
  # (eski node_modules, masalan xavfsizlik yangilanishidan oldingi ws, jim jonliga chiqmasin)
  say "Bog'liqliklar: node tools/depcheck.cjs ($BUILD_SRC)"
  node "$SRC/tools/depcheck.cjs" "$BUILD_SRC" | sed 's/^/  /' \
    || bad "node_modules package-lock.json bilan mos emas ($BUILD_SRC) — npm ci ishga tushiring"

  load="$(cut -d' ' -f1 /proc/loadavg)"
  if awk -v l="$load" -v m="$MAX_LOAD" 'BEGIN { exit !(l < m) }'; then say "Load average: $load (< $MAX_LOAD)"
  else bad "load average yuqori: $load (>= $MAX_LOAD) — keyinroq urinib ko'ring"; fi

  say "Testlar: timeout 60 node --test test/server ($BUILD_SRC)"
  if [ ! -d "$BUILD_SRC/test/server" ]; then
    warn "test/server yo'q ($BUILD_SRC) — testlar o'tkazib yuborildi"
  elif out="$(cd "$BUILD_SRC" && timeout 60 node --test test/server 2>&1)"; then
    say "  $(printf '%s\n' "$out" | grep -E '^# (pass|fail)' | paste -sd' ')"
  else
    printf '%s\n' "$out" | tail -20 >&2
    bad "testlar o'tmadi"
  fi

  # cpanel-office restart pid fayl bo'yicha to'xtatadi — 7788 dagi jarayon shu pid bo'lmasa restart ishlamaydi
  local lp fp
  lp="$(listen_pids "$LIVE_PORT")"
  fp="$(cat "$PIDF" 2>/dev/null || true)"
  if [ -z "$lp" ]; then warn "jonli server $LIVE_PORT da ishlamayapti — restart uni shunchaki ishga tushiradi"
  elif [ "$lp" != "$fp" ]; then bad "$LIVE_PORT dagi jarayon ($lp) pid fayldagi ($fp) emas — cpanel-office restart uni to'xtata olmaydi"
  else say "Jonli server: pid $lp ($(tr '\0' ' ' <"/proc/$lp/cmdline" 2>/dev/null))"; fi
  guest_detect
}

# --- staging -------------------------------------------------------------------

stage_build() {
  step "1. Staging build"
  STAGE_PARENT="$(mktemp -d "/tmp/co-build-$TS.XXXXXX")"
  STAGE="$STAGE_PARENT/build"
  say "+ $(build_cmd "$STAGE")"
  "$BUILD_SRC/build.sh" "$STAGE"
  # buildcheck — joriy repodan (ref'dan emas): THREE_FILES va statik import'lar build'da hal bo'ladimi,
  # runtime paket versiyalari build manbasidagi package-lock.json dagidek
  say "+ $(q node "$SRC/tools/buildcheck.cjs" "$STAGE" "$BUILD_SRC/package-lock.json")"
  OFFICE_GUEST='' node "$SRC/tools/buildcheck.cjs" "$STAGE" "$BUILD_SRC/package-lock.json" | sed 's/^/  /' || die "buildcheck o'tmadi"
  local junk
  junk="$(cd "$STAGE" && { ls -d public/ui-dev*.html public/src/ui3/dev test tools docs 2>/dev/null || true
    find . \( -name '*.map' -o -name '*.jsonl' -o -name '.playwright-mcp' -o -iname '*fixture*' \) -print; })"
  [ -z "$junk" ] || die "build'da keraksiz fayllar: $(printf '%s' "$junk" | head -10 | paste -sd' ')"
  say "Dev/test fayllar build'da yo'q"
  # Jonli papkada bo'lib, build'da yo'q fayllar — ko'chirilmaydi, zaxirada qoladi
  local only
  only="$(comm -23 <(cd "$LIVE" && find . -type f | sort) <(cd "$STAGE" && find . -type f | sort))"
  if [ -n "$only" ]; then
    say "Jonli papkada bor, build'da yo'q ($(printf '%s\n' "$only" | wc -l) ta; yangi nusxaga o'tmaydi, zaxirada qoladi):"
    printf '%s\n' "$only" | head -20 | sed 's/^/  /'
  fi
}

stop_smoke() {
  local pid="$SMOKE_PID" i
  SMOKE_PID=""
  kill "$pid" 2>/dev/null || return 0
  for i in $(seq 1 20); do kill -0 "$pid" 2>/dev/null || break; sleep 0.25; done
  kill -0 "$pid" 2>/dev/null && kill -9 "$pid" 2>/dev/null
  wait "$pid" 2>/dev/null || true
  say "Smoke serveri to'xtatildi (pid $pid)"
}

stage_smoke() {
  step "2. Staging smoke (port $SMOKE_PORT, QA sandbox)"
  [ -z "$(listen_pids "$SMOKE_PORT")" ] && ! ss -ltnH "sport = :$SMOKE_PORT" | grep -q . \
    || die "$SMOKE_PORT band — DEPLOY_SMOKE_PORT bilan boshqa port (7803..7809) bering"
  local envline
  if envline="$("$SANDBOX" env 2>/dev/null)"; then
    say "QA sandbox allaqachon ishlayapti — o'shasi ishlatiladi (o'chirilmaydi)"
  else
    say "+ $(q "$SANDBOX" up)"
    "$SANDBOX" up >/dev/null
    SANDBOX_STARTED=1
    envline="$("$SANDBOX" env)"
  fi
  local slog="$STAGE_PARENT/smoke.log" tokfile
  # Egasi tokeni: standart rejim (OFFICE_OWNER_TOKEN* tashlanadi), fayl — sandbox HOME'da (haqiqiy ~/.config ga tegilmaydi)
  tokfile="$(eval "$envline"; printf '%s' "${XDG_CONFIG_HOME:-$HOME/.config}/cpanel/office-owner.token")"
  ( eval "$envline"; exec env -u OFFICE_GUEST -u OFFICE_HOST -u OFFICE_PASSWORD -u OFFICE_OWNER_TOKEN -u OFFICE_OWNER_TOKEN_FILE \
      OFFICE_PORT="$SMOKE_PORT" node "$STAGE/server.js" ) >"$slog" 2>&1 &
  SMOKE_PID=$!
  say "Smoke serveri: pid $SMOKE_PID, log $slog"

  local base="http://127.0.0.1:$SMOKE_PORT" i up=0 code etag key three_keys
  for i in $(seq 1 40); do
    kill -0 "$SMOKE_PID" 2>/dev/null || { tail -20 "$slog" >&2; die "smoke serveri ishga tushmadi"; }
    if [ "$(curl -s --max-time 1 "$base/health" 2>/dev/null || true)" = ok ]; then up=1; break; fi
    sleep 0.25
  done
  [ "$up" = 1 ] || { tail -20 "$slog" >&2; die "smoke: /health javob bermadi"; }
  say "  /health → ok"
  code="$(http_code "$base/")"; say "  GET / → $code"; [ "$code" = 200 ] || die "smoke: GET / $code"
  code="$(http_code -H "Host: evil.test:$SMOKE_PORT" "$base/")"; say "  Host: evil.test → $code"; [ "$code" = 403 ] || die "smoke: host-guard $code"
  code="$(http_code -H 'X-Forwarded-For: 1.2.3.4' "$base/")"; say "  X-Forwarded-For → $code"; [ "$code" = 403 ] || die "smoke: XFF $code"

  three_keys="$(cd "$STAGE" && OFFICE_GUEST='' node -e 'for (const k of Object.keys(require("./server/config.js").THREE_FILES)) console.log(k)')"
  [ -n "$three_keys" ] || die "smoke: THREE_FILES bo'sh"
  local n=0
  for key in $three_keys; do
    code="$(http_code "$base/vendor/three/$key")"
    [ "$code" = 200 ] || die "smoke: /vendor/three/$key → $code"
    n=$((n + 1))
  done
  say "  /vendor/three/* → 200 ($n ta THREE_FILES)"
  key="$(printf '%s\n' "$three_keys" | head -1)"
  etag="$(curl -s -D - -o /dev/null --max-time 5 "$base/vendor/three/$key" | tr -d '\r' | sed -n 's/^[Ee][Tt][Aa][Gg]: //p')"
  [ -n "$etag" ] || die "smoke: ETag yo'q"
  code="$(http_code -H "If-None-Match: $etag" "$base/vendor/three/$key")"; say "  ETag $etag → $code"; [ "$code" = 304 ] || die "smoke: ETag $code"

  local hello
  hello="$(ws_hello "$STAGE/node_modules/ws" "ws://127.0.0.1:$SMOKE_PORT/" "$tokfile")" || die "smoke: WS hello olinmadi"
  say "  WS ($(tok_label "$tokfile")) → $hello"

  if grep -qE 'TypeError|Error' "$slog"; then grep -E 'TypeError|Error' "$slog" | head -5 >&2; die "smoke: server logida xato"; fi
  stop_smoke
  if [ "$SANDBOX_STARTED" = 1 ]; then
    say "+ $(q "$SANDBOX" down)"
    "$SANDBOX" down >/dev/null || warn "sandbox o'chirilmadi"
    SANDBOX_STARTED=0
  fi
  say "Staging smoke: OK"
}

# --- jonli -----------------------------------------------------------------------

# Serverni to'xtatish: cpanel-office stop, keyin $1 dagi pid(lar) chiqishini kutish (10 s). Chiqmasa — 1
# (cpanel-office stop pid faylini kill muvaffaqiyatli bo'lgach o'chiradi — jarayon esa SIGTERM'ni e'tiborsiz qoldirgan)
stop_live() {
  local pids="$1" p i alive
  run "$CPANEL" stop || true
  [ "$APPLY" = 1 ] && [ -n "$pids" ] || return 0
  for i in $(seq 1 40); do
    alive=0
    for p in $pids; do kill -0 "$p" 2>/dev/null && alive=1; done
    [ "$alive" = 1 ] || return 0
    sleep 0.25
  done
  return 1
}

# stop_live 1 qaytarganda: sabab, pid fayli holati va qo'lda tiklash buyrug'i ($3)
stuck_help() {
  warn "$1 SIGTERM'ga javob bermadi: pid $2 — qo'lda to'xtating"
  if [ ! -f "$PIDF" ]; then
    say "  jonli pid fayli yo'q ($PIDF): cpanel-office stop/restart bu jarayonni endi to'xtata olmaydi"
  fi
  say "  Qo'lda: $3"
}

# Almashtirishdan keyin: cpanel-office start (eski server stop_live bilan to'xtatilgan) va tekshiruv
restart_live() {
  local old_pid="$1" st new_pid
  run "$CPANEL" start || return 1
  [ "$APPLY" = 1 ] || { say "[dry-run] $(q "$CPANEL" status)  # kutiladi: Ishlayapti"; return 0; }
  st="$("$CPANEL" status)"; say "  $st"
  case "$st" in Ishlayapti*) ;; *) return 1 ;; esac
  new_pid="$(listen_pids "$LIVE_PORT")"
  if [ -n "$old_pid" ] && [ "$new_pid" = "$old_pid" ]; then warn "restart eski jarayonni ($old_pid) to'xtatmadi"; return 1; fi
  tr '\0' ' ' <"/proc/$new_pid/cmdline" 2>/dev/null | grep -qF "$LIVE/server.js" || { warn "$LIVE_PORT da $LIVE/server.js emas: pid $new_pid"; return 1; }
  say "  yangi pid: $new_pid"
}

# Zaxirani jonli papka o'rniga qo'yish (checklist §6): stop; live → .failed-TS; zaxira → live; start
restore() {
  local bak="$1" failed="$LIVE.failed-$TS" pids
  pids="$(listen_pids "$LIVE_PORT")"
  if ! stop_live "$pids"; then
    stuck_help "server" "$pids" "kill -9 $pids; mv $(q "$LIVE") $(q "$failed") && mv $(q "$bak") $(q "$LIVE") && $(q "$CPANEL") start"
    return 1
  fi
  [ "$APPLY" = 1 ] && { wait_down || warn "server to'xtamadi"; }
  if [ -e "$LIVE" ]; then run mv "$LIVE" "$failed" || return 1; fi
  run mv "$bak" "$LIVE" || return 1
  run "$CPANEL" start || return 1
  [ "$APPLY" = 1 ] || return 0
  live_health
}

# --with-guest: mehmonni oldingi ulashish bilan qayta ishga tushirish va tekshirish. Xato — 1 (egasi serveriga ta'sir qilmaydi)
restart_guest() {
  if [ "$GUEST_WAS" != 1 ]; then say "mehmon serveri ishlamayapti — o'tkazib yuborildi"; return 0; fi
  if [ -n "$GUEST_SKIP" ]; then
    warn "mehmon serveri qayta ishga tushirilmadi: $GUEST_SKIP"
    say "  Qo'lda: $(guest_manual)"
    return 1
  fi
  local base="http://127.0.0.1:$GUEST_PORT" out rc=0 np lp addrs code
  if [ "$APPLY" != 1 ]; then
    say "[dry-run] $(guest_cmd)"
    say "[dry-run] tekshiruv: $GUEST_PIDF dagi pid $GUEST_PID dan farq qiladi va $GUEST_PORT ni tinglaydi, faqat 127.0.0.1:$GUEST_PORT, GET / → 200 (login), /health → ok"
    return 0
  fi
  say "+ $(guest_cmd)"
  # Chiqishdagi parol qatori deploy logiga tushmasin
  out="$(env -u OFFICE_GUEST_LAN "$CPANEL" guest start ${GUEST_ARGS[@]+"${GUEST_ARGS[@]}"} 2>&1)" || rc=$?
  printf '%s\n' "$out" | sed '/Parol:/d; s/^/  /'
  [ "$rc" = 0 ] || { warn "guest start xato bilan tugadi ($rc), log: $CACHE/claude-office-guest.log"; return 1; }
  np="$(cat "$GUEST_PIDF" 2>/dev/null || true)"
  lp="$(listen_pids "$GUEST_PORT")"
  [ -n "$np" ] && [ "$np" = "$lp" ] || { warn "mehmon pid fayli ($np) $GUEST_PORT dagi jarayon ($lp) emas"; return 1; }
  [ "$np" != "$GUEST_PID" ] || { warn "mehmon pid o'zgarmadi ($np) — eski jarayon qoldi"; return 1; }
  guest_running || { warn "$GUEST_PORT da $LIVE/server.js (OFFICE_GUEST=1) emas: pid $np"; return 1; }
  addrs="$(ss -ltnH "sport = :$GUEST_PORT" | awk '{print $4}' | sort -u | paste -sd' ')"
  say "  tinglaydi: $addrs"
  [ "$addrs" = "127.0.0.1:$GUEST_PORT" ] || { warn "mehmon serveri faqat 127.0.0.1 da emas: $addrs"; return 1; }
  code="$(http_code "$base/")"; say "  GET / → $code (login sahifasi)"; [ "$code" = 200 ] || return 1
  [ "$(curl -s --max-time 5 "$base/health" 2>/dev/null || true)" = ok ] || { warn "$base/health ok emas"; return 1; }
  say "  /health → ok"
  say "  yangi mehmon pid: $np (eski: $GUEST_PID)"
}

# Rollback'dan keyin (--with-guest): deploy oldidan ishlagan mehmonni qayta ishga tushirish
rollback_guest() {
  [ "$WITH_GUEST" = 1 ] || return 0
  step "Mehmon serveri (--with-guest)"
  restart_guest || warn "mehmon serveri qayta ishga tushmadi — qo'lda: $(guest_manual)"
}

deploy() {
  preflight
  if [ "$APPLY" = 1 ] || [ "$WITH_SMOKE" = 1 ]; then
    stage_build
    stage_smoke
  else
    step "1. Staging build"
    say "[dry-run] $(build_cmd "/tmp/co-build-$TS.XXXXXX/build")  # --with-smoke bilan bajariladi"
    say "[dry-run] $(q node "$SRC/tools/buildcheck.cjs" "/tmp/co-build-$TS.XXXXXX/build" "$BUILD_SRC/package-lock.json")  # --with-smoke bilan bajariladi"
    step "2. Staging smoke"
    say "[dry-run] sandbox + OFFICE_PORT=$SMOKE_PORT node <staging>/server.js; /health, GET /, host-guard, THREE_FILES, ETag 304, WS hello (sandbox token fayli bo'lsa X-Office-Token)  # --with-smoke bilan bajariladi"
    STAGE="/tmp/co-build-$TS.XXXXXX/build"
  fi

  local new="$LIVE.new-$TS" bak="$LIVE.bak-$TS"
  local old_pid; old_pid="$(listen_pids "$LIVE_PORT")"
  [ ! -e "$new" ] && [ ! -e "$bak" ] || die "$new yoki $bak allaqachon bor"

  confirm "Jonli nusxa ($LIVE, port $LIVE_PORT) ${REF:-HEAD} ($(git -C "$SRC" log -1 --format=%h "$COMMIT")) bilan almashtiriladi va qayta ishga tushiriladi."

  # Log belgilari to'xtatish/restartdan OLDIN: ishga tushishdagi xatolar ham tekshiriladi
  local log_m="" srv_m="" errs
  if [ "$APPLY" = 1 ]; then log_m="$(log_mark "$LOG")" srv_m="$(log_mark "$SERVER_LOG")"; fi

  step "3. To'xtatish, zaxira va almashtirish"
  run cp -a "$STAGE" "$new"
  # Eski server almashtirishdan OLDIN to'xtatiladi: SIGTERM'ga javob bermasa — almashtirish ham, start ham yo'q
  if ! stop_live "$old_pid"; then
    rm -rf "$new"
    stuck_help "eski server" "$old_pid" "kill -9 $old_pid; $(q "$CPANEL") start  # jonli papka o'zgarmagan"
    die "eski server SIGTERM'ga javob bermadi: pid $old_pid — qo'lda to'xtating (almashtirish qilinmadi)"
  fi
  run mv "$LIVE" "$bak"
  if ! run mv "$new" "$LIVE"; then
    warn "almashtirish yiqildi — zaxira qaytarilmoqda"
    [ -e "$LIVE" ] || mv "$bak" "$LIVE"
    "$CPANEL" start || true
    die "almashtirish bajarilmadi; jonli papka o'zgarmadi"
  fi
  [ "$APPLY" = 1 ] && { [ -d "$bak" ] && [ -f "$LIVE/server.js" ] || die "zaxira yoki yangi nusxa topilmadi"; say "Zaxira: $bak"; }

  step "4. Start (cpanel-office start)"
  local ok=1
  restart_live "$old_pid" || ok=0

  step "5. Jonli tekshiruv ($LIVE_PORT)"
  if [ "$APPLY" = 1 ]; then
    if [ "$ok" = 1 ]; then
      live_health full || ok=0
      sleep 1
      if [ "$ok" = 1 ]; then
        errs="$(log_errors "$LOG" "$log_m" 'Error'; log_errors "$SERVER_LOG" "$srv_m" '"level" *: *"error"')"
        if [ -n "$errs" ]; then printf '%s\n' "$errs" >&2; warn "jonli logda xato"; ok=0; fi
      fi
    fi
  else
    say "[dry-run] curl 127.0.0.1:$LIVE_PORT/health → ok (retry 20 s), GET / → 200, Host/XFF/Tailscale-Funnel-Request → 403, WS hello ($LIVE_TOKEN_FILE bo'lsa X-Office-Token), restartdan keyingi qatorlarda: $LOG da Error, $SERVER_LOG da \"level\":\"error\" yo'q (fayl yo'q — o'tkaziladi)"
  fi

  if [ "$ok" != 1 ]; then
    step "Avtomatik rollback"
    if restore "$bak"; then rollback_guest; die "yangilash muvaffaqiyatsiz, eski nusxa qaytarildi; yiqilgan nusxa: $LIVE.failed-$TS"
    else die "ROLLBACK HAM O'TMADI — qo'lda tekshiring: $CPANEL status; log: $LOG"; fi
  fi

  if [ "$WITH_GUEST" = 1 ]; then
    step "6. Mehmon serveri (--with-guest)"
    restart_guest || GUEST_FAIL=1
  fi

  step "Tayyor"
  [ "$APPLY" = 1 ] && say "Jonli nusxa yangilandi: ${REF:-HEAD} — $(git -C "$SRC" log -1 --format='%h %s' "$COMMIT")"
  guest_reminder
  say "Brauzerda tekshiring (checklist §5): cpanel-office — bitta ofis, 3D sahna; hech narsa yozmang."
  say "Qo'lda rollback:"
  say "  $(q "$CPANEL") stop; mv $(q "$LIVE") $(q "$LIVE.failed-$TS") && mv $(q "$bak") $(q "$LIVE") && $(q "$CPANEL") start"
  say "  yoki: tools/deploy.sh --rollback $(q "$bak") --apply"
  [ "$PREFLIGHT_BAD" = 0 ] || warn "preflight xatolari bor — --apply rejimida yangilash boshlanmasdi"
  if [ "$GUEST_FAIL" = 1 ]; then
    [ "$APPLY" = 1 ] && die "jonli nusxa yangilandi, lekin mehmon serveri qayta ishga tushmadi — qo'lda: $(guest_manual)"
    warn "mehmon serveri --apply rejimida qayta ishga tushirilmasdi (yuqoriga qarang)"
  fi
}

rollback() {
  step "Rollback"
  local bak="${ROLLBACK_DIR:-$(latest_backup)}"
  [ -n "$bak" ] || die "zaxira topilmadi: $LIVE.bak-*"
  bak="${bak%/}"
  [ -f "$bak/server.js" ] || die "zaxira emas (server.js yo'q): $bak"
  say "Rejim: $([ "$APPLY" = 1 ] && echo APPLY || echo DRY-RUN), zaxira: $bak → $LIVE"
  guest_detect
  confirm "Jonli nusxa $bak bilan almashtiriladi va qayta ishga tushiriladi."
  restore "$bak" || die "rollback'dan keyin tekshiruv o'tmadi — log: $LOG"
  # Qo'lda rollback: WS ham (avtomatik rollback'da emas — u token xatosidan keyin ham bo'lishi mumkin)
  if [ "$APPLY" = 1 ]; then live_ws || die "rollback'dan keyin WS tekshiruvi o'tmadi — log: $LOG"
  else say "[dry-run] WS hello ($LIVE_TOKEN_FILE bo'lsa X-Office-Token)"; fi
  say "Rollback tugadi$([ "$APPLY" = 1 ] || echo ' (dry-run)'); yiqilgan nusxa: $LIVE.failed-$TS"
  if [ "$WITH_GUEST" = 1 ]; then
    step "Mehmon serveri (--with-guest)"
    restart_guest || die "rollback tugadi, lekin mehmon serveri qayta ishga tushmadi — qo'lda: $(guest_manual)"
  fi
  guest_reminder
}

case "$ACTION" in
  deploy) deploy ;;
  rollback) rollback ;;
esac
