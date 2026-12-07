// Fleet panel: "Noutbuk qo'shish" (device-code juftlash, RFC 8628) va qurilmani o'chirish (revoke).
// Kontrakt: hub/fleet/README.md — GET /fleet/api/pair, POST /fleet/api/pair/approve|deny, POST /fleet/api/devices/revoke.
// Phishing'ga qarshi: kutilayotgan so'rovlar faqat ishora (AB**-**YZ) bilan ko'rsatiladi, kodni admin noutbuk ekranidan teradi.
import { $, h, api, errText } from "./lib.js";

const POLL_MS = 3000;
const RATE_MS = 60000;
const CODE_CHARS = /[^23456789ABCDEFGHJKMNPQRSTVWXYZ]/g;   // hub alifbosi (0 O 1 I L U yo'q)
const STATUS = { pending: "tasdiq kutilmoqda", approved: "tasdiqlandi — runner tokenni olmoqda", denied: "rad etildi", consumed: "qo'shildi" };

// "ab cd-12" → "ABCD-12"; hub alifbosidan tashqari belgilar tashlanadi, ko'pi bilan 8 belgi
export function formatCode(v) {
  const c = String(v).toUpperCase().replace(CODE_CHARS, "").slice(0, 8);
  return c.length > 4 ? c.slice(0, 4) + "-" + c.slice(4) : c;
}

// Kod to'liq bo'lsa ishorasi (AB**-**YZ) — kutilayotgan so'rovdan so'ralgan nomni taklif qilish uchun
export function codeHint(code) {
  const c = code.replace("-", "");
  return c.length === 8 ? `${c.slice(0, 2)}**-**${c.slice(6)}` : null;
}

function mins(sec) {
  const s = Math.max(0, sec | 0);
  return s >= 60 ? `${Math.floor(s / 60)} daq` : `${s} s`;
}

export function createPairUi({ notice, onUnauthorized, onChanged }) {
  const dlg = $("pair-dialog");
  const form = $("pair-form");
  const code = $("pair-code");
  const name = $("pair-name");
  const enterUrl = $("pair-url");
  const result = $("pair-result");
  const approveBtn = $("pair-approve");
  const denyBtn = $("pair-deny");
  const list = $("pair-pending");
  let timer = null, rows = [], rateUntil = 0, rateTimer = null, busy = false, nameTouched = false;

  // ── kutilayotgan so'rovlar ──
  async function refresh() {
    clearTimeout(timer);
    if (!dlg.open) return;
    const r = await api("pair");
    if (!dlg.open) return;
    if (r.status === 401) { close(); return onUnauthorized(); }
    if (r.status === 200 && Array.isArray(r.data.pending)) { rows = r.data.pending; renderPending(); }
    timer = setTimeout(refresh, POLL_MS);
  }

  function renderPending() {
    const live = rows.filter((x) => x && x.status !== "consumed");
    $("pair-empty").hidden = live.length > 0;
    list.replaceChildren(...live.map((x) => {
      const li = h("li", "fl-req");
      const head = h("div", "fl-req__head");
      head.append(h("code", "fl-req__hint", x.hint || "—"), h("span", "fl-req__name", x.name || "nom berilmagan"));
      const meta = [x.ip || "IP noma'lum", `${mins(x.ageSec)} oldin`, `${mins(x.expiresInSec)} qoldi`];
      li.append(head, h("p", "fl-req__meta", meta.join(" · ")), h("p", `fl-req__st fl-req__st--${STATUS[x.status] ? x.status : "pending"}`, STATUS[x.status] || x.status || ""));
      return li;
    }));
    suggestName();
  }

  // Kod ishorasi bitta kutilayotgan so'rovga mos kelsa va admin nomni o'zi yozmagan bo'lsa — runner so'ragan nom taklif qilinadi
  function suggestName() {
    if (nameTouched) return;
    const hint = codeHint(code.value);
    const m = hint ? rows.filter((x) => x.status === "pending" && x.hint === hint && x.name) : [];
    name.value = m.length === 1 ? m[0].name : "";
    // Nom so'rovchidan kelgan — admin buni avtomatik deb emas, runner so'ragani deb ko'rsin (IP bilan)
    const src = $("pair-name-src");
    src.textContent = m.length === 1 ? `Runner so'ragan nom · ${m[0].ip || "IP noma'lum"}` : "";
    src.hidden = m.length !== 1;
  }

  // ── natija ──
  function say(text, kind) {
    result.textContent = text;
    result.className = `fl-result fl-result--${kind}`;
    result.hidden = !text;
  }

  function syncButtons() {
    const locked = busy || rateUntil > Date.now();
    const full = code.value.replace("-", "").length === 8;
    approveBtn.disabled = locked || !full;
    denyBtn.disabled = locked || !full;
  }

  function lockRate() {
    rateUntil = Date.now() + RATE_MS;
    clearTimeout(rateTimer);
    rateTimer = setTimeout(() => { rateUntil = 0; syncButtons(); }, RATE_MS + 50);
  }

  async function submit(action) {
    if (busy) return;
    const userCode = code.value;
    const body = { user_code: userCode };
    if (action === "approve") {
      const n = name.value.trim();
      if (!n) { say("Qurilma nomini kiriting.", "error"); name.focus(); return; }
      body.name = n;
      const u = enterUrl.value.trim();
      if (u) body.enterUrl = u;
    }
    busy = true; syncButtons();
    const r = await api(`pair/${action}`, body);
    busy = false;
    if (r.status === 401) { close(); return onUnauthorized(); }
    if (r.status === 200) {
      const who = typeof r.data.name === "string" ? r.data.name : body.name;
      if (action === "approve") say(`"${who}" qo'shildi. Runner tokenni bir necha soniyada oladi va ro'yxatda paydo bo'ladi.`, "ok");
      else say("So'rov rad etildi. Runner token olmaydi.", "ok");
      code.value = ""; name.value = ""; enterUrl.value = ""; nameTouched = false;
      onChanged();
      refresh();
      code.focus();
    } else if (r.status === 404) {
      say("Kod noto'g'ri yoki muddati o'tgan (kod 10 daqiqa amal qiladi). Noutbuk ekranidagi kodni tekshiring yoki yangisini oling.", "error");
      code.focus();
    } else if (r.status === 409) {
      say(`"${body.name}" nomi band — boshqa nom tanlang.`, "error");
      name.focus();
    } else if (r.status === 429) {
      lockRate();
      say("Juda ko'p noto'g'ri kod. 1 daqiqadan keyin qayta urinib ko'ring.", "warn");
    } else if (r.status === 400) {
      say(errText(r.data) ? `Ma'lumot noto'g'ri: ${errText(r.data)}` : "Ma'lumot noto'g'ri.", "error");
      (body.enterUrl && /url/i.test(errText(r.data)) ? enterUrl : name).focus();
    } else if (r.status === 0) {
      say("Hub bilan aloqa yo'q.", "error");
    } else {
      say(`Bajarilmadi (HTTP ${r.status}).`, "error");
    }
    syncButtons();
  }

  // ── dialog ──
  function open() {
    say("", "ok");
    $("pair-cmd").textContent = `npm run fleet:pair -- ${location.origin.replace(/^http/, "ws")}`;
    code.value = ""; name.value = ""; enterUrl.value = ""; nameTouched = false; rows = [];
    list.replaceChildren();
    $("pair-empty").hidden = true;
    syncButtons();
    dlg.showModal();
    code.focus();
    refresh();
  }
  function close() { clearTimeout(timer); if (dlg.open) dlg.close(); }

  code.addEventListener("input", () => { code.value = formatCode(code.value); suggestName(); syncButtons(); });
  name.addEventListener("input", () => { nameTouched = name.value !== ""; if (nameTouched) $("pair-name-src").hidden = true; });
  form.addEventListener("submit", (ev) => { ev.preventDefault(); submit("approve"); });
  denyBtn.addEventListener("click", () => submit("deny"));
  $("pair-close").addEventListener("click", close);
  dlg.addEventListener("close", () => clearTimeout(timer));

  // ── o'chirish (revoke) — tasdiq oynasi ──
  const rdlg = $("revoke-dialog");
  const rBtn = $("revoke-ok");
  let target = null, openerKey = null;

  function openRevoke(dev, from) {
    target = dev; openerKey = from && from.dataset ? from.dataset.key : null;
    $("revoke-name").textContent = dev.name || dev.id;
    $("revoke-error").hidden = true;
    rBtn.disabled = false;
    rdlg.showModal();
    $("revoke-cancel").focus();   // xavfli amal sukut fokusda emas
  }

  // Fokus qaytishi: karta 3 s poll'da qayta chiziladi (tugma yangi element), o'chirilgan bo'lsa — "Noutbuk qo'shish"ga
  rdlg.addEventListener("close", () => {
    const back = openerKey && [...document.querySelectorAll("[data-key]")].find((x) => x.dataset.key === openerKey);
    (back || $("pair-open")).focus();
    target = null; openerKey = null;
  });
  $("revoke-cancel").addEventListener("click", () => rdlg.close());
  rBtn.addEventListener("click", async () => {
    if (!target) return;
    const dev = target;
    rBtn.disabled = true;
    const r = await api("devices/revoke", { deviceId: dev.id });
    if (r.status === 401) { rdlg.close(); return onUnauthorized(); }
    if (r.status === 200 || r.status === 404) {
      openerKey = null;   // karta yo'qoladi — fokus "Noutbuk qo'shish"ga
      rdlg.close();
      notice(r.status === 200 ? `"${dev.name}" o'chirildi — runner uzildi.` : `"${dev.name}" allaqachon o'chirilgan.`, "ok");
      return onChanged();
    }
    const e = $("revoke-error");
    e.textContent = r.status ? `O'chirilmadi (HTTP ${r.status}${errText(r.data) ? ", " + errText(r.data, 80) : ""}).` : "Hub bilan aloqa yo'q.";
    e.hidden = false;
    rBtn.disabled = false;
  });

  return { open, openRevoke, close: () => { close(); if (rdlg.open) rdlg.close(); } };
}
