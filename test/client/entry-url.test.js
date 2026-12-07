// core/entry-url.js: Fleet "Kirish" manzili (?office, #c=) — tanlov va manzilni tozalash.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseEntryUrl } from "../../public/src/core/entry-url.js";

test("entry-url: ?office va #c= olinadi, boshqa parametrlar saqlanadi", () => {
  assert.deepEqual(parseEntryUrl({ pathname: "/", search: "?office=cp-b", hash: "#c=" + "a".repeat(32) }),
    { office: "cp-b", cleanUrl: "/" });
  assert.deepEqual(parseEntryUrl({ pathname: "/", search: "?demo=1&office=cp-b&chars=fab", hash: "" }),
    { office: "cp-b", cleanUrl: "/?demo=1&chars=fab" });
  assert.deepEqual(parseEntryUrl({ pathname: "/", search: "?office=a%20b%26c", hash: "#x" }),
    { office: "a b&c", cleanUrl: "/#x" });
});

test("entry-url: faqat #c= — eski xatti-harakat (search saqlanadi, kod olinadi)", () => {
  assert.deepEqual(parseEntryUrl({ pathname: "/", search: "?demo=1", hash: "#c=abc" }), { office: null, cleanUrl: "/?demo=1" });
});

test("entry-url: hech narsa bo'lmasa manzil tegilmaydi; bo'sh ?office= — nomzod yo'q, lekin olib tashlanadi", () => {
  assert.deepEqual(parseEntryUrl({ pathname: "/", search: "?demo=1", hash: "#x" }), { office: null, cleanUrl: null });
  assert.deepEqual(parseEntryUrl({ pathname: "/", search: "?office=", hash: "" }), { office: null, cleanUrl: "/" });
});
