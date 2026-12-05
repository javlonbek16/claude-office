"use strict";
// Jonli build profili (~/.config/claude-office/build.env, sandbox HOME'da): oq ro'yxat, source qilinmaydi, env ustun,
// xato qator — fail-closed. Tez yo'llar: dry-run (smoke'siz) va --ref dt-envdump (build.sh env'ni yozib 3 bilan chiqadi)
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const h = require("./harness");

const writeEnv = (sb, text) => { fs.mkdirSync(path.dirname(sb.buildEnv), { recursive: true }); fs.writeFileSync(sb.buildEnv, text); };
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

test("build profile: build.env applied in dry-run, explicit env wins, $(...)/backticks are literal and never executed", async (t) => {
  const sb = await h.makeSandbox(t);
  const marker = path.join(sb.root, "pwned");
  writeEnv(sb, `# jonli profil\n\nCO_CHARACTER_PACK=ow\nCO_BRAND_LOGO="Ofis $(touch ${marker}) \`touch ${marker}2\` $HOME"\nCO_BRAND_ACCENT=#112233\n`);
  const before = h.snapshot(sb.root, [sb.qaRoot]);

  const r = await h.runDeploy(sb, []);
  assert.equal(r.code, 0, r.all);
  assert.match(r.stdout, new RegExp(`^Build profili \\(${esc(sb.buildEnv)}\\):$`, "m"));
  assert.match(r.stdout, /^ {2}CO_CHARACTER_PACK=ow \(build\.env:3\)$/m);
  assert.match(r.stdout, new RegExp(`^  CO_BRAND_LOGO=Ofis ${esc(`$(touch ${marker}) \`touch ${marker}2\` $HOME`)} \\(build\\.env:4\\)$`, "m"));
  assert.match(r.stdout, /^ {2}CO_BRAND_ACCENT=#112233 \(build\.env:5\)$/m);
  assert.match(r.stdout, /^ {2}CO_BRAND_NAME= \(sukut\)$/m);
  assert.match(r.stdout, /\[dry-run\] env CO_BRAND_ACCENT=#112233 CO_BRAND_LOGO=\S+.* CO_CHARACTER_PACK=ow \S*build\.sh /);
  assert.ok(!fs.existsSync(marker) && !fs.existsSync(marker + "2"), "value was executed");
  assert.deepEqual(h.snapshot(sb.root, [sb.qaRoot]), before, "dry-run changed the sandbox");

  // Muhitda berilgan kalit (bo'sh ham) fayldagidan ustun
  const e = await h.runDeploy(sb, [], { env: { CO_CHARACTER_PACK: "quaternius-ubc", CO_BRAND_ACCENT: "" } });
  assert.equal(e.code, 0, e.all);
  assert.match(e.stdout, /^ {2}CO_CHARACTER_PACK=quaternius-ubc \(env; build\.env:3 e'tiborsiz\)$/m);
  assert.match(e.stdout, /^ {2}CO_BRAND_ACCENT= \(env; build\.env:5 e'tiborsiz\)$/m);
  assert.match(e.stdout, /\[dry-run\] env CO_BRAND_LOGO=\S+.* CO_CHARACTER_PACK=quaternius-ubc \S*build\.sh /);
  assert.doesNotMatch(e.stdout, /CO_BRAND_ACCENT=#/);
});

test("build profile: --ref path — values (file + env override) reach build.sh literally and the real build uses the pack", async (t) => {
  const sb = await h.makeSandbox(t);
  const marker = path.join(sb.root, "pwned");
  const dump = path.join(sb.root, "build-env.txt");
  writeEnv(sb, `CO_CHARACTER_PACK='ow'\nCO_BRAND_LOGO=a $(touch ${marker}) \`touch ${marker}\`\nCO_BRAND_ACCENT=#111111\nCO_BRAND_NAME=Ofis "Bir"\n`);
  const r = await h.runDeploy(sb, ["--ref", "dt-envdump", "--dry-run", "--with-smoke"],
    { env: { CO_BRAND_ACCENT: "#222", DEPLOY_TEST_ENV_DUMP: dump } });
  assert.equal(r.code, 3, r.all);
  assert.equal(fs.readFileSync(dump, "utf8"),
    `CO_BRAND_ACCENT=#222\nCO_BRAND_LOGO=a $(touch ${marker}) \`touch ${marker}\`\nCO_BRAND_NAME=Ofis "Bir"\nCO_CHARACTER_PACK=ow\n`);
  assert.match(r.stdout, /^packs: faol=ow /m);
  assert.ok(!fs.existsSync(marker), "value was executed");
  assert.deepEqual(h.calls(sb), []);
  assert.deepEqual(h.leftoverTmp(sb), []);
});

test("build profile: normal path passes the pack to the real build.sh (unknown pack id stops the staging build)", async (t) => {
  const sb = await h.makeSandbox(t);
  writeEnv(sb, "CO_CHARACTER_PACK=dt-nopack\n");
  const r = await h.runDeploy(sb, ["--dry-run", "--with-smoke"]);
  assert.notEqual(r.code, 0, r.all);
  assert.match(r.stdout, /\+ env CO_CHARACTER_PACK=dt-nopack \S*build\.sh /);
  assert.match(r.stderr, /packs: --active dt-nopack: bunday paket yo'q/);
  assert.doesNotMatch(r.all, /Staging smoke: OK/);
  assert.deepEqual(h.leftoverTmp(sb), []);
});

test("build profile: unknown key / malformed / duplicate / bad value — rejected with file:line, nothing changed (also --apply)", async (t) => {
  const sb = await h.makeSandbox(t);
  h.stub(sb, "start");
  h.resetCalls(sb);
  const livePid = h.readPid(h.livePidFile(sb));
  const marker = path.join(sb.root, "pwned");
  for (const [text, re] of [
    ["CO_CHARACTER_PACK=ow\nOFFICE_PORT=7788\n", /build\.env:2: noma'lum kalit OFFICE_PORT/],
    ["export CO_CHARACTER_PACK=ow\n", /build\.env:1: noto'g'ri qator/],
    ["  CO_CHARACTER_PACK=ow\n", /build\.env:1: noto'g'ri qator/],
    ["# izoh\nCO_CHARACTER_PACK\n", /build\.env:2: noto'g'ri qator/],
    ["CO_BRAND_NAME=a\nCO_BRAND_NAME=b\n", /build\.env:2: CO_BRAND_NAME takror \(birinchisi \S*build\.env:1\)/],
    [`CO_CHARACTER_PACK=$(touch ${marker})\n`, /build\.env:1: CO_CHARACTER_PACK yaroqsiz/],
    [`CO_CHARACTER_PACK=\`touch ${marker}\`\n`, /build\.env:1: CO_CHARACTER_PACK yaroqsiz/],
    ["CO_BRAND_ACCENT=red\n", /build\.env:1: CO_BRAND_ACCENT yaroqsiz/],
    [`CO_BRAND_NAME=${"a".repeat(33)}\n`, /build\.env:1: CO_BRAND_NAME yaroqsiz.*32 belgidan uzun/],
    ["CO_BRAND_NAME=\"abc\n", /build\.env:1: CO_BRAND_NAME qiymatida juftsiz qo'shtirnoq/],
    ["CO_CHARACTER_PACK=ow\r\n", /build\.env:1: CR belgisi/],
  ]) {
    writeEnv(sb, text);
    const before = h.snapshot(sb.root, [sb.qaRoot]);
    for (const args of [[], ["--apply", "--yes"]]) {
      const what = `${JSON.stringify(text)} ${args.join(" ")}`;
      const r = await h.runDeploy(sb, args);
      assert.equal(r.code, 1, `${what}\n${r.all}`);
      assert.match(r.stderr, new RegExp(`XATO: ${esc(sb.buildEnv)}:\\d+: `), what);
      assert.match(r.stderr, re, what);
      assert.doesNotMatch(r.stdout, /Staging build|Bog'liqliklar/, what);
      assert.deepEqual(h.snapshot(sb.root, [sb.qaRoot]), before, `${what}: sandbox changed`);
      assert.deepEqual(h.calls(sb), [], `${what}: cpanel-office called`);
      assert.deepEqual(h.listenPids(sb.port), [livePid], `${what}: live pid`);
    }
  }
  assert.ok(!fs.existsSync(marker), "value was executed");
  // Muhitdagi yaroqsiz qiymat ham rad etiladi
  fs.rmSync(sb.buildEnv);
  const r = await h.runDeploy(sb, [], { env: { CO_CHARACTER_PACK: "../x" } });
  assert.equal(r.code, 1, r.all);
  assert.match(r.stderr, /muhitdagi CO_CHARACTER_PACK yaroqsiz/);
});

test("build profile: CO_BRAND_NAME limit equals brand.js NAME_MAX (deploy rejects what the scene would truncate)", () => {
  const root = path.join(__dirname, "..", "..");
  const nameMax = Number(/export const NAME_MAX = (\d+);/.exec(fs.readFileSync(path.join(root, "public/src/scene/world/brand.js"), "utf8"))[1]);
  const limit = Number(/CO_BRAND_NAME\)(?:(?!;;)[\s\S])*?\[ "\$\(cp_len "\$v"\)" -le (\d+) \]/.exec(fs.readFileSync(path.join(root, "tools/build-values.sh"), "utf8"))[1]);
  assert.equal(limit, nameMax);
});

test("build profile: CO_BRAND_NAME counted in code points regardless of locale (Cyrillic/emoji 32 ok, 33 rejected — same as brand.js)", async (t) => {
  const sb = await h.makeSandbox(t);
  for (const ch of ["Ж", "😀"]) {
    for (const LC_ALL of ["C", "C.UTF-8"]) {
      writeEnv(sb, `CO_BRAND_NAME=${ch.repeat(32)}\n`);
      const ok = await h.runDeploy(sb, [], { env: { LC_ALL } });
      assert.equal(ok.code, 0, `${ch} x32 ${LC_ALL}\n${ok.all}`);
      writeEnv(sb, `CO_BRAND_NAME=${ch.repeat(33)}\n`);
      const bad = await h.runDeploy(sb, [], { env: { LC_ALL } });
      assert.equal(bad.code, 1, `${ch} x33 ${LC_ALL}\n${bad.all}`);
      assert.match(bad.stderr, /CO_BRAND_NAME yaroqsiz — 32 belgidan uzun/);
    }
  }
  // Yaroqsiz UTF-8 (yolg'iz davom baytlari cp_len'da 0 sanalardi) — rad etiladi
  for (const bytes of [Buffer.alloc(200, 0x80), Buffer.from([0x61, 0xc0, 0xaf]), Buffer.from([0xed, 0xa0, 0x80])]) {
    writeEnv(sb, Buffer.concat([Buffer.from("CO_BRAND_NAME="), bytes, Buffer.from("\n")]));
    const r = await h.runDeploy(sb, [], { env: { LC_ALL: "C" } });
    assert.equal(r.code, 1, r.all);
    assert.match(r.stderr, /CO_BRAND_NAME yaroqsiz — yaroqli UTF-8 emas/);
  }
});

test("build profile: no build.env — one line, build.sh command unchanged", async (t) => {
  const sb = await h.makeSandbox(t);
  const r = await h.runDeploy(sb, []);
  assert.equal(r.code, 0, r.all);
  assert.match(r.stdout, new RegExp(`^Build profili: ${esc(sb.buildEnv)} yo'q — sukut$`, "m"));
  assert.doesNotMatch(r.stdout, /CO_CHARACTER_PACK|CO_BRAND_/);
  assert.match(r.stdout, /\[dry-run\] \/\S*\/build\.sh \/tmp\/co-build-/);
});
