// ui-dev.html "main.js" roli: soxta store/bus/ws/actions yaratadi, komponentlarni mount qiladi,
// sahna o'rnida gradient, dev boshqaruv paneli va hodisalar jurnali (komponentlar faqat actions/bus orqali gapiradi).
// URL: ?scenario=normal|guest|empty|no-agents|disconnected|denied-owner|denied-guest|all-busy|many|edge|guest-one-office|guest-no-office|owner-sharing|loading|slow-loading|scene-error  &open=<role>|service:<name>  &snap=40|64|92  &max=1  &rail=0  &dev=0
//      &notif=1 (popover ochiq)  &modal=open-office  &modalerr=1 (ofis ochilmaydi) | &modalerr=hang (suhbatlar javobi kelmaydi)
//      &hints=reset (ko'rilgan maslahatlarni tozalash) | &hints=0 (maslahatlarsiz)
//      &camera=0 (sahnada cameraCommand yo'q — HUD kamera tugmalari yashirin)  &keys=1 ("Boshqaruv" popover ochiq)  &rack=1 (servislar menyusi)
//      &close=auto|ok|busy|refused|personal|failed|timeout|busy-request|unknown|guest|hang|conn-drop (close_office soxta javobi)
//      &closemenu=1 (joriy ofis menyusi ochiq) | &closemodal=1 (yopish modali ochiq)
//      &credits=1|empty|error|hang (mualliflar oynasi ochiq; soxta packs/ — fixtures.creditsFiles)
import { createStore, initialState } from "./store.js";
import { createBus } from "./bus.js";
import { createMockWs } from "./ws.js";
import { capsFrom } from "../../net/protocol.js";
import { createMockActions, createMockScene } from "./actions.js";
import { SCENARIOS, scenario, guestView, officeFor, PERMISSION, CONVOS, SCENE_STATE, creditsFiles } from "./fixtures.js";
import { h } from "../dom.js";
import { STATE_LABEL } from "../strings.js";
import * as topbar from "../topbar.js";
import * as roster from "../roster.js";
import * as sheet from "../sheet.js";
import * as notify from "../notify.js";
import * as toast from "../toast.js";
import * as modalOpen from "../modal-open.js";
import * as empty from "../empty.js";
import * as guestcard from "../guestcard.js";
import * as hud from "../hud.js";
import * as attention from "../attention.js";
import * as rackmenu from "../rackmenu.js";
import * as hints from "../hints.js";
import * as loading from "../loading.js";
import { devClock } from "../notify-prefs.js";
import { soundHooks, soundTabInfo } from "../notify-sound.js";

const q = new URLSearchParams(location.search);
const $ = (sel) => document.querySelector(sel);

// ---------- jurnal ----------
const LOG_MAX = 200;
const logList = h("ol", { class: "dev-log", "aria-live": "off" });
let quietHover = false;
function log(kind, payload) {
  if (quietHover && /highlight|setHighlight/.test(typeof payload === "string" ? payload : "")) return;
  const text = typeof payload === "string" ? payload : JSON.stringify(payload);
  const time = new Date().toLocaleTimeString("uz-UZ", { hour12: false });
  logList.prepend(h("li", { "data-kind": kind }, h("span", { class: "dev-log__t" }, time), h("span", { class: "dev-log__k" }, kind), h("span", null, text)));
  while (logList.children.length > LOG_MAX) logList.lastElementChild.remove();
}

// ---------- store / bus / ws / actions ----------
const scen = SCENARIOS.includes(q.get("scenario")) ? q.get("scenario") : "normal";
const init = initialState(null);
const snapQ = Number(q.get("snap"));
init.ui = { ...init.ui, sceneState: SCENE_STATE[scen] || "ready", sheetSnap: [40, 64, 92].includes(snapQ) ? snapQ : 64, sheetMax: q.get("max") === "1", railCollapsed: q.get("rail") === "0" };
const store = createStore({ ...init, ...scenario(scen) });

const bus = createBus();
const busEmit = bus.emit;
bus.emit = (name, payload) => { log("bus", `${name} ${payload === undefined ? "" : JSON.stringify(payload)}`); busEmit(name, payload); };

const ws = createMockWs(log);
const scene = createMockScene(log);
const actions = createMockActions({ store, bus, ws, scene, log });

// ---------- soxta server javoblari: suhbatlar ro'yxati va ofis ochish ----------
let modalMode = ["1", "hang"].includes(q.get("modalerr")) ? (q.get("modalerr") === "1" ? "error" : "hang") : "ok";
ws.respond("convos", (m) => {
  if (modalMode === "hang") return;
  ws.emit("convos", { dir: m.dir, list: /bosh|empty/.test(m.dir) ? [] : CONVOS() });
});
ws.respond("open", (m) => {
  if (modalMode === "error" || !String(m.dir).startsWith("/")) return ws.emit("opened", { ok: false, err: `papka topilmadi: ${m.dir}` });
  ws.emit("opened", { ok: true, err: "" });
  const sess = `cp-${String(m.dir).replace(/\/+$/, "").split("/").pop()}`;
  const s = store.get();
  store.set({ offices: s.offices.includes(sess) ? s.offices : [...s.offices, sess], office: s.guest ? guestView(officeFor(sess)) : officeFor(sess) });
});
// ---------- soxta server: ofisni yopish (docs/tasks/close-office.md §2, design/close-office.md §3–4) ----------
// FAQAT harness: haqiqiy serverga close_office yuborilmaydi. auto — server mantig'i: noma'lum → unknown, cp-javlonbek → personal,
// force'siz busy/waiting → busy; aks holda ok. Qolgan rejimlar — majburiy javob. Ketma-ketlik (server tartibi): office-closing closing →
// CLOSE_STEP → so'rovchiga close-result, KEYIN hammaga office-closing closed|error → CLOSE_POLL → ofis offices'dan chiqadi (poller).
// unknown/refused/personal/busy-request/guest — buyruq chaqirilmaydi, faqat close-result.
const CLOSE_MODES = ["auto", "ok", "busy", "refused", "personal", "failed", "timeout", "busy-request", "unknown", "guest", "hang", "conn-drop"];
const CLOSE_STEP = 1500;
const CLOSE_POLL = 600;
const RECONNECT = 3000;
let closeMode = CLOSE_MODES.includes(q.get("close")) ? q.get("close") : "auto";
const busyRolesOf = (sess) => {
  const o = store.get().office && store.get().office.sess === sess ? store.get().office : officeFor(sess);
  return o.agents.filter((a) => a.state === "busy" || a.state === "waiting").map((a) => a.role);
};
function dropOffice(sess) {
  const s = store.get();
  const offices = s.offices.filter((x) => x !== sess);
  if (s.office && s.office.sess === sess) {
    const next = offices[0] ? officeFor(offices[0]) : null;   // server qoidasi: birinchi ofisga o'tadi
    store.set({ current: null, offices, office: next && s.guest ? guestView(next) : next });
  } else store.set({ offices });
}
/** Ofis yopilishi (so'rovchi yoki boshqa klient): closing → natija. err bo'lsa — office-closing error. extra — close-result'ga (busy). */
function closeSequence(office, err, result, extra = {}) {
  ws.emit("office-closing", { office, state: "closing" });
  setTimeout(() => {
    if (err) {
      if (result) ws.emit("close-result", { ok: false, office, err, ...extra });
      ws.emit("office-closing", { office, state: "error", err });
      return;
    }
    if (result) ws.emit("close-result", { ok: true, office });
    ws.emit("office-closing", { office, state: "closed" });
    setTimeout(() => dropOffice(office), CLOSE_POLL);
  }, CLOSE_STEP);
}
ws.respond("close_office", (m) => {
  const office = m.office;
  const reply = (err, extra = {}) => ws.emit("close-result", { ok: false, office, err, ...extra });
  let mode = closeMode;
  if (mode === "auto") {
    const busy = busyRolesOf(office);
    mode = !store.get().offices.includes(office) ? "unknown" : office === "cp-javlonbek" ? "personal" : !m.force && busy.length ? "busy" : "ok";
  }
  switch (mode) {
    case "ok": return closeSequence(office, null, true);
    case "failed": case "timeout": return closeSequence(office, mode, true);
    case "busy": return closeSequence(office, "busy", true, { busy: busyRolesOf(office).length ? busyRolesOf(office) : ["backend-developer-2", "qa-engineer"] });
    case "hang": return ws.emit("office-closing", { office, state: "closing" });   // javob yo'q — klient 25 s timeout
    case "conn-drop":
      ws.emit("office-closing", { office, state: "closing" });
      setTimeout(() => { store.set({ conn: "closed" }); connSel.value = "closed"; }, CLOSE_STEP);
      setTimeout(() => { store.set({ conn: "open" }); connSel.value = "open"; }, CLOSE_STEP + RECONNECT);
      return;
    default: return reply(mode);   // refused | personal | busy-request | unknown | guest
  }
});

// "Oxirgi" papkalar bo'sh bo'lsa — demo uchun to'ldiriladi (faqat harness)
try {
  if (!localStorage.getItem("claude-office-recent-dirs")) {
    localStorage.setItem("claude-office-recent-dirs", JSON.stringify(["auth-service", "warehouse-backend", "mms"].map((r) => `/home/everlast/Desktop/${r}`)));
  }
} catch { /* yo'q */ }

// ---------- "main.js" vazifalari ----------
const syncBody = () => {
  const s = store.get();
  document.body.dataset.conn = s.conn;
  document.body.dataset.office = s.office ? "1" : "0";
};
syncBody();
store.subscribe((s) => s.conn, syncBody);
store.subscribe((s) => s.office, syncBody);

// sahna hodisalari → actions (haqiqiy main.js dagidek)
bus.on("select", (t) => {
  if (!t) return actions.closeSheet();
  if (t.kind === "agent") return actions.openAgent(t.role);
  if (t.kind === "rack") return actions.openRack();
});
store.subscribe((s) => s.current, (c) => scene.focus(c ? (c.kind === "agent" ? { kind: "agent", role: c.role } : { kind: "rack" }) : null));

// ---------- komponentlar ----------
function hintsMount() {
  if (q.get("hints") === "reset") {
    try { localStorage.removeItem("co.hints.v1"); sessionStorage.removeItem("co.hints.v1.session"); } catch { /* yo'q */ }
  }
  return hints.mount($("#co-hints"), ctx);
}
const ctx = { store, bus, ws: ws.facade, actions, scene };

// soxta sahna yuklanishi (scenario=loading): 15 fayl ~3 s, keyin 'ready' (main.js kabi sceneState'ga yoziladi)
const LOAD_FILES = 15;
const LOAD_STEP = 200;
scene.on("ready", () => { if (store.get().ui.sceneState === "loading") actions.setUi({ sceneState: "ready" }); });
function fakeSceneLoad() {
  let loaded = 0;
  const t = setInterval(() => {
    loaded++;
    const stage = loaded <= 8 ? "furniture" : loaded < LOAD_FILES ? "humans" : "compile";
    scene.emit("progress", { loaded, total: LOAD_FILES, ratio: loaded / LOAD_FILES, stage });
    if (loaded >= LOAD_FILES) { clearInterval(t); scene.emit("ready", {}); }
  }, LOAD_STEP);
}
// ---------- soxta fetch: packs/ (mualliflar oynasi; haqiqiy packs/ http.server'da yo'q) ----------
const CREDITS_MODES = ["ok", "empty", "error", "hang"];
let creditsMode = CREDITS_MODES.includes(q.get("credits")) ? q.get("credits") : "ok";
function devFetch(url) {
  log("fetch", `${url} (${creditsMode})`);
  if (creditsMode === "hang") return new Promise(() => {});
  const data = creditsFiles(creditsMode)[url];
  return new Promise((res) => setTimeout(() => res({ ok: !!data, status: data ? 200 : 404, json: async () => data }), 300));
}

const mounted = {
  topbar: topbar.mount($("#co-topbar"), ctx),
  roster: roster.mount($("#co-rail"), ctx),
  sheet: sheet.mount($("#co-sheet"), ctx),
  notify: notify.mount($("#co-notify"), ctx),
  modalOpen: modalOpen.mount($("#co-modal"), ctx),
  empty: empty.mount($("#co-empty"), ctx),
  guestcard: guestcard.mount($("#co-guestcard"), ctx),
  toast: toast.mount($("#co-toasts"), ctx),
  attention: attention.mount($("#co-attention"), ctx),
  rackmenu: rackmenu.mount($("#co-rackmenu"), ctx),
  // maslahatlar: &hints=reset — ko'rilganlarni tozalaydi, &hints=0 — o'chiq (toza skrinshotlar uchun)
  hints: q.get("hints") === "0" ? null : hintsMount(),
  loading: loading.mount($("#co-loading"), ctx),
  // HUD sahnani ko'radi: kamera tugmalari faqat scene.cameraCommand bo'lsa (soxta sahnada bor; &camera=0 — yo'q)
  hud: hud.mount($("#co-hud"), { ...ctx, fetch: devFetch, scene: q.get("camera") === "0" ? { ...scene, cameraCommand: undefined } : scene }),
};
window.__ui3 = { store, bus, ws, actions, mounted };   // DevTools uchun

// ---------- soxta terminal (haqiqiysini ui/terminal.js joylaydi) ----------
const seg = (cls, text) => h("span", { class: cls || null }, text);
function fakeTerm() {
  const { current: c, office: o } = store.get();
  if (!c || !o) return null;
  const lines = [];
  const L = (...parts) => lines.push(parts, "\n");
  if (c.kind === "service") {
    const s = o.services.find((x) => x.name === c.name);
    L(seg("t-dim", "$ "), `npm run ${c.name}`);
    L(seg("t-ok", "✓ "), `${c.name}: listening on :8080`);
    L(seg("t-dim", "[req] GET /health 200 OK"));
    if (s && !s.running) L(seg("t-warn", `${c.name} exited with code ${s.code}`));
  } else {
    const a = o.agents.find((x) => x.role === c.role);
    if (!a) return null;
    if (a.state === "waiting") {
      L(seg("t-dim", "⏺"), " package.json'ga ", seg("t-b", "@xterm/addon-fit"), " qo'shildi. Endi bog'liqliklarni o'rnatamiz.");
      L("");
      const p = a.permission;
      L(seg("t-acc", "╭─ "), seg("t-b", p ? p.detail.split(" · ")[0] : "Bash command"), seg("t-acc", " ─────────────────────────────────────────"));
      L(seg("t-acc", "│ "), `  ${p ? p.detail.split(" · ").slice(1).join(" · ") || p.detail : "npm install"}`);
      L(seg("t-acc", "│"));
      L(seg("t-acc", "│ "), p ? p.prompt : "Do you want to proceed?");
      (p ? p.options : [{ key: "1", label: "Yes" }]).forEach((op, i) => L(seg("t-acc", "│ "), i === 0 ? seg("t-warn", `❯ ${op.key}. ${op.label}`) : `  ${op.key}. ${op.label}`));
      L(seg("t-acc", "╰──────────────────────────────────────────────────"));
    } else if (a.state === "busy" || a.state === "talk") {
      L(seg("t-ok", "⏺ "), seg("t-b", a.what || "Agent"));
      L(seg("t-dim", "  ⎿  "), "Read public/office.js ", seg("t-dim", "(952 lines)"));
      L(seg("t-dim", "  ⎿  "), "Edit public/styles/components.css ", seg("t-dim", "(+12 −4)"));
      L(seg("t-dim", "  ⎿  "), "Bash npm test -- --grep login ", seg("t-dim", "(running…)"));
      L("");
      L(seg("t-acc", "✻ Ishlayapti… "), seg("t-dim", `(${a.when || "40s"} · ↑ 2.1k tokens · esc to interrupt)`));
    } else if (a.state === "idle") {
      L(seg("t-ok", "⏺ "), "Tayyor. 3 ta test o'tdi.");
      L("");
      L(seg("t-dim", "────────────────────────────────────────────"));
      L(seg("t-b", "> "), h("span", { class: "co-term__cursor" }));
    } else {
      L(seg("t-dim", `(${STATE_LABEL[a.state] || a.state})`));
    }
  }
  return h("div", { class: "co-term" }, lines);
}
function renderTerm() {
  const slot = mounted.sheet.terminalSlot;
  const t = fakeTerm();
  slot.replaceChildren(...(t ? [t] : []));
}
renderTerm();
store.subscribe((s) => s.current, renderTerm);
store.subscribe((s) => s.office, renderTerm);

// ---------- dev panel ----------
const sel = (opts, value, onchange) => {
  const s = h("select", { class: "dev-input", onchange: () => onchange(s.value) }, opts.map((o) => h("option", { value: o }, o)));
  if (value != null) s.value = value;
  return s;
};
const btn = (text, onclick) => h("button", { type: "button", class: "dev-btn", onclick }, text);
const row = (label, ...ctrls) => h("div", { class: "dev-row" }, h("span", { class: "dev-row__l" }, label), ...ctrls);

let ownerOffice = null;
function applyScenario(name) {
  ownerOffice = null;
  store.set({ ...scenario(name), ui: { ...store.get().ui, notifOpen: false, modal: null, sceneState: SCENE_STATE[name] || "ready" } });
  if (name === "loading") fakeSceneLoad();
  q.set("scenario", name);
  history.replaceState(null, "", `?${q}`);
  refreshAgentSel();
  guestBox.checked = !!store.get().guest;
  connSel.value = store.get().conn;
}

const scenSel = sel(SCENARIOS, scen, applyScenario);
const guestBox = h("input", { type: "checkbox", class: "dev-check", onchange: () => {
  const g = guestBox.checked;
  const o = store.get().office;
  // caps — v2 server kabi guest bo'yicha (protocol-v3 §5)
  if (g) { ownerOffice = o; store.set({ guest: true, caps: capsFrom({ guest: true }, 2), current: null, office: guestView(o) }); }
  else store.set({ guest: false, caps: capsFrom({ guest: false }, 2), office: ownerOffice || (o ? officeFor(o.sess) : null) });
} });
guestBox.checked = !!store.get().guest;
const connSel = sel(["open", "connecting", "closed", "denied"], store.get().conn, (v) => store.set({ conn: v }));

const agentSel = h("select", { class: "dev-input" });
function refreshAgentSel() {
  const o = store.get().office;
  const roles = o ? o.agents.map((a) => a.role) : [];
  const keep = agentSel.value;
  agentSel.replaceChildren(...roles.map((r) => h("option", { value: r }, r)));
  if (roles.includes(keep)) agentSel.value = keep;
}
refreshAgentSel();
store.subscribe((s) => (s.office ? s.office.agents.map((a) => a.role).join() : ""), refreshAgentSel);

const DEFAULT_WHAT = { busy: "Edit public/src/ui3/roster.js", waiting: "Bash npm install — ruxsat?", talk: "team-lead bilan gaplashyapti", error: "jarayon to'xtadi (kod 1)" };
const stateSel = sel(Object.keys(STATE_LABEL), "busy", () => {});
function applyState() {
  const o = store.get().office;
  if (!o) return;
  const state = stateSel.value;
  const guest = store.get().guest;
  store.set({ office: { ...o, agents: o.agents.map((a) => {
    if (a.role !== agentSel.value) return a;
    const { permission, ...rest } = a;
    const next = { ...rest, state, when: state === "off" ? "" : "1m", what: DEFAULT_WHAT[state] || "" };
    if (state === "waiting" && !guest) next.permission = permission || PERMISSION();
    return next;
  }) } });
}

function addNotif(kind) {
  const s = store.get();
  const others = s.offices.filter((x) => !s.office || x !== s.office.sess);
  const sess = others[Math.floor(Math.random() * others.length)] || (s.office && s.office.sess);
  if (!sess) return;
  const role = { permission: "backend-developer", done: "qa-engineer", error: "worker" }[kind];
  // haqiqiy net/ws.js kabi: avval store, keyin ws.on tinglovchilari (emitNotif)
  emitNotif(notifFor(kind, sess, role, kind === "error" ? "s_dev22" : "a_dev2"));
}

// ---------- bildirishnoma UX sinovi: joriy/boshqa ofis, portlash, javob, soxta soat, tab yashirin ----------
const MIN = 60 * 1000;
const BURST_STEP = 400;   // "5 tugatdi" orasidagi pauza (10 s oynasi ichida)
let nid = 0;
function emitNotif(item) {
  store.set({ notifs: [...store.get().notifs, item] });
  ws.emit("notif-add", { items: [item] });
}
// server kontrakti: office, kind, key = "office:role|service:kind"; xato — to'xtagan servis (role "", service, serviceId)
// id — ichki shakl (normalize'dan keyin): xodimga agentId, servisga serviceId
function notifFor(kind, sess, role, id) {
  const base = { id: `dev-${Date.now()}-${++nid}`, ts: Math.round(Date.now() / 1000), sess, office: sess, warn: kind === "permission", kind, key: `${sess}:${role}:${kind}` };
  if (kind === "error") return { ...base, serviceId: id, role: "", service: role, msg: `${role} to'xtadi` };
  return { ...base, agentId: id, role, msg: kind === "permission" ? `${role} ruxsat kutyapti` : `${role} ishini tugatdi` };
}
function setAgent(role, state, since = Date.now()) {
  const o = store.get().office;
  if (!o) return null;
  let hit = null;
  store.set({ office: { ...o, agents: o.agents.map((a) => {
    if (a.role !== role) return a;
    const { permission, ...rest } = a;
    hit = { ...rest, state, when: "0m", what: DEFAULT_WHAT[state] || "" };
    if (state === "waiting" && !store.get().guest) hit.permission = { ...PERMISSION(), id: `perm-${Date.now()}`, since };
    return hit;
  }) } });
  return hit;
}
// ago: permission.since shuncha daqiqa oldin (soxta soat hisobida) — "uzoq kutayotgan" xodim
function permHere(ago = 0) {
  const o = store.get().office;
  const a = setAgent(agentSel.value, "waiting", devClock.now() - ago * MIN);
  if (o && a) emitNotif(notifFor("permission", o.sess, a.role, a.agentId));
}
function doneBurst(n) {
  const o = store.get().office;
  if (!o) return;
  o.agents.slice(0, n).forEach((a, i) => setTimeout(() => emitNotif(notifFor("done", o.sess, a.role, a.agentId)), i * BURST_STEP));
}
function otherOffice(kind) {
  const s = store.get();
  const sess = s.offices.find((x) => !s.office || x !== s.office.sess);
  if (sess) emitNotif(notifFor(kind, sess, kind === "error" ? "worker" : "qa-engineer", kind === "error" ? "s_dev22" : "a_dev4"));
}
const clockOut = h("span", { class: "dev-row__q" });
const renderClock = () => { clockOut.textContent = devClock.offset ? `+${Math.round(devClock.offset / MIN)}m` : "real"; };
const advance = (m) => { devClock.advance(m * MIN); renderClock(); };
renderClock();
// tab yashirin: document.hidden / visibilityState stub + visibilitychange
const hiddenBox = h("input", { type: "checkbox", class: "dev-check", onchange: () => {
  if (hiddenBox.checked) {
    Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
  } else {
    delete document.hidden;
    delete document.visibilityState;
  }
  document.dispatchEvent(new Event("visibilitychange"));
} });
const leaderOut = h("span", { class: "dev-row__q" });
const renderLeader = () => { const t = soundTabInfo(); leaderOut.textContent = `signal: ${t.leader ? "shu tab" : "boshqa tab"} · tablar ${t.peers + 1}`; };
setInterval(renderLeader, 2000);
renderLeader();
soundHooks.onPlay = ({ kind, played, reason }) => log("sound", `${kind}${played ? "" : ` (yo'q: ${reason})`}`);

const quietBox = h("input", { type: "checkbox", class: "dev-check", onchange: () => { quietHover = quietBox.checked; } });

const panel = h("details", { class: "dev-panel", open: q.get("devopen") === "1" },
  h("summary", { class: "dev-panel__sum" }, "DEV"),
  h("div", { class: "dev-panel__body" },
    h("div", { class: "dev-panel__title" }, "ui3 harness — faqat ishlab chiqish uchun"),
    row("Stsenariy", scenSel),
    row("Mehmon", guestBox),
    row("Aloqa", connSel),
    row("Xodim", agentSel),
    row("Holat", stateSel, btn("Qo'llash", applyState)),
    row("Sheet", btn("Xodimni ochish", () => actions.openAgent(agentSel.value)),
      btn("Servis", () => { const o = store.get().office; if (o && o.services[0]) actions.openService(o.services[o.services.length - 1].name); }),
      btn("Yopish", () => actions.closeSheet())),
    row("Bildirishnoma", btn("+ ruxsat", () => addNotif("permission")), btn("+ tugatdi", () => addNotif("done")), btn("+ xato", () => addNotif("error"))),
    row("Joriy ofis", btn("+ ruxsat (xodim)", () => permHere()), btn("ruxsat 4.5m oldin", () => permHere(4.5)), btn("Javob berildi", () => setAgent(agentSel.value, "busy")), btn("+5 tugatdi", () => doneBurst(5))),
    row("Eski yozuv", btn("sess'siz ×2", () => { for (let i = 0; i < 2; i++) emitNotif({ id: `dev-old-${Date.now()}-${++nid}`, ts: Date.now() / 1000, sess: "", role: "", msg: "Claude ishini tugatdi", warn: false, kind: "done", key: "::done" }); }),
      btn("ruxsat qayta (since)", () => { const o = store.get().office; const a = o && o.agents.find((x) => x.role === agentSel.value);
        if (a && a.permission) store.set({ office: { ...o, agents: o.agents.map((x) => (x === a ? { ...a, permission: { ...a.permission, since: devClock.now() } } : x)) } }); })),
    row("Boshqa ofis", btn("boshqa: tugatdi", () => otherOffice("done")), btn("boshqa: ruxsat", () => otherOffice("permission")), btn("boshqa: xato", () => otherOffice("error"))),
    row("Soat", btn("+1m", () => advance(1)), btn("+3m", () => advance(3)), btn("+10m", () => advance(10)), btn("+60m", () => advance(60)), clockOut),
    row("Tab yashirin", hiddenBox, leaderOut),
    row("", btn("Popover", () => actions.setUi({ notifOpen: !store.get().ui.notifOpen })), btn("Hammasi o'qildi", () => actions.markAllRead()),
      btn("Toast", () => actions.toast("Oddiy toast matni", { meta: "dev · hozir" }))),
    row("Modal", btn("Ofis ochish", () => actions.setUi({ modal: "open-office" })),
      sel(["ok", "error", "hang"], modalMode, (v) => { modalMode = v; })),
    // natija keshlanadi — rejim almashgach sahifani yangilang (yoki &credits=)
    row("Mualliflar", btn("Ochish", () => actions.setUi({ modal: "credits" })),
      sel(CREDITS_MODES, creditsMode, (v) => { creditsMode = v; })),
    row("Yopish", sel(CLOSE_MODES, closeMode, (v) => { closeMode = v; }),
      btn("Menyu", () => { const b = visibleMore(); if (b) b.click(); }),
      btn("Modal", () => openCloseModal())),
    // ikkinchi egasi klienti (boshqa oyna/qurilma) joriy ofisni yopyapti: shu klientga faqat office-closing keladi
    row("Boshqa klient", btn("yopadi (ok)", () => { const o = store.get().office; if (o) closeSequence(o.sess, null, false); }),
      btn("yopadi (xato)", () => { const o = store.get().office; if (o) closeSequence(o.sess, "failed", false); }),
      btn("CLI yopdi", () => { const o = store.get().office; if (o) dropOffice(o.sess); })),
    row("Sahna", btn("select: rack", () => bus.emit("select", { kind: "rack" })), btn("select: null", () => bus.emit("select", null)),
      btn("rack-menu", () => { const o = store.get().office; bus.emit("rack-menu", o ? o.services : []); })),
    h("div", { class: "dev-row dev-row--log" }, h("span", { class: "dev-row__l" }, "Jurnal"),
      h("label", { class: "dev-row__q" }, quietBox, " highlight'ni yashirish"), btn("Tozalash", () => logList.replaceChildren())),
    logList,
  ),
);
if (q.get("dev") !== "0") document.body.append(panel);

// ---------- URL: ?open= ----------
const openQ = q.get("open");
if (openQ) {
  if (openQ.startsWith("service:")) actions.openService(openQ.slice(8));
  else actions.openAgent(openQ);
}
if (q.get("notif") === "1") actions.setUi({ notifOpen: true });
if (q.get("modal") === "open-office") actions.setUi({ modal: "open-office" });
if (q.get("rack") === "1") actions.openRack();
function visibleMore() {
  return [...document.querySelectorAll(".co-tab__more, .co-topbar__more")].find((x) => x.offsetParent !== null) || null;
}
function openCloseModal() {
  const b = visibleMore();
  if (!b) return;
  b.click();
  const item = document.querySelector(".co-menu:not([hidden]) .co-menu__item");
  if (item) item.click();
}
if (q.get("closemenu") === "1") visibleMore()?.click();
if (q.get("closemodal") === "1") openCloseModal();
if (scen === "loading") fakeSceneLoad();
if (q.get("keys") === "1") document.querySelector(".co-hud__help > .co-btn").click();
if (q.get("credits")) actions.setUi({ modal: "credits" });
log("dev", `harness tayyor · stsenariy=${scen}`);
