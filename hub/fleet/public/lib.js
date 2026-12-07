// Fleet panel: umumiy yordamchilar — hub API chaqiruvi va DOM quruvchi.
// Ma'lumot faqat textContent orqali chiqadi (innerHTML yo'q).

export const $ = (id) => document.getElementById(id);

export function h(tag, cls, text) {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text != null) el.textContent = String(text);
  return el;
}

// Javob: {status, data}. Tarmoq xatosi — status 0. POST — JSON (hub Content-Type va Origin'ni tekshiradi).
export async function api(path, body) {
  const opt = { method: body ? "POST" : "GET", credentials: "same-origin", cache: "no-store", headers: {} };
  if (body) { opt.headers["Content-Type"] = "application/json"; opt.body = JSON.stringify(body); }
  let res;
  try { res = await fetch("/fleet/api/" + path, opt); } catch { return { status: 0, data: {} }; }
  let data = {};
  if ((res.headers.get("content-type") || "").includes("application/json")) {
    try { data = (await res.json()) || {}; } catch { data = {}; }
  }
  return { status: res.status, data };
}

// Server xato matni (message/error) — qisqartirilgan, faqat satr
export function errText(data, max = 160) {
  const m = data && (typeof data.message === "string" ? data.message : typeof data.error === "string" ? data.error : "");
  return m ? m.slice(0, max) : "";
}
