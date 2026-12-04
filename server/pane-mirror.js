// Ekran ko'zgusi: tanlangan agent ekranini brauzerga ko'chiradi, klaviaturani qaytaradi (AgentRuntime terminal op'lari).
// Har klient uchun bitta. Interval moslashuvchan (setTimeout zanjiri, capture'lar ustma-ust tushmaydi):
// input/scroll/fit dan keyin 2 s — 100 ms, ekran oxirgi 3 s ichida o'zgargan — 250 ms, aks holda 1 s.
"use strict";

const FAST = 100, ACTIVE = 250, IDLE = 1000;
const BOOST_MS = 2000, CHANGE_MS = 3000;

// AgentRuntime terminal op'lari -> ko'zgu amallari (bir xil imzo; testda soxta ops beriladi)
function runtimeOps(runtime) {
  return {
    capture: (pane, back, knownRows, urgent) => runtime.call("capture", { pane, back, knownRows, urgent: !!urgent }),
    sendHex: (pane, data) => runtime.call("sendInput", { pane, data }),
    scroll: async (pane, up, n, x, y, back) => (await runtime.call("scroll", { pane, up, n, x, y, back })).back,
    fitWindow: async (pane, cols, rows, prev) => (await runtime.call("fit", { pane, cols, rows, prev: prev || null })).fitted,
    restoreWindow: async (fitted) => { if (fitted) await runtime.call("restore", { fitted }); },
  };
}

// send(obj) — klientga xabar. runtime — AgentRuntime; ops — ko'zgu amallari (standart: runtime'dan, testda soxta)
function createMirror({ send, runtime, ops = runtimeOps(runtime), now = Date.now, intervals = {} }) {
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

module.exports = { createMirror, runtimeOps };
