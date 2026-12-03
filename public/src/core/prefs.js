// localStorage o'qish/yozish. Mavjud kalit nomlari foydalanuvchida saqlangani uchun o'zgarmaydi.
const K = {
  history: "claude-office-task-history",
  read: "claude-office-notif-read",
  ao: "claude-office-ao",            // eski: "0" → quality 'med'
  quality: "claude-office-quality",
  ui: "claude-office-ui",            // 3-bosqich: sheetSnap, railCollapsed, timeOfDay
  office: "claude-office-last-office",   // oxirgi tanlangan ofis (tmux sessiya nomi)
  view: "claude-office-view",        // eski 2D/3D kaliti — o'chiriladi
};
const QUALITIES = ["low", "med", "high"];

export function createPrefs(storage = globalThis.localStorage) {
  const get = (k) => { try { return storage.getItem(k); } catch { return null; } };
  const put = (k, v) => { try { storage.setItem(k, v); } catch {} };
  const json = (k, def) => { try { const v = JSON.parse(get(k)); return v == null ? def : v; } catch { return def; } };
  try { storage.removeItem(K.view); } catch {}

  return {
    taskHistory: () => { const v = json(K.history, []); return Array.isArray(v) ? v : []; },
    saveTaskHistory: (list) => put(K.history, JSON.stringify(list.slice(-100))),
    readIds: () => { const v = json(K.read, []); return new Set(Array.isArray(v) ? v : []); },
    saveReadIds: (set) => put(K.read, JSON.stringify([...set].slice(-500))),
    quality() {
      const q = get(K.quality);
      if (QUALITIES.includes(q)) return q;
      return "med";   // standart; eski "claude-office-ao" = "0" ham 'med' degani (GTAO yo'q)
    },
    hasQuality: () => QUALITIES.includes(get(K.quality)),   // foydalanuvchi o'zi tanlaganmi
    saveQuality: (q) => QUALITIES.includes(q) && put(K.quality, q),
    ui() {
      const v = json(K.ui, {});
      const out = { sheetSnap: 64, railCollapsed: false, timeOfDay: "auto" };
      if ([40, 64, 92].includes(v.sheetSnap)) out.sheetSnap = v.sheetSnap;
      if (typeof v.railCollapsed === "boolean") out.railCollapsed = v.railCollapsed;
      if (["auto", "day", "night"].includes(v.timeOfDay)) out.timeOfDay = v.timeOfDay;
      return out;
    },
    lastOffice: () => { const v = get(K.office); return v && v.length <= 200 ? v : null; },
    saveLastOffice: (sess) => sess && put(K.office, String(sess)),
    saveUi: (ui) => put(K.ui, JSON.stringify({ sheetSnap: ui.sheetSnap, railCollapsed: ui.railCollapsed, timeOfDay: ui.timeOfDay })),
  };
}
export const PREF_KEYS = K;
