#!/usr/bin/env bash
# Vizual reliz qabuli bitta buyruqda (test-plan §10b): OLDIN (masalan jonli teg) va KEYIN (nomzod) commit'lari.
#   tools/qa/scene-accept.sh <oldin-ref> <keyin-ref> [natija-papka]
#   masalan: tools/qa/scene-accept.sh reliz-d 1a2b3c4 /tmp/qa-acc-E
# Qadamlar: git archive → /tmp (node_modules symlink) · test/client (keyin) · sandbox 12 rol · ikki server (keyin 7781, oldin 7784)
#   · VIS-01 sukut kadr oldin|keyin (haqiqiy ilova, 12 xodim) · VIS-02 harness 20 xodim (kunduz + kechqurun)
#   · VIS-04 tri/draw 12/20 va idle 0 fps · VIS-05 IK/ifoda probe 12/20 · VIS-08 kontakt (scene-contact.js) · page-smoke (CSP, 404, konsol, close UI) keyin serverida.
# ~12–15 daqiqa (SwiftShader). Og'ir ish: oldin `uptime` (1-min load ≤ 18). Portlar: 7781–7784 (QA). Jonliga tegmaydi.
set -u
BEFORE_REF=${1:?oldin-ref kerak}; AFTER_REF=${2:?keyin-ref kerak}; OUT=${3:-/tmp/qa-acc-$(date +%H%M)}
REPO=$(cd "$(dirname "$0")/../.." && pwd); QA="$REPO/tools/qa"
# node_modules faqat asosiy ish daraxtida (worktree'larda yo'q)
NM="$(dirname "$(git -C "$REPO" rev-parse --path-format=absolute --git-common-dir)")/node_modules"
[ -d "$NM" ] || { echo "node_modules topilmadi: $NM"; exit 1; }
sha() { git -C "$REPO" rev-parse --short "$1^{commit}"; }
W=/tmp/qa-acc; export QA_SANDBOX_ROOT=$W/sb QA_TMUX_SOCK=qaacc
load=$(cut -d' ' -f1 /proc/loadavg); if awk "BEGIN{exit !($load > 18)}"; then echo "load $load > 18 — keyinroq"; exit 3; fi
for p in 7781 7782 7783 7784; do if ss -ltn | grep -q ":$p "; then echo "port $p band — bo'shating"; exit 3; fi; done
mkdir -p "$OUT"; rm -rf "$W/before" "$W/after"; mkdir -p "$W/before" "$W/after"
PIDS=()
cleanup() { for p in "${PIDS[@]}"; do kill "$p" 2>/dev/null; done; "$QA/sandbox.sh" down >/dev/null 2>&1; }
trap cleanup EXIT
step() { echo; echo "== $*"; }

step "archive: $BEFORE_REF → before, $AFTER_REF → after"
for side in before after; do
  ref=$BEFORE_REF; [ $side = after ] && ref=$AFTER_REF
  git -C "$REPO" archive "$ref" | tar -x -C "$W/$side" || exit 1
  ln -s "$NM" "$W/$side/node_modules"
  echo "$side = $(sha "$ref")"
done

step "test/client (keyin)"
(cd "$W/after" && node --test test/client/ 2>&1 | grep -E "^# (tests|pass|fail)|^not ok") | tee "$OUT/unit.txt"

step "sandbox 12 rol + serverlar (keyin 7781, oldin 7784)"
"$QA/sandbox.sh" up 12 >/dev/null || exit 1
for s in "team-lead busy" "backend-developer busy" "frontend-developer busy" "qa-engineer busy" "database-engineer busy" \
         "ui-ux-designer waiting" "security-engineer off" "business-analyst off"; do "$QA/sandbox.sh" state $s >/dev/null 2>&1; done
ENV=$("$QA/sandbox.sh" env) || exit 1
(cd "$W/after" && eval "$ENV" && OFFICE_PORT=7781 exec node server.js) > "$OUT/srv-after.log" 2>&1 & PIDS+=($!)
(cd "$W/before" && eval "$ENV" && OFFICE_PORT=7784 exec node server.js) > "$OUT/srv-before.log" 2>&1 & PIDS+=($!)
(cd "$W/after" && exec python3 -m http.server 7782 --bind 127.0.0.1) > /dev/null 2>&1 & PIDS+=($!)
(cd "$W/before" && exec python3 -m http.server 7783 --bind 127.0.0.1) > /dev/null 2>&1 & PIDS+=($!)
sleep 4; curl -sf 127.0.0.1:7781/health >/dev/null && curl -sf 127.0.0.1:7784/health >/dev/null || { echo "server ko'tarilmadi"; tail -n 5 "$OUT"/srv-*.log; exit 1; }

LB="$BEFORE_REF ($(sha "$BEFORE_REF"))"; LA="$AFTER_REF ($(sha "$AFTER_REF"))"
step "VIS-01 sukut kadr, haqiqiy ilova, 12 xodim"
node "$QA/vis-compare.js" --before 7784 --after 7781 --path '/?debug' --out "$OUT" --name app-12 --label-before "$LB" --label-after "$LA"
step "VIS-02 harness 20 xodim: kunduz va kechqurun"
node "$QA/vis-compare.js" --before 7783 --after 7782 --path '/prototype/scene-dev.html?n=20&hud=0&labels=0&tod=day' --out "$OUT" --name h20-day --label-before "$LB" --label-after "$LA" --wait 20000
node "$QA/vis-compare.js" --before 7783 --after 7782 --path '/prototype/scene-dev.html?n=20&hud=0&labels=0&tod=evening' --out "$OUT" --name h20-evening --label-before "$LB" --label-after "$LA" --wait 20000

step "VIS-04 tri/draw va idle 0 fps"
node "$QA/scene-tris.js" '[["oldin n=12",7783,"n=12&hud=0",15000],["keyin n=12",7782,"n=12&hud=0",15000],["oldin n=20",7783,"n=20&hud=0",15000],["keyin n=20",7782,"n=20&hud=0",15000],["keyin idle12",7782,"n=12&hud=0&states=idle,off,idle,idle,off",40000],["keyin idle20",7782,"n=20&hud=0&states=idle,off,idle,idle,off",40000]]' | tee "$OUT/tris.txt"

step "VIS-05 IK/ifoda probe (keyin)"
node "$QA/scene-probe.js" 7782 "n=12&hud=0" 15 "$OUT/probe-12.png" | tee "$OUT/probe-12.txt" | tail -1
node "$QA/scene-probe.js" 7782 "n=20&hud=0" 25 "$OUT/probe-20.png" | tee "$OUT/probe-20.txt" | tail -1
step "VIS-08 kontakt: laptop, barmoq↔laptop, idle qo'l↔bosh/bo'yin + kontakt varag'i (keyin)"
node "$QA/scene-contact.js" 7782 "$OUT/contact" | tee "$OUT/contact.txt" | tail -1

step "page-smoke (keyin serveri 7781)"
node "$QA/page-smoke.js" 7781 "$OUT/smoke-after.png" > "$OUT/smoke.json"; echo "smoke exit $? — $OUT/smoke.json"

step "natija: $OUT  (*-compare.png larni ko'z bilan qarang — VIS-02 mezoni)"
ls "$OUT"/*compare.png
