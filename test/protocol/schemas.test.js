"use strict";
// schemas.cjs o'zi: validator to'g'ri ishlaydi, chegaralar kodga mos, hujjat va protocol.js typedef'lari bilan sinxron
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const S = require("./schemas.cjs");
const { MAX_PAYLOAD, GUEST_OK } = require("../../server/ws");
const config = require("../../server/config");

const ROOT = path.join(__dirname, "..", "..");
const ok = (dir, m, o) => assert.deepStrictEqual(S.check(dir, m, o).errors, [], JSON.stringify(m));
const bad = (dir, m, re, o) => {
  const e = S.check(dir, m, o).errors;
  assert.ok(e.length, `xato kutilgan: ${JSON.stringify(m).slice(0, 120)}`);
  if (re) assert.ok(e.some((x) => re.test(x)), e.join("; "));
};

const AGENT = {
  role: "coder", pane: "%2", state: "busy", when: "10s", what: "Edit x", model: "opus", color: "#fff",
  tokens: { today: 1, total: 2, ctx: 3, helpers: 0, parts: [1, 2] }, helpers: [],
};
const PERM = { id: "0123456789ab", type: "tool", prompt: "Do you want to proceed?", detail: "", options: [{ key: "1", label: "Yes", kind: "allow" }, { key: "4", label: "No", kind: "deny" }], since: 1796017466000 };
const office = (agents = [AGENT]) => ({ sess: "cp-a", repo: "a", dir: "/x", branch: "main", agents, services: [{ name: "app", pane: "%9", running: true, code: "" }] });

test("validator: turlar, chegaralar (code point), qat'iy obyekt, anyOf, refine", () => {
  const { validate, str, num, obj, arr, opt, any, nul, lit } = S;
  assert.deepStrictEqual(validate(str({ max: 2, cp: true }), "😀😀"), [], "code point bilan 2 ta");
  assert.strictEqual(validate(str({ max: 2 }), "😀😀").length, 1, "UTF-16 bilan 4 ta");
  assert.strictEqual(validate(num({ int: true }), 1.5).length, 1);
  assert.strictEqual(validate(num(), NaN).length, 1);
  assert.strictEqual(validate(obj({ a: str() }), { a: "x", b: 1 }).length, 1, "noma'lum maydon");
  assert.strictEqual(validate(obj({ a: opt(str()) }), {}).length, 0);
  assert.strictEqual(validate(obj({ a: str() }), {}).length, 1);
  assert.strictEqual(validate(arr(num(), { max: 1 }), [1, 2]).length, 1);
  assert.strictEqual(validate(any(nul(), lit(1)), 2).length, 1);
  assert.strictEqual(validate(any(nul(), lit(1)), null).length, 0);
  assert.strictEqual(validate(obj({ a: num() }, { refine: (v) => (v.a > 1 ? "katta" : null) }), { a: 2 }).length, 1);
  assert.throws(() => validate({ kind: "yoq" }, 1), /noma'lum/);
});

test("server sxemalari: to'g'ri namunalar o'tadi, buzilganlari ushlanadi", () => {
  ok("server", { t: "hello", guest: false, v: 3, caps: ["view", "watch", "permit"], catalogVersion: "" });
  bad("server", { t: "hello", guest: false, v: 3, caps: ["view"] }, /catalogVersion/);
  bad("server", { t: "hello", guest: false, v: 2, caps: ["view"], catalogVersion: "" }, /"v"|3/);
  bad("server", { t: "hello", guest: false, v: 3, caps: ["watch"], catalogVersion: "" }, /view/);
  bad("server", { t: "hello", guest: false, v: 3, caps: ["view", "permit", "watch"], catalogVersion: "" }, /tartib/);
  const st = (o) => ({ t: "state", offices: ["cp-a"], office: null, guestShare: null, ...o });
  ok("server", st({ office: office() }));
  ok("server", st({ offices: [] }));
  ok("server", st({ office: office([{ ...AGENT, permission: PERM }]) }));
  ok("server", st({ guestShare: { enabled: true, offices: ["cp-a"], showBranch: false } }));
  bad("server", { t: "state", offices: ["cp-a"], office: null }, /"guestShare" maydoni yo'q/);
  bad("server", st({ guestShare: { enabled: true, offices: ["cp-a"], showBranch: false, port: 7799 } }), /port/);
  bad("server", st({ guestShare: { enabled: true, offices: ["cp-a b"], showBranch: false } }), /offices/);
  bad("server", st({ offices: ["main"] }), /cp-/);
  bad("server", st({ office: office([]) }), /< 1/);
  bad("server", st({ office: office([{ ...AGENT, state: "sleeping" }]) }));
  bad("server", st({ office: office([{ ...AGENT, pane: "cp-a:1" }]) }));
  const N = { id: "1", ts: 1796017466.27, sess: "cp-a", office: "cp-a", pane: "%1", role: "r", msg: "m", warn: false, kind: "done", key: "cp-a:r:done" };
  const SRV = { id: "srv-1", ts: 1796017466.5, sess: "cp-a", office: "cp-a", role: "", service: "app", kind: "error", msg: "app to'xtadi", warn: false, key: "cp-a:app:error" };
  ok("server", { t: "notifs", items: [{ ...N, extra: 1 }, SRV], initial: true });
  ok("server", { t: "notif-add", items: [SRV] });
  bad("server", { t: "notif-add", items: [{ ...N, kind: "info" }] }, /kind/);
  bad("server", { t: "notif-add", items: [{ ...SRV, kind: "done" }] }, /service faqat kind:error/);
  bad("server", { t: "notif-add", items: [{ ...N, ts: 1796017466270 }] }, /soniyada/);
  const { key, ...noKey } = N;
  bad("server", { t: "notif-add", items: [noKey] }, /"key"/);
  bad("server", { t: "notifs", items: [], initial: false });
  bad("server", { t: "notif-add", items: [] }, /< 1/);
  ok("server", { t: "screen", pane: "%1", screen: "", cols: 80, rows: 24, cx: 0, cy: 0, cursor: 1, dead: 0, back: 0 });
  bad("server", { t: "screen", pane: "%1", screen: "", cols: 80, rows: 24, cx: 0, cy: 0, cursor: true, dead: false, back: 0 }, /cursor/);
  ok("server", { t: "model-result", ok: true, role: "qa", model: "opus" });
  ok("server", { t: "model-result", ok: false, role: "", err: "noma'lum model" });
  bad("server", { t: "model-result", ok: false, role: "qa" }, /err shart/);
  bad("server", { t: "model-result", ok: true, role: "qa", model: "gpt" });
  ok("server", { t: "permission-result", ok: true, pane: "%1", id: "0123456789ab", choice: "1" });
  ok("server", { t: "permission-result", ok: false, pane: null, id: null, choice: null, err: "pane" });
  bad("server", { t: "permission-result", ok: false, pane: "%1", id: "x", choice: "1", err: "boshqa" });
  bad("server", { t: "permission-result", ok: true, pane: "%1", id: "x", choice: "1", err: "tmux" }, /err bo'lmaydi/);
  ok("server", { t: "convos", dir: "/x", list: [{ id: "u", when: "2h", title: "t" }] });
  ok("server", { t: "opened", ok: true, err: "" });
  ok("server", { t: "toast", text: "x" });
  ok("server", { t: "close-result", ok: true, office: "cp-a" });
  ok("server", { t: "close-result", ok: false, office: "cp-a", err: "busy", busy: ["coder", "qa"] });
  ok("server", { t: "close-result", ok: false, office: "cp-a", err: "busy-request" });
  bad("server", { t: "close-result", ok: false, office: "cp-a" }, /err shart/);
  ok("server", { t: "close-result", ok: false, office: "cp-shaxsiy", err: "personal" });
  ok("server", { t: "office-closing", office: "cp-shaxsiy", state: "error", err: "personal" });
  bad("server", { t: "close-result", ok: false, office: "cp-a", err: "usage" }, /err/);
  bad("server", { t: "close-result", ok: false, office: "cp-a", err: "failed", busy: [] }, /busy faqat/);
  bad("server", { t: "close-result", ok: false, office: "cp-a", err: "busy", busy: ["x".repeat(65)] }, /busy/);
  bad("server", { t: "close-result", ok: false, office: "cp-a", err: "busy", busy: Array(33).fill("r") }, /33 > 32/);
  bad("server", { t: "close-result", ok: false, office: "cp-a", err: "failed", stdout: "x" }, /stdout/);
  bad("server", { t: "close-result", ok: true, office: "main" }, /office/);
  ok("server", { t: "office-closing", office: "cp-a", state: "closing" });
  ok("server", { t: "office-closing", office: "cp-a", state: "closed" });
  ok("server", { t: "office-closing", office: "cp-a", state: "error", err: "timeout" });
  bad("server", { t: "office-closing", office: "cp-a", state: "error" }, /err shart/);
  bad("server", { t: "office-closing", office: "cp-a", state: "closed", err: "failed" }, /faqat state:error/);
  bad("server", { t: "office-closing", office: "cp-a", state: "error", err: "busy-request" }, /err/);
  bad("server", { t: "office-closing", office: "cp-a", state: "done" }, /state/);
  bad("server", { t: "nomalum" }, /noma'lum xabar turi/);
  bad("server", null, /noma'lum xabar turi/);
});

test("permission sxemasi: chegaralar va kalitlar", () => {
  const v = (p) => S.validate(S.Permission, p);
  assert.deepStrictEqual(v(PERM), []);
  const { since, ...noSince } = PERM;
  assert.deepStrictEqual(v(noSince), [], "since ixtiyoriy");
  assert.ok(v({ ...PERM, since: 1796017466 }).length, "since soniyada emas, ms");
  assert.ok(v({ ...PERM, since: 1796017466000.5 }).length, "since butun");
  assert.deepStrictEqual(S.validate(S.PermissionCore, noSince), []);
  assert.ok(S.validate(S.PermissionCore, PERM).length, "detectWithId natijasida since yo'q");
  assert.ok(v({ ...PERM, prompt: "x".repeat(201) }).length);
  assert.deepStrictEqual(v({ ...PERM, prompt: "😀".repeat(200) }), [], "200 code point");
  assert.ok(v({ ...PERM, detail: "x".repeat(201) }).length);
  assert.ok(v({ ...PERM, options: [{ key: "1", label: "x".repeat(121), kind: "allow" }] }).length);
  assert.ok(v({ ...PERM, options: Array.from({ length: 10 }, (_, i) => ({ key: String(i % 9 + 1), label: "a", kind: "other" })) }).length);
  for (const key of ["0", "10", "Y", "a", ""]) assert.ok(v({ ...PERM, options: [{ key, label: "a", kind: "deny" }] }).length, key);
  assert.ok(v({ ...PERM, options: [{ key: "1", label: "a", kind: "deny" }, { key: "1", label: "b", kind: "deny" }] }).length, "takror");
  assert.ok(v({ ...PERM, id: "XYZ" }).length);
  assert.ok(v({ ...PERM, truncated: false }).length, "truncated faqat true yoki yo'q");
  assert.ok(v({ ...PERM, options: [] }).length, "tool — bo'sh options yo'q");
  assert.deepStrictEqual(v({ ...PERM, type: "trust", options: [] }), [], "trust — options []");
  assert.ok(v({ ...PERM, type: "trust" }).length);
});

test("mehmon sxemasi: pane/dir/branch bo'sh, permission va egasi maydonlari yo'q", () => {
  const gAgent = { role: "r", state: "idle", when: "", model: "opus", color: "#fff", pane: "", what: "Edit", helpers: [{ type: "t", desc: "" }] };
  const gOffice = { sess: "cp-a", repo: "a", dir: "", branch: "", agents: [gAgent], services: [{ name: "app", running: true, code: "", pane: "" }] };
  ok("server", { t: "state", offices: ["cp-a"], office: gOffice }, { guest: true });
  bad("server", { t: "state", offices: ["cp-a"], office: { ...gOffice, dir: "/x" } }, /dir/, { guest: true });
  bad("server", { t: "state", offices: ["cp-a"], office: { ...gOffice, branch: "main" } }, /branch/, { guest: true });
  ok("server", { t: "state", offices: ["cp-a"], office: { ...gOffice, branch: "main" } }, { guest: true, showBranch: true });
  bad("server", { t: "state", offices: ["cp-a"], office: { ...gOffice, agents: [{ ...gAgent, pane: "%1" }] } }, /pane/, { guest: true });
  bad("server", { t: "state", offices: ["cp-a"], office: { ...gOffice, agents: [{ ...gAgent, permission: PERM }] } }, /permission/, { guest: true });
  bad("server", { t: "state", offices: ["cp-a"], office: { ...gOffice, agents: [{ ...gAgent, helpers: [{ type: "t", desc: "x" }] }] } }, /desc/, { guest: true });
  bad("server", { t: "state", offices: [], office: null, guestShare: null }, /guestShare/, { guest: true });
  for (const t of ["notifs", "notif-add", "screen", "model-result", "convos", "opened", "toast", "office-closing"]) bad("server", { t }, /noma'lum xabar turi/, { guest: true });
  ok("server", { t: "close-result", ok: false, office: "cp-a", err: "guest" }, { guest: true });
  bad("server", { t: "close-result", ok: false, office: "cp-a", err: "unknown" }, null, { guest: true });
  ok("server", { t: "permission-result", ok: false, pane: "%1", id: "x", choice: "1", err: "guest" }, { guest: true });
  bad("server", { t: "permission-result", ok: false, pane: "%1", id: "x", choice: "1", err: "pane" }, null, { guest: true });
});

test("klient sxemalari: hujjatdagi chegaralar (fit 40–400×10–200, id ≤ 64, choice ≤ 8, model, resume UUID)", () => {
  ok("client", { t: "fit", pane: "%1", cols: 40, rows: 10 });
  ok("client", { t: "fit", pane: "%1", cols: 400, rows: 200 });
  for (const [cols, rows] of [[39, 24], [401, 24], [80, 9], [80, 201], [80.5, 24], ["80", 24]]) bad("client", { t: "fit", pane: "%1", cols, rows });
  ok("client", { t: "answer_permission", pane: "%1", id: "a".repeat(64), choice: "y", confirm: "always" });
  bad("client", { t: "answer_permission", pane: "%1", id: "a".repeat(65), choice: "1" }, /id/);
  bad("client", { t: "answer_permission", pane: "%1", id: "a", choice: "123456789" }, /choice/);
  bad("client", { t: "answer_permission", pane: "%1", id: "a", choice: "1", confirm: "yes" }, /confirm/);
  bad("client", { t: "model", pane: "%1", model: "gpt" });
  ok("client", { t: "open", dir: "/x", resume: "11111111-2222-4333-8444-555555555555" });
  bad("client", { t: "open", dir: "/x", resume: "-rf" });
  ok("client", { t: "watch", pane: null });
  ok("client", { t: "watch", pane: "" });
  bad("client", { t: "watch", pane: 1 });
  bad("client", { t: "input", pane: "%1", data: 5 });
  bad("client", { t: "task", pane: "%1", text: "" });
  ok("client", { t: "close_office", office: "cp-a", confirm: "close" });
  ok("client", { t: "close_office", office: "cp-a", confirm: "close", force: true });
  bad("client", { t: "close_office", office: "cp-a" }, /confirm/);
  bad("client", { t: "close_office", office: "cp-a", confirm: "yes" }, /confirm/);
  bad("client", { t: "close_office", office: "cp-" + "x".repeat(65), confirm: "close" }, /office/);
  bad("client", { t: "answer" }, /noma'lum xabar turi/);
});

test("sxema chegaralari kod bilan bir xil: MAX_PAYLOAD, GUEST_OK, MODELS", () => {
  assert.strictEqual(S.LIMITS.maxPayload, MAX_PAYLOAD);
  assert.deepStrictEqual([...GUEST_OK].sort(), [...S.GUEST_CLIENT].sort());
  assert.deepStrictEqual(S.MODELS, config.MODELS);
  // permission.js chegaralari (MAX_PROMPT/MAX_DETAIL/MAX_LABEL) eksport qilinmaydi — matndan
  const src = fs.readFileSync(path.join(ROOT, "server", "runtime", "tmux-cpanel", "permission.js"), "utf8");
  for (const [name, v] of [["MAX_PROMPT", S.LIMITS.prompt], ["MAX_DETAIL", S.LIMITS.detail], ["MAX_LABEL", S.LIMITS.label]]) {
    assert.match(src, new RegExp(`const ${name} = ${v};`), name);
  }
  assert.match(src, /options\.length > 9/);
  const notifs = fs.readFileSync(path.join(ROOT, "server", "notifs.js"), "utf8");
  assert.match(notifs, new RegExp(`const MAX = ${S.LIMITS.notifs};`));
});

test("hujjat (docs/protocol-v2.md) va protocol.js typedef'lari har xabar turini eslatadi", () => {
  const doc = fs.readFileSync(path.join(ROOT, "docs", "protocol-v2.md"), "utf8");
  const typedefs = fs.readFileSync(path.join(ROOT, "public", "src", "net", "protocol.js"), "utf8");
  assert.ok(doc.includes("test/protocol/schemas.cjs"), "hujjat bajariladigan sxemaga havola beradi");
  for (const t of Object.keys(S.SERVER)) {
    assert.ok(doc.includes("`" + t + "`"), `docs/protocol-v2.md: server turi ${t}`);
    assert.ok(typedefs.includes(`t:'${t}'`), `protocol.js: server turi ${t}`);
  }
  for (const t of Object.keys(S.CLIENT)) {
    assert.ok(doc.includes("`" + t + "`"), `docs/protocol-v2.md: klient turi ${t}`);
    assert.ok(new RegExp(`(^|[\\s,])${t} \\{`, "m").test(typedefs), `protocol.js: klient turi ${t}`);
  }
  for (const e of S.PERM_ERR) assert.ok(doc.includes("`" + e + "`"), `err ${e}`);
  for (const e of S.CLOSE_ERR) assert.ok(doc.includes("`" + e + "`"), `close-result err ${e}`);
  for (const code of ["1008", "1009", "401", "403", "429", "503"]) assert.ok(doc.includes(code), `kod ${code}`);
});
