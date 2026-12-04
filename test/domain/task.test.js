// domain/task.js (R1 domain urug'i): Task/Artifact sof tekshiruvlari.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ARTIFACT_STATUSES, validateArtifact, validateTask } from "../../domain/task.js";

const art = (o = {}) => ({ id: "a1", kind: "doc", ref: "docs/x.md", status: "draft", ...o });
const task = (o = {}) => ({ id: "t1", kind: "feature", stage: "dev", role: "backend", artifacts: [], ...o });
const OK = { ok: true };
const err = (e) => ({ ok: false, err: e });

test("ARTIFACT_STATUSES: tartib va muzlatilgan", () => {
  assert.deepEqual(ARTIFACT_STATUSES, ["draft", "review", "final", "approved"]);
  assert.ok(Object.isFrozen(ARTIFACT_STATUSES));
});

test("validateArtifact: yaroqli", () => {
  for (const status of ARTIFACT_STATUSES) assert.deepEqual(validateArtifact(art({ status })), OK);
  assert.deepEqual(validateArtifact(art({ size: 0 })), OK);
  assert.deepEqual(validateArtifact(art({ size: 1024 })), OK);
  assert.deepEqual(validateArtifact(art({ id: "x".repeat(128), kind: "k".repeat(128), ref: "r".repeat(1024) })), OK);
  assert.deepEqual(validateArtifact(art({ ref: "https://example.com/a" })), OK);
});

test("validateArtifact: yaroqsiz — birinchi maydon nomi", () => {
  for (const x of [null, undefined, "a", 1, [], [art()]]) assert.deepEqual(validateArtifact(x), err("artifact"), JSON.stringify(x));
  assert.deepEqual(validateArtifact(art({ id: "" })), err("id"));
  assert.deepEqual(validateArtifact(art({ id: "x".repeat(129) })), err("id"));
  assert.deepEqual(validateArtifact(art({ id: 1 })), err("id"));
  assert.deepEqual(validateArtifact(art({ kind: undefined })), err("kind"));
  assert.deepEqual(validateArtifact(art({ ref: "" })), err("ref"));
  assert.deepEqual(validateArtifact(art({ ref: "r".repeat(1025) })), err("ref"));
  for (const status of ["", "Draft", "done", null, undefined]) assert.deepEqual(validateArtifact(art({ status })), err("status"));
  for (const size of [-1, 1.5, "1", null, NaN, Infinity, 2 ** 53]) assert.deepEqual(validateArtifact(art({ size })), err("size"), String(size));
});

test("validateTask: yaroqli (goal ixtiyoriy, artefaktlar bilan)", () => {
  assert.deepEqual(validateTask(task()), OK);
  assert.deepEqual(validateTask(task({ goal: "" })), OK);
  assert.deepEqual(validateTask(task({ goal: "README yozish" })), OK);
  assert.deepEqual(validateTask(task({ artifacts: [art(), art({ id: "a2", status: "approved", size: 7 })] })), OK);
});

test("validateTask: yaroqsiz — birinchi maydon nomi, artefakt xatosi indeks bilan", () => {
  for (const x of [null, "t", 1, []]) assert.deepEqual(validateTask(x), err("task"));
  for (const k of ["id", "kind", "stage", "role"]) {
    assert.deepEqual(validateTask(task({ [k]: "" })), err(k));
    assert.deepEqual(validateTask(task({ [k]: "x".repeat(129) })), err(k));
    assert.deepEqual(validateTask(task({ [k]: undefined })), err(k));
  }
  assert.deepEqual(validateTask(task({ stage: "x".repeat(128) })), OK);
  for (const goal of [null, 1, ["a"], "g".repeat(65537)]) assert.deepEqual(validateTask(task({ goal })), err("goal"));
  for (const artifacts of [undefined, null, {}, "a"]) assert.deepEqual(validateTask(task({ artifacts })), err("artifacts"));
  assert.deepEqual(validateTask(task({ artifacts: [art(), art({ status: "x" })] })), err("artifacts[1].status"));
  assert.deepEqual(validateTask(task({ artifacts: [null] })), err("artifacts[0].artifact"));
});

test("domain/task.js: import yo'q, terminal/tmux tushunchasi yo'q", () => {
  const src = readFileSync(new URL("../../domain/task.js", import.meta.url), "utf8");
  assert.doesNotMatch(src, /\b(import|require)\s*\(|^\s*import\s/m);
  assert.doesNotMatch(src, /tmux|pane|terminal|cpanel/i);
});
