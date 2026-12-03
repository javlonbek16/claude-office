// Renderer, post-processing, yorug'lik va kun/kech (art-direction §4–5, scene-plan §3–4).
// Sifat darajalari:
//   low  — PR 1, MSAA×2 render target, bloom yo'q, soya 1024²
//   med  — PR ≤ 1.5, MSAA×4, bloom (HDR threshold 1.1 — faqat emissive porlaydi), soya 1024²   (standart)
//   high — PR ≤ 2, MSAA×4, bloom, soya 2048², odamlar ham soya tashlaydi
// AO — polga bake qilingan kontakt-AO (props/furniture.js), GTAO yo'q. Soya xaritasi faqat kerak bo'lganda yangilanadi.
import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { C } from "../world/palette.js";

// Fon (art-direction §2: radial #161A23 → #0B0D12). Fon HDR render target'da chiziladi va OutputPass'da ACES'dan
// o'tadi — ACES qorong'i ranglarni ~3× to'qlashtiradi (natija deyarli #000). Shu sabab rang ACES'ning teskarisi bilan
// oldindan "ko'tariladi": ekranda aynan dizayndagi hex chiqadi.
export function acesInv(target, exposure = 0.96) {
  const fit = (v) => (v * (v + 0.0245786) - 0.000090537) / (v * (0.983729 * v + 0.432951) + 0.238081);
  let lo = 0, hi = 4;
  for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (fit((m * exposure) / 0.6) < target) lo = m; else hi = m; }
  return lo;
}
function backgroundTexture(exposure = 0.95) {
  const c = document.createElement("canvas"); c.width = c.height = 512;
  const g = c.getContext("2d");
  const lift = (hex) => { const col = new THREE.Color(hex); return new THREE.Color(acesInv(col.r, exposure), acesInv(col.g, exposure), acesInv(col.b, exposure)).getStyle(); };
  const gr = g.createRadialGradient(256, 230, 10, 256, 256, 360);
  gr.addColorStop(0, lift(C.bg0)); gr.addColorStop(1, lift(C.bg1));
  g.fillStyle = gr; g.fillRect(0, 0, 512, 512);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export const QUALITY = {
  low: { pr: 1, samples: 2, bloom: false, shadow: 1024, humanShadow: false },
  med: { pr: 1.5, samples: 4, bloom: true, shadow: 1024, humanShadow: false },
  high: { pr: 2, samples: 4, bloom: true, shadow: 2048, humanShadow: true },
};

const DAY = { sun: new THREE.Color("#FFF1DC"), sunI: 3.0, hemi: new THREE.Color("#DDE8FF"), ground: new THREE.Color("#8A6E55"), hemiI: 0.75, env: 0.5, exp: 0.92, bloom: 0.45 };
const EVE = { sun: new THREE.Color("#9DB2FF"), sunI: 0.35, hemi: new THREE.Color("#3A4766"), ground: new THREE.Color("#2A2420"), hemiI: 0.45, env: 0.22, exp: 1.0, bloom: 0.65 };
const MAX_LAMPS = 4;

export function createPipeline(canvas, quality = "med", { bloom: allowBloom = true, env = true } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance", stencil: false });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;              // statik soya: faqat needsUpdate bo'lganda
  renderer.shadowMap.needsUpdate = true;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.info.autoReset = false;                     // composer bir kadrda bir necha marta chizadi

  const scene = new THREE.Scene();
  const bg = backgroundTexture();
  scene.background = bg;
  const pmrem = new THREE.PMREMGenerator(renderer);
  // 128² yetadi (aks faqat shisha/metallda, yumshoq) — 256² ga nisbatan blur pass'lari ~4× arzon
  // env=false: PMREM yo'q (sovuq keshda ~400 ms task), IBL o'rniga hemisfera kuchliroq (tajriba: ?env=0)
  const envRT = env ? pmrem.fromScene(new RoomEnvironment(), 0.04, 0.1, 100, { size: 128 }) : null;
  scene.environment = envRT ? envRT.texture : null;
  const hemiBoost = env ? 0 : 0.35;

  const hemi = new THREE.HemisphereLight();
  const sun = new THREE.DirectionalLight();
  sun.castShadow = true;
  sun.shadow.bias = -0.0003;
  sun.shadow.normalBias = 0.02;
  sun.shadow.radius = 3;
  sun.shadow.intensity = 0.72;                         // soya hech qachon sof qora emas (0.65 → biroz kontrastliroq)
  scene.add(hemi, sun, sun.target);
  // isitish (warmDraw) uchun: yorug'liklar 31-qatlamda ham ko'rinadi — dastur kaliti asosiy render bilan bir xil bo'lsin
  const WARM_LAYER = 31;
  const warmRT = new THREE.WebGLRenderTarget(8, 8, { type: THREE.HalfFloatType });
  const warmCam = new THREE.OrthographicCamera();
  const quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  hemi.layers.enable(WARM_LAYER); sun.layers.enable(WARM_LAYER);
  const lamps = [];
  for (let i = 0; i < MAX_LAMPS; i++) {
    const pl = new THREE.PointLight(C.lamp, 0, 4, 2);
    pl.userData.I = 0; pl.visible = true;            // har doim sahnada — shader dasturi almashmasin
    pl.layers.enable(WARM_LAYER);
    scene.add(pl); lamps.push(pl);
  }

  let q = QUALITY[quality] ? quality : "med", Q = QUALITY[q];
  let composer = null, bloom = null, width = 1, height = 1, pr = 1, evening = 0, bloomWarm = false;

  function buildComposer() {
    if (composer) { composer.renderTarget1.dispose(); composer.renderTarget2.dispose(); composer.passes.forEach((p) => p.dispose && p.dispose()); }
    const rt = new THREE.WebGLRenderTarget(width * pr, height * pr, { type: THREE.HalfFloatType, samples: Q.samples });
    composer = new EffectComposer(renderer, rt);
    composer.setPixelRatio(pr);
    composer.setSize(width, height);
    composer.addPass(new RenderPass(scene, null));
    bloom = Q.bloom && allowBloom ? new UnrealBloomPass(new THREE.Vector2(width, height), 0.45, 0.4, 1.1) : null;
    if (bloom) { bloom.enabled = bloomWarm; composer.addPass(bloom); }   // shader'lari isitilmaguncha o'chiq (warmBloom)
    composer.addPass(new OutputPass());
    applyTime();
  }
  function applyQuality() {
    pr = Math.min(window.devicePixelRatio || 1, Q.pr);
    renderer.setPixelRatio(pr);
    renderer.setSize(width, height, false);
    if (sun.shadow.mapSize.x !== Q.shadow) {
      sun.shadow.mapSize.set(Q.shadow, Q.shadow);
      if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
    }
    renderer.shadowMap.needsUpdate = true;
    buildComposer();
  }

  /** Xona o'lchamiga qarab quyosh soyasi kamerasi va chiroqlar joyi. */
  function fitLights(layout) {
    const { W, D } = layout.room, r = Math.hypot(W, D) / 2 + 0.5;
    sun.position.set(-0.62 * 12, 11, -0.46 * 12);      // chap-orqadan: derazalardan polga "light patch"
    sun.target.position.set(0, 0, 0);
    Object.assign(sun.shadow.camera, { left: -r, right: r, top: r, bottom: -r, near: 1, far: 40 });
    sun.shadow.camera.updateProjectionMatrix();
    lamps.forEach((pl, i) => {
      const l = layout.lamps[i];
      if (l) { pl.position.set(l[0], l[1], l[2]); pl.userData.I = l[3]; pl.distance = l[4]; }
      else pl.userData.I = 0;
    });
    applyTime();
    renderer.shadowMap.needsUpdate = true;
  }

  /** k: 0 — kunduz, 1 — kech (oraliq qiymat — silliq o'tish). */
  function setEvening(k) { evening = THREE.MathUtils.clamp(k, 0, 1); applyTime(); }
  function applyTime() {
    const k = evening, lerp = THREE.MathUtils.lerp;
    sun.color.copy(DAY.sun).lerp(EVE.sun, k); sun.intensity = lerp(DAY.sunI, EVE.sunI, k);
    hemi.color.copy(DAY.hemi).lerp(EVE.hemi, k); hemi.groundColor.copy(DAY.ground).lerp(EVE.ground, k); hemi.intensity = lerp(DAY.hemiI, EVE.hemiI, k) + hemiBoost * (1 - 0.5 * k);
    scene.environmentIntensity = lerp(DAY.env, EVE.env, k);
    renderer.toneMappingExposure = lerp(DAY.exp, EVE.exp, k);
    lamps.forEach((pl) => (pl.intensity = pl.userData.I * k));
    if (bloom) bloom.strength = lerp(DAY.bloom, EVE.bloom, k);
  }

  function setSize(w, h) {
    width = Math.max(1, w | 0); height = Math.max(1, h | 0);
    renderer.setSize(width, height, false);
    if (composer) composer.setSize(width, height);
  }

  function render(camera) {
    composer.passes[0].camera = camera;
    composer.render();
  }

  applyQuality();

  return {
    renderer, scene, sun, hemi, lamps,
    get quality() { return q; },
    get Q() { return Q; },
    get evening() { return evening; },
    setQuality(level) { if (!QUALITY[level] || level === q) return false; q = level; Q = QUALITY[q]; applyQuality(); return true; },
    setSize, render, fitLights, setEvening,
    compileAsync: (obj, camera) => renderer.compileAsync(obj, camera, scene),
    /**
     * Shader'ni haqiqiy render nishoni (HDR RT) bilan kompilyatsiya qiladi: dastur kaliti outputColorSpace/toneMapping'ga
     * bog'liq — RT'siz kompilyatsiya ekran varianti bo'lib, keyin baribir qayta kompilyatsiya bo'lardi.
     */
    compileFor(obj, camera) {
      const prev = renderer.getRenderTarget();
      renderer.setRenderTarget(composer ? composer.renderTarget1 : null);
      try { renderer.compile(obj, camera, scene); } finally { renderer.setRenderTarget(prev); }
    },
    /**
     * "Isitish": obyektni haqiqiy sahna yorug'ligi bilan 8×8 HDR RT'ga bir marta chizadi. Bu drayver (Mesa/ANGLE) shader'ni
     * birinchi chizishda yakunlaydi — compile() yetmaydi. Faqat shu obyekt chiziladi (31-qatlam), soya xaritasiga tegilmaydi.
     */
    warmDraw(obj, camera) {
      const prevT = renderer.getRenderTarget(), prevSM = renderer.shadowMap.needsUpdate;
      const hidden = [];
      for (let p = obj; p; p = p.parent) if (!p.visible) { hidden.push(p); p.visible = true; }
      const fc = obj.frustumCulled, had31 = obj.layers.isEnabled(WARM_LAYER);
      obj.frustumCulled = false; obj.layers.enable(WARM_LAYER);
      warmCam.copy(camera); warmCam.layers.set(WARM_LAYER);
      renderer.shadowMap.needsUpdate = false;
      renderer.setRenderTarget(warmRT);
      try { renderer.render(scene, warmCam); }
      finally {
        renderer.setRenderTarget(prevT);
        renderer.shadowMap.needsUpdate = prevSM;
        obj.frustumCulled = fc; if (!had31) obj.layers.disable(WARM_LAYER);
        hidden.forEach((p) => (p.visible = false));
      }
    },
    /**
     * Bloom'ning ~8 ta shader'ini (highpass, 5 xil blur yadrosi, composite, blend) bittadan alohida task'larda kompilyatsiya
     * qiladi, keyin bloom'ni yoqadi — birinchi kadr bu dasturlarni bir task'da kompilyatsiya qilmasin.
     */
    async warmBloom(nextTask, camera) {
      if (!bloom || bloomWarm) { bloomWarm = true; if (bloom) bloom.enabled = true; return; }
      const mats = [];
      for (const v of Object.values(bloom)) { if (v && v.isMaterial) mats.push(v); else if (Array.isArray(v)) v.forEach((m) => m && m.isMaterial && mats.push(m)); }
      const geo = new THREE.PlaneGeometry(2, 2);
      for (const m of mats) {
        const q = new THREE.Mesh(geo, m);
        q.frustumCulled = false;
        const prev = renderer.getRenderTarget();
        renderer.setRenderTarget(warmRT);                   // bloom pass'lari RT'ga chizadi — o'sha variant, haqiqiy draw
        try { renderer.render(q, quadCam); } catch (err) { console.warn("[scene] bloom warm", err); }
        renderer.setRenderTarget(prev);
        await nextTask();
      }
      geo.dispose();
      bloomWarm = true;
      if (bloom) bloom.enabled = true;
    },
    dispose() {
      if (composer) { composer.renderTarget1.dispose(); composer.renderTarget2.dispose(); composer.passes.forEach((p) => p.dispose && p.dispose()); }
      if (sun.shadow.map) sun.shadow.map.dispose();
      envRT && envRT.dispose(); pmrem.dispose(); bg.dispose(); warmRT.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}
