#!/usr/bin/env node
// Kaft yaqin kadrlari (uxlash qo'li, fix-sleep-hands): har xodimning son/kaftiga alohida perspektiv kamera + bilak buralishi
// (hand suyagining lowerarm'ga nisbatan bind pozadan twist burchagi, grad) — konfet o'rami (LBS) shu burchak katta bo'lganda.
//   node tools/qa/hand-shots.js <port> <out.png> ["<query>"] [--size 400] [--fov 40] [--roles a,b] [--view 0|1|2]
// --view 0,1,2 (vergul bilan bir nechta): 0 — old-yuqoridan (stol ostidan, sukut), 1 — chap yondan, 2 — o'ng yondan. Statik server repo ildizidan.
const { chromium } = require(process.env.QA_PLAYWRIGHT || "/home/everlast/.local/share/mcp-servers/node_modules/playwright");
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); if (i < 0) return d; const v = args[i + 1]; args.splice(i, 2); return v; };
const views = opt("--view", "0").split(",").map(Number), S = +opt("--size", 400), only = opt("--roles", ""), fov = +opt("--fov", 40), lod = +opt("--lod", 0);
const [port, out, q = "n=12&states=off&hud=0&labels=0"] = args;
if (!port || !out) { console.error("kerak: <port> <out.png> [query] [--view 0|1|2]"); process.exit(2); }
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
  await p.evaluate(({ lod }) => {
    const D = window.__scene._debug;
    for (const e of D.agents.ents.values()) if (e.H) { const H = e.H; H.setLod(lod); H.setLod = () => {}; }
    window.__scene.invalidate();
  }, { lod });
  await p.waitForTimeout(3000);
  const tiles = await p.evaluate(({ views, S, only, fov }) => {
    const THREE = window.__THREE, D = window.__scene._debug, R = D.renderer, res = [], want = only ? only.split(",") : null;
    const cam = new THREE.PerspectiveCamera(fov, 1, 0.02, 20), v = new THREE.Vector3(), fw = new THREE.Vector3(), rg = new THREE.Vector3();
    const rt = new THREE.WebGLRenderTarget(S, S, { samples: 4 }), px = new Uint8Array(S * S * 4);
    const c = document.createElement("canvas"); c.width = S; c.height = S; const g = c.getContext("2d");
    // twist: hand lokal aylanishining bind pozadan farqi, lowerarm→hand o'qi atrofidagi komponenti (swing-twist)
    const twist = (H, sd) => {
      const h = H.bones["hand_" + sd]; if (!h) return null;
      const rest = H.rest.get(h); if (!rest) return null;
      const d = h.quaternion.clone().multiply(rest.clone().invert());           // ota tizimida
      const ax = h.position.clone().normalize();                                   // lowerarm → hand (ota lokalida)
      const p = ax.multiplyScalar(ax.dot(new THREE.Vector3(d.x, d.y, d.z)));
      const tq = new THREE.Quaternion(p.x, p.y, p.z, d.w).normalize();
      let a = 2 * Math.acos(Math.min(1, Math.abs(tq.w))) * 180 / Math.PI;
      return Math.round(a);
    };
    for (const e of D.agents.ents.values()) {
      if (!e.H || (want && !want.includes(e.role))) continue;
      const H = e.H;
      H.root.updateMatrixWorld(true);
      v.copy(H.bones.hand_l.getWorldPosition(new THREE.Vector3())).add(H.bones.hand_r.getWorldPosition(new THREE.Vector3())).multiplyScalar(0.5);
      const q = H.root.getWorldQuaternion(new THREE.Quaternion());
      fw.set(0, 0, 1).applyQuaternion(q).setY(0).normalize(); rg.set(1, 0, 0).applyQuaternion(q).setY(0).normalize();
      for (const view of views) {
        if (view === 0) cam.position.copy(v).addScaledVector(fw, 0.3).add(new THREE.Vector3(0, 0.1, 0));
        else cam.position.copy(v).addScaledVector(rg, view === 1 ? 0.4 : -0.4).addScaledVector(fw, 0.15).add(new THREE.Vector3(0, 0.12, 0));
        cam.lookAt(v); cam.updateMatrixWorld();
        // to'suvchilar (stol, klaviatura, boshqa xodim): kameradan kaftlarga nurlar kesgan, shu xodimga tegishli bo'lmagan mesh'lar yashiriladi
        const own = new Set(); H.root.traverse((o) => own.add(o));
        const hid = [], ray = new THREE.Raycaster();
        for (const t of [v, H.bones.hand_l.getWorldPosition(new THREE.Vector3()), H.bones.hand_r.getWorldPosition(new THREE.Vector3())]) {
          const dir = t.clone().sub(cam.position), dist = dir.length();
          ray.set(cam.position, dir.normalize()); ray.far = dist - 0.06;
          for (const x of ray.intersectObjects(D.scene.children, true)) if (!own.has(x.object) && x.object.visible) { x.object.visible = false; hid.push(x.object); }
        }
        // stol usti/klaviatura: kaftlardan 4 sm yuqorida yotgan begona mesh'lar (raycast instanced/birlashgan mesh'larni o'tkazib yuboradi)
        const bb = new THREE.Box3(), segs = [v, H.bones.hand_l.getWorldPosition(new THREE.Vector3()), H.bones.hand_r.getWorldPosition(new THREE.Vector3())]
          .map((t) => { const d = t.clone().sub(cam.position); return [cam.position.clone(), d.clone().normalize(), d.length()]; });
        D.scene.traverse((o) => {
          if (!o.isMesh || own.has(o) || !o.visible || !o.geometry) return;
          if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
          bb.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld);
          const blocks = segs.some(([o0, d, len]) => { const hit = new THREE.Ray(o0, d).intersectBox(bb, new THREE.Vector3()); return hit && hit.distanceTo(o0) < len - 0.08; });
          if ((bb.min.y > v.y + 0.04 && bb.distanceToPoint(v) < 1.2) || blocks) { o.visible = false; hid.push(o); }
        });
        R.setRenderTarget(rt); R.render(D.scene, cam); R.readRenderTargetPixels(rt, 0, 0, S, S, px); R.setRenderTarget(null);
        for (const o of hid) o.visible = true;
        const im = g.createImageData(S, S);
        for (let y = 0; y < S; y++) im.data.set(px.subarray((S - 1 - y) * S * 4, (S - y) * S * 4), y * S * 4);
        g.putImageData(im, 0, 0);
        res.push({ role: e.role + (views.length > 1 ? ` v${view}` : ""), state: e.state, kind: H.kind, female: !!H.female, tw: [twist(H, "l"), twist(H, "r")], url: c.toDataURL("image/png") });
      }
    }
    rt.dispose();
    return res;
  }, { views, S, only, fov });
  // varaq: 3 ustun, ostida rol nomi
  const html = `<body style="margin:0;background:#222;font:13px sans-serif;color:#ddd;display:grid;grid-template-columns:repeat(${Math.min(views.length > 1 ? views.length : 3, tiles.length)},${S}px);gap:4px;width:${Math.min(views.length > 1 ? views.length : 3, tiles.length) * (S + 4)}px">${
    tiles.map((t) => `<div><img src="${t.url}" width=${S} height=${S} style="display:block"><div style="padding:2px 4px">${t.role} · ${t.state} · ${t.kind || "ubc"}${t.female ? " ♀" : ""} · twist L${t.tw[0]}° R${t.tw[1]}°</div></div>`).join("")}</body>`;
  const sp = await b.newPage({ viewport: { width: Math.min(views.length > 1 ? views.length : 3, tiles.length) * (S + 4), height: 400 } });
  await sp.setContent(html);
  await sp.screenshot({ path: out, fullPage: true });
  console.log(JSON.stringify({ out, n: tiles.length, errs, twist: tiles.map((t) => `${t.role}/${t.kind || "ubc"}${t.female ? "F" : ""}:${t.tw}`) }));
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
