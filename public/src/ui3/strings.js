// UI matnlari (o'zbekcha, lotin) — yagona joy. Holat lug'ati: design-system.md §6.
// "ishlamayapti" so'zi ishlatilmaydi.

/** Holat → pill/rail matni (§6). */
export const STATE_LABEL = {
  busy: "ishlayapti",
  waiting: "sizni kutyapti",
  idle: "tayyor",
  off: "uxlayapti",
  error: "to'xtagan",
  talk: "gaplashyapti",
};

/** Holat → sprite ikonka id (§6). */
export const STATE_ICON = {
  busy: "terminal",
  waiting: "alert",
  idle: "check",
  off: "zzz",
  error: "alert",
  talk: "message",
};

export const S = {
  brand: "Claude Office",
  // topbar
  offices: "Ofislar",
  noOffice: "Ochiq ofis yo'q",
  tabWarn: "Ruxsat kutayotgan xodim bor",
  branch: "Git branch",
  tokToday: "bugun",
  tokTitle: "Shu ofis bugun ishlatgan tokenlar (yordamchilar bilan)",
  bell: (n) => (n ? `Bildirishnomalar, ${n} ta o'qilmagan` : "Bildirishnomalar"),
  openOffice: "Ofis ochish",
  guestChip: "Mehmon · faqat ko'rish",
  guestTitle: "Terminal va boshqaruv faqat ofis egasiga ochiq",
  reconnecting: "Qayta ulanmoqda…",
  connecting: "Ulanmoqda…",
  // token tooltip
  tip: {
    title: "Tokenlar",
    today: "Bugun",
    helpers: "yordamchilar",
    in: "kirish",
    cacheWrite: "kesh yozish",
    cacheRead: "kesh o'qish (~10% narx)",
    out: "chiqish",
    total: "Butun suhbat",
    ctx: "Joriy kontekst",
  },
  // rail
  staff: "Xodimlar",
  staffSub: (n, office) => `${n} ta · ${office}`,
  railCollapse: "Panelni yig'ish",
  railExpand: "Panelni ochish",
  groups: {
    waiting: "Sizni kutyapti",
    error: "To'xtagan",
    busy: "Ishlayapti",
    idle: "Bo'sh",
    services: "Servislar",
  },
  sumBusy: (n) => `${n} ishlayapti`,
  sumIdle: (n) => `${n} bo'sh`,
  sumWaiting: (n) => `${n} ta xodim sizni kutyapti`,
  idleWhat: (when) => (when ? `tayyor · ${when} bo'sh` : "tayyor"),
  offWhat: "uxlayapti — xabar kelsa uyg'onadi",
  answer: "Javob berish",
  railHint: "xodimni ochish",
  railHintCollapse: "yig'ish",
  serviceRunning: "ishlayapti",
  serviceStopped: (code) => (code != null && code !== "" ? `to'xtagan · kod ${code}` : "to'xtagan"),
  // sheet
  sheetLabel: (name) => `${name} terminali`,
  servicePrefix: "servis",
  grip: "Sudrab o'lchamini o'zgartiring · ikki marta bosish — kattalashtirish",
  gripLabel: "Panel balandligi",
  ctx: "kontekst",
  ctxTitle: "Joriy kontekst — 70% dan oshsa /compact tavsiya etiladi",
  ctxCompact: "/compact tavsiya etiladi",
  model: "Model",
  modelTitle: "Modelni almashtirish (xodim bo'sh paytda; suhbat saqlanadi)",
  modelBusy: "xodim bo'sh bo'lganda almashtiriladi",
  expand: "Kattalashtirish (F)",
  shrink: "Kichraytirish (F)",
  close: "Yopish (Esc)",
  helpers: "Yordamchilar:",
  task: "Topshiriq",
  placeholder: (role) => `${role} ga topshiriq yozing…`,
  send: "Yuborish (Enter)",
  sendHint: "yuborish",
  newlineHint: "yangi qator",
  connOffTitle: "Aloqa tiklanganda yuborish mumkin",
  guestLock: "Terminal va boshqaruv faqat ofis egasiga ochiq. Siz holat va jarayonni kuzatishingiz mumkin.",
};
