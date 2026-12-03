"use strict";
// server/log.js: JSON/text formati, darajalar, maxfiy maydonlar, fayl va aylantirish
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { createLogSystem, createFileSink, REDACTED } = require("../../server/log");

const TS = new Date("2026-12-03T10:00:00.000Z");

function mk(env = {}) {
  const out = [], err = [];
  const sys = createLogSystem({ env, stdout: (s) => out.push(s), stderr: (s) => err.push(s), now: () => TS });
  return { sys, out, err };
}

test("log: JSON qator — info stdout'ga, warn/error stderr'ga; mod prefiksi msg'da takrorlanmaydi", () => {
  const { sys, out, err } = mk();
  const log = sys.createLogger("state-poller");
  log.info("ishga tushdi", { office: "cp-a", n: 2 });
  log.warn("state-poller: cp-a holati ketma-ket 3 marta olinmadi");
  log.error(new Error("boom"));
  log.debug("ko'rinmaydi");
  assert.strictEqual(out.length, 1);
  assert.strictEqual(err.length, 2);
  assert.ok(out[0].endsWith("\n") && !out[0].slice(0, -1).includes("\n"));
  assert.deepStrictEqual(JSON.parse(out[0]), { ts: TS.toISOString(), level: "info", mod: "state-poller", msg: "ishga tushdi", office: "cp-a", n: 2 });
  assert.deepStrictEqual(Object.keys(JSON.parse(out[0])).slice(0, 4), ["ts", "level", "mod", "msg"]);
  assert.strictEqual(JSON.parse(err[0]).msg, "cp-a holati ketma-ket 3 marta olinmadi");
  assert.strictEqual(JSON.parse(err[1]).level, "error");
  assert.strictEqual(JSON.parse(err[1]).msg, "boom");
});

test("log: extra asosiy maydonlarni (ts, level, mod, msg) almashtira olmaydi", () => {
  const { sys, out } = mk();
  sys.createLogger("ws").info("salom", { level: "error", mod: "x", msg: "y", ts: 1, ok: true });
  assert.deepStrictEqual(JSON.parse(out[0]), { ts: TS.toISOString(), level: "info", mod: "ws", msg: "salom", ok: true });
});

test("log: maxfiy kalitlar va matn maydonlari [redacted] (ichma-ich ham)", () => {
  const { sys, out } = mk({ OFFICE_LOG_LEVEL: "debug" });
  const secret = "s3cr3t-value-123";
  sys.createLogger("auth").info("so'rov", {
    token: secret, cookie: secret, password: secret, authorization: `Bearer ${secret}`, "x-office-token": secret,
    Cookie: secret, ownerToken: secret, headers: { Authorization: secret, "X-Office-Token": secret, host: "127.0.0.1" },
    text: secret, screen: secret, prompt: secret, ip: "1.2.3.4",
  });
  const s = out[0];
  assert.ok(!s.includes(secret), s);
  const j = JSON.parse(s);
  for (const k of ["token", "cookie", "password", "authorization", "x-office-token", "Cookie", "ownerToken", "text", "screen", "prompt"]) {
    assert.strictEqual(j[k], REDACTED, k);
  }
  assert.deepStrictEqual(j.headers, { Authorization: REDACTED, "X-Office-Token": REDACTED, host: "127.0.0.1" });
  assert.strictEqual(j.ip, "1.2.3.4");
});

test("log: text formati — oldingi 'mod: msg' ko'rinishi, maydonlar k=v, maxfiylar yashirin", () => {
  const { sys, out, err } = mk({ OFFICE_LOG_FORMAT: "text" });
  const log = sys.createLogger("state-poller");
  log.warn("state-poller: cp-a holati olinmadi");
  log.info("ulanish", { office: "cp-a", why: "a b", token: "abc" });
  assert.deepStrictEqual(err, ["state-poller: cp-a holati olinmadi\n"]);
  assert.deepStrictEqual(out, [`state-poller: ulanish office=cp-a why="a b" token=${REDACTED}\n`]);
});

test("log: daraja filtri; noma'lum daraja/format — standart va bitta ogohlantirish", () => {
  let { sys, out, err } = mk({ OFFICE_LOG_LEVEL: "warn" });
  const log = sys.createLogger("x");
  log.info("i");
  log.debug("d");
  log.warn("w");
  assert.deepStrictEqual([out.length, err.length], [0, 1]);
  ({ sys, out, err } = mk({ OFFICE_LOG_LEVEL: "loud", OFFICE_LOG_FORMAT: "xml" }));
  assert.strictEqual(sys.level, "info");
  assert.strictEqual(sys.format, "json");
  assert.strictEqual(err.length, 2);
  assert.match(JSON.parse(err[0]).msg, /OFFICE_LOG_LEVEL="loud"/);
  assert.match(JSON.parse(err[1]).msg, /OFFICE_LOG_FORMAT="xml"/);
});

test("log: announce — stdout'ga oddiy qator + JSON (msg aynan shu matn); text rejimida faqat oddiy qator", () => {
  let { sys, out } = mk();
  sys.announce("server", "Claude Office: http://127.0.0.1:7810", { port: 7810 });
  assert.strictEqual(out[0], "Claude Office: http://127.0.0.1:7810\n");
  assert.strictEqual(JSON.parse(out[1]).msg, "Claude Office: http://127.0.0.1:7810");
  assert.strictEqual(JSON.parse(out[1]).port, 7810);
  ({ sys, out } = mk({ OFFICE_LOG_FORMAT: "text" }));
  sys.announce("server", "Claude Office: http://127.0.0.1:7810", { port: 7810 });
  assert.deepStrictEqual(out, ["Claude Office: http://127.0.0.1:7810\n"]);
});

test("log: OFFICE_LOG_FILE — hammasi faylga, MAX_BYTES da aylantiriladi, KEEP tadan ortig'i o'chadi", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "co-log-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "sub", "office.log");
  const { sys, out, err } = mk({ OFFICE_LOG_FILE: file, OFFICE_LOG_MAX_BYTES: "1000", OFFICE_LOG_KEEP: "2" });
  t.after(() => sys.close());
  const log = sys.createLogger("x");
  sys.announce("server", "Claude Office: http://127.0.0.1:7810");
  for (let i = 0; i < 60; i++) (i % 2 ? log.warn : log.info)(`qator ${i}`, { i });
  assert.deepStrictEqual(out, ["Claude Office: http://127.0.0.1:7810\n"], "stdout'ga faqat oddiy ishga tushish qatori");
  assert.deepStrictEqual(err, []);
  const names = fs.readdirSync(path.dirname(file)).sort();
  assert.deepStrictEqual(names, ["office.log", "office.log.1", "office.log.2"]);
  for (const n of names) {
    const st = fs.statSync(path.join(path.dirname(file), n));
    assert.ok(st.size <= 1000, `${n}: ${st.size}`);
    assert.strictEqual(st.mode & 0o777, 0o600, n);
  }
  const last = fs.readFileSync(file, "utf8").trim().split("\n").map((l) => JSON.parse(l));
  assert.strictEqual(last[last.length - 1].msg, "qator 59");
  const prev = fs.readFileSync(`${file}.1`, "utf8").trim().split("\n").map((l) => JSON.parse(l));
  assert.strictEqual(prev[prev.length - 1].i + 1, last[0].i, "qatorlar yo'qolmaydi (.1 -> joriy)");
});

test("log: fayl sink — o'lcham ochishda fayldan olinadi; keep=0 — eski fayl o'chiriladi", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "co-log-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "a.log");
  fs.writeFileSync(file, "x".repeat(90));
  const s = createFileSink(file, { maxBytes: 100, keep: 0 });
  s.write("y".repeat(20) + "\n");
  s.close();
  assert.deepStrictEqual(fs.readdirSync(dir), ["a.log"]);
  assert.strictEqual(fs.readFileSync(file, "utf8"), "y".repeat(20) + "\n");
});

test("log: fayl yozilmasa — stderr/stdout'ga qaytadi (bitta xabar)", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "co-log-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const { sys, out, err } = mk({ OFFICE_LOG_FILE: dir }); // papka — fayl sifatida ochilmaydi
  const log = sys.createLogger("x");
  log.info("bir");
  log.info("ikki");
  assert.strictEqual(err.length, 1);
  assert.match(JSON.parse(err[0]).msg, /OFFICE_LOG_FILE yozilmadi/);
  assert.deepStrictEqual(out.map((s) => JSON.parse(s).msg), ["bir", "ikki"]);
});
