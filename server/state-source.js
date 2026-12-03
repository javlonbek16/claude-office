// Ofis holati manbasi (poller adapteri): listOffices() va fetchStates(sessList).
// fetchStates — yagona almashtirish nuqtasi: avval bitta `cpanel-state --all --json`, u ishlamasa
// (JSON xato, timeout, umumiy `error`) shu tikda eski usul — har ofisga `cpanel-state <sess>` matni.
"use strict";

const { STATE_CMD } = require("./config");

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
  const t = a.tokens || {};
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
    out.set(sess, o && !o.error && Array.isArray(o.agents) ? o.agents.map(mapJsonAgent) : null);
  }
  return out;
}

function createSource({ runFull, tmux, sessions, stateCmd = STATE_CMD }) {
  async function listOffices() {
    const r = await runFull("tmux", ["list-sessions", "-F", "#{session_name}"]);
    if (r.timedOut) return null; // oxirgi ro'yxat saqlanadi
    if (!r.ok) {
      // tmux serveri umuman yo'q — ofis ham yo'q; boshqa xato (socket, resurs) — oxirgi ro'yxat saqlanadi
      return /no server running|error connecting to|No such file or directory/i.test(r.stderr || "") ? [] : null;
    }
    return r.stdout.split("\n").filter((s) => s.startsWith("cp-"));
  }

  // Bitta ofis uchun agent qatorlari matn yo'li bilan; bo'sh yoki xato — null
  async function textRows(sess) {
    const r = await runFull(stateCmd, [sess]);
    const rows = r.ok ? parseTextRows(r.stdout) : [];
    return rows.length ? rows : null;
  }

  async function fetchRows(sessList) {
    const r = await runFull(stateCmd, ["--all", "--json"]);
    const all = r.ok ? parseAllJson(r.stdout, sessList) : null;
    if (all) return all;
    const out = new Map();
    await Promise.all(sessList.map(async (s) => out.set(s, await textRows(s))));
    return out;
  }

  // Agent qatorlariga tmux meta (model, rang), yordamchilar, servislar, papka va branch qo'shiladi
  async function assemble(sess, rows) {
    const [panesOut, winOut, cwd, live] = await Promise.all([
      tmux("list-panes", "-s", "-t", sess, "-F", "#{pane_id}|#{@label}|#{@color}|#{@model}"),
      tmux("list-windows", "-t", sess, "-F", "#{window_id}|#{window_name}|#{pane_dead}|#{pane_dead_status}|#{pane_id}"),
      tmux("display", "-p", "-t", `${sess}:1`, "#{pane_current_path}"),
      sessions.liveSessions(),
    ]);
    const meta = {};
    for (const line of panesOut.split("\n")) {
      const [pid, label, color, model] = line.split("|");
      if (pid) meta[pid] = { model: model || (/\(([^)]+)\)/.exec(label || "") || [])[1] || "", color };
    }
    const repo = sess.slice(3);
    const agents = await Promise.all(rows.map(async (r) => ({
      ...r, ...(meta[r.pane] || {}), helpers: await sessions.activeHelpers(live[`${repo}-${r.role}`]),
    })));
    const services = winOut
      .split("\n")
      .map((l) => l.split("|"))
      .filter((p) => (p[1] || "").startsWith("srv:"))
      .map(([, name, dead, code, pane]) => ({ name: name.slice(4), pane, running: dead !== "1", code }));
    const dir = cwd.trim();
    const branch = dir ? await gitBranch(dir) : "";
    return { sess, repo, dir, branch, agents, services };
  }

  async function gitBranch(dir) {
    const r = await runFull("git", ["-C", dir, "branch", "--show-current"]);
    return r.ok ? r.stdout.trim() : "";
  }

  // sessList -> Map<sess, state|null> (null — xato, poller oxirgi holatni saqlaydi)
  async function fetchStates(sessList) {
    if (!sessList.length) return new Map();
    const rows = await fetchRows(sessList);
    const out = new Map();
    await Promise.all(sessList.map(async (s) => {
      const r = rows.get(s);
      out.set(s, r ? await assemble(s, r) : null);
    }));
    return out;
  }

  return { listOffices, fetchStates };
}

module.exports = { createSource, parseTextRows, parseAllJson, mapJsonAgent };
