"use strict";
// Mehmon rejimi limitlari (Reliz B): umumiy login limiti
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const http = require("http");
const { createHttpHandler } = require("../../server/http");
const { createAuth } = require("../../server/auth");

const PASS = "parol-1234567";

function loginFile() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "co-limits-"));
  const file = path.join(dir, "login.html");
  fs.writeFileSync(file, '<body data-login="__LOGIN_STATE__"><!--ERR-->');
  return { dir, file };
}

async function serve(handler, fn) {
  const server = http.createServer(handler);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const port = server.address().port;
  // ip — X-Forwarded-For orqali (server 127.0.0.1 ni ishonchli proxy deb biladi)
  const login = (p, ip) => new Promise((resolve, reject) => {
    const r = http.request({ host: "127.0.0.1", port, path: "/login", method: "POST", headers: { "X-Forwarded-For": ip } }, (res) => {
      let data = "";
      res.on("data", (d) => (data += d));
      res.on("end", () => resolve({ status: res.statusCode, body: data }));
    });
    r.on("error", reject);
    r.end(`p=${p}`);
  });
  try { await fn(login); } finally { server.close(); }
}

test("login: umumiy limit — turli IP'lardan N urinishdan keyin 429, vaqt o'tib tiklanadi", async () => {
  const { dir, file } = loginFile();
  let t = 1e12;
  const logs = [];
  const auth = createAuth({
    password: PASS, trustedProxies: ["127.0.0.1", "::1"], loginFile: file, log: (l) => logs.push(l),
    delayMs: 0, now: () => t, globalPerMin: 5,
  });
  const handler = createHttpHandler({ publicDir: dir, xtermDir: dir, threeDir: dir, threeFiles: {}, guest: true, auth });
  await serve(handler, async (login) => {
    const first = [];
    for (let i = 0; i < 5; i++) first.push((await login(i % 2 ? PASS : "wrong", `10.0.0.${i + 1}`)).status);
    assert.deepStrictEqual(first, [401, 303, 401, 303, 401], "to'g'ri parol ham sanaladi");
    const n = logs.length;
    const over = await login(PASS, "10.0.1.1");
    assert.strictEqual(over.status, 429, "yangi IP, to'g'ri parol — baribir 429");
    assert.ok(over.body.includes('data-login="locked"'));
    assert.ok(over.body.includes("bir daqiqadan keyin"));
    assert.strictEqual((await login("wrong", "10.0.1.2")).status, 429);
    assert.strictEqual(logs.length, n, "parol tekshirilmadi");
    // 12 s = 1 urinish to'ladi
    t += 12 * 1000;
    assert.strictEqual((await login(PASS, "10.0.1.1")).status, 303);
    assert.strictEqual((await login(PASS, "10.0.1.3")).status, 429);
    // to'liq daqiqa — hammasi tiklanadi, lekin sig'imdan oshmaydi
    t += 10 * 60 * 1000;
    const again = [];
    for (let i = 0; i < 6; i++) again.push((await login(PASS, `10.0.2.${i + 1}`)).status);
    assert.deepStrictEqual(again, [303, 303, 303, 303, 303, 429]);
  });
  fs.rmSync(dir, { recursive: true, force: true });
});

test("login: umumiy limit 429 IP hisobiga sanalmaydi (lock qo'ymaydi)", async () => {
  const { dir, file } = loginFile();
  let t = 1e12;
  const auth = createAuth({ password: PASS, trustedProxies: ["127.0.0.1"], loginFile: file, log: () => {}, delayMs: 0, now: () => t, globalPerMin: 1 });
  const handler = createHttpHandler({ publicDir: dir, xtermDir: dir, threeDir: dir, threeFiles: {}, guest: true, auth });
  await serve(handler, async (login) => {
    assert.strictEqual((await login("wrong", "10.9.9.9")).status, 401);
    for (let i = 0; i < 10; i++) assert.strictEqual((await login("wrong", "10.9.9.9")).status, 429);
    t += 60 * 1000;
    assert.strictEqual((await login(PASS, "10.9.9.9")).status, 303, "IP bloklanmagan");
  });
  fs.rmSync(dir, { recursive: true, force: true });
});

test("config: OFFICE_LOGIN_GLOBAL_PER_MIN env'dan, noto'g'ri qiymatda standart", () => {
  const { execFileSync } = require("child_process");
  const get = (v) => {
    const env = { ...process.env };
    delete env.OFFICE_GUEST;
    if (v === undefined) delete env.OFFICE_LOGIN_GLOBAL_PER_MIN; else env.OFFICE_LOGIN_GLOBAL_PER_MIN = v;
    return Number(execFileSync(process.execPath, ["-p", `require(${JSON.stringify(path.join(__dirname, "../../server/config"))}).LOGIN_GLOBAL_PER_MIN`], { env }).toString());
  };
  assert.strictEqual(get(undefined), 30);
  assert.strictEqual(get("7"), 7);
  for (const v of ["0", "-3", "abc", "1.5", ""]) assert.strictEqual(get(v), 30, v);
});
