// ui3/closing.js: ws 'office-closing' + lokal pending → holat; ofis ro'yxatdan chiqsa / qayta ulanishda tozalanadi.
import { test } from "node:test";
import assert from "node:assert/strict";
import { closingTracker } from "../../public/src/ui3/closing.js";
import { createStore, initialState } from "../../public/src/core/store.js";

function setup() {
  const handlers = new Map();
  const ws = {
    on: (t, cb) => { handlers.set(t, cb); return () => handlers.delete(t); },
    emit: (m) => { const cb = handlers.get(m.t); if (cb) cb(m); },
  };
  const store = createStore({ ...initialState(), conn: "open", offices: ["cp-a", "cp-b"] });
  const tr = closingTracker(ws, store);
  const events = [];
  tr.subscribe((sess, state, msg) => events.push([sess, state, msg ? msg.state : null]));
  return { ws, store, tr, events };
}

test("closingTracker: bitta ws uchun bitta nusxa; ws'siz — no-op", () => {
  const { ws, store, tr } = setup();
  assert.equal(closingTracker(ws, store), tr);
  const none = closingTracker(undefined, store);
  none.set("cp-a", "pending");
  assert.equal(none.isClosing("cp-a"), false);
});

test("closingTracker: pending → closing → closed → ro'yxatdan chiqdi", () => {
  const { ws, store, tr, events } = setup();
  tr.set("cp-a", "pending");
  assert.equal(tr.state("cp-a"), "pending");
  ws.emit({ t: "office-closing", office: "cp-a", state: "closing" });
  ws.emit({ t: "office-closing", office: "cp-a", state: "closed" });
  assert.equal(tr.state("cp-a"), "closed");
  assert.equal(tr.isClosing("cp-b"), false);
  store.set({ offices: ["cp-b"] });
  assert.equal(tr.isClosing("cp-a"), false);
  assert.deepEqual(events, [["cp-a", "pending", null], ["cp-a", "closing", "closing"], ["cp-a", "closed", "closed"], ["cp-a", null, null]]);
});

test("closingTracker: error — holat o'chadi; qayta ulanishda faqat pending qoladi", () => {
  const { ws, store, tr } = setup();
  ws.emit({ t: "office-closing", office: "cp-a", state: "closing" });
  ws.emit({ t: "office-closing", office: "cp-a", state: "error", err: "failed" });
  assert.equal(tr.state("cp-a"), null);
  ws.emit({ t: "office-closing", office: "cp-a", state: "closing" });
  tr.set("cp-b", "pending");
  store.set({ conn: "closed" });
  store.set({ conn: "open" });
  assert.equal(tr.state("cp-a"), null);
  assert.equal(tr.state("cp-b"), "pending");
  ws.emit({ t: "office-closing", office: "", state: "closing" });
  ws.emit({ t: "office-closing", office: "cp-a", state: "weird" });
  assert.equal(tr.isClosing("cp-a"), false);
});
