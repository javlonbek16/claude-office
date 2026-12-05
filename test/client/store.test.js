// core/store.js: createStore, normalizeOffice, reuseList, selektorlar, initialState.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  createStore, shallowEq, reuseList, normalizeOffice, initialState,
  selAgent, selCurrentAgent, selUnread, selWaiting,
} from "../../public/src/core/store.js";

const agent = (role, extra = {}) => ({ role, agentId: `id-${role}`, state: "idle", ...extra });
const office = (agents, extra = {}) => ({ sess: "cp-a", agents, services: [], ...extra });

// ---------- createStore ----------

test("get/set: sayoz birlashtiradi", () => {
  const st = createStore({ a: 1, b: 2 });
  st.set({ b: 3 });
  assert.deepEqual(st.get(), { a: 1, b: 3 });
});

test("set: qiymatlar bir xil bo'lsa no-op, subscriber chaqirilmaydi", () => {
  const st = createStore({ a: 1, b: 2 });
  const before = st.get();
  let calls = 0;
  st.subscribe((s) => s, () => calls++);
  st.set({ a: 1, b: 2 });
  assert.equal(st.get(), before);   // state obyekti almashmagan
  assert.equal(calls, 0);
});

test("subscribe: cb(next, prev) faqat selector natijasi o'zgarganda", () => {
  const st = createStore({ a: 1, b: 1 });
  const seen = [];
  st.subscribe((s) => s.a, (next, prev) => seen.push([next, prev]));
  st.set({ b: 2 });            // a o'zgarmadi
  st.set({ a: 5 });
  st.set({ a: 5, b: 9 });      // a yana o'sha
  st.set({ a: 6 });
  assert.deepEqual(seen, [[5, 1], [6, 5]]);
});

test("subscribe: massivlar sayoz taqqoslanadi", () => {
  const x = { id: 1 }, y = { id: 2 };
  const st = createStore({ list: [x, y], n: 0 });
  let calls = 0;
  st.subscribe((s) => s.list.filter(Boolean), () => calls++);   // har safar yangi massiv
  st.set({ n: 1 });
  assert.equal(calls, 0);
  st.set({ list: [x] });
  assert.equal(calls, 1);
});

test("subscribe: maxsus eq ishlatiladi", () => {
  const st = createStore({ v: 1 });
  let calls = 0;
  st.subscribe((s) => s.v, () => calls++, (a, b) => Math.abs(a - b) < 10);
  st.set({ v: 5 });
  assert.equal(calls, 0);
  st.set({ v: 50 });
  assert.equal(calls, 1);
});

test("unsubscribe: keyin cb chaqirilmaydi", () => {
  const st = createStore({ a: 1 });
  let calls = 0;
  const off = st.subscribe((s) => s.a, () => calls++);
  st.set({ a: 2 });
  off();
  st.set({ a: 3 });
  assert.equal(calls, 1);
});

test("shallowEq", () => {
  const o = {};
  assert.ok(shallowEq(1, 1));
  assert.ok(shallowEq(NaN, NaN));
  assert.ok(shallowEq([1, o], [1, o]));
  assert.ok(!shallowEq([1, {}], [1, {}]));
  assert.ok(!shallowEq([1], [1, 2]));
  assert.ok(!shallowEq({ a: 1 }, { a: 1 }));
});

// ---------- normalizeOffice / reuseList ----------

test("normalizeOffice: mazmuni bir xil ofis → eski obyekt qaytadi", () => {
  const prev = office([agent("lead"), agent("qa")]);
  const next = JSON.parse(JSON.stringify(prev));
  assert.equal(normalizeOffice(prev, next), prev);
});

test("normalizeOffice: o'zgargan agent yangi, qolganlari eski nusxa", () => {
  const prev = office([agent("lead"), agent("qa"), agent("dev")]);
  const next = JSON.parse(JSON.stringify(prev));
  next.agents[1].state = "busy";
  const out = normalizeOffice(prev, next);
  assert.notEqual(out, prev);
  assert.equal(out.agents[0], prev.agents[0]);
  assert.notEqual(out.agents[1], prev.agents[1]);
  assert.equal(out.agents[1].state, "busy");
  assert.equal(out.agents[2], prev.agents[2]);
  assert.equal(out.services, prev.services);   // servislar o'zgarmagan
});

test("normalizeOffice: ofis maydoni o'zgarsa yangi obyekt, agentlar eski", () => {
  const prev = office([agent("lead")], { title: "a" });
  const next = { ...JSON.parse(JSON.stringify(prev)), title: "b" };
  const out = normalizeOffice(prev, next);
  assert.notEqual(out, prev);
  assert.equal(out.title, "b");
  assert.equal(out.agents, prev.agents);
});

test("normalizeOffice: sess o'zgarsa yangi obyekt (eski nusxalar ishlatilmaydi)", () => {
  const prev = office([agent("lead")]);
  const next = { ...JSON.parse(JSON.stringify(prev)), sess: "cp-b" };
  const out = normalizeOffice(prev, next);
  assert.notEqual(out, prev);
  assert.equal(out.sess, "cp-b");
  assert.notEqual(out.agents[0], prev.agents[0]);
});

test("normalizeOffice: null va yetishmayotgan ro'yxatlar", () => {
  assert.equal(normalizeOffice(office([]), null), null);
  const out = normalizeOffice(null, { sess: "cp-a" });
  assert.deepEqual(out.agents, []);
  assert.deepEqual(out.services, []);
});

test("normalizeOffice: agents[i].permission o'zgarishsiz o'tadi", () => {
  const permission = { id: "p1", tool: "Bash", text: "npm install", options: ["yes", "no"] };
  const prev = office([agent("lead")]);
  const next = office([agent("lead", { state: "waiting", permission })]);
  const out = normalizeOffice(prev, next);
  assert.deepEqual(out.agents[0].permission, permission);
  // ikkinchi bir xil state — eski nusxa, permission ham saqlanadi
  const again = normalizeOffice(out, JSON.parse(JSON.stringify(next)));
  assert.equal(again, out);
  assert.deepEqual(again.agents[0].permission, permission);
});

test("reuseList: hammasi bir xil → eski massiv; tartib o'zgarsa yangi massiv, eski elementlar", () => {
  const prev = [{ k: "a", v: 1 }, { k: "b", v: 2 }];
  const key = (x) => x.k;
  assert.equal(reuseList(prev, JSON.parse(JSON.stringify(prev)), key), prev);
  const swapped = reuseList(prev, [{ k: "b", v: 2 }, { k: "a", v: 1 }], key);
  assert.notEqual(swapped, prev);
  assert.equal(swapped[0], prev[1]);
  assert.equal(swapped[1], prev[0]);
  const shorter = reuseList(prev, [{ k: "a", v: 1 }], key);
  assert.notEqual(shorter, prev);
  assert.equal(shorter[0], prev[0]);
  assert.equal(reuseList(prev, null, key), null);
});

// ---------- selektorlar ----------

test("selAgent / selCurrentAgent / selWaiting / selUnread", () => {
  const a = agent("lead"), b = agent("qa", { state: "waiting" });
  const s = {
    office: office([a, b]),
    current: { kind: "agent", role: "qa", agentId: "id-qa" },
    notifs: [{ id: "1" }, { id: "2" }, { id: "3" }],
    readIds: new Set(["2"]),
  };
  assert.equal(selAgent("lead")(s), a);
  assert.equal(selAgent("nope")(s), undefined);
  assert.equal(selCurrentAgent(s), b);
  assert.deepEqual(selWaiting(s), [b]);
  assert.equal(selUnread(s), 2);

  const empty = { office: null, current: null, notifs: [], readIds: new Set() };
  assert.equal(selAgent("lead")(empty), undefined);
  assert.equal(selCurrentAgent(empty), undefined);
  assert.equal(selCurrentAgent({ ...s, current: { kind: "service", name: "app" } }), undefined);
  assert.deepEqual(selWaiting(empty), []);
  assert.equal(selUnread(empty), 0);
});

// ---------- initialState ----------

test("initialState: prefs'siz standart qiymatlar", () => {
  const s = initialState();
  assert.equal(s.conn, "connecting");
  assert.equal(s.proto, 1);
  assert.equal(s.guest, false);
  assert.deepEqual(s.caps, []);   // hello'gacha hech qanday amal yo'q
  assert.deepEqual(s.offices, []);
  assert.equal(s.office, null);
  assert.equal(s.current, null);
  assert.ok(s.readIds instanceof Set);
  assert.deepEqual(s.permPending, {});
  assert.equal(s.guestShare, null);
  assert.deepEqual(s.ui, { quality: "med", sheetMax: false, sceneState: "loading", notifOpen: false, modal: null, sheetSnap: 64, railCollapsed: false, timeOfDay: "auto" });
});

test("initialState: prefs'dan readIds, quality, ui olinadi", () => {
  const ids = new Set(["x"]);
  const prefs = {
    readIds: () => ids,
    quality: () => "high",
    ui: () => ({ sheetSnap: 92, railCollapsed: true, timeOfDay: "night" }),
  };
  const s = initialState(prefs);
  assert.equal(s.readIds, ids);
  assert.equal(s.ui.quality, "high");
  assert.equal(s.ui.sheetSnap, 92);
  assert.equal(s.ui.railCollapsed, true);
  assert.equal(s.ui.timeOfDay, "night");
});
