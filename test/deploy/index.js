"use strict";
// tools/deploy.sh testlari — alohida suite (test/server ga kirmaydi): node --test test/deploy
// `node --test test/deploy` papkani modul sifatida yuklaydi — barcha *.test.js shu yerdan, ketma-ket (bitta jarayon).
// Boshlashdan oldin 1 daqiqalik load < 14 kutiladi (umumiy noutbuk qoidasi).
const fs = require("fs");
const path = require("path");
const { before, after } = require("node:test");
const { waitLoad, fixture, removeFixture } = require("./harness");

before(async () => {
  await waitLoad();
  await fixture();
});
after(() => removeFixture());

for (const f of fs.readdirSync(__dirname).filter((f) => f.endsWith(".test.js")).sort()) require(path.join(__dirname, f));
