"use strict";
const test = require("node:test");
const assert = require("node:assert");
const os = require("os");
const { EventEmitter } = require("events");
const { createActions } = require("../../server/actions");
const { fakeClient } = require("./helpers");

test("open: resume faqat UUID yoki yo'q, aks holda spawn qilinmaydi (L1)", () => {
  const spawned = [];
  const spawn = (cmd, args) => {
    spawned.push(args);
    const p = new EventEmitter();
    p.stdout = new EventEmitter();
    p.stderr = new EventEmitter();
    return p; // close chaqirilmaydi — poller kerak emas
  };
  const a = createActions({ sessions: {}, poller: {}, spawn });
  const dir = os.tmpdir();
  for (const resume of ["--dangerously-skip-permissions", "-x", "abc", "123e4567-e89b-12d3-a456-42661417400", "123e4567-e89b-12d3-a456-4266141740000", 42, ["123e4567-e89b-12d3-a456-426614174000"]]) {
    const c = fakeClient();
    a.open(c, { dir, resume });
    assert.deepStrictEqual(c.msgs("opened"), [{ t: "opened", ok: false, err: "noto'g'ri suhbat id" }], String(resume));
  }
  assert.deepStrictEqual(spawned, []);
  a.open(fakeClient(), { dir, resume: "123E4567-e89b-12d3-a456-426614174000" });
  a.open(fakeClient(), { dir });
  a.open(fakeClient(), { dir, resume: "" });
  assert.deepStrictEqual(spawned, [[dir, "-r", "123E4567-e89b-12d3-a456-426614174000"], [dir], [dir]]);
});
