// WebSocket protokoli (klient tomoni). docs/architecture.md §3.6, §3.6.1.
export const PROTOCOL_VERSION = 2;

/**
 * Manba: docs/protocol-v2.md (bajariladigan sxema: test/protocol/schemas.cjs) — shu yerdagi tiplar unga mos bo'lishi shart.
 *
 * Server → klient
 * @typedef {{t:'hello', guest:boolean, v?:number}} HelloMsg
 * @typedef {{t:'state', offices:string[], office:Office|null}} StateMsg
 * @typedef {{sess:string, repo:string, dir:string, branch:string, agents:Agent[], services:Service[]}} Office
 *   mehmonga (guestView): dir, pane bo'sh; what qisqartirilgan; helpers[].desc bo'sh; permission yo'q
 * @typedef {{role:string, pane:string, state:'busy'|'waiting'|'idle'|'off', when:string, what:string, model:string, color:string,
 *   tokens:{today:number, total:number, ctx:number, helpers:number, parts:number[]}, helpers:{type:string, desc:string}[], permission?:Permission}} Agent
 * @typedef {{name:string, pane:string, running:boolean, code:string}} Service
 * @typedef {{id:string, type:'tool'|'trust'|'question'|'plan', prompt:string, detail:string, truncated?:boolean,
 *   options:{key:string, label:string, kind:'allow'|'allow_always'|'deny'|'other'}[]}} Permission
 * @typedef {{t:'notifs', items:Notif[], initial?:boolean}} NotifsMsg   ulanganda initial; v1 — har o'zgarishda, v2 — faqat fayl almashganda
 * @typedef {{t:'notif-add', items:Notif[]}} NotifAddMsg               faqat v2: yangilari
 * @typedef {{t:'screen', pane:string, screen:string, cols:number, rows:number, cx:number, cy:number, cursor:0|1, dead:boolean|0|1, back:number}} ScreenMsg
 *   cursor — 0/1 (boolean emas); dead — pane o'lgan
 * @typedef {{t:'model-result', ok:boolean, role:string, model?:string, err?:string}} ModelResultMsg
 * @typedef {{t:'permission-result', ok:boolean, pane:string, id:string, choice:string, err?:'guest'|'pane'|'stale'|'choice'|'tmux'}} PermissionResultMsg
 * @typedef {{t:'convos', dir:string, list:{id:string, title:string, when:string}[]}} ConvosMsg
 * @typedef {{t:'opened', ok:boolean, err:string}} OpenedMsg
 * @typedef {{t:'toast', text:string}} ToastMsg
 * @typedef {{t:'close-result', ok:boolean, office:string, err?:'guest'|'unknown'|'busy'|'refused'|'personal'|'failed'|'timeout'|'busy-request',
 *   busy?:string[]}} CloseResultMsg   faqat so'rovchi klientga; busy — band/kutayotgan xodimlar rollari (err:'busy')
 * @typedef {{t:'office-closing', office:string, state:'closing'|'closed'|'error', err?:string}} OfficeClosingMsg
 *   shu ofisni ko'rayotgan barcha egasi klientlariga (design/close-office.md §3)
 * @typedef {{id:string, ts:number, sess:string, pane:string, role:string, msg:string, warn?:boolean, kind?:string}} Notif
 *
 * Klient → server (mehmonga faqat hello, office, visibility; answer_permission — rad javobi bilan)
 * hello {v}, visibility {hidden}, office {sess}, watch {pane|null}, fit {pane, cols 40–400, rows 10–200},
 * scroll {pane, up, n, x, y}, input {pane, data}, task {pane, text}, model {pane, model: opus|sonnet|haiku|fable},
 * convos {dir}, open {dir, resume?}, answer_permission {pane, id ≤64, choice ≤8, confirm?: "always"},
 * close_office {office, confirm: "close", force: boolean} (faqat egasi; docs/tasks/close-office.md §2)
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
