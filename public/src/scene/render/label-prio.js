// Sahna yorlig'i ustuvorligi (labels-compact §4): waiting > tanlangan > hover > busy > talk > rack > idle > off.
// To'qnashuvda pastrog'i nuqtaga qisqaradi; PIN va undan yuqorisi (waiting, tanlangan, hover) hech qachon siqilmaydi.
// Sof funksiya — test qilinadi.
export const PIN = 8;
const STATE_PRIO = { waiting: 4, busy: 3, idle: 2, off: 1 };

/**
 * @param {string} key   yorliq kaliti (rol yoki "rack")
 * @param {{state: string, talkTo?: string, listenTo?: string}|null|undefined} e  sahnadagi xodim
 * @param {{hover?: string|null, selected?: string|null}} ctx
 */
export function labelPrio(key, e, { hover = null, selected = null } = {}) {
  if (e && e.state === "waiting") return 10;
  if (key === selected) return 9;
  if (key === hover) return 8;
  if (key === "rack") return 2.5;
  if (e && e.state === "busy") return 3;
  if (e && (e.talkTo || e.listenTo) && e.state !== "off") return 2.8;   // talk: busy va idle orasida
  return e ? STATE_PRIO[e.state] || 1 : 1;
}

export const pinned = (prio) => prio >= PIN;
