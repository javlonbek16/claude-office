// Claude Office — Claude Code agentlari uchun piksel ofis.
// Dvigatel o'zgarmaydi: agentlar va ularning holati runtime adapteridan (AgentRuntime porti, server/runtime/port.js).
// Bu server faqat ko'rinish: holatni brauzerga uzatadi, tanlangan agent ekranini oynaga ko'chiradi va klaviaturani
// qaytaradi. Faqat 127.0.0.1 da tinglaydi — terminal = to'liq shell.
// Yig'ish nuqtasi: muayyan runtime adapterini faqat shu fayl tanlaydi (chegara testi, §7.2).
"use strict";

const http = require("http");
const config = require("./config");
const { OFFICE_PREFIX } = require("./office-name");
const { createTmuxCpanelRuntime } = require("./runtime/tmux-cpanel");
const { createHttpHandler } = require("./http");
const { createAuth, guestView } = require("./auth");
const { createSessions } = require("./sessions");
const { createSource } = require("./state-source");
const { createPoller } = require("./state-poller");
const { createHealth } = require("./health");
const { createGuestShare } = require("./guest-share");
const { createMirror } = require("./pane-mirror");
const { createActions } = require("./actions");
const { createNotifs } = require("./notifs");
const { attachWs } = require("./ws");
const { createV2 } = require("./protocol/v2");
const { createV3 } = require("./protocol/v3");
const { setupOwner } = require("./owner");
const { createPermissionEnricher, createAnswerHandler, createAuditWriter } = require("./permission-wire");
const { createServiceWatcher, composeEnrich } = require("./service-watch");
const { createLogger, announce } = require("./log");
const { createGuestAudit } = require("./guest-audit");
const { createOfficeCloser } = require("./office-close");
const { createFleetLink, createRemoteGate } = require("./fleet-link");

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
// Masofaviy egasi kirishi (CO_FLEET_REMOTE_ORIGIN; sukut — yo'q, null): mehmon/HOST/login shartlari createRemoteGate'da
const remote = createRemoteGate({
  origin: config.FLEET.remoteOrigin, ownerLogin: config.FLEET.ownerLogin, host: HOST, guest: GUEST,
  ownerEnabled: !GUEST && config.OWNER_TOKEN !== "off", tailscaleCmd: config.FLEET.tailscaleCmd,
});
let owner;
try {
  owner = setupOwner({ guest: GUEST, mode: config.OWNER_TOKEN, file: config.OWNER_TOKEN_FILE, port: PORT, remote });
} catch (e) {
  log.error(`egasi tokeni: ${e.message}`);
  process.exit(1);
}
const sessions = createSessions();
// Runtime: buyruq nomlari va holat bolasi sozlamalari config'dan; uzoq yashovchi holat bolasi server to'xtaganda
// stdin yopiladi va o'ldiriladi
const runtime = createTmuxCpanelRuntime({
  commands: config.runtime.commands, officePrefix: OFFICE_PREFIX,
  stateServe: config.STATE_SERVE, stateServeFirstMs: config.STATE_SERVE_FIRST_MS,
}, { log: createLogger });
if (config.STATE_SERVE) {
  process.on("exit", () => runtime.killAll());
  // SIGTERM'ni e'tiborsiz qoldirgan bola uchun ko'pi bilan exitGraceMs (5 s) kutiladi, keyin SIGKILL
  for (const [sig, n] of [["SIGINT", 2], ["SIGTERM", 15]]) {
    process.once(sig, () => {
      runtime.shutdown().then(() => process.exit(128 + n));
    });
  }
}
// v2 wire chekkasi uchun id <-> pane jadvali (faqat in-process runtime, port kontraktidan tashqari; protocol-v3.md §6.4)
const legacy = runtime.legacyPaneMap;
const source = createSource({ runtime, sessions });
// Ruxsat dialoglari mehmonga ko'rsatilmaydi (guestView) — mehmon rejimida capture ham qilinmaydi.
// Servis to'xtashi (running true -> false) — bildirishnoma (faqat egasi serverida, faylga yozilmaydi).
// Mehmon faqat OFFICE_GUEST_OFFICES dagi ofislarni ko'radi
let notifs = null;
const serviceWatch = createServiceWatcher({ onEvents: (items) => { if (notifs) notifs.add(items); } });
const poller = createPoller({
  source, guestView, enrich: GUEST ? undefined : composeEnrich([createPermissionEnricher({ runtime }), serviceWatch.observe]),
  guestOffices: GUEST ? config.GUEST_OFFICES : null,
  interval: config.POLL_BUSY_MS, idleInterval: config.POLL_IDLE_MS, warn: createLogger("state-poller").warn,
  // egasi serveri: mehmonga ulashish holati (§3.6.2); mehmon serverida o'qilmaydi va yuborilmaydi
  guestShare: GUEST ? null : createGuestShare().read,
  onGuestDenied: GUEST ? (client, sess) => guestAudit.record("office_denied", { ip: client.ip, sid: client.sid, req: sess }) : null,
  wires: { 2: createV2(legacy), 3: createV3() },
});
const actions = createActions({ runtime, sessions, poller });

const server = http.createServer(createHttpHandler({
  publicDir: config.PUBLIC, xtermDir: config.XTERM, threeDir: config.THREE_DIR, threeFiles: config.THREE_FILES,
  guest: GUEST, auth, owner, port: PORT, csp: config.CSP_MODE, remote,
  health: createHealth({ poller, serve: config.STATE_SERVE ? { health: () => runtime.status().serve } : null, ws: () => ws.stats() }),
}));

const ws = attachWs({
  server, guest: GUEST, guestAuthed: auth ? auth.guestAuthed : () => false, owner, home: config.HOME,
  poller, actions, answerPermission: createAnswerHandler({ runtime, audit: createAuditWriter() }), notifs: { items: () => (notifs ? notifs.items() : []) },
  makeMirror: (send) => createMirror({ send, runtime }), port: PORT, audit: guestAudit, runtime, legacy,
  // ofisni yopish (close_office) — faqat egasi serverida; mehmonga baribir err:"guest"
  closeOffice: GUEST ? null : createOfficeCloser({ runtime }),
  remote,
});

// Bildirishnomalar mehmonga yuborilmaydi — mehmon rejimida umuman kuzatilmaydi
if (!GUEST) {
  notifs = createNotifs({ onChange: (change) => ws.broadcastNotifs(change, notifs.items()) });
  notifs.start();
}

// Fleet hub'ga chiquvchi ulanish (CO_FLEET_HUB_URL bo'lsa; token fayli yo'q bo'lsa juftlashni kutadi; mehmon serverida hech qachon)
if (!GUEST && config.FLEET.hubUrl) {
  const fleet = createFleetLink({
    hubUrl: config.FLEET.hubUrl, tokenFile: config.FLEET.tokenFile, enter: config.FLEET.enter,
    runnerVersion: require("../package.json").version, poller, owner,
    notify: (item) => { if (notifs) notifs.add(item); },
  });
  if (fleet) {
    fleet.start();
    process.on("exit", () => fleet.stop());
  }
}

// Ishga tushish qatori stdout'ga oddiy matn sifatida ham chiqadi (odam va skriptlar o'qiydi) — server/log.js announce
server.listen(PORT, HOST, () => announce("server", `Claude Office${GUEST ? " (mehmon rejimi, faqat ko'rish)" : ""}: http://${HOST}:${PORT}`, { host: HOST, port: PORT, guest: GUEST }));
