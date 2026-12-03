// Copy of stage2 core/bus.js @62ba2cb for the harness (ui-dev.html). Do not edit here — real file: public/src/core/bus.js.
// Hodisalar shinasi: UI ↔ UI va sahna → UI xabarlari (store'ga tegmaydi).
// Hodisalar: select, hover, toast, rack-menu, scene-view, scene-activity (docs/tasks/store-api.md §4).
export function createBus() {
  const map = new Map();
  return {
    on(name, cb) {
      if (!map.has(name)) map.set(name, new Set());
      map.get(name).add(cb);
      return () => map.get(name).delete(cb);
    },
    emit(name, payload) {
      const set = map.get(name);
      if (!set) return;
      for (const cb of [...set]) {
        try { cb(payload); } catch (err) { console.error(`bus "${name}":`, err); }
      }
    },
  };
}
