// Bildirishnoma sozlamalari (notifications-spec §4, §6): sukut muddati, "Tugatganda ham signal", brauzer bildirishnomalari.
// Bitta localStorage kaliti "co.notify.v1" = { quietUntil /* ms, 0 — sukut yo'q */, doneSound, os }.
// Boshqa tab o'zgartirsa ("storage" hodisasi) — tinglovchilar qayta chaqiriladi. Integratsiyada core/prefs.js ga ko'chishi mumkin.
// Soat: devClock (faqat harness uchun soxta siljish; ishlab chiqarishda offset 0).

const KEY = "co.notify.v1";
const DEF = { quietUntil: 0, doneSound: false, os: false };

/** Soxta soat (harness): now() = Date.now() + offset; advance() tinglovchilarni darhol uyg'otadi. */
export const devClock = {
  offset: 0,
  now() { return Date.now() + this.offset; },
  listeners: new Set(),
  advance(delta) { this.offset += delta; for (const fn of [...this.listeners]) fn(); },
};

function read() {
  try {
    const v = JSON.parse(localStorage.getItem(KEY));
    if (!v || typeof v !== "object") return { ...DEF };
    return {
      quietUntil: Number(v.quietUntil) > 0 ? Number(v.quietUntil) : 0,
      doneSound: v.doneSound === true,
      os: v.os === true,
    };
  } catch { return { ...DEF }; }
}

let cur = read();
const subs = new Set();
const emit = () => { for (const fn of [...subs]) fn(cur); };

if (typeof window !== "undefined") {
  window.addEventListener("storage", (e) => {
    if (e.key !== KEY && e.key !== null) return;
    cur = read();
    emit();
  });
}

export const notifyPrefs = {
  get: () => cur,
  /** Sukut hozir yoqilganmi (muddati o'tgan bo'lsa — yo'q; tozalash tickQuiet ishi). */
  quiet: () => cur.quietUntil > devClock.now(),
  set(patch) {
    cur = { ...cur, ...patch };
    try { localStorage.setItem(KEY, JSON.stringify(cur)); } catch { /* saqlanmadi — shu sessiyada ishlaydi */ }
    emit();
  },
  subscribe(fn) { subs.add(fn); return () => subs.delete(fn); },
};

/** "Bugun oxirigacha" — mahalliy 23:59:59. */
export function endOfToday(now = devClock.now()) {
  const d = new Date(now);
  d.setHours(23, 59, 59, 0);
  return d.getTime();
}
