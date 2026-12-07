#!/usr/bin/env bash
# Fleet v0 panelini prod'siz lokal sinash: hub (7861) + ikkita QA sandbox runner'i (laptop-a 7862, laptop-b 7863).
#
#   tools/fleet-demo.sh            ishga tushirish (hub, 2 sandbox, 2 runner, holat almashtirgich)
#   tools/fleet-demo.sh --status   pid'lar, 7861–7863 portlari, login buyrug'i
#   tools/fleet-demo.sh --stop     faqat yozib qo'yilgan pid'lar va o'z sandbox'larimiz o'chiriladi, demo papkasi o'chadi
#
# Hamma narsa /tmp ostida (DEMO_ROOT, standart /tmp/co-fleet-demo; sandbox'lar <root>-a, <root>-b).
# Haqiqiy ~/.config ga tegilmaydi: har bola jarayonga HOME/XDG_CONFIG_HOME va CO_FLEET_* yo'llari aniq beriladi.
# laptop-a'da "Kirish" yoqilgan (CO_FLEET_ENTER=1), laptop-b'da o'chiq (403).
set -eu

REPO="$(cd "$(dirname "$0")/.." && pwd)"
SELF="$REPO/tools/fleet-demo.sh"
SANDBOX="$REPO/tools/qa/sandbox.sh"
HUB_PORT=7861
PORT_A=7862
PORT_B=7863
SOCK_A=fleet-demo-a
SOCK_B=fleet-demo-b
ROLES=(team-lead system-architect project-manager)   # sandbox.sh up 3

DEMO="${DEMO_ROOT:-/tmp/co-fleet-demo}"
DEMO="${DEMO%/}"
case "$DEMO" in /tmp/?*) ;; *) echo "DEMO_ROOT faqat /tmp/<nom> bo'lishi mumkin: '$DEMO'" >&2; exit 1 ;; esac
case "$DEMO" in *..*) echo "DEMO_ROOT'da '..' bo'lmasin" >&2; exit 1 ;; esac
SB_A="$DEMO-a"
SB_B="$DEMO-b"
PIDFILE="$DEMO/pids"
LOGS="$DEMO/logs"
HUB_HOME="$DEMO/home"
ENVFILE="$DEMO/fleet.env"
LOGIN_CMD="( . $ENVFILE && node $REPO/hub/fleet/cli.js login )"

# Foydalanuvchi muhitidagi OFFICE_*/CO_FLEET_* demo'ga o'tmasin (masalan jonli papkaga qaragan OFFICE_DATA_DIR)
for v in $(compgen -e); do case "$v" in OFFICE_*|CO_FLEET_*) unset "$v" ;; esac; done
export NODE_PATH="${NODE_PATH:-$REPO/node_modules}"

# Har noutbukda alohida ofis nomi (panelda farqlansin): socket -> cp-demo-a / cp-demo-b
sess_of() { if [ "$1" = "$SOCK_A" ]; then echo cp-demo-a; else echo cp-demo-b; fi; }
sb() { QA_SANDBOX_ROOT="$1" QA_TMUX_SOCK="$2" QA_SANDBOX_SESS="$(sess_of "$2")" "$SANDBOX" "${@:3}"; }

# Pid haqiqatan bizniki: tirik va muhitida shu demo belgisi bor (pid qayta ishlatilgan bo'lsa tegilmaydi)
ours() {
  [ -r "/proc/$1/environ" ] && tr '\0' '\n' < "/proc/$1/environ" 2>/dev/null | grep -qxF "CO_FLEET_DEMO_ROOT=$DEMO"
}

live_pids() {
  [ -f "$PIDFILE" ] || return 0
  while read -r name pid; do ours "$pid" && echo "$name $pid"; done < "$PIDFILE"
}

port_busy() { [ -n "$(ss -ltnH "sport = :$1" 2>/dev/null)" ]; }

# Faqat yozib qo'yilgan pid'lar: setsid bilan ishga tushgan, shuning uchun guruh rahbari — bolalari bilan birga to'xtatiladi
kill_recorded() {
  local name pid i
  [ -f "$PIDFILE" ] || return 0
  while read -r name pid; do
    ours "$pid" || continue
    if [ "$(ps -o pgid= -p "$pid" | tr -d ' ')" = "$pid" ]; then kill -TERM -- "-$pid" 2>/dev/null || true
    else kill -TERM "$pid" 2>/dev/null || true; fi
    for i in $(seq 1 30); do ours "$pid" || break; sleep 0.1; done
    if ours "$pid"; then kill -KILL -- "-$pid" 2>/dev/null || kill -KILL "$pid" 2>/dev/null || true; fi
    echo "to'xtatildi: $name ($pid)"
  done < "$PIDFILE"
}

# O'z sandbox'larimiz (ROOT va socket bizniki) — --force xavfsiz
sandboxes_down() {
  [ -d "$SB_A" ] && { sb "$SB_A" "$SOCK_A" down --force >/dev/null 2>&1 || true; rm -rf "$SB_A"; }
  [ -d "$SB_B" ] && { sb "$SB_B" "$SOCK_B" down --force >/dev/null 2>&1 || true; rm -rf "$SB_B"; }
  return 0
}

record() { echo "$1 $2" >> "$PIDFILE"; }

hint() {
  echo "Kod 60 s amal qiladi, bir martalik. Eskirsa yangisini oling:"
  echo "  $LOGIN_CMD"
  echo "yoki: tools/fleet-demo.sh --status (buyruqni qayta ko'rsatadi)"
}

wait_port() {
  local port="$1" what="$2" pid="$3" i
  for i in $(seq 1 100); do
    port_busy "$port" && return 0
    kill -0 "$pid" 2>/dev/null || { echo "xato: $what ishga tushmay to'xtadi (logni ko'ring)" >&2; return 1; }
    sleep 0.1
  done
  echo "xato: $what 10 s ichida 127.0.0.1:$port da tinglamadi" >&2
  return 1
}

# Holat almashtirgich: har ~4 s tasodifiy sandbox/rol/holat
state_loop() {
  local states=(busy waiting idle) r s
  while :; do
    r="${ROLES[RANDOM % ${#ROLES[@]}]}"
    s="${states[RANDOM % ${#states[@]}]}"
    if [ $((RANDOM % 2)) -eq 0 ]; then sb "$SB_A" "$SOCK_A" state "$r" "$s" >/dev/null 2>&1 || true
    else sb "$SB_B" "$SOCK_B" state "$r" "$s" >/dev/null 2>&1 || true; fi
    sleep 4
  done
}

new_code() { (. "$ENVFILE" && node "$REPO/hub/fleet/cli.js" login) | sed -n 's/^Kod: //p'; }

# Admin sessiya (cookie) bilan /fleet/api/devices: ikkala qurilma onlayn, ofis va xodimlari bilan
wait_online() {
  local code cookie i body
  code="$(new_code)"
  [ -n "$code" ] || { echo "xato: login kodi olinmadi" >&2; return 1; }
  cookie="$(curl -s -o /dev/null -D - -X POST "http://127.0.0.1:$HUB_PORT/fleet/api/login" \
    -H "Origin: http://127.0.0.1:$HUB_PORT" -H "Content-Type: application/json" --data "{\"code\":\"$code\"}" \
    | sed -n 's/^[Ss]et-[Cc]ookie: \(fleet_sess=[^;]*\).*/\1/p')"
  [ -n "$cookie" ] || { echo "xato: panel login'i o'tmadi" >&2; return 1; }
  for i in $(seq 1 40); do
    body="$(curl -s -H "Cookie: $cookie" "http://127.0.0.1:$HUB_PORT/fleet/api/devices" || true)"
    if printf '%s' "$body" | node -e '
      const d = JSON.parse(require("fs").readFileSync(0, "utf8")).devices || [];
      const ok = (n) => d.some((x) => x.name === n && x.online && x.offices.some((o) => o.agents.length));
      process.exit(ok("laptop-a") && ok("laptop-b") ? 0 : 1);' 2>/dev/null; then return 0; fi
    sleep 0.5
  done
  echo "xato: qurilmalar 20 s ichida onlayn bo'lmadi" >&2
  return 1
}

add_device() {
  local name="$1" port="$2" home="$3" tok
  tok="$( (. "$ENVFILE" && node "$REPO/hub/fleet/cli.js" add "$name" --enter-url "http://127.0.0.1:$port") | tail -n 1)"
  [[ "$tok" =~ ^[A-Za-z0-9_-]{43}$ ]] || { echo "xato: $name tokeni olinmadi" >&2; return 1; }
  mkdir -p "$home/.config/claude-office"
  (umask 077; rm -f "$home/.config/claude-office/fleet.token"; printf '%s\n' "$tok" > "$home/.config/claude-office/fleet.token")
}

# Runner: QA oqimi kabi (tools/qa/README.md) — sandbox env'i eval, keyin node server.js; HOME sandbox ichida
start_runner() {
  local root="$1" sock="$2" port="$3" enter="$4" log="$5"
  (
    cd "$REPO"
    export QA_SANDBOX_ROOT="$root" QA_TMUX_SOCK="$sock" QA_SANDBOX_SESS="$(sess_of "$sock")"
    eval "$("$SANDBOX" env)"
    export OFFICE_PORT="$port" CO_FLEET_HUB_URL="ws://127.0.0.1:$HUB_PORT/fleet/v0/runner" CO_FLEET_DEMO_ROOT="$DEMO"
    [ "$enter" = 1 ] && export CO_FLEET_ENTER=1
    exec setsid node server.js > "$log" 2>&1 < /dev/null
  ) &
  RUNNER_PID=$!
}

on_fail() {
  local rc=$?
  [ "$rc" -eq 0 ] && return
  echo "ishga tushmadi — boshlangan qismlar to'xtatilmoqda" >&2
  kill_recorded >/dev/null
  sandboxes_down
  rm -f "$PIDFILE"
  echo "loglar: $LOGS/" >&2
  ls -1 "$LOGS" 2>/dev/null | sed "s|^|  $LOGS/|" >&2 || true
  exit "$rc"
}

start() {
  local p
  for p in "$HUB_PORT" "$PORT_A" "$PORT_B"; do
    if port_busy "$p"; then
      echo "port 127.0.0.1:$p band — demo allaqachon ishlayaptimi? tools/fleet-demo.sh --status / --stop" >&2
      exit 1
    fi
  done
  if [ -n "$(live_pids)" ]; then
    echo "demo allaqachon ishlayapti ($PIDFILE) — tools/fleet-demo.sh --status / --stop" >&2
    exit 1
  fi
  # Oldingi muvaffaqiyatsiz urinish qoldiqlari (pid'lar o'lik) — tozalanadi
  sandboxes_down
  rm -rf "$DEMO"
  mkdir -p "$LOGS" "$DEMO/hub" "$HUB_HOME/.config"
  : > "$PIDFILE"
  trap on_fail EXIT

  cat > "$ENVFILE" <<EOF
export HOME='$HUB_HOME' XDG_CONFIG_HOME='$HUB_HOME/.config' NODE_PATH='$NODE_PATH' CO_FLEET_DEMO_ROOT='$DEMO'
export CO_FLEET_PORT=$HUB_PORT CO_FLEET_REGISTRY='$DEMO/hub/registry.json' CO_FLEET_STATE='$DEMO/hub/state.json'
export CO_FLEET_ADMIN_TOKEN_FILE='$DEMO/hub/admin.token' CO_FLEET_AUDIT='$DEMO/hub/audit.log'
EOF

  echo "hub: 127.0.0.1:$HUB_PORT"
  (cd "$REPO" && . "$ENVFILE" && exec setsid node hub/fleet/index.js > "$LOGS/hub.log" 2>&1 < /dev/null) &
  record hub $!
  wait_port "$HUB_PORT" hub $!

  echo "sandbox'lar: $SB_A, $SB_B"
  sb "$SB_A" "$SOCK_A" up 3 > "$LOGS/sandbox-a.log" 2>&1
  sb "$SB_B" "$SOCK_B" up 3 > "$LOGS/sandbox-b.log" 2>&1
  # Boshlang'ich holatlar: panel birinchi ochilganda hammasi "off" bo'lmasin
  for s in "$SB_A $SOCK_A" "$SB_B $SOCK_B"; do
    # shellcheck disable=SC2086
    set -- $s
    sb "$1" "$2" state team-lead busy >/dev/null
    sb "$1" "$2" state system-architect waiting >/dev/null
    sb "$1" "$2" state project-manager idle >/dev/null
  done

  add_device laptop-a "$PORT_A" "$SB_A/home"
  add_device laptop-b "$PORT_B" "$SB_B/home"

  echo "runner'lar: laptop-a 127.0.0.1:$PORT_A (Kirish yoqilgan), laptop-b 127.0.0.1:$PORT_B (Kirish o'chiq)"
  start_runner "$SB_A" "$SOCK_A" "$PORT_A" 1 "$LOGS/runner-a.log"; record runner-a "$RUNNER_PID"; local pa="$RUNNER_PID"
  start_runner "$SB_B" "$SOCK_B" "$PORT_B" 0 "$LOGS/runner-b.log"; record runner-b "$RUNNER_PID"
  wait_port "$PORT_A" "runner laptop-a" "$pa"
  wait_port "$PORT_B" "runner laptop-b" "$RUNNER_PID"

  (export CO_FLEET_DEMO_ROOT="$DEMO"; exec setsid "$SELF" --state-loop > "$LOGS/state-loop.log" 2>&1 < /dev/null) &
  record state-loop $!

  echo "qurilmalar onlayn bo'lishini kutyapman (≤ 20 s)..."
  wait_online

  local code
  code="$(new_code)"
  [ -n "$code" ] || { echo "xato: login kodi olinmadi" >&2; exit 1; }
  trap - EXIT
  echo
  echo "Tayyor. Panel: http://127.0.0.1:$HUB_PORT/fleet/"
  echo "Bir martalik kod (formaga kiriting): $code"
  hint
  echo "Loglar: $LOGS/   To'xtatish: tools/fleet-demo.sh --stop"
}

status() {
  local name pid p
  if [ -f "$PIDFILE" ]; then
    while read -r name pid; do
      if ours "$pid"; then echo "$name ($pid): tirik"; else echo "$name ($pid): o'lik"; fi
    done < "$PIDFILE"
  else
    echo "pid fayli yo'q ($PIDFILE) — demo ishga tushirilmagan"
  fi
  for p in "$HUB_PORT" "$PORT_A" "$PORT_B"; do
    if port_busy "$p"; then echo "127.0.0.1:$p tinglayapti"; else echo "127.0.0.1:$p bo'sh"; fi
  done
  echo "Panel: http://127.0.0.1:$HUB_PORT/fleet/"
  hint
}

stop() {
  kill_recorded
  sandboxes_down
  rm -rf "$DEMO"
  echo "OK: demo to'xtatildi"
}

case "${1:-}" in
  "") start ;;
  --status) status ;;
  --stop) stop ;;
  --state-loop) state_loop ;;   # ichki: start fonda ishga tushiradi
  *) sed -n '2,10p' "$0" | sed 's/^# \{0,1\}//'; exit 1 ;;
esac
