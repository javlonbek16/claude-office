// Devordagi brend belgisi (white-label): sukut bo'sh (tijoriy build'da kompaniya nomi yo'q), noto'g'ri sozlama — xato emas.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { normalizeBrand, brandVisible, checkLogoBlob, NAME_MAX, LOGO_MAX_BYTES } from "../../public/src/scene/world/brand.js";

const ROOT = new URL("../../", import.meta.url).pathname;

test("sukut public/config/brand.json bo'sh — belgi ko'rinmaydi", () => {
  const b = normalizeBrand(JSON.parse(fs.readFileSync(path.join(ROOT, "public/config/brand.json"), "utf8")));
  assert.deepEqual(b, { name: "", accent: "", logo: "", warnings: [] });
  assert.equal(brandVisible(b), false);
});

test("yangi sahna kodida kompaniya nomi qattiq yozilmagan (legacy — ADR-0016, tegilmaydi)", () => {
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? (e.name === "legacy" ? [] : walk(path.join(d, e.name))) : [path.join(d, e.name)]));
  const hits = walk(path.join(ROOT, "public/src/scene")).filter((f) => /ISHONCH/i.test(fs.readFileSync(f, "utf8")));
  assert.deepEqual(hits, []);
});

test("normalizeBrand: to'g'ri qiymatlar", () => {
  const b = normalizeBrand({ name: "  Acme   Labs ", accent: "#0af", logo: "config/logo.webp" });
  assert.deepEqual(b, { name: "Acme Labs", accent: "#0af", logo: "config/logo.webp", warnings: [] });
  assert.ok(brandVisible(b));
  assert.ok(brandVisible(normalizeBrand({ logo: "config/l.png" })), "faqat logo ham yetadi");
});

test("normalizeBrand: noto'g'ri maydonlar tashlanadi, ogohlantirish bor, xato otilmaydi", () => {
  for (const raw of [null, undefined, 5, "x", []]) assert.doesNotThrow(() => normalizeBrand(raw));
  assert.ok(normalizeBrand([]).warnings.length);
  const b = normalizeBrand({ name: 42, accent: "red", logo: "https://evil.example/x.png" });
  assert.deepEqual([b.name, b.accent, b.logo], ["", "", ""]);
  assert.equal(b.warnings.length, 3);
  for (const logo of ["../server.js", "/etc/x.png", "config/logo.svg", "config/../../x.png", "javascript:alert(1).png"]) assert.equal(normalizeBrand({ logo }).logo, "", logo);
  const long = normalizeBrand({ name: "A".repeat(80) });
  assert.equal(long.name.length, NAME_MAX); assert.ok(long.warnings.length);
});

test("normalizeBrand: uzunlik kod nuqtasida — kirill va emoji (deploy.sh bilan bir xil), surrogat bo'linmaydi", () => {
  const cyr = "Ж".repeat(NAME_MAX), emo = "😀".repeat(NAME_MAX);
  for (const name of [cyr, emo]) { const b = normalizeBrand({ name }); assert.equal(b.name, name); assert.equal(b.warnings.length, 0); }
  for (const name of [cyr + "Ж", emo + "😀", "a" + emo]) {
    const b = normalizeBrand({ name });
    assert.equal(Array.from(b.name).length, NAME_MAX, name);
    assert.ok(!/[\uD800-\uDFFF]/u.test(b.name), "yolg'iz surrogat qolmasin");
    assert.ok(b.warnings.length);
  }
});

test("checkLogoBlob: tur va hajm chegarasi", () => {
  assert.ok(checkLogoBlob(1000, "image/png").ok);
  assert.ok(!checkLogoBlob(1000, "image/svg+xml").ok);
  assert.ok(!checkLogoBlob(LOGO_MAX_BYTES + 1, "image/webp").ok);
  assert.ok(!checkLogoBlob(0, "image/png").ok);
});

test("build.sh: sukut brand.json bo'sh, CO_BRAND_NAME bilan nom yoziladi", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "co-brand-"));
  try {
    const run = (name, env) => {
      const out = path.join(tmp, name);
      const r = spawnSync(path.join(ROOT, "build.sh"), [out], { env: { ...process.env, CO_BRAND_NAME: "", CO_BRAND_LOGO: "", CO_BRAND_ACCENT: "", ...env }, encoding: "utf8" });
      assert.equal(r.status, 0, r.stderr);
      return JSON.parse(fs.readFileSync(path.join(out, "public/config/brand.json"), "utf8"));
    };
    assert.equal(run("plain", {}).name, "");
    const b = run("named", { CO_BRAND_NAME: 'ISHONCH "IT"', CO_BRAND_ACCENT: "#F0916B" });
    assert.deepEqual(b, { name: 'ISHONCH "IT"', accent: "#F0916B", logo: "" });
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});
