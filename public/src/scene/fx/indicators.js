// Holat indikatorlari va effektlar — hammasi InstancedMesh (tur boshiga 1 draw call, xodim soniga bog'liq emas):
//   halqalar (shader'da nafas/puls), waiting rombi + kontur, "z z", kontakt-blob, tanlangan xodim halqasi,
//   monitor ekranlari (atlas + UV-scroll, har kadr yuklash yo'q), rack LED'lari, yordamchi dronlar, konvertlar.
// Ranglar: palette.STATE (UI tokenlari bilan bir xil). Bloom faqat HDR (>1.1) qiymatlarga tushadi.
import * as THREE from "three";
import { STATE, C, rng } from "../world/palette.js";
import { ringTexture, glyphTexture, blobTexture, selectTexture } from "../world/textures.js";
import { acesInv } from "../render/pipeline.js";
import { DIAMOND_Y } from "./scale.js";

/** Tone mapping'dan keyin ekranda aynan shu hex chiqadigan HDR rang (k — yorqinlik, ≤1). Signal ranglari oqarib ketmasin. */
export function displayColor(hex, k = 0.92) {
  const c = new THREE.Color(hex);
  return new THREE.Color(acesInv(c.r * k), acesInv(c.g * k), acesInv(c.b * k));
}

const TAU = Math.PI * 2;
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _c = new THREE.Color();
const _e = new THREE.Euler(0, 0, 0, "YXZ");   // ekran: avval burilish (y), keyin qiyalik (x — laptop qopqog'i)
const UP = new THREE.Vector3(0, 1, 0), _white = new THREE.Color(1, 1, 1);

function instanced(geo, material, cap, name) {
  const im = new THREE.InstancedMesh(geo, material, cap);
  im.count = 0;
  im.frustumCulled = false;
  im.name = name;
  return im;
}

// ------------------------------------------------------------------ halqalar
// Holat → rang intensivligi, asosiy opacity va animatsiya turi (0 statik, 1 nafas 2.4 s, 2 puls 1 s)
const RING = {
  busy: { i: 1.25, a: 0.75, mode: 1 }, waiting: { i: 1.6, a: 1.0, mode: 2 }, idle: { i: 1.0, a: 0.4, mode: 0 },
  // error (to'xtagan servis) uzoq davom etadigan holat — statik: o'zi alohida kadr talab qilmasin (jim holatda 0 fps)
  error: { i: 1.6, a: 1.0, mode: 0 }, talk: { i: 1.1, a: 0.7, mode: 1 },
};
export function createRings(cap = 64) {
  const tex = ringTexture();
  const uniforms = { map: { value: tex }, uTime: { value: 0 }, uDay: { value: 0.2 }, uMotion: { value: 1 } };
  const material = new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false,
    vertexShader: /* glsl */`
      attribute vec4 aColor; attribute vec2 aAnim;
      uniform float uTime, uMotion;
      varying vec2 vUv; varying vec4 vCol;
      void main() {
        float k = 1.0, s = 1.0;
        if (aAnim.x > 0.5 && aAnim.x < 1.5) k = 0.8 + 0.2 * sin(uTime * 6.2832 / 2.4 + aAnim.y) * uMotion;
        else if (aAnim.x > 1.5) { float p = sin(uTime * 6.2832 + aAnim.y) * uMotion; k = 0.65 + 0.35 * p; s = 1.0 + 0.06 * p; }
        vCol = vec4(aColor.rgb * k, aColor.a);
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position * s, 1.0);
      }`,
    fragmentShader: /* glsl */`
      uniform sampler2D map; uniform float uDay;
      varying vec2 vUv; varying vec4 vCol;
      void main() {
        vec4 t = texture2D(map, vUv);
        gl_FragColor = vec4(t.rgb * vCol.rgb, t.a * min(1.0, vCol.a + uDay));
      }`,
  });
  const geo = new THREE.PlaneGeometry(1.5, 1.5).rotateX(-Math.PI / 2);
  const aColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4);
  const aAnim = new THREE.InstancedBufferAttribute(new Float32Array(cap * 2), 2);
  geo.setAttribute("aColor", aColor); geo.setAttribute("aAnim", aAnim);
  const mesh = instanced(geo, material, cap, "fx:rings");
  mesh.renderOrder = 1;
  const items = new Map();                            // key → {x, z, state, hover, phase, scale}
  function rebuild() {
    let n = 0;
    for (const it of items.values()) {
      const R = RING[it.state];
      if (!R || n >= cap) continue;
      mesh.setMatrixAt(n, _m.compose(_p.set(it.x, 0.02, it.z), _q.identity(), _s.setScalar(it.scale || 1)));
      _c.set(STATE[it.state]).multiplyScalar(R.i);
      aColor.setXYZW(n, _c.r, _c.g, _c.b, Math.min(1, R.a + (it.hover ? 0.25 : 0)));
      aAnim.setXY(n, R.mode, it.phase || 0);
      n++;
    }
    mesh.count = n;
    mesh.instanceMatrix.needsUpdate = aColor.needsUpdate = aAnim.needsUpdate = true;
  }
  return {
    mesh, uniforms,
    set(key, v) { items.set(key, { ...(items.get(key) || {}), ...v }); rebuild(); },
    remove(key) { if (items.delete(key)) rebuild(); },
    /** shader'da animatsiya bormi (busy/waiting/error) — ambient rejim uchun */
    animated: () => [...items.values()].some((it) => RING[it.state] && RING[it.state].mode > 0),
    dispose() { geo.dispose(); material.dispose(); tex.dispose(); mesh.dispose(); },
  };
}

// ------------------------------------------------------------------ waiting rombi (+ to'q kontur)
export function createDiamonds(cap = 32) {
  const geo = new THREE.OctahedronGeometry(0.22, 0);
  // Emissive = ACES teskarisi bilan hisoblangan HDR amber: ekranda aynan #FFB84D, bloom'ga tushadi, oqarib ketmaydi.
  // Kichik diffuse ulush qirralarni ko'rsatadi (romb yassi ko'rinmasin).
  const m1 = new THREE.MeshStandardMaterial({ color: new THREE.Color(STATE.waiting).multiplyScalar(0.25), emissive: displayColor(STATE.waiting, 0.9), emissiveIntensity: 1, roughness: 0.4 });
  const m2 = new THREE.MeshBasicMaterial({ color: "#1b1306", side: THREE.BackSide });
  const gem = instanced(geo, m1, cap, "fx:diamond"), hull = instanced(geo, m2, cap, "fx:diamond-hull");
  return {
    meshes: [gem, hull],
    /** list: [{x, y, z, phase, scale}] — y bosh balandligi; t — vaqt; scale — fx/scale.js diamondScale (ekranda 14…22 px) */
    update(list, t, motion = 1) {
      let n = 0;
      for (const d of list) {
        if (n >= cap) break;
        const y = d.y + DIAMOND_Y + Math.sin((t * TAU) / 0.8 + d.phase) * 0.04 * motion;
        _q.setFromAxisAngle(UP, t * 1.6 * motion + d.phase);
        const k = d.scale || 1;
        gem.setMatrixAt(n, _m.compose(_p.set(d.x, y, d.z), _q, _s.set(k, 1.45 * k, k)));
        hull.setMatrixAt(n, _m.compose(_p, _q, _s.set(1.14 * k, 1.45 * 1.14 * k, 1.14 * k)));
        n++;
      }
      gem.count = hull.count = n;
      gem.instanceMatrix.needsUpdate = hull.instanceMatrix.needsUpdate = true;
    },
    dispose() { geo.dispose(); m1.dispose(); m2.dispose(); gem.dispose(); hull.dispose(); },
  };
}

// ------------------------------------------------------------------ "z z" (faqat off; tanlangan xodimda yo'q — agents.js)
export function createSleepZ(cap = 48) {
  const tex = glyphTexture("z", "#ffffff");
  const geo = new THREE.PlaneGeometry(1, 1);
  const material = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, opacity: 0.45 });
  const mesh = instanced(geo, material, cap, "fx:zzz");
  mesh.renderOrder = 3;
  return {
    mesh,
    /** list: [{x, y, z, phase, scale}] — scale: fx/scale.js zzzScale (yaqin zoom'da ≤ 22 px) */
    update(list, t, camera) {
      let n = 0;
      for (const d of list) for (let k = 0; k < 3 && n < cap; k++) {
        const p = (t * 0.35 + k / 3 + d.phase) % 1, g = d.scale || 1;
        const s = (0.1 + p * 0.12) * Math.sin(p * Math.PI);   // paydo bo'lib so'nadi (opacity o'rniga o'lcham)
        mesh.setMatrixAt(n++, _m.compose(_p.set(d.x + (0.12 + p * 0.15) * g, d.y + (0.25 + p * 0.5) * g, d.z), camera.quaternion, _s.setScalar(Math.max(1e-3, s * 1.6 * g))));
      }
      mesh.count = n;
      mesh.instanceMatrix.needsUpdate = true;
    },
    dispose() { geo.dispose(); material.dispose(); tex.dispose(); mesh.dispose(); },
  };
}

// ------------------------------------------------------------------ kontakt-blob (odam ostida, soya tashlamasa ham "yerga tegib" tursin)
export function createBlobs(cap = 64) {
  const tex = blobTexture();
  const geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const material = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, color: "#000000", opacity: 0.55 });
  const mesh = instanced(geo, material, cap, "fx:blob");
  return {
    mesh,
    set(list) {
      let n = 0;
      for (const b of list) { if (n < cap) mesh.setMatrixAt(n++, _m.compose(_p.set(b.x, 0.015, b.z), _q.setFromAxisAngle(UP, b.ry || 0), _s.set(b.w || 0.9, 1, b.d || 0.9))); }
      mesh.count = n;
      mesh.instanceMatrix.needsUpdate = true;
    },
    dispose() { geo.dispose(); material.dispose(); tex.dispose(); mesh.dispose(); },
  };
}

// ------------------------------------------------------------------ tanlangan xodim: accent ikki qavatli halqa (200 ms fade)
export function createSelection() {
  const tex = selectTexture();
  const material = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, color: new THREE.Color(C.accent).multiplyScalar(1.3), opacity: 0 });
  const geo = new THREE.PlaneGeometry(1.75, 1.75).rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(geo, material);
  mesh.renderOrder = 1; mesh.visible = false; mesh.name = "fx:select";
  let want = 0;
  return {
    mesh,
    show(pos) { if (pos) { mesh.position.set(pos.x, 0.025, pos.z); want = 1; mesh.visible = true; } else want = 0; },
    /** @returns {boolean} hali fade bo'lyaptimi */
    update(dt) {
      const o = material.opacity, step = dt / 0.2;
      material.opacity = want > o ? Math.min(want, o + step) : Math.max(want, o - step);
      if (!want && material.opacity === 0) mesh.visible = false;
      return material.opacity !== want;
    },
    dispose() { geo.dispose(); material.dispose(); tex.dispose(); },
  };
}

// ------------------------------------------------------------------ monitor ekranlari: atlas + UV-scroll
// Har ish joyi ekranining kafeli atlasda. Holat o'zgargandagina kafel qayta chiziladi (bitta yuklash).
// busy: xodim rangidagi kod qatorlari, shader'da 4 Hz qadam bilan yuqoriga suriladi (choksiz) · waiting: amber "?" dialog
// idle: sokin gradient · off/bo'sh: o'chiq.
const TW = 256, TH = 160, LH = 10, COLS = 4;
const CODE = ["#c678dd", "#61afef", "#98c379", "#e5c07b", "#56b6c2", "#abb2bf"];
export function createScreens() {
  const canvas = document.createElement("canvas");
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const uniforms = { map: { value: tex }, uTime: { value: 0 }, uBright: { value: 1.05 }, uTile: { value: new THREE.Vector2(1, 1) }, uMotion: { value: 1 } };
  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */`
      attribute vec4 aTile;   // xy — kafel boshi (uv), z — scroll (0/1), w — faza
      varying vec2 vUv; varying vec4 vTile;
      void main() { vUv = uv; vTile = aTile; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */`
      uniform sampler2D map; uniform float uTime, uBright, uMotion; uniform vec2 uTile;
      varying vec2 vUv; varying vec4 vTile;
      void main() {
        float lines = ${(TH / LH).toFixed(1)};
        float off = vTile.z * floor(uTime * 4.0 * uMotion + vTile.w) / lines;
        float v = vUv.y - off;
        vec2 uv = vTile.xy + vec2(vUv.x, fract(v)) * uTile;
        vec2 g = vec2(vUv.x, v) * uTile;               // chokda mip tanlovi buzilmasin
        vec3 c = textureGrad(map, uv, dFdx(g), dFdy(g)).rgb;
        gl_FragColor = vec4(c * uBright, 1.0);
      }`,
  });
  const geo = new THREE.PlaneGeometry(1, 1);         // o'lcham — ish joyidan (st.screen.w × h)
  let cap = 0, mesh = null, aTile = null, glow = null;
  // Monitor nuri: stol ustiga tushgan yumshoq dog' (additive, holat rangida). Kechqurun kuchli, kunduzi sezilar-sezilmas.
  const glowTex = (() => {
    const c = document.createElement("canvas"); c.width = c.height = 128;
    const g = c.getContext("2d"), gr = g.createRadialGradient(64, 40, 4, 64, 64, 64);
    gr.addColorStop(0, "rgba(255,255,255,0.9)"); gr.addColorStop(0.45, "rgba(255,255,255,0.35)"); gr.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(c);
  })();
  const glowGeo = new THREE.PlaneGeometry(1.1, 0.75).rotateX(-Math.PI / 2);
  const glowMat = new THREE.MeshBasicMaterial({ map: glowTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.15 });
  const GLOW = { busy: "#9FC4FF", waiting: STATE.waiting, idle: "#4F7FBF", error: STATE.error };
  const group = new THREE.Group();
  group.name = "fx:screens";

  function drawTile(i, state, color, seed) {
    const g = canvas.getContext("2d"), x = (i % COLS) * TW, y = Math.floor(i / COLS) * TH;
    g.save(); g.beginPath(); g.rect(x, y, TW, TH); g.clip(); g.translate(x, y);
    if (state === "busy" || state === "waiting") {
      g.fillStyle = "#11141b"; g.fillRect(0, 0, TW, TH);
      const r = rng(seed);
      for (let l = 0; l < TH / LH; l++) {
        let cx = 10 + Math.floor(r() * 3) * 10;
        for (let k = 0; k < 4; k++) { const len = 10 + r() * 40; g.fillStyle = k === 0 ? color : CODE[Math.floor(r() * CODE.length)]; g.fillRect(cx, l * LH + 3, len, 5); cx += len + 6; if (cx > TW - 20) break; }
      }
      if (state === "waiting") {
        g.fillStyle = "rgba(0,0,0,0.5)"; g.fillRect(0, 0, TW, TH);
        g.fillStyle = STATE.waiting; g.fillRect(48, 44, 160, 72);
        g.fillStyle = "#1b1306"; g.font = "bold 44px sans-serif"; g.textAlign = "center"; g.fillText("?", 128, 96);
      }
    } else if (state === "idle") {
      const gr = g.createLinearGradient(0, 0, TW, TH), k = (seed % 100) / 100;
      gr.addColorStop(0, `hsl(${205 + k * 30},55%,42%)`); gr.addColorStop(1, `hsl(${245 + k * 20},45%,24%)`);
      g.fillStyle = gr; g.fillRect(0, 0, TW, TH);
    } else if (state === "error") {
      g.fillStyle = "#2a0f12"; g.fillRect(0, 0, TW, TH);
      g.fillStyle = STATE.error; g.fillRect(40, 60, 176, 40);
    } else { g.fillStyle = "#07080b"; g.fillRect(0, 0, TW, TH); }
    g.restore();
    tex.needsUpdate = true;
  }

  return {
    group, uniforms,
    /** Ish joylari o'zgarganda (xona qayta qurilganda) */
    setStations(stations) {
      if (mesh) { group.remove(mesh); mesh.dispose(); }
      cap = stations.length;
      const rows = Math.max(1, Math.ceil(cap / COLS));
      canvas.width = TW * COLS; canvas.height = TH * rows;
      tex.dispose();                                   // o'lcham o'zgardi — GPU tekstura qayta yaratiladi
      uniforms.uTile.value.set(TW / canvas.width, TH / canvas.height);
      aTile = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4);
      geo.setAttribute("aTile", aTile);
      mesh = new THREE.InstancedMesh(geo, material, cap);
      mesh.name = "fx:screens";
      mesh.frustumCulled = false;
      stations.forEach((st, i) => {
        mesh.setMatrixAt(i, _m.compose(_p.set(st.screen.x, st.screen.y, st.screen.z), _q.setFromEuler(_e.set(st.screen.rx || 0, st.screen.ry, 0)), _s.set(st.screen.w, st.screen.h, 1)));
        const u = (i % COLS) * TW / canvas.width, v = 1 - (Math.floor(i / COLS) + 1) * TH / canvas.height;
        aTile.setXYZW(i, u, v, 0, (i * 7) % 13);
        drawTile(i, "off", "#000", i);
      });
      group.add(mesh);
      if (glow) { group.remove(glow); glow.dispose(); }
      glow = new THREE.InstancedMesh(glowGeo, glowMat, cap);
      glow.name = "fx:screen-glow"; glow.frustumCulled = false; glow.renderOrder = 2;
      glow.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
      stations.forEach((st, i) => {
        // ekrandan xodim tomonga 0.3 m, stol usti balandligida
        const ry = st.ry, lz = 0.62;
        glow.setMatrixAt(i, _m.compose(_p.set(st.x + lz * Math.sin(ry), 0.758, st.z + lz * Math.cos(ry)), _q.setFromAxisAngle(UP, ry), _s.setScalar(1)));
        glow.setColorAt(i, _c.set(0, 0, 0));
      });
      glow.instanceColor.needsUpdate = true;
      group.add(glow);
    },
    /** k: 0 kunduz … 1 kech */
    setEvening(k) { glowMat.opacity = 0.12 + 0.68 * k; },
    set(i, state, color, seed) {
      if (!mesh || i >= cap) return;
      drawTile(i, state, color, seed);
      aTile.setZ(i, state === "busy" ? 1 : 0);
      aTile.needsUpdate = true;
      if (glow) { glow.setColorAt(i, GLOW[state] ? _c.set(GLOW[state]) : _c.set(0, 0, 0)); glow.instanceColor.needsUpdate = true; }
    },
    dispose() { if (mesh) mesh.dispose(); if (glow) glow.dispose(); geo.dispose(); material.dispose(); tex.dispose(); glowGeo.dispose(); glowMat.dispose(); glowTex.dispose(); },
  };
}

// ------------------------------------------------------------------ rack LED'lari (servislar)
export function createRackLeds(cap = 24) {
  const geo = new THREE.BoxGeometry(0.06, 0.022, 0.01);
  const material = new THREE.MeshBasicMaterial({ color: "#ffffff" });
  const mesh = instanced(geo, material, cap, "fx:rack-leds");
  mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
  return {
    mesh,
    set(rack, services) {
      let n = 0;
      const fz = rack.z + rack.d / 2 + 0.014;
      services.slice(0, cap).forEach((s, i) => {
        const col = i % 2, row = Math.floor(i / 2);
        mesh.setMatrixAt(n, _m.compose(_p.set(rack.x - 0.14 + col * 0.28, rack.h - 0.28 - row * 0.135, fz), _q.identity(), _s.setScalar(1)));
        _c.set(s.running ? STATE.busy : STATE.error).multiplyScalar(s.running ? 1.6 : 2.4);
        mesh.setColorAt(n, _c);
        n++;
      });
      mesh.count = n;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor.needsUpdate = true;
    },
    dispose() { geo.dispose(); material.dispose(); mesh.dispose(); },
  };
}

// ------------------------------------------------------------------ yordamchi dronlar (subagentlar)
export function createHelpers(cap = 64) {
  const body = new THREE.SphereGeometry(0.11, 14, 10).scale(1, 0.85, 1);
  const visor = new THREE.BoxGeometry(0.12, 0.035, 0.02).translate(0, 0.01, 0.1);
  const mb = new THREE.MeshStandardMaterial({ color: "#E8EAEE", roughness: 0.35, metalness: 0.2 });
  const mv = new THREE.MeshBasicMaterial({ color: "#ffffff" });
  const b = instanced(body, mb, cap, "fx:helpers"), v = instanced(visor, mv, cap, "fx:helpers-visor");
  b.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3).fill(1), 3);
  v.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
  // soya tashlamaydi: soya xaritasi statik (yangilanmaydi) — dron ketgach "arvoh" soya qolmasin
  return {
    meshes: [b, v],
    /** list: [{x, y, z, ry, color, born, phase}] */
    update(list, t, motion = 1) {
      let n = 0;
      for (const h of list) {
        if (n >= cap) break;
        const k = Math.min(1, (t - h.born) / 0.4), s = k * (2 - k);
        _q.setFromAxisAngle(UP, h.ry + Math.sin(t * 0.9 + h.phase) * 0.4 * motion);
        _m.compose(_p.set(h.x, h.y + Math.sin(t * 2.2 + h.phase) * 0.05 * motion, h.z), _q, _s.setScalar(Math.max(1e-3, s)));
        b.setMatrixAt(n, _m); v.setMatrixAt(n, _m);
        _c.set(h.color);
        b.setColorAt(n, _c.clone().lerp(_white, 0.25));   // korpus — yordamchi rangida (pastel)
        v.setColorAt(n, _c);                              // visor ≤ 1.0: waiting rombi bilan raqobatlashmasin (bloom'ga tushmaydi)
        n++;
      }
      b.count = v.count = n;
      for (const m of [b, v]) { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; }
    },
    dispose() { body.dispose(); visor.dispose(); mb.dispose(); mv.dispose(); b.dispose(); v.dispose(); },
  };
}

// ------------------------------------------------------------------ konvertlar (SendMessage)
export function createEnvelopes(cap = 16) {
  const paper = new THREE.BoxGeometry(0.36, 0.03, 0.24);
  const band = new THREE.BoxGeometry(0.37, 0.034, 0.05);
  const mp = new THREE.MeshStandardMaterial({ color: "#F7F5F1", roughness: 0.7 });
  const mbnd = new THREE.MeshBasicMaterial({ color: "#ffffff" });
  const p = instanced(paper, mp, cap, "fx:envelope"), b = instanced(band, mbnd, cap, "fx:envelope-band");
  b.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
  const flights = [];
  return {
    meshes: [p, b],
    send(from, to, color) { if (flights.length < cap) flights.push({ a: from.clone(), b: to.clone(), t: 0, dur: 1.2 + from.distanceTo(to) * 0.06, color }); },
    get active() { return flights.length > 0; },
    update(dt) {
      for (let i = flights.length - 1; i >= 0; i--) { flights[i].t += dt / flights[i].dur; if (flights[i].t >= 1) flights.splice(i, 1); }
      flights.forEach((f, n) => {
        const k = f.t * f.t * (3 - 2 * f.t);
        _p.lerpVectors(f.a, f.b, k); _p.y += Math.sin(Math.PI * k) * 1.2;
        _q.setFromAxisAngle(UP, Math.atan2(f.b.x - f.a.x, f.b.z - f.a.z) + Math.sin(f.t * 12) * 0.15);
        _m.compose(_p, _q, _s.setScalar(1));
        p.setMatrixAt(n, _m); b.setMatrixAt(n, _m);
        b.setColorAt(n, _c.set(f.color).multiplyScalar(1.4));
      });
      p.count = b.count = flights.length;
      p.instanceMatrix.needsUpdate = b.instanceMatrix.needsUpdate = true;
      if (b.instanceColor) b.instanceColor.needsUpdate = true;
    },
    dispose() { paper.dispose(); band.dispose(); mp.dispose(); mbnd.dispose(); p.dispose(); b.dispose(); },
  };
}
