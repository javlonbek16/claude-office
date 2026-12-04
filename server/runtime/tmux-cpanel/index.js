// tmux + cpanel-* runtime adapteri (AgentRuntime porti, ../port.js): agentlar — tmux pane'laridagi Claude Code
// sessiyalari, holat `cpanel-state` dan, ofis hayot sikli `cpanel`, `cpanel-wake`, `cpanel-office`, suhbatlar
// `cpanel-sessions`, oyna ko'rinishi `cpanel-view`, ruxsat dialoglari — Claude Code TUI parseri (permission.js).
// Tashqi buyruqlar faqat shu papkada chaqiriladi. Op argumentlari shu yerda ham tekshiriladi (id, ofis, javob) —
// chaqiruvchiga (server, keyin masofadagi control plane) ishonilmaydi: noto'g'ri bo'lsa RuntimeError bad_args.
// Agent/servis — barqaror id bilan (ids.js); id oladigan har op id'ni chaqiruvchi ofisiga tegishliligini (resolve +
// isOfficePane) shu yerda tekshiradi, pane'ni o'zi topadi. pane tashqariga faqat legacyPaneMap orqali (v2 chekkasi).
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
const { createPermissionOps, isOfficePane, WINDOW: PERMISSION_LINES } = require("./permission");
const { createIdRegistry, ID_RE } = require("./ids");

const SILENT = { debug() {}, info() {}, warn() {}, error() {} };
const CLOSE_TIMEOUT_MS = 20000;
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
  const needOffice = (op, o) => { if (!isStr(o, MAX_OFFICE) || !officeRe.test(o)) bad(op, "office"); };
  const needId = (op, id, what = "id") => { if (typeof id !== "string" || !ID_RE.test(id)) bad(op, what); };

  // Agent/servis id jadvali. seq — listOffices/snapshot chaqiruvi boshlangan tartib (kech kelgan natija eskisini
  // bosib ketmasin, ids.js). Ruxsat keshi faqat jadval qabul qilgan ofislarni ko'radi
  const ids = createIdRegistry({ warn: deps.warn || logger("runtime").warn });
  let seq = 0;
  // Egalik: id shu ofisda (resolve) va ofis tarkibida (isOfficePane, adapterning o'z snapshot'idan); agentsOnly — faqat
  // agent. Mos kelmasa — null (chaqiruvchi rad etadi)
  const ownPane = (office, id, { agentsOnly = false } = {}) => {
    const e = ids.entry(id);
    if (!e || e.office !== office || (agentsOnly && e.kind !== "agent")) return null;
    return isOfficePane(ids.members(office), e.pane) ? e.pane : null;
  };
  // id oladigan op: ofis va id shakli tekshiriladi (bad_args), keyin egalik (begona/noma'lum id — bad_args), so'ng
  // asl funksiya topilgan pane bilan
  const idOp = (op, fn, opts) => (args) => {
    needOffice(op, args.office);
    needId(op, args.id);
    const p = ownPane(args.office, args.id, opts);
    if (!p) throw new RuntimeError("bad_args", `${op}: id bu ofisga tegishli emas`);
    return fn(p, args);
  };
  const AGENT = { agentsOnly: true };

  const ops = {
    listOffices: async () => {
      const s = ++seq;
      const offices = await state.listOffices();
      ids.forget(offices, s);
      perm.forgetMissing(Array.isArray(offices) ? ids.known() : null);
      return { offices };
    },
    // id jadvali va ofis tarkibi (egalik tekshiruvi va ruxsat op'lari uchun) adapterning o'z snapshot'idan
    snapshot: async ({ offices }) => {
      const s = ++seq;
      const raw = await state.snapshot(Array.isArray(offices) ? offices : []);
      const { offices: out, accepted } = ids.observe(raw, s);
      perm.observe(accepted);
      return { offices: out };
    },
    resolve: async ({ id }) => ids.resolve(id) || { office: null, kind: null },
    capture: idOp("capture", async (p, { back = 0, knownRows = 0, urgent = false }) => finite(await pane.capture(p, back, knownRows, urgent))),
    sendInput: idOp("sendInput", async (p, { data }) => {
      await pane.sendHex(p, String(data));
      return {};
    }),
    scroll: idOp("scroll", async (p, { up, n, x, y, back }) => ({ back: await pane.scroll(p, up, n, x, y, back) })),
    fit: idOp("fit", async (p, { cols, rows, prev = null }) => ({ fitted: (await pane.fitWindow(p, cols, rows, prev)) || null })),
    restore: async ({ fitted }) => {
      await pane.restoreWindow(fitted);
      return {};
    },
    agentStatus: idOp("agentStatus", (p) => agent.agentStatus(p), AGENT),
    agentInfo: idOp("agentInfo", (p) => agent.agentInfo(p), AGENT),
    wake: idOp("wake", async (p) => {
      await agent.wake(p);
      return {};
    }, AGENT),
    sendTask: idOp("sendTask", async (p, { text }) => {
      await agent.sendTask(p, String(text));
      return {};
    }, AGENT),
    setModel: idOp("setModel", (p, { model, sessionId }) => agent.setModel(p, model, sessionId), AGENT),
    openOffice: ({ dir, resume = null }) => agent.openOffice(dir, resume),
    closeOffice: ({ office, force = false, timeoutMs = CLOSE_TIMEOUT_MS }) => close(office, force === true, timeoutMs),
    listConversations: ({ dir }) => agent.listConversations(dir),
    // shu ofis agentlari bo'lmagan id'lar o'qilmaydi; natija kaliti — agentId
    detectPermission: async ({ office, agentIds }) => {
      needOffice("detectPermission", office);
      if (!Array.isArray(agentIds) || agentIds.length > MAX_PANES || !agentIds.every((id) => typeof id === "string" && ID_RE.test(id))) bad("detectPermission", "agentIds");
      const panes = [...new Set(agentIds)].map((id) => ownPane(office, id, AGENT)).filter(Boolean);
      const { permissions } = await perm.detectPermission({ office, panes });
      const out = {};
      for (const [p, v] of Object.entries(permissions)) {
        const id = ids.idOfPane(office, p);
        if (id) out[id] = v;
      }
      return { permissions: out };
    },
    // id/choice — ws bilan bir xil chegaralar (1–64, 1–8); mazmuni (eskirgan id, variant) — javob xatosi, bad_args emas.
    // Begona/noma'lum agentId — err "pane" (v2 wire kodi), tmux chaqirilmaydi
    answerPermission: async ({ office, agentId, id, choice, confirm }) => {
      needOffice("answerPermission", office);
      needId("answerPermission", agentId, "agentId");
      if (!isStr(id, 64)) bad("answerPermission", "id");
      if (!isStr(choice, 8)) bad("answerPermission", "choice");
      if (confirm != null && confirm !== "always") bad("answerPermission", "confirm");
      const p = ownPane(office, agentId, AGENT);
      if (!p) return { ok: false, err: "pane", type: "-", kind: "-" };
      return perm.answerPermission({ office, pane: p, id, choice, confirm: confirm === "always" ? "always" : undefined });
    },
  };

  const { runtime } = createRuntime({
    capabilities: { mirror: true, input: true, permissions: true, services: true, branch: true, terminal: true,
      task: true, model: true, open: true, close: true, convos: true },
    ops,
  });

  // Hayot sikli va holat (port kontraktidan tashqari, faqat yig'ish nuqtasi ishlatadi):
  // status() — sinxron, /health uchun; shutdown() — bolalar chiqishini kutadi; killAll() — sinxron (process 'exit').
  // legacyPaneMap — faqat in-process v2 chekkasi (server/protocol/v2.js) uchun, sinxron: localRef(id) -> pane | null,
  // idOfPane(office, pane) -> id | null. Port kontraktiga kirmaydi, v2 bilan birga o'chadi (protocol-v3.md §6.4)
  const NO_SERVE = null;
  const legacyPaneMap = Object.freeze({
    localRef: (id) => {
      const e = ids.entry(id);
      return e && typeof e.pane === "string" ? e.pane : null;
    },
    idOfPane: (office, p) => ids.idOfPane(office, p),
  });
  return Object.assign(runtime, {
    legacyPaneMap,
    status: () => ({ serve: serve && typeof serve.health === "function" ? serve.health() : NO_SERVE }),
    shutdown: () => (ownServe ? serve.shutdown() : Promise.resolve()),
    killAll: () => { if (ownServe) serve.killAll(); },
  });
}

module.exports = { createTmuxCpanelRuntime };
