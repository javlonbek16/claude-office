// Eski 3D sahna (office3d.js) → createScene kontrakti (docs/architecture.md §3.4).
import { createOffice3D, webglOk } from "./office3d.js";

/** @returns {import('../index.js').Scene} */
export function createLegacyScene(container, opts = {}) {
  const listeners = new Map();
  const emit = (name, payload) => {
    const set = listeners.get(name);
    if (set) for (const cb of [...set]) { try { cb(payload); } catch (err) { console.error(`scene "${name}":`, err); } }
  };
  const on = (name, cb) => {
    if (!listeners.has(name)) listeners.set(name, new Set());
    listeners.get(name).add(cb);
    return () => listeners.get(name).delete(cb);
  };

  let core = null;
  if (webglOk()) {
    try {
      core = createOffice3D(container, { ...opts, emit });
    } catch (err) {
      console.error("3D ofis ishga tushmadi:", err);
      queueMicrotask(() => emit("error", { stage: "init", err }));
    }
  } else {
    queueMicrotask(() => emit("error", { stage: "webgl", err: new Error("WebGL yo'q") }));
  }

  let last = null;
  let insets = { top: 0, left: 0, right: 0, bottom: 0 };
  const noop = () => {};
  const sameList = (a, b) => a === b || (a && b && a.length === b.length && a.every((x, i) => x === b[i]));

  return {
    setOffice(snap) {
      if (!core) return;
      // bir xil snapshot — 0 ish (agent/servis obyektlari UI tomonida memo qilingan)
      if (snap === last) return;
      if (snap && last && snap.sess === last.sess && snap.repo === last.repo && sameList(snap.agents, last.agents) && sameList(snap.services, last.services)) { last = snap; return; }
      last = snap;
      core.update(snap);
    },
    focus(target) {
      if (!core) return;
      core.focus(!target ? null : target.kind === "rack" ? "rack" : target.role);
    },
    setHighlight(target) { if (core) core.setHighlight(target && target.kind === "agent" ? target.role : null); },
    setViewportInsets(v) { insets = { ...insets, ...v }; },   // eski sahnada kadr markazi o'zgarmaydi
    resize() { if (core) core.resize(); },
    setQuality(level) { if (core) core.setQuality(level); },
    setTimeOfDay(mode) { if (core) core.setTimeOfDay(mode); },
    invalidate() { if (core) core.invalidate(); },
    attachLabel(key, el, o) { if (core) core.attachLabel(key, el, o); },
    detachLabel(key) { if (core) core.detachLabel(key); },
    projectToScreen(key) { return core ? core.projectToScreen(key) : null; },
    cameraCommand: (action, arg) => (core ? core.cameraCommand(action, arg) : noop()),
    on,
    stats() { return core ? core.stats() : { fps: 0, calls: 0, tris: 0, frameMs: 0, mode: "idle" }; },
    dispose() { if (core) core.dispose(); core = null; listeners.clear(); },
    get debug() { return core ? core.debug : null; },
    get insets() { return insets; },
  };
}
