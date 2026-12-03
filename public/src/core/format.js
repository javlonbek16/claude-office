// Token soni: 1234567 -> "1.2M", 45600 -> "46k"
export function fmtTok(n) {
  n = n || 0;
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `${Math.round(n / 1e3)}k`;
  return String(n);
}

// "cp-warehouse" -> "warehouse"
export const officeName = (sess) => String(sess || "").replace(/^cp-/, "");

// Bildirishnoma vaqti: bugun bo'lsa faqat soat, aks holda sana + soat
export function fmtNotifTime(ts, now = new Date()) {
  const when = new Date(ts * 1000);
  const today = when.toDateString() === now.toDateString();
  return `${today ? "" : when.toLocaleDateString("uz-UZ") + " "}${when.toLocaleTimeString("uz-UZ", { hour: "2-digit", minute: "2-digit" })}`;
}

// DOM element yaratish yordamchisi
export function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}
