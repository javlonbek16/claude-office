// net/protocol.js adapteri (protocol-v3 §5): negotiate, capsFrom, normalize (v2 → ichki, v3 o'tadi), wire (ichki → v2|v3); can().
// Id'lar shaffof satr — testlar prefiksga tayanmaydi.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { negotiate, capsFrom, createProtocol, CAPS, PROTOCOL_VERSION } from "../../public/src/net/protocol.js";
import { can, targetOf, isTarget } from "../../public/src/core/store.js";

const proto = (v) => { const p = createProtocol(); if (v) p.setVersion(v); return p; };
const hasPane = (x) => JSON.stringify(x).includes('"pane"');

// ---------- negotiate / capsFrom ----------

test("negotiate: min(klient max 3, server v); son yoki satr, aks holda 1", () => {
  assert.equal(PROTOCOL_VERSION, 3);
  for (const [v, want] of [[3, 3], [4, 3], ["3", 3], [2, 2], ["2", 2], [2.5, 2], [1, 1], [0, 1], [undefined, 1], [null, 1], [[3], 1], ["x", 1]]) {
    assert.equal(negotiate({ t: "hello", v }), want, `v=${JSON.stringify(v)}`);
  }
  assert.equal(negotiate(null), 1);
});

test("capsFrom: v3 — hello.caps (noma'lumi tashlanadi, view doim); v2/v1 — mehmon view, egasi hammasi", () => {
  assert.deepEqual(capsFrom({ v: 3, caps: ["watch", "bogus", "permit"] }, 3), ["view", "watch", "permit"]);
  assert.deepEqual(capsFrom({ v: 3, guest: true, caps: ["view"] }, 3), ["view"]);
  assert.deepEqual(capsFrom({ v: 3 }, 3), ["view"]);                         // caps yo'q → faqat view
  assert.deepEqual(capsFrom({ v: 3, caps: "watch" }, 3), ["view"]);
  assert.deepEqual(capsFrom({ v: 2, guest: true }, 2), ["view"]);
  assert.deepEqual(capsFrom({ v: 2, guest: false }, 2), [...CAPS]);
  assert.deepEqual(capsFrom({ guest: false, caps: ["view"] }, 2), [...CAPS]); // v2 da caps e'tiborsiz
  assert.deepEqual(capsFrom({}, 1), [...CAPS]);
  assert.deepEqual(CAPS, ["view", "watch", "input", "task", "model", "permit", "open", "close", "convos"]);
});

test("can(): mehmon, v2 fallback, v3 caps; hello'gacha hech narsa", () => {
  assert.equal(can({ caps: [] }, "view"), false);
  assert.equal(can({}, "watch"), false);
  assert.equal(can(null, "watch"), false);
  const guest = { caps: capsFrom({ guest: true }, 2) };
  assert.equal(can(guest, "view"), true);
  for (const c of CAPS.slice(1)) assert.equal(can(guest, c), false, c);
  const owner = { caps: capsFrom({ guest: false }, 2) };
  for (const c of CAPS) assert.equal(can(owner, c), true, c);
  const v3 = { caps: capsFrom({ caps: ["watch", "task"] }, 3) };
  assert.equal(can(v3, "watch"), true);
  assert.equal(can(v3, "task"), true);
  assert.equal(can(v3, "input"), false);
  assert.equal(can(v3, "permit"), false);
});

test("targetOf / isTarget: tur bo'yicha id, bo'sh id — nishon yo'q", () => {
  assert.deepEqual(targetOf({ kind: "agent", role: "qa", agentId: "x1" }), { agentId: "x1" });
  assert.deepEqual(targetOf({ kind: "service", name: "app", serviceId: "y1" }), { serviceId: "y1" });
  assert.equal(targetOf({ kind: "agent", role: "qa", agentId: "" }), null);
  assert.equal(targetOf(null), null);
  assert.equal(isTarget({ kind: "agent", agentId: "x1" }, { agentId: "x1" }), true);
  assert.equal(isTarget({ kind: "agent", agentId: "x1" }, { serviceId: "x1" }), false);
  assert.equal(isTarget({ kind: "service", serviceId: "y1" }, { serviceId: "y1" }), true);
  assert.equal(isTarget({ kind: "agent", agentId: "" }, { agentId: "" }), false);
});

// ---------- normalize: v2 → ichki ----------

const v2State = () => ({
  t: "state", offices: ["cp-a"],
  office: {
    sess: "cp-a", repo: "a", dir: "/a", branch: "main",
    agents: [{ role: "lead", pane: "%1", state: "idle" }, { role: "qa", pane: "%2", state: "busy" }],
    services: [{ name: "app", pane: "%9", running: true, code: "" }],
  },
});

test("normalize state v2: agents → agentId, services → serviceId, pane yo'q; boshqa maydonlar o'zgarmaydi", () => {
  const p = proto();
  const src = v2State();
  const m = p.normalize(src);
  assert.deepEqual(m.office.agents, [{ role: "lead", agentId: "%1", state: "idle" }, { role: "qa", agentId: "%2", state: "busy" }]);
  assert.deepEqual(m.office.services, [{ name: "app", serviceId: "%9", running: true, code: "" }]);
  assert.equal(m.office.sess, "cp-a");
  assert.deepEqual(m.offices, ["cp-a"]);
  assert.equal(hasPane(m), false);
  assert.equal(src.office.agents[0].pane, "%1");   // kirish mutatsiya qilinmaydi
});

test("normalize state: office null va bo'sh ro'yxatlar", () => {
  const p = proto();
  const m = { t: "state", offices: [], office: null };
  assert.equal(p.normalize(m), m);
  const e = { t: "state", offices: ["cp-a"], office: { sess: "cp-a", agents: [], services: [] } };
  assert.equal(p.normalize(e), e);
});

test("normalize v2 mehmon: pane '' → agentId '' / serviceId '' (kalit rol bo'yicha qoladi)", () => {
  const p = proto();
  const m = p.normalize({ t: "state", offices: ["cp-a"], office: { sess: "cp-a", agents: [{ role: "lead", pane: "" }, { role: "qa", pane: "" }], services: [{ name: "app", pane: "" }] } });
  assert.deepEqual(m.office.agents, [{ role: "lead", agentId: "" }, { role: "qa", agentId: "" }]);
  assert.deepEqual(m.office.services, [{ name: "app", serviceId: "" }]);
  // bo'sh id servis deb tanilmaydi
  assert.deepEqual(p.normalize({ t: "screen", pane: "", screen: "" }), { t: "screen", agentId: "", screen: "" });
});

test("normalize screen v2: oxirgi state'dagi servis id'si → serviceId, aks holda agentId", () => {
  const p = proto();
  p.normalize(v2State());
  assert.deepEqual(p.normalize({ t: "screen", pane: "%9", screen: "log", cols: 80, rows: 24 }), { t: "screen", serviceId: "%9", screen: "log", cols: 80, rows: 24 });
  assert.deepEqual(p.normalize({ t: "screen", pane: "%1", screen: "x" }), { t: "screen", agentId: "%1", screen: "x" });
  assert.deepEqual(p.normalize({ t: "screen", pane: "%77", screen: "x" }), { t: "screen", agentId: "%77", screen: "x" });
  // yangi state'da servis yo'q — o'sha id endi agent
  p.normalize({ t: "state", offices: ["cp-a"], office: { sess: "cp-a", agents: [{ role: "x", pane: "%9" }], services: [] } });
  assert.deepEqual(p.normalize({ t: "screen", pane: "%9", screen: "" }), { t: "screen", agentId: "%9", screen: "" });
});

test("normalize permission-result v2: pane → agentId, err 'pane' → 'agent'; boshqa err o'zgarmaydi", () => {
  const p = proto();
  assert.deepEqual(p.normalize({ t: "permission-result", ok: false, pane: "%1", id: "p1", choice: "1", err: "pane" }),
    { t: "permission-result", ok: false, agentId: "%1", id: "p1", choice: "1", err: "agent" });
  assert.deepEqual(p.normalize({ t: "permission-result", ok: false, pane: null, id: null, choice: null, err: "pane" }),
    { t: "permission-result", ok: false, agentId: null, id: null, choice: null, err: "agent" });
  assert.deepEqual(p.normalize({ t: "permission-result", ok: true, pane: "%1", id: "p1", choice: "1" }),
    { t: "permission-result", ok: true, agentId: "%1", id: "p1", choice: "1" });
  assert.equal(p.normalize({ t: "permission-result", ok: false, pane: "%1", id: "p1", choice: "1", err: "stale" }).err, "stale");
});

test("normalize notifs / notif-add v2: service bo'lsa serviceId, aks holda agentId; key o'zgarmaydi", () => {
  const p = proto();
  for (const t of ["notifs", "notif-add"]) {
    const m = p.normalize({ t, items: [
      { id: "1", sess: "cp-a", pane: "%1", role: "lead", key: "cp-a:lead:done" },
      { id: "2", sess: "cp-a", pane: "%9", role: "", service: "app", key: "cp-a:app:error" },
      { id: "3", sess: "", pane: "", role: "", key: "::done" },
      { id: "4", sess: "cp-a", role: "x" },
    ], initial: true });
    assert.deepEqual(m.items, [
      { id: "1", sess: "cp-a", agentId: "%1", role: "lead", key: "cp-a:lead:done" },
      { id: "2", sess: "cp-a", serviceId: "%9", role: "", service: "app", key: "cp-a:app:error" },
      { id: "3", sess: "", agentId: "", role: "", key: "::done" },
      { id: "4", sess: "cp-a", role: "x" },
    ]);
    assert.equal(m.initial, true);
  }
});

test("normalize: boshqa turlar va buzilgan kadrlar o'zgarishsiz", () => {
  const p = proto();
  for (const m of [{ t: "toast", text: "x" }, { t: "hello", guest: false, v: 2 }, { t: "model-result", ok: true, role: "qa" }, { t: "notifs" }, { t: "notifs", items: null }]) {
    assert.equal(p.normalize(m), m);
  }
  assert.equal(p.normalize(null), null);
});

// ---------- normalize: v3 o'tadi, aralash poyga ----------

test("normalize v3 kadrlari o'zgarishsiz o'tadi (o'sha obyekt)", () => {
  const p = proto(3);
  const frames = [
    { t: "state", offices: ["cp-a"], office: { sess: "cp-a", agents: [{ role: "lead", agentId: "id-L" }], services: [{ name: "app", serviceId: "id-S" }] } },
    { t: "screen", serviceId: "id-S", screen: "" },
    { t: "screen", agentId: "id-L", screen: "" },
    { t: "permission-result", ok: false, agentId: "id-L", id: "p1", choice: "1", err: "agent" },
    { t: "notifs", items: [{ id: "1", agentId: "id-L", role: "lead" }, { id: "2", serviceId: "id-S", service: "app", role: "" }] },
    { t: "notif-add", items: [{ id: "3", agentId: "id-L" }] },
  ];
  for (const f of frames) assert.equal(p.normalize(f), f, f.t);
});

test("poyga: server hello v3, lekin bizning hello'mizgacha v2 shaklidagi notifs/state — baribir ichki shaklga", () => {
  const p = createProtocol();
  p.setVersion(3);   // hello {v:3} kelishildi
  const n = p.normalize({ t: "notifs", items: [{ id: "1", pane: "%1", role: "lead" }], initial: true });
  assert.deepEqual(n.items, [{ id: "1", agentId: "%1", role: "lead" }]);
  const s = p.normalize(v2State());
  assert.equal(hasPane(s), false);
  assert.equal(s.office.services[0].serviceId, "%9");
  // keyin server v3 ga o'tdi — v3 state ham to'g'ri, screen servisi ham taniladi
  const s3 = p.normalize({ t: "state", offices: ["cp-a"], office: { sess: "cp-a", agents: [{ role: "lead", agentId: "Lx" }], services: [{ name: "app", serviceId: "Sx" }] } });
  assert.equal(s3.office.agents[0].agentId, "Lx");
  assert.deepEqual(p.normalize({ t: "screen", pane: "Sx", screen: "" }), { t: "screen", serviceId: "Sx", screen: "" });
});

test("normalize: pane bilan birga id bo'lsa — id ustun, pane olib tashlanadi", () => {
  const p = proto();
  const m = p.normalize({ t: "state", offices: [], office: { sess: "s", agents: [{ role: "a", agentId: "real", pane: "%1" }], services: [] } });
  assert.deepEqual(m.office.agents, [{ role: "a", agentId: "real" }]);
});

// ---------- wire: ichki → sim ----------

const CASES = [
  // [ichki, v2, v3]
  [{ t: "watch", agentId: "A1" }, { t: "watch", pane: "A1" }, { t: "watch", agentId: "A1" }],
  [{ t: "watch", serviceId: "S1" }, { t: "watch", pane: "S1" }, { t: "watch", serviceId: "S1" }],
  [{ t: "watch", agentId: null }, { t: "watch", pane: null }, { t: "watch", agentId: null }],                  // drawer yopildi
  [{ t: "watch", agentId: null, serviceId: null }, { t: "watch", pane: null }, { t: "watch", agentId: null }],
  [{ t: "fit", agentId: "A1", cols: 80, rows: 24 }, { t: "fit", cols: 80, rows: 24, pane: "A1" }, { t: "fit", cols: 80, rows: 24, agentId: "A1" }],
  [{ t: "fit", serviceId: "S1", cols: 80, rows: 24 }, { t: "fit", cols: 80, rows: 24, pane: "S1" }, { t: "fit", cols: 80, rows: 24, serviceId: "S1" }],
  [{ t: "scroll", up: true, n: 2, x: 1, y: 3, serviceId: "S1" }, { t: "scroll", up: true, n: 2, x: 1, y: 3, pane: "S1" }, { t: "scroll", up: true, n: 2, x: 1, y: 3, serviceId: "S1" }],
  [{ t: "input", data: "ls\r", agentId: "A1" }, { t: "input", data: "ls\r", pane: "A1" }, { t: "input", data: "ls\r", agentId: "A1" }],
  [{ t: "task", agentId: "A1", text: "x" }, { t: "task", pane: "A1", text: "x" }, { t: "task", agentId: "A1", text: "x" }],
  [{ t: "model", agentId: "A1", model: "opus" }, { t: "model", pane: "A1", model: "opus" }, { t: "model", agentId: "A1", model: "opus" }],
  [{ t: "answer_permission", agentId: "A1", id: "p1", choice: "2", confirm: "always" },
    { t: "answer_permission", pane: "A1", id: "p1", choice: "2", confirm: "always" },
    { t: "answer_permission", agentId: "A1", id: "p1", choice: "2", confirm: "always" }],
];

test("wire v2: agentId/serviceId → pane, ortiqcha kalit yo'q (v2 RULES unknown_field)", () => {
  const p = proto(2);
  for (const [msg, v2] of CASES) {
    const out = p.wire(msg);
    assert.deepEqual(out, v2, JSON.stringify(msg));
    assert.equal("agentId" in out || "serviceId" in out, false);
  }
  assert.equal(createProtocol().v, 2);   // hello'gacha — v2 shakli
});

test("wire v3: aynan bitta id, pane yo'q", () => {
  const p = proto(3);
  for (const [msg, , v3] of CASES) {
    const out = p.wire(msg);
    assert.deepEqual(out, v3, JSON.stringify(msg));
    assert.equal(hasPane(out), false);
    assert.equal(("agentId" in out) + ("serviceId" in out), 1);
  }
});

test("wire: id'siz kadrlar o'zgarishsiz (o'sha obyekt), v1 ham pane", () => {
  for (const v of [1, 2, 3]) {
    const p = proto(v);
    for (const m of [{ t: "hello", v }, { t: "office", sess: "cp-a" }, { t: "visibility", hidden: true }, { t: "close_office", office: "cp-a", confirm: "close", force: false }, { t: "convos", dir: "/x" }]) {
      assert.equal(p.wire(m), m);
    }
  }
  assert.deepEqual(proto(1).wire({ t: "watch", agentId: "A1" }), { t: "watch", pane: "A1" });
});

test("reset: versiya v2 ga, servis id'lari tozalanadi", () => {
  const p = proto(3);
  p.normalize(v2State());
  p.reset();
  assert.equal(p.v, 2);
  assert.deepEqual(p.normalize({ t: "screen", pane: "%9", screen: "" }), { t: "screen", agentId: "%9", screen: "" });
});

// ---------- grep: `pane` so'zi faqat adapterda (F-5b qabul mezoni) ----------

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const PUBLIC = join(ROOT, "public");
const ADAPTER = "public/src/net/protocol.js";

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) {
      if (name === "node_modules") continue;
      walk(p, out);
    } else if (/\.(js|mjs|md|html)$/.test(name)) out.push(p);
  }
  return out;
}

test("public/ ichida `pane` so'zi faqat net/protocol.js da (legacy sahna ham istisno emas)", () => {
  const hits = [];
  const files = walk(PUBLIC);
  assert.ok(files.some((f) => relative(ROOT, f) === "public/src/scene/legacy/office3d.js"), "legacy sahna tekshiriladi");
  for (const f of files) {
    const rel = relative(ROOT, f).split("\\").join("/");
    if (rel === ADAPTER) continue;
    readFileSync(f, "utf8").split("\n").forEach((line, i) => { if (/\bpane\b/i.test(line)) hits.push(`${rel}:${i + 1}: ${line.trim().slice(0, 100)}`); });
  }
  assert.deepEqual(hits, []);
});
