// HTTP: statik fayllar (ETag/Last-Modified bilan 304), vendor fayllar (xterm, three.js whitelist), /health.
"use strict";

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { isLocalRequest } = require("./security");

const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml",
  ".glb": "model/gltf-binary", ".txt": "text/plain; charset=utf-8", ".woff2": "font/woff2", ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp", ".json": "application/json",
};

// URL yo'li -> root ichidagi fayl; root'dan tashqariga chiqsa null
function resolvePublic(root, pathname) {
  const rel = pathname === "/" ? "index.html" : pathname.slice(1);
  const file = path.normalize(path.join(root, rel));
  return file === root || file.startsWith(root + path.sep) ? file : null;
}

function notModified(req, etag, mtimeMs) {
  const inm = req.headers["if-none-match"];
  if (inm) {
    const bare = etag.replace(/^W\//, "");
    return inm.trim() === "*" || inm.split(",").some((t) => t.trim().replace(/^W\//, "") === bare);
  }
  const ims = Date.parse(req.headers["if-modified-since"] || "");
  return !Number.isNaN(ims) && Math.floor(mtimeMs / 1000) * 1000 <= ims;
}

// Asosiy ilova HTML'i uchun CSP (B5). Inline <script> lar (redirect, importmap) sha256 hash bilan ruxsat etiladi.
// connect-src 'self' — CSP3 bo'yicha shu host'dagi ws: ham kiradi (Chrome, Firefox). blob: — GLTFLoader GLB ichidagi teksturalarni blob: URL'dan fetch qiladi.
const CSP_HEADER = { report: "Content-Security-Policy-Report-Only", enforce: "Content-Security-Policy" };
const appCsp = (hashes) => [
  "default-src 'self'", `script-src 'self' 'wasm-unsafe-eval'${hashes.map((h) => ` '${h}'`).join("")}`, "connect-src 'self' blob:",
  "img-src 'self' data: blob:", "style-src 'self' 'unsafe-inline'", "worker-src 'self' blob:",
  "frame-ancestors 'none'", "base-uri 'none'", "object-src 'none'", "form-action 'self'",
].join("; ");

// src'siz har bir <script> tanasi (">" va "</script>" orasidagi aynan matn) uchun "sha256-<base64>"
function inlineScriptHashes(html) {
  const out = [];
  for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)) {
    if (/(?:^|\s)src\s*=/i.test(m[1])) continue;
    out.push("sha256-" + crypto.createHash("sha256").update(m[2], "utf8").digest("base64"));
  }
  return [...new Set(out)];
}

// Fayl bo'yicha kesh (size + mtimeMs): har so'rovda qayta o'qilmaydi
const hashCache = new Map();
function htmlHashes(file, st, cb) {
  const c = hashCache.get(file);
  if (c && c.size === st.size && c.mtimeMs === st.mtimeMs) return cb(null, c.hashes);
  fs.readFile(file, "utf8", (err, html) => {
    if (err) return cb(err);
    const hashes = inlineScriptHashes(html);
    hashCache.set(file, { size: st.size, mtimeMs: st.mtimeMs, hashes });
    cb(null, hashes);
  });
}

// csp — "report" | "enforce" | "off"; sarlavha faqat text/html javobga (304 ga ham) qo'yiladi
function serveFile(req, res, file, type, csp = "off") {
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) {
      res.writeHead(404);
      return res.end("topilmadi");
    }
    const ctype = type || TYPES[path.extname(file)] || "application/octet-stream";
    const send = (extra) => {
      const etag = `W/"${st.size}-${Math.floor(st.mtimeMs)}"`;
      const headers = { "Cache-Control": "no-cache", ETag: etag, "Last-Modified": new Date(st.mtimeMs).toUTCString(), ...extra };
      if (notModified(req, etag, st.mtimeMs)) {
        res.writeHead(304, headers);
        return res.end();
      }
      res.writeHead(200, { ...headers, "Content-Type": ctype, "Content-Length": st.size });
      if (req.method === "HEAD") return res.end();
      const stream = fs.createReadStream(file);
      stream.on("error", () => res.destroy());
      stream.pipe(res);
    };
    const cspHeader = CSP_HEADER[csp];
    if (!cspHeader || !ctype.startsWith("text/html")) return send({});
    htmlHashes(file, st, (e, hashes) => {
      if (e) {
        res.writeHead(404);
        return res.end("topilmadi");
      }
      send({ [cspHeader]: appCsp(hashes) });
    });
  });
}

// Barcha HTTP javoblari uchun (CSP — login sahifasida auth.js, asosiy ilova HTML'ida serveFile)
const SECURITY_HEADERS = { "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY", "Referrer-Policy": "no-referrer" };

// auth — mehmon rejimida { guestGate, preauthFile }; csp — config.CSP_MODE.
// owner — mehmon emas rejimida majburiy: server/owner.js createOwner() yoki aniq false (OFFICE_OWNER_TOKEN=off).
// health — server/health.js createHealth() (berilmasa /health doim "ok", JSON yo'q).
// remote — server/fleet-link.js createRemoteGate() yoki null (CO_FLEET_REMOTE_ORIGIN yo'q — xulq avvalgidek)
function createHttpHandler({ publicDir, xtermDir, threeDir, threeFiles, guest = false, auth = null, owner, port, csp = "enforce", health = null, remote = null }) {
  if (!guest && owner === undefined) throw new Error("createHttpHandler: owner berilmagan (egasi tokeni yoki aniq false)");
  // Noma'lum csp satri sarlavhasiz qolmasin (fail-closed): faqat aniq "off" o'chiradi
  if (csp !== "off" && !CSP_HEADER[csp]) csp = "enforce";
  const remoteOpen = (req, p) => ((req.method === "GET" || req.method === "HEAD") && (p === "/" || p === "/index.html"))
    || (req.method === "POST" && p === "/owner");
  const remoteAllowed = (req, url) => !!owner && remote.allows(req, { needOrigin: req.method !== "GET" && req.method !== "HEAD" })
    && (remoteOpen(req, url.pathname) || owner.cookieOk(req));
  return (req, res) => {
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.setHeader(k, v);
    // Mehmon emas (to'liq terminal) — faqat lokal so'rov, /health ham. Masofaviy (remote) — faqat createRemoteGate
    // tekshiruvidan o'tsa: cookie'siz faqat egasi sahifasi va POST /owner, qolgani — egasi cookie bilan
    const local = guest || isLocalRequest(req, port);
    if (!local && !remote) {
      res.writeHead(403);
      return res.end();
    }
    let url;
    // "//x" kabi yo'l protokolsiz URL deb o'qilmasin — yo'l har doim host'dan keyin qo'shiladi
    try { url = new URL(`http://localhost${req.url}`); } catch {
      res.writeHead(400);
      return res.end();
    }
    if (!local && !remoteAllowed(req, url)) {
      req.resume();
      res.writeHead(403);
      return res.end();
    }
    if (url.pathname === "/health" || url.pathname === "/health.json") {
      const full = url.pathname === "/health.json" || url.searchParams.get("full") === "1";
      // JSON faqat egasi rejimida (lokal so'rov); mehmon rejimida yo'q, oddiy /health esa doim "ok"
      if (full && (guest || !health)) {
        res.writeHead(404);
        return res.end();
      }
      if (guest || !health) return res.end("ok");
      const h = health();
      // Oddiy /health doim 200 (curl -f bilan "server tirikmi" tekshiruvlari buzilmasin), holat — tanada.
      // JSON: "fail" da 503
      if (!full) return res.end(h.status);
      res.writeHead(h.status === "fail" ? 503 : 200, { "Content-Type": "application/json", "Cache-Control": "no-store" });
      return res.end(JSON.stringify(h));
    }
    // Frontend uchun kirish holati: WS upgrade bilan bir xil tekshiruv; mehmon rejimida ham kirishsiz ochiq
    if (url.pathname === "/auth/status" && (req.method === "GET" || req.method === "HEAD")) {
      const ok = guest ? !!auth.guestAuthed(req) : owner ? owner.authed(req) : true;
      res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" });
      return res.end(req.method === "HEAD" ? undefined : JSON.stringify({ mode: guest ? "guest" : "owner", ok }));
    }
    if (!guest && owner && owner.handle(req, res, url)) return;
    if (guest) {
      // Egasi yo'llari mehmon rejimida yo'q (ofis boshqaruv CLI 404 da oddiy URL'ga qaytadi)
      if (url.pathname === "/owner" || url.pathname === "/owner/code") {
        req.resume();
        res.writeHead(404);
        return res.end();
      }
      // login sahifasi uchun ochiq fayllar (shriftlar, uslublar, ikonalar) — qolgani parol ortida
      const pre = auth.preauthFile(req);
      const preFile = pre && resolvePublic(publicDir, "/" + pre.rel);
      if (preFile) return serveFile(req, res, preFile, pre.type);
      if (auth.guestGate(req, res, url)) return;
    }
    if (url.pathname === "/vendor/xterm.js") return serveFile(req, res, path.join(xtermDir, "lib", "xterm.js"));
    if (url.pathname === "/vendor/xterm.css") return serveFile(req, res, path.join(xtermDir, "css", "xterm.css"));
    if (url.pathname.startsWith("/vendor/three/")) {
      const key3 = url.pathname.slice("/vendor/three/".length);
      const rel3 = Object.prototype.hasOwnProperty.call(threeFiles, key3) && threeFiles[key3];
      if (!rel3) { res.writeHead(404); return res.end(); }
      return serveFile(req, res, path.join(threeDir, rel3));
    }
    const file = resolvePublic(publicDir, url.pathname);
    if (!file) {
      res.writeHead(403);
      return res.end();
    }
    serveFile(req, res, file, undefined, csp);
  };
}

module.exports = { createHttpHandler, resolvePublic, serveFile, notModified, inlineScriptHashes, appCsp, TYPES, SECURITY_HEADERS };
