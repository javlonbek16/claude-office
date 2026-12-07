#!/usr/bin/env bash
# QA sandbox: soxta ofis (cp-qa-sandbox) va izolyatsiyalangan HOME (shim'lar bilan).
# Jonli ofislarga input/task/model yubormaslik uchun. Faqat test paytida ishlating, keyin `down`.
#
#   tools/qa/sandbox.sh up [N]                 N rol (1..12, standart 4) + srv:echo, srv:dead; qa-foreign sessiyasi
#   QA_SANDBOX_SESS=cp-qa-<nom>|cp-demo-<nom>    ofis nomi (standart cp-qa-sandbox)
#   tools/qa/sandbox.sh down [--force|--legacy] hammasini o'chiradi (qa-co tmux serveri, /tmp/qa-co/home, proj);
#                                              sandbox HOME'li server ishlayotgan bo'lsa rad etadi (--force bilan majburan)
#   tools/qa/sandbox.sh who                    sandbox'ni ishlatayotgan jarayonlar
#                                              --legacy: eski default-socket sessiyalari (faqat aniq nom bilan)
#   tools/qa/sandbox.sh state <rol> <busy|waiting|idle|off> [what]
#   tools/qa/sandbox.sh helper <rol> <tur> [off]   yordamchi (subagent) ko'rsatish / olib tashlash
#   tools/qa/sandbox.sh pane <rol|foreign|srv:echo>  pane id
#   tools/qa/sandbox.sh permission <rol> <fixture|off>  ruxsat dialogini ko'rsatish: rol waiting bo'ladi, pane'ga
#                                              test/fixtures/permission/<fixture>(.txt|.ansi) chiqariladi va pane tugma kutadi
#   tools/qa/sandbox.sh keys <rol>             permission'dan keyin pane'ga kelgan tugmalar (hex, har read uchun bir qator)
#   tools/qa/sandbox.sh status                 cpanel-state natijasi (shim orqali)
#   tools/qa/sandbox.sh env                    QA serverini ishga tushirish uchun env satri
#   Nosozlik (tools/qa/chaos.cjs): $QA_SANDBOX_ROOT/fault faylida fail | slow:<ms> | empty | garbage | die —
#   cpanel-state shim'i har chaqiruv/so'rovda o'qiydi (fayl yo'q — oddiy ish). Shim `up` paytida yoziladi.
#
# QA serveri: eval "$(tools/qa/sandbox.sh env)"; OFFICE_PORT=7781 node server.js
#   HOME soxta bo'ladi → PATH boshiga $HOME/.local/bin (shim'lar) tushadi:
#   cpanel-state  — haqiqiysini chaqiradi, cp-qa-sandbox uchun holatni override qiladi
#   cpanel-wake   — faqat log (haqiqiy Claude ochilmaydi)
#   cpanel        — faqat log + bo'sh cp-qa-opened sessiyasi ("Ofis ochish" testi)
#   cpanel-sessions — haqiqiysi (o'qish)
#   tmux          — haqiqiy tmux, lekin alohida socket'da (`-L qa-co`): QA serveri va real cpanel-state
#                   faqat sandbox sessiyalarini ko'radi, jonli cp-* ofislar umuman ko'rinmaydi (security Q1)
# Perf o'lchovlari (PF-S) haqiqiy HOME bilan qilinadi — shim narxi raqamlarga qo'shilmasin.
# Sandbox pane'lari bilan qo'lda ishlash: tmux -L qa-co ... (masalan capture-pane -p -t %3)
set -eu
REAL_HOME="${QA_REAL_HOME:-$HOME}"
# Bir nechta mustaqil sandbox: har jamoa o'z ROOT va socket'ini oladi (masalan QA_SANDBOX_ROOT=/tmp/ta2-sb QA_TMUX_SOCK=ta2).
# ROOT faqat /tmp ostida va bo'sh bo'lmasligi kerak (down uni o'chiradi).
ROOT="${QA_SANDBOX_ROOT:-/tmp/qa-co}"
case "$ROOT" in /tmp/?*) ;; *) echo "QA_SANDBOX_ROOT faqat /tmp/<nom> bo'lishi mumkin: '$ROOT'" >&2; exit 1 ;; esac
case "$ROOT" in *..*) echo "QA_SANDBOX_ROOT'da '..' bo'lmasin" >&2; exit 1 ;; esac
QH="$ROOT/home"
PROJ="$ROOT/proj"
# Ofis (tmux sessiya) nomi: standart cp-qa-sandbox; QA_SANDBOX_SESS bilan faqat cp-qa-* yoki cp-demo-* (fleet demo)
SESS="${QA_SANDBOX_SESS:-cp-qa-sandbox}"
[[ "$SESS" =~ ^cp-(qa|demo)-[a-z0-9-]{1,32}$ ]] || { echo "QA_SANDBOX_SESS faqat cp-qa-<nom> yoki cp-demo-<nom>: '$SESS'" >&2; exit 1; }
REPO="${SESS#cp-}"
FOREIGN=qa-foreign
ROLES=(team-lead system-architect project-manager business-analyst backend-developer frontend-developer qa-engineer database-engineer database-architect security-engineer ui-ux-designer technical-artist)
COLORS=(yellow colour39 magenta cyan blue green colour177 colour208 colour141 red colour45 colour214)
SOCK="${QA_TMUX_SOCK:-qa-co}"
case "$SOCK" in ""|default) echo "QA_TMUX_SOCK='$SOCK' ruxsat etilmaydi (haqiqiy tmux serveri)" >&2; exit 1 ;; esac
# Haqiqiy tmux yo'li — shim katalogini PATH'dan chiqarib topiladi (aks holda shim o'zini chaqiradi)
REAL_TMUX="${QA_REAL_TMUX:-$(PATH="$(printf '%s' "$PATH" | tr ':' '\n' | grep -vxF "$QH/.local/bin" | paste -sd:)" command -v tmux)}"
[ -x "$REAL_TMUX" ] || { echo "tmux topilmadi" >&2; exit 1; }
# tmux socket katalogi ham sandbox ichida: shim yo'qolsa ham (masalan boshqa birov `down` qilsa) server
# haqiqiy tmux binarini chaqirib jonli serverga ulana olmaydi. TMUX bo'shatiladi (aks holda tmux $TMUX socket'iga ulanadi).
TMUXDIR="$ROOT/tmux"
T() { TMUX= TMUX_TMPDIR="$TMUXDIR" "$REAL_TMUX" -L "$SOCK" "$@"; }

FIXDIR="$(cd "$(dirname "$0")/../.." && pwd)/test/fixtures/permission"

pane_of() { T list-panes -s -t "$SESS" -F '#{pane_id}|#{@role}|#{window_name}' | awk -F'|' -v r="$1" '$2==r || $3==r {print $1; exit}'; }

mk_home() {
  mkdir -p "$QH/.local/bin" "$QH/.config/cpanel" "$QH/.cache/cpanel" "$QH/.claude/sessions" "$ROOT/sandbox/state" "$ROOT/shots"
  [ -f "$REAL_HOME/.config/cpanel/models.json" ] && cp "$REAL_HOME/.config/cpanel/models.json" "$QH/.config/cpanel/models.json"
  : > "$QH/.cache/cpanel/notifications.jsonl"
  # tmux shim: server, cpanel-state va boshqa shim'lar faqat qa-co socket'ini ko'radi
  mkdir -p "$TMUXDIR"; chmod 700 "$TMUXDIR"
  printf '#!/bin/sh\nTMUX= TMUX_TMPDIR="%s" exec "%s" -L "%s" "$@"\n' "$TMUXDIR" "$REAL_TMUX" "$SOCK" > "$QH/.local/bin/tmux"
  # cpanel-state shim: haqiqiysini chaqiradi; cp-qa-sandbox agentlari holatini $ROOT/sandbox/state/<rol> dan override qiladi.
  # Ikkala rejim: `cpanel-state <sess>` (qator) va `cpanel-state --all --json` (JSON).
  cat > "$QH/.local/bin/cpanel-state" <<EOF
#!/usr/bin/env python3
import json, os, subprocess, sys, time
SESS, D = "$SESS", "$ROOT/sandbox/state"
# QA-FAULT: chaos testi uchun nosozlik ($ROOT/fault): fail | slow:<ms> | empty | garbage | die
def fault():
    try:
        f = open("$ROOT/fault").read().strip()
    except OSError:
        return ""
    if f.startswith("slow:"):
        try:
            time.sleep(min(int(f[5:]), 60000) / 1000)
        except ValueError:
            pass
        return ""
    return f
GARBAGE = "qa-garbage {{{ not json |||\\n"
env = dict(os.environ, HOME="$REAL_HOME")
if env.get("XDG_CONFIG_HOME", "").startswith("$QH"):
    env.pop("XDG_CONFIG_HOME")
def ov(role):
    try:
        st, _, what = open(os.path.join(D, role)).read().rstrip("\\n").partition("\\t")
        return st, what
    except OSError:
        return None
def fix_json(out):
    try:
        data = json.loads(out)
    except ValueError:
        return out
    for a in (data.get("offices", {}).get(SESS) or {}).get("agents", []):
        o = ov(a.get("role", ""))
        if o:
            a["state"] = o[0]
            if o[1]: a["what"] = o[1]
    return json.dumps(data) + "\\n"
REAL = "$REAL_HOME/.local/bin/cpanel-state"
if "--serve" in sys.argv[1:]:
    # Uzoq yashovchi rejim: stdin qatori → bola → bitta JSON qator, override bilan, darhol flush
    child = subprocess.Popen([REAL, *sys.argv[1:]], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True, env=env, bufsize=1)
    for req in sys.stdin:
        child.stdin.write(req); child.stdin.flush()
        line = child.stdout.readline()
        if not line:
            break
        f = fault()
        if f == "die":
            child.kill()
            sys.exit(1)
        bad = {"fail": json.dumps({"error": "qa fault"}) + "\\n", "empty": "\\n", "garbage": GARBAGE}.get(f)
        sys.stdout.write(bad if bad is not None else fix_json(line) if line.strip() else line); sys.stdout.flush()
    try:
        child.stdin.close()
    except OSError:
        pass
    sys.exit(child.wait())
f = fault()
if f in ("fail", "die"):
    sys.stderr.write("qa fault: " + f + "\\n")
    sys.exit(1)
if f == "empty":
    sys.exit(0)
if f == "garbage":
    sys.stdout.write(GARBAGE)
    sys.exit(0)
r = subprocess.run([REAL, *sys.argv[1:]], capture_output=True, text=True, env=env)
sys.stderr.write(r.stderr)
out = r.stdout
if "--json" in sys.argv[1:]:
    out = fix_json(out)
elif sys.argv[1:2] == [SESS]:
    lines = []
    for line in out.splitlines():
        f = line.split("|")
        o = ov(f[0]) if len(f) > 4 else None
        if o:
            f[2] = o[0]
            if o[1]: f[4] = o[1]
            if o[0] in ("busy", "waiting"): f[3] = "5s"
        lines.append("|".join(f))
    out = "\\n".join(lines) + ("\\n" if lines else "")
sys.stdout.write(out)
sys.exit(r.returncode)
EOF
  cat > "$QH/.local/bin/cpanel-wake" <<EOF
#!/usr/bin/env bash
echo "\$(date +%T) cpanel-wake \$*" >> "$ROOT/calls.log"
p=""; while [ \$# -gt 0 ]; do [ "\$1" = --pane ] && p="\$2"; shift; done
[ -n "\$p" ] && TMUX= TMUX_TMPDIR="$TMUXDIR" "$REAL_TMUX" -L "$SOCK" send-keys -t "\$p" 'echo QA-WOKE' Enter
exit 0
EOF
  cat > "$QH/.local/bin/cpanel" <<EOF
#!/usr/bin/env bash
echo "\$(date +%T) cpanel \$*" >> "$ROOT/calls.log"
TMUX= TMUX_TMPDIR="$TMUXDIR" "$REAL_TMUX" -L "$SOCK" has-session -t cp-qa-opened 2>/dev/null || TMUX= TMUX_TMPDIR="$TMUXDIR" "$REAL_TMUX" -L "$SOCK" new-session -d -s cp-qa-opened -c "\${1:-/tmp}" 'bash --norc'
echo "OFFICE=cp-qa-opened"
EOF
  cat > "$QH/.local/bin/cpanel-sessions" <<EOF
#!/usr/bin/env bash
HOME="$REAL_HOME" exec "$REAL_HOME/.local/bin/cpanel-sessions" "\$@"
EOF
  chmod +x "$QH/.local/bin/"*
}

up() {
  local n="${1:-4}"; [ "$n" -ge 1 ] && [ "$n" -le 12 ] || { echo "N 1..12" >&2; exit 1; }
  T has-session -t "$SESS" 2>/dev/null && { echo "$SESS allaqachon bor (avval: down)" >&2; exit 1; }
  mk_home
  mkdir -p "$PROJ"; [ -d "$PROJ/.git" ] || { git -C "$PROJ" init -q -b qa-branch && git -C "$PROJ" -c user.name=qa -c user.email=qa@local commit -q --allow-empty -m init; }
  local roles=("${ROLES[@]:0:$n}")
  T new-session -d -s "$SESS" -n "${roles[0]}" -c "$PROJ" -x 160 -y 45 "env PS1='qa-${roles[0]}\$ ' bash --norc"
  T set -t "$SESS" base-index 1
  for r in "${roles[@]:1}"; do T new-window -d -t "$SESS:" -n "$r" -c "$PROJ" "env PS1='qa-$r\$ ' bash --norc"; done
  T new-window -d -t "$SESS:" -n "srv:echo" -c "$PROJ" "while :; do echo \"qa-srv \$(date +%T)\"; sleep 1; done"
  T new-window -d -t "$SESS:" -n "srv:dead" -c "$PROJ" "echo 'qa: xato bilan tugadi'; sleep 2; exit 1"
  T set -w -t "$SESS:srv:dead" remain-on-exit on
  T move-window -r -t "$SESS"
  T set -t "$SESS" @roles "${roles[*]} "
  T set -t "$SESS" @dir "$PROJ"
  local i=0
  for r in "${roles[@]}"; do
    local p; p="$(pane_of "$r")"
    T set -p -t "$p" @role "$r"
    T set -p -t "$p" @color "${COLORS[$i]}"
    T set -p -t "$p" @model opus
    T set -p -t "$p" @label "$((i + 1)) $r (opus)"
    T set -p -t "$p" @launch "echo QA-LAUNCH __MODEL__"
    # Soxta HOME'dagi sessiya yozuvi: model almashtirish yo'li uchun (haqiqiy ~/.claude/sessions ga tegilmaydi)
    local pid; pid="$(T display -p -t "$p" '#{pane_pid}')"
    printf '{"pid":%s,"name":"%s-%s","sessionId":"00000000-0000-4000-8000-%012d","cwd":"%s","status":"idle"}\n' "$pid" "$REPO" "$r" "$i" "$PROJ" > "$QH/.claude/sessions/$pid.json"
    i=$((i + 1))
  done
  T has-session -t "$FOREIGN" 2>/dev/null || T new-session -d -s "$FOREIGN" "env PS1='qa-foreign\$ ' bash --norc"
  echo "OK: $SESS ($n rol + 2 servis), $FOREIGN. Server: eval \"\$($0 env)\"; OFFICE_PORT=7781 node server.js"
}

# Sandbox HOME bilan ishlayotgan jarayonlar (QA serverlari) — ular bor paytda sandbox o'chirilmaydi
qa_servers() {
  for e in /proc/[0-9]*/environ; do
    tr '\0' '\n' 2>/dev/null < "$e" | grep -qx "HOME=$QH" 2>/dev/null || continue
    local pid="${e#/proc/}"; pid="${pid%/environ}"
    [ "$pid" = "$$" ] && continue
    printf '%s %s\n' "$pid" "$(tr '\0' ' ' < /proc/$pid/cmdline 2>/dev/null | cut -c1-80)"
  done
}

down() {
  local running; running="$(qa_servers)"
  if [ -n "$running" ] && [ "${1:-}" != --force ]; then
    echo "Sandbox hozir ishlatilmoqda — down rad etildi. Sandbox HOME bilan ishlayotgan jarayonlar:" >&2
    echo "$running" >&2
    echo "Egasi bilan kelishing; ularni to'xtating yoki: $0 down --force" >&2
    exit 1
  fi
  T kill-server 2>/dev/null || true
  rm -rf "$QH" "$PROJ" "$ROOT/sandbox" "$TMUXDIR"
  rmdir "$ROOT" 2>/dev/null || true
  echo "OK: sandbox o'chirildi (tmux -L $SOCK)"
}

# Eski (default socket'dagi) sandbox sessiyalari — faqat aniq nom bilan; boshqa birovniki bo'lishi mumkin, oldin egasidan so'rang
down_legacy() {
  for s in "$SESS" "$FOREIGN" cp-qa-opened; do "$REAL_TMUX" kill-session -t "=$s" 2>/dev/null && echo "o'chirildi (default socket): $s" || true; done
}

state() {
  local r="$1" st="$2" what="${3:-}"
  case "$st" in busy|waiting|idle|off) ;; *) echo "holat: busy|waiting|idle|off" >&2; exit 1 ;; esac
  local p; p="$(pane_of "$r")"; [ -n "$p" ] || { echo "rol topilmadi: $r" >&2; exit 1; }
  printf '%s\t%s\n' "$st" "$what" > "$ROOT/sandbox/state/$r"
  if [ "$st" = busy ] || [ "$st" = waiting ]; then T set -p -t "$p" @busy_since "$(date +%s)"; else T set -p -t "$p" @done_at "$(date +%s)"; fi
  [ -n "$what" ] && T set -p -t "$p" @what "$what"
  echo "OK: $r → $st"
}

helper() {
  local r="$1" type="$2" mode="${3:-on}" i=$((0))
  for x in "${ROLES[@]}"; do [ "$x" = "$r" ] && break; i=$((i + 1)); done
  local sid; sid="$(printf '00000000-0000-4000-8000-%012d' "$i")"
  local dir="$QH/.claude/projects/$(printf '%s' "$PROJ" | sed 's/[^A-Za-z0-9]/-/g')/$sid/subagents"
  if [ "$mode" = off ]; then rm -f "$dir/qa-$type".*; echo "OK: $r yordamchisi $type olib tashlandi"; return; fi
  mkdir -p "$dir"
  printf '{"agentType":"%s","description":"qa test"}\n' "$type" > "$dir/qa-$type.meta.json"
  : > "$dir/qa-$type.jsonl"
  echo "OK: $r yordamchisi $type (10 daqiqa ko'rinadi; yangilash uchun qayta chaqiring)"
}

# Ruxsat dialogi fixture'i: Claude'siz sandbox'da server detektori pane matnidan dialogni topadi va ruxsat paneli chiqadi.
# Pane matnni ko'rsatib, kelgan har bir tugmani (Enter va strelkalar ham) hex ko'rinishida keys/<rol>.log ga yozadi.
permission() {
  local r="$1" fx="${2:-}" p f
  p="$(pane_of "$r")"; [ -n "$p" ] || { echo "rol topilmadi: $r" >&2; exit 1; }
  if [ "$fx" = off ]; then
    T send-keys -t "$p" C-c; T send-keys -t "$p" -l "clear"; T send-keys -t "$p" Enter
    state "$r" off >/dev/null; echo "OK: $r → dialog olib tashlandi, off"; return
  fi
  for f in "$fx" "$FIXDIR/$fx.txt" "$FIXDIR/$fx.ansi" "$FIXDIR/$fx"; do [ -f "$f" ] && break; f=""; done
  [ -n "$f" ] || { echo "fixture topilmadi: $fx (katalog: $FIXDIR)" >&2; ls "$FIXDIR" >&2; exit 1; }
  local log="$ROOT/sandbox/keys/$r.log"
  mkdir -p "$ROOT/sandbox/keys"; : > "$log"
  T send-keys -t "$p" C-c
  T send-keys -t "$p" -l "clear; cat '$f'; while IFS= read -r -s -n1 -d '' k; do printf '%s' \"\$k\" | od -An -tx1 >> '$log'; done"
  T send-keys -t "$p" Enter
  state "$r" waiting "ruxsat (fixture: $(basename "$f"))" >/dev/null
  echo "OK: $r → waiting, pane $p da $(basename "$f"); tugmalar: $0 keys $r"
}

case "${1:-}" in
  up) up "${2:-4}" ;;
  down) if [ "${2:-}" = --legacy ]; then down_legacy; else down "${2:-}"; fi ;;
  who) qa_servers ;;
  permission) permission "${2:-}" "${3:-}" ;;
  keys) cat "$ROOT/sandbox/keys/${2:-}.log" 2>/dev/null || echo "(tugma kelmagan)" ;;
  state) state "$2" "$3" "${4:-}" ;;
  helper) helper "$2" "$3" "${4:-on}" ;;
  pane) if [ "$2" = foreign ]; then T display -p -t "$FOREIGN" '#{pane_id}'; else pane_of "$2"; fi ;;
  status) HOME="$QH" PATH="$QH/.local/bin:$PATH" "$QH/.local/bin/cpanel-state" "$SESS" ;;
  env)
    # Sandbox ishlamayotgan bo'lsa server haqiqiy tmux/HOME bilan jim ishga tushmasin: PATH ataylab buziladi,
    # `eval "$(sandbox.sh env)"; node server.js` da `node` topilmaydi va xato chiqadi.
    if [ ! -x "$QH/.local/bin/tmux" ] || ! T has-session -t "=$SESS" 2>/dev/null; then
      echo "sandbox ishlamayapti (avval: $0 up)" >&2
      echo "echo 'QA sandbox ishlamayapti — avval: tools/qa/sandbox.sh up' >&2; export PATH=/qa-sandbox-not-up; false"
      exit 1
    fi
    echo "export TMUX='' TMUX_TMPDIR='$TMUXDIR' QA_SANDBOX_ROOT='$ROOT' QA_TMUXDIR='$TMUXDIR' QA_REAL_HOME='$REAL_HOME' QA_REAL_TMUX='$REAL_TMUX' QA_TMUX_SOCK='$SOCK' HOME='$QH' XDG_CONFIG_HOME='$QH/.config' OFFICE_MODELS_FILE='$QH/.config/cpanel/models.json' PATH='$QH/.local/bin:$PATH' OFFICE_NOTIF_FILE='$QH/.cache/cpanel/notifications.jsonl'" ;;
  *) sed -n '2,20p' "$0" | sed 's/^# \{0,1\}//'; exit 1
esac
