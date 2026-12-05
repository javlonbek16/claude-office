"use strict";
// build.sh chiqish papkasi himoyasi (T-11): rm -rf dan oldin xavfli yo'llar rad etiladi.
// Xavfsizlik: build.sh nusxasi soxta manba papkada ishga tushadi va PATH boshida soxta rm turadi — himoya
// ishlamasa ham haqiqiy hech narsa o'chirilmaydi, faqat belgi fayli paydo bo'ladi (test yiqiladi).
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");

const REPO = path.resolve(__dirname, "../..");

function sandbox(t) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "co-build-guard-")));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const src = path.join(root, "work", "src");
  const home = path.join(root, "home");
  const bin = path.join(root, "bin");
  for (const d of [src, home, bin]) fs.mkdirSync(d, { recursive: true });
  fs.copyFileSync(path.join(REPO, "build.sh"), path.join(src, "build.sh"));
  fs.chmodSync(path.join(src, "build.sh"), 0o755);
  fs.mkdirSync(path.join(src, "tools"));
  fs.copyFileSync(path.join(REPO, "tools", "build-values.sh"), path.join(src, "tools", "build-values.sh"));
  const marker = path.join(root, "rm-called");
  fs.writeFileSync(path.join(bin, "rm"), `#!/bin/sh\nprintf '%s\\n' "$*" >>"${marker}"\nexit 97\n`, { mode: 0o755 });
  const run = (args, { cwd = root, env = {} } = {}) => {
    try { fs.rmSync(marker, { force: true }); } catch {}
    const r = spawnSync("bash", [path.join(src, "build.sh"), ...args], {
      cwd, encoding: "utf8", env: { ...process.env, HOME: home, PATH: `${bin}:${process.env.PATH}`, ...env },
    });
    return { code: r.status, stderr: r.stderr, rmCalled: fs.existsSync(marker) };
  };
  return { root, src, home, run };
}

test("build.sh: xavfli chiqish papkasi rad etiladi, rm chaqirilmaydi", (t) => {
  const sb = sandbox(t);
  fs.symlinkSync(sb.home, path.join(sb.root, "home-link"));
  fs.symlinkSync(sb.src, path.join(sb.root, "src-link"));
  const cases = [
    ["/"], ["//"], ["/."], ["/tmp/.."],
    [sb.home], [sb.home + "/"], [path.join(sb.home, "x", "..")], [path.join(sb.root, "home-link")],
    [sb.src], [path.join(sb.root, "src-link")], [path.join(sb.src, "..")], [path.join(sb.root, "work")], [sb.root],
    ["--commercial", sb.src],
    // repo ichidagi papkalar (dist/ dan tashqari)
    ...[".git", "server", "public", "tools", "test", "dist-x", path.join("x", "dist"), path.join("dist", "..", "server")].map((d) => [path.join(sb.src, d)]),
  ];
  for (const args of cases) {
    const r = sb.run(args);
    assert.equal(r.code, 2, `${args.join(" ")}: ${r.stderr}`);
    assert.match(r.stderr, /xavfli, rad etildi/, args.join(" "));
    assert.equal(r.rmCalled, false, `${args.join(" ")}: rm chaqirildi`);
  }
  // nisbiy yo'l: manba papkaning o'zidan "." va ".."
  for (const rel of [".", ".."]) {
    const r = sb.run([rel], { cwd: sb.src });
    assert.equal(r.code, 2, `${rel}: ${r.stderr}`);
    assert.equal(r.rmCalled, false, rel);
  }
  // $HOME ning ota papkasi (src $HOME tashqarisida bo'lsa ham)
  const home2 = path.join(sb.root, "h2", "home");
  fs.mkdirSync(home2, { recursive: true });
  for (const out of [path.join(sb.root, "h2"), home2]) {
    const r = sb.run([out], { env: { HOME: home2 } });
    assert.equal(r.code, 2, `${out}: ${r.stderr}`);
    assert.equal(r.rmCalled, false, out);
  }
  // HOME bo'sh/yo'q — uy papkasi os.userInfo() dan olinadi (o'zi va ota papkasi rad)
  const uh = os.userInfo().homedir;
  for (const out of [uh, path.dirname(uh)]) {
    const r = sb.run([out], { env: { HOME: "" } });
    assert.equal(r.code, 2, `${out}: ${r.stderr}`);
    assert.equal(r.rmCalled, false, out);
  }
  // bo'sh argument va argumentsiz — rm yo'q
  for (const args of [[""], []]) {
    const r = sb.run(args);
    assert.notEqual(r.code, 0);
    assert.equal(r.rmCalled, false, JSON.stringify(args));
  }
});

test("build.sh: oddiy chiqish papkasi himoyadan o'tadi (rm gacha yetadi)", (t) => {
  const sb = sandbox(t);
  for (const out of [path.join(sb.root, "dist"), path.join(sb.root, "new", "deep", "dist"), path.join(sb.src, "dist"), path.join(sb.src, "dist", "sub"), path.join(sb.home, "build")]) {
    const r = sb.run([out]);
    assert.equal(r.rmCalled, true, `${out}: ${r.stderr}`);
    assert.equal(r.code, 97, r.stderr);
  }
});

test("build.sh: mavjud papka — faqat bo'sh yoki .co-build belgili bo'lsa yoziladi (5-band)", (t) => {
  const sb = sandbox(t);
  const p = (n) => path.join(sb.root, n);
  // ruxsat: bo'sh papka, belgili papka (ichida boshqa narsa bo'lsa ham)
  fs.mkdirSync(p("empty"));
  fs.mkdirSync(p("marked"));
  fs.writeFileSync(p("marked/.co-build"), "x\n");
  fs.writeFileSync(p("marked/server.js"), "old\n");
  for (const n of ["empty", "marked"]) {
    const r = sb.run([p(n)]);
    assert.equal(r.rmCalled, true, `${n}: ${r.stderr}`);
  }
  // rad: belgisiz to'la papka, yashirin fayl bilan ham; fayl; papkaga symlink; belgi — symlink yoki papka
  fs.mkdirSync(p("full"));
  fs.writeFileSync(p("full/secret.txt"), "keep\n");
  fs.mkdirSync(p("hidden"));
  fs.writeFileSync(p("hidden/.env"), "keep\n");
  fs.writeFileSync(p("afile"), "keep\n");
  fs.symlinkSync(p("empty"), p("link-empty"));
  fs.mkdirSync(p("marklink"));
  fs.writeFileSync(p("marklink/data"), "keep\n");
  fs.symlinkSync(p("marked/.co-build"), p("marklink/.co-build"));
  fs.mkdirSync(p("markdir/.co-build"), { recursive: true });
  fs.symlinkSync(p("marked"), p("link-marked"));
  for (const n of ["full", "hidden", "afile", "link-empty", "link-empty/", "link-empty//", "link-marked/", "marklink", "markdir"]) {
    const r = sb.run([p(n)]);
    assert.equal(r.code, 2, `${n}: ${r.stderr}`);
    assert.match(r.stderr, /rad etildi/, n);
    assert.equal(r.rmCalled, false, `${n}: rm chaqirildi`);
  }
  // ichidagilar xabarda sanab chiqilmaydi
  assert.doesNotMatch(sb.run([p("full")]).stderr, /secret\.txt/);
  // o'qib bo'lmaydigan papka — rad (root'da chmod ishlamaydi)
  if (process.getuid && process.getuid() !== 0) {
    fs.mkdirSync(p("locked"));
    fs.writeFileSync(p("locked/x"), "keep\n");
    fs.chmodSync(p("locked"), 0o000);
    let r;
    try { r = sb.run([p("locked")]); } finally { fs.chmodSync(p("locked"), 0o755); }
    assert.equal(r.code, 2, r.stderr);
    assert.equal(r.rmCalled, false);
  }
});

test("build.sh: build profili qiymatlari deploy.sh bilan bir xil tekshiriladi (CO_BRAND_NAME ≤ 32 kod nuqtasi), rm chaqirilmaydi", (t) => {
  const sb = sandbox(t);
  const bad = [
    [{ CO_BRAND_NAME: "a".repeat(33) }, /CO_BRAND_NAME yaroqsiz — 32 belgidan uzun/],
    [{ CO_BRAND_NAME: "Ж".repeat(33), LC_ALL: "C" }, /CO_BRAND_NAME yaroqsiz — 32 belgidan uzun/],
    [{ CO_BRAND_NAME: "😀".repeat(33) }, /CO_BRAND_NAME yaroqsiz — 32 belgidan uzun/],
    [{ CO_BRAND_NAME: "a\tb" }, /CO_BRAND_NAME yaroqsiz — boshqaruv belgisi bor/],
    [{ CO_BRAND_ACCENT: "red" }, /CO_BRAND_ACCENT yaroqsiz/],
    [{ CO_CHARACTER_PACK: "../x" }, /CO_CHARACTER_PACK yaroqsiz/],
  ];
  for (const [env, re] of bad) {
    const r = sb.run([path.join(sb.root, "out")], { env });
    assert.equal(r.code, 2, `${JSON.stringify(env)}: ${r.stderr}`);
    assert.match(r.stderr, re);
    assert.equal(r.rmCalled, false, JSON.stringify(env));
  }
  // Chegarada (32 kod nuqtasi, har locale) — qiymat o'tadi, keyingi tekshiruvga (chiqish papkasi himoyasi) yetib boradi
  for (const env of [{ CO_BRAND_NAME: "Ж".repeat(32), LC_ALL: "C" }, { CO_BRAND_NAME: "😀".repeat(32) }]) {
    const r = sb.run(["/"], { env });
    assert.equal(r.code, 2, r.stderr);
    assert.match(r.stderr, /xavfli, rad etildi/);
  }
});
