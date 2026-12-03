// WebSocket: ulanish, backoff bilan qayta ulanish, turi bo'yicha dispatch, visibility.
import { PROTOCOL_VERSION, mergeNotifs } from "./protocol.js";
import { normalizeOffice, reuseStrings } from "../core/store.js";

/**
 * @param {{store, url?:string, WebSocketImpl?:any, doc?:Document, transformOffice?:(o:any)=>any, setTimer?:Function, clearTimer?:Function}} opts
 */
export function createWs({ store, url, WebSocketImpl = globalThis.WebSocket, doc = globalThis.document, transformOffice, setTimer = setTimeout, clearTimer = clearTimeout }) {
  const handlers = new Map();
  let sock = null, delay = 1500, timer = null, stopped = false;

  function send(obj) {
    if (sock && sock.readyState === 1) { sock.send(JSON.stringify(obj)); return true; }
    return false;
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

  // store'ga yoziladigan xabarlar
  function apply(m) {
    const s = store.get();
    switch (m.t) {
      case "hello":
        store.set({ guest: !!m.guest, proto: m.v >= 2 ? 2 : 1 });
        if (m.v >= 2 && doc && doc.hidden) send({ t: "visibility", hidden: true });
        break;
      case "state": {
        const office = transformOffice && m.office ? transformOffice(m.office) : m.office;
        store.set({ offices: reuseStrings(s.offices, m.offices || []), office: normalizeOffice(s.office, office || null) });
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
    apply(m);
    fire(m);
  }

  function connect() {
    if (stopped) return;
    timer = null;
    store.set({ conn: "connecting" });
    const ws = new WebSocketImpl(url);
    sock = ws;
    ws.onopen = () => {
      if (sock !== ws) return;
      delay = 1500;
      store.set({ conn: "open" });
      store.set({ proto: 1 });   // server hello'si kelguncha v1 deb hisoblaymiz
      send({ t: "hello", v: PROTOCOL_VERSION });
      const cur = store.get().current;
      if (cur) send({ t: "watch", pane: cur.pane });
    };
    ws.onmessage = (ev) => { if (sock === ws) dispatch(ev.data); };
    ws.onclose = () => {
      if (sock !== ws) return;
      sock = null;
      store.set({ conn: "closed" });
      if (stopped) return;
      timer = setTimer(connect, delay);
      delay = Math.min(10000, Math.round(delay * 1.6));
    };
    ws.onerror = () => {};
  }

  const onVis = () => { if (store.get().proto >= 2) send({ t: "visibility", hidden: !!doc.hidden }); };
  if (doc && doc.addEventListener) doc.addEventListener("visibilitychange", onVis);

  return {
    connect, send, on, dispatch,
    facade: Object.freeze({ on }),   // UI uchun: faqat o'qish
    close() {
      stopped = true;
      if (timer) clearTimer(timer);
      if (doc && doc.removeEventListener) doc.removeEventListener("visibilitychange", onVis);
      if (sock) sock.close();
    },
  };
}

export function defaultWsUrl(loc = location) {
  return `${loc.protocol === "https:" ? "wss" : "ws"}://${loc.host}${loc.pathname.replace(/[^/]*$/, "")}ws`;
}
