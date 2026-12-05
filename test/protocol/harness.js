"use strict";
// Protokol testlari uchun haqiqiy server modullari yig'indisi: attachWs + state-poller + state-source + sessions +
// pane-mirror + actions + notifs + permission-wire. Tashqi dunyo (tmux, cpanel-*, ~/.claude) — soxta, vaqtinchalik
// papkada. Port 0 (tasodifiy), 127.0.0.1. Klient — haqiqiy `ws` WebSocket, kelgan har xabar yig'iladi.
const fs = require("fs");
const os = require("os");
const path = require("path");
const http = require("http");
const { EventEmitter } = require("events");
const WebSocket = require("ws");
// Haqiqiy ~/.cache/claude-office-guest.json hech qachon o'qilmasin: standart yo'l (modul yuklanganda env'dan) — mavjud
// bo'lmagan vaqtinchalik fayl; har server baribir o'z temp faylini `file` bilan oladi
process.env.OFFICE_GUEST_SHARE_FILE = path.join(os.tmpdir(), `co-proto-share-${process.pid}`, "yoq.json");
// cpanel-state --serve bolasi ishga tushmaydi: createSource serve'siz (= OFFICE_STATE_SERVE=0, bir martalik --all --json)
process.env.OFFICE_STATE_SERVE = "0";
const { attachWs } = require("../../server/ws");
const { createPoller } = require("../../server/state-poller");
const { createSource } = require("../../server/state-source");
const { createSessions } = require("../../server/sessions");
const { createMirror } = require("../../server/pane-mirror");
const { createActions } = require("../../server/actions");
const { createNotifs } = require("../../server/notifs");
const { createPermissionEnricher, createAnswerHandler } = require("../../server/permission-wire");
const { guestView } = require("../../server/auth");
const { createGuestShare } = require("../../server/guest-share");
const { createServiceWatcher, composeEnrich } = require("../../server/service-watch");
const { createOfficeCloser } = require("../../server/office-close");
const { createV2 } = require("../../server/protocol/v2");
const { createV3 } = require("../../server/protocol/v3");
const { tmuxRuntime } = require("../helpers");

const FX = path.join(__dirname, "..", "fixtures", "permission");
const fx = (name) => fs.readFileSync(path.join(FX, name), "utf8");
const SESSION_ID = "0b8e7a52-6c1d-4f3e-9a11-2f5d3c4b5a69";

// shart bajarilguncha kutish (ko'pi bilan 2 s — test osilib qolmasin)
async function until(cond, what = "shart") {
  for (const end = Date.now() + 2000; !cond(); await new Promise((r) => setTimeout(r, 3))) {
    if (Date.now() > end) throw new Error(`until: vaqt tugadi (${what})`);
  }
}
const tick = (ms = 30) => new Promise((r) => setTimeout(r, ms));

// Soxta CLOSE_CMD (cpanel-office o'rniga, sh skript): chiqishi cpanel-office close bilan bir xil — bitta JSON qator.
// cp-a (band xodimlar) — --force'siz kod 3 busy; boshqa ma'lum ofis — yopiladi (nomi closed fayliga, ro'yxatdan chiqadi);
// noma'lum — kod 2. Har chaqiruv argumentlari calls fayliga
function fakeCloseCmd(tmp) {
  const cmd = path.join(tmp, "cpanel-office");
  const calls = path.join(tmp, "close-calls.log");
  const closed = path.join(tmp, "closed.txt");
  fs.writeFileSync(cmd, `#!/bin/sh
{ printf '%s' "$CPANEL_CLOSE_BY"; for a in "$@"; do printf '\\t%s' "$a"; done; printf '\\n'; } >> '${calls}'
case "$2" in
  cp-a)
    if [ "$3" != "--force" ]; then echo '{"ok":false,"err":"busy","busy":["team-lead","coder","qa"]}'; exit 3; fi ;;
  cp-secret) ;;
  *) echo '{"ok":false,"err":"unknown"}'; exit 2 ;;
esac
echo "$2" >> '${closed}'
echo "{\\"ok\\":true,\\"office\\":\\"$2\\"}"
`, { mode: 0o755 });
  const lines = (f) => (fs.existsSync(f) ? fs.readFileSync(f, "utf8").split("\n").filter(Boolean) : []);
  return { cmd, calls: () => lines(calls), closed: () => new Set(lines(closed)) };
}

// Soxta tmux/cpanel dunyosi: ofislar cp-a (3 agent + servis) va cp-secret (mehmonga ulashilmagan)
function createWorld(tmp, closer = null) {
  const repo = path.join(tmp, "repo");
  fs.mkdirSync(path.join(repo, ".git"), { recursive: true });
  fs.writeFileSync(path.join(repo, ".git", "HEAD"), "ref: refs/heads/feature/secret-branch\n");
  const tok = (n) => ({ today: n, convo: n * 4, ctx: 40, helpers_today: 1, split: [n, 2, 3] });
  const w = {
    repo,
    offices: ["cp-a", "cp-secret"],
    agents: {
      "cp-a": [
        { role: "team-lead", pane: "%1", state: "waiting", since: "2m", what: "Bash(curl -sI https://example.com)", tokens: tok(1200) },
        { role: "coder", pane: "%2", state: "busy", since: "10s", what: "Edit /home/u/secret/ws.js: fix", tokens: tok(300) },
        { role: "qa", pane: "%3", state: "waiting", since: "1m", what: "", tokens: tok(0) },
      ],
      "cp-secret": [{ role: "team-lead", pane: "%5", state: "idle", since: "1h", what: "", tokens: tok(5) }],
    },
    // servis ishlab turibdi; stopService() — running true -> false (bildirishnoma hodisasi)
    services: { "cp-a": [{ name: "app", pane: "%9", dead: false, code: "" }] },
    // permission enricher/answer capture'i (80 qator)
    captures: { "%1": fx("bash-curl.txt"), "%3": fx("idle-3opt.txt") },
    // pane-mirror ekrani: [cols, rows, cx, cy, cursor, dead, matn]
    screens: { "%1": [80, 24, 3, 5, 1, 0, "$ claude\n> salom"], "%9": [80, 24, 0, 0, 0, 1, "Pane is dead"] },
    current: { "%1": "claude", "%2": "claude", "%3": "zsh", "%5": "claude" },
    sessionsOut: "11111111-2222-4333-8444-555555555555\t2h\tBirinchi suhbat\n",
    failSendKeys: new Set(),
    calls: [], // [cmd, ...args]
  };
  // yopilgan (soxta CLOSE_CMD) ofislar ro'yxatdan chiqadi
  const live = () => (closer ? w.offices.filter((s) => !closer.closed().has(s)) : w.offices);
  const paneSess = (p) => Object.keys(w.agents).find((s) => w.agents[s].some((a) => a.pane === p))
    || Object.keys(w.services).find((s) => w.services[s].some((x) => x.pane === p));
  const role = (p) => (Object.values(w.agents).flat().find((a) => a.pane === p) || {}).role || "";
  const screen = (p) => w.screens[p] || [80, 24, 0, 0, 1, 0, ""];
  const dims = (p) => screen(p).slice(0, 6).join(" ");

  // tmux (exec.tmux kabi: xato bo'lsa "")
  async function tmux(...args) {
    w.calls.push(["tmux", ...args]);
    const [cmd] = args;
    const t = args[args.indexOf("-t") + 1];
    if (cmd === "list-panes") {
      return Object.entries(w.agents).flatMap(([sess, list]) => list.map((a, i) =>
        [sess, "1", String(i), i === 0 ? "1" : "0", a.pane, "#7aa2f7", "opus", w.repo, `${a.role} (opus)`].join("\t"))).join("\n") + "\n";
    }
    if (cmd === "list-windows") {
      const rows = [];
      for (const [sess, list] of Object.entries(w.services)) for (const s of list) rows.push([sess, "@9", s.dead ? "1" : "0", s.code, s.pane, `srv:${s.name}`].join("\t"));
      for (const [sess, list] of Object.entries(w.agents)) rows.push([sess, "@1", "0", "", list[0].pane, list[0].role].join("\t"));
      return rows.join("\n") + "\n";
    }
    if (cmd === "show") {
      const opt = args[args.length - 1];
      if (opt === "@role") return role(t) + "\n";
      if (opt === "@launch") return "claude --model __MODEL__\n";
      if (opt === "@label") return `${role(t)} (opus)\n`;
      if (opt === "@grid") return "0\n";
      if (opt === "window-size") return "latest\n";
      return "";
    }
    if (cmd === "display") {
      const fmt = args[4];
      // tarix oralig'i (-S) — boshqa matn (haqiqiy tmux kabi), aks holda mirror dedupe qiladi
      if (args.includes(";")) return `${dims(t)}\n${screen(t)[6]}${args.includes("-S") ? `\n[tarix ${args[args.indexOf("-S") + 1]}]` : ""}`;
      if (fmt === "#{pane_current_command}") return (w.current[t] || "") + "\n";
      if (fmt === "#{pane_id}") return t + "\n";
      if (fmt.startsWith("#{window_id}")) return `@1 1 120 40 ${paneSess(t)}\n`;
      if (fmt.startsWith("#{mouse_any_flag}")) return "0 500\n";
      return dims(t) + "\n";
    }
    // ruxsat aniqlash (adapter detectPermission: 80 qator, -E siz) — captures; qolgani (ko'zgu) — ekran
    if (cmd === "capture-pane") return args.includes("-80") && !args.includes("-E") ? w.captures[t] || "" : screen(t)[6];
    return "";
  }

  // exec.runFull kabi: {ok, stdout, stderr, timedOut, code}, throw qilmaydi
  async function runFull(cmd, args = []) {
    const ok = (stdout = "") => ({ ok: true, stdout, stderr: "", timedOut: false, code: null });
    const fail = (stderr = "xato") => ({ ok: false, stdout: "", stderr, timedOut: false, code: null });
    if (cmd === "tmux") {
      const t = args[args.indexOf("-t") + 1];
      if (args[0] === "list-sessions") {
        w.calls.push(["tmux", ...args]);
        return ok([...live(), "boshqa-sessiya"].join("\n") + "\n");
      }
      if (args[0] === "capture-pane") {
        w.calls.push(["tmux", ...args]);
        return w.captures[t] ? ok(w.captures[t]) : fail();
      }
      if (args[0] === "send-keys") {
        w.calls.push(["tmux", ...args]);
        if (w.failSendKeys.has(t)) return fail("pane yopilgan");
        if (args.includes("/exit")) w.current[t] = "zsh";
        if (args.some((a) => /^clear; /.test(a))) w.current[t] = "claude";
        // ruxsat javobi: dialog yopiladi, agent ishga tushadi
        if (args.includes("-l") && w.captures[t] && args[args.length - 1] === "1") {
          w.captures[t] = fx("after-answer.txt");
          const a = Object.values(w.agents).flat().find((x) => x.pane === t);
          if (a) a.state = "busy";
        }
        return ok();
      }
      return ok(await tmux(...args));
    }
    w.calls.push([cmd, ...args]);
    if (cmd === "cpanel-state" && args[0] === "--all") {
      const offices = {};
      for (const s of live()) offices[s] = { agents: w.agents[s] };
      return ok(JSON.stringify({ offices }));
    }
    if (cmd === "cpanel-sessions") return ok(w.sessionsOut);
    if (cmd === "cpanel-wake") return ok();
    return { ok: false, stdout: "", stderr: "", timedOut: false, code: "ENOENT" };
  }
  const run = (cmd, args, opts) => runFull(cmd, args, opts).then((r) => r.stdout);

  // child_process.spawn o'rniga (actions.open -> cpanel)
  function spawn(cmd, args) {
    w.calls.push([cmd, ...args]);
    const p = new EventEmitter();
    p.stdout = new EventEmitter();
    p.stderr = new EventEmitter();
    setImmediate(() => {
      p.stdout.emit("data", "OFFICE=cp-a\n");
      p.emit("close", 0);
    });
    return p;
  }

  return Object.assign(w, { tmux, runFull, run, spawn });
}

// ~/.claude o'rniga: tirik sessiya (pid — shu jarayon) va bitta faol subagent
function fakeClaudeDir(tmp, cwd) {
  const dir = path.join(tmp, "claude");
  fs.mkdirSync(path.join(dir, "sessions"), { recursive: true });
  fs.writeFileSync(path.join(dir, "sessions", "1.json"), JSON.stringify({ pid: process.pid, name: "a-team-lead", sessionId: SESSION_ID, cwd }));
  const sub = path.join(dir, "projects", cwd.replace(/[^A-Za-z0-9]/g, "-"), SESSION_ID, "subagents");
  fs.mkdirSync(sub, { recursive: true });
  fs.writeFileSync(path.join(sub, "t1.meta.json"), JSON.stringify({ agentType: "tester", description: "maxfiy vazifa tavsifi" }));
  fs.writeFileSync(path.join(sub, "t1.jsonl"), "{}\n");
  return dir;
}

const NOTIF = (i) => JSON.stringify({ id: `17960174${i}.27%1`, ts: 1796017400 + i, sess: "cp-a", pane: "%1", role: "team-lead", msg: `✓ team-lead tugatdi ${i}`, warn: false });

// guest — mehmon serveri (OFFICE_GUEST=1 kabi). Mehmonda ham enricher va guestShare ulanadi: guestView permission'ni,
// poller esa guestShare'ni mehmondan yashirishi shu orqali tekshiriladi (index.js mehmon rejimida ikkalasini ham
// ulamaydi — bu yerda qat'iyroq). guestShare fayli — temp papkada, boshida yo'q (writeGuestShare yozadi)
async function startServer({ guest = false, guestAuthed = () => true, maxGuests, maxPerIp } = {}) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "co-proto-"));
  const closeCmd = fakeCloseCmd(tmp);
  const world = createWorld(tmp, closeCmd);
  const warns = [];
  const warn = (s) => warns.push(String(s));
  const sessions = createSessions({ claudeDir: fakeClaudeDir(tmp, world.repo) });
  // index.js kabi: bitta runtime (haqiqiy tmux-cpanel adapteri, soxta exec/spawn) hamma modulga beriladi
  const runtime = tmuxRuntime({
    runFull: world.runFull, run: world.run, tmux: world.tmux, tmuxNow: world.tmux, spawn: world.spawn, sleep: async () => {}, warn,
  }, { commands: { state: "cpanel-state" } });
  const source = createSource({ runtime, sessions });
  const shareFile = path.join(tmp, "claude-office-guest.json");
  // index.js kabi: permission enricher + servis kuzatuvchisi (to'xtash -> notifs.add). Mehmonda ham ulanadi (qat'iyroq)
  let notifs = null;
  const serviceWatch = createServiceWatcher({ onEvents: (items) => { if (notifs) notifs.add(items); } });
  const poller = createPoller({
    source, interval: 5000, warn,
    guestShare: createGuestShare({ file: shareFile, warn }).read,
    guestView: (s, o) => guestView(s, { showBranch: false, ...o }),
    enrich: composeEnrich([createPermissionEnricher({ runtime }), serviceWatch.observe], { warn }),
    guestOffices: guest ? ["cp-a"] : null,
    wires: { 2: createV2(runtime.legacyPaneMap), 3: createV3() }, // index.js kabi: v2 (agentId -> pane) va v3 chekkalari
  });
  const audits = [];
  const answerPermission = createAnswerHandler({ runtime, audit: (r) => audits.push(r), log: warn });
  const actions = createActions({ runtime, sessions, poller, modelsFile: path.join(tmp, "models.json") });
  const notifFile = path.join(tmp, "notifications.jsonl");
  fs.writeFileSync(notifFile, NOTIF(1) + "\n" + NOTIF(2) + "\n");
  let api = null;
  notifs = createNotifs({ file: notifFile, pollMs: 60000, warn, onChange: (ch) => api.broadcastNotifs(ch, notifs.items()) });
  if (!guest) await notifs.start(); // index.js: mehmon rejimida bildirishnomalar kuzatilmaydi

  const server = http.createServer((req, res) => res.end("ok"));
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const port = server.address().port;
  api = attachWs({
    server, guest, guestAuthed, owner: false, home: tmp, poller, actions, answerPermission,
    notifs: { items: () => notifs.items() }, warn, port, runtime, legacy: runtime.legacyPaneMap,
    makeMirror: (send) => createMirror({ send, runtime, intervals: { fast: 5, active: 10, idle: 40, boost: 50, change: 100 } }),
    // index.js kabi: yopish faqat egasi serverida (haqiqiy exec, soxta CLOSE_CMD)
    closeOffice: guest ? null : createOfficeCloser({ runtime: tmuxRuntime({}, { commands: { close: closeCmd.cmd } }) }), info: warn,
    ...(maxGuests ? { maxGuests } : {}), ...(maxPerIp ? { maxPerIp } : {}),
  });

  const socks = [];
  // Klient: kelgan har kadr (xom va JSON) yig'iladi
  function connect({ origin = guest ? `http://127.0.0.1:${port}` : null, headers = {} } = {}) {
    const sock = new WebSocket(`ws://127.0.0.1:${port}/`, { ...(origin ? { origin } : {}), headers });
    socks.push(sock);
    const c = {
      sock, raw: [], msgs: [], status: null, closeCode: null,
      of: (t) => c.msgs.filter((m) => m.t === t),
      last: (t) => c.of(t).pop(),
      send: (obj) => sock.send(typeof obj === "string" ? obj : JSON.stringify(obj)),
      // shu paytdan keyin kelgan, cond'ga mos xabar
      next: async (t, cond = () => true) => {
        const from = c.msgs.length;
        let hit;
        await until(() => (hit = c.msgs.slice(from).find((m) => m.t === t && cond(m))), `"${t}" xabari`);
        return hit;
      },
      wait: async (t, cond = () => true) => {
        let hit;
        await until(() => (hit = c.msgs.find((m) => m.t === t && cond(m))), `"${t}" xabari`);
        return hit;
      },
    };
    sock.on("message", (data) => {
      const s = data.toString();
      c.raw.push(s);
      c.msgs.push(JSON.parse(s));
    });
    sock.on("error", () => {});
    sock.on("close", (code) => { c.closeCode = code; });
    c.opened = new Promise((resolve) => {
      sock.on("open", () => resolve("open"));
      sock.on("unexpected-response", (req, res) => { res.resume(); c.status = res.statusCode; resolve(res.statusCode); });
    });
    return c;
  }

  async function close() {
    for (const s of socks) s.terminate();
    for (const c of api.clients) c.ws.terminate();
    api.wss.close();
    poller.stop();
    notifs.stop();
    await new Promise((r) => server.close(r));
    await tick(5);
    fs.rmSync(tmp, { recursive: true, force: true });
  }

  const appendNotif = async (i) => {
    fs.appendFileSync(notifFile, NOTIF(i) + "\n");
    await notifs.check();
  };
  // rotate: yangi fayl (boshqa inode) — ro'yxat butunlay almashadi
  const rotateNotifs = async (...ids) => {
    const next = notifFile + ".new";
    fs.writeFileSync(next, ids.map(NOTIF).join("\n") + "\n");
    fs.renameSync(next, notifFile);
    await notifs.check();
  };

  // cpanel-office guest start kabi: faylni atomik yozadi, keyin poll (guestShare faqat tikda o'qiladi)
  const writeGuestShare = async (obj) => {
    fs.writeFileSync(shareFile + ".tmp", typeof obj === "string" ? obj : JSON.stringify(obj));
    fs.renameSync(shareFile + ".tmp", shareFile);
    await poller.kick("cp-a");
  };

  // cp-a servisi to'xtaydi (tmux list-windows: pane_dead=1), keyin poll — watcher hodisani notifs.add ga beradi
  const stopService = async (name = "app") => {
    s0(name).dead = true;
    s0(name).code = "1";
    await poller.kick("cp-a");
  };
  const s0 = (name) => world.services["cp-a"].find((x) => x.name === name);

  return { port, tmp, world, warns, audits, poller, api, notifs, connect, close, appendNotif, rotateNotifs, writeGuestShare, stopService, closeCalls: closeCmd.calls };
}

module.exports = { startServer, until, tick, fx };
