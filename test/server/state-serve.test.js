"use strict";
// cpanel-state --serve adapteri: soxta spawn va soxta soat (real jarayon va real kutish yo'q)
const test = require("node:test");
const assert = require("node:assert");
const { EventEmitter } = require("events");
const { createStateServe, MAX_LINE } = require("../../server/runtime/tmux-cpanel/state-serve");
const { createSource } = require("../../server/state-source");
const { tmuxRuntime } = require("../helpers");
// R2b: manba runtime porti orqali — avvalgi injeksiya (runFull, tmux, serve, stateCmd, warn) adapterga beriladi
const sourceOf = ({ sessions, stateCmd, ...deps }) => createSource({ runtime: tmuxRuntime(deps, stateCmd ? { commands: { state: stateCmd } } : {}), sessions });


// Qo'lda boshqariladigan taymerlar: pending() — osilib qolgan taymerlar soni (handle leak tekshiruvi)
function scheduler() {
  let t = 0;
  const q = new Set();
  return {
    now: () => t,
    setTimer: (fn, ms) => { const h = { at: t + ms, fn }; q.add(h); return h; },
    clearTimer: (h) => { q.delete(h); },
    advance(ms) {
      const end = t + ms;
      for (;;) {
        const next = [...q].filter((h) => h.at <= end).sort((a, b) => a.at - b.at)[0];
        if (!next) break;
        q.delete(next);
        t = next.at;
        next.fn();
      }
      t = end;
    },
    pending: () => q.size,
  };
}

const LINE = (n) => JSON.stringify({ ts: n, offices: {} });

// Soxta bola jarayon. mode: "serve" (har "\n" ga bitta qator), "silent" (javob yo'q), "old" (darhol bitta qator va
// chiqadi), "usage" (stderr + kod 1), "enoent" (error hodisasi)
function fakeSpawn(modes) {
  const procs = [];
  const spawn = (cmd, args, opts) => {
    const mode = typeof modes === "function" ? modes(procs.length) : modes;
    const p = new EventEmitter();
    Object.assign(p, { cmd, args, opts, mode, unrefs: 0, killed: null, signals: [], exited: false, writes: 0 });
    p.unref = () => p.unrefs++;
    p.stdout = new EventEmitter();
    p.stderr = new EventEmitter();
    p.stdout.unref = p.stderr.unref = () => p.unrefs++;
    const exit = (code) => {
      if (p.exited) return;
      p.exited = true;
      p.emit("exit", code);
      p.emit("close", code);
    };
    p.exit = exit;
    p.stdin = Object.assign(new EventEmitter(), {
      ended: false,
      unref: () => p.unrefs++,
      write(d) {
        assert.strictEqual(d, "\n");
        p.writes++;
        if (p.exited) return;
        if (p.mode === "serve" || p.mode === "stubborn") p.stdout.emit("data", LINE(p.writes) + "\n");
        if (typeof p.mode === "function") p.mode(p);
      },
      end() { this.ended = true; if (p.mode === "serve") exit(0); },
    });
    // "stubborn": EOF va SIGTERM'ga chiqmaydi, faqat SIGKILL
    p.kill = (sig) => { p.killed = sig; p.signals.push(sig); if (p.mode !== "stubborn" || sig === "SIGKILL") exit(null); };
    procs.push(p);
    if (mode === "old") {
      // eski cpanel-state: --serve'ni bilmaydi, bitta JSON chiqarib chiqadi
      queueMicrotask(() => { p.stdout.emit("data", LINE(0) + "\n"); exit(0); });
    }
    if (mode === "usage") queueMicrotask(() => { p.stderr.emit("data", "foydalanish: cpanel-state --all --json\n"); exit(1); });
    if (mode === "enoent") queueMicrotask(() => p.emit("error", Object.assign(new Error("spawn cpanel-state ENOENT"), { code: "ENOENT" })));
    return p;
  };
  return { spawn, procs };
}

function mk(modes, opts = {}) {
  const s = scheduler();
  const f = fakeSpawn(modes);
  const warns = [];
  const serve = createStateServe({ cmd: "cpanel-state", spawn: f.spawn, now: s.now, setTimer: s.setTimer, clearTimer: s.clearTimer, warn: (w) => warns.push(w), ...opts });
  return { s, f, warns, serve };
}

test("serve: bitta bola, har so'rovga bitta qator; bo'lingan chunk'lar yig'iladi; pipe'lar unref", async () => {
  const { s, f, serve, warns } = mk("serve");
  assert.strictEqual(f.procs.length, 0, "birinchi so'rovgacha ishga tushmaydi");
  assert.strictEqual(await serve.request(), LINE(1));
  assert.strictEqual(await serve.request(), LINE(2));
  s.advance(2000);
  assert.strictEqual(await serve.request(), LINE(3));
  assert.strictEqual(f.procs.length, 1);
  const p = f.procs[0];
  assert.deepStrictEqual([p.cmd, p.args], ["cpanel-state", ["--all", "--json", "--serve"]]);
  assert.deepStrictEqual(p.opts.stdio, ["pipe", "pipe", "pipe"]);
  assert.strictEqual(p.unrefs, 4, "bola, stdin, stdout, stderr — unref");
  // qator bir necha chunk'da va bitta chunk'da bir nechta qator
  p.mode = (q) => { q.stdout.emit("data", '{"ts":'); q.stdout.emit("data", '7,"offices":{}}\n{"ts":8'); };
  assert.strictEqual(await serve.request(), '{"ts":7,"offices":{}}');
  p.mode = (q) => q.stdout.emit("data", ',"offices":{}}\n');
  assert.strictEqual(await serve.request(), '{"ts":8,"offices":{}}');
  assert.deepStrictEqual(warns, []);
  serve.shutdown();
});

test("serve: javob 5 s kelmasa — null (bir martalik yo'l), bola o'ldiriladi, qayta ishga tushirish backoff bilan", async () => {
  const { s, f, serve, warns } = mk((i) => (i < 3 ? "silent" : "serve"));
  const r = serve.request();
  s.advance(4999);
  assert.strictEqual(f.procs[0].killed, null);
  s.advance(1);
  assert.strictEqual(await r, null);
  assert.strictEqual(f.procs[0].killed, "SIGTERM");
  assert.strictEqual(f.procs[0].stdin.ended, true);
  assert.strictEqual(warns.length, 1);
  // backoff 1 s: shu orada bola ishga tushirilmaydi
  assert.strictEqual(await serve.request(), null);
  assert.strictEqual(f.procs.length, 1);
  s.advance(1000);
  const r2 = serve.request();
  assert.strictEqual(f.procs.length, 2, "1 s dan keyin qayta");
  s.advance(5000);
  assert.strictEqual(await r2, null);
  s.advance(1999);
  assert.strictEqual(await serve.request(), null, "backoff endi 2 s");
  s.advance(1);
  const r3 = serve.request();
  s.advance(5000);
  assert.strictEqual(await r3, null);
  assert.strictEqual(serve.stats().backoff, 8000, "1, 2, 4 .. ");
  s.advance(4000);
  assert.strictEqual(await serve.request(), LINE(1), "tuzalgan bola");
  assert.strictEqual(serve.stats().backoff, 1000, "muvaffaqiyatdan keyin backoff boshidan");
  assert.strictEqual(warns.length, 1, "seriyada bitta warn");
  serve.shutdown();
  assert.strictEqual(s.pending(), 0);
});

test("serve: backoff 30 s dan oshmaydi", async () => {
  const { s, serve } = mk("silent");
  for (let i = 0; i < 8; i++) {
    const r = serve.request();
    s.advance(5000);
    assert.strictEqual(await r, null);
    s.advance(serve.stats().retryAt - s.now());
  }
  assert.strictEqual(serve.stats().backoff, 30000);
  serve.shutdown();
});

test("eski cpanel-state (--serve'siz): birinchi qator ishlatiladi, chiqishi — qo'llab-quvvatlanmaydi, 10 daqiqada qayta sinash", async () => {
  const { s, f, serve, warns } = mk((i) => (i === 0 ? "old" : "serve"));
  assert.strictEqual(await serve.request(), LINE(0), "eski binar chiqargan JSON shu tikda ishlatiladi");
  await new Promise((r) => setImmediate(r));
  assert.strictEqual(f.procs[0].exited, true);
  assert.match(warns[0], /--serve ishlamadi.*10 daqiqa/);
  assert.strictEqual(await serve.request(), null);
  s.advance(9 * 60 * 1000);
  assert.strictEqual(await serve.request(), null);
  assert.strictEqual(f.procs.length, 1, "10 daqiqagacha qayta sinalmaydi");
  s.advance(60 * 1000);
  assert.strictEqual(await serve.request(), LINE(1), "qayta sinaldi — yangi binar");
  assert.strictEqual(f.procs.length, 2);
  serve.shutdown();
});

test("usage/xato kodi bilan chiqish va spawn ENOENT — qo'llab-quvvatlanmaydi, throw yo'q", async () => {
  for (const mode of ["usage", "enoent"]) {
    const { f, serve, warns } = mk(mode);
    assert.strictEqual(await serve.request(), null, mode);
    assert.strictEqual(warns.length, 1);
    assert.match(warns[0], mode === "usage" ? /foydalanish/ : /ENOENT/);
    assert.strictEqual(await serve.request(), null);
    assert.strictEqual(f.procs.length, 1);
    serve.shutdown();
  }
  const { serve } = mk(() => { throw new Error("EAGAIN"); }, { spawn: () => { throw new Error("EAGAIN"); } });
  assert.strictEqual(await serve.request(), null);
});

test("ko'p javobdan keyin bola o'lsa — backoff bilan qayta; 8 MB dan katta qator — o'ldiriladi", async () => {
  const { s, f, serve } = mk("serve");
  await serve.request();
  await serve.request();
  f.procs[0].exit(1);
  assert.strictEqual(await serve.request(), null, "backoff");
  s.advance(1000);
  assert.strictEqual(await serve.request(), LINE(1));
  const p = f.procs[1];
  p.mode = (q) => { q.stdout.emit("data", "x".repeat(MAX_LINE)); q.stdout.emit("data", "xx"); };
  assert.strictEqual(await serve.request(), null);
  assert.strictEqual(p.killed, "SIGTERM");
  serve.shutdown();
});

test("--serve ishlagandan keyin qayta ishga tushgan bola darhol o'lsa (bitta javob + kod 0 ham) — backoff (1, 2, 4 s), 'qo'llab-quvvatlanmaydi' emas", async () => {
  const die = (q) => q.exit(1);
  const { s, f, serve, warns } = mk((i) => (i === 0 ? "serve" : i < 3 ? die : "old"));
  await serve.request();
  await serve.request();
  f.procs[0].exit(1);
  for (const wait of [1000, 2000]) {
    assert.strictEqual(serve.stats().retryAt - s.now(), wait);
    s.advance(wait);
    assert.strictEqual(await serve.request(), null);
  }
  assert.strictEqual(f.procs.length, 3);
  assert.strictEqual(serve.stats().retryAt - s.now(), 4000);
  assert.deepStrictEqual(serve.health(), { enabled: true, alive: false, unsupported: false, restarts: 3 });
  assert.strictEqual(warns.length, 1);
  // bitta JSON va kod 0 ("eski binar" belgisi) — shu jarayonda --serve isbotlangan, demak oddiy xato
  s.advance(4000);
  assert.strictEqual(await serve.request(), LINE(0));
  await new Promise((r) => setImmediate(r));
  assert.strictEqual(f.procs[3].exited, true);
  assert.deepStrictEqual(serve.health(), { enabled: true, alive: false, unsupported: false, restarts: 4 });
  assert.strictEqual(serve.stats().retryAt - s.now(), 1000, "javob backoff'ni tikladi, keyin yana 1 s");
  assert.strictEqual(warns.length, 2);
  assert.doesNotMatch(warns[1], /--serve ishlamadi/);
  serve.shutdown();
});

test("so'rov paytida bola o'lsa — null; parallel so'rov — null", async () => {
  const { f, serve } = mk("silent");
  const r = serve.request();
  assert.strictEqual(await serve.request(), null, "parallel");
  f.procs[0].exit(0);
  assert.strictEqual(await r, null);
  serve.shutdown();
});

test("30 s so'rov bo'lmasa stdin yopiladi (bola EOF bilan chiqadi), keyingi so'rov yangi bola; handle qolmaydi", async () => {
  const { s, f, serve } = mk("serve");
  await serve.request();
  s.advance(29_000);
  await serve.request();
  s.advance(29_000);
  assert.strictEqual(f.procs[0].stdin.ended, false, "so'rovlar orasida yopilmaydi");
  s.advance(1000);
  assert.strictEqual(f.procs[0].stdin.ended, true);
  assert.strictEqual(f.procs[0].exited, true);
  assert.strictEqual(f.procs[0].killed, null, "EOF bilan o'zi chiqdi");
  assert.deepStrictEqual(serve.stats(), { ...serve.stats(), running: false, alive: 0 });
  assert.strictEqual(s.pending(), 0, "taymer qolmadi");
  assert.strictEqual(await serve.request(), LINE(1));
  assert.strictEqual(f.procs.length, 2);
  // EOF'ga javob bermagan bola — 5 s dan keyin kill
  f.procs[1].mode = "deaf";
  s.advance(30_000);
  assert.strictEqual(f.procs[1].stdin.ended, true);
  assert.strictEqual(f.procs[1].exited, false);
  s.advance(5000);
  assert.strictEqual(f.procs[1].killed, "SIGTERM");
  assert.strictEqual(s.pending(), 0);
  assert.strictEqual(serve.stats().alive, 0);
});

test("shutdown: stdin yopiladi, tirik bola o'ldiriladi, taymerlar qolmaydi; javob kutayotgan so'rov null", async () => {
  const { s, f, serve } = mk("silent");
  const r = serve.request();
  serve.shutdown();
  assert.strictEqual(await r, null);
  assert.strictEqual(f.procs[0].stdin.ended, true);
  assert.strictEqual(f.procs[0].killed, "SIGTERM");
  assert.strictEqual(s.pending(), 0);
  assert.strictEqual(serve.stats().alive, 0);
});

test("createSource + serve: serve javobi ishlatiladi; error/yaroqsiz JSON — matn yo'li, bola saqlanadi; serve null — bir martalik", async () => {
  const JSON_OK = JSON.stringify({ ts: 1, offices: { "cp-a": { agents: [{ role: "qa", pane: "%2", state: "idle", since: "", what: "", tokens: {} }] } } });
  const replies = [JSON_OK, JSON.stringify({ ts: 2, offices: {}, error: "tmux" }), "garbage"];
  let n = 0;
  const { f, serve } = mk(() => (q) => q.stdout.emit("data", replies[n++] + "\n"));
  const calls = [];
  const runFull = async (cmd, args) => {
    calls.push(args.join(" "));
    if (args[0] === "--all") return { ok: true, stdout: JSON_OK, timedOut: false };
    return { ok: true, stdout: "qa|%2|busy|1m|x|0|0|0|0\n", timedOut: false };
  };
  const sessions = { liveSessions: async () => ({}), activeHelpers: async () => [] };
  const src = sourceOf({ runFull, tmux: async () => "", sessions, serve, warn: () => {} });
  const got = [];
  for (let i = 0; i < 3; i++) got.push((await src.fetchStates(["cp-a"])).get("cp-a").agents[0].state);
  assert.deepStrictEqual(got, ["idle", "busy", "busy"], "1 — serve JSON, 2-3 — matn yo'li");
  assert.deepStrictEqual(calls, ["cp-a", "cp-a"], "bir martalik --all --json chaqirilmadi");
  assert.strictEqual(f.procs.length, 1, "bola saqlandi");
  assert.strictEqual(f.procs[0].exited, false);
  serve.shutdown();
  // serve null qaytarsa — bir martalik --all --json
  calls.length = 0;
  const off = sourceOf({ runFull, tmux: async () => "", sessions, serve: { request: async () => null }, warn: () => {} });
  assert.strictEqual((await off.fetchStates(["cp-a"])).get("cp-a").agents[0].state, "idle");
  assert.deepStrictEqual(calls, ["--all --json"]);
});

test("serve: health() — alive, restarts (backoff), unsupported", async () => {
  const { s, serve } = mk((i) => (i === 0 ? "silent" : i === 1 ? "serve" : "usage"));
  assert.deepStrictEqual(serve.health(), { enabled: true, alive: false, unsupported: false, restarts: 0 });
  const r = serve.request();
  assert.strictEqual(serve.health().alive, true);
  s.advance(5000);
  assert.strictEqual(await r, null);
  assert.deepStrictEqual(serve.health(), { enabled: true, alive: false, unsupported: false, restarts: 1 });
  s.advance(1000);
  assert.strictEqual(await serve.request(), LINE(1));
  assert.deepStrictEqual(serve.health(), { enabled: true, alive: true, unsupported: false, restarts: 1 });
  serve.shutdown();
  assert.strictEqual(serve.health().alive, false);
  assert.strictEqual(await serve.request(), null);
  await new Promise((res) => setImmediate(res));
  assert.deepStrictEqual(serve.health(), { enabled: true, alive: false, unsupported: true, restarts: 1 });
});

// Birinchi javob kechikishi: soxta bola birinchi "\n" ga delay ms dan keyin, qolganlariga darhol javob beradi
function mkDelayed(delay) {
  let sch;
  const m = mk(() => (q) => {
    const n = q.writes;
    if (n === 1) sch.setTimer(() => { if (!q.exited) q.stdout.emit("data", LINE(n) + "\n"); }, delay);
    else q.stdout.emit("data", LINE(n) + "\n");
  });
  sch = m.s;
  return m;
}
const flush = () => new Promise((r) => setImmediate(r));

test("serve: birinchi javob 2 s da — 1,5 s da null, bola o'ldirilmaydi, kechikkan qator tashlanadi, keyingi so'rov o'z javobini oladi", async () => {
  const { s, f, serve, warns } = mkDelayed(2000);
  let got;
  const r = serve.request();
  r.then((v) => (got = v));
  s.advance(1499);
  await flush();
  assert.strictEqual(got, undefined, "1,5 s gacha kutadi");
  s.advance(1);
  assert.strictEqual(await r, null, "shu tik bir martalik yo'l");
  const p = f.procs[0];
  assert.strictEqual(p.killed, null);
  assert.strictEqual(p.stdin.ended, false);
  assert.strictEqual(await serve.request(), null, "kechikkan javob kelguncha null");
  assert.strictEqual(p.writes, 1, "stdin'ga yozilmadi — juftlik buzilmaydi");
  s.advance(500);
  assert.strictEqual(s.pending(), 1, "faqat idle taymeri qoldi");
  assert.strictEqual(await serve.request(), LINE(2), "kechikkan LINE(1) emas, o'z javobi");
  assert.strictEqual(await serve.request(), LINE(3));
  s.advance(5000);
  assert.strictEqual(p.killed, null, "5 s dan keyin ham o'ldirilmaydi");
  assert.strictEqual(f.procs.length, 1);
  assert.deepStrictEqual(warns, []);
  assert.strictEqual(serve.health().restarts, 0);
  serve.shutdown();
  assert.strictEqual(s.pending(), 0);
});

test("serve: birinchi javob 1 s da — odatdagidek ishlatiladi; keyingi so'rov 5 s kutadi, keyin kill + backoff", async () => {
  const { s, f, serve, warns } = mkDelayed(1000);
  const r = serve.request();
  s.advance(1000);
  assert.strictEqual(await r, LINE(1));
  assert.strictEqual(await serve.request(), LINE(2));
  const p = f.procs[0];
  p.mode = "silent";
  let got;
  const r2 = serve.request();
  r2.then((v) => (got = v));
  s.advance(1500);
  await flush();
  assert.strictEqual(got, undefined, "qisqa timeout faqat birinchi so'rovda");
  s.advance(3500);
  assert.strictEqual(await r2, null);
  assert.strictEqual(p.killed, "SIGTERM");
  assert.strictEqual(warns.length, 1);
  assert.strictEqual(serve.stats().retryAt, s.now() + 1000);
  serve.shutdown();
  assert.strictEqual(s.pending(), 0);
});

test("serve: birinchi javob umuman kelmasa — 1,5 s da null, 5 s da kill + backoff; yangi bola yana qisqa timeout bilan", async () => {
  const { s, f, serve, warns } = mk("silent");
  const r = serve.request();
  s.advance(1500);
  assert.strictEqual(await r, null);
  assert.strictEqual(f.procs[0].killed, null);
  s.advance(3499);
  assert.strictEqual(await serve.request(), null);
  assert.strictEqual(f.procs[0].writes, 1);
  assert.strictEqual(f.procs[0].killed, null);
  s.advance(1);
  assert.strictEqual(f.procs[0].killed, "SIGTERM", "5 s dan keyin oddiy timeout");
  assert.strictEqual(warns.length, 1);
  assert.match(warns[0], /birinchi javob 5000 ms ichida ham kelmadi \(1500 ms dan beri tiklar bir martalik/);
  assert.deepStrictEqual(serve.health(), { enabled: true, alive: false, unsupported: false, restarts: 1 });
  assert.strictEqual(serve.stats().retryAt, 6000);
  s.advance(1000);
  const r2 = serve.request();
  assert.strictEqual(f.procs.length, 2);
  s.advance(1500);
  assert.strictEqual(await r2, null);
  assert.strictEqual(f.procs[1].killed, null);
  serve.shutdown();
  assert.strictEqual(s.pending(), 0);
});

test("SIGTERM'ni e'tiborsiz qoldirgan bola: timeout va idle'da exitGraceMs dan keyin SIGKILL", async () => {
  const { s, f, serve } = mk("stubborn", { exitGraceMs: 500 });
  await serve.request();
  const p = f.procs[0];
  p.mode = (q) => { q.mode = "stubborn"; }; // shu so'rovga javob yo'q
  const r = serve.request();
  s.advance(5000);
  assert.strictEqual(await r, null);
  assert.deepStrictEqual(p.signals, ["SIGTERM"]);
  s.advance(499);
  assert.strictEqual(p.exited, false);
  s.advance(1);
  assert.deepStrictEqual(p.signals, ["SIGTERM", "SIGKILL"]);
  assert.strictEqual(serve.stats().alive, 0);
  // idle: EOF, exitGraceMs -> SIGTERM, yana exitGraceMs -> SIGKILL
  s.advance(1000);
  await serve.request();
  const q = f.procs[1];
  s.advance(30_000);
  assert.strictEqual(q.stdin.ended, true);
  s.advance(500);
  assert.deepStrictEqual(q.signals, ["SIGTERM"]);
  s.advance(500);
  assert.deepStrictEqual(q.signals, ["SIGTERM", "SIGKILL"]);
  assert.strictEqual(s.pending(), 0);
  assert.strictEqual(serve.stats().alive, 0);
});

test("shutdown(): yaxshi bola — darhol, taymersiz; SIGTERM'ni e'tiborsiz qoldirgan — exitGraceMs (ref taymer) dan keyin SIGKILL; killAll() — darhol SIGKILL", async () => {
  {
    const { s, f, serve } = mk("serve");
    await serve.request();
    await serve.shutdown();
    assert.strictEqual(f.procs[0].exited, true, "EOF bilan chiqdi");
    assert.ok(f.procs[0].signals.length <= 1);
    assert.strictEqual(s.pending(), 0);
  }
  const { s, f } = mk("stubborn");
  const refs = [];
  const setTimer = s.setTimer;
  s.setTimer = (fn, ms, o) => { refs.push(!!(o && o.ref)); return setTimer(fn, ms, o); };
  const serve2 = createStateServe({ cmd: "cpanel-state", spawn: f.spawn, now: s.now, setTimer: s.setTimer, clearTimer: s.clearTimer, exitGraceMs: 500, warn: () => {} });
  await serve2.request();
  const p = f.procs[0];
  let done = false;
  const sd = serve2.shutdown().then(() => (done = true));
  assert.deepStrictEqual(p.signals, ["SIGTERM"]);
  assert.strictEqual(refs[refs.length - 1], true, "shutdown kutish taymeri unref emas");
  s.advance(499);
  await flush();
  assert.strictEqual(done, false);
  s.advance(1);
  await sd;
  assert.deepStrictEqual(p.signals, ["SIGTERM", "SIGKILL"]);
  assert.strictEqual(s.pending(), 0);
  // killAll: kutmasdan SIGKILL
  await serve2.request();
  const q = f.procs[1];
  serve2.killAll();
  assert.deepStrictEqual(q.signals, ["SIGKILL"]);
  assert.strictEqual(q.stdin.ended, true);
  assert.strictEqual(s.pending(), 0);
});
