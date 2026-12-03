// Harness uchun soxta WS: on(type, cb) / send(msg) (jurnalga yozadi; respond() bo'lsa `delay` dan keyin javob) / emit(type, msg) (serverni taqlid qilish).
// Komponentlarga faqat `facade` ({ on }) beriladi — store-api.md §1.
export function createMockWs(log = () => {}) {
  const map = new Map();
  const responders = new Map();   // type -> fn(msg): soxta server javobi (harness belgilaydi)
  const ws = {
    on(type, cb) {
      if (!map.has(type)) map.set(type, new Set());
      map.get(type).add(cb);
      return () => map.get(type).delete(cb);
    },
    send(msg) {
      log("ws→", msg);
      const r = responders.get(msg && msg.t);
      if (r) setTimeout(() => r(msg), ws.delay);
      return true;
    },
    /** Server javobini taqlid qilish: respond("convos", (msg) => ws.emit("convos", {...})). */
    respond(type, fn) { responders.set(type, fn); },
    delay: 700,
    emit(type, msg) {
      log("ws←", { t: type, ...msg });
      for (const cb of [...(map.get(type) || [])]) {
        try { cb({ t: type, ...msg }); } catch (err) { console.error(`ws "${type}":`, err); }
      }
    },
  };
  ws.facade = { on: ws.on };
  return ws;
}
