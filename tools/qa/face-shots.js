#!/usr/bin/env node
// Yuz yaqin kadrlari (uxlash ko'zi, fix-sleep-eyes): harness'da har xodim boshiga alohida perspektiv kamera — portret varag'i.
//   node tools/qa/face-shots.js <port> <out.png> ["<query>"] [--lid <0..1>] [--side 0|1]
// --size <px> (kvadrat), --roles a,b (faqat shular), --fov <grad> (sukut 30; kichik — ko'zga yaqinroq).
//   masalan: node tools/qa/face-shots.js 7840 /tmp/f.png "n=12&states=off&hud=0&labels=0"
// --lid: hamma xodimga majburan setFace(lid) (uyg'oq kadrda ko'z/blink tekshiruvi; off holati baribir yumuq).
// --side 1: yon (45°) burchakdan. Statik server repo ildizidan: python3 -m http.server <port> --bind 127.0.0.1
const { chromium } = require(process.env.QA_PLAYWRIGHT || "/home/everlast/.local/share/mcp-servers/node_modules/playwright");
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); if (i < 0) return d; const v = args[i + 1]; args.splice(i, 2); return v; };
const lid = opt("--lid", null), side = +opt("--side", 0), S = +opt("--size", 400), only = opt("--roles", ""), fov = +opt("--fov", 30);
const [port, out, q = "n=12&states=off&hud=0&labels=0"] = args;
if (!port || !out) { console.error("kerak: <port> <out.png> [query] [--lid x] [--side 0|1]"); process.exit(2); }
if (["7788", "7799"].includes(String(port))) { console.error("7788/7799 taqiq"); process.exit(2); }

(async () => {
  const b = await chromium.launch({ executablePath: process.env.QA_CHROME || "/usr/bin/google-chrome", headless: true,
    args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const p = await b.newPage({ viewport: { width: 1200, height: 800 } }); const errs = [];
  p.on("pageerror", (e) => errs.push(String(e).slice(0, 200)));
  await p.goto(`http://127.0.0.1:${port}/prototype/scene-dev.html?${q}`, { waitUntil: "load" });
  await p.waitForFunction(() => window.__ready, null, { timeout: 180000 });
  await p.waitForTimeout(6000);
  // LOD0 majburan (LOD1'da morph yo'q — yumuq ko'z faqat yaqin zoom'da ko'rinadi), keyin bir necha kadr (setFace qo'llansin)
  await p.evaluate(({ lid }) => {
    const D = window.__scene._debug;
    for (const e of D.agents.ents.values()) if (e.H) {
      const H = e.H; H.setLod(0); H.setLod = () => {};
      if (lid !== null) { const f = H.setFace; H.setFace = (l, ...a) => f(+lid, ...a); }
    }
    window.__scene.invalidate();
  }, { lid });
  await p.waitForTimeout(3000);
  const tiles = await p.evaluate(({ lid, side, S, only, fov }) => {
    const THREE = window.__THREE, D = window.__scene._debug, R = D.renderer, res = [], want = only ? only.split(",") : null;
    const cam = new THREE.PerspectiveCamera(fov, 1, 0.02, 20), v = new THREE.Vector3(), fw = new THREE.Vector3();
    const rt = new THREE.WebGLRenderTarget(S, S, { samples: 4 }), px = new Uint8Array(S * S * 4);
    const c = document.createElement("canvas"); c.width = S; c.height = S; const g = c.getContext("2d");
    for (const e of D.agents.ents.values()) {
      if (!e.H || (want && !want.includes(e.role))) continue;
      const H = e.H, hd = H.bones.Head || H.bones.head;
      H.root.updateMatrixWorld(true);
      // ko'z markazi: OW — qovoq cho'qqisi (eyeBlink siljishi eng katta, morph + skinning bilan); UBC — ko'z mesh'i markazi
      let m = null; H.root.traverse((x) => { if (x.isSkinnedMesh && x.morphTargetDictionary && x.visible && !m) m = x; });
      const bi = m ? m.morphTargetDictionary.eyeBlinkLeft : undefined;
      if (bi !== undefined && m.geometry.morphAttributes.position) {
        const a = m.geometry.morphAttributes.position[bi]; let best = 0, bd = 0;
        for (let i = 0; i < a.count; i++) { const dd = a.getX(i) ** 2 + a.getY(i) ** 2 + a.getZ(i) ** 2; if (dd > bd) { bd = dd; best = i; } }
        m.getVertexPosition(best, v); m.localToWorld(v);
        const hv = hd.getWorldPosition(new THREE.Vector3()), q = H.root.getWorldQuaternion(new THREE.Quaternion());
        const rgt = new THREE.Vector3(1, 0, 0).applyQuaternion(q), off = v.clone().sub(hv).dot(rgt);
        v.addScaledVector(rgt, -off);                      // ikki ko'z o'rtasi (burun ustida)
      } else {                                           // UBC: ko'z mesh'i (qovoq shaderi) — skinlangan bbox markazi
        let eye = null; H.root.traverse((x) => { if (x.isMesh && x.visible && x.material.userData.face?.uLid && !eye) eye = x; });
        if (eye) new THREE.Box3().setFromObject(eye, true).getCenter(v); else { hd.getWorldPosition(v); v.y += 0.085; }
      }
      fw.set(0, 0, 1).applyQuaternion(H.root.getWorldQuaternion(new THREE.Quaternion())).setY(0).normalize();
      if (side) fw.applyAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 4);
      cam.position.copy(v).addScaledVector(fw, 0.32); cam.position.y += 0.03;   // yaqin: monitor (ayollar pastroq) kadrni to'smasin
      cam.lookAt(v); cam.updateMatrixWorld();
      R.setRenderTarget(rt); R.render(D.scene, cam); R.readRenderTargetPixels(rt, 0, 0, S, S, px); R.setRenderTarget(null);
      const im = g.createImageData(S, S);
      for (let y = 0; y < S; y++) im.data.set(px.subarray((S - 1 - y) * S * 4, (S - y) * S * 4), y * S * 4);
      g.putImageData(im, 0, 0);
      res.push({ role: e.role, state: e.state, kind: H.kind || "ubc", female: !!H.female, url: c.toDataURL("image/png") });
    }
    rt.dispose();
    return res;
  }, { lid, side, S, only, fov });
  // varaq: 3 ustun, ostida rol nomi
  const html = `<body style="margin:0;background:#222;font:13px sans-serif;color:#ddd;display:grid;grid-template-columns:repeat(${Math.min(3, tiles.length)},${S}px);gap:4px;width:${Math.min(3, tiles.length) * (S + 4)}px">${
    tiles.map((t) => `<div><img src="${t.url}" width=${S} height=${S} style="display:block"><div style="padding:2px 4px">${t.role} · ${t.state} · ${t.kind}${t.female ? " ♀" : ""}</div></div>`).join("")}</body>`;
  const sp = await b.newPage({ viewport: { width: Math.min(3, tiles.length) * (S + 4), height: 400 } });
  await sp.setContent(html);
  await sp.screenshot({ path: out, fullPage: true });
  console.log(JSON.stringify({ out, n: tiles.length, errs }));
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
