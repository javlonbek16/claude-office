// core/actions.js: soxta ws va prefs, haqiqiy bus va store bilan.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createActions } from "../../public/src/core/actions.js";
import { createBus } from "../../public/src/core/bus.js";
import { createStore, initialState } from "../../public/src/core/store.js";
import { CAPS } from "../../public/src/net/protocol.js";

const agent = (role, agentId, extra = {}) => ({ role, agentId, state: "idle", ...extra });
const mkOffice = (sess, agents, services = []) => ({ sess, agents, services });

// id'lar shaffof satr: klient prefiksga tayanmaydi (protocol-v3 §2)
function setup({ office = mkOffice("cp-a", [agent("lead", "L1"), agent("qa", "Q2")]), proto = 2, guest = false, caps = guest ? ["view"] : [...CAPS] } = {}) {
  const sent = [];
  const handlers = new Map();
  const ws = {
    sent,
    send: (m) => { sent.push(m); return true; },
    on: (t, cb) => { handlers.set(t, cb); return () => handlers.delete(t); },
    emit: (m) => { const cb = handlers.get(m.t); if (cb) cb(m); },
  };
  const saved = { history: null, readIds: null, ui: null, quality: null };
  const prefs = {
    taskHistory: () => [],
    saveTaskHistory: (l) => { saved.history = l.slice(); },
    saveReadIds: (s) => { saved.readIds = new Set(s); },
    saveUi: (u) => { saved.ui = u; },
    saveQuality: (q) => { saved.quality = q; },
  };
  const bus = createBus();
  const events = [];
  for (const name of ["toast", "rack-menu"]) bus.on(name, (p) => events.push([name, p]));
  const store = createStore({ ...initialState(), office, proto, guest, caps });
  const actions = createActions({ store, ws, bus, prefs });
  return { actions, store, ws, sent, saved, events };
}

test("openAgent: current {kind, role, agentId}", () => {
  const { actions, store } = setup();
  assert.equal(actions.openAgent("qa"), true);
  assert.deepEqual(store.get().current, { kind: "agent", role: "qa", agentId: "Q2" });
  assert.equal(actions.openAgent("nope"), false);
  assert.deepEqual(store.get().current, { kind: "agent", role: "qa", agentId: "Q2" });
});

test("openRack: servis yo'q → toast", () => {
  const { actions, store, events } = setup();
  actions.openRack();
  assert.equal(events.length, 1);
  assert.equal(events[0][0], "toast");
  assert.equal(store.get().current, null);
});

test("openRack: ofis yo'q → toast", () => {
  const { actions, events } = setup({ office: null });
  actions.openRack();
  assert.equal(events[0][0], "toast");
});

test("openRack: bitta servis → openService", () => {
  const { actions, store, events } = setup({ office: mkOffice("cp-a", [], [{ name: "app", serviceId: "S9" }]) });
  actions.openRack();
  assert.deepEqual(store.get().current, { kind: "service", name: "app", serviceId: "S9" });
  assert.equal(events.length, 0);
});

test("openRack: ko'p servis → bus 'rack-menu'", () => {
  const services = [{ name: "app", serviceId: "S8" }, { name: "queue", serviceId: "S9" }];
  const { actions, store, events } = setup({ office: mkOffice("cp-a", [], services) });
  actions.openRack();
  assert.deepEqual(events, [["rack-menu", services]]);
  assert.equal(store.get().current, null);
});

test("closeSheet: current null, sheetMax false", () => {
  const { actions, store } = setup();
  actions.openAgent("lead");
  actions.setUi({ sheetMax: true });
  actions.closeSheet();
  assert.equal(store.get().current, null);
  assert.equal(store.get().ui.sheetMax, false);
});

test("sendTask: ws task + tarix", () => {
  const { actions, sent, saved, events } = setup();
  assert.equal(actions.sendTask("salom"), false);   // current yo'q
  actions.openAgent("qa");
  assert.equal(actions.sendTask("  test yoz  "), true);
  assert.deepEqual(sent, [{ t: "task", agentId: "Q2", text: "test yoz" }]);
  assert.deepEqual(saved.history, ["test yoz"]);
  actions.sendTask("test yoz");                     // ketma-ket takror tarixga qo'shilmaydi
  assert.deepEqual(actions.taskHistory(), ["test yoz"]);
  assert.equal(actions.sendTask("   "), false);
  assert.ok(events.some(([n]) => n === "toast"));
});

test("answerPermission: proto < 2 → no-op", () => {
  const { actions, store, sent } = setup({ proto: 1 });
  assert.equal(actions.answerPermission("L1", "p1", "yes"), false);
  assert.deepEqual(sent, []);
  assert.deepEqual(store.get().permPending, {});
});

test("answerPermission: guest → no-op", () => {
  const { actions, sent } = setup({ guest: true });
  assert.equal(actions.answerPermission("L1", "p1", "yes"), false);
  assert.deepEqual(sent, []);
});

test("answerPermission: yuboradi va permPending o'rnatadi; permission-result tozalaydi", () => {
  const { actions, store, ws, sent } = setup();
  assert.equal(actions.answerPermission("L1", "p1", "yes"), true);
  assert.deepEqual(sent, [{ t: "answer_permission", agentId: "L1", id: "p1", choice: "yes" }]);
  assert.deepEqual(store.get().permPending, { L1: "p1" });
  ws.emit({ t: "permission-result", ok: true, agentId: "L1", id: "p1", choice: "yes" });
  assert.deepEqual(store.get().permPending, {});
});

test("answerPermission: state'da permission id o'zgarsa pending tozalanadi", () => {
  const perm = { id: "p1" };
  const office = mkOffice("cp-a", [agent("lead", "L1", { state: "waiting", permission: perm }), agent("qa", "Q2")]);
  const { actions, store } = setup({ office });
  actions.answerPermission("L1", "p1", "yes");
  // boshqa agent o'zgardi, L1 dagi dialog hali o'sha → pending qoladi
  store.set({ office: mkOffice("cp-a", [office.agents[0], agent("qa", "Q2", { state: "busy" })]) });
  assert.deepEqual(store.get().permPending, { L1: "p1" });
  // L1 da yangi dialog id → pending tugaydi
  store.set({ office: mkOffice("cp-a", [agent("lead", "L1", { state: "waiting", permission: { id: "p2" } }), office.agents[1]]) });
  assert.deepEqual(store.get().permPending, {});
});

test("answerPermission: permission yo'qolsa pending tozalanadi", () => {
  const office = mkOffice("cp-a", [agent("lead", "L1", { permission: { id: "p1" } })]);
  const { actions, store } = setup({ office });
  actions.answerPermission("L1", "p1", "no");
  store.set({ office: mkOffice("cp-a", [agent("lead", "L1", { state: "busy" })]) });
  assert.deepEqual(store.get().permPending, {});
});

test("answerPermission: ws.send false bo'lsa pending o'rnatilmaydi", () => {
  const { actions, store, ws } = setup();
  ws.send = () => false;
  assert.equal(actions.answerPermission("L1", "p1", "yes"), false);
  assert.deepEqual(store.get().permPending, {});
});

test("openNotif: shu ofisda → agent ochiladi, o'qilgan deb belgilanadi", () => {
  const { actions, store, sent, saved } = setup();
  actions.setUi({ notifOpen: true });
  actions.openNotif({ id: "n1", sess: "cp-a", agentId: "Q2", role: "qa" });
  assert.deepEqual(store.get().current, { kind: "agent", role: "qa", agentId: "Q2" });
  assert.ok(store.get().readIds.has("n1"));
  assert.ok(saved.readIds.has("n1"));
  assert.equal(store.get().ui.notifOpen, false);
  assert.deepEqual(sent, []);
});

test("openNotif: boshqa ofisda → {t:'office'}, ofis kelgach agent ochiladi", () => {
  const { actions, store, sent } = setup();
  actions.openNotif({ id: "n2", sess: "cp-b", agentId: "D7", role: "dev" });
  assert.deepEqual(sent, [{ t: "office", sess: "cp-b" }]);
  assert.equal(store.get().current, null);
  // hali eski ofis yangilanishi — ochilmaydi
  store.set({ office: mkOffice("cp-a", [agent("lead", "L1")]) });
  assert.equal(store.get().current, null);
  store.set({ office: mkOffice("cp-b", [agent("dev", "D7")]) });
  assert.deepEqual(store.get().current, { kind: "agent", role: "dev", agentId: "D7" });
  // bir marta: keyingi yangilanishda qayta ochilmaydi
  actions.closeSheet();
  store.set({ office: mkOffice("cp-b", [agent("dev", "D7", { state: "busy" })]) });
  assert.equal(store.get().current, null);
});

test("termInput/termScroll/termFit: current agentId bilan yuboriladi", () => {
  const { actions, sent } = setup();
  assert.equal(actions.termInput("x"), false);   // current yo'q
  actions.openAgent("lead");
  actions.termInput("ls\r");
  actions.termScroll({ up: true, n: 3, x: 1, y: 2 });
  actions.termFit(120, 40);
  assert.deepEqual(sent, [
    { t: "input", data: "ls\r", agentId: "L1" },
    { t: "scroll", up: true, n: 3, x: 1, y: 2, agentId: "L1" },
    { t: "fit", cols: 120, rows: 40, agentId: "L1" },
  ]);
});

test("closeOffice: {t:'close_office', office, confirm:'close', force}", () => {
  const { actions, sent } = setup();
  assert.equal(actions.closeOffice("cp-b"), true);
  actions.closeOffice("cp-b", { force: true });
  actions.closeOffice("cp-b", { force: 1 });
  assert.deepEqual(sent, [
    { t: "close_office", office: "cp-b", confirm: "close", force: false },
    { t: "close_office", office: "cp-b", confirm: "close", force: true },
    { t: "close_office", office: "cp-b", confirm: "close", force: true },
  ]);
});

test("closeOffice: mehmonda va bo'sh nomda no-op", () => {
  const { actions, sent } = setup({ guest: true });
  assert.equal(actions.closeOffice("cp-a", { force: true }), false);
  const o = setup();
  assert.equal(o.actions.closeOffice(""), false);
  assert.deepEqual(sent, []);
  assert.deepEqual(o.sent, []);
});

test("closeOffice: aloqa yo'q → false", () => {
  const { actions, ws } = setup();
  ws.send = () => false;
  assert.equal(actions.closeOffice("cp-a"), false);
});

// --- caps (protocol-v3 §4): amal faqat can(cap) bilan ---
test("caps: cap yo'q bo'lsa task/model/input/fit/scroll/permit/open/convos/close yuborilmaydi", () => {
  const office = mkOffice("cp-a", [agent("lead", "L1", { permission: { id: "p1" } })]);
  const { actions, sent, store } = setup({ office, caps: ["view"] });
  actions.openAgent("lead");
  assert.equal(actions.sendTask("x"), false);
  assert.equal(actions.setModel("opus"), false);
  assert.equal(actions.termInput("x"), false);
  assert.equal(actions.termFit(80, 24), false);
  assert.equal(actions.termScroll({ up: true, n: 1, x: 1, y: 1 }), false);
  assert.equal(actions.answerPermission("L1", "p1", "1"), false);
  assert.equal(actions.openOffice("/x"), false);
  assert.equal(actions.loadConvos("/x"), false);
  assert.equal(actions.closeOffice("cp-a"), false);
  assert.deepEqual(sent, []);
  assert.deepEqual(store.get().permPending, {});
});

test("caps: faqat watch — terminal ko'zgusi (fit/scroll) bor, yozish (input) yo'q", () => {
  const { actions, sent } = setup({ caps: ["view", "watch"] });
  actions.openAgent("lead");
  assert.equal(actions.termInput("x"), false);
  assert.equal(actions.termFit(80, 24), true);
  assert.deepEqual(sent, [{ t: "fit", cols: 80, rows: 24, agentId: "L1" }]);
});

test("servis: current {kind:'service', serviceId}; terminal serviceId bilan, task yuborilmaydi", () => {
  const { actions, sent } = setup({ office: mkOffice("cp-a", [], [{ name: "app", serviceId: "S9" }]) });
  actions.openService("app");
  actions.termInput("q");
  assert.equal(actions.sendTask("salom"), false);
  assert.equal(actions.setModel("opus"), false);
  assert.deepEqual(sent, [{ t: "input", data: "q", serviceId: "S9" }]);
});

test("v2 mehmon: bo'sh agentId — hech narsa yuborilmaydi, notif rol bo'yicha topiladi", () => {
  const office = mkOffice("cp-a", [agent("lead", ""), agent("qa", "")]);
  const { actions, store, sent } = setup({ office, caps: [...CAPS] });   // caps bo'lsa ham bo'sh id ketmaydi
  actions.openAgent("qa");
  assert.deepEqual(store.get().current, { kind: "agent", role: "qa", agentId: "" });
  assert.equal(actions.termInput("x"), false);
  assert.equal(actions.sendTask("x"), false);
  assert.deepEqual(sent, []);
  actions.closeSheet();
  actions.openNotif({ id: "n1", sess: "cp-a", agentId: "", role: "lead" });
  assert.equal(store.get().current.role, "lead");
});

test("permission-result agentId'siz (null) pending'ni tozalamaydi", () => {
  const { actions, store, ws } = setup();
  actions.answerPermission("L1", "p1", "yes");
  ws.emit({ t: "permission-result", ok: false, agentId: null, id: "p1", choice: "yes", err: "agent" });
  assert.deepEqual(store.get().permPending, { L1: "p1" });
});
