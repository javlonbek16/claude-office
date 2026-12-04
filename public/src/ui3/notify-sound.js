// Signal (notifications-spec §3): WebAudio oscillator, audio fayl yo'q. Ovoz faqat foydalanuvchi sahifa bilan
// ishlagandan keyin (userActivation; birinchi bosishda AudioContext ochiladi). Bir nechta tab ochiq bo'lsa signalni faqat
// eng oxirgi fokus olgan tab beradi: BroadcastChannel("co-notify") orqali har tab o'z fokus vaqtini e'lon qiladi.

const SECOND = 1000;
const VOLUME = 0.08;
const VOLUME_DONE = 0.04;
// kind → tonlar: [chastota Hz, oxirgi chastota Hz, boshlanish s, davomiylik s]
const TONES = {
  perm: [[880, 880, 0, 0.12], [1175, 1175, 0.16, 0.12]],
  error: [[520, 330, 0, 0.25]],
  done: [[660, 660, 0, 0.15]],
};
const HEARTBEAT = 20 * SECOND;
const STALE = 3 * HEARTBEAT;

/** Faqat harness: har signal urinishi haqida xabar ({ kind, played, reason }). */
export const soundHooks = { onPlay: null };

// ---------- tablar kelishuvi: oxirgi fokus olgan tab — signal beruvchi ----------
const tabId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
let focusAt = typeof document !== "undefined" && document.hasFocus() ? Date.now() : 0;
const peers = new Map();   // id -> { at, seen }
let bc = null;
try { bc = new BroadcastChannel("co-notify"); } catch { /* yo'q — yolg'iz tab */ }
const post = (t) => { try { if (bc) bc.postMessage({ t, id: tabId, at: focusAt }); } catch { /* yopilgan */ } };

if (bc) {
  bc.onmessage = (e) => {
    const m = e.data;
    if (!m || typeof m.id !== "string" || m.id === tabId) return;
    if (m.t === "bye") { peers.delete(m.id); return; }
    peers.set(m.id, { at: Number(m.at) || 0, seen: Date.now() });
    if (m.t === "hello") post("here");
  };
  post("hello");
  setInterval(() => post("here"), HEARTBEAT);
  window.addEventListener("pagehide", () => post("bye"));
}

function onFocus() {
  focusAt = Date.now();
  post("focus");
}
if (typeof window !== "undefined") {
  window.addEventListener("focus", onFocus);
  document.addEventListener("visibilitychange", () => { if (!document.hidden && document.hasFocus()) onFocus(); });
}

/** Shu tab signal beradimi: oxirgi fokus vaqti eng katta (teng bo'lsa — kichik id). */
export function isSoundLeader() {
  const now = Date.now();
  for (const [id, p] of peers) {
    if (now - p.seen > STALE) { peers.delete(id); continue; }
    if (p.at > focusAt || (p.at === focusAt && id < tabId)) return false;
  }
  return true;
}
export const soundTabInfo = () => ({ id: tabId, focusAt, peers: peers.size, leader: isSoundLeader() });

// ---------- WebAudio ----------
let audio = null;
const activated = () => !navigator.userActivation || navigator.userActivation.hasBeenActive;

function ctxAudio() {
  if (!audio) audio = new AudioContext();
  if (audio.state === "suspended") audio.resume().catch(() => {});
  return audio;
}
// birinchi foydalanuvchi harakatida kontekst ochiladi — keyin orqa fondagi tab ham signal bera oladi
function unlock() {
  try { ctxAudio(); } catch { /* ovoz yo'q */ }
  document.removeEventListener("pointerdown", unlock, true);
  document.removeEventListener("keydown", unlock, true);
}
if (typeof document !== "undefined") {
  document.addEventListener("pointerdown", unlock, true);
  document.addEventListener("keydown", unlock, true);
}

/** kind: "perm" | "error" | "done". Faqat signal beruvchi tab va foydalanuvchi faollashtirgan bo'lsa chaladi. */
export function playSound(kind) {
  const tones = TONES[kind];
  if (!tones) return false;
  const reason = !activated() ? "no-activation" : !isSoundLeader() ? "not-leader" : "";
  if (soundHooks.onPlay) soundHooks.onPlay({ kind, played: !reason, reason });
  if (reason) return false;
  try {
    const a = ctxAudio();
    const vol = kind === "done" ? VOLUME_DONE : VOLUME;
    for (const [f0, f1, start, dur] of tones) {
      const t0 = a.currentTime + start;
      const o = a.createOscillator();
      const g = a.createGain();
      o.frequency.setValueAtTime(f0, t0);
      if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t0 + dur);
      g.gain.setValueAtTime(vol, t0);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(g).connect(a.destination);
      o.start(t0);
      o.stop(t0 + dur);
    }
    return true;
  } catch { return false; }
}
