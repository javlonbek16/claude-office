// tmux + cpanel-* runtime adapteri (AgentRuntime porti, ../port.js): agentlar — tmux pane'laridagi Claude Code
// sessiyalari, holat `cpanel-state` dan, ofis hayot sikli `cpanel`, `cpanel-wake`, `cpanel-office`, suhbatlar
// `cpanel-sessions`, oyna ko'rinishi `cpanel-view`, ruxsat dialoglari — Claude Code TUI parseri (permission.js).
// Tashqi buyruqlar faqat shu papkada chaqiriladi. Op argumentlari shu yerda ham tekshiriladi (pane, ofis, javob) —
// chaqiruvchiga (server, keyin masofadagi control plane) ishonilmaydi: noto'g'ri bo'lsa RuntimeError bad_args.
// config (server/index.js config.js'dan yig'adi): { commands, officePrefix, stateServe, stateServeFirstMs }.
// deps (hammasi ixtiyoriy, testlar uchun): runFull, run, tmux, tmuxNow (exec.js), spawn, sleep, env, serve
// (state-serve o'rniga {request()} yoki null), answerExec (ruxsat javobi uchun exec soxtasi), log (createLogger), warn.
// Bu papka server/* ni require qilmaydi (chegara testi): logger va ofis prefiksi tashqaridan beriladi.
"use strict";

const childProcess = require("child_process");
const exec = require("./exec");
const { createRuntime, RuntimeError } = require("../port");
const { createStateReader } = require("./state");
const { createStateServe } = require("./state-serve");
const { createPaneOps } = require("./pane-ops");
const { createAgentOps } = require("./agent-ops");
const { createCloseOp } = require("./office-close");
const { createAnswerIo } = require("./answer-io");
const { createPermissionOps, WINDOW: PERMISSION_LINES } = require("./permission");

const SILENT = { debug() {}, info() {}, warn() {}, error() {} };
const CLOSE_TIMEOUT_MS = 20000;
const PANE_RE = /^%\d+$/;
const NAME_CHARS = "[A-Za-z0-9._-]"; // server/office-name.js bilan bir xil (ofis = `<prefiks><repo>`)
const MAX_OFFICE = 128; // ws `office.sess` chegarasi
const MAX_PANES = 256;
const reEscape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const bad = (op, what) => { throw new RuntimeError("bad_args", `${op}: ${what} noto'g'ri`); };
const isStr = (x, max) => typeof x === "string" && x.length >= 1 && x.length <= max;

// NaN/Infinity -> null (JSON bilan bir xil; ko'zgu Number.isInteger bilan tekshiradi — xulq o'zgarmaydi)
const finite = (o) => {
  const out = {};
  for (const [k, v] of Object.entries(o)) out[k] = typeof v === "number" && !Number.isFinite(v) ? null : v;
  return out;
};

function createTmuxCpanelRuntime(config, deps = {}) {
  const cmd = config && config.commands;
  if (!cmd || typeof cmd !== "object") throw new TypeError("createTmuxCpanelRuntime: config.commands kerak");
  const logger = typeof deps.log === "function" ? deps.log : () => SILENT;
  const tm = exec.createTmux(cmd.tmux);
  const runFull = deps.runFull || exec.runFull;
  const run = deps.run || exec.run;
  const tmux = deps.tmux || tm.tmux;
  const tmuxNow = deps.tmuxNow || tm.tmuxNow;
  const sleep = deps.sleep || ((ms) => new Promise((r) => setTimeout(r, ms)));
  const env = deps.env || process.env;

  // Uzoq yashovchi `cpanel-state --serve` bolasi (OFFICE_STATE_SERVE); deps.serve berilsa — o'sha (null — o'chiq)
  const serve = deps.serve !== undefined ? deps.serve
    : config.stateServe ? createStateServe({ cmd: cmd.state, firstTimeout: config.stateServeFirstMs, warn: logger("state-serve").warn })
      : null;
  const ownServe = deps.serve === undefined && serve;

  const state = createStateReader({
    runFull, tmux, stateCmd: cmd.state, tmuxCmd: cmd.tmux, officePrefix: String(config.officePrefix || ""),
    warn: deps.warn || logger("state-source").warn, serve,
  });
  const pane = createPaneOps({ tmux, tmuxNow, run, viewCmd: cmd.view });
  const agent = createAgentOps({ runFull, run, tmux, spawn: deps.spawn || childProcess.spawn, cmd, sleep });
  const close = createCloseOp({ runFull, cmd: cmd.close, env });
  const answer = createAnswerIo(deps.answerExec || { runFull }, { tmuxCmd: cmd.tmux, sendKeys: exec.sendKeys });
  // Ruxsat: detect — poll navbatidagi capture (xatoda ""), answer — navbatsiz capture va tugmalar (answer-io)
  const perm = createPermissionOps({
    pollCapture: (p) => tmux("capture-pane", "-p", "-e", "-t", p, "-S", `-${PERMISSION_LINES}`),
    urgentCapture: (p) => answer.capture(p, PERMISSION_LINES),
    sendKeys: (p, keys, { literal } = {}) => answer.sendKeys(p, keys, { literal }),
  });

  const officeRe = new RegExp(`^${reEscape(String(config.officePrefix || ""))}${NAME_CHARS}+$`);
  const needPane = (op, p) => { if (typeof p !== "string" || !PANE_RE.test(p)) bad(op, "pane"); };
  const needOffice = (op, o) => { if (!isStr(o, MAX_OFFICE) || !officeRe.test(o)) bad(op, "office"); };
  // pane oladigan op: pane tekshiriladi, keyin asl funksiya
  const paneOp = (op, fn) => (args) => {
    needPane(op, args.pane);
    return fn(args);
  };

  const ops = {
    listOffices: async () => {
      const offices = await state.listOffices();
      perm.forgetMissing(offices);
      return { offices };
    },
    // ofis tarkibi ruxsat op'lari uchun ham eslab qolinadi (pane egaligi tekshiruvi adapterning o'z ma'lumotidan)
    snapshot: async ({ offices }) => {
      const out = await state.snapshot(Array.isArray(offices) ? offices : []);
      perm.observe(out);
      return { offices: out };
    },
    capture: paneOp("capture", async ({ pane: p, back = 0, knownRows = 0, urgent = false }) => finite(await pane.capture(p, back, knownRows, urgent))),
    sendInput: paneOp("sendInput", async ({ pane: p, data }) => {
      await pane.sendHex(p, String(data));
      return {};
    }),
    scroll: paneOp("scroll", async ({ pane: p, up, n, x, y, back }) => ({ back: await pane.scroll(p, up, n, x, y, back) })),
    fit: paneOp("fit", async ({ pane: p, cols, rows, prev = null }) => ({ fitted: (await pane.fitWindow(p, cols, rows, prev)) || null })),
    restore: async ({ fitted }) => {
      await pane.restoreWindow(fitted);
      return {};
    },
    agentStatus: paneOp("agentStatus", ({ pane: p }) => agent.agentStatus(p)),
    agentInfo: paneOp("agentInfo", ({ pane: p }) => agent.agentInfo(p)),
    wake: paneOp("wake", async ({ pane: p }) => {
      await agent.wake(p);
      return {};
    }),
    sendTask: paneOp("sendTask", async ({ pane: p, text }) => {
      await agent.sendTask(p, String(text));
      return {};
    }),
    setModel: paneOp("setModel", ({ pane: p, model, sessionId }) => agent.setModel(p, model, sessionId)),
    openOffice: ({ dir, resume = null }) => agent.openOffice(dir, resume),
    closeOffice: ({ office, force = false, timeoutMs = CLOSE_TIMEOUT_MS }) => close(office, force === true, timeoutMs),
    listConversations: ({ dir }) => agent.listConversations(dir),
    detectPermission: ({ office, panes }) => {
      needOffice("detectPermission", office);
      if (!Array.isArray(panes) || panes.length > MAX_PANES || !panes.every((p) => typeof p === "string" && PANE_RE.test(p))) bad("detectPermission", "panes");
      return perm.detectPermission({ office, panes });
    },
    // id/choice — ws bilan bir xil chegaralar (1–64, 1–8); mazmuni (eskirgan id, variant) — javob xatosi, bad_args emas
    answerPermission: ({ office, pane: p, id, choice, confirm }) => {
      needOffice("answerPermission", office);
      needPane("answerPermission", p);
      if (!isStr(id, 64)) bad("answerPermission", "id");
      if (!isStr(choice, 8)) bad("answerPermission", "choice");
      if (confirm != null && confirm !== "always") bad("answerPermission", "confirm");
      return perm.answerPermission({ office, pane: p, id, choice, confirm: confirm === "always" ? "always" : undefined });
    },
  };

  const { runtime } = createRuntime({
    capabilities: { mirror: true, input: true, permissions: true, services: true, branch: true, terminal: true,
      task: true, model: true, open: true, close: true, convos: true },
    ops,
  });

  // Hayot sikli va holat (port kontraktidan tashqari, faqat yig'ish nuqtasi ishlatadi):
  // status() — sinxron, /health uchun; shutdown() — bolalar chiqishini kutadi; killAll() — sinxron (process 'exit')
  const NO_SERVE = null;
  return Object.assign(runtime, {
    status: () => ({ serve: serve && typeof serve.health === "function" ? serve.health() : NO_SERVE }),
    shutdown: () => (ownServe ? serve.shutdown() : Promise.resolve()),
    killAll: () => { if (ownServe) serve.killAll(); },
  });
}

module.exports = { createTmuxCpanelRuntime };
