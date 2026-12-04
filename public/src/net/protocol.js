// WebSocket protokoli (klient tomoni). docs/architecture.md §3.6, §3.6.1; v3 farqlari — docs/protocol-v3.md.
// Adapter: versiya va simdagi `pane` faqat shu faylda. Klient ichida (store, UI, sahna) kalit — agentId / serviceId.
export const PROTOCOL_VERSION = 3;   // klient max

/**
 * Manba: docs/protocol-v2.md, docs/protocol-v3.md (bajariladigan sxema: test/protocol/schemas.cjs).
 * Quyidagi tiplar — ICHKI shakl (normalize'dan keyin, wire'dan oldin). Simdagi farq (v2) faqat shu faylda:
 * v2 kadrlarida agentId/serviceId o'rniga `pane` (mehmonda bo'sh satr), permission-result err 'pane' (ichkarida 'agent').
 *
 * Server → klient
 * @typedef {{t:'hello', guest:boolean, v?:number, caps?:string[], catalogVersion?:string}} HelloMsg   caps — faqat v3
 * @typedef {{t:'state', offices:string[], office:Office|null}} StateMsg
 * @typedef {{sess:string, repo:string, dir:string, branch:string, agents:Agent[], services:Service[]}} Office
 *   mehmonga (guestView): dir bo'sh (v2 da id ham bo'sh — kalit sifatida rol); what qisqartirilgan; helpers[].desc bo'sh; permission yo'q
 * @typedef {{role:string, agentId:string, state:'busy'|'waiting'|'idle'|'off', when:string, what:string, model:string, color:string,
 *   tokens:{today:number, total:number, ctx:number, helpers:number, parts:number[]}, helpers:{type:string, desc:string}[], permission?:Permission}} Agent
 * @typedef {{name:string, serviceId:string, running:boolean, code:string}} Service
 * @typedef {{id:string, type:'tool'|'trust'|'question'|'plan', prompt:string, detail:string, truncated?:boolean,
 *   options:{key:string, label:string, kind:'allow'|'allow_always'|'deny'|'other'}[]}} Permission
 * @typedef {{t:'notifs', items:Notif[], initial?:boolean}} NotifsMsg   ulanganda initial; v1 — har o'zgarishda, v2+ — faqat fayl almashganda
 * @typedef {{t:'notif-add', items:Notif[]}} NotifAddMsg               faqat v2+: yangilari
 * @typedef {{t:'screen', agentId?:string, serviceId?:string, screen:string, cols:number, rows:number, cx:number, cy:number, cursor:0|1, dead:boolean|0|1, back:number}} ScreenMsg
 *   cursor — 0/1 (boolean emas); dead — terminal o'lgan
 * @typedef {{t:'model-result', ok:boolean, role:string, model?:string, err?:string}} ModelResultMsg
 * @typedef {{t:'permission-result', ok:boolean, agentId:string|null, id:string, choice:string, err?:'guest'|'agent'|'stale'|'choice'|'tmux'|'cap'}} PermissionResultMsg
 * @typedef {{t:'convos', dir:string, list:{id:string, title:string, when:string}[]}} ConvosMsg
 * @typedef {{t:'opened', ok:boolean, err:string}} OpenedMsg
 * @typedef {{t:'toast', text:string}} ToastMsg
 * @typedef {{t:'close-result', ok:boolean, office:string, err?:'guest'|'cap'|'unknown'|'busy'|'personal'|'refused'|'failed'|'timeout'|'busy-request', busy?:string[]}} CloseResultMsg
 *   faqat so'rovchiga; busy — faqat err:'busy' da (rollar)
 * @typedef {{t:'office-closing', office:string, state:'closing'|'closed'|'error', err?:string}} OfficeClosingMsg
 *   barcha egasi klientlariga: bajarish boshlanganda closing, oxirida closed yoki error (+ err)
 * @typedef {{id:string, ts:number, sess:string, agentId?:string, serviceId?:string, role:string, service?:string, msg:string, warn?:boolean, kind?:string}} Notif
 *
 * Klient → server (ichki shakl; mehmonga faqat hello, office, visibility; answer_permission, close_office — rad javobi bilan)
 * hello {v}, visibility {hidden}, office {sess}, watch {agentId|serviceId|null}, fit {agentId|serviceId, cols 40–400, rows 10–200},
 * scroll {agentId|serviceId, up, n, x, y}, input {agentId|serviceId, data}, task {agentId, text}, model {agentId, model: opus|sonnet|haiku|fable},
 * convos {dir}, open {dir, resume?}, answer_permission {agentId, id ≤64, choice ≤8, confirm?: "always"},
 * close_office {office, confirm: "close", force?}
 *
 * Ulanish rad kodlari (brauzer ko'rmaydi, 1006): 401 mehmon kirmagan, 403 lokal emas/Origin/egasi tokeni yo'q,
 * 429 IP limiti, 503 mehmonlar to'lgan. Egasi/mehmon sessiyasi tekshiruvi: GET /auth/status → {mode, ok}.
 */

export const NOTIF_LIMIT = 200;

/** notif-add: yangilarini qo'shib, oxirgi NOTIF_LIMIT tasini qoldiradi (id bo'yicha takrorsiz). */
export function mergeNotifs(list, items) {
  const ids = new Set(list.map((n) => n.id));
  const add = (items || []).filter((n) => n && !ids.has(n.id));
  if (!add.length) return list;
  return [...list, ...add].slice(-NOTIF_LIMIT);
}

// ---------- versiya va caps (protocol-v3 §1, §4) ----------

/** Server hello'sidan kelishilgan versiya: min(klient max, server v). */
export function negotiate(hello) {
  const raw = hello ? hello.v : undefined;
  const n = typeof raw === "number" || typeof raw === "string" ? Number(raw) : NaN;
  return Math.min(PROTOCOL_VERSION, n >= 3 ? 3 : n >= 2 ? 2 : 1);
}

export const CAPS = Object.freeze(["view", "watch", "input", "task", "model", "permit", "open", "close", "convos"]);

/** store.caps: v3 — hello.caps (faqat ma'lumlari, view doim); v2/v1 — mehmonga ["view"], egasiga hammasi. */
export function capsFrom(hello, v) {
  const h = hello || {};
  if (v >= 3) {
    const got = new Set(Array.isArray(h.caps) ? h.caps : []);
    return CAPS.filter((c) => c === "view" || got.has(c));
  }
  return h.guest ? ["view"] : [...CAPS];
}

// ---------- adapter ----------

const own = (o, k) => o != null && typeof o === "object" && Object.prototype.hasOwnProperty.call(o, k);
const idOrNull = (x) => (x != null && x !== "" ? x : null);

/** v2 → ichki: obyektdagi `pane` → key (agentId yoki serviceId), mavjud id ustun. Yangi obyekt qaytaradi. */
function rekey(o, key) {
  if (!own(o, "pane")) return o;
  const { pane, ...rest } = o;
  return { ...rest, [key]: own(o, key) ? o[key] : pane };
}

/**
 * Holatli adapter (bitta ulanish): kelishilgan versiya + oxirgi state'dagi servis id'lari (v2 screen'ini ajratish uchun).
 * normalize kadr SHAKLIGA qaraydi (pane bor/yo'q), versiyaga emas: server hello v3 dan keyin ham bizning hello'mizgacha
 * v2 shaklida yuborishi mumkin (protocol-v3 §6.4). v3 kadri o'zgarishsiz o'tadi. Id parse qilinmaydi (prefiksga tayanilmaydi).
 */
export function createProtocol() {
  let v = 2;                 // hello'gacha simda v2 shakli (server bizni hali v1/v2 deb biladi)
  let svcIds = new Set();

  function normalize(m) {
    if (!m || typeof m !== "object") return m;
    switch (m.t) {
      case "state": {
        const o = m.office;
        if (!o || typeof o !== "object") { svcIds = new Set(); return m; }
        const agents = Array.isArray(o.agents) ? o.agents.map((a) => rekey(a, "agentId")) : o.agents;
        const services = Array.isArray(o.services) ? o.services.map((s) => rekey(s, "serviceId")) : o.services;
        svcIds = new Set((Array.isArray(services) ? services : []).map((s) => s && idOrNull(s.serviceId)).filter((x) => typeof x === "string"));
        const changed = (Array.isArray(agents) && agents.some((a, i) => a !== o.agents[i]))
          || (Array.isArray(services) && services.some((s, i) => s !== o.services[i]));
        return changed ? { ...m, office: { ...o, agents, services } } : m;
      }
      case "screen":
        return own(m, "pane") ? rekey(m, svcIds.has(m.pane) ? "serviceId" : "agentId") : m;
      case "permission-result": {
        const out = rekey(m, "agentId");
        return out.err === "pane" ? { ...out, err: "agent" } : out;
      }
      case "notifs":
      case "notif-add":
        if (!Array.isArray(m.items) || !m.items.some((n) => own(n, "pane"))) return m;
        return { ...m, items: m.items.map((n) => rekey(n, own(n, "service") && n.service ? "serviceId" : "agentId")) };
      default:
        return m;
    }
  }

  // ichki → sim. v3: aynan bitta id (ikkalasi bo'lsa agentId ustun; id yo'q — watch'da drawer yopildi, boshqasini server jim tashlaydi).
  // v2/v1: o'sha id `pane` ga ko'chadi, agentId/serviceId kalitlari olib tashlanadi (v2 RULES ularni unknown_field deb rad etadi).
  function wire(msg) {
    if (!(own(msg, "agentId") || own(msg, "serviceId"))) return msg;
    const { agentId, serviceId, ...rest } = msg;
    const aid = idOrNull(agentId), sid = idOrNull(serviceId);
    if (v >= 3) return aid != null ? { ...rest, agentId: aid } : sid != null ? { ...rest, serviceId: sid } : { ...rest, agentId: null };
    return { ...rest, pane: aid != null ? aid : sid };
  }

  return {
    normalize, wire,
    get v() { return v; },
    setVersion(n) { v = n; },
    reset() { v = 2; svcIds = new Set(); },
  };
}
