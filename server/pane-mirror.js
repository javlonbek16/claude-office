// Ekran ko'zgusi: tanlangan agent ekranini (capture-pane) brauzerga ko'chiradi, klaviaturani (send-keys) qaytaradi.
// Har klient uchun bitta. Interval moslashuvchan (setTimeout zanjiri, capture'lar ustma-ust tushmaydi):
// input/scroll/fit dan keyin 2 s — 100 ms, ekran oxirgi 3 s ichida o'zgargan — 250 ms, aks holda 1 s.
"use strict";

const exec = require("./exec");
const { runtime } = require("./config");

const FMT = "#{pane_width} #{pane_height} #{cursor_x} #{cursor_y} #{cursor_flag} #{pane_dead}";
const FAST = 100, ACTIVE = 250, IDLE = 1000;
const BOOST_MS = 2000, CHANGE_MS = 3000;

function createPaneOps({ tmux = exec.tmux, tmuxNow = exec.tmuxNow, run = exec.run } = {}) {
  // back — sichqonchani qabul qilmaydigan pane'lar (servis loglari) uchun tmux tarixidagi siljish (qatorlar).
  // Bitta tmux chaqiruvi: `display ... ; capture-pane ...` — birinchi qator o'lchamlar, qolgani ekran.
  // back > 0 da oraliq uchun qatorlar soni kerak: oxirgi ma'lum `rows`, u ham yo'q bo'lsa ikki chaqiruv.
  // urgent — kiritishdan keyingi birinchi capture: navbatsiz (tmuxNow), taymer capture'lari navbat bilan
  async function capture(pane, back = 0, knownRows = 0, urgent = false) {
    const tm = urgent ? tmuxNow : tmux;
    const parse = (info) => info.trim().split(" ").map(Number);
    const rangeFor = (rows) => (back > 0 && rows > 0 ? ["-S", String(-back), "-E", String(rows - 1 - back)] : []);
    let cols, rows, cx, cy, cursor, dead, screen;
    if (back > 0 && !(knownRows > 0)) {
      [cols, rows, cx, cy, cursor, dead] = parse(await tm("display", "-p", "-t", pane, FMT));
      screen = await tm("capture-pane", "-p", "-e", "-t", pane, ...rangeFor(rows));
    } else {
      const out = await tm("display", "-p", "-t", pane, FMT, ";", "capture-pane", "-p", "-e", "-t", pane, ...rangeFor(knownRows));
      const nl = out.indexOf("\n");
      [cols, rows, cx, cy, cursor, dead] = parse(nl < 0 ? out : out.slice(0, nl));
      screen = nl < 0 ? "" : out.slice(nl + 1);
    }
    return { screen, cols, rows, cx, cy, cursor: back > 0 ? 0 : cursor, dead, back };
  }

  function sendHex(pane, str) {
    const hex = [...Buffer.from(str, "utf8")].map((b) => b.toString(16).padStart(2, "0"));
    if (hex.length) return tmuxNow("send-keys", "-t", pane, "-H", ...hex);
  }

  // Sichqoncha g'ildiragi: Claude kabi sichqonchani qabul qiladigan dasturlarga SGR hodisasini yuboramiz
  // (o'zi scroll qiladi); qabul qilmaydiganlar uchun tmux tarixidan ko'rsatamiz.
  async function scroll(pane, up, n, x, y, back) {
    const [mouse, hist] = (await tmuxNow("display", "-p", "-t", pane, "#{mouse_any_flag} #{history_size}")).trim().split(" ").map(Number);
    if (mouse === 1) {
      const ev = `\x1b[<${up ? 64 : 65};${Math.max(1, x)};${Math.max(1, y)}M`;
      await sendHex(pane, ev.repeat(Math.min(10, Math.max(1, n))));
      return 0;
    }
    return Math.max(0, Math.min(hist || 0, back + (up ? 1 : -1) * 3 * n));
  }

  // Ofis drawer'i ochilganda agent oynasini drawer o'lchamiga moslaymiz (Claude ekranni qayta chizadi),
  // yopilganda tmux'ning odatiy o'lchamiga (eng oxirgi ulangan terminal) qaytaramiz.
  async function fitWindow(pane, cols, rows, prev) {
    if (!(cols >= 40 && cols <= 400 && rows >= 10 && rows <= 200)) return prev;
    const query = async () => (await tmux("display", "-p", "-t", pane, "#{window_id} #{window_panes} #{window_width} #{window_height} #{session_name}")).trim().split(" ");
    let [win, panes, w, h, sess] = await query();
    if (win && panes !== "1" && (await tmux("show", "-v", "-t", sess, "@grid")).trim() === "1") {
      // tmux "hammasi" ko'rinishi (bir oynada bir necha pane) — har bir agentni o'z oynasiga qaytaramiz
      await run(runtime.commands.view, [sess], { unlimited: true });
      [win, panes, w, h] = await query();
    }
    if (!win || panes !== "1") return prev;
    // Asl o'lcham va window-size bir marta eslab qolinadi (drawer o'lchami o'zgarsa qayta yozilmaydi)
    const orig = prev && prev.win === win ? prev : {
      win, w, h, mode: (await tmux("show", "-wv", "-t", win, "window-size")).trim() || "latest",
    };
    await tmux("resize-window", "-t", win, "-x", String(cols), "-y", String(rows));
    return orig;
  }

  async function restoreWindow(orig) {
    if (!orig) return;
    // resize-window o'lchamni "manual" qilib qotiradi — avval asl o'lchamga qaytarib, keyin asl rejimni tiklaymiz
    await tmux("resize-window", "-t", orig.win, "-x", orig.w, "-y", orig.h);
    await tmux("set", "-w", "-t", orig.win, "window-size", orig.mode);
  }

  return { capture, sendHex, scroll, fitWindow, restoreWindow };
}

// send(obj) — klientga xabar. ops — tmux amallari (testda soxta)
function createMirror({ send, ops = createPaneOps(), now = Date.now, intervals = {} }) {
  const iv = { fast: FAST, active: ACTIVE, idle: IDLE, boost: BOOST_MS, change: CHANGE_MS, ...intervals };
  let watched = null;
  let lastScreen = "";
  let lastRows = 0;
  let back = 0;              // tarixda qancha qator yuqoriga siljigan (sichqonchasiz pane'lar)
  let fitted = null;         // drawer o'lchamiga moslangan oyna (yopilganda qaytariladi)
  let scrollChain = Promise.resolve(); // g'ildirak hodisalari ketma-ket (bir-birini bosib ketmasin)
  let paused = false;
  let closed = false;
  let timer = null;
  let busy = false;
  let dueAt = 0;
  let soon = null;           // capture davomida so'ralgan keyingi kechikish
  let boostUntil = 0;
  let changedAt = 0;
  let urgent = false;        // keyingi capture input/scroll dan keyin — navbatsiz

  const nextDelay = () => {
    const t = now();
    if (t < boostUntil) return iv.fast;
    if (t - changedAt < iv.change) return iv.active;
    return iv.idle;
  };

  async function pushScreen() {
    const pane = watched;
    if (!pane) return;
    const fast = urgent;
    urgent = false;
    const c = await ops.capture(pane, back, lastRows, fast);
    if (pane !== watched) return; // shu orada boshqa pane tanlangan
    if (!Number.isInteger(c.cols) || !Number.isInteger(c.rows)) return; // pane yopilgan
    lastRows = c.rows;
    const key = c.screen + c.cx + "," + c.cy + c.cols + "x" + c.rows;
    if (key === lastScreen) return;
    lastScreen = key;
    changedAt = now();
    send({ t: "screen", pane, ...c });
  }

  async function tick() {
    timer = null;
    if (!watched || paused || closed) return;
    busy = true;
    try { await pushScreen(); } catch {}
    busy = false;
    schedule(soon != null ? Math.min(soon, nextDelay()) : nextDelay());
  }

  function schedule(delay) {
    soon = null;
    if (!watched || paused || closed) return;
    clearTimeout(timer);
    dueAt = now() + delay;
    timer = setTimeout(() => { timer = null; tick(); }, delay);
  }

  // Tezroq capture so'rash (input/scroll/fit dan keyin). Throttle, debounce emas: kutilayotgan capture
  // so'ralgandan oldin bo'lsa taymer qayta boshlanmaydi (tez yozish/scroll'da ekran qotib qolmasin)
  function poke(delay) {
    if (busy) soon = soon == null ? delay : Math.min(soon, delay);
    else if (!(timer && dueAt <= now() + delay)) schedule(delay);
  }

  const boost = () => { boostUntil = now() + iv.boost; };

  async function watch(pane) {
    if (fitted && pane !== watched) {
      await ops.restoreWindow(fitted);
      fitted = null;
    }
    watched = pane || null;
    back = 0;
    lastScreen = "";
    lastRows = 0;
    clearTimeout(timer);
    timer = null;
    if (watched) {
      boost();
      poke(0);
    }
  }

  async function fit(pane, cols, rows) {
    if (!pane || pane !== watched) return;
    fitted = await ops.fitWindow(pane, cols, rows, fitted);
    boost();
    poke(120);
  }

  function scroll(pane, up, n, x, y) {
    if (!pane || pane !== watched) return scrollChain;
    scrollChain = scrollChain.then(async () => {
      if (pane !== watched) return;
      back = await ops.scroll(pane, up, n, x, y, back);
      urgent = true;
      boost();
      poke(40);
    }).catch(() => {});
    return scrollChain;
  }

  async function input(pane, data) {
    back = 0;
    if (pane && typeof data === "string") await ops.sendHex(pane, data);
    urgent = true;
    boost();
    poke(30);
  }

  function pause() {
    paused = true;
    clearTimeout(timer);
    timer = null;
  }

  function resume() {
    if (!paused) return;
    paused = false;
    if (watched) poke(0);
  }

  async function close() {
    closed = true;
    clearTimeout(timer);
    timer = null;
    watched = null;
    const f = fitted;
    fitted = null;
    await ops.restoreWindow(f);
  }

  return {
    watch, fit, scroll, input, pause, resume, close,
    get watched() { return watched; },
    get timerActive() { return timer != null; },
  };
}

module.exports = { createMirror, createPaneOps, FMT };
