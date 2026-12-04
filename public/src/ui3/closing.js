// Ofis yopilish holati (design/close-office.md §3) — store'ga yozilmaydi, ui3 komponentlari shu yerdan o'qiydi:
// topbar (tab spinneri), sheet (composer), permit (tugmalar), closeoffice (modal, "yopildi" toast'i).
// Manba: server ws 'office-closing' {office, state: closing|closed|error, err?} (shu ofisni ko'rayotgan barcha egasi
// klientlariga) + so'rovchi klientning lokal 'pending' holati (closeoffice.js: yuborgandan 'closing' kelguncha).
// Holat: sess → 'pending' | 'closing' | 'closed'. 'error' — holat o'chadi. Ofis ro'yxatdan chiqsa — o'chadi.
// Bitta ws facade uchun bitta nusxa (WeakMap) — main.js/harness'ga o'zgarish kerak emas.

const trackers = new WeakMap();

/** @returns {{state(sess):string|null, isClosing(sess):boolean, set(sess, state, msg?):void, subscribe(cb(sess, state, msg)):Function}} */
export function closingTracker(ws, store) {
  if (!ws || typeof ws.on !== "function" || !store) return NONE;   // ws'siz kontekst (masalan permit harness'i)
  let t = trackers.get(ws);
  if (!t) { t = create(ws, store); trackers.set(ws, t); }
  return t;
}

const NONE = Object.freeze({ state: () => null, isClosing: () => false, set() {}, subscribe: () => () => {} });

function create(ws, store) {
  const map = new Map();
  const subs = new Set();

  function set(sess, state, msg) {
    if (!sess) return;
    const prev = map.get(sess) || null;
    const next = state || null;
    if (next) map.set(sess, next); else map.delete(sess);
    if (prev === next && !msg) return;
    for (const cb of [...subs]) { try { cb(sess, next, msg || null); } catch (err) { console.error("closing:", err); } }
  }

  ws.on("office-closing", (m) => {
    if (!m || typeof m.office !== "string" || !m.office) return;
    if (m.state === "closing" || m.state === "closed") set(m.office, m.state, m);
    else if (m.state === "error") set(m.office, null, m);
  });
  // ofis ro'yxatdan chiqdi — yopilish tugadi (tab yo'qoladi)
  store.subscribe((s) => s.offices, (offices) => {
    const list = offices || [];
    for (const sess of [...map.keys()]) if (!list.includes(sess)) set(sess, null);
  });
  // qayta ulanish: server holati noma'lum — 'closing'/'closed' tozalanadi (kerak bo'lsa server qayta yuboradi);
  // lokal 'pending' ni closeoffice.js o'zi boshqaradi (aloqa uzilsa — modal ichida xato)
  store.subscribe((s) => s.conn, (c) => {
    if (c !== "open") return;
    for (const [sess, st] of [...map]) if (st !== "pending") set(sess, null);
  });

  return {
    state: (sess) => (sess && map.get(sess)) || null,
    isClosing: (sess) => !!sess && map.has(sess),
    set,
    subscribe(cb) { subs.add(cb); return () => subs.delete(cb); },
  };
}
