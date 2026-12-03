// Harness uchun soxta WS: on(type, cb) / send(msg) (faqat jurnalga yozadi) / emit(type, msg) (serverni taqlid qilish).
// Komponentlarga faqat `facade` ({ on }) beriladi — store-api.md §1.
export function createMockWs(log = () => {}) {
  const map = new Map();
  const ws = {
    on(type, cb) {
      if (!map.has(type)) map.set(type, new Set());
      map.get(type).add(cb);
      return () => map.get(type).delete(cb);
    },
    send(msg) {
      log("ws→", msg);
      return true;
    },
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
