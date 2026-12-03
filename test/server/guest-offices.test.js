"use strict";
// Mehmon ofislari (B9): mehmon faqat OFFICE_GUEST_OFFICES dagi ofislarni ko'radi, boshqa ofis nomi unga ketmaydi;
// branch faqat OFFICE_GUEST_SHOW_BRANCH=1 bilan
const test = require("node:test");
const assert = require("node:assert");
const path = require("path");
const { execFileSync } = require("child_process");
const { createPoller } = require("../../server/state-poller");
const { guestView } = require("../../server/auth");
const { parseGuestOffices } = require("../../server/config");
const { sleep, fakeClient } = require("./helpers");

const CONFIG = path.join(__dirname, "../../server/config");
const AUTH = path.join(__dirname, "../../server/auth");

const agent = (pane) => ({ role: "dev" + pane, pane, state: "idle", when: "", what: "", tokens: {} });
const mkState = (sess) => ({ sess, repo: sess.slice(3), dir: "/x", branch: "main", agents: [agent("%1")], services: [] });

function fakeSource(offices) {
  const src = {
    offices,
    states: Object.fromEntries(offices.map((s) => [s, mkState(s)])),
    fetchCalls: [],
    listOffices: async () => [...src.offices],
    fetchStates: async (list) => {
      src.fetchCalls.push([...list]);
      return new Map(list.map((s) => [s, src.states[s] == null ? null : JSON.parse(JSON.stringify(src.states[s]))]));
    },
  };
  return src;
}

function mk(t, source, opts = {}) {
  const p = createPoller({ source, interval: 20, warn: () => {}, guestView, ...opts });
  t.after(() => p.stop());
  return p;
}

// Mehmonga ketgan barcha xabarlar (satr holida) — taqiqlangan nom hech birida bo'lmasin
const assertNoLeak = (c, name) => {
  for (const s of c.sent) assert.ok(!s.includes(name), `mehmonga ketdi: ${s}`);
};

test("mehmon: ofislar ro'yxati ruxsat etilganlar bilan kesishadi (tartib saqlanadi); egasi hammasini ko'radi", async (t) => {
  const src = fakeSource(["cp-a", "cp-secret", "cp-b"]);
  const p = mk(t, src, { guestOffices: ["cp-b", "cp-a"] });
  const g = fakeClient({ guest: true }), u = fakeClient();
  p.subscribe(g, null);
  p.subscribe(u, null);
  await sleep(80);
  const gs = g.msgs("state");
  assert.ok(gs.length >= 1);
  assert.deepStrictEqual(gs[gs.length - 1].offices, ["cp-a", "cp-b"]);
  assert.strictEqual(gs[gs.length - 1].office.sess, "cp-a");
  assert.deepStrictEqual(u.msgs("state").pop().offices, ["cp-a", "cp-secret", "cp-b"]);
  await p.subscribe(u, "cp-secret");
  await sleep(40);
  assert.strictEqual(u.msgs("state").pop().office.sess, "cp-secret", "egasi o'zgarmagan");
  assertNoLeak(g, "secret");
});

test("mehmon: ruxsat etilmagan ofisga obuna e'tiborsiz — birinchi ruxsat etilgan ofis; nom hech qachon ketmaydi", async (t) => {
  const src = fakeSource(["cp-secret", "cp-b", "cp-c"]);
  const p = mk(t, src, { guestOffices: new Set(["cp-c", "cp-b"]) });
  const g = fakeClient({ guest: true });
  p.subscribe(g, "cp-secret"); // ro'yxat hali yo'q
  assert.notStrictEqual(g.office, "cp-secret");
  await sleep(80);
  assert.strictEqual(g.office, "cp-b");
  await p.subscribe(g, "cp-c");
  await sleep(40);
  assert.strictEqual(g.office, "cp-c", "ruxsat etilgan ofisga o'tadi");
  await p.subscribe(g, "cp-secret");
  await sleep(40);
  assert.strictEqual(g.office, "cp-b");
  const last = g.msgs("state").pop();
  assert.deepStrictEqual(last.offices, ["cp-b", "cp-c"]);
  assert.strictEqual(last.office.sess, "cp-b");
  assertNoLeak(g, "secret");
  assert.ok(src.fetchCalls.every((l) => !l.includes("cp-secret")), "mehmon uchun ruxsatsiz ofis so'ralmaydi");
});

test("mehmon: ruxsat etilgan ofis yo'qolsa office:null, offices []; takroriy xabar yo'q", async (t) => {
  const src = fakeSource(["cp-secret", "cp-b"]);
  const p = mk(t, src, { guestOffices: ["cp-b"] });
  const g = fakeClient({ guest: true });
  p.subscribe(g, null);
  await sleep(60);
  assert.strictEqual(g.msgs("state").pop().office.sess, "cp-b");
  src.offices = ["cp-secret"];
  await sleep(60);
  assert.strictEqual(g.office, null);
  const last = g.msgs("state").pop();
  assert.deepStrictEqual(last, { t: "state", offices: [], office: null });
  const n = g.sent.length;
  await sleep(100);
  assert.strictEqual(g.sent.length, n, "har tikda qayta yuborilmaydi");
  assertNoLeak(g, "secret");
});

test("mehmon: ruxsat ro'yxati bo'sh — offices [] va office null (fail closed)", async (t) => {
  const src = fakeSource(["cp-a", "cp-b"]);
  const p = mk(t, src, { guestOffices: [] });
  const g = fakeClient({ guest: true });
  p.subscribe(g, null);
  await sleep(60);
  await p.subscribe(g, "cp-a");
  await sleep(40);
  const st = g.msgs("state");
  assert.ok(st.length >= 1);
  for (const m of st) assert.deepStrictEqual(m, { t: "state", offices: [], office: null });
  assert.strictEqual(g.office, null);
  assertNoLeak(g, "cp-a");
  assertNoLeak(g, "cp-b");
  assert.deepStrictEqual(src.fetchCalls, []);
});

test("mehmon: ofis holati olinmasa ruxsatsiz ofisga avtomatik o'tmaydi", async (t) => {
  const src = fakeSource(["cp-a", "cp-secret"]);
  src.states["cp-a"] = null;
  const p = mk(t, src, { guestOffices: ["cp-a"] });
  const g = fakeClient({ guest: true });
  p.subscribe(g, null);
  await sleep(100);
  assert.strictEqual(g.office, "cp-a");
  assert.ok(src.fetchCalls.every((l) => !l.includes("cp-secret")));
  assertNoLeak(g, "secret");
});

test("guestView: branch standart holatda bo'sh, showBranch bilan ko'rinadi", () => {
  const st = mkState("cp-a");
  assert.strictEqual(guestView(st, { showBranch: false }).branch, "");
  assert.strictEqual(guestView(st, { showBranch: true }).branch, "main");
  const get = (v) => {
    const env = { ...process.env };
    delete env.OFFICE_GUEST;
    if (v === undefined) delete env.OFFICE_GUEST_SHOW_BRANCH; else env.OFFICE_GUEST_SHOW_BRANCH = v;
    const code = `require(${JSON.stringify(AUTH)}).guestView(${JSON.stringify(st)}).branch`;
    return execFileSync(process.execPath, ["-p", code], { env }).toString().trim();
  };
  assert.strictEqual(get(undefined), "");
  assert.strictEqual(get("true"), "");
  assert.strictEqual(get("1"), "main");
});

test("config: OFFICE_GUEST_OFFICES — trim, faqat cp-* nomlar, noto'g'rilari bitta warn bilan tashlanadi", () => {
  const warns = [];
  const w = (m) => warns.push(m);
  assert.deepStrictEqual(parseGuestOffices(" cp-a , bad,cp-b.x_1,, cp-a;rm, cp-, cp-a ", w), ["cp-a", "cp-b.x_1"]);
  assert.strictEqual(warns.length, 1);
  assert.match(warns[0], /bad/);
  assert.deepStrictEqual(parseGuestOffices(undefined, w), []);
  assert.deepStrictEqual(parseGuestOffices("", w), []);
  assert.deepStrictEqual(parseGuestOffices(" , ", w), []);
  assert.strictEqual(warns.length, 1);
  const get = (v) => {
    const env = { ...process.env };
    delete env.OFFICE_GUEST;
    if (v === undefined) delete env.OFFICE_GUEST_OFFICES; else env.OFFICE_GUEST_OFFICES = v;
    const code = `const c = require(${JSON.stringify(CONFIG)}); JSON.stringify([c.GUEST_OFFICES, c.GUEST_SHOW_BRANCH])`;
    return JSON.parse(execFileSync(process.execPath, ["-p", code], { env, stdio: ["ignore", "pipe", "ignore"] }).toString());
  };
  assert.deepStrictEqual(get(undefined)[0], []);
  assert.deepStrictEqual(get("cp-x, nope")[0], ["cp-x"]);
});

test("guestShare (§3.6.2): faqat egasiga state.guestShare; o'zgarsa qayta yuboriladi; mehmonda maydon yo'q; xato — tashlanmaydi", async (t) => {
  const src = fakeSource(["cp-a", "cp-b"]);
  let share = null;
  let boom = false;
  const p = mk(t, src, { guestOffices: ["cp-a"], guestShare: () => { if (boom) throw new Error("x"); return share; } });
  const g = fakeClient({ guest: true }), u = fakeClient();
  p.subscribe(g, null);
  p.subscribe(u, null);
  await sleep(80);
  assert.strictEqual(u.msgs("state").pop().guestShare, null, "fayl yo'q — null");
  share = { enabled: true, offices: ["cp-a"], showBranch: false };
  await sleep(80);
  assert.deepStrictEqual(u.msgs("state").pop().guestShare, share, "o'zgarish egasiga yetdi");
  const n = u.msgs("state").length;
  await sleep(80);
  assert.strictEqual(u.msgs("state").length, n, "o'zgarmasa qayta yuborilmaydi");
  boom = true;
  await sleep(80);
  assert.deepStrictEqual(u.msgs("state").pop().guestShare, share, "xato — oxirgi qiymat qoladi");
  for (const s of g.sent) assert.ok(!s.includes("guestShare"), `mehmonga guestShare ketdi: ${s}`);
});

test("guestShare berilmasa (mehmon serveri) — egasi xabarida ham maydon yo'q", async (t) => {
  const src = fakeSource(["cp-a"]);
  const p = mk(t, src);
  const u = fakeClient();
  p.subscribe(u, null);
  await sleep(80);
  for (const s of u.sent) assert.ok(!s.includes("guestShare"), s);
});

test("mehmon: ruxsatsiz ofis ochilishi/yopilishi mehmonga qayta state bermaydi (vaqt signali yo'q); ruxsat etilgani — beradi", async (t) => {
  const src = fakeSource(["cp-a", "cp-b"]);
  const p = mk(t, src, { guestOffices: ["cp-a", "cp-c"] });
  const g = fakeClient({ guest: true }), u = fakeClient();
  p.subscribe(g, null);
  p.subscribe(u, null);
  await sleep(80);
  const g0 = g.msgs("state").length, u0 = u.msgs("state").length;
  src.offices = ["cp-a", "cp-b", "cp-secret"];
  src.states["cp-secret"] = mkState("cp-secret");
  await sleep(80);
  assert.ok(u.msgs("state").length > u0, "egasi yangi ro'yxatni oldi");
  assert.strictEqual(g.msgs("state").length, g0, "mehmonga hech narsa ketmadi");
  src.offices = ["cp-a"];
  await sleep(80);
  assert.strictEqual(g.msgs("state").length, g0, "ruxsatsiz ofislar yopildi — mehmonga hech narsa");
  src.offices = ["cp-a", "cp-c"];
  src.states["cp-c"] = mkState("cp-c");
  await sleep(80);
  assert.ok(g.msgs("state").length > g0, "ruxsat etilgan ofis ochildi — mehmonga yangi ro'yxat");
  assert.deepStrictEqual(g.msgs("state").pop().offices, ["cp-a", "cp-c"]);
  assertNoLeak(g, "secret");
  assertNoLeak(g, "cp-b");
});
