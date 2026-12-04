// Yangi bildirishnomalarga javob (notifications-spec §2, §3, §5, §6): toast, signal, takroriy eslatma, brauzer bildirishnomasi.
// Popover/tarix — notify.js. Bu modul store'ga yozmaydi: toast — actions.toast / bus 'toast-dismiss', ochish — actions.*.
// - ruxsat (istalgan ofis): warn toast + "perm" signal; xodim javob olsa yoki sheet'i ochilsa toast yopiladi.
// - xato (istalgan ofis): error toast + "error" signal.
// - tugatdi: faqat joriy ofis — info toast; 10 s ichida 2+ xodim → bitta guruh toast; signal faqat sozlamada yoqilgan bo'lsa.
// - bir xodim/servis — bitta toast (key = "office:role"), yangisi eskisini almashtiradi.
// - sukut: toast, signal va OS bildirishnomasi yo'q (bell soni, banner, tab nuqtasi ishlayveradi). Mehmon: hech narsa.
// - eslatma: joriy ofisdagi waiting xodim — 2, 5, 15, 25 daqiqada. Boshlanishi: permission.since (ms, server bersa),
//   bo'lmasa — sahifa/ofis ochilganda allaqachon kutayotgan bo'lsa oxirgi ruxsat notif.ts, aks holda birinchi ko'rilgan payt.
// Server'ning ixtiyoriy maydonlari: notif.office (= sess), notif.service (to'xtagan servis), notif.key ("office:role|service:kind").
// Toast kaliti = key'ning ":kind" siz qismi ("office:role" / "office:service"; key yo'q bo'lsa sess/role/service dan) —
// bir xodimdan yangi hodisa (istalgan turdagi) eskisini almashtiradi.
import { S, SN } from "./strings.js";
import { officeName } from "./util.js";
import { playSound, isSoundLeader } from "./notify-sound.js";
import { notifyPrefs, devClock } from "./notify-prefs.js";

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const GROUP_WINDOW = 10 * SECOND;
const REMIND_AT = [2, 5, 15, 25];     // daqiqa
const DISMISS_GRACE = 10 * SECOND;    // notif state'dan oldin kelsa — shuncha kutib, keyin yopiladi
const TRACK_MAX = 2 * MINUTE;         // ruxsat toast'i shuncha vaqt kuzatiladi (toast muddati 12 s, hover bilan uzayadi)
const TICK = 5 * SECOND;

export const isPerm = (n) => !!n.warn || n.kind === "permission";
export const isError = (n) => n.kind === "error";
const sessOf = (n) => n.sess || n.office || "";

/** Daqiqa → "7m" / "1h 5m". */
export function fmtWait(ms) {
  const m = Math.max(0, Math.floor(ms / MINUTE));
  if (m < 60) return `${m}m`;
  return `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ""}`;
}

/**
 * @param ctx { store, bus, ws, actions }
 * @param opts { openDone() } — guruh toast bosilganda popover "Tugatdi" filtri bilan ochiladi
 */
export function mountAlerts({ store, bus, ws, actions }, { openDone } = {}) {
  const offs = [];
  const muted = () => notifyPrefs.quiet();
  const guest = () => !!store.get().guest;

  // ---------- kalitlar ----------
  const office = () => store.get().office;
  function agentOf(sess, agentId, role) {
    const o = office();
    if (!o || o.sess !== sess) return null;
    return o.agents.find((a) => agentId && a.agentId === agentId) || o.agents.find((a) => role && a.role === role) || null;
  }
  // eski yozuvlar (sess yo'q, key "::done") — kalit id bo'yicha, bir-biriga birlashmaydi
  function keyOf(n) {
    const parts = n.key ? String(n.key).split(":") : [];
    const kOffice = parts[0] || "";
    const kWho = parts.slice(1, -1).join(":");
    if (parts.length >= 3 && kOffice && kWho) return `${kOffice}:${kWho}`;
    const sess = sessOf(n);
    const who = n.service || (agentOf(sess, n.agentId, n.role) || {}).role || n.role || "";
    return sess && who ? `${sess}:${who}` : `id:${n.id}`;
  }
  const agentKey = (sess, role) => `${sess}:${role}`;
  // bosish: to'xtagan servis joriy ofisda — servis sheet'i, aks holda openNotif (ofis almashtirib xodimni ochadi)
  function opener(n) {
    return () => {
      const o = office();
      if (n.service && o && o.sess === sessOf(n)) { actions.markRead([n.id]); actions.openService(n.service); }
      else actions.openNotif(n);
    };
  }
  const dismiss = (key) => bus.emit("toast-dismiss", { key });

  // ---------- brauzer bildirishnomasi (faqat tab yashirin, sozlama yoqilgan, ruxsat berilgan) ----------
  function osNotify(n, title) {
    if (!notifyPrefs.get().os || !document.hidden || typeof Notification === "undefined") return;
    if (Notification.permission !== "granted" || !isSoundLeader()) return;
    try {
      const x = new Notification(title, { tag: n.id, body: S.brand });
      const go = opener(n);
      x.onclick = () => { window.focus(); go(); x.close(); };
    } catch { /* qo'llab-quvvatlanmaydi */ }
  }

  // ---------- ruxsat toast'lari: javob olinganda yopish ----------
  const permToasts = new Map();   // key -> { at, sawWaiting }
  const waitingNow = (key) => {
    const o = office();
    return !!o && o.agents.some((a) => agentKey(o.sess, a.role) === key && a.state === "waiting");
  };
  function sweepPermToasts() {
    const o = office();
    const now = Date.now();
    for (const [key, r] of permToasts) {
      if (now - r.at > TRACK_MAX) { permToasts.delete(key); continue; }
      if (!o || !key.startsWith(`${o.sess}:`)) continue;   // boshqa ofis — holatini bilmaymiz
      if (waitingNow(key)) { r.sawWaiting = true; continue; }
      if (r.sawWaiting || now - r.at > DISMISS_GRACE) { dismiss(key); permToasts.delete(key); }
    }
  }

  // ---------- hodisalar ----------
  let burst = [];        // joriy ofisdagi "tugatdi": { at, key, sess }
  let lastDoneSound = 0;

  function onPerm(n) {
    const key = keyOf(n);
    actions.toast(n.msg || "", {
      warn: true, state: "waiting", key, meta: `${officeName(sessOf(n))} · ${S.notif.now}`,
      onClick: opener(n),
    });
    permToasts.set(key, { at: Date.now(), sawWaiting: waitingNow(key) });
    playSound("perm");
    osNotify(n, SN.osPerm(n.role || "", officeName(sessOf(n))));
  }

  function onError(n) {
    actions.toast(n.msg || "", {
      state: "error", key: keyOf(n), meta: `${officeName(sessOf(n))} · ${S.notif.now}`,
      onClick: opener(n),
    });
    playSound("error");
    osNotify(n, SN.osError(n.msg || "", officeName(sessOf(n))));
  }

  function onDone(n) {
    const now = Date.now();
    const key = keyOf(n);
    const sess = sessOf(n);
    burst = burst.filter((b) => now - b.at < GROUP_WINDOW && b.sess === sess);
    burst.push({ at: now, key, sess });
    const keys = [...new Set(burst.map((b) => b.key))];
    if (keys.length < 2) {
      actions.toast(n.msg || "", {
        state: "idle", key, meta: `${officeName(sessOf(n))} · ${S.notif.now}`,
        onClick: opener(n),
      });
    } else {
      for (const k of keys) dismiss(k);
      actions.toast(SN.doneGroup(keys.length), {
        state: "idle", key: "done-group", meta: `${officeName(sessOf(n))} · ${S.notif.now}`,
        onClick: () => { if (openDone) openDone(); },
      });
    }
    if (notifyPrefs.get().doneSound && now - lastDoneSound >= GROUP_WINDOW) {
      lastDoneSound = now;
      playSound("done");
    }
  }

  const seen = new Set();
  function gotNew(items, initial) {
    for (const n of items || []) {
      if (!n || seen.has(n.id)) continue;
      seen.add(n.id);
      if (initial || guest() || muted()) continue;
      const o = office();
      if (isPerm(n)) onPerm(n);
      else if (isError(n)) onError(n);
      else if (o && sessOf(n) === o.sess) onDone(n);
      // boshqa ofisdagi "tugatdi" — faqat bell soni (store orqali)
    }
    syncEpisodes();
  }
  for (const n of store.get().notifs) if (n) seen.add(n.id);   // sahifa ochilgandagi tarix — toast yo'q
  offs.push(ws.on("notifs", (m) => gotNew(m.items, m.initial)));
  offs.push(ws.on("notif-add", (m) => gotNew(m.items, false)));

  // ---------- takroriy eslatma (§5) ----------
  const episodes = new Map();   // key -> { ep, start, next, role, toasted }
  let observed = new Set();     // joriy ofisda ko'rilgan xodimlar (birinchi ko'rish ≠ holat o'zgarishi)
  let lastSess = null;

  function lastPermTs(sess, a) {
    let ts = 0;
    for (const n of store.get().notifs) {
      if (n && sessOf(n) === sess && isPerm(n) && ((a.agentId && n.agentId === a.agentId) || n.role === a.role)) ts = Math.max(ts, (n.ts || 0) * SECOND);
    }
    return ts;
  }

  function syncEpisodes() {
    const o = office();
    if (!o || guest()) {
      for (const e of episodes.values()) if (e.toasted) dismiss(e.key);
      episodes.clear();
      observed = new Set();
      lastSess = null;
      return;
    }
    if (o.sess !== lastSess) { observed = new Set(); lastSess = o.sess; }
    const now = devClock.now();
    const live = new Set();
    for (const a of o.agents) {
      const key = agentKey(o.sess, a.role);
      if (a.state === "waiting") {
        live.add(key);
        // permission.since o'zgarsa (shu id qayta ochilgan) — jadval qaytadan
        const ep = a.permission ? `${a.permission.id}|${a.permission.since || ""}` : "-";
        const e = episodes.get(key);
        if (!e || e.ep !== ep) {
          // sahifa ochilganda / ofis almashganda allaqachon kutayotgan bo'lsa — vaqt notif.ts dan
          let start = now;
          const since = a.permission ? Number(a.permission.since) : 0;
          if (since > 0) start = Math.min(since, now);
          else if (!observed.has(key)) {
            const ts = lastPermTs(o.sess, a);
            if (ts && ts <= now) start = ts;
          }
          let next = 0;
          while (next < REMIND_AT.length && start + REMIND_AT[next] * MINUTE <= now) next++;
          episodes.set(key, { key, ep, start, next, role: a.role, toasted: false });
        }
      }
      observed.add(key);
    }
    for (const [key, e] of episodes) {
      if (live.has(key)) continue;
      if (e.toasted) dismiss(key);
      episodes.delete(key);
    }
    if (!episodes.size) dismiss("remind-group");
    sweepPermToasts();
  }

  function eligible(e) {
    const cur = store.get().current;
    return !(cur && cur.kind === "agent" && cur.role === e.role && !document.hidden);
  }

  function checkReminders() {
    const now = devClock.now();
    const quietUntil = notifyPrefs.get().quietUntil;
    const due = [];
    for (const e of episodes.values()) {
      let at = 0;   // oxirgi o'tgan muddat; sukut paytiga to'g'ri kelgan bo'lsa — jim o'tkaziladi
      while (e.next < REMIND_AT.length && e.start + REMIND_AT[e.next] * MINUTE <= now) { at = e.start + REMIND_AT[e.next] * MINUTE; e.next++; }
      if (at && at >= quietUntil && eligible(e)) due.push(e);
    }
    if (!due.length || muted() || guest()) return;
    const all = [...episodes.values()].filter(eligible);
    if (all.length >= 2) {
      for (const e of all) if (e.toasted) { dismiss(e.key); e.toasted = false; }
      const longest = Math.max(...all.map((e) => now - e.start));
      actions.toast(SN.remindMany(all.length, fmtWait(longest)), {
        warn: true, state: "waiting", key: "remind-group", meta: officeName(lastSess),
        onClick: () => { actions.closeSheet(); bus.emit("attention-open"); },
      });
    } else {
      const e = due[0];
      e.toasted = true;
      actions.toast(SN.remindOne(e.role, fmtWait(now - e.start)), {
        warn: true, state: "waiting", key: e.key, meta: officeName(lastSess),
        onClick: () => actions.openAgent(e.role),
      });
      permToasts.set(e.key, { at: Date.now(), sawWaiting: true });
    }
    playSound("perm");
  }

  // ---------- sukut muddati tugashi ----------
  function checkQuiet() {
    const p = notifyPrefs.get();
    if (!p.quietUntil || p.quietUntil > devClock.now()) return;
    notifyPrefs.set({ quietUntil: 0 });
    if (!guest()) actions.toast(SN.quietEnded);
  }

  function tick() { syncEpisodes(); checkReminders(); checkQuiet(); }

  // ---------- obunalar ----------
  offs.push(store.subscribe((s) => (s.office ? s.office.agents : null), () => { syncEpisodes(); checkReminders(); }));
  offs.push(store.subscribe((s) => (s.office ? s.office.sess : null), syncEpisodes));
  offs.push(store.subscribe((s) => s.guest, syncEpisodes));
  // xodim sheet'i ochildi — uning toast'i yopiladi
  offs.push(store.subscribe((s) => s.current, (cur) => {
    const o = office();
    if (!cur || cur.kind !== "agent" || !o) return;
    const key = agentKey(o.sess, cur.role);
    dismiss(key);
    permToasts.delete(key);
    const e = episodes.get(key);
    if (e) e.toasted = false;
  }));
  const timer = setInterval(tick, TICK);
  devClock.listeners.add(tick);
  syncEpisodes();
  checkQuiet();

  return {
    destroy() {
      for (const off of offs) off();
      clearInterval(timer);
      devClock.listeners.delete(tick);
    },
  };
}
