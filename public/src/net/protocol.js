// WebSocket protokoli (klient tomoni). docs/architecture.md §3.6, §3.6.1.
export const PROTOCOL_VERSION = 2;

/**
 * Server → klient
 * @typedef {{t:'hello', guest:boolean, v?:number}} HelloMsg
 * @typedef {{t:'state', offices:string[], office:import('../core/store.js').Office|null}} StateMsg
 * @typedef {{t:'notifs', items:Notif[], initial?:boolean}} NotifsMsg   v1 va v2: to'liq ro'yxat
 * @typedef {{t:'notif-add', items:Notif[]}} NotifAddMsg               faqat v2: yangilari
 * @typedef {{t:'screen', pane:string, screen:string, cols:number, rows:number, cx:number, cy:number, cursor:boolean, back:number}} ScreenMsg
 * @typedef {{t:'model-result', ok:boolean, role:string, model?:string, err?:string}} ModelResultMsg
 * @typedef {{t:'permission-result', ok:boolean, pane:string, id:string, choice:string, err?:string}} PermissionResultMsg
 * @typedef {{t:'convos', dir:string, list:{id:string, title:string, when:string}[]}} ConvosMsg
 * @typedef {{t:'opened', ok:boolean, err?:string}} OpenedMsg
 * @typedef {{t:'toast', text:string}} ToastMsg
 * @typedef {{id:string, ts:number, sess:string, pane:string, role:string, msg:string, warn?:boolean, kind?:string}} Notif
 *
 * Klient → server
 * hello {v}, visibility {hidden}, office {sess}, watch {pane|null}, fit {pane, cols, rows},
 * scroll {pane, up, n, x, y}, input {pane, data}, task {pane, text}, model {pane, model},
 * convos {dir}, open {dir, resume}, answer_permission {pane, id, choice}
 */

export const NOTIF_LIMIT = 200;

/** notif-add: yangilarini qo'shib, oxirgi NOTIF_LIMIT tasini qoldiradi (id bo'yicha takrorsiz). */
export function mergeNotifs(list, items) {
  const ids = new Set(list.map((n) => n.id));
  const add = (items || []).filter((n) => n && !ids.has(n.id));
  if (!add.length) return list;
  return [...list, ...add].slice(-NOTIF_LIMIT);
}
