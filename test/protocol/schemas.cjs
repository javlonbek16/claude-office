"use strict";
// WS protokoli v2 — bajariladigan sxema (docs/protocol-v2.md jadvalining kod ko'rinishi).
// Kichik qo'lda yozilgan validator, bog'liqliksiz. Manbalar: server/ws.js, state-poller.js, state-source.js,
// actions.js, pane-mirror.js, notifs.js, permission.js, auth.js guestView, public/src/net/protocol.js.
// Obyektlar qat'iy: sxemada yo'q maydon — xato (yangi maydon avval shu yerga va docs/protocol-v2.md ga yoziladi).

// --- validator ---
// Har sxema: { kind, ... }. validate(schema, value) -> xatolar ro'yxati (bo'sh — mos)
const str = (o = {}) => ({ kind: "string", ...o });   // {min, max, cp: code point bilan sanash, pattern, enum, const}
const num = (o = {}) => ({ kind: "number", ...o });   // {int, min, max, enum}
const bool = () => ({ kind: "boolean" });
const nul = () => ({ kind: "null" });
const lit = (v) => ({ kind: "const", value: v });
const any = (...of) => ({ kind: "anyOf", of });
const arr = (items, o = {}) => ({ kind: "array", items, ...o });  // {min, max}
const obj = (props, o = {}) => ({ kind: "object", props, ...o }); // {extra: qo'shimcha maydonlarga ruxsat, refine(v) -> xato|null}
const opt = (s) => ({ ...s, optional: true });

const typeOf = (v) => (v === null ? "null" : Array.isArray(v) ? "array" : typeof v);
const len = (s, cp) => (cp ? Array.from(s).length : s.length);

function validate(s, v, at = "$") {
  const errs = [];
  const bad = (msg) => errs.push(`${at}: ${msg}`);
  switch (s.kind) {
    case "string":
      if (typeof v !== "string") { bad(`satr kutilgan, ${typeOf(v)} keldi`); break; }
      if (s.const !== undefined && v !== s.const) bad(`${JSON.stringify(s.const)} kutilgan`);
      if (s.enum && !s.enum.includes(v)) bad(`${JSON.stringify(v)} ruxsat etilganlarda yo'q (${s.enum.join("|")})`);
      if (s.min != null && len(v, s.cp) < s.min) bad(`uzunligi < ${s.min}`);
      if (s.max != null && len(v, s.cp) > s.max) bad(`uzunligi ${len(v, s.cp)} > ${s.max}`);
      if (s.pattern && !s.pattern.test(v)) bad(`${JSON.stringify(v.slice(0, 40))} ${s.pattern} ga mos emas`);
      break;
    case "number":
      if (typeof v !== "number" || !Number.isFinite(v)) { bad(`son kutilgan, ${typeOf(v)} keldi`); break; }
      if (s.int && !Number.isInteger(v)) bad("butun son kutilgan");
      if (s.enum && !s.enum.includes(v)) bad(`${v} ruxsat etilganlarda yo'q (${s.enum.join("|")})`);
      if (s.min != null && v < s.min) bad(`${v} < ${s.min}`);
      if (s.max != null && v > s.max) bad(`${v} > ${s.max}`);
      break;
    case "boolean":
      if (typeof v !== "boolean") bad(`boolean kutilgan, ${typeOf(v)} keldi`);
      break;
    case "null":
      if (v !== null) bad(`null kutilgan, ${typeOf(v)} keldi`);
      break;
    case "const":
      if (v !== s.value) bad(`${JSON.stringify(s.value)} kutilgan, ${JSON.stringify(v)} keldi`);
      break;
    case "anyOf": {
      const all = s.of.map((x) => validate(x, v, at));
      if (all.some((e) => !e.length)) break;
      // xato matni — qiymat turiga mos variantdan (obyekt kelsa null emas, obyekt sxemasining xatolari)
      const fits = (x) => x.kind === typeOf(v) || (x.kind === "const" && typeOf(x.value) === typeOf(v));
      const pool = all.filter((e, i) => fits(s.of[i]));
      errs.push(...(pool.length ? pool : all).reduce((a, b) => (b.length < a.length ? b : a)));
      break;
    }
    case "array":
      if (!Array.isArray(v)) { bad(`massiv kutilgan, ${typeOf(v)} keldi`); break; }
      if (s.min != null && v.length < s.min) bad(`elementlar soni < ${s.min}`);
      if (s.max != null && v.length > s.max) bad(`elementlar soni ${v.length} > ${s.max}`);
      v.forEach((x, i) => errs.push(...validate(s.items, x, `${at}[${i}]`)));
      break;
    case "object": {
      if (typeOf(v) !== "object") { bad(`obyekt kutilgan, ${typeOf(v)} keldi`); break; }
      for (const [k, ps] of Object.entries(s.props)) {
        if (!Object.prototype.hasOwnProperty.call(v, k)) { if (!ps.optional) bad(`"${k}" maydoni yo'q`); continue; }
        errs.push(...validate(ps, v[k], `${at}.${k}`));
      }
      if (!s.extra) for (const k of Object.keys(v)) if (!(k in s.props)) bad(`noma'lum maydon "${k}"`);
      if (!errs.length && s.refine) {
        const e = s.refine(v);
        if (e) bad(e);
      }
      break;
    }
    default:
      throw new Error(`sxema turi noma'lum: ${s.kind}`);
  }
  return errs;
}

// --- umumiy qismlar ---
const PANE = str({ pattern: /^%\d+$/ });            // tmux pane id
const OFFICE_NAME = str({ pattern: /^cp-/ });       // listOffices faqat cp-* ni qaytaradi
const LIMITS = Object.freeze({
  maxPayload: 64 * 1024, notifs: 200, helpers: 4,
  prompt: 200, detail: 200, label: 120, options: 9,
  fitCols: [40, 400], fitRows: [10, 200], id: 64, choice: 8, agentId: 64,
});
const MODELS = ["opus", "sonnet", "haiku", "fable"]; // server/config.js MODELS
// cap — egasining caps'ida kerakli cap yo'q (docs/protocol-v3.md §6.5, §7-2; tmux runtime'da egasiga amalda kelmaydi)
const PERM_ERR = ["guest", "pane", "stale", "choice", "tmux", "cap"];
const PERM_ERR_V3 = ["guest", "agent", "stale", "choice", "tmux", "cap"]; // §7-3: pane -> agent
const CAPS = ["view", "watch", "input", "task", "model", "permit", "open", "close", "convos"]; // server/policy.js
// close-result.err (docs/tasks/close-office.md §2); office-closing state:"error" — faqat buyruq natijasi kodlari
const CLOSE_ERR = ["guest", "unknown", "busy", "personal", "refused", "failed", "timeout", "busy-request", "cap"];
const CLOSING_ERR = ["unknown", "busy", "personal", "refused", "failed", "timeout"];
const CLOSE_OFFICE = str({ pattern: /^cp-[A-Za-z0-9._-]{1,64}$/ }); // server/ws-validate.js close_office.office

const Tokens = obj({
  today: num(), total: num(), ctx: num(), helpers: num(), parts: arr(num()),
});

// permission.detectWithId natijasi. Uzunliklar code point'da (permission.js truncate)
const permProps = {
  id: str({ pattern: /^[0-9a-f]{12}$/ }),
  type: str({ enum: ["tool", "trust", "question", "plan"] }),
  prompt: str({ min: 1, max: LIMITS.prompt, cp: true }),
  detail: str({ max: LIMITS.detail, cp: true }),
  options: arr(obj({
    key: str({ pattern: /^[1-9yn]$/ }),
    label: str({ min: 1, max: LIMITS.label, cp: true }),
    kind: str({ enum: ["allow", "allow_always", "deny", "other"] }),
  }), { max: LIMITS.options }),
  truncated: opt(lit(true)),
};
// trust — butunlay terminal orqali: options doim [] (docs/tasks/permission-protocol.md §3.3); boshqalarda ≥ 1
const permRefine = (p) => (new Set(p.options.map((o) => o.key)).size !== p.options.length ? "options[].key takrorlangan"
  : p.type === "trust" ? (p.options.length ? "trust: options bo'sh bo'lishi kerak" : null)
  : !p.options.length ? "options bo'sh" : null);
const PermissionCore = obj(permProps, { refine: permRefine });
// agents[i].permission (simda): + since? — shu pane+id dialogi birinchi aniqlangan vaqt, epoch ms (butun; soniya emas).
// Ixtiyoriy (arxitektor qarori); hozirgi enricher doim qo'yadi — flows testlari buni alohida tekshiradi
const Permission = obj({ ...permProps, since: opt(num({ int: true, min: 1e12 })) }, { refine: permRefine });

// Agent (egasi): state-source qatori + tmux meta (model, color — pane meta topilmasa yo'q) + helpers + permission?
const Agent = obj({
  role: str(), pane: PANE, state: str({ enum: ["busy", "waiting", "idle", "off"] }), when: str(), what: str(),
  model: opt(str()), color: opt(str()),
  tokens: Tokens,
  helpers: arr(obj({ type: str(), desc: str() }), { max: LIMITS.helpers }),
  permission: opt(Permission),
});
const Service = obj({ name: str(), pane: PANE, running: bool(), code: str() });
const Office = obj({
  sess: OFFICE_NAME, repo: str(), dir: str(), branch: str(),
  agents: arr(Agent, { min: 1 }), services: arr(Service),
});

// Mehmon (auth.guestView): dir/pane bo'sh, helpers[].desc bo'sh, permission va boshqa maydonlar yo'q
const guestOffice = ({ showBranch = false } = {}) => obj({
  sess: OFFICE_NAME, repo: str(), dir: lit(""), branch: showBranch ? str() : lit(""),
  agents: arr(obj({
    role: str(), state: str({ enum: ["busy", "waiting", "idle", "off"] }), when: str(),
    model: opt(str()), color: opt(str()), pane: lit(""), what: str(),
    tokens: opt(Tokens),
    helpers: arr(obj({ type: str(), desc: lit("") }), { max: LIMITS.helpers }),
  }), { min: 1 }),
  services: arr(obj({ name: str(), running: bool(), code: str(), pane: lit("") })),
});

// Bildirishnoma: cpanel-hook JSONL qatori (asl maydonlar o'zgarmaydi, boshqalari ham o'tadi) yoki server hodisasi
// (servis to'xtadi). notifs.normalize har yozuvga kind va key qo'shadi, sess bo'lsa office (= sess). ts — soniya (kasr)
const Notif = obj({
  id: opt(str()), ts: opt(num()), sess: opt(str()), office: opt(str()), pane: opt(str()), role: opt(str()),
  service: opt(str()), msg: opt(str()), warn: opt(bool()),
  kind: str({ enum: ["permission", "done", "error"] }), key: str(),
}, {
  extra: true,
  refine: (n) => ("service" in n && n.kind !== "error" ? "service faqat kind:error da"
    : typeof n.ts === "number" && n.ts > 1e11 ? "ts soniyada bo'lishi kerak (ms emas)" : null),
});

// state.guestShare (server/guest-share.js normalize) — faqat egasi klientiga, har state'da; fayl yo'q/buzilgan — null.
// Mehmon state'ida maydon umuman yo'q (guestServer sxemasi qat'iy)
const GuestShare = any(nul(), obj({
  enabled: bool(), offices: arr(str({ pattern: /^cp-[A-Za-z0-9._-]+$/ }), { max: 64 }), showBranch: bool(),
}));

const okErr = (r) => (r.ok ? ("err" in r ? "ok:true da err bo'lmaydi" : null) : !("err" in r) ? "ok:false da err shart" : null);

// --- server -> klient ---
// hello hammaga bir xil (v3, §6.4): caps — CAPS tartibida, takrorsiz, view doim; catalogVersion — R3 gacha ""
const capsRefine = (h) => (!h.caps.includes("view") ? "caps: view doim bor"
  : h.caps.some((c, i) => CAPS.indexOf(c) <= (i ? CAPS.indexOf(h.caps[i - 1]) : -1)) ? "caps: CAPS tartibida, takrorsiz" : null);
const SERVER = {
  hello: obj({ t: lit("hello"), guest: bool(), v: lit(3), caps: arr(str({ enum: CAPS }), { min: 1 }), catalogVersion: lit("") }, { refine: capsRefine }),
  state: obj({ t: lit("state"), offices: arr(OFFICE_NAME), office: any(nul(), Office), guestShare: GuestShare }),
  notifs: obj({ t: lit("notifs"), items: arr(Notif, { max: LIMITS.notifs }), initial: opt(lit(true)) }),
  "notif-add": obj({ t: lit("notif-add"), items: arr(Notif, { min: 1, max: LIMITS.notifs }) }),
  screen: obj({
    t: lit("screen"), pane: PANE, screen: str(), cols: num({ int: true, min: 1 }), rows: num({ int: true, min: 1 }),
    cx: num({ int: true, min: 0 }), cy: num({ int: true, min: 0 }), cursor: num({ enum: [0, 1] }), dead: num({ enum: [0, 1] }),
    back: num({ int: true, min: 0 }),
  }),
  "model-result": obj({ t: lit("model-result"), ok: bool(), role: str(), model: opt(str({ enum: MODELS })), err: opt(str({ min: 1 })) }, {
    refine: (r) => (r.ok ? (!r.model || "err" in r ? "ok:true — model bor, err yo'q" : null) : okErr(r)),
  }),
  "permission-result": obj({
    t: lit("permission-result"), ok: bool(),
    // klient yuborgan qiymat, faqat ≤ 64 belgili satr bo'lsa; aks holda null
    pane: any(nul(), str({ max: 64 })), id: any(nul(), str({ max: 64 })), choice: any(nul(), str({ max: 64 })),
    err: opt(str({ enum: PERM_ERR })),
  }, { refine: okErr }),
  convos: obj({ t: lit("convos"), dir: str(), list: arr(obj({ id: str(), when: str(), title: str() })) }),
  opened: obj({ t: lit("opened"), ok: bool(), err: str() }),
  toast: obj({ t: lit("toast"), text: str({ min: 1 }) }),
  // so'rovchiga; busy — faqat err:"busy" da (cpanel-office rollari: satr 1–64, ko'pi bilan 32)
  "close-result": obj({
    t: lit("close-result"), ok: bool(), office: CLOSE_OFFICE, err: opt(str({ enum: CLOSE_ERR })),
    busy: opt(arr(str({ min: 1, max: 64 }), { max: 32 })),
  }, { refine: (r) => okErr(r) || ("busy" in r && r.err !== "busy" ? "busy faqat err:busy da" : null) }),
  // barcha egasi klientlariga: bajarish boshlanganda closing, oxirida closed yoki error (+ err)
  "office-closing": obj({
    t: lit("office-closing"), office: CLOSE_OFFICE, state: str({ enum: ["closing", "closed", "error"] }), err: opt(str({ enum: CLOSING_ERR })),
  }, { refine: (r) => (r.state === "error" ? (!("err" in r) ? "state:error da err shart" : null) : "err" in r ? "err faqat state:error da" : null) }),
};

// Mehmonga faqat shu turlar boradi (notifs, screen va amal javoblari — hech qachon)
const guestServer = (o) => ({
  hello: obj({ t: lit("hello"), guest: lit(true), v: lit(3), caps: arr(lit("view"), { min: 1, max: 1 }), catalogVersion: lit("") }),
  state: obj({ t: lit("state"), offices: arr(OFFICE_NAME), office: any(nul(), guestOffice(o)) }),
  "permission-result": obj({
    t: lit("permission-result"), ok: lit(false), pane: any(nul(), str({ max: 64 })), id: any(nul(), str({ max: 64 })),
    choice: any(nul(), str({ max: 64 })), err: lit("guest"),
  }),
  // mehmonning o'zi yuborgan ofis nomi qaytadi (permission-result pane'i kabi)
  "close-result": obj({ t: lit("close-result"), ok: lit(false), office: CLOSE_OFFICE, err: lit("guest") }),
});
const GUEST_SERVER = guestServer();

// --- klient -> server (to'g'ri klient yuboradigan shakl; server bundan tashqarisini rad etadi yoki e'tiborsiz qoldiradi) ---
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CLIENT = {
  hello: obj({ t: lit("hello"), v: num({ int: true, min: 1 }) }),
  visibility: obj({ t: lit("visibility"), hidden: bool() }),
  office: obj({ t: lit("office"), sess: any(nul(), OFFICE_NAME) }),
  watch: obj({ t: lit("watch"), pane: any(nul(), lit(""), PANE) }),
  fit: obj({
    t: lit("fit"), pane: PANE,
    cols: num({ int: true, min: LIMITS.fitCols[0], max: LIMITS.fitCols[1] }),
    rows: num({ int: true, min: LIMITS.fitRows[0], max: LIMITS.fitRows[1] }),
  }),
  scroll: obj({
    t: lit("scroll"), pane: PANE, up: bool(),
    n: opt(num({ int: true, min: 1 })), x: opt(num({ int: true, min: 1 })), y: opt(num({ int: true, min: 1 })),
  }),
  input: obj({ t: lit("input"), pane: PANE, data: str() }),
  task: obj({ t: lit("task"), pane: PANE, text: str({ min: 1 }) }),
  model: obj({ t: lit("model"), pane: PANE, model: str({ enum: MODELS }) }),
  // klient (core/actions.js loadConvos/openOffice): bo'sh dir — "." (convos); resume yo'q bo'lsa null
  convos: obj({ t: lit("convos"), dir: str() }),
  open: obj({ t: lit("open"), dir: str({ min: 1 }), resume: opt(any(nul(), str({ pattern: UUID }))) }),
  answer_permission: obj({
    t: lit("answer_permission"), pane: PANE, id: str({ min: 1, max: LIMITS.id }),
    choice: str({ min: 1, max: LIMITS.choice, pattern: /^[1-9yn]$/ }), confirm: opt(lit("always")),
  }),
  // confirm aynan "close" bo'lmasa server kadrni tashlaydi; mehmonga — close-result err:"guest"
  close_office: obj({ t: lit("close_office"), office: CLOSE_OFFICE, confirm: lit("close"), force: opt(bool()) }),
};
// --- klient -> server, v3 (docs/protocol-v3.md §3, §6.3): pane o'rniga agentId/serviceId; qolgan turlar CLIENT dagi kabi ---
const AGENT_ID = str({ min: 1, max: LIMITS.agentId, pattern: /^[A-Za-z0-9_-]{1,64}$/ }); // server/ws-validate.js ID_RE
const idOf = (m) => ["agentId", "serviceId"].filter((k) => m[k] != null && m[k] !== "");
// watch: ko'pi bilan bittasi (ikkalasi bo'sh — drawer yopildi); fit/scroll/input: aynan bittasi (§7-1)
const oneId = (m) => (idOf(m).length === 1 ? null : "agentId yoki serviceId — aynan bittasi");
const target = { agentId: opt(AGENT_ID), serviceId: opt(AGENT_ID) };
const v3 = (t, head, refine) => {
  const { pane, t: _t, ...rest } = CLIENT[t].props; // pane va t tashlanadi
  return obj({ t: lit(t), ...head, ...rest }, refine ? { refine } : {});
};
const CLIENT_V3 = {
  ...CLIENT,
  watch: obj({ t: lit("watch"), agentId: opt(any(nul(), lit(""), AGENT_ID)), serviceId: opt(any(nul(), lit(""), AGENT_ID)) },
    { refine: (m) => (idOf(m).length > 1 ? "agentId yoki serviceId — ko'pi bilan bittasi" : null) }),
  fit: v3("fit", target, oneId),
  scroll: v3("scroll", target, oneId),
  input: v3("input", target, oneId),
  task: v3("task", { agentId: AGENT_ID }),
  model: v3("model", { agentId: AGENT_ID }),
  answer_permission: v3("answer_permission", { agentId: AGENT_ID }),
};

// --- server -> klient, v3 (docs/protocol-v3.md §3): pane yo'q, agent — agentId, servis — serviceId ---
const without = (props, ...keys) => Object.fromEntries(Object.entries(props).filter(([k]) => !keys.includes(k)));
const swapPane = (o, key) => obj(Object.fromEntries(Object.entries(o.props).map(([k, v]) => (k === "pane" ? [key, AGENT_ID] : [k, v]))), o.refine ? { refine: o.refine } : {});
const AgentV3 = swapPane(Agent, "agentId");
const ServiceV3 = swapPane(Service, "serviceId");
const OfficeV3 = obj({ ...Office.props, agents: arr(AgentV3, { min: 1 }), services: arr(ServiceV3) });
// v3 bildirishnoma: hook yozuvidagi pane o'rnida agentId (sess+role) yoki serviceId (sess+service) — topilsa
const NotifV3 = obj({ ...without(Notif.props, "pane"), agentId: opt(AGENT_ID), serviceId: opt(AGENT_ID) }, {
  extra: true,
  refine: (n) => ("pane" in n ? "v3 bildirishnomada pane bo'lmaydi" : "serviceId" in n && "agentId" in n ? "agentId va serviceId birga" : Notif.refine(n)),
});
const oneOf2 = (m) => (["agentId", "serviceId"].filter((k) => k in m).length === 1 ? null : "agentId yoki serviceId — aynan bittasi");
const SERVER_V3 = {
  ...SERVER,
  state: obj({ ...SERVER.state.props, office: any(nul(), OfficeV3) }),
  notifs: obj({ t: lit("notifs"), items: arr(NotifV3, { max: LIMITS.notifs }), initial: opt(lit(true)) }),
  "notif-add": obj({ t: lit("notif-add"), items: arr(NotifV3, { min: 1, max: LIMITS.notifs }) }),
  // klient so'ragan kalit qaytadi (echo)
  screen: obj({ ...without(SERVER.screen.props, "pane"), agentId: opt(AGENT_ID), serviceId: opt(AGENT_ID) }, { refine: oneOf2 }),
  "permission-result": obj({
    ...without(SERVER["permission-result"].props, "pane", "err"), agentId: any(nul(), str({ max: 64 })), err: opt(str({ enum: PERM_ERR_V3 })),
  }, { refine: okErr }),
};
const guestServerV3 = (o) => {
  const g = guestServer(o);
  const office = g.state.props.office.of[1];
  const agent = office.props.agents.items;
  const svc = office.props.services.items;
  return {
    ...g,
    state: obj({ ...g.state.props, office: any(nul(), obj({
      ...office.props,
      agents: arr(obj({ ...without(agent.props, "pane"), agentId: AGENT_ID }), { min: 1 }),
      services: arr(obj({ ...without(svc.props, "pane"), serviceId: AGENT_ID })),
    })) }),
    "permission-result": obj({ ...without(g["permission-result"].props, "pane"), agentId: any(nul(), str({ max: 64 })) }),
  };
};
const GUEST_SERVER_V3 = guestServerV3();

// v3 kadrida `pane` kaliti hech qayerda bo'lmasligi (rekursiv): topilgan yo'llar ro'yxati
function paneKeys(v, at = "$", out = []) {
  if (Array.isArray(v)) v.forEach((x, i) => paneKeys(x, `${at}[${i}]`, out));
  else if (v && typeof v === "object") {
    for (const [k, x] of Object.entries(v)) {
      if (k === "pane") out.push(`${at}.pane`);
      paneKeys(x, `${at}.${k}`, out);
    }
  }
  return out;
}

// Mehmon serveri qabul qiladigan turlar (server/ws.js GUEST_OK); answer_permission, close_office — faqat err:"guest" javobi
const GUEST_CLIENT = ["hello", "visibility", "office"];

// Xabarni tekshirish: { type, errors }. guest — mehmon sxemalari; showBranch — OFFICE_GUEST_SHOW_BRANCH=1; v — 2 (standart) | 3
function check(dir, msg, { guest = false, showBranch = false, v = 2 } = {}) {
  const set = v === 3
    ? (dir === "client" ? CLIENT_V3 : guest ? (showBranch ? guestServerV3({ showBranch }) : GUEST_SERVER_V3) : SERVER_V3)
    : dir === "client" ? CLIENT : guest ? (showBranch ? guestServer({ showBranch }) : GUEST_SERVER) : SERVER;
  const t = msg && typeof msg === "object" ? msg.t : undefined;
  if (typeof t !== "string" || !Object.prototype.hasOwnProperty.call(set, t)) {
    return { type: t, errors: [`$.t: noma'lum xabar turi ${JSON.stringify(t)} (${dir}${guest ? ", mehmon" : ""})`] };
  }
  return { type: t, errors: validate(set[t], msg) };
}

module.exports = {
  validate, check, str, num, bool, nul, lit, any, arr, obj, opt,
  SERVER, CLIENT, CLIENT_V3, GUEST_SERVER, GUEST_CLIENT, guestServer, SERVER_V3, GUEST_SERVER_V3, guestServerV3, paneKeys,
  Permission, PermissionCore, Agent, Office, Notif, AgentV3, OfficeV3, NotifV3, LIMITS, MODELS, PERM_ERR, PERM_ERR_V3, CLOSE_ERR, CAPS,
};
