// HTTP: statik fayllar (ETag/Last-Modified bilan 304), vendor fayllar (xterm, three.js whitelist), /health.
"use strict";

const fs = require("fs");
const path = require("path");

const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml",
  ".glb": "model/gltf-binary", ".txt": "text/plain; charset=utf-8", ".woff2": "font/woff2", ".jpg": "image/jpeg",
  ".webp": "image/webp", ".json": "application/json",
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

function serveFile(req, res, file, type) {
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) {
      res.writeHead(404);
      return res.end("topilmadi");
    }
    const etag = `W/"${st.size}-${Math.floor(st.mtimeMs)}"`;
    const headers = { "Cache-Control": "no-cache", ETag: etag, "Last-Modified": new Date(st.mtimeMs).toUTCString() };
    if (notModified(req, etag, st.mtimeMs)) {
      res.writeHead(304, headers);
      return res.end();
    }
    res.writeHead(200, { ...headers, "Content-Type": type || TYPES[path.extname(file)] || "application/octet-stream", "Content-Length": st.size });
    if (req.method === "HEAD") return res.end();
    const stream = fs.createReadStream(file);
    stream.on("error", () => res.destroy());
    stream.pipe(res);
  });
}

// So'rov to'g'ridan-to'g'ri shu kompyuterdan: proxy sarlavhalari yo'q va Host aynan 127.0.0.1/localhost/[::1]:<port>.
// Lokal reverse proxy (Tailscale Funnel va h.k.) orqali kelgan so'rov terminalga yetmasin.
// port — server porti (berilmasa so'rov kelgan lokal port)
const PROXY_HEADERS = new Set(["x-forwarded-for", "x-forwarded-host", "x-forwarded-proto", "forwarded", "x-real-ip", "via"]);
function isLocalRequest(req, port = req.socket && req.socket.localPort) {
  if (Object.keys(req.headers).some((h) => PROXY_HEADERS.has(h) || h.startsWith("tailscale-"))) return false;
  const m = /^(127\.0\.0\.1|localhost|\[::1\]):(\d+)$/.exec(typeof req.headers.host === "string" ? req.headers.host : "");
  return !!m && port != null && m[2] === String(port);
}

// auth — mehmon rejimida { guestGate, preauthFile }
function createHttpHandler({ publicDir, xtermDir, threeDir, threeFiles, guest = false, auth = null, port }) {
  return (req, res) => {
    // Mehmon emas (to'liq terminal) — faqat lokal so'rov, /health ham
    if (!guest && !isLocalRequest(req, port)) {
      res.writeHead(403);
      return res.end();
    }
    let url;
    // "//x" kabi yo'l protokolsiz URL deb o'qilmasin — yo'l har doim host'dan keyin qo'shiladi
    try { url = new URL(`http://localhost${req.url}`); } catch {
      res.writeHead(400);
      return res.end();
    }
    if (url.pathname === "/health") return res.end("ok");
    if (guest) {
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
    serveFile(req, res, file);
  };
}

module.exports = { createHttpHandler, resolvePublic, serveFile, notModified, isLocalRequest, TYPES };
