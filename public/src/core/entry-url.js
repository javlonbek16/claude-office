// Ochilish manzilidan bir martalik qismlarni ajratish (sof funksiya — testlanadi).
// Fleet "Kirish": /?office=<nom>#c=<kod>.
//  - office: ochilishdagi ofis nomzodi (last-office'dan ustun); ro'yxatda bo'lmasa ws.js uni e'tiborsiz qoldiradi.
//  - `#c=<kod>` (egasi kodi, bir martalik, 60 s) va `office` manzil satrida qolmasin: tarix/ekran va qayta yuklashda
//    foydalanuvchi keyin tanlagan ofis ustidan yozmasligi uchun. Boshqa parametrlar (demo, chars, …) saqlanadi.
export function parseEntryUrl({ pathname = "/", search = "", hash = "" }) {
  const params = new URLSearchParams(search);
  const office = params.get("office") || null;
  const code = hash.startsWith("#c=");
  if (!code && !params.has("office")) return { office, cleanUrl: null };
  params.delete("office");
  const q = params.toString();
  return { office, cleanUrl: pathname + (q ? "?" + q : "") + (code ? "" : hash) };
}
