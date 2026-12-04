"use strict";
// cpanel-state --serve adapteri — chaos: haqiqiy bola jarayon (vaqtinchalik papkadagi kichik node skript) o'ladi,
// osiladi, bo'sh/buzuq qator yoki kechikib javob beradi. Rejim — vaqtinchalik boshqaruv fayli (har so'rovda o'qiladi).
// Backoff (1..30 s) soatni siljitish bilan tekshiriladi (kutilmaydi); javob timeout'lari kerak joyda kichraytirilgan.
// Bolalar oldindan ishga tushirib qo'yiladi (pool): node'ning ~40 ms yuklanishi qisqa timeout'larga aralashmaydi.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const childProcess = require("child_process");
const { createStateServe } = require("../../server/runtime/tmux-cpanel/state-serve");
const { createSource } = require("../../server/state-source");
const { tmuxRuntime } = require("../helpers");
// R2b: manba runtime porti orqali — avvalgi injeksiya (runFull, tmux, serve, stateCmd, warn) adapterga beriladi
const sourceOf = ({ sessions, stateCmd, ...deps }) => createSource({ runtime: tmuxRuntime(deps, stateCmd ? { commands: { state: stateCmd } } : {}), sessions });

const { sleep } = require("./helpers");

// Soxta `cpanel-state --all --json --serve`. Rejimlar: ok, die[:kod] (javobsiz chiqadi), hang (javob yo'q, EOF'ga
// ham chiqmaydi — faqat signal), deaf (javob beradi, EOF'ga chiqmaydi), empty, garbage, slow:<ms>. "stubborn," oldi
// qo'shimchasi (masalan "stubborn,hang") — SIGTERM va EOF e'tiborsiz, faqat SIGKILL o'ldiradi.
// Ota-ona o'lsa yoki 20 s o'tsa o'zi chiqadi — test yiqilsa ham yetim qolmaydi.
const CHILD = String.raw`"use strict";
const fs = require("fs");
const ctl = process.argv[2];
const ppid = process.ppid;
let n = 0, buf = "", deaf = false, keep = null;
setInterval(() => { if (process.ppid !== ppid) process.exit(2); }, 100).unref();
setTimeout(() => process.exit(3), 20000).unref();
const mode = () => { try { return fs.readFileSync(ctl, "utf8").trim(); } catch { return "ok"; } };
const ok = (k) => process.stdout.write(JSON.stringify({ ts: k, offices: { "cp-a": { agents: [
  { role: "qa", pane: "%1", state: "serve", since: "", what: process.pid + ":" + k, tokens: {} }] } } }) + "\n");
const stay = () => { deaf = true; keep = keep || setInterval(() => {}, 1000); };
function reply() {
  const k = ++n;
  const parts = mode().split(",");
  if (parts[0] === "stubborn") { process.on("SIGTERM", () => {}); stay(); parts.shift(); }
  const [m, arg] = (parts[0] || "ok").split(":");
  if (m === "die") process.exit(Number(arg) || 1);
  if (m === "hang") return stay();
  if (m === "deaf") stay();
  if (m === "empty") return process.stdout.write("\n");
  if (m === "garbage") return process.stdout.write("{not json\n");
  if (m === "slow") return setTimeout(() => ok(k), Number(arg));
  ok(k);
}
process.stdin.setEncoding("utf8");
process.stdin.on("data", (d) => {
  buf += d;
  let i;
  while ((i = buf.indexOf("\n")) !== -1) { buf = buf.slice(i + 1); reply(); }
});
process.stdin.on("end", () => { if (!deaf) process.exit(0); });
process.stderr.write("ready\n");
`;

const FALLBACK = JSON.stringify({ ts: 0, offices: { "cp-a": { agents: [{ role: "qa", pane: "%1", state: "fallback", since: "", what: "", tokens: {} }] } } });
const ARGS = ["--all", "--json", "--serve"];

// Jarayon chiqdi va reap qilindi (zombie yo'q): 'close' — waitpid va pipe'lar yopilgandan keyin (adapter ham
// bolani shu hodisada o'chirilgan deb hisoblaydi)
function exited(p, ms = 3000) {
  let t;
  const late = new Promise((_, reject) => { t = setTimeout(() => reject(new Error(`pid ${p.pid} ${ms} ms da chiqmadi`)), ms); });
  return Promise.race([p.closed, late]).finally(() => clearTimeout(t));
}
const gone = (pid) => {
  try { process.kill(pid, 0); return false; } catch (e) { return e.code === "ESRCH"; }
};
const running = (p) => p.exitCode === null && p.signalCode === null;

function setup(t, opts = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "serve-chaos-"));
  const script = path.join(dir, "fake-cpanel-state.js");
  const ctl = path.join(dir, "mode");
  fs.writeFileSync(script, CHILD);
  fs.writeFileSync(ctl, "ok");
  const all = [];    // test ishga tushirgan barcha jarayonlar (pool ham)
  const procs = [];  // adapterga berilganlar (spawn tartibida)
  const pool = [];
  const boot = () => {
    const p = childProcess.spawn(process.execPath, [script, ctl], { stdio: ["pipe", "pipe", "pipe"] });
    p.on("error", () => {});
    p.closed = new Promise((r) => p.once("close", r));
    p.ready = new Promise((r) => p.stderr.once("data", r));
    all.push(p);
    return p;
  };
  // Adapterning spawn'i: buyruq va argumentlar tekshiriladi, tayyor bola pool'dan beriladi
  const spawn = (cmd, args, o) => {
    assert.strictEqual(cmd, "cpanel-state");
    assert.deepStrictEqual(args, ARGS);
    assert.deepStrictEqual(o.stdio, ["pipe", "pipe", "pipe"]);
    const p = pool.shift() || boot();
    procs.push(p);
    return p;
  };
  let skew = 0;
  const now = () => Date.now() + skew;
  const warns = [];
  const serve = createStateServe({ cmd: "cpanel-state", spawn, now, warn: (w) => warns.push(w), ...opts });
  const calls = [];
  const runFull = async (cmd, args) => {
    assert.strictEqual(cmd, "cpanel-state");
    calls.push(args.join(" "));
    if (args[0] === "--all") return { ok: true, stdout: FALLBACK, timedOut: false };
    return { ok: true, stdout: "qa|%1|text||||0|0|0|0\n", timedOut: false };
  };
  const sessions = { liveSessions: async () => ({}), activeHelpers: async () => [] };
  const source = sourceOf({ runFull, tmux: async () => "", sessions, serve, stateCmd: "cpanel-state", warn: () => {} });
  // Bitta poller tiki: qaysi yo'l (serve / fallback / text), serve bo'lsa qaysi bola va uning nechanchi javobi
  async function tick() {
    const t0 = Date.now();
    const a = (await source.fetchStates(["cp-a"])).get("cp-a").agents[0];
    const [pid, n] = a.state === "serve" ? a.what.split(":").map(Number) : [null, null];
    return { path: a.state, pid, n, ms: Date.now() - t0 };
  }
  // Adapter taymerlari, bola va pipe'lar unref — kutish paytida event loop tirik tursin
  const keep = setInterval(() => {}, 1000);
  t.after(async () => {
    serve.killAll();
    clearInterval(keep);
    for (const p of all) if (running(p)) try { p.kill("SIGKILL"); } catch {}
    await Promise.all(all.map((p) => exited(p)));
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return {
    serve, procs, calls, warns, tick, now,
    mode: (m) => fs.writeFileSync(ctl, m),
    advance: (ms) => { skew += ms; },
    toRetry: () => { skew += Math.max(0, serve.stats().retryAt - now()); },
    prewarm: async (n) => {
      const ps = Array.from({ length: n }, boot);
      pool.push(...ps);
      await Promise.all(ps.map((p) => p.ready));
    },
  };
}

// Xato tikida yangi backoff: retryAt - tik boshi (tik bir necha ms davom etadi)
async function failTick(h, expectWait) {
  const before = h.now();
  const r = await h.tick();
  assert.strictEqual(r.path, "fallback", "shu tikda bir martalik --all --json");
  const wait = h.serve.stats().retryAt - before;
  assert.ok(wait >= expectWait && wait < expectWait + 500, `backoff ${wait} ms, kutilgan ${expectWait}`);
  return r;
}


test("chaos 1: bola ish o'rtasida o'ladi — shu tikda bir martalik holat (≤1,5 s), bola backoff bilan qayta (1, 2, 4 s)", async (t) => {
  const h = setup(t);
  await h.prewarm(4);
  const r1 = await h.tick();
  assert.strictEqual(r1.path, "serve");
  const a = h.procs[0];
  assert.strictEqual(r1.pid, a.pid);
  assert.strictEqual((await h.tick()).n, 2);
  h.mode("die");
  const r = await failTick(h, 1000);
  assert.ok(r.ms <= 1500, `holat ${r.ms} ms da`);
  assert.deepStrictEqual(h.calls, ["--all --json"]);
  await exited(a);
  assert.strictEqual(a.exitCode, 1);
  assert.ok(gone(a.pid), "zombie yo'q");
  // backoff davomida qayta ishga tushirilmaydi
  h.advance(900);
  assert.strictEqual((await h.tick()).path, "fallback");
  assert.strictEqual(h.procs.length, 1);
  // qayta ishga tushgan bola birinchi so'rovdayoq o'ladi (--serve oldin ishlagan) — backoff ikki baravar
  for (const wait of [2000, 4000]) {
    h.toRetry();
    const n = h.procs.length;
    const rr = await failTick(h, wait);
    assert.ok(rr.ms <= 1500);
    assert.strictEqual(h.procs.length, n + 1, "qayta ishga tushirildi");
    await exited(h.procs[n]);
  }
  assert.deepStrictEqual(h.serve.health(), { enabled: true, alive: false, unsupported: false, restarts: 3 });
  // bola tuzaldi
  h.mode("ok");
  h.toRetry();
  const ok = await h.tick();
  assert.deepStrictEqual([ok.path, ok.pid, ok.n], ["serve", h.procs[3].pid, 1]);
  assert.ok(ok.ms <= 1500);
  assert.strictEqual(h.serve.stats().backoff, 1000);
  assert.strictEqual(h.warns.length, 1, "seriyada bitta warn");
});

test("chaos 2: bola osiladi — timeout, bir martalik holat, bola SIGTERM bilan o'ldiriladi (zombie yo'q) va qayta ishga tushadi", async (t) => {
  const h = setup(t, { firstTimeout: 100, timeout: 200 });
  await h.prewarm(3);
  assert.strictEqual((await h.tick()).path, "serve");
  assert.strictEqual((await h.tick()).path, "serve");
  const a = h.procs[0];
  h.mode("hang");
  const r = await failTick(h, 1000);
  assert.ok(r.ms >= 190 && r.ms < 700, `timeout ${r.ms} ms`);
  await exited(a);
  assert.strictEqual(a.signalCode, "SIGTERM");
  assert.ok(gone(a.pid));
  assert.strictEqual(h.serve.health().restarts, 1);
  // qayta ishga tushgan bola ham osiladi: 1-javob kutish qisqa (100 ms) — holat darhol, bola hali o'ldirilmaydi
  h.toRetry();
  const before = h.now();
  const r2 = await h.tick();
  assert.strictEqual(r2.path, "fallback");
  assert.ok(r2.ms >= 90 && r2.ms < 190, `birinchi javob kutish ${r2.ms} ms`);
  const b = h.procs[1];
  assert.ok(running(b), "birinchi javob kechiksa bola o'ldirilmaydi");
  await exited(b); // timeout (200 ms) da
  assert.strictEqual(b.signalCode, "SIGTERM");
  assert.ok(gone(b.pid));
  const wait = h.serve.stats().retryAt - before;
  assert.ok(wait >= 2000 && wait < 2500, `backoff ${wait}`);
  h.mode("ok");
  h.toRetry();
  const ok = await h.tick();
  assert.deepStrictEqual([ok.path, ok.pid], ["serve", h.procs[2].pid]);
  assert.strictEqual(h.serve.health().restarts, 2);
});

for (const mode of ["empty", "garbage"]) {
  test(`chaos ${mode === "empty" ? 3 : 4}: ${mode === "empty" ? "bo'sh" : "buzuq JSON"} javob — shu tik matn yo'li, bola saqlanadi (qayta ishga tushirilmaydi)`, async (t) => {
    const h = setup(t);
    await h.prewarm(1);
    const r1 = await h.tick();
    assert.strictEqual(r1.path, "serve");
    h.mode(mode);
    for (let i = 0; i < 2; i++) assert.strictEqual((await h.tick()).path, "text");
    assert.deepStrictEqual(h.calls, ["cp-a", "cp-a"], "bir martalik --all --json chaqirilmadi");
    h.mode("ok");
    const r = await h.tick();
    assert.deepStrictEqual([r.path, r.pid, r.n], ["serve", r1.pid, 4], "o'sha bola, javoblar juftligi buzilmagan");
    assert.strictEqual(h.procs.length, 1);
    assert.ok(running(h.procs[0]));
    assert.deepStrictEqual(h.serve.health(), { enabled: true, alive: true, unsupported: false, restarts: 0 });
    assert.deepStrictEqual(h.warns, []);
  });
}

test("chaos 5: ketma-ket o'limlar — backoff 30 s da to'xtaydi, backoff orasida yangi bola ishga tushmaydi", async (t) => {
  const h = setup(t);
  await h.prewarm(8);
  await h.tick();
  await h.tick();
  h.mode("die");
  for (const wait of [1000, 2000, 4000, 8000, 16000, 30000, 30000, 30000]) {
    await failTick(h, wait);
    const n = h.procs.length;
    await exited(h.procs[n - 1]);
    // backoff oralig'ida tiklar — faqat bir martalik yo'l
    for (let i = 0; i < 5; i++) {
      h.advance(wait / 10);
      assert.strictEqual((await h.tick()).path, "fallback");
    }
    assert.strictEqual(h.procs.length, n, "restart storm yo'q");
    h.toRetry();
  }
  assert.strictEqual(h.procs.length, 8, "8 o'lim — 1 + 7 qayta ishga tushirish");
  assert.strictEqual(h.serve.stats().backoff, 30000);
  assert.deepStrictEqual(h.serve.health(), { enabled: true, alive: false, unsupported: false, restarts: 8 });
  assert.ok(h.procs.every((p) => !running(p) && gone(p.pid)));
  assert.strictEqual(h.warns.length, 1);
});

test("chaos 6: qayta ishga tushgan bola kech javob beradi — holat 1-javob kutish ichida (bir martalik), keyin yana serve yo'li", async (t) => {
  const h = setup(t, { firstTimeout: 100, timeout: 1000 });
  await h.prewarm(2);
  await h.tick();
  await h.tick();
  h.mode("die");
  await failTick(h, 1000);
  h.mode("slow:200");
  h.toRetry();
  const r = await h.tick();
  assert.strictEqual(r.path, "fallback");
  assert.ok(r.ms >= 90 && r.ms < 190, `holat ${r.ms} ms da (bola hali tayyor emas)`);
  const b = h.procs[1];
  h.mode("ok");
  assert.strictEqual((await h.tick()).path, "fallback", "kechikkan javob kelguncha bir martalik yo'l");
  await sleep(300); // kechikkan 1-javob keldi va tashlandi
  const r2 = await h.tick();
  assert.deepStrictEqual([r2.path, r2.pid, r2.n], ["serve", b.pid, 2], "o'z javobi, kechikkan 1-javob emas");
  assert.strictEqual((await h.tick()).n, 3);
  assert.ok(running(b));
  assert.strictEqual(h.serve.stats().backoff, 1000);
  assert.deepStrictEqual(h.serve.health(), { enabled: true, alive: true, unsupported: false, restarts: 1 });
});

test("chaos 7: idle — bola EOF bilan o'zi chiqadi; shutdown — yopilayotgan va javob kutayotgan bolalar o'ldiriladi, yetim yo'q", async (t) => {
  const h = setup(t, { idleMs: 100 });
  await h.prewarm(3);
  assert.strictEqual((await h.tick()).path, "serve");
  const a = h.procs[0];
  await exited(a);
  assert.deepStrictEqual([a.exitCode, a.signalCode], [0, null], "stdin EOF — o'zi chiqdi");
  assert.strictEqual(h.serve.health().alive, false);
  // EOF'ga chiqmaydigan bola: idle'da stdin yopiladi, bola hali tirik (exitGraceMs kutiladi)
  h.mode("deaf");
  assert.strictEqual((await h.tick()).path, "serve");
  const b = h.procs[1];
  await sleep(200);
  assert.ok(running(b));
  assert.deepStrictEqual([h.serve.stats().running, h.serve.stats().alive], [false, 1]);
  // yangi bola, so'rov paytida osiladi; shutdown kutayotgan tikni darhol bir martalik yo'lga o'tkazadi
  h.mode("ok");
  assert.strictEqual((await h.tick()).path, "serve");
  const c = h.procs[2];
  h.mode("hang");
  const pending = h.tick();
  await sleep(30);
  h.serve.shutdown();
  const r = await pending;
  assert.strictEqual(r.path, "fallback");
  assert.ok(r.ms < 1000);
  await Promise.all([exited(b), exited(c)]);
  assert.deepStrictEqual([b.signalCode, c.signalCode], ["SIGTERM", "SIGTERM"]);
  assert.ok(h.procs.every((p) => gone(p.pid)), "yetim yo'q");
  assert.strictEqual(h.serve.stats().alive, 0);
  assert.strictEqual(h.procs.length, 3);
});

const closedStdio = (p) => [p.stdin, p.stdout, p.stderr].every((x) => x.destroyed);

test("chaos 8: shutdown — yaxshi bola darhol (<500 ms); SIGTERM'ni e'tiborsiz qoldirgan bola exitGraceMs da SIGKILL; zombie va ochiq fd yo'q", async (t) => {
  const h = setup(t, { exitGraceMs: 300 });
  await h.prewarm(2);
  assert.strictEqual((await h.tick()).path, "serve");
  const a = h.procs[0];
  let t0 = Date.now();
  await h.serve.shutdown();
  assert.ok(Date.now() - t0 < 500, `yaxshi bola: ${Date.now() - t0} ms`);
  await exited(a);
  assert.ok(gone(a.pid));
  assert.ok(closedStdio(a), "pipe'lar yopildi");
  h.mode("stubborn");
  assert.strictEqual((await h.tick()).path, "serve");
  const b = h.procs[1];
  t0 = Date.now();
  await h.serve.shutdown();
  const ms = Date.now() - t0;
  assert.ok(ms >= 280 && ms < 800, `qaysar bola: ${ms} ms`);
  await exited(b);
  assert.strictEqual(b.signalCode, "SIGKILL");
  assert.ok(gone(b.pid), "zombie yo'q");
  assert.ok(closedStdio(b));
  assert.strictEqual(h.serve.stats().alive, 0);
});

test("chaos 9: SIGTERM'ni e'tiborsiz qoldirgan bola — timeout va idle'da exitGraceMs dan keyin SIGKILL; killAll — darhol SIGKILL", async (t) => {
  const h = setup(t, { firstTimeout: 100, timeout: 200, exitGraceMs: 150, idleMs: 100 });
  await h.prewarm(3);
  h.mode("stubborn");
  assert.strictEqual((await h.tick()).path, "serve");
  const a = h.procs[0];
  h.mode("stubborn,hang");
  await failTick(h, 1000);
  assert.ok(running(a), "SIGTERM e'tiborsiz");
  await exited(a);
  assert.strictEqual(a.signalCode, "SIGKILL");
  assert.ok(gone(a.pid) && closedStdio(a));
  // idle: EOF (e'tiborsiz) -> 150 ms SIGTERM (e'tiborsiz) -> 150 ms SIGKILL
  h.mode("stubborn");
  h.toRetry();
  assert.strictEqual((await h.tick()).path, "serve");
  const b = h.procs[1];
  const t0 = Date.now();
  await exited(b);
  const ms = Date.now() - t0;
  assert.strictEqual(b.signalCode, "SIGKILL");
  assert.ok(ms >= 350 && ms < 1200, `idle + 2 × exitGraceMs: ${ms} ms`);
  assert.ok(gone(b.pid) && closedStdio(b));
  // killAll (process 'exit'): kutmasdan
  assert.strictEqual((await h.tick()).path, "serve");
  const c = h.procs[2];
  h.serve.killAll();
  await exited(c, 500);
  assert.strictEqual(c.signalCode, "SIGKILL");
  assert.ok(gone(c.pid) && closedStdio(c));
});
