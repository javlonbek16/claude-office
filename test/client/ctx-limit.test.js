// ctxLimit / ctxInfo — kontekst o'lchagichi limiti cpanel-team ctx_limit() bilan bir xil.
import { test } from "node:test";
import assert from "node:assert/strict";
import { ctxLimit, ctxInfo } from "../../public/src/ui3/util.js";

test("ctxLimit: opus, fable, [1m] va bo'sh model — 1M", () => {
  for (const m of ["opus", "fable", "opus[1m]", "sonnet[1m]", "claude-opus-5-5", "", null, undefined]) assert.equal(ctxLimit(m), 1e6, String(m));
});

test("ctxLimit: sonnet va haiku — 200k (o'zgarmagan)", () => {
  for (const m of ["sonnet", "haiku", "Sonnet", "claude-haiku-4"]) assert.equal(ctxLimit(m), 2e5, m);
});

test("ctxLimit: override (CPANEL_CTX_LIMIT) > 0 modeldan ustun, yaroqsizi e'tiborsiz", () => {
  assert.equal(ctxLimit("sonnet", 500000), 5e5);
  assert.equal(ctxLimit("opus", "300000"), 3e5);
  for (const o of [0, -1, "", "abc", null, undefined, NaN]) assert.equal(ctxLimit("opus", o), 1e6, String(o));
});

test("ctxInfo: opus 584k — 58% ok (avval 100% high edi)", () => {
  assert.deepEqual(ctxInfo({ ctx: 584000 }, "opus"), { ctx: 584000, limit: 1e6, pct: 58, level: "ok" });
  assert.equal(ctxInfo({ ctx: 150000 }, "sonnet").pct, 75);
  assert.equal(ctxInfo({ ctx: 150000 }, "sonnet").level, "warn");
  assert.equal(ctxInfo({ ctx: 950000 }, "opus").level, "high");
  assert.equal(ctxInfo(null, "opus").pct, 0);
});
