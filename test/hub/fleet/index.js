"use strict";
// `node --test test/hub/fleet` papkani modul sifatida yuklaydi (Node 22 papkani o'zi ochmaydi) — barcha *.test.js shu yerdan
const fs = require("fs");
const path = require("path");
for (const f of fs.readdirSync(__dirname).filter((f) => f.endsWith(".test.js")).sort()) require(path.join(__dirname, f));
