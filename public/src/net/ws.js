// WebSocket: ulanish, backoff bilan qayta ulanish, turi bo'yicha dispatch, visibility.
import { mergeNotifs, negotiate, capsFrom, createProtocol } from "./protocol.js";
import { normalizeOffice, reuseStrings, targetOf } from "../core/store.js";

// Server hello'si shu muddatda kelmasa — v2 deb davom etamiz (klient osilib qolmasin)
export const HELLO_WAIT_MS = 2000;

/**
 * @param {{store, url?:string, WebSocketImpl?:any, doc?:Document, transformOffice?:(o:any)=>any, setTimer?:Function, clearTimer?:Function}} opts
 */
export function createWs({ store, url, WebSocketImpl = globalThis.WebSocket, doc = globalThis.document, transformOffice, setTimer = setTimeout, clearTimer = clearTimeout,
  statusUrl = null, fetchImpl = globalThis.fetch, initialOffice = null }) {
  const handlers = new Map();
  let sock = null, delay = 1500, timer = null, stopped = false;
  // Ruxsat rad etilishi (egasi tokeni/mehmon sessiyasi eskirgan): brauzer upgrade'dagi 403 ni ko'rsatmaydi (1006),
  // shuning uchun ketma-ket 2 ta onopen'siz yopilishdan keyin BIR MARTA GET /auth/status so'raladi.
  let failedOpens = 0, statusAsked = false;
  let pendingSess = null;   // so'ralgan ofis: kelguncha boshqa ofis holati store'ga yozilmaydi
  let visSent = null;       // oxirgi yuborilgan visibility (takrorlanmasin)
  // Ochilishda tanlanadigan ofis nomzodlari, ustuvorlik tartibida ([?office, prefs'dagi oxirgi ofis]).
  // Birinchi state'da server ro'yxatida bor BIRINCHI nomzod so'raladi; ro'yxatda yo'q nom hech qayerga ishlatilmaydi.
  let wantSess = [].concat(initialOffice || []).filter((x) => typeof x === "string" && x && x.length <= 200);
  const proto = createProtocol();          // kiruvchi → normalize, chiquvchi → wire (versiya faqat adapterda)
  let greeted = false;                     // shu ulanishda hello javobi yuborildimi
  let helloTimer = null;

  function send(obj) {
    if (sock && sock.readyState === 1) {
      sock.send(JSON.stringify(proto.wire(obj)));
      if (obj.t === "office") pendingSess = obj.sess || null;
      return true;
    }
    return false;
  }
  function sendVisibility(hidden) {
    if (store.get().proto < 2 || visSent === hidden) return;
    if (send({ t: "visibility", hidden })) visSent = hidden;
  }
  function on(type, cb) {
    if (!handlers.has(type)) handlers.set(type, new Set());
    handlers.get(type).add(cb);
    return () => handlers.get(type).delete(cb);
  }
  function fire(m) {
    const set = handlers.get(m.t);
    if (set) for (const cb of [...set]) { try { cb(m); } catch (err) { console.error(`ws "${m.t}":`, err); } }
  }

  function stopHelloTimer() {
    if (helloTimer) { clearTimer(helloTimer); helloTimer = null; }
  }
  // hello javobi, keyin qayta ulanish: avval ofis (server aks holda offices[0] ni beradi va begona id'ga watch'ni rad etadi),
  // keyin watch — kelishilgan versiya shaklida (wire). Har ulanishda bir marta.
  function greet(v) {
    greeted = true;
    stopHelloTimer();
    proto.setVersion(v);
    send({ t: "hello", v });
    if (v >= 2 && doc && doc.hidden) sendVisibility(true);
    const st = store.get();
    if (st.office) send({ t: "office", sess: st.office.sess });
    const target = targetOf(st.current);
    if (target && st.caps.includes("watch")) send({ t: "watch", ...target });
  }
  // server hello'si kelmadi — v2 deb hisoblaymiz (guest noma'lum: oldingi qiymat, boshida false)
  function helloTimeout() {
    helloTimer = null;
    if (greeted || !sock || sock.readyState !== 1) return;
    const guest = !!store.get().guest;
    store.set({ guest, proto: 2, caps: capsFrom({ guest }, 2) });
    greet(2);
  }

  // store'ga yoziladigan xabarlar
  function apply(m) {
    const s = store.get();
    switch (m.t) {
      case "hello": {
        // kech hello (timeout'dan keyin) yoki takror: versiya o'zgarmaydi (serverga allaqachon aytilgan), office/watch qayta ketmaydi
        const v = greeted ? proto.v : negotiate(m);
        store.set({ guest: !!m.guest, proto: v, caps: capsFrom(m, v) });
        if (!greeted) greet(v);
        break;
      }
      case "state": {
        const offices = m.offices || [];
        if (wantSess.length) {
          const w = wantSess.find((x) => offices.includes(x));
          wantSess = [];
          // server standart ofisni (offices[0]) berdi — u store'ga yozilmaydi, saqlangan ofis so'raladi
          if (w && (m.office ? m.office.sess : null) !== w && send({ t: "office", sess: w })) {
            store.set({ offices: reuseStrings(s.offices, offices) });
            break;
          }
        }
        if (pendingSess) {
          const sess = m.office ? m.office.sess : null;
          if (sess === pendingSess || !offices.includes(pendingSess)) pendingSess = null;
          else { store.set({ offices: reuseStrings(s.offices, offices) }); break; }   // eski ofis holati — o'tkazib yuboriladi
        }
        // mehmonga ulashish holati (faqat egasi klientiga keladi); mazmuni o'zgarmasa eski obyekt qoladi
        const gs = s.guest || !m.guestShare ? null : m.guestShare;
        if (JSON.stringify(gs) !== JSON.stringify(s.guestShare)) store.set({ guestShare: gs });
        const office = transformOffice && m.office ? transformOffice(m.office) : m.office;
        store.set({ offices: reuseStrings(s.offices, offices), office: normalizeOffice(s.office, office || null) });
        break;
      }
      case "notifs":
        store.set({ notifs: Array.isArray(m.items) ? m.items : [] });
        break;
      case "notif-add":
        store.set({ notifs: mergeNotifs(s.notifs, m.items) });
        break;
    }
  }

  function dispatch(raw) {
    let m;
    try { m = typeof raw === "string" ? JSON.parse(raw) : raw; } catch { return; }
    if (!m || typeof m.t !== "string") return;
    m = proto.normalize(m);
    apply(m);
    fire(m);
  }

  function connect() {
    if (stopped) return;
    timer = null;
    store.set({ conn: "connecting" });
    const ws = new WebSocketImpl(url);
    sock = ws;
    let opened = false;
    ws.onopen = () => {
      if (sock !== ws) return;
      opened = true;
      failedOpens = 0;
      statusAsked = false;
      delay = 1500;
      store.set({ conn: "open" });
      // server hello'si kelguncha v1. caps qayta ulanishda saqlanadi (o'sha principal; [] ga tushsa ochiq modal/panel yopilib ketardi),
      // birinchi ulanishda initialState'dagi [] — faqat o'qish
      store.set({ proto: 1 });
      visSent = null;
      pendingSess = null;
      proto.reset();
      greeted = false;
      // hello'ni server birinchi yuboradi (protocol-v3 §1): javob va office/watch — greet() da
      stopHelloTimer();
      helloTimer = setTimer(helloTimeout, HELLO_WAIT_MS);
    };
    ws.onmessage = (ev) => { if (sock === ws) dispatch(ev.data); };
    ws.onclose = () => {
      if (sock !== ws) return;
      sock = null;
      stopHelloTimer();
      store.set({ conn: "closed" });
      if (stopped) return;
      timer = setTimer(connect, delay);
      delay = Math.min(10000, Math.round(delay * 1.6));
      if (!opened && ++failedOpens >= 2 && !statusAsked && statusUrl && fetchImpl) checkAuth();
    };
    ws.onerror = () => {};
  }

  // ok:false → conn 'denied', qayta ulanish to'xtaydi (banner). ok:true → backoff davom etadi, qayta so'ralmaydi.
  // Server javob bermadi (o'chiq/qayta ishga tushyapti) → yana 2 ta muvaffaqiyatsiz ulanishdan keyin qayta so'raladi:
  // aks holda server token almashgan holda qaytsa klient bannersiz 403 aylanishida qolardi.
  async function checkAuth() {
    statusAsked = true;
    let st = null;
    try {
      const r = await fetchImpl(statusUrl, { cache: "no-store", credentials: "same-origin" });
      if (r.ok) st = await r.json();
      else if (r.status >= 500) throw new Error(String(r.status));
    } catch { failedOpens = 0; statusAsked = false; return; }
    if (!st || st.ok !== false || stopped) return;
    if (sock && sock.readyState === 1) return;   // shu orada ulanib bo'ldi
    stopped = true;
    if (timer) { clearTimer(timer); timer = null; }
    if (sock) { const s0 = sock; sock = null; s0.close(); }
    store.set({ conn: "denied", authMode: st.mode === "guest" ? "guest" : "owner" });
  }

  const onVis = () => sendVisibility(!!doc.hidden);
  if (doc && doc.addEventListener) doc.addEventListener("visibilitychange", onVis);

  return {
    connect, send, on, dispatch,
    facade: Object.freeze({ on }),   // UI uchun: faqat o'qish
    close() {
      stopped = true;
      if (timer) clearTimer(timer);
      stopHelloTimer();
      if (doc && doc.removeEventListener) doc.removeEventListener("visibilitychange", onVis);
      if (sock) sock.close();
    },
  };
}

export function defaultStatusUrl(loc = location) {
  return `${loc.pathname.replace(/[^/]*$/, "")}auth/status`;
}

export function defaultWsUrl(loc = location) {
  return `${loc.protocol === "https:" ? "wss" : "ws"}://${loc.host}${loc.pathname.replace(/[^/]*$/, "")}ws`;
}
