"use strict";
// runner/cpanel ichida sir (token, kalit, parol) yozilmagan
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { CPANEL } = require("./helpers");

const PATTERNS = [
  [/\b[0-9a-fA-F]{64}\b/, "64-hex qator"],
  [/sk-ant-/, "Anthropic kaliti"],
  [/\bghp_[A-Za-z0-9]{10,}/, "GitHub tokeni"],
  [/\bglpat-[A-Za-z0-9_-]{10,}/, "GitLab tokeni"],
  [/\bxox[abprs]-[A-Za-z0-9-]{10,}/, "Slack tokeni"],
  [/Bearer [A-Za-z0-9._-]{16,}/, "Bearer token"],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, "maxfiy kalit"],
  [/\b(?:password|passwd|secret|api_?key|token)\s*[:=]\s*["'][^"'$\s]{6,}["']/i, "literal parol/token"],
  [/OFFICE_PASSWORD=[A-Za-z0-9]/, "literal mehmon paroli"],
];

test("runner/cpanel: sirlar yo'q", () => {
  const found = [];
  for (const f of fs.readdirSync(CPANEL)) {
    const lines = fs.readFileSync(path.join(CPANEL, f), "utf8").split("\n");
    lines.forEach((line, i) => {
      for (const [re, what] of PATTERNS) if (re.test(line)) found.push(`${f}:${i + 1} ${what}`);
    });
  }
  assert.deepEqual(found, []);
});
