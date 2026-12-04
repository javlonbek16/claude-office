// Claude Office — cpanel agentlari uchun piksel ofis.
// Dvigatel o'zgarmaydi: agentlar tmux ichidagi Claude Code sessiyalari (cpanel), holat cpanel-state'dan.
// Bu server faqat ko'rinish: holatni brauzerga uzatadi, tanlangan agent ekranini (capture-pane) oynaga
// ko'chiradi va klaviaturani (send-keys) qaytaradi. Faqat 127.0.0.1 da tinglaydi — terminal = to'liq shell.
"use strict";

const http = require("http");
const config = require("./config");
const exec = require("./exec");
const { createHttpHandler } = require("./http");
const { createAuth, guestView } = require("./auth");
const { createSessions } = require("./sessions");
const { createSource } = require("./state-source");
const { createStateServe } = require("./state-serve");
const { createPoller } = require("./state-poller");
const { createHealth } = require("./health");
const { createGuestShare } = require("./guest-share");
const { createMirror, createPaneOps } = require("./pane-mirror");
const { createActions } = require("./actions");
const { createNotifs } = require("./notifs");
const { attachWs } = require("./ws");
const { setupOwner } = require("./owner");
const { createPermissionEnricher, createAnswerHandler, createAuditWriter } = require("./permission-wire");
const { createServiceWatcher, composeEnrich } = require("./service-watch");
const { createLogger, announce } = require("./log");
const { createGuestAudit } = require("./guest-audit");
const { createOfficeCloser } = require("./office-close");

const log = createLogger("server");

const { PORT, HOST, GUEST } = config;

// Ushlanmagan promise xatosi (taymer/watch callback'larida) server'ni o'chirmasin — faqat log.
// Sinxron ushlanmagan xato — holat noaniq: log va chiqish (Node'ning odatiy xatti-harakati, aniq yozilgan)
if (!process.listenerCount("unhandledRejection")) {
  process.on("unhandledRejection", (err) => log.warn(`unhandledRejection: ${(err && err.stack) || err}`));
}
if (!process.listenerCount("uncaughtException")) {
  process.on("uncaughtException", (err) => {
    log.error(`uncaughtException: ${(err && err.stack) || err}`);
    process.exit(1);
  });
}

// Mehmon audit izi (OFFICE_GUEST_AUDIT) — faqat mehmon serverida; egasi rejimida hech narsa yozmaydigan obyekt.
// Kutilayotgan (birlashtirilgan) qatorlar to'xtashda yoziladi
const guestAudit = createGuestAudit({ guest: GUEST });
if (GUEST) {
  guestAudit.record("start", { offices: config.GUEST_OFFICES, showBranch: config.GUEST_SHOW_BRANCH, trustedProxy: config.TRUSTED_PROXIES.length > 0 });
  process.on("exit", () => guestAudit.stop());
  for (const [sig, n] of [["SIGINT", 2], ["SIGTERM", 15]]) {
    process.once(sig, () => {
      guestAudit.stop();
      process.exit(128 + n);
    });
  }
}
const auth = GUEST ? createAuth({ audit: guestAudit }) : null;
// Egasi tokeni (standart yoqilgan, OFFICE_OWNER_TOKEN=off — o'chiq); fayl huquqlari noto'g'ri bo'lsa yoki on+mehmon — ishga tushmaydi
let owner;
try {
  owner = setupOwner({ guest: GUEST, mode: config.OWNER_TOKEN, file: config.OWNER_TOKEN_FILE, port: PORT });
} catch (e) {
  log.error(`egasi tokeni: ${e.message}`);
  process.exit(1);
}
const sessions = createSessions();
// Uzoq yashovchi cpanel-state bolasi: server to'xtaganda stdin yopiladi va o'ldiriladi
const stateServe = config.STATE_SERVE ? createStateServe({ cmd: config.runtime.commands.state, firstTimeout: config.STATE_SERVE_FIRST_MS }) : null;
if (stateServe) {
  process.on("exit", () => stateServe.killAll());
  // SIGTERM'ni e'tiborsiz qoldirgan bola uchun ko'pi bilan exitGraceMs (5 s) kutiladi, keyin SIGKILL
  for (const [sig, n] of [["SIGINT", 2], ["SIGTERM", 15]]) {
    process.once(sig, () => {
      stateServe.shutdown().then(() => process.exit(128 + n));
    });
  }
}
const source = createSource({ runFull: exec.runFull, tmux: exec.tmux, sessions, serve: stateServe });
// Ruxsat dialoglari mehmonga ko'rsatilmaydi (guestView) — mehmon rejimida capture ham qilinmaydi.
// Servis to'xtashi (running true -> false) — bildirishnoma (faqat egasi serverida, faylga yozilmaydi).
// Mehmon faqat OFFICE_GUEST_OFFICES dagi ofislarni ko'radi
let notifs = null;
const serviceWatch = createServiceWatcher({ onEvents: (items) => { if (notifs) notifs.add(items); } });
const poller = createPoller({
  source, guestView, enrich: GUEST ? undefined : composeEnrich([createPermissionEnricher(), serviceWatch.observe]),
  guestOffices: GUEST ? config.GUEST_OFFICES : null,
  interval: config.POLL_BUSY_MS, idleInterval: config.POLL_IDLE_MS, warn: createLogger("state-poller").warn,
  // egasi serveri: mehmonga ulashish holati (§3.6.2); mehmon serverida o'qilmaydi va yuborilmaydi
  guestShare: GUEST ? null : createGuestShare().read,
  onGuestDenied: GUEST ? (client, sess) => guestAudit.record("office_denied", { ip: client.ip, sid: client.sid, req: sess }) : null,
});
const actions = createActions({ sessions, poller });
const paneOps = createPaneOps();

const server = http.createServer(createHttpHandler({
  publicDir: config.PUBLIC, xtermDir: config.XTERM, threeDir: config.THREE_DIR, threeFiles: config.THREE_FILES,
  guest: GUEST, auth, owner, port: PORT, csp: config.CSP_MODE,
  health: createHealth({ poller, serve: stateServe, ws: () => ws.stats() }),
}));

const ws = attachWs({
  server, guest: GUEST, guestAuthed: auth ? auth.guestAuthed : () => false, owner, home: config.HOME,
  poller, actions, answerPermission: createAnswerHandler({ audit: createAuditWriter() }), notifs: { items: () => (notifs ? notifs.items() : []) },
  makeMirror: (send) => createMirror({ send, ops: paneOps }), port: PORT, audit: guestAudit,
  // ofisni yopish (close_office) — faqat egasi serverida; mehmonga baribir err:"guest"
  closeOffice: GUEST ? null : createOfficeCloser(),
});

// Bildirishnomalar mehmonga yuborilmaydi — mehmon rejimida umuman kuzatilmaydi
if (!GUEST) {
  notifs = createNotifs({ onChange: (change) => ws.broadcastNotifs(change, notifs.items()) });
  notifs.start();
}

// Ishga tushish qatori stdout'ga oddiy matn sifatida ham chiqadi (odam va skriptlar o'qiydi) — server/log.js announce
server.listen(PORT, HOST, () => announce("server", `Claude Office${GUEST ? " (mehmon rejimi, faqat ko'rish)" : ""}: http://${HOST}:${PORT}`, { host: HOST, port: PORT, guest: GUEST }));
