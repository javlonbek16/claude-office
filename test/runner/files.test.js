"use strict";
// runner/cpanel: 19 ta fayl bor, bajariladigan, *.bak* yo'q; bash -n / py_compile sintaksis tekshiruvi
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");
const { CPANEL, FILES, SYS_PATH, isPython } = require("./helpers");

const env = { PATH: SYS_PATH, LANG: "C.UTF-8" };

test("runner/cpanel: 19 ta skript bor, bajariladigan (cpanel-lib — source qilinadi, asl nusxada 644), *.bak* yo'q", () => {
  const names = fs.readdirSync(CPANEL);
  assert.deepEqual(names.filter((n) => n.includes(".bak")), []);
  for (const f of FILES) {
    const st = fs.statSync(path.join(CPANEL, f));
    assert.ok(st.isFile(), f);
    if (f !== "cpanel-lib") assert.ok(st.mode & 0o100, `${f} bajariladigan emas`);
  }
  assert.deepEqual(names.filter((n) => n.startsWith("cpanel")).sort(), [...FILES].sort(), "ortiqcha yoki yetishmayotgan skript");
});

for (const f of FILES) {
  const file = path.join(CPANEL, f);
  if (isPython(file)) {
    test(`${f}: python3 py_compile`, (t) => {
      const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cpanel-pyc-"));
      t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
      const r = spawnSync("python3", ["-c", "import py_compile,sys; py_compile.compile(sys.argv[1], cfile=sys.argv[2], doraise=True)",
        file, path.join(tmp, "out.pyc")], { env, encoding: "utf8" });
      assert.equal(r.status, 0, r.stderr);
    });
  } else {
    test(`${f}: bash -n`, () => {
      const r = spawnSync("bash", ["-n", file], { env, encoding: "utf8" });
      assert.equal(r.status, 0, r.stderr);
    });
  }
}
