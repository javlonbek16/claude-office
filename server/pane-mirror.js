// Ekran ko'zgusi: tanlangan agent ekranini brauzerga ko'chiradi, klaviaturani qaytaradi (AgentRuntime terminal op'lari).
// Har klient uchun bitta. Agent/servis — ichki id (target) va uning ofisi bilan; pane'ni runtime o'zi topadi
// (xodim qayta ishga tushsa id o'zgarmaydi, ko'zgu uzilmaydi). Kadr: {t:"screen", target, ...} — wire shakliga ws.js
// chekkasi (server/protocol/v2.js) aylantiradi. Interval moslashuvchan (setTimeout zanjiri, capture'lar ustma-ust tushmaydi):
// input/scroll/fit dan keyin 2 s — 100 ms, ekran oxirgi 3 s ichida o'zgargan — 250 ms, aks holda 1 s.
"use strict";

const FAST = 100, ACTIVE = 250, IDLE = 1000;
const BOOST_MS = 2000, CHANGE_MS = 3000;

// AgentRuntime terminal op'lari -> ko'zgu amallari (testda soxta ops beriladi). Oxirgi argument — id egasi ofis
// (runtime egalikni tekshiradi)
function runtimeOps(runtime) {
  return {
    capture: (id, back, knownRows, urgent, office) => runtime.call("capture", { office, id, back, knownRows, urgent: !!urgent }),
    sendHex: (id, data, office) => runtime.call("sendInput", { office, id, data }),
    scroll: async (id, up, n, x, y, back, office) => (await runtime.call("scroll", { office, id, up, n, x, y, back })).back,
    fitWindow: async (id, cols, rows, prev, office) => (await runtime.call("fit", { office, id, cols, rows, prev: prev || null })).fitted,
    restoreWindow: async (fitted) => { if (fitted) await runtime.call("restore", { fitted }); },
  };
}

// send(obj) — klientga xabar. runtime — AgentRuntime; ops — ko'zgu amallari (standart: runtime'dan, testda soxta)
function createMirror({ send, runtime, ops = runtimeOps(runtime), now = Date.now, intervals = {} }) {
  const iv = { fast: FAST, active: ACTIVE, idle: IDLE, boost: BOOST_MS, change: CHANGE_MS, ...intervals };
  let watched = null;         // kuzatilayotgan agent/servis id'si
  let watchedOffice = null;   // uning ofisi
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
    const target = watched;
    if (!target) return;
    const fast = urgent;
    urgent = false;
    const c = await ops.capture(target, back, lastRows, fast, watchedOffice);
    if (target !== watched) return; // shu orada boshqa agent tanlangan
    if (!Number.isInteger(c.cols) || !Number.isInteger(c.rows)) return; // pane yopilgan
    lastRows = c.rows;
    const key = c.screen + c.cx + "," + c.cy + c.cols + "x" + c.rows;
    if (key === lastScreen) return;
    lastScreen = key;
    changedAt = now();
    send({ t: "screen", target, ...c });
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

  async function watch(target, office = null) {
    if (fitted && target !== watched) {
      await ops.restoreWindow(fitted);
      fitted = null;
    }
    watched = target || null;
    watchedOffice = watched ? office : null;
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

  async function fit(target, cols, rows) {
    if (!target || target !== watched) return;
    fitted = await ops.fitWindow(target, cols, rows, fitted, watchedOffice);
    boost();
    poke(120);
  }

  function scroll(target, up, n, x, y) {
    if (!target || target !== watched) return scrollChain;
    scrollChain = scrollChain.then(async () => {
      if (target !== watched) return;
      back = await ops.scroll(target, up, n, x, y, back, watchedOffice);
      urgent = true;
      boost();
      poke(40);
    }).catch(() => {});
    return scrollChain;
  }

  async function input(target, data, office = watchedOffice) {
    back = 0;
    if (target && typeof data === "string") await ops.sendHex(target, data, office);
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
    watchedOffice = null;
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
