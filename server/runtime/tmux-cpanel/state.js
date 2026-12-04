// Ofis holatini o'qish (AgentRuntime listOffices/snapshot): tmux sessiyalari ro'yxati va `cpanel-state` natijasi.
// Avval bitta `cpanel-state --all --json` (serve berilgan bo'lsa — uzoq yashovchi `--serve` bolasidan bitta qator, u
// ishlamasa shu tikda bir martalik chaqiruv), natija yaroqsiz bo'lsa (JSON xato, timeout, umumiy `error`) shu tikda eski
// usul — har ofisga `cpanel-state <sess>` matni. Agent qatorlariga tmux meta (model, rang), servislar va papka qo'shiladi.
"use strict";

// Matn qatori: role|pane|state|when|what|today|total|ctx|helpers|parts...
function parseTextRows(out) {
  return out
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const [role, pane, state, when, what, today, total, ctx, helpers, ...parts] = line.split("|");
      const tokens = { today: +today || 0, total: +total || 0, ctx: +ctx || 0, helpers: +helpers || 0, parts: parts.map((n) => +n || 0) };
      return { role, pane, state, when, what, tokens };
    });
}

// JSON agenti -> matn yo'li bilan aynan bir xil shakl
function mapJsonAgent(a) {
  const t = (a.tokens && typeof a.tokens === "object") ? a.tokens : {};
  const str = (x) => (x == null ? "" : String(x));
  return {
    role: str(a.role), pane: str(a.pane), state: str(a.state), when: str(a.since), what: str(a.what),
    tokens: {
      today: +t.today || 0, total: +t.convo || 0, ctx: +t.ctx || 0, helpers: +t.helpers_today || 0,
      parts: (Array.isArray(t.split) ? t.split : []).map((n) => +n || 0),
    },
  };
}

// `--all --json` natijasi -> Map<sess, rows|null>; butunlay yaroqsiz bo'lsa null (matn yo'liga o'tiladi)
function parseAllJson(stdout, sessList) {
  let data;
  try { data = JSON.parse(stdout); } catch { return null; }
  if (!data || typeof data !== "object" || data.error || !data.offices || typeof data.offices !== "object") return null;
  const out = new Map();
  for (const sess of sessList) {
    const o = data.offices[sess];
    // obyekt bo'lmagan agent yozuvlari (null, satr) tashlanadi
    const agents = o && !o.error && Array.isArray(o.agents) ? o.agents.filter((a) => a && typeof a === "object") : null;
    out.set(sess, agents && agents.length ? agents.map(mapJsonAgent) : null);
  }
  return out;
}

// Tikda barcha ofislar uchun bitta `list-panes -a` va bitta `list-windows -a` (ofislar soniga bog'liq emas).
// Ajratgich — tab: tmux uni o'zgartirmaydi (\x1f kabi boshqaruv belgilari esa `\037` matniga aylanadi).
// Erkin matnli maydon (@label, window_name) oxirida — ichidagi `|` yoki tab qolgan qism bilan birlashtiriladi.
const SEP = "\t";
const PANES_FMT = ["#{session_name}", "#{window_index}", "#{pane_index}", "#{pane_active}", "#{pane_id}",
  "#{@color}", "#{@model}", "#{pane_current_path}", "#{@label}"].join(SEP);
const WINDOWS_FMT = ["#{session_name}", "#{window_id}", "#{pane_dead}", "#{pane_dead_status}", "#{pane_id}",
  "#{window_name}"].join(SEP);

// list-panes -a -> Map<sess, { meta: {pane: {model, color}}, cwd }>. cwd — avvalgi `display -t S:1` kabi
// 1-oynaning faol paneli; faol belgisi topilmasa 1-oynaning eng kichik pane indeksi. 1-oyna yo'q — "".
function parsePanes(out) {
  const res = new Map();
  for (const line of out.split("\n")) {
    const [sess, win, idx, active, pid, color, model, cwd, ...rest] = line.split(SEP);
    if (!pid) continue;
    const label = rest.join(SEP);
    let s = res.get(sess);
    if (!s) res.set(sess, (s = { meta: {}, cwd: "", w1: null }));
    s.meta[pid] = { model: model || (/\(([^)]+)\)/.exec(label) || [])[1] || "", color };
    if (win === "1") {
      const c = { active: active === "1", idx: +idx || 0, cwd: (cwd || "").trim() };
      const b = s.w1;
      if (!b || (c.active && !b.active) || (c.active === b.active && c.idx < b.idx)) s.w1 = c;
    }
  }
  for (const s of res.values()) {
    s.cwd = s.w1 ? s.w1.cwd : "";
    delete s.w1;
  }
  return res;
}

// list-windows -a -> Map<sess, services[]> (faqat `srv:` oynalar, avvalgi shakl va tartibda)
function parseWindows(out) {
  const res = new Map();
  for (const line of out.split("\n")) {
    const [sess, , dead, code, pane, ...rest] = line.split(SEP);
    const name = rest.join(SEP);
    if (!name.startsWith("srv:")) continue;
    if (!res.has(sess)) res.set(sess, []);
    res.get(sess).push({ name: name.slice(4), pane, running: dead !== "1", code });
  }
  return res;
}

// runFull/tmux — exec.js; stateCmd/tmuxCmd — config.runtime.commands; officePrefix — ofis nomi prefiksi (server/office-name.js);
// serve — state-serve.js createStateServe() yoki null (OFFICE_STATE_SERVE=0)
function createStateReader({ runFull, tmux, stateCmd, tmuxCmd, officePrefix, warn = () => {}, serve = null }) {
  let tmuxMissingWarned = false;
  async function listOffices() {
    const r = await runFull(tmuxCmd, ["list-sessions", "-F", "#{session_name}"]);
    if (r.timedOut) return null; // oxirgi ro'yxat saqlanadi
    // tmux o'rnatilmagan (ENOENT, stderr bo'sh) — ofis yo'q; bitta ogohlantirish
    if (!r.ok && r.code === "ENOENT") {
      if (!tmuxMissingWarned) warn("state-source: tmux topilmadi (ENOENT) — ofislar ro'yxati bo'sh");
      tmuxMissingWarned = true;
      return [];
    }
    if (r.ok) tmuxMissingWarned = false;
    if (!r.ok) {
      // tmux serveri umuman yo'q — ofis ham yo'q; boshqa xato (socket, resurs) — oxirgi ro'yxat saqlanadi
      return /no server running|error connecting to|No such file or directory/i.test(r.stderr || "") ? [] : null;
    }
    return r.stdout.split("\n").filter((s) => s.startsWith(officePrefix));
  }

  // Bitta ofis uchun agent qatorlari matn yo'li bilan; bo'sh yoki xato — null
  async function textRows(sess) {
    const r = await runFull(stateCmd, [sess]);
    const rows = r.ok ? parseTextRows(r.stdout) : [];
    return rows.length ? rows : null;
  }

  async function fetchRows(sessList) {
    let line = serve ? await serve.request() : null; // null — serve ishlamadi: shu tikda bir martalik chaqiruv
    if (line == null) {
      const r = await runFull(stateCmd, ["--all", "--json"]);
      line = r.ok ? r.stdout : null;
    }
    const all = line != null ? parseAllJson(line, sessList) : null;
    if (all) return all;
    const out = new Map();
    await Promise.all(sessList.map(async (s) => out.set(s, await textRows(s))));
    return out;
  }

  // Tik uchun barcha ofislarning tmux ma'lumoti — 2 ta exec (ofislar soniga bog'liq emas)
  async function tmuxSnapshot() {
    const [panesOut, winOut] = await Promise.all([
      tmux("list-panes", "-a", "-F", PANES_FMT),
      tmux("list-windows", "-a", "-F", WINDOWS_FMT),
    ]);
    return { panes: parsePanes(panesOut), services: parseWindows(winOut) };
  }

  // sessList -> { <sess>: {agents, dir, services} | null } (null — qator yo'q yoki xato; poller oxirgi holatni saqlaydi).
  // Agent = holat qatori + tmux meta (model, rang). tmux faqat kerak bo'lsa (kamida bitta ofisda qator bor) va bir marta
  async function snapshot(sessList) {
    const out = {};
    if (!sessList.length) return out;
    const rows = await fetchRows(sessList);
    const snap = sessList.some((s) => rows.get(s)) ? await tmuxSnapshot() : null;
    for (const s of sessList) {
      const r = rows.get(s);
      if (!r) {
        out[s] = null;
        continue;
      }
      const { meta, cwd: dir } = snap.panes.get(s) || { meta: {}, cwd: "" };
      out[s] = { agents: r.map((row) => ({ ...row, ...(meta[row.pane] || {}) })), dir, services: snap.services.get(s) || [] };
    }
    return out;
  }

  return { listOffices, snapshot };
}

module.exports = { createStateReader, parsePanes, parseWindows, PANES_FMT, WINDOWS_FMT, parseTextRows, parseAllJson, mapJsonAgent };
