"use strict";
// pane-mirror.js uchun qo'shimcha testlar: adaptiv interval (soxta taymer + soxta soat), dedupe, ustma-ust tushmaslik,
// pause/resume, watch almashganda oynani tiklash, scroll/back, capture chiqishini ajratish. Haqiqiy tmux yo'q.
const test = require("node:test");
const assert = require("node:assert");
const { createMirror } = require("../../server/pane-mirror");
const { createPaneOps } = require("../../server/runtime/tmux-cpanel/pane-ops");

// Mikrotask'lar va async capture davomini tugatish (setImmediate soxtalashtirilmaydi)
async function settle() {
  for (let i = 0; i < 4; i++) await new Promise((r) => setImmediate(r));
}

// Soxta muhit: setTimeout — node:test mock.timers, soat — `clock` (createMirror'ga `now` orqali)
function harness(t, intervals) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const h = {
    clock: 0,
    caps: [],           // { at, pane, back, rows, urgent }
    sent: [],           // { at, msg }
    fits: [], restored: [], scrolls: [], hex: [],
    inflight: 0, maxInflight: 0,
    gate: null,         // Promise bo'lsa capture shuni kutadi
    screen: () => ({ screen: "s", cols: 80, rows: 24, cx: 0, cy: 0, cursor: 1, dead: 0 }),
    scrollResult: (back) => back + 3,
  };
  h.ops = {
    capture: async (pane, back, rows, urgent) => {
      h.caps.push({ at: h.clock, pane, back, rows, urgent: !!urgent });
      h.inflight++;
      h.maxInflight = Math.max(h.maxInflight, h.inflight);
      try {
        if (h.gate) await h.gate;
        return { ...h.screen(pane, h.caps.length), back };
      } finally {
        h.inflight--;
      }
    },
    fitWindow: async (pane, cols, rows, prev) => {
      h.fits.push({ pane, cols, rows, prev });
      return prev && prev.pane === pane ? prev : { win: "@" + pane.slice(1), pane, w: "100", h: "30", mode: "latest" };
    },
    restoreWindow: async (o) => { if (o) h.restored.push(o.win); },
    scroll: async (pane, up, n, x, y, back) => { h.scrolls.push({ pane, up, n, back }); return h.scrollResult(back); },
    sendHex: async (pane, data) => { h.hex.push([pane, data]); },
  };
  h.m = createMirror({ send: (msg) => h.sent.push({ at: h.clock, msg }), ops: h.ops, now: () => h.clock, intervals });
  // ms millisekund oldinga (1 ms qadam): soat va taymerlar birga siljiydi
  h.advance = async (ms) => {
    for (let i = 0; i < ms; i++) {
      h.clock++;
      t.mock.timers.tick(1);
      await settle();
    }
  };
  h.flush = async () => { t.mock.timers.tick(0); await settle(); };
  h.diffs = (from = 0) => h.caps.slice(from).map((c, i, a) => (i ? c.at - a[i - 1].at : null)).slice(1);
  return h;
}

const rep = (n, v) => Array(n).fill(v);

test("mirror interval: watch'dan keyin 2 s — 100 ms, keyin 3 s gacha 250 ms, so'ng 1000 ms (ekran o'zgarmasa)", async (t) => {
  const h = harness(t);
  await h.m.watch("%1");
  await h.flush();
  assert.strictEqual(h.caps[0].at, 0, "watch — darhol capture");
  await h.advance(6500);
  // birinchi capture (t=0) ekranni yangiladi → changedAt=0; boost 2000 gacha
  assert.deepStrictEqual(h.diffs(), [...rep(20, 100), ...rep(4, 250), ...rep(3, 1000)]);
  assert.strictEqual(h.sent.length, 1, "o'zgarmagan ekran qayta yuborilmaydi");
  assert.strictEqual(h.maxInflight, 1);
  await h.m.close();
});

test("mirror interval: ekran o'zgarib tursa 250 ms, oxirgi o'zgarishdan 3 s o'tgach 1000 ms", async (t) => {
  const h = harness(t);
  // t <= 4000 da har capture yangi ekran, keyin doimiy "x" (4250 dagi capture ham o'zgarish)
  h.screen = () => ({ screen: h.clock <= 4000 ? "s" + h.clock : "x", cols: 80, rows: 24, cx: 0, cy: 0, cursor: 1, dead: 0 });
  await h.m.watch("%1");
  await h.flush();
  await h.advance(9500);
  assert.strictEqual(h.sent[h.sent.length - 1].at, 4250);
  // 0..2000: boost (100), 2000..4250 va 4250..7250: o'zgargan (250), keyin idle (1000)
  assert.deepStrictEqual(h.diffs(), [...rep(20, 100), ...rep(9, 250), ...rep(12, 250), 1000, 1000]);
  await h.m.close();
});

test("mirror interval: idle holatda input — 30 ms da navbatsiz capture, keyin 2 s davomida 100 ms", async (t) => {
  const h = harness(t);
  await h.m.watch("%1");
  await h.flush();
  await h.advance(6000); // idle: keyingi capture 7000 da kutilmoqda
  const from = h.caps.length;
  await h.m.input("%1", "ls\r");
  assert.deepStrictEqual(h.hex, [["%1", "ls\r"]]);
  await h.advance(3200);
  const after = h.caps.slice(from);
  assert.strictEqual(after[0].at, 6030, "kiritishdan 30 ms keyin");
  assert.deepStrictEqual(after.map((c) => c.urgent), [true, ...rep(after.length - 1, false)], "faqat birinchisi navbatsiz");
  // boost 8000 gacha; ekran o'zgarmagan (changedAt=0) — undan keyin darhol 1000
  assert.deepStrictEqual(h.diffs(from), [...rep(20, 100), 1000]);
  await h.m.close();
});

test("mirror: capture'lar ustma-ust tushmaydi — sekin capture davomida taymer yo'q, so'ralgan kechikish keyin qo'llanadi", async (t) => {
  const h = harness(t);
  let open;
  h.gate = new Promise((r) => { open = r; });
  await h.m.watch("%1");
  await h.flush();
  assert.strictEqual(h.caps.length, 1);
  await h.advance(5000);
  assert.strictEqual(h.caps.length, 1, "oldingi capture tugamaguncha yangisi yo'q");
  assert.strictEqual(h.m.timerActive, false);
  await h.m.input("%1", "a"); // busy — kechikish eslab qolinadi (poke 30)
  assert.strictEqual(h.m.timerActive, false);
  h.gate = null;
  open();
  await settle();
  assert.strictEqual(h.m.timerActive, true);
  const at = h.clock;
  await h.advance(29);
  assert.strictEqual(h.caps.length, 1);
  await h.advance(1);
  assert.strictEqual(h.caps.length, 2);
  assert.strictEqual(h.caps[1].at, at + 30);
  assert.strictEqual(h.caps[1].urgent, true);
  assert.strictEqual(h.maxInflight, 1);
  await h.m.close();
});

test("mirror: capture davomida watch boshqa pane'ga — eski natija yuborilmaydi, yangi pane darhol olinadi", async (t) => {
  const h = harness(t);
  let open;
  h.gate = new Promise((r) => { open = r; });
  await h.m.watch("%1");
  await h.flush();
  await h.m.watch("%2");
  assert.strictEqual(h.caps.length, 1, "busy — ikkinchi capture boshlanmaydi");
  h.gate = null;
  open();
  await settle();
  await h.flush();
  assert.deepStrictEqual(h.caps.map((c) => c.pane), ["%1", "%2"]);
  assert.deepStrictEqual(h.sent.map((s) => s.msg.target), ["%2"], "%1 natijasi tashlandi");
  assert.strictEqual(h.maxInflight, 1);
  await h.m.close();
});

test("mirror dedupe: ekran, kursor yoki o'lcham o'zgarsa yuboriladi; bir xil bo'lsa yo'q; qayta watch — qayta yuboriladi", async (t) => {
  const h = harness(t, { fast: 10, active: 10, idle: 10 });
  const frames = [
    { screen: "a", cx: 0, cy: 0, cols: 80, rows: 24 },
    { screen: "a", cx: 0, cy: 0, cols: 80, rows: 24 },   // takror
    { screen: "a", cx: 5, cy: 0, cols: 80, rows: 24 },   // kursor
    { screen: "a", cx: 5, cy: 0, cols: 100, rows: 24 },  // o'lcham
    { screen: "b", cx: 5, cy: 0, cols: 100, rows: 24 },  // matn
    { screen: "b", cx: 5, cy: 0, cols: 100, rows: 24 },
  ];
  h.screen = (pane, n) => ({ cursor: 1, dead: 0, ...frames[Math.min(n, frames.length) - 1] });
  await h.m.watch("%1");
  await h.flush();
  await h.advance(60);
  assert.deepStrictEqual(h.sent.map((s) => [s.msg.screen, s.msg.cx, s.msg.cols]), [["a", 0, 80], ["a", 5, 80], ["a", 5, 100], ["b", 5, 100]]);
  assert.deepStrictEqual(Object.keys(h.sent[0].msg).sort(), ["back", "cols", "cursor", "cx", "cy", "dead", "rows", "screen", "t", "target"]);
  assert.strictEqual(h.sent[0].msg.t, "screen");
  await h.m.watch("%1");
  await h.flush();
  assert.strictEqual(h.sent.length, 5, "qayta watch — lastScreen tozalanadi");
  await h.m.close();
});

test("mirror: pane yopilgan (o'lchamlar raqam emas) — yuborilmaydi, kuzatish davom etadi; lastRows keyingi capture'ga uzatiladi", async (t) => {
  const h = harness(t, { fast: 10, active: 10, idle: 10 });
  let gone = true;
  h.screen = () => (gone ? { screen: "", cols: 0, rows: undefined } : { screen: "z", cols: 80, rows: 30, cx: 0, cy: 0, cursor: 1, dead: 0 });
  await h.m.watch("%1");
  await h.flush();
  await h.advance(30);
  assert.strictEqual(h.sent.length, 0);
  assert.ok(h.caps.length >= 3, "taymer to'xtamadi");
  gone = false;
  await h.advance(20);
  assert.strictEqual(h.sent.length, 1);
  assert.strictEqual(h.caps[h.caps.length - 1].rows, 30, "oxirgi ma'lum rows capture'ga beriladi");
  assert.strictEqual(h.caps[0].rows, 0);
  await h.m.close();
});

test("mirror pause/resume: pauzada taymer yo'q; resume darhol capture; pauzasiz resume hech narsa qilmaydi", async (t) => {
  const h = harness(t);
  await h.m.watch("%1");
  await h.flush();
  await h.advance(5000);
  h.m.pause();
  assert.strictEqual(h.m.timerActive, false);
  const n = h.caps.length;
  await h.advance(5000);
  assert.strictEqual(h.caps.length, n);
  await h.m.input("%1", "x"); // pauzada kiritish ham capture'ni yoqmaydi
  await h.advance(500);
  assert.strictEqual(h.caps.length, n);
  assert.strictEqual(h.m.timerActive, false);
  h.m.resume();
  await h.flush();
  assert.strictEqual(h.caps.length, n + 1, "resume — darhol");
  h.m.resume(); // pauza emas — qo'shimcha capture rejalashtirilmaydi
  await h.flush();
  assert.strictEqual(h.caps.length, n + 1);
  await h.m.close();
});

test("mirror pause: capture davomida pauza — tugagach yangi taymer qo'yilmaydi", async (t) => {
  const h = harness(t);
  let open;
  h.gate = new Promise((r) => { open = r; });
  await h.m.watch("%1");
  await h.flush();
  h.m.pause();
  h.gate = null;
  open();
  await settle();
  assert.strictEqual(h.m.timerActive, false);
  await h.advance(3000);
  assert.strictEqual(h.caps.length, 1);
  await h.m.close();
});

test("mirror: resume watch qilinmagan holatda capture boshlamaydi", async (t) => {
  const h = harness(t);
  h.m.pause();
  h.m.resume();
  await h.advance(2000);
  assert.strictEqual(h.caps.length, 0);
  assert.strictEqual(h.m.timerActive, false);
});

test("mirror fit/watch: boshqa pane'ga o'tganda oldingi oyna tiklanadi (bir marta), watch(null) ham tiklaydi va to'xtaydi", async (t) => {
  const h = harness(t);
  await h.m.watch("%1");
  await h.m.fit("%2", 100, 30); // kuzatilmayotgan pane — e'tiborsiz
  assert.strictEqual(h.fits.length, 0);
  await h.m.fit("%1", 100, 30);
  await h.m.fit("%1", 110, 30); // qayta fit — asl o'lcham (prev) uzatiladi
  assert.strictEqual(h.fits.length, 2);
  assert.strictEqual(h.fits[1].prev.win, "@1");
  await h.m.watch("%1"); // o'sha pane — tiklanmaydi
  assert.deepStrictEqual(h.restored, []);
  await h.m.watch("%2");
  assert.deepStrictEqual(h.restored, ["@1"]);
  assert.strictEqual(h.m.watched, "%2");
  await h.m.fit("%2", 100, 30);
  assert.strictEqual(h.fits[2].prev, null, "%2 uchun yangi asl o'lcham");
  await h.m.watch(null);
  assert.deepStrictEqual(h.restored, ["@1", "@2"]);
  assert.strictEqual(h.m.watched, null);
  assert.strictEqual(h.m.timerActive, false);
  const n = h.caps.length;
  await h.advance(3000);
  assert.strictEqual(h.caps.length, n, "watch(null) — capture yo'q");
  await h.m.close();
  assert.deepStrictEqual(h.restored, ["@1", "@2"], "close qayta tiklamaydi");
});

test("mirror fit: 120 ms dan keyin capture va 2 s boost", async (t) => {
  const h = harness(t);
  await h.m.watch("%1");
  await h.flush();
  await h.advance(6000);
  const from = h.caps.length;
  await h.m.fit("%1", 100, 30);
  await h.advance(2500);
  const after = h.caps.slice(from);
  assert.strictEqual(after[0].at, 6120);
  assert.strictEqual(after[0].urgent, false, "fit capture'i navbat bilan");
  assert.deepStrictEqual(h.diffs(from).slice(0, 18), rep(18, 100));
  await h.m.close();
});

test("mirror scroll: back keyingi capture'ga (navbatsiz) uzatiladi, ketma-ket scroll'lar zanjirda, input back'ni nolga qaytaradi", async (t) => {
  const h = harness(t);
  await h.m.watch("%1");
  await h.flush();
  await h.advance(6000);
  let active = 0, maxActive = 0;
  h.ops.scroll = async (pane, up, n, x, y, back) => {
    h.scrolls.push({ pane, up, n, back });
    active++; maxActive = Math.max(maxActive, active);
    await settle();
    active--;
    return back + 3 * n;
  };
  const p1 = h.m.scroll("%1", true, 1, 1, 1);
  const p2 = h.m.scroll("%1", true, 2, 1, 1);
  h.m.scroll("%9", true, 1, 1, 1); // kuzatilmayotgan — e'tiborsiz
  await p1; await p2;
  assert.strictEqual(maxActive, 1, "scroll'lar ketma-ket");
  assert.deepStrictEqual(h.scrolls.map((s) => [s.pane, s.back]), [["%1", 0], ["%1", 3]]);
  const from = h.caps.length;
  await h.advance(40);
  assert.strictEqual(h.caps.length, from + 1, "scroll'dan 40 ms keyin");
  assert.deepStrictEqual([h.caps[from].back, h.caps[from].urgent], [9, true]);
  await h.m.input("%1", "q");
  await h.advance(30);
  assert.strictEqual(h.caps[h.caps.length - 1].back, 0);
  await h.m.close();
});

test("mirror scroll: zanjirdagi xato keyingi scroll'larni to'xtatmaydi; zanjirda kutgan scroll pane almashsa bekor", async (t) => {
  const h = harness(t);
  await h.m.watch("%1");
  let fail = true;
  h.ops.scroll = async (pane, up, n, x, y, back) => {
    h.scrolls.push({ pane, back });
    if (fail) { fail = false; throw new Error("tmux"); }
    return back + 3;
  };
  await h.m.scroll("%1", true, 1, 1, 1);
  await h.m.scroll("%1", true, 1, 1, 1);
  assert.strictEqual(h.scrolls.length, 2);
  const p = h.m.scroll("%1", true, 1, 1, 1);
  await h.m.watch("%2"); // zanjirdagi %1 scroll'i hali boshlanmagan
  await p;
  assert.strictEqual(h.scrolls.length, 2, "pane almashgach eski scroll bajarilmaydi");
  await h.m.close();
});

test("mirror close: capture davomida yopilsa natija yuborilmaydi, taymer qayta qo'yilmaydi", async (t) => {
  const h = harness(t);
  let open;
  h.gate = new Promise((r) => { open = r; });
  await h.m.watch("%1");
  await h.flush();
  await h.m.close();
  h.gate = null;
  open();
  await settle();
  assert.strictEqual(h.sent.length, 0);
  assert.strictEqual(h.m.timerActive, false);
  await h.m.watch("%1"); // yopilgandan keyin watch ham capture boshlamaydi
  await h.advance(2000);
  assert.strictEqual(h.caps.length, 1);
});

// Regress testi: poke() debounce emas, throttle bo'lishi kerak — tez kiritish/scroll'da (key repeat, trackpad ~16 ms)
// ham capture davom etadi (baseline'da setInterval 150 ms edi).
test("mirror: tez-tez kiritish (har 20 ms) capture'ni och qoldirmaydi", async (t) => {
  const h = harness(t);
  await h.m.watch("%1");
  await h.flush();
  await h.advance(6000);
  const from = h.caps.length;
  for (let i = 0; i < 50; i++) { // 1 s davomida
    await h.m.input("%1", "a");
    await h.advance(20);
  }
  assert.ok(h.caps.length - from >= 5, `1 s da ${h.caps.length - from} ta capture`);
  await h.m.close();
});

test("mirror: uzluksiz scroll (har 16 ms) capture'ni och qoldirmaydi", async (t) => {
  const h = harness(t);
  await h.m.watch("%1");
  await h.flush();
  await h.advance(6000);
  const from = h.caps.length;
  for (let i = 0; i < 60; i++) { // ~1 s
    await h.m.scroll("%1", true, 1, 1, 1);
    await h.advance(16);
  }
  assert.ok(h.caps.length - from >= 5, `~1 s da ${h.caps.length - from} ta capture`);
  await h.m.close();
});

// ---- createPaneOps.capture: chiqishni ajratish ----

test("capture parse: birinchi qator o'lchamlar, qolgani ekran (oxirgi \\n saqlanadi); \\n siz chiqish — bo'sh ekran", async () => {
  let out = "120 40 7 9 0 1\n\x1b[31mred\x1b[0m\n\nlast\n";
  const ops = createPaneOps({ tmux: async () => out, tmuxNow: async () => out, run: async () => "" });
  assert.deepStrictEqual(await ops.capture("%1"), { screen: "\x1b[31mred\x1b[0m\n\nlast\n", cols: 120, rows: 40, cx: 7, cy: 9, cursor: 0, dead: 1, back: 0 });
  out = "80 24 0 0 1 0";
  const c = await ops.capture("%1");
  assert.strictEqual(c.screen, "");
  assert.strictEqual(c.cols, 80);
  out = ""; // tmux xatosi (exec "" qaytaradi) — rows butun son emas, mirror buni "pane yopilgan" deb tashlaydi
  const e = await ops.capture("%1");
  assert.strictEqual(Number.isInteger(e.rows), false);
});

test("capture: format va buyruq tartibi; back > 0 va rows noma'lum — ikki chaqiruv, oraliq birinchisidan; urgent — ikkalasi ham tmuxNow", async () => {
  const q = [], u = [];
  const reply = (a) => (a[0] === "display" && !a.includes(";") ? "80 24 1 1 1 0\n" : a[0] === "capture-pane" ? "hist\n" : "80 24 1 1 1 0\nscr\n");
  const ops = createPaneOps({ tmux: async (...a) => (q.push(a), reply(a)), tmuxNow: async (...a) => (u.push(a), reply(a)), run: async () => "" });
  await ops.capture("%3");
  assert.deepStrictEqual(q[0], ["display", "-p", "-t", "%3", "#{pane_width} #{pane_height} #{cursor_x} #{cursor_y} #{cursor_flag} #{pane_dead}", ";", "capture-pane", "-p", "-e", "-t", "%3"]);
  q.length = 0;
  const c = await ops.capture("%3", 4, 0, true);
  assert.strictEqual(q.length, 0);
  assert.deepStrictEqual(u.map((a) => a[0]), ["display", "capture-pane"]);
  assert.deepStrictEqual(u[1].slice(-4), ["-S", "-4", "-E", "19"], "rows=24 birinchi chaqiruvdan");
  assert.deepStrictEqual([c.screen, c.rows, c.cursor, c.back], ["hist\n", 24, 0, 4]);
});

test("mirror: tmux yo'q yoki capture xato/axlat qaytarsa — hech narsa yuborilmaydi, throw yo'q, kuzatish davom etadi", async (t) => {
  const rej = [];
  const onRej = (e) => rej.push(e);
  process.on("unhandledRejection", onRej);
  t.after(() => process.off("unhandledRejection", onRej));
  const modes = [
    async () => "",                                   // exec.tmux xatoda shunday qaytaradi (ENOENT)
    async () => { throw new Error("tmux yiqildi"); },
    async () => "no server running on /tmp/tmux-1000/default\n",
    async () => "abc def\n\x00\xff garbage",
  ];
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  for (const fn of modes) {
    const ops = createPaneOps({ tmux: fn, tmuxNow: fn, run: async () => "" });
    const sent = [];
    let caps = 0;
    const capture = ops.capture;
    ops.capture = (...a) => { caps++; return capture(...a); };
    const m = createMirror({ send: (x) => sent.push(x), ops, intervals: { fast: 5, active: 5, idle: 5 } });
    try {
      await m.watch("%1");
      await m.fit("%1", 80, 24).catch(() => {}); // fitWindow tmux xatosini o'zi yutmaydi — router warn qiladi
      await m.scroll("%1", true, 1, 1, 1);
      await m.input("%1", "ls\r").catch(() => {});
      await sleep(40);
      assert.deepStrictEqual(sent, [], String(fn));
      assert.ok(caps >= 3 && m.timerActive, `kuzatish to'xtamadi (${caps})`);
    } finally {
      await m.close().catch(() => {});
    }
  }
  assert.deepStrictEqual(rej, []);
});
