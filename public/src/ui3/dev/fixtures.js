// Harness uchun demo holatlar (mockup shell.js DEMO ma'lumotidan). Faqat ui-dev.html ishlatadi.
// Har chaqiruv yangi obyektlar qaytaradi (store obyektlari mutatsiya qilinmaydi). Shakl — ichki (agentId/serviceId), normalize'dan keyingi.
import { capsFrom } from "../../net/protocol.js";

const tok = (today, total, ctx, helpers = 0) => ({
  today, total, ctx, helpers,
  parts: [Math.round(today * 0.06), Math.round(today * 0.18), Math.round(today * 0.7), Math.round(today * 0.06)],
});

export const PERMISSION = () => ({
  id: "perm-7f3a",
  type: "tool",
  prompt: "Do you want to proceed?",
  detail: "Bash command · npm install --save three@0.170 && npm run build",
  options: [
    { key: "1", label: "Yes", kind: "allow" },
    { key: "2", label: "Yes, and don't ask again for npm commands in /home/everlast/Desktop/auth-service", kind: "allow_always" },
    { key: "3", label: "No, and tell Claude what to do differently (esc)", kind: "deny" },
  ],
});

export const OFFICES = [
  "cp-auth-service", "cp-chatbot-product", "cp-claude-office", "cp-javlonbek", "cp-mms", "cp-oos-service", "cp-warehouse-backend",
];

const BASE_AGENTS = () => [
  { role: "team-lead", agentId: "a_dev1", state: "busy", when: "4m", what: "SendMessage backend-developer", model: "opus", color: "colour208",
    tokens: tok(2_400_000, 18_200_000, 61_000, 310_000), helpers: [] },
  { role: "backend-developer", agentId: "a_dev2", state: "busy", when: "3m", what: "Agent coder · login formasi validatsiyasi", model: "opus", color: "blue",
    tokens: tok(920_000, 6_100_000, 94_000, 240_000), helpers: [{ type: "coder", desc: "login formasi validatsiyasi" }, { type: "runner", desc: "npm test -- --grep login" }] },
  { role: "frontend-developer", agentId: "a_dev3", state: "waiting", when: "1m", what: "Bash npm install — ruxsat?", model: "opus", color: "yellow",
    tokens: tok(410_000, 2_900_000, 152_000), helpers: [], permission: PERMISSION() },
  { role: "qa-engineer", agentId: "a_dev4", state: "idle", when: "5m", what: "", model: "opus", color: "green",
    tokens: tok(560_000, 3_300_000, 132_000), helpers: [] },
  { role: "system-architect", agentId: "a_dev5", state: "talk", when: "2m", what: "frontend-developer bilan gaplashyapti", model: "opus[1m]", color: "cyan",
    tokens: tok(1_350_000, 9_800_000, 410_000), helpers: [] },
  { role: "database-engineer", agentId: "a_dev6", state: "off", when: "", what: "", model: "sonnet", color: "colour141",
    tokens: tok(450_000, 1_200_000, 24_000), helpers: [] },
];

const SERVICES = () => [
  { name: "api", serviceId: "s_dev20", running: true, code: null },
  { name: "web", serviceId: "s_dev21", running: true, code: null },
  { name: "worker", serviceId: "s_dev22", running: false, code: 1 },
];

const BRANCH = {
  "cp-auth-service": "main", "cp-chatbot-product": "feat/rag-search", "cp-claude-office": "stage3-ui", "cp-javlonbek": "main",
  "cp-mms": "develop", "cp-oos-service": "fix/stock-sync", "cp-warehouse-backend": "release/2.4",
};

/** Ofis obyektini sess bo'yicha yasaydi; boshqa ofislar — asosiy jamoaning variantlari. */
export function officeFor(sess) {
  const repo = String(sess).replace(/^cp-/, "");
  let agents = BASE_AGENTS();
  let services = SERVICES();
  if (sess === "cp-claude-office") {
    agents = agents.map((a) => (a.state === "waiting" ? a : { ...a, state: a.state === "off" ? "off" : "idle", helpers: [] }));
  } else if (sess === "cp-warehouse-backend") {
    agents = agents.slice(0, 4).map((a) => ({ ...a, state: "busy", when: "6m", what: a.what || "Edit src/stock/sync.ts", permission: undefined }));
    services = services.map((s) => ({ ...s, running: true, code: null }));
  } else if (sess !== "cp-auth-service") {
    agents = agents.slice(0, 3).map((a) => ({ ...a, state: "idle", when: "12m", helpers: [], permission: undefined }));
    services = [];
  }
  agents = agents.map((a) => { const { permission, ...rest } = a; return permission ? a : rest; });
  return { sess, repo, dir: `/home/everlast/Desktop/${repo}`, branch: BRANCH[sess] || "main", agents, services };
}

/** Server guestView'ga o'xshash (v2 normalize'dan keyingi ichki shakl): dir, id bo'sh, permission yo'q, joriy ish qisqartiriladi. */
export function guestView(office) {
  if (!office) return office;
  return {
    ...office,
    dir: "",
    branch: "",   // standart: branch mehmonga yashirin (guest-mode.md §1, server B9)
    agents: office.agents.map((a) => {
      const { permission, ...rest } = a;
      return { ...rest, agentId: "", what: a.what ? a.what.split(" ")[0] : "" };
    }),
    services: office.services.map((s) => ({ ...s, serviceId: "" })),
  };
}

const ROLES_MANY = [
  ["team-lead", "colour208"], ["project-manager", "magenta"], ["business-analyst", "colour177"], ["system-architect", "cyan"],
  ["backend-developer", "blue"], ["frontend-developer", "yellow"], ["mobile-developer", "colour45"], ["database-engineer", "colour141"],
  ["qa-engineer", "green"], ["devops-engineer", "colour214"], ["security-engineer", "red"], ["database-architect", "colour99"],
];
const MANY_STATES = ["busy", "busy", "idle", "talk", "busy", "waiting", "error", "off", "idle", "busy", "waiting", "off"];

function manyAgents() {
  return ROLES_MANY.map(([role, color], i) => {
    const state = MANY_STATES[i];
    const a = {
      role, agentId: `a_many${i + 1}`, state, when: state === "off" ? "" : `${i + 1}m`,
      what: { busy: "Edit src/api/handlers.ts", talk: "team-lead bilan gaplashyapti", waiting: "Edit public/office.js — ruxsat?", error: "jarayon to'xtadi (kod 137)" }[state] || "",
      model: i % 3 === 2 ? "sonnet" : "opus", color,
      tokens: tok(120_000 * (i + 1), 900_000 * (i + 1), 15_000 * (i + 1)), helpers: state === "busy" && i % 2 === 0 ? [{ type: "coder", desc: "handlers" }] : [],
    };
    if (state === "waiting") a.permission = { ...PERMISSION(), id: `perm-${i}`, detail: "Edit public/office.js", prompt: "Do you want to make this edit to office.js?" };
    return a;
  });
}

// ---------- bildirishnomalar: 3 kun, ~15 ta ----------
function notifs(now = Date.now() / 1000) {
  const day = 86400;
  const today0 = new Date(); today0.setHours(9, 0, 0, 0);
  const t0 = Math.min(now - 60, today0.getTime() / 1000 + 2 * 3600);
  // server kontrakti (feat-notifs-kind): office (= sess), kind, key = "office:role|service:kind"; to'xtagan servis — role "" + service
  const n = (id, ts, sess, role, msg, warn = false, kind) => {
    const svc = kind === "error" ? role : "";
    return { id, ts: Math.round(ts), sess, office: sess, ...(svc ? { serviceId: "s_dev22" } : { agentId: "a_dev3" }), role: svc ? "" : role, msg: svc ? `${svc} to'xtadi` : msg, warn,
      ...(kind ? { kind } : {}), ...(svc ? { service: svc } : {}), key: `${sess}:${role}:${kind || (warn ? "permission" : "done")}` };
  };
  return [
    n("n01", t0 - 2 * day, "cp-mms", "qa-engineer", "qa-engineer ishini tugatdi", false, "done"),
    n("n02", t0 - 2 * day + 1800, "cp-auth-service", "backend-developer", "backend-developer ruxsat kutyapti", true, "permission"),
    n("n03", t0 - 2 * day + 5400, "cp-warehouse-backend", "team-lead", "team-lead ishini tugatdi", false, "done"),
    n("n04", t0 - 2 * day + 9000, "cp-oos-service", "worker", "worker servisi to'xtadi (kod 1)", false, "error"),
    n("n05", t0 - day, "cp-chatbot-product", "frontend-developer", "frontend-developer ishini tugatdi", false, "done"),
    n("n06", t0 - day + 1200, "cp-chatbot-product", "backend-developer", "backend-developer ruxsat kutyapti", true, "permission"),
    n("n07", t0 - day + 3600, "cp-mms", "team-lead", "team-lead ishini tugatdi", false, "done"),
    n("n08", t0 - day + 7200, "cp-javlonbek", "qa-engineer", "qa-engineer ishini tugatdi", false, "done"),
    n("n09", t0 - day + 9600, "cp-warehouse-backend", "database-engineer", "database-engineer ruxsat kutyapti", true, "permission"),
    n("n10", t0 - 3600, "cp-auth-service", "team-lead", "team-lead ishini tugatdi", false, "done"),
    n("n11", t0 - 2400, "cp-auth-service", "worker", "worker servisi to'xtadi (kod 1)", false, "error"),
    n("n12", t0 - 1500, "cp-mms", "qa-engineer", "qa-engineer ishini tugatdi", false, "done"),
    n("n13", t0 - 900, "cp-claude-office", "frontend-developer", "frontend-developer ruxsat kutyapti", true, "permission"),
    n("n14", t0 - 300, "cp-auth-service", "frontend-developer", "frontend-developer ruxsat kutyapti", true, "permission"),
    n("n15", t0 - 120, "cp-oos-service", "backend-developer", "backend-developer ishini tugatdi", false, "done"),
    // chekka holatlar: ts kasr soniya; eski yozuvlar sess'siz (office yo'q, key "::done") — id bo'yicha alohida
    { ...n("n16", 0, "cp-mms", "team-lead", "team-lead ishini tugatdi", false, "done"), ts: t0 - 60 + 0.123 },
    { id: "n17", ts: t0 - 3 * day + 0.5, sess: "", role: "", msg: "Claude ishini tugatdi", warn: false, kind: "done", key: "::done" },
    { id: "n18", ts: t0 - 3 * day + 60.25, sess: "", role: "", msg: "Claude ishini tugatdi", warn: false, kind: "done", key: "::done" },
  ];
}
const READ = ["n01", "n02", "n03", "n04", "n05", "n06", "n07", "n08", "n10", "n12"];

// ---------- stsenariylar ----------
export const SCENARIOS = ["normal", "guest", "empty", "no-agents", "disconnected", "denied-owner", "denied-guest", "all-busy", "many", "edge", "guest-one-office", "guest-no-office", "owner-sharing",
  "loading", "slow-loading", "scene-error", "close"];

/** Stsenariy → ui.sceneState (qolganlari 'ready'). loading — soxta sahna ~3 s progress beradi (harness). */
export const SCENE_STATE = { loading: "loading", "slow-loading": "loading", "scene-error": "error" };

// chekka holatlar (qa-fe2-harness.md "Chekka holatlar auditi"): 60 belgili ofis nomi, 9 tab, 20 xodim, aloqa uzilgan
const LONG_SESS = "cp-ishonch-savdo-warehouse-backend-integration-service-v2-pilot";
const EXTRA_ROLES = ["ui-ux-designer", "technical-artist", "data-engineer", "ml-engineer", "sre-engineer", "tech-writer", "product-owner", "support-engineer"];
function edgeOffice() {
  const agents = [...manyAgents(), ...EXTRA_ROLES.map((role, i) => ({ role, agentId: `a_edge${i}`, state: i % 2 ? "idle" : "busy", when: `${i + 2}m`,
    what: i % 2 ? "" : "Read docs/architecture.md", model: "opus", color: "green", tokens: tok(50_000, 400_000, 20_000), helpers: [] }))]
    .map((a) => (a.role === "qa-engineer" ? { ...a, state: "waiting", when: "2m", permission: { ...PERMISSION(), id: "perm-edge" } } : a));
  return { ...officeFor(LONG_SESS), agents };
}

/** Stsenariy → store patch (ui saqlanadi, current yopiladi). caps — v2 server kabi guest bo'yicha. */
export function scenario(name) {
  const p = scenarioPatch(name);
  return { ...p, caps: capsFrom({ guest: p.guest }, 2) };
}

function scenarioPatch(name) {
  const base = {
    conn: "open", authMode: null, guestShare: null, proto: 2, guest: false, offices: OFFICES.slice(), office: officeFor("cp-auth-service"),
    current: null, notifs: notifs(), readIds: new Set(READ), permPending: {},
  };
  switch (name) {
    case "guest":
      return { ...base, guest: true, office: guestView(base.office) };
    // mehmonga faqat ulashilgan ofislar keladi (guest-mode.md §1)
    case "guest-one-office":
      return { ...base, guest: true, offices: ["cp-auth-service"], office: guestView(base.office), notifs: [], readIds: new Set() };
    // egasi: 2 ofis mehmonga ulashilgan (guest-mode.md §4)
    case "owner-sharing":
      return { ...base, guestShare: { enabled: true, offices: ["cp-auth-service", "cp-mms"], showBranch: false } };
    case "guest-no-office":
      return { ...base, guest: true, offices: [], office: null, notifs: [], readIds: new Set() };
    case "empty":
      return { ...base, offices: [], office: null, notifs: [], readIds: new Set() };
    case "no-agents":
      return { ...base, office: { ...base.office, agents: [], services: [] } };
    case "disconnected":
      return { ...base, conn: "closed" };
    // token / mehmon sessiyasi eskirgan: qayta ulanish to'xtagan (store-api conn "denied")
    case "denied-owner":
      return { ...base, conn: "denied", authMode: "owner" };
    case "denied-guest":
      return { ...base, guest: true, office: guestView(base.office), conn: "denied", authMode: "guest" };
    case "all-busy":
      return {
        ...base,
        office: {
          ...base.office,
          agents: base.office.agents.map((a, i) => {
            const { permission, ...rest } = a;
            return { ...rest, state: "busy", when: `${i + 2}m`, what: a.what && !permission ? a.what : "Read public/src/ui3/sheet.js",
              helpers: i % 2 ? [] : [{ type: "coder", desc: "refactor" }, { type: "tester", desc: "unit" }] };
          }),
          services: base.office.services.map((s) => ({ ...s, running: true, code: null })),
        },
      };
    case "many":
      return { ...base, office: { ...base.office, agents: manyAgents() } };
    // ofisni yopish (design/close-office.md): joriy — shu jamoa ofisi (waiting xodim, shu-jamoa bloki); javoblar — DEV panel "Yopish"
    case "close":
      return { ...base, office: officeFor("cp-claude-office") };
    case "edge":
      return {
        ...base, conn: "closed", offices: [...OFFICES, LONG_SESS, "cp-mobile-app"], office: edgeOffice(),
        notifs: [...base.notifs, { id: "n-edge", ts: Math.round(Date.now() / 1000) - 60, sess: LONG_SESS, agentId: "a_many9", role: "qa-engineer", msg: "qa-engineer ruxsat kutyapti", warn: true, kind: "permission" }],
      };
    default:
      return base;
  }
}

/** "Ofis ochish" modali uchun suhbatlar (server cpanel-sessions: id, when, title). */
export const CONVOS = () => [
  { id: "5f1c2a9e-login", when: "bugun 10:42", title: "Login sahifasini qayta dizayn qilish" },
  { id: "a77d01b4-refresh", when: "kecha 16:05", title: "Refresh token muddati bug'i" },
  { id: "c3e9f210-km", when: "1-dekabr", title: "DEV-5662 — KM ishlari hisoboti" },
  { id: "e0b4d6aa-oauth", when: "28-noyabr", title: "OAuth2 Google provider qo'shish <script>alert(1)</script>" },
];

/**
 * Mualliflar oynasi (credits.js) uchun soxta packs/ (harness http.server'ida haqiqiy packs/ yo'q).
 * mode: ok (missing-pack — 404, "Bad ID" — filtrlanadi, ow — xavfli url/file matn bo'lib chiqadi) | empty (paketsiz index) | error (index 404).
 * Kalit — URL, qiymat — JSON; yo'q kalit — 404.
 */
export function creditsFiles(mode = "ok") {
  if (mode === "error") return {};
  if (mode === "empty") return { "packs/index.json": { default: "quaternius-ubc", active: "quaternius-ubc", packs: [] } };
  return {
    "packs/index.json": { default: "quaternius-ubc", active: "quaternius-ubc", packs: ["quaternius-ubc", "ow", "kenney-furniture", "missing-pack", "Bad ID"] },
    "packs/quaternius-ubc/pack.json": {
      id: "quaternius-ubc", kind: "character", version: "1.0.0", name: { uz: "Quaternius personajlari (sukut)", en: "Quaternius characters (default)" },
      author: "Quaternius; kiyim va sochlar — claude-office", source: "biz",
      license: {
        spdx: "CC0-1.0", commercial: true, file: "models/humans/LICENSE.txt",
        attribution: [
          { title: "Universal Base Characters [Standard]", author: "Quaternius", url: "https://quaternius.com", license: "CC0-1.0", changes: "teksturalar kichraytirilgan (webp), meshopt bilan siqilgan" },
          { title: "Universal Animation Library [Standard]", author: "Quaternius", url: "https://quaternius.com", license: "CC0-1.0", changes: "faqat kerakli animatsiyalar qoldirilgan" },
          { title: "Kiyimlar va sochlar", author: "claude-office", url: "", license: "CC0-1.0", changes: "protsedurali yasalgan" },
        ],
      },
    },
    "packs/ow/pack.json": {
      id: "ow", kind: "character", version: "1.0.0", name: { uz: "Office Worker (ixtiyoriy shaxsiy paket)", en: "Office Worker (optional personal pack)" },
      author: "Tony Flanagan", source: "mijoz",
      license: {
        spdx: "CC-BY-4.0", commercial: false, file: "../../etc/passwd",
        notes: "Ready Player Me (shaxsiy, notijoriy) va Mixamo asosi — tijoriy build va hosted deploy'ga kirmaydi",
        attribution: [
          { title: "Office Worker 1 - Animated", author: "Tony Flanagan", url: "https://www.fab.com/listings/c8b735b5-5f3f-499b-8e83-d53291f7303c", license: "CC-BY-4.0", changes: "bitta atlas, kiyim neytral rangda <b>xss emas</b>" },
          { title: "Xavfli havola (matn bo'lib chiqadi)", author: "javascript: test", url: "javascript:alert(1)", license: "CC-BY-4.0" },
        ],
      },
    },
    "packs/kenney-furniture/pack.json": {
      id: "kenney-furniture", kind: "props", version: "1.0.0", name: { en: "Furniture and desk devices" }, author: "Kenney", source: "biz",
      license: {
        spdx: "CC0-1.0", commercial: true, file: "models/furniture/LICENSE.txt",
        attribution: [{ title: "Furniture Pack 1.0", author: "Kenney", url: "https://www.kenney.nl", license: "CC0-1.0", changes: "OBJ → GLB, metrga, meshopt bilan siqilgan" }],
      },
    },
  };
}
