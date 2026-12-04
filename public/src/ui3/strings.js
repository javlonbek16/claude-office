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

/** Holat matni: mehmonga "sizni kutyapti" emas — ruxsatni ofis egasi beradi (guest-mode.md G3). */
export const stateLabel = (state, guest) => (guest && state === "waiting" ? "ruxsat kutyapti" : STATE_LABEL[state]);

/** Sahna yorlig'i: rol asosi → qisqa nom (design/labels-compact.md §1). Oxiridagi -N alohida qo'shiladi. */
export const SHORT_ROLE = {
  "team-lead": "team-lead",
  "system-architect": "architect",
  "project-manager": "PM",
  "business-analyst": "analyst",
  "backend-developer": "backend",
  "frontend-developer": "frontend",
  "qa-engineer": "QA",
  "database-engineer": "DB-eng",
  "database-architect": "DB-arch",
  "security-engineer": "security",
  "ui-ux-designer": "UI/UX",
  "technical-artist": "artist",
  "devops-engineer": "devops",
  "mobile-developer": "mobile",
  "game-designer": "game",
};

/** Sahna yorlig'i matnlari (labels-compact §2–3). */
export const LABEL_TEXT = { busy: "ishlayapti", waiting: "ruxsat kutyapti" };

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
  // mehmonga ulashish belgisi (egasi, faqat o'qish; guest-mode.md §4)
  share: {
    pill: (n) => `Mehmon · ${n} ofis`,
    tab: (office) => `${office} — mehmonlarga ko'rinadi (faqat ko'rish)`,
    title: "Mehmonlarga ko'rinadi (faqat ko'rish)",
    branchOn: "Branch: ko'rinadi",
    branchOff: "Branch: yashirin",
    hint: "o'zgartirish: cpanel-office guest start …",
  },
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
  railClose: "Yopish",
  groups: {
    waiting: "Sizni kutyapti",
    waitingGuest: "Ruxsat kutyapti",   // mehmon (G3)
    error: "To'xtagan",
    busy: "Ishlayapti",
    idle: "Bo'sh",
    services: "Servislar",
  },
  sumBusy: (n) => `${n} ishlayapti`,
  sumIdle: (n) => `${n} bo'sh`,
  sumWaiting: (n) => `${n} ta xodim sizni kutyapti`,
  sumWaitingGuest: (n) => `${n} ta xodim ruxsat kutyapti`,
  sumWaitingPill: (n) => `${n} kutyapti`,
  sumError: (n) => `${n} to'xtagan`,
  sumErrorTitle: (n) => `${n} ta xodim jarayoni xato bilan to'xtagan`,
  filterPh: "Xodimni qidirish",
  filterLabel: "Xodimlarni rol bo'yicha qidirish",
  filterEmpty: "Hech kim topilmadi",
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
  connOffPh: "Aloqa yo'q — qayta ulanganda yozish mumkin",
  // conn === "denied": token/sessiya eskirgan, qayta ulanish to'xtagan (store-api)
  deniedPill: "Sessiya eskirgan",
  deniedTitle: "Sessiya eskirgan — qayta kirgandan keyin yuborish mumkin",
  deniedPh: "Sessiya eskirgan — qayta kirgach yozish mumkin",
  connTitle: (conn) => (conn === "denied" ? S.deniedTitle : S.connOffTitle),
  connPh: (conn) => (conn === "denied" ? S.deniedPh : S.connOffPh),
  denied: {
    ownerPre: "Sessiya eskirgan — ofisni",
    ownerPost: "bilan qayta oching",
    cmd: "cpanel-office",
    guest: "Sessiya eskirgan.",
    login: "Parol bilan qayta kiring",
  },
  guestLock: "Terminal va boshqaruv faqat ofis egasiga ochiq. Siz holat va jarayonni kuzatishingiz mumkin.",
  // birinchi ochilish maslahatlari (hints.js, DS §7.13); matn: satr, ["kbd"] yoki ["matn", "b"]
  hints: {
    step: (n, total) => `Maslahat · ${n}/${total}`,
    ok: "Tushunarli",
    skipAll: "Hammasini o'tkazish",
    reset: "Maslahatlarni qayta ko'rsatish",
    rail: {
      title: "Xodimlar shu yerda",
      text: (guest) => (guest
        ? ["Qatorni bosing yoki ", ["1"], "–", ["9"], " — xodim kartasi ochiladi. Panelni yig'ish — ", ["["], "."]
        : ["Ruxsat kutayotganlar doim tepada. Ochish uchun qatorni bosing yoki ", ["1"], "–", ["9"], ". Panelni yig'ish — ", ["["], "."]),
    },
    waiting: {
      title: "Amber — sizni kutyapti",
      text: () => ["Xodim ruxsat so'rasa, shu banner va sahnadagi amber \"!\" chiqadi. ", ["Ochish", "b"],
        " ni bosing — javobni panelda berasiz (", ["1"], " Ha · ", ["3"], " Yo'q)."],
    },
    sheet: {
      title: "Xodim paneli",
      text: () => ["Tutqichni sudrab balandligini o'zgartiring (", ["F"], " — kattalashtirish). Pastda topshiriq yozasiz: ",
        ["Enter"], " yuboradi. ", ["Esc"], " — yopish."],
    },
    camera: {
      title: "Kamera",
      text: () => ["Sudrash — surish, g'ildirak — zoom, ", ["Q"], "/", ["E"], " — burish, ", ["Home"], " — boshiga. Barcha tugmalar: ", ["?"], "."],
    },
  },
  // servislar menyusi (rackmenu.js)
  rack: { title: "Servislar" },
  // Diqqat banneri (DS §7.2)
  attn: {
    region: "Diqqat",
    waits: "ruxsat kutyapti",
    guestWaits: "ofis egasining javobini kutyapti",   // mehmon (G3): ruxsatni egasi beradi
    guestOpen: "Ko'rish",
    many: (n) => `${n} xodim ruxsat kutyapti`,
    more: "Ko'rish",
    listLabel: "Ruxsat kutayotgan xodimlar",
    open: "Ochish",
  },
  permitCancel: "Bekor",   // ruxsat: "Ha, doim" qurollanishini bekor qilish (tor/touch ko'rinish)
  // HUD (DS §7.4): kun vaqti, kamera, "Boshqaruv ?"
  hud: {
    timeLabel: "Kun vaqti",
    time: { auto: "Avto (soat bo'yicha)", day: "Kunduz", night: "Kech" },
    camera: "Kamera",
    cam: {
      "zoom-in": "Yaqinlashtirish", "zoom-out": "Uzoqlashtirish",
      "rotate-left": "Chapga burish", "rotate-right": "O'ngga burish", home: "Boshlang'ich ko'rinish",
    },
    help: "Boshqaruv",
    keys: {
      mouseTitle: "Sichqoncha va touchpad",
      drag: "Sudrash · touchpad'da 2 barmoq",
      wheel: "G'ildirak · chimdish (Ctrl)",
      rightDrag: "O'ng tugma · Shift + sudrash",
      click: "Xodimni bosish",
      pan: "surish",
      zoom: "yaqinlashtirish / uzoqlashtirish",
      rotate: "aylantirish",
      open: "terminalini ochish",
      kbdTitle: "Klaviatura",
      rotate90: "90° burish",
      home: "boshlang'ich ko'rinish",
      agent: "xodimni ochish",
      search: "xodimni qidirish (10+ xodim)",
      rail: "panelni yig'ish",
      max: "terminalni kattalashtirish",
      permit: "ruxsatga javob (sheet ochiq bo'lsa)",
      close: "yopish",
      help: "shu oyna",
    },
  },
  // bildirishnomalar (S3)
  notif: {
    title: "Bildirishnomalar",
    readAll: "Hammasi o'qildi",
    readAllTitle: "Hammasini o'qilgan qilish",
    filters: "Filtr",
    all: "Hammasi",
    perm: "Ruxsat",
    done: "Tugatdi",
    error: "Xato",
    today: "Bugun",
    yesterday: "Kecha",
    more: (n) => `Oldingilarini ko'rsatish (${n})`,
    empty: "Hozircha bildirishnoma yo'q",
    emptyText: "Xodim ishini tugatganda yoki ruxsat so'raganda shu yerda paydo bo'ladi.",
    emptyFilter: "Bu filtrda bildirishnoma yo'q",
    unread: "o'qilmagan",
    now: "hozir",
  },
  months: ["yanvar", "fevral", "mart", "aprel", "may", "iyun", "iyul", "avgust", "sentabr", "oktabr", "noyabr", "dekabr"],
  // toast
  toastOpen: "Ochish",
  toastClose: "Yopish",
  // "Ofis ochish" modal (S4)
  modal: {
    title: "Ofis ochish",
    desc: "Loyiha papkasini tanlang — u yerda xodimlar jamoasi ishga tushadi.",
    dir: "Loyiha papkasi",
    dirPh: "/home/…/Desktop/loyiha",
    load: "Suhbatlarni ko'rish",
    loadTitle: "Papkadagi oldingi suhbatlarni yuklash (Enter)",
    recent: "Oxirgi:",
    convo: "Suhbat",
    convoSub: "— team-lead qaysi suhbatdan davom etadi",
    newConvo: "Yangi suhbat",
    newConvoMeta: "toza kontekst",
    noConvos: "Bu papkada oldingi suhbat topilmadi",
    loading: "Suhbatlar yuklanmoqda…",
    note: "yoki terminalda:",
    cmd: "cpanel ~/loyiha",
    cancel: "Bekor qilish",
    open: "Ofisni ochish",
    opening: "Ochilmoqda…",
    needDir: "Avval loyiha papkasini kiriting",
    connOff: "Aloqa yo'q — qayta ulanganda urinib ko'ring",
    denied: "Sessiya eskirgan — ofisni cpanel-office bilan qayta oching",
    failed: "Ofis ochilmadi",
    opened: "Ofis ochildi",
  },
  // sahna yuklanishi (loading.js, guest-mode.md G2)
  loading: {
    title: "Ofis yuklanmoqda…",
    progress: "Sahna yuklanishi",
    slow: "Sahna sekin yuklanmoqda — xodimlarni chapdagi ro'yxatdan kuzatishingiz mumkin",
    slowNarrow: "Sahna sekin yuklanmoqda — xodimlarni «Xodimlar» tugmasi orqali kuzatishingiz mumkin",   // <720: rail drawer'da
    skip: "Sahnasiz davom etish",
    errorTitle: "3D sahna ishga tushmadi",
    errorText: "Xodimlarni chapdagi ro'yxatdan kuzatishingiz mumkin.",
    errorTextNarrow: "Xodimlarni «Xodimlar» tugmasi orqali kuzatishingiz mumkin.",
  },
  // bo'sh holat (S6)
  empty: {
    region: "Bo'sh ofis",
    title: "Ofis hali bo'sh",
    text: "Loyiha papkasini ochsangiz, team-lead va jamoa shu yerda ishga tushadi.",
    guestText: "Ofis egasi loyihani ochganda jamoa shu yerda paydo bo'ladi.",
    guestNoOfficeTitle: "Egasi hali ofis ulashmagan",   // mehmonga ofis ulashilmagan (guest-mode.md §1)
    guestNoOfficeText: "Ofis ulashilishi bilan jamoa shu yerda paydo bo'ladi.",
    noAgentsTitle: "Ofisda hali xodim yo'q",
    noAgentsText: "team-lead ishga tushishi bilan jamoa shu yerda paydo bo'ladi.",
    or: "yoki terminalda",
    copy: "Nusxa olish",
    copied: "Nusxa olindi",
    copyFail: "Nusxa olinmadi — buyruqni qo'lda belgilang",
    connBack: "Aloqa tiklandi",
  },
};

// Ofisni yopish (design/close-office.md §8; ui3/closeoffice.js, topbar.js, sheet.js). `S.close` band — ✕ "Yopish (Esc)".
S.closeOffice = {
  more: (name) => `${name} ofisi amallari`,
  item: "Ofisni yopish…",
  personal: "Shaxsiy ofis — UI'dan yopilmaydi",
  title: (name) => `${name} ofisini yopish`,
  desc: "Xodimlar va servislar to'xtaydi. Repo, git va suhbatlar saqlanadi — keyin «Ofis ochish» bilan qayta ochasiz.",
  staff: "Xodimlar",
  services: "Servislar",
  running: (n) => `${n} ishlayapti`,
  waiting: (n) => `${n} kutyapti`,
  busyTitle: (n) => `${n} xodim hozir band`,
  waitTag: "(kutyapti)",
  moreN: (n) => `+${n}`,
  busyText: "Ularning joriy ishi uziladi. Saqlanmagan o'zgarishlar repo'da qoladi.",
  force: "Ishlayotgan xodimlarni to'xtatishga roziman",
  selfTitle: "Bu — shu jamoaning ofisi",
  selfText: "Shu oynani boshqarayotgan xodimlar ham to'xtaydi. UI serveri ishlayveradi.",
  typeLabel: "Tasdiqlash uchun ofis nomini yozing:",
  cancel: "Bekor qilish",
  submit: "Ofisni yopish",
  submitForce: "Baribir yopish",
  pending: "Yopilmoqda…",
  pendingNote: "Xodimlar va servislar to'xtatilyapti — bu biroz vaqt oladi",
  closingTab: "Ofis yopilmoqda",
  retry: "Qayta urinish",
  ok: (name) => `${name} yopildi`,
  okMeta: "Qayta ochish — «Ofis ochish»",
  okSwitched: (name) => `→ ${name} ofisiga o'tdingiz`,
  errRefused: "Bu ofisni UI'dan yopib bo'lmaydi.",
  errPersonal: "Shaxsiy ofis — UI'dan yopilmaydi",   // err:"personal" (§4: refused kabi, tugma faol emas)
  errBusyReq: "Boshqa yopish so'rovi bajarilyapti — tugashini kuting.",
  errFailed: "Ofisni yopib bo'lmadi. Terminalda tekshiring:",
  // soniya yozilmaydi: klient 25 s, server 20 s kutadi
  errTimeout: "Javob o'z vaqtida kelmadi. Yopilgan bo'lsa tab o'zi yo'qoladi.",
  errConn: "Aloqa uzildi — natija noma'lum. Ulangach tablarni tekshiring.",
  cmd: (sess) => `cpanel-office close ${sess}`,
  gone: (name) => `${name} ofisi yopildi`,
  already: "Ofis allaqachon yopilgan",
};

// ---------- Bildirishnoma UX (notifications-spec §7): sukut, signal sozlamalari, guruh toast, eslatma ----------
export const SN = {
  quiet: "Sukut",
  quietMenu: "Sukut va signal sozlamalari",
  hour: "1 soat",
  today: "Bugun oxirigacha",
  off: "O'chirish",
  until: (t) => `Sukut ${t} gacha`,
  quietEnded: "Sukut tugadi",
  doneSound: "Tugatganda ham signal",
  os: "Brauzer bildirishnomalari",
  osOn: "Brauzer bildirishnomalari yoqilgan — tab yashirin bo'lganda ruxsat va xato haqida xabar beriladi",
  osDenied: "Brauzer bildirishnomalari bloklangan — sayt sozlamalaridan ruxsat bering",
  doneGroup: (n) => `${n} xodim ishini tugatdi`,
  remindOne: (role, t) => `${role} hali ham ruxsat kutyapti · ${t}`,
  remindMany: (n, t) => `${n} xodim ruxsat kutyapti · eng uzog'i ${t}`,
  osPerm: (role, office) => `${role} ruxsat kutyapti — ${office}`,
  osError: (msg, office) => `${msg} — ${office}`,
};
