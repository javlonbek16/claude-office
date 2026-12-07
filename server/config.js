// Sozlamalar: port, mehmon rejimi, yo'llar, modellar. Tashqi yo'l va buyruqlar env orqali almashtiriladi
// (QA sandbox uchun), standart qiymatlar — avvalgidek.
"use strict";

const path = require("path");
const os = require("os");
const log = require("./log").createLogger("config");
const { OFFICE_NAME_ANY_RE } = require("./office-name");

const HOME = os.homedir();
// Ilovalar menyusidan ochilganda PATH'da ~/.local/bin bo'lmasligi mumkin (cpanel-state, cpanel shu yerda)
process.env.PATH = `${path.join(HOME, ".local", "bin")}:${process.env.PATH}`;

const ROOT = path.join(__dirname, "..");
const PORT = Number(process.env.OFFICE_PORT || 7788);
// Mehmon rejimi (OFFICE_GUEST=1): sheriklarga ko'rsatish uchun — parol bilan kiriladi, faqat ko'rish mumkin
// (terminal, topshiriq, model, ofis ochish yopiq; papka yo'llari va buyruq matnlari yuborilmaydi).
const GUEST = process.env.OFFICE_GUEST === "1";
// Mehmon ham standart holatda faqat 127.0.0.1 da (Funnel/serve shu manzilga proxy qiladi); LAN'ga — faqat aniq OFFICE_HOST bilan
const HOST = GUEST ? process.env.OFFICE_HOST || "127.0.0.1" : "127.0.0.1";
const GUEST_PASSWORD = process.env.OFFICE_PASSWORD || "";
if (GUEST && GUEST_PASSWORD.length < 10) {
  log.error("OFFICE_PASSWORD kamida 10 belgi bo'lsin (cpanel-office guest start o'zi yaratadi)");
  process.exit(1);
}
// Mehmonga ko'rinadigan ofislar (OFFICE_GUEST_OFFICES="<ofis>,<ofis>"): faqat shu ofis sessiyalari. Bo'sh yoki berilmagan —
// mehmon hech bir ofisni ko'rmaydi (fail closed). cpanel-office `guest start --office <nom>` beradi
const GUEST_OFFICE_RE = OFFICE_NAME_ANY_RE;
function parseGuestOffices(v, warn = log.warn) {
  const all = String(v || "").split(",").map((s) => s.trim()).filter(Boolean);
  const bad = all.filter((s) => !GUEST_OFFICE_RE.test(s));
  if (bad.length) warn(`OFFICE_GUEST_OFFICES: noto'g'ri nomlar tashlandi: ${JSON.stringify(bad)}`);
  return [...new Set(all.filter((s) => GUEST_OFFICE_RE.test(s)))];
}
const GUEST_OFFICES = parseGuestOffices(process.env.OFFICE_GUEST_OFFICES);
// Mehmonga git branch nomi faqat OFFICE_GUEST_SHOW_BRANCH=1 bilan ko'rsatiladi (standart — bo'sh)
const GUEST_SHOW_BRANCH = process.env.OFFICE_GUEST_SHOW_BRANCH === "1";
// X-Forwarded-For faqat shu manzillardan kelgan so'rovda hisobga olinadi (masalan "127.0.0.1,::1")
const TRUSTED_PROXIES = String(process.env.OFFICE_TRUSTED_PROXY || "").split(",").map((s) => s.trim()).filter(Boolean);
// Asosiy ilova HTML'i uchun CSP (OFFICE_CSP): enforce (standart) — majburiy, report — Report-Only sarlavha, off — yo'q.
// Noma'lum qiymat — xavfsiz tomonga (enforce) + ogohlantirish
const CSP_MODES = ["report", "enforce", "off"];
function parseCspMode(v, warn = log.warn) {
  const m = String(v || "").trim().toLowerCase();
  if (!m) return "enforce";
  if (CSP_MODES.includes(m)) return m;
  warn(`OFFICE_CSP="${v}" noma'lum (report|enforce|off) — enforce ishlatiladi`);
  return "enforce";
}
// off — ovozsiz yoqilmasin; mehmon (internetga ochiq) serverda kuchliroq ogohlantirish
function warnCspOff(mode, guest, warn = log.warn) {
  if (mode !== "off") return;
  warn(guest ? "OFFICE_CSP=off mehmon rejimida: CSP o'chiq, server internetga ochiq — faqat nosozlikni ajratish uchun"
    : "OFFICE_CSP=off: asosiy ilova CSP'si o'chiq");
}
const CSP_MODE = parseCspMode(process.env.OFFICE_CSP);
warnCspOff(CSP_MODE, GUEST);

const PUBLIC = path.join(ROOT, "public");
const XTERM = path.join(ROOT, "node_modules", "@xterm", "xterm");
const THREE_DIR = path.join(ROOT, "node_modules", "three");
// Login sahifasi shabloni (mehmon rejimi)
const LOGIN_FILE = path.join(__dirname, "login.html");
// 3D ofis uchun three.js fayllari (importmap: "three" va "three/addons/")
const THREE_FILES = {
  "three.module.js": "build/three.module.js",
  "three.core.js": "build/three.core.js",
  "addons/controls/OrbitControls.js": "examples/jsm/controls/OrbitControls.js",
  "addons/renderers/CSS2DRenderer.js": "examples/jsm/renderers/CSS2DRenderer.js",
  "addons/environments/RoomEnvironment.js": "examples/jsm/environments/RoomEnvironment.js",
  "addons/geometries/RoundedBoxGeometry.js": "examples/jsm/geometries/RoundedBoxGeometry.js",
  "addons/loaders/GLTFLoader.js": "examples/jsm/loaders/GLTFLoader.js",
  "addons/utils/SkeletonUtils.js": "examples/jsm/utils/SkeletonUtils.js",
  "addons/utils/BufferGeometryUtils.js": "examples/jsm/utils/BufferGeometryUtils.js",
  "addons/postprocessing/EffectComposer.js": "examples/jsm/postprocessing/EffectComposer.js",
  "addons/postprocessing/Pass.js": "examples/jsm/postprocessing/Pass.js",
  "addons/postprocessing/ShaderPass.js": "examples/jsm/postprocessing/ShaderPass.js",
  "addons/postprocessing/MaskPass.js": "examples/jsm/postprocessing/MaskPass.js",
  "addons/postprocessing/RenderPass.js": "examples/jsm/postprocessing/RenderPass.js",
  "addons/postprocessing/OutputPass.js": "examples/jsm/postprocessing/OutputPass.js",
  "addons/shaders/CopyShader.js": "examples/jsm/shaders/CopyShader.js",
  "addons/shaders/OutputShader.js": "examples/jsm/shaders/OutputShader.js",
  "addons/libs/meshopt_decoder.module.js": "examples/jsm/libs/meshopt_decoder.module.js",
  "addons/postprocessing/UnrealBloomPass.js": "examples/jsm/postprocessing/UnrealBloomPass.js",
  "addons/shaders/LuminosityHighPassShader.js": "examples/jsm/shaders/LuminosityHighPassShader.js",
};

const MODELS = ["opus", "sonnet", "haiku", "fable"];
// Yo'llar faqat shu yerda hosil qilinadi (modullar homedir() chaqirmaydi). Har fayl env'i (OFFICE_*_FILE va h.k.) ustun,
// keyin papka env'i (OFFICE_CONFIG_DIR / OFFICE_DATA_DIR), keyin standart — avvalgi yo'llar bilan bayt-ma-bayt bir xil.
// CONFIG_DIR: sozlama holati (models.json, egasi tokeni). DATA_DIR: loglar/izlar (bildirishnomalar, auditlar)
const CONFIG_DIR = process.env.OFFICE_CONFIG_DIR
  || path.join(process.env.XDG_CONFIG_HOME || path.join(HOME, ".config"), "cpanel");
const DATA_DIR = process.env.OFFICE_DATA_DIR || path.join(HOME, ".cache", "cpanel");
const MODELS_FILE = process.env.OFFICE_MODELS_FILE || path.join(CONFIG_DIR, "models.json");
// Claude Code ma'lumotlari: sessions/ (tirik sessiyalar) va projects/ (subagentlar)
const CLAUDE_DIR = process.env.OFFICE_CLAUDE_DIR || path.join(HOME, ".claude");
// Egasi tokeni (mehmon emas rejim): fayl yo'li HOME/XDG_CONFIG_HOME'dan ishga tushganda olinadi (QA sandbox o'z faylini oladi).
// OFFICE_OWNER_TOKEN: standart — yoqilgan; faqat aniq "off" o'chiradi (dev/test). "on" — aniq yoqish (mehmon bilan exit 1),
// noma'lum qiymat — ogohlantirish va standart (yoqilgan). Natija: "default" | "on" | "off" (server/owner.js setupOwner)
const OWNER_TOKEN_FILE = process.env.OFFICE_OWNER_TOKEN_FILE || path.join(CONFIG_DIR, "office-owner.token");
function parseOwnerToken(v, warn = log.warn) {
  if (v === undefined || v === "") return "default";
  if (v === "on" || v === "off") return v;
  warn(`OFFICE_OWNER_TOKEN="${v}" noma'lum (on|off) — egasi tokeni yoqilgan`);
  return "default";
}
const OWNER_TOKEN = parseOwnerToken(process.env.OFFICE_OWNER_TOKEN);
// Bildirishnomalar tarixi (cpanel-hook yozadi)
const NOTIF_FILE = process.env.OFFICE_NOTIF_FILE || path.join(DATA_DIR, "notifications.jsonl");
// Ruxsat javoblari audit logi (server/permission-wire.js)
const PERMISSION_AUDIT_FILE = process.env.OFFICE_PERMISSION_AUDIT || path.join(DATA_DIR, "permission-audit.jsonl");
// Mehmon audit izi (server/guest-audit.js; faqat mehmon serveri yozadi)
const GUEST_AUDIT_FILE = process.env.OFFICE_GUEST_AUDIT || path.join(DATA_DIR, "guest-audit.jsonl");
// Mehmonga ulashish holati (server/guest-share.js): cpanel-office guest start/stop yozadi — tashqi CLI bilan kelishilgan
// yo'l, DATA_DIR ichida emas (~/.cache/), shuning uchun OFFICE_DATA_DIR unga ta'sir qilmaydi
const GUEST_SHARE_FILE = process.env.OFFICE_GUEST_SHARE_FILE || path.join(HOME, ".cache", "claude-office-guest.json");

// Fleet v0 (server/fleet-link.js, docs/saas/fleet-v0.md). Hammasi sukut bo'yicha o'chiq: hubUrl va token fayli bo'lsagina
// hub'ga ulanadi; enter — CO_FLEET_ENTER=1 (hub'ning mint_login'i); remoteOrigin + ownerLogin — masofaviy egasi kirishi
const FLEET = {
  hubUrl: process.env.CO_FLEET_HUB_URL || "",
  tokenFile: process.env.CO_FLEET_TOKEN_FILE
    || path.join(process.env.XDG_CONFIG_HOME || path.join(HOME, ".config"), "claude-office", "fleet.token"),
  enter: process.env.CO_FLEET_ENTER === "1",
  remoteOrigin: process.env.CO_FLEET_REMOTE_ORIGIN || "",
  ownerLogin: process.env.CO_FLEET_OWNER_LOGIN || "",
  tailscaleCmd: process.env.OFFICE_CMD_TAILSCALE || "tailscale",
};

// Runtime (tmux + cpanel-*) tashqi buyruq nomlari — server/index.js runtime adapteriga beradi (modullar o'qimaydi). OFFICE_CMD_* ustun; OFFICE_STATE_CMD / OFFICE_CLOSE_CMD — eski nomlar,
// ishlashda davom etadi. Standart — hozirgi nomlar (PATH'dan, yuqorida ~/.local/bin qo'shilgan)
const envCmd = (names, def) => names.map((n) => process.env[n]).find((v) => v) || def;
const runtime = {
  commands: {
    // Ofis holati: `<state> --all --json [--serve]` yoki `<state> <sess>` (server/runtime/tmux-cpanel/state.js, state-serve.js)
    state: envCmd(["OFFICE_CMD_STATE", "OFFICE_STATE_CMD"], "cpanel-state"),
    // Uxlayotgan xodimni uyg'otish: `<wake> --pane %N --wait 45` (server/runtime/tmux-cpanel/agent-ops.js wake)
    wake: envCmd(["OFFICE_CMD_WAKE"], "cpanel-wake"),
    // Suhbatlar ro'yxati: `<sessions> <dir> 15` (agent-ops.js listConversations)
    sessions: envCmd(["OFFICE_CMD_SESSIONS"], "cpanel-sessions"),
    // "Hammasi" ko'rinishidan agentni o'z oynasiga: `<view> <sess>` (server/runtime/tmux-cpanel/pane-ops.js fitWindow)
    view: envCmd(["OFFICE_CMD_VIEW"], "cpanel-view"),
    // Ofis ochish: `<open> <dir> [-r <uuid>]` (agent-ops.js openOffice)
    open: envCmd(["OFFICE_CMD_OPEN"], "cpanel"),
    // Ofisni yopish (UI'dan close_office): `<close> close <sess> [--force]` — tmux'ga faqat shu buyruq tegadi
    // (docs/tasks/close-office.md §1–2; QA sandbox o'z nusxasini beradi)
    close: envCmd(["OFFICE_CMD_CLOSE", "OFFICE_CLOSE_CMD"], "cpanel-office"),
    // tmux: capture-pane, send-keys, display, list-sessions (faqat server/runtime/tmux-cpanel/*)
    tmux: envCmd(["OFFICE_CMD_TMUX"], "tmux"),
  },
};
// Eski eksport nomlari (index.js, testlar)
const STATE_CMD = runtime.commands.state;
const CLOSE_CMD = runtime.commands.close;

module.exports = {
  HOME, ROOT, PORT, GUEST, HOST, GUEST_PASSWORD, TRUSTED_PROXIES, CSP_MODE, parseCspMode, warnCspOff,
  GUEST_OFFICES, GUEST_SHOW_BRANCH, parseGuestOffices,
  PUBLIC, XTERM, THREE_DIR, THREE_FILES, LOGIN_FILE,
  MODELS, MODELS_FILE, CLAUDE_DIR, NOTIF_FILE, STATE_CMD, CLOSE_CMD, OWNER_TOKEN_FILE, OWNER_TOKEN, parseOwnerToken,
  CONFIG_DIR, DATA_DIR, PERMISSION_AUDIT_FILE, GUEST_AUDIT_FILE, GUEST_SHARE_FILE, runtime, FLEET,
};

// Mehmon rejimi limitlari (Reliz B). Musbat butun son env'dan, aks holda standart qiymat
const envInt = (name, def) => {
  const n = Number(process.env[name]);
  return Number.isInteger(n) && n > 0 ? n : def;
};
Object.assign(module.exports, {
  // /login: barcha IP'lar uchun umumiy limit — daqiqasiga urinishlar (to'g'ri parol ham sanaladi); tugasa sekinlashadi
  LOGIN_GLOBAL_PER_MIN: envInt("OFFICE_LOGIN_GLOBAL_PER_MIN", 30),
  // Umumiy limit tugaganda parol tekshiruvidan oldingi qo'shimcha kutish (ms); so'rov rad etilmaydi
  LOGIN_GLOBAL_DELAY_MS: envInt("OFFICE_LOGIN_GLOBAL_DELAY_MS", 3000),
  // Xotira chegarasi: mehmon tokenlari va noto'g'ri urinishlar (IP) xaritalari; to'lsa eng eskisi o'chiriladi
  GUEST_TOKENS_MAX: 1000,
  LOGIN_FAILS_MAX: 5000,
  // Mehmon WS: bitta klient IP'sidan bir vaqtdagi ulanishlar (umumiy limit ws.js MAX_GUESTS)
  GUEST_MAX_PER_IP: envInt("OFFICE_GUEST_MAX_PER_IP", 3),
  // Mehmon WS xabar tezligi (har ulanishga token bucket): sekundiga 10, zaxira 20; ortiqchasi jim tashlanadi,
  // 10 s ichida 200 dan ko'p tashlansa ulanish 1008 bilan yopiladi
  GUEST_MSG_PER_SEC: 10,
  GUEST_MSG_BURST: 20,
  GUEST_MSG_DROP_CLOSE: 200,
  GUEST_MSG_DROP_WINDOW_MS: 10 * 1000,
});

// Holat poll'i (Reliz B): kamida bitta agent band/kutmoqda bo'lsa (yoki ofisda yaqinda klient amali bo'lsa) — tez tik,
// kuzatilayotgan ofislarning hamma agenti bo'sh/o'chiq bo'lsa — sekin tik (ms)
Object.assign(module.exports, {
  POLL_BUSY_MS: envInt("OFFICE_POLL_BUSY_MS", 1000),
  POLL_IDLE_MS: envInt("OFFICE_POLL_IDLE_MS", 2000),
  // Holat manbasi: bitta uzoq yashovchi `cpanel-state --all --json --serve` (server/runtime/tmux-cpanel/state-serve.js); 0 — har tikda
  // bir martalik `--all --json` (avvalgidek)
  STATE_SERVE: process.env.OFFICE_STATE_SERVE !== "0",
  // (Qayta) ishga tushgan bolaning birinchi javobini kutish (ms); kechiksa shu tik bir martalik yo'l, bola o'ldirilmaydi
  STATE_SERVE_FIRST_MS: envInt("OFFICE_STATE_SERVE_FIRST_MS", 1500),
});
