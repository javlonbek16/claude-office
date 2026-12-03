// Sof yordamchilar (DOM yo'q). Integratsiyada core/format.js va core/roles.js ga ko'chadi.
import { S, STATE_LABEL } from "./strings.js";

// Token soni: 1234567 -> "1.2M", 45600 -> "46k" (core/format.js bilan bir xil)
export function fmtTok(n) {
  n = n || 0;
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `${Math.round(n / 1e3)}k`;
  return String(n);
}

// Butun son, guruhlangan: 1234567 -> "1 234 567"
export const fmtInt = (n) => (n || 0).toLocaleString("ru-RU");

// "cp-warehouse" -> "warehouse"
export const officeName = (sess) => String(sess || "").replace(/^cp-/, "");

// Qisqa nomlar (core/roles.js SHORT bilan bir xil)
export const SHORT = {
  "team-lead": "lead", "system-architect": "sys-arch", "project-manager": "PM", "business-analyst": "BA",
  "backend-developer": "backend", "frontend-developer": "frontend", "qa-engineer": "QA", "devops-engineer": "DevOps", "mobile-developer": "mobile", "database-engineer": "DB-eng",
  "database-architect": "DB-arch", "security-engineer": "security",
};
export const shortName = (role) => SHORT[role] || role;

// aniq initsiallar (mockup: front-end / back-end; "ui-ux-designer" UU emas UX). Sahna LOD-1 yorlig'i ham shu funksiyani ishlatadi (DS §7.5)
const INI = { "frontend-developer": "FE", "backend-developer": "BE", "ui-ux-designer": "UX", "technical-artist": "TA" };

/** Avatar initsiallari: "frontend-developer" -> "FE", "team-lead" -> "TL", "qa-engineer" -> "QA". */
export function initials(role) {
  const s = SHORT[role];
  if (s && s.length <= 3) return s.toUpperCase();
  const parts = String(role || "?").split(/[-_\s]+/).filter(Boolean);
  if (INI[role]) return INI[role];
  const ini = parts.length > 1 ? parts[0][0] + parts[1][0] : (parts[0] || "?").slice(0, 2);
  return ini.toUpperCase();
}

/**
 * Ofis bo'yicha initsiallar (DS §7.3): to'qnashsa keyingi xodimga birinchi harf + keyingi bo'sh harf
 * ("database-engineer" DE, "devops-engineer" DV). Ofisdagi tartib bo'yicha. Map role -> initsial.
 */
export function initialsFor(roles) {
  const out = new Map();
  const used = new Set();
  for (const role of roles || []) {
    let ini = initials(role);
    if (used.has(ini)) {
      const letters = String(role || "").replace(/[^a-z0-9]/gi, "").toUpperCase();
      const alt = [...letters.slice(1)].map((c) => ini[0] + c).find((x) => !used.has(x));
      if (alt) ini = alt;
    }
    used.add(ini);
    out.set(role, ini);
  }
  return out;
}

/** Bitta xodimning ofisdagi (to'qnashuvsiz) initsiali. */
export const agentInitials = (office, role) =>
  initialsFor(office && office.agents ? office.agents.map((a) => a.role) : [role]).get(role) || initials(role);

export const MODEL_LIST = ["opus", "sonnet", "haiku", "fable"];

// tmux @color -> shaxsiy rang tokeni (design-system §2.4: 19 rang -> 8 token)
const PERSON = {
  yellow: "yellow", colour220: "yellow",
  blue: "blue", colour39: "blue", colour45: "blue",
  green: "green", colour118: "green",
  colour141: "purple", colour99: "purple",
  colour208: "orange", colour214: "orange",
  magenta: "magenta", colour177: "magenta", colour170: "magenta",
  cyan: "cyan", colour37: "cyan",
  red: "red", colour203: "red",
};
/** CSS qiymati `--person` uchun: "var(--co-person-blue)" yoki null (standart rang). */
export const personVar = (color) => (PERSON[color] ? `var(--co-person-${PERSON[color]})` : null);

/** Kontekst limiti: "[1m]" li modellar — 1M, qolganlari — 200k. */
export const ctxLimit = (model) => (/\[1m\]/i.test(String(model || "")) ? 1e6 : 2e5);

/** Kontekst ulushi (0..100) va daraja: <70 ok, 70–90 warn, ≥90 high. */
export function ctxInfo(tokens, model) {
  const limit = ctxLimit(model);
  const ctx = (tokens && tokens.ctx) || 0;
  const pct = Math.max(0, Math.min(100, Math.round((ctx / limit) * 100)));
  return { ctx, limit, pct, level: pct >= 90 ? "high" : pct >= 70 ? "warn" : "ok" };
}

const EMPTY_TOK = { today: 0, total: 0, ctx: 0, helpers: 0, parts: [0, 0, 0, 0] };
export const tokensOf = (a) => ({ ...EMPTY_TOK, ...((a && a.tokens) || {}) });

/** Ofis bo'yicha token yig'indisi (topbar chip). */
export function sumTokens(agents) {
  const out = { today: 0, helpers: 0, parts: [0, 0, 0, 0] };
  for (const a of agents || []) {
    const t = tokensOf(a);
    out.today += t.today || 0;
    out.helpers += t.helpers || 0;
    for (let i = 0; i < 4; i++) out.parts[i] += (t.parts && t.parts[i]) || 0;
  }
  return out;
}

/** Ofislar bo'yicha o'qilmagan warn bildirishnomalar to'plami (tab amber nuqtasi). */
export function warnOffices(notifs, readIds) {
  const set = new Set();
  for (const n of notifs || []) if (n && n.warn && !(readIds && readIds.has(n.id))) set.add(n.sess);
  return set;
}

/** O'qilmagan bildirishnomalar soni (core/store.js selUnread bilan bir xil). */
export const unreadCount = (notifs, readIds) => (notifs || []).reduce((n, x) => n + (!x || (readIds && readIds.has(x.id)) ? 0 : 1), 0);

/** Rail guruhi: waiting -> error -> busy/talk -> idle/off. */
export function groupOf(state) {
  if (state === "waiting") return "waiting";
  if (state === "error") return "error";
  if (state === "busy" || state === "talk") return "busy";
  return "idle";
}
export const GROUP_ORDER = ["waiting", "error", "busy", "idle"];

/** Ruxsat matni rail uchun: detail, bo'lmasa prompt. */
export const permText = (p) => (p ? p.detail || p.prompt || "" : "");

/** Rail/sheet "joriy ish" qatori (design-system §7.3). */
export function agentWhat(a) {
  if (!a) return "";
  if (a.state === "off") return S.offWhat;
  if (a.state === "idle") return S.idleWhat(a.when);
  if (a.state === "waiting" && a.permission) return permText(a.permission) || a.what || "";
  if (a.state === "talk" && !a.what) return STATE_LABEL.talk;
  return a.what || "";
}
