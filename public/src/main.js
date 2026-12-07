// Kompozitsiya ildizi: store, ws, ui va sahnani bir-biriga ulaydi. window.* global yo'q
// (istisno: ?debug bo'lsa window.__office = { store, scene }).
import { createStore, initialState, can, targetOf } from "./core/store.js";
import { createBus } from "./core/bus.js";
import { createPrefs } from "./core/prefs.js";
import { createActions } from "./core/actions.js";
import { colorOf, HELPER_COLORS, SHORT, ALIAS } from "./core/roles.js";
import { createWs, defaultWsUrl, defaultStatusUrl } from "./net/ws.js";
import { createScene } from "./scene/index.js";
import { demoOffice } from "./core/demo.js";
import { mount as mountTopbar } from "./ui3/topbar.js";
import { mount as mountRoster } from "./ui3/roster.js";
import { mount as mountSheet } from "./ui3/sheet.js";
import { mount as mountNotify } from "./ui3/notify.js";
import { mount as mountToast } from "./ui3/toast.js";
import { mount as mountModal } from "./ui3/modal-open.js";
import { mount as mountEmpty } from "./ui3/empty.js";
import { mount as mountGuest } from "./ui3/guestcard.js";
import { mount as mountHud3 } from "./ui3/hud.js";
import { mount as mountHints3 } from "./ui3/hints.js";
import { mount as mountLoading3 } from "./ui3/loading.js";
import { mount as mountRackMenu } from "./ui3/rackmenu.js";
import { mount as mountAttention } from "./ui3/attention.js";
// 2-bosqich modullari (ui3'da muqobili yo'q): terminal ko'zgusi, sahna yorliqlari, kamera HUD
import { mount as mountTerminal } from "./ui/terminal.js";
import { mount as mountLabels } from "./ui/labels.js";
import { parseEntryUrl } from "./core/entry-url.js";

// Fleet "Kirish" (?office) va egasi kodi (#c=) manzildan olinadi — core/entry-url.js
const entry = parseEntryUrl(location);
if (entry.cleanUrl) history.replaceState(null, "", entry.cleanUrl);

const params = new URLSearchParams(location.search);
const $ = (id) => document.getElementById(id);

const prefs = createPrefs();
const store = createStore(initialState(prefs));
// G2: foydalanuvchi sifatni tanlamagan bo'lsa — touch qurilmada 'low' (prefs'ga yozilmaydi)
const autoLow = () => !prefs.hasQuality();
if (autoLow() && matchMedia("(pointer: coarse)").matches) store.set({ ui: { ...store.get().ui, quality: "low" } });
const bus = createBus();
const ws = createWs({ store, url: defaultWsUrl(), statusUrl: defaultStatusUrl(), transformOffice: params.has("demo") ? demoOffice : null,
  initialOffice: [entry.office, prefs.lastOffice()] });
store.subscribe((s) => s.office && s.office.sess, (sess) => { if (sess) prefs.saveLastOffice(sess); });

// --- sahna ---
const wrap = $("scene-wrap");
const labelLayer = $("labels");
const scene = createScene(wrap, {
  assetsBase: "models/", quality: store.get().ui.quality, labelLayer,
  characters: params.get("chars") || undefined,         // personaj paketi id (public/packs/<id>), sukut — packs/index.json active
  roles: { HELPER_COLORS, SHORT, ALIAS },
  reducedMotion: matchMedia("(prefers-reduced-motion: reduce)").matches,
});
const actions = createActions({ store, ws, bus, prefs, scene: () => scene });

// sahna hodisalari → bus (sahna bus'ni bilmaydi)
scene.on("select", (t) => bus.emit("select", t));
scene.on("hover", (t) => bus.emit("hover", t));
scene.on("view", (v) => bus.emit("scene-view", v));
scene.on("activity", (a) => bus.emit("scene-activity", a));
scene.on("ready", () => { if (store.get().ui.sceneState === "loading") actions.setUi({ sceneState: "ready" }); });
scene.on("error", ({ stage, err }) => {
  console.warn("sahna:", stage, err);
  if (stage !== "assets" && store.get().ui.sceneState !== "off") actions.setUi({ sceneState: "error" });
  // WebGL/ishga tushish xatosi — yuklanish kartasi (ui3/loading.js) ko'rsatadi; modul yuklanmasa qo'shimcha "yangilang" toast'i
  if (stage === "init") actions.toast("3D sahna yuklanmadi — sahifani yangilang. Terminal va boshqaruv ishlaydi.", { warn: true });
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
  // ko'zgu faqat "watch" cap bilan; bo'sh id (v2 mehmon) yuborilmaydi — targetOf null → drawer yopildi
  if (can(store.get(), "watch")) ws.send({ t: "watch", ...(targetOf(cur) || { agentId: null }) });
  scene.focus(!cur ? null : cur.kind === "agent" ? { kind: "agent", role: cur.role } : { kind: "rack" });
});
store.subscribe((s) => s.ui.timeOfDay, (m) => scene.setTimeOfDay(m));
// G2: mehmon rejimida (sifat tanlanmagan bo'lsa) — 'low'
store.subscribe((s) => s.guest, (g) => { if (g && autoLow() && store.get().ui.quality !== "low") actions.setQuality("low", { save: false }); });
if (store.get().ui.timeOfDay !== "auto") scene.setTimeOfDay(store.get().ui.timeOfDay);
new ResizeObserver(() => scene.resize()).observe(wrap);

// --- UI ---
const ctx = { store, bus, ws: ws.facade, actions, scene };
mountTopbar($("co-topbar"), ctx);
mountRoster($("co-rail"), ctx);
// Rail kanvas ustida suzadi (insets bermaydi): uning dam holatdagi o'ng cheti sahnaga — uy kadrida chap pod yorliqlari
// rail ostida qolmaydi. Peek/drawer (is-open) vaqtinchalik — kadr qimirlamasin.
{
  const rail = $("co-rail").querySelector(".co-rail");
  let last = -1;
  const report = () => {
    if (!rail || rail.classList.contains("is-open")) return;
    const left = rail.hidden || !rail.offsetWidth ? 0 : Math.max(0, Math.round(rail.getBoundingClientRect().right - wrap.getBoundingClientRect().left));
    if (Math.abs(left - last) < 2) return;
    last = left;
    scene.setOverlayInsets({ left });
  };
  if (rail) { new ResizeObserver(report).observe(rail); new MutationObserver(report).observe(rail, { attributes: true, attributeFilter: ["class", "hidden"] }); }
  addEventListener("resize", report);
  report();
}
const sheet = mountSheet($("co-sheet"), ctx);
mountTerminal(sheet.terminalSlot, ctx);
mountGuest($("co-guestcard"), ctx);
mountEmpty($("co-empty"), ctx);
mountNotify($("co-notify"), ctx);
mountModal($("co-modal"), ctx);
mountToast($("co-toasts"), ctx);
mountLabels(labelLayer, ctx);
mountHud3($("co-hud"), ctx);
mountHints3($("co-hints"), ctx);
mountLoading3($("co-loading"), ctx);
mountRackMenu($("co-rackmenu"), ctx);
mountAttention($("co-attention"), ctx);

// body holatlari: mehmon, ulanish, ochiq sheet; sahna sheet ustida qoladi (--stage-bottom)
function syncBody() {
  const s = store.get();
  const b = document.body;
  b.classList.toggle("guest", !!s.guest);   // body.is-guest ni ui3/guestcard boshqaradi
  b.dataset.conn = s.conn;
  b.classList.toggle("drawer-open", !!s.current);
  const snap = s.ui.sheetMax ? 92 : s.ui.sheetSnap;
  $("stage").style.setProperty("--stage-bottom", s.current && !s.guest ? `${snap}vh` : "0px");
}
syncBody();
store.subscribe((s) => [s.guest, s.conn, !!s.current, s.ui.sheetSnap, s.ui.sheetMax], syncBody);
ws.facade.on("model-result", (m) => actions.toast(
  m.ok ? `${m.role}: endi ${m.model} modelida ishlaydi` : `${m.role}: model almashmadi — ${m.err || "xato"}`,
  m.ok ? {} : { warn: true, state: "error" },
));

// --- klaviatura: 1..9 va Esc ui3 (roster, sheet) da; bu yerda 0 — 10-xodim ---
document.addEventListener("keydown", (ev) => {
  if (ev.key !== "0" || ev.ctrlKey || ev.metaKey || ev.altKey || ev.repeat) return;
  const t = ev.target;
  if (t instanceof Element && (t.closest(".xterm") || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable)) return;
  const o = store.get().office;
  if (store.get().ui.modal || !o || o.agents.length < 10) return;
  ev.preventDefault();   // tugma terminalga `input` bo'lib tushmasin
  actions.openAgent(o.agents[9].role);
});

if (params.has("debug")) window.__office = { store, scene, bus, actions };
ws.connect();
