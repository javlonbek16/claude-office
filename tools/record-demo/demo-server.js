// Demo server: the real client (public/) with a scripted fake office. No tmux, no cpanel, no real sessions —
// every name, path and message here is invented, so the result is safe to publish (README GIF, screenshots).
// Static files go through the real server/http.js handler (same CSP, same vendor whitelist); WebSocket speaks
// protocol v2 (docs/protocol-v2.md) with in-memory state that the recorder (index.js) changes step by step.
"use strict";

const http = require("http");
const path = require("path");
const { WebSocketServer } = require("ws");

const ROOT = path.join(__dirname, "..", "..");
const { createHttpHandler } = require(path.join(ROOT, "server", "http.js"));
const config = require(path.join(ROOT, "server", "config.js"));

// Ports used by the live office, QA and Funnel must never be taken by a demo run.
const FORBIDDEN_PORTS = new Set([7781, 7782, 7783, 7784, 7788, 7799, 8443]);

const SESS = "cp-demo-app";
const OFFICES = ["cp-demo-app", "cp-docs-site", "cp-mobile-shop"];

const tok = (today, ctx, helpers = 0) => ({
  today, total: today * 6, ctx, helpers,
  parts: [0.06, 0.18, 0.7, 0.06].map((k) => Math.round(today * k)),
});

/** Initial office: a mix of working, idle and sleeping staff. */
function initialOffice() {
  const agents = [
    { role: "team-lead", state: "busy", when: "2m", what: "SendMessage backend-developer", model: "opus", color: "colour208",
      tokens: tok(1_900_000, 58_000), helpers: [] },
    { role: "system-architect", state: "idle", when: "6m", what: "", model: "opus", color: "cyan", tokens: tok(820_000, 140_000), helpers: [] },
    { role: "backend-developer", state: "busy", when: "4m", what: "Agent coder · checkout API", model: "opus", color: "blue",
      tokens: tok(1_250_000, 96_000, 260_000), helpers: [{ type: "coder", desc: "checkout API" }, { type: "tester", desc: "npm test checkout" }] },
    { role: "frontend-developer", state: "idle", when: "3m", what: "", model: "opus", color: "yellow", tokens: tok(640_000, 72_000), helpers: [] },
    { role: "qa-engineer", state: "off", when: "", what: "", model: "sonnet", color: "green", tokens: tok(310_000, 24_000), helpers: [] },
    { role: "database-engineer", state: "off", when: "", what: "", model: "sonnet", color: "colour141", tokens: tok(150_000, 18_000), helpers: [] },
    { role: "ui-ux-designer", state: "busy", when: "1m", what: "Edit design/checkout.md", model: "opus", color: "magenta",
      tokens: tok(420_000, 51_000), helpers: [] },
    { role: "security-engineer", state: "idle", when: "9m", what: "", model: "opus", color: "red", tokens: tok(210_000, 33_000), helpers: [] },
  ].map((a, i) => ({ ...a, pane: `%${i + 1}` }));
  const services = [
    { name: "api", pane: "%20", running: true, code: null },
    { name: "web", pane: "%21", running: true, code: null },
    { name: "worker", pane: "%22", running: true, code: null },
  ];
  return { sess: SESS, repo: "demo-app", dir: "/home/demo/projects/demo-app", branch: "feat/checkout", agents, services };
}

function initialNotifs(now = Date.now() / 1000) {
  const n = (id, ago, role, msg, kind) => ({
    id, ts: Math.round(now - ago), sess: SESS, office: SESS, pane: "%1", role, msg, warn: kind === "permission", kind,
    key: `${SESS}:${role}:${kind}`,
  });
  return [
    n("d1", 3600, "qa-engineer", "qa-engineer ishini tugatdi", "done"),
    n("d2", 1500, "system-architect", "system-architect ishini tugatdi", "done"),
    n("d3", 600, "ui-ux-designer", "ui-ux-designer ishini tugatdi", "done"),
  ];
}

/** Fake Claude Code screen for the terminal mirror (ANSI, rows of text). */
function screenFor(agent, cols = 100, rows = 30) {
  const dim = (s) => `\x1b[2m${s}\x1b[0m`, bold = (s) => `\x1b[1m${s}\x1b[0m`, clay = (s) => `\x1b[38;5;173m${s}\x1b[0m`;
  const green = (s) => `\x1b[32m${s}\x1b[0m`;
  const lines = [
    clay("✻ ") + bold("Claude Code") + dim("  ·  demo-app  ·  feat/checkout"),
    "",
    bold("> ") + (agent.lastTask || "Review the checkout flow and keep the API contract in sync"),
    "",
    clay("● ") + "Reading the existing checkout components…",
    dim("  ⎿  Read src/checkout/CartSummary.tsx (128 lines)"),
    dim("  ⎿  Read src/api/orders.ts (94 lines)"),
    "",
    clay("● ") + "Plan:",
    "  1. Add the promo-code field to " + bold("CartSummary"),
    "  2. Validate the code with " + bold("POST /api/promo/validate"),
    "  3. Cover both paths with unit tests",
    "",
  ];
  if (agent.state === "busy") lines.push(clay("● ") + "Update(src/checkout/CartSummary.tsx)", green("  ⎿  Updated with 24 additions and 3 removals"), "", dim("✶ Working… (esc to interrupt)"));
  else if (agent.state === "waiting") lines.push(clay("● ") + "Bash(npm test -- checkout)", dim("  ⎿  Waiting for permission…"));
  else lines.push(green("● ") + "Done. All checks pass.");
  const screen = lines.slice(0, rows).join("\r\n");
  return { cols, rows, screen, cx: 0, cy: Math.min(lines.length, rows - 1) };
}

/**
 * Starts the demo server on 127.0.0.1:<port>.
 * Returns { url, office(), update(fn), notify(item), permissionAnswered (promise per pane), close() }.
 */
function startDemoServer({ port = 7801, log = () => {} } = {}) {
  if (FORBIDDEN_PORTS.has(port)) throw new Error(`port ${port} is reserved (live/QA); use 7801+`);
  let office = initialOffice();
  let notifs = initialNotifs();
  const clients = new Set();
  const listeners = { task: [], answer: [] };

  const handler = createHttpHandler({
    publicDir: config.PUBLIC, xtermDir: config.XTERM, threeDir: config.THREE_DIR, threeFiles: config.THREE_FILES,
    owner: false, port, csp: "enforce",
  });
  const server = http.createServer(handler);
  const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });
  server.on("upgrade", (req, socket, head) => {
    if (!req.url.startsWith("/ws")) return socket.destroy();
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit("connection", ws));
  });

  const send = (c, msg) => { if (c.ws.readyState === 1) c.ws.send(JSON.stringify(msg)); };
  const stateMsg = () => ({ t: "state", offices: OFFICES, office, guestShare: null });
  const pushScreen = (c) => {
    const a = c.watch && office.agents.find((x) => x.pane === c.watch);
    if (a) send(c, { t: "screen", pane: a.pane, ...screenFor(a, c.cols, c.rows), cursor: 0, dead: 0, back: 0 });
  };
  const broadcast = () => { for (const c of clients) { send(c, stateMsg()); pushScreen(c); } };

  wss.on("connection", (ws) => {
    const c = { ws, watch: null, cols: 100, rows: 30 };
    clients.add(c);
    ws.on("close", () => clients.delete(c));
    send(c, { t: "hello", guest: false, v: 2 });
    send(c, { t: "notifs", items: notifs, initial: true });
    send(c, stateMsg());   // like the real server: subscribed to the first office right away
    ws.on("message", (raw) => {
      let m;
      try { m = JSON.parse(String(raw)); } catch { return; }
      if (!m || typeof m.t !== "string") return;
      log(`ws ← ${m.t}`);
      switch (m.t) {
        case "office": case "visibility": return send(c, stateMsg());
        case "watch": c.watch = m.pane || null; return pushScreen(c);
        case "fit":
          if (Number.isInteger(m.cols) && Number.isInteger(m.rows)) { c.cols = m.cols; c.rows = m.rows; }
          return pushScreen(c);
        case "task": {
          const a = office.agents.find((x) => x.pane === m.pane);
          if (!a) return;
          if (a.state === "off") send(c, { t: "toast", text: "⏰ xodim uyg'onyapti…" });
          for (const f of listeners.task) f(a.role, String(m.text || ""));
          return;
        }
        case "answer_permission": {
          const a = office.agents.find((x) => x.pane === m.pane);
          const ok = !!(a && a.permission && a.permission.id === m.id);
          send(c, ok ? { t: "permission-result", ok, pane: m.pane, id: m.id, choice: m.choice }
            : { t: "permission-result", ok: false, pane: m.pane, id: m.id, choice: m.choice, err: "stale" });
          if (ok) for (const f of listeners.answer) f(a.role, m.choice);
          return;
        }
        case "convos": return send(c, { t: "convos", dir: String(m.dir || "."), list: [] });
        default: return undefined;
      }
    });
  });

  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => resolve({
      url: `http://127.0.0.1:${port}/`,
      office: () => office,
      /** fn(office) → new office; every client gets the new state (like a poll tick). */
      update(fn) { office = fn(office); broadcast(); },
      /** Patch one agent by role. */
      agent(role, patch) {
        office = { ...office, agents: office.agents.map((a) => (a.role === role ? { ...a, ...patch } : a)) };
        broadcast();
      },
      notify(role, msg, kind) {
        const now = Date.now() / 1000;
        const item = { id: `d${Math.round(now * 1000)}`, ts: now, sess: SESS, office: SESS, pane: "%1", role, msg,
          warn: kind === "permission", kind, key: `${SESS}:${role}:${kind}` };
        notifs = [...notifs, item].slice(-200);
        for (const c of clients) send(c, { t: "notif-add", items: [item] });
      },
      onTask(f) { listeners.task.push(f); },
      onAnswer(f) { listeners.answer.push(f); },
      close() {
        for (const c of clients) c.ws.terminate();
        return new Promise((r) => { wss.close(); server.close(() => r()); });
      },
    }));
  });
}

module.exports = { startDemoServer, initialOffice, FORBIDDEN_PORTS };

// `node tools/record-demo/demo-server.js [port]` — serve the demo office for manual viewing (Ctrl+C to stop).
if (require.main === module) {
  const port = Number(process.argv[2] || process.env.DEMO_PORT || 7801);
  startDemoServer({ port }).then((s) => console.log(`demo office: ${s.url}`), (e) => { console.error(e.message); process.exit(1); });
}
