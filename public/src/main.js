// Kompozitsiya ildizi: store, ws, ui va sahnani bir-biriga ulaydi. window.* global yo'q
// (istisno: ?debug bo'lsa window.__office = { store, scene }).
import { createStore, initialState } from "./core/store.js";
import { createBus } from "./core/bus.js";
import { createPrefs } from "./core/prefs.js";
import { createActions } from "./core/actions.js";
import { colorOf, HELPER_COLORS, SHORT, ALIAS } from "./core/roles.js";
import { createWs, defaultWsUrl } from "./net/ws.js";
import { createScene } from "./scene/index.js";
import { demoOffice } from "./core/demo.js";
import { mount as mountTopbar } from "./ui/topbar.js";
import { mount as mountSheet } from "./ui/sheet.js";
import { mount as mountNotify } from "./ui/notify.js";
import { mount as mountModal } from "./ui/modal-open.js";
import { mount as mountLabels } from "./ui/labels.js";
import { mount as mountHud } from "./ui/hud.js";
import { mount as mountEmpty } from "./ui/empty.js";
import { mount as mountGuest } from "./ui/guestcard.js";

const params = new URLSearchParams(location.search);
const $ = (id) => document.getElementById(id);

const prefs = createPrefs();
const store = createStore(initialState(prefs));
const bus = createBus();
const ws = createWs({ store, url: defaultWsUrl(), transformOffice: params.has("demo") ? demoOffice : null });

// --- sahna ---
const wrap = $("scene-wrap");
const labelLayer = $("labels");
const scene = createScene(wrap, {
  assetsBase: "models/", quality: store.get().ui.quality, labelLayer,
  roles: { HELPER_COLORS, SHORT, ALIAS },
  reducedMotion: matchMedia("(prefers-reduced-motion: reduce)").matches,
});
const actions = createActions({ store, ws, bus, prefs, scene: () => scene });

// sahna hodisalari → bus (sahna bus'ni bilmaydi)
scene.on("select", (t) => bus.emit("select", t));
scene.on("hover", (t) => bus.emit("hover", t));
scene.on("view", (v) => bus.emit("scene-view", v));
scene.on("activity", (a) => bus.emit("scene-activity", a));
scene.on("error", ({ stage, err }) => {
  console.warn("sahna:", stage, err);
  if (stage !== "assets") actions.toast("3D sahna ishga tushmadi (WebGL). Terminal va boshqaruv ishlaydi.", { warn: true });
});
bus.on("select", (t) => {
  if (!t) return actions.closeSheet();
  if (t.kind === "rack") return actions.openRack();
  actions.openAgent(t.role);
});

// store → sahna: agent obyektlari memo qilinadi, shuning uchun o'zgarmagan ofis = bir xil snapshot (0 ish)
// (faqat token/vaqt o'zgargan agent sahna uchun o'sha obyekt bo'lib qoladi)
const byRole = new Map();
const sameHelpers = (x, y) => x.length === y.length && x.every((h, i) => h.type === y[i].type);
const sceneAgent = (a) => {
  const v = { role: a.role, state: a.state, color: colorOf(a), model: a.model, helpers: a.helpers || [], what: a.what || "" };
  const p = byRole.get(a.role);
  if (p && p.state === v.state && p.color === v.color && p.model === v.model && p.what === v.what && sameHelpers(p.helpers, v.helpers)) return p;
  byRole.set(a.role, v);
  return v;
};
let snapFor = null, snap = null;
function toSnapshot(o) {
  if (!o) return null;
  if (o === snapFor) return snap;
  snapFor = o;
  const agents = o.agents.map(sceneAgent);
  snap = snap && snap.sess === o.sess && snap.repo === o.repo && agents.length === snap.agents.length && agents.every((x, i) => x === snap.agents[i]) && o.services === snap.services
    ? snap : { sess: o.sess, repo: o.repo, agents, services: o.services };
  return snap;
}
store.subscribe((s) => s.office, (o) => scene.setOffice(toSnapshot(o)));
store.subscribe((s) => s.current, (cur) => {
  ws.send({ t: "watch", pane: cur ? cur.pane : null });
  scene.focus(!cur ? null : cur.kind === "agent" ? { kind: "agent", role: cur.role } : { kind: "rack" });
});
store.subscribe((s) => s.ui.timeOfDay, (m) => scene.setTimeOfDay(m));
if (store.get().ui.timeOfDay !== "auto") scene.setTimeOfDay(store.get().ui.timeOfDay);
new ResizeObserver(() => scene.resize()).observe(wrap);

// --- UI ---
const ctx = { store, bus, ws: ws.facade, actions, scene };
mountTopbar($("topbar"), ctx);
mountSheet($("drawer"), ctx);
mountNotify($("notif-panel"), ctx);
mountModal($("modal"), ctx);
mountLabels(labelLayer, ctx);
mountHud(wrap, ctx);
mountEmpty($("empty"), ctx);
mountGuest($("guest-note"), ctx);

// --- klaviatura: 1..0 — xodimni ochish, Esc — yopish ---
document.addEventListener("keydown", (ev) => {
  const a = document.activeElement;
  const inTerm = a && a.classList.contains("xterm-helper-textarea");
  const inInput = a && ["INPUT", "TEXTAREA"].includes(a.tagName) && !inTerm;
  if (inTerm || inInput || store.get().ui.modal) return;
  if (ev.key === "Escape") actions.closeSheet();
  const n = ev.key === "0" ? 10 : Number(ev.key);   // 0 — 10-xodim
  const o = store.get().office;
  if (o && n >= 1 && n <= o.agents.length) {
    // tugma terminalga (yangi fokus) `input` bo'lib tushmasin — ruxsat dialogida raqam variantni tanlab yuboradi
    ev.preventDefault();
    actions.openAgent(o.agents[n - 1].role);
  }
});

if (params.has("debug")) window.__office = { store, scene, bus, actions };
ws.connect();
