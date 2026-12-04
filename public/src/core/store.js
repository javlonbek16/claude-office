// Kichik store: get(), set(patch), subscribe(selector, cb, eq?). Kutubxonasiz.
// set() sayoz birlashtiradi; cb(next, prev) faqat selector natijasi o'zgarganda chaqiriladi.

/** Standart taqqoslash: Object.is, massivlar uchun sayoz. */
export function shallowEq(a, b) {
  if (Object.is(a, b)) return true;
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (!Object.is(a[i], b[i])) return false;
  return true;
}

export function createStore(initial) {
  let state = initial;
  const subs = new Set();
  return {
    get: () => state,
    set(patch) {
      let changed = false;
      for (const k of Object.keys(patch)) if (!Object.is(state[k], patch[k])) { changed = true; break; }
      if (!changed) return;
      state = { ...state, ...patch };
      for (const s of [...subs]) if (subs.has(s)) s.check();
    },
    subscribe(selector, cb, eq = shallowEq) {
      let prev = selector(state);
      const s = {
        check() {
          const next = selector(state);
          if (eq(prev, next)) return;
          const p = prev;
          prev = next;
          try { cb(next, p); } catch (err) { console.error("store subscriber:", err); }
        },
      };
      subs.add(s);
      return () => subs.delete(s);
    },
  };
}

export function initialState(prefs) {
  return {
    conn: "connecting",
    authMode: null,   // conn === "denied" bo'lsa: "owner" | "guest" (banner matni uchun)
    proto: 1,
    guest: false,
    caps: [],         // protocol-v3 §4: server hello'sidan (v2 da guest bo'yicha); hello'gacha bo'sh — faqat o'qish
    offices: [],
    office: null,
    current: null,
    notifs: [],
    readIds: prefs ? prefs.readIds() : new Set(),
    permPending: {},
    guestShare: null,   // {enabled, offices, showBranch} | null — faqat egasi klientida (arch §3.6.2)
    ui: {
      quality: prefs ? prefs.quality() : "med",
      sheetMax: false,
      sceneState: "loading",   // 'loading' | 'ready' | 'error' | 'off' (sahnasiz davom etish)
      notifOpen: false,
      modal: null,
      ...(prefs ? prefs.ui() : { sheetSnap: 64, railCollapsed: false, timeOfDay: "auto" }),
    },
  };
}

// ---------- normalizatsiya: mazmuni o'zgarmagan obyekt eski nusxa bo'lib qoladi ----------

const same = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b);

/** Ro'yxat: har element kalit bo'yicha eski nusxa bilan solishtiriladi; hammasi bir xil bo'lsa eski massiv qaytadi. */
export function reuseList(prev, next, keyOf) {
  if (!Array.isArray(next)) return next;
  const old = new Map();
  if (Array.isArray(prev)) for (const x of prev) old.set(keyOf(x), x);
  let all = Array.isArray(prev) && prev.length === next.length;
  const out = next.map((x, i) => {
    const p = old.get(keyOf(x));
    const v = p !== undefined && same(p, x) ? p : x;
    if (all && prev[i] !== v) all = false;
    return v;
  });
  return all ? prev : out;
}

/** Office: agents (role bo'yicha) va services (name bo'yicha) normalizatsiya qilinadi. */
export function normalizeOffice(prev, next) {
  if (!next || !prev || prev.sess !== next.sess) {
    if (!next) return next;
    return { ...next, agents: next.agents || [], services: next.services || [] };
  }
  const agents = reuseList(prev.agents, next.agents || [], (a) => a.role);
  const services = reuseList(prev.services, next.services || [], (s) => s.name);
  let changed = agents !== prev.agents || services !== prev.services;
  const keys = new Set([...Object.keys(prev), ...Object.keys(next)]);
  for (const k of keys) {
    if (k === "agents" || k === "services") continue;
    if (!same(prev[k], next[k])) { changed = true; break; }
  }
  return changed ? { ...next, agents, services } : prev;
}

export function reuseStrings(prev, next) {
  return shallowEq(prev, next) ? prev : next;
}

// ---------- caps va nishon (protocol-v3 §4, §5) ----------

/** Amal ruxsati: faqat store.caps ga qaraladi (himoya serverda, bu UI uchun ishora). */
export const can = (s, cap) => !!s && Array.isArray(s.caps) && s.caps.includes(cap);

/** current → simga ketadigan nishon {agentId} | {serviceId}; bo'sh id (v2 mehmon) yuborilmaydi → null. */
export function targetOf(cur) {
  if (!cur) return null;
  if (cur.kind === "agent") return cur.agentId ? { agentId: cur.agentId } : null;
  return cur.serviceId ? { serviceId: cur.serviceId } : null;
}

/** Kadr (screen) joriy nishonga tegishlimi: tur va bo'sh bo'lmagan id bo'yicha. */
export function isTarget(cur, m) {
  const t = targetOf(cur);
  if (!t || !m) return false;
  return t.agentId ? m.agentId === t.agentId : m.serviceId === t.serviceId;
}

// ---------- selektorlar ----------
export const selAgent = (role) => (s) => (s.office ? s.office.agents.find((a) => a.role === role) : undefined);
export const selCurrentAgent = (s) => (s.current && s.current.kind === "agent" && s.office ? s.office.agents.find((a) => a.role === s.current.role) : undefined);
export const selCurrentService = (s) => (s.current && s.current.kind === "service" && s.office ? s.office.services.find((x) => x.name === s.current.name) : undefined);
export const selUnread = (s) => s.notifs.reduce((n, x) => n + (s.readIds.has(x.id) ? 0 : 1), 0);
export const selWaiting = (s) => (s.office ? s.office.agents.filter((a) => a.state === "waiting") : []);
