// Egasi tokeni (Reliz B, docs/ops.md "Egasi tokeni"): QA vositalari uchun yordamchilar.
// Token qayerdan: OFFICE_OWNER_TOKEN_FILE → (sandbox bo'lsa) /tmp/qa-co/home/.config/cpanel/office-owner.token
//                 → $XDG_CONFIG_HOME|~/.config/cpanel/office-owner.token. Token hech qachon logga yoki argumentga yozilmaydi.
// Token topilmasa null — eski (tokensiz) server bilan ham ishlayveradi.
const fs = require("fs");
const os = require("os");
const path = require("path");

function tokenFile({ sandbox = false } = {}) {
  if (process.env.OFFICE_OWNER_TOKEN_FILE) return process.env.OFFICE_OWNER_TOKEN_FILE;
  if (sandbox) return (process.env.QA_SANDBOX_ROOT || "/tmp/qa-co") + "/home/.config/cpanel/office-owner.token";
  const xdg = process.env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config");
  return path.join(xdg, "cpanel", "office-owner.token");
}

function readToken(opts = {}) {
  try {
    const t = fs.readFileSync(tokenFile(opts), "utf8").trim();
    return /^[0-9a-f]{64}$/.test(t) ? t : null;
  } catch { return null; }
}

// WS/HTTP sarlavhalari: token bo'lsa X-Office-Token qo'shiladi
function authHeaders(opts = {}, extra = {}) {
  const t = readToken(opts);
  return t ? { ...extra, "X-Office-Token": t } : { ...extra };
}

// Brauzer: bir martalik kod olib `#c=<kod>` bilan ochish → `co_owner` cookie. Eski serverda (404/405) oddiy ochiladi.
// Qaytaradi: { mode: 'owner-cookie' | 'no-token' | 'legacy', status }
async function ownerGoto(page, url, opts = {}) {
  const t = readToken(opts);
  const base = new URL(url);
  if (!t) { await page.goto(url); return { mode: "no-token" }; }
  const r = await fetch(new URL("/owner/code", base).href, { method: "POST", headers: { "Content-Type": "application/json", "X-Office-Token": t }, body: "{}" });
  if (r.status === 404 || r.status === 405) { await page.goto(url); return { mode: "legacy", status: r.status }; }
  if (r.status !== 200) throw new Error(`/owner/code → ${r.status}`);
  const { code } = await r.json();
  await page.goto(`${base.origin}${base.pathname}${base.search}#c=${code}`);
  // owner.html POST /owner qiladi va sahifani yangilaydi — cookie paydo bo'lguncha kutamiz
  for (let i = 0; i < 40; i++) {
    const ck = await page.context().cookies(base.origin);
    if (ck.some((c) => c.name === "co_owner")) break;
    await new Promise((res) => setTimeout(res, 250));
  }
  await page.waitForLoadState("load");
  if (!page.url().startsWith(url.split("#")[0])) await page.goto(url);
  return { mode: "owner-cookie", status: 200 };
}

module.exports = { tokenFile, readToken, authHeaders, ownerGoto };
