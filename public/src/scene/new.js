// Yangi 3D sahna — createScene kontrakti (docs/architecture.md §3.4). Fasad (scene/index.js) `?scene=new` bilan shuni tanlaydi.
// Ichki tuzilma:
//   render/pipeline.js — renderer, sifat (low/med/high), bloom, yorug'lik, kun/kech
//   render/camera.js   — izometrik ortografik kamera, insets, focus/home/burish tween'lari
//   world/*            — palitra, kod teksturalari, joylashuv (pod generatori), xona qobig'i
//   props/furniture.js — Kenney mebeli (InstancedMesh), pol kontakt-AO bake
//   characters/*       — bake qilingan odamlar (LOD0/LOD1), pozalar, xodim boshqaruvi
//   fx/indicators.js   — halqa, romb, z, blob, ekranlar, rack LED, dronlar, konvertlar (hammasi instanced)
// Render rejimlari: idle — 0 fps (kadr chizilmaydi), ambient — 30 fps, interactive — 60 fps; document.hidden → 0.
import * as THREE from "three";
import { createPipeline } from "./render/pipeline.js";
import { createCameraRig, PX_PER_M_REF } from "./render/camera.js";
import { isClick, isTouchpadPan, wheelZoomFactor, PAD_STREAM_MS } from "./render/controls-map.js";
import { labelPrio, pinned } from "./render/label-prio.js";
import { readTokens, STATE } from "./world/palette.js";
import { computeLayout, podsFor, POD_SEATS, DEVICE_SETS } from "./world/layout.js";
import { createRoomMaterials, buildRoom, updateWallVisibility } from "./world/room.js";
import { logoTexture } from "./world/textures.js";
import { normalizeBrand, brandVisible, checkLogoBlob, LOGO_MAX_PX } from "./world/brand.js";
import { createFurnitureMaterials, loadFurniture, buildFurniture, bakeFloorAO } from "./props/furniture.js";
import { loadHumanKit } from "./characters/humans.js";
import { createAgents } from "./characters/agents.js";
import { isLead } from "./characters/looks.js";
import { createRings, createDiamonds, createSleepZ, createBlobs, createSelection, createScreens, createRackLeds, createHelpers, createEnvelopes } from "./fx/indicators.js";
import { clearCache } from "./assets.js";

/** WebGL ishlamasa: kontrakt metodlari bo'sh, `error {stage:'webgl'}` chiqadi (UI terminal/boshqaruv ishlayveradi). */
function deadScene(err) {
  const ls = {};
  queueMicrotask(() => (ls.error || []).forEach((f) => f({ stage: "webgl", err })));
  const noop = () => {};
  return { setOffice: noop, focus: noop, setHighlight: noop, setViewportInsets: noop, resize: noop, setQuality: noop, invalidate: noop, setTimeOfDay: noop,
    cameraCommand: noop, attachLabel: noop, detachLabel: noop, projectToScreen: () => null, dispose: noop,
    on(n, cb) { (ls[n] ||= []).push(cb); return () => { ls[n] = ls[n].filter((f) => f !== cb); }; },
    stats: () => ({ fps: 0, calls: 0, tris: 0, frameMs: 0, mode: "idle" }) };
}

const STATES = new Set(["busy", "waiting", "idle", "off"]);
const DEFAULT_PACK = "quaternius-ubc";                 // sukut personaj paketi (CC0) — packs/index.json "default" bilan bir xil
const PACK_ID = /^[a-z0-9][a-z0-9-]{1,40}$/;
const HUMAN_LOD_PX = PX_PER_M_REF * 1.6;               // shundan kichik masshtabda odamlar LOD1 da (umumiy kadr)

/**
 * @param {HTMLElement} container
 * @param {{assetsBase?: string, furnitureBase?: string, quality?: 'low'|'med'|'high', labelLayer?: HTMLElement,
 *          reducedMotion?: boolean, timeOfDay?: 'day'|'night'|'evening'|'auto', autoQuality?: boolean}} [opts]
 */
export function createScene(container, opts = {}) {
  // Startup profili: har bosqichning sinxron vaqti (ms) — stats().startup (long task'larni topish uchun)
  const startup = {};
  const timed = (name, fn) => { const t0 = performance.now(); const r = fn(); startup[name] = Math.round(((startup[name] || 0) + performance.now() - t0) * 10) / 10; return r; };
  readTokens();
  const assetsBase = opts.assetsBase ?? "models/";
  const furnitureBase = opts.furnitureBase ?? `${assetsBase}furniture/`;
  const commonDevicesBase = opts.commonDevicesBase ?? `${assetsBase}devices/`;   // monitor, oq klaviatura — barcha paketlarda umumiy
  const humansBase = opts.humansBase ?? `${assetsBase}humans/`;
  const packRoot = opts.packRoot ?? `${assetsBase}../`;   // public/ ildizi: pack.json yo'llari (base, files) shunga nisbatan
  const packsBase = opts.packsBase ?? `${packRoot}packs/`;
  // real mocap yozish/sichqoncha kliplari (rohr-mocap paketi); opts.mocapUrl === false — o'chirilgan (eski engashib yozish)
  const mocapUrl = opts.mocapUrl === false ? undefined : opts.mocapUrl ?? `${packRoot}models/mocap/typing.glb`;
  let activePack = null;                               // faol personaj paketi manifesti (loadPeople)
  const labelLayer = opts.labelLayer || null;
  const motion = opts.reducedMotion ? 0 : 1;
  const listeners = {};
  const emit = (ev, data) => (listeners[ev] || []).slice().forEach((f) => { try { f(data); } catch (e) { console.error(e); } });

  const canvas = document.createElement("canvas");
  canvas.id = "scene3d";
  canvas.style.cssText = "display:block;width:100%;height:100%;touch-action:none;outline:none";
  container.appendChild(canvas);

  let pipe;
  try { pipe = timed("pipeline", () => createPipeline(canvas, opts.quality || "med", { bloom: !opts.reducedMotion })); }
  catch (err) { canvas.remove(); return deadScene(err); }
  const { scene } = pipe;
  const rig = createCameraRig(canvas);
  const camera = rig.camera;

  // ---------------------------------------------------------------- materiallar, fx, guruhlar
  const M = createRoomMaterials();
  applyBrand();
  const kmat = createFurnitureMaterials(M.glass);
  const fx = {
    rings: createRings(), diamonds: createDiamonds(), zzz: createSleepZ(), blobs: createBlobs(), select: createSelection(),
    screens: createScreens(), rack: createRackLeds(), helpers: createHelpers(), envelopes: createEnvelopes(),
  };
  fx.rings.uniforms.uMotion.value = motion;
  fx.screens.uniforms.uMotion.value = motion;
  const fxGroup = new THREE.Group();
  fxGroup.name = "fx";
  fxGroup.add(fx.rings.mesh, ...fx.diamonds.meshes, fx.zzz.mesh, fx.blobs.mesh, fx.select.mesh, fx.screens.group, fx.rack.mesh, ...fx.helpers.meshes, ...fx.envelopes.meshes);
  const world = new THREE.Group(), people = new THREE.Group();
  world.name = "world"; people.name = "people";
  scene.add(world, people, fxGroup);
  const roles = opts.roles || {};
  const agents = createAgents(people, fx, { onActivity: (a) => emit("activity", a), alias: roles.ALIAS || {}, helperColors: roles.HELPER_COLORS || {} });
  agents.setShadows(pipe.Q.humanShadow);

  // ---------------------------------------------------------------- holat
  let devices = DEVICE_SETS.kenney;                     // ish joyi qurilmalari to'plami (faol paketda "devices" bo'lsa — o'shaniki)
  let layout = null, room = null, furn = null, lib = null, nPods = 0, sess, lastKey = "", services = [], lastSnap = null;
  const seats = new Map();                              // role → {lead:true} | {n}
  let invalid = true, disposed = false, holdRender = 0, firstLayout = true, atHome = true;
  let homeBeforeFocus = null;                            // fokus ochilganda kamera uy kadrida edimi (null — fokus yo'q)
  let raf = 0, lastT = performance.now(), lastDraw = 0, interactiveUntil = 0, animating = true, t = 0, mode = "idle";

  function stationIndex(seat) { return seat.lead ? layout.stations.length - 1 : seat.n; }

  function rebuild(pods) {
    nPods = pods;
    layout = computeLayout(nPods, devices);
    if (room) room.dispose();
    room = timed("room", () => buildRoom(layout, M));
    world.add(room.group);
    for (const [role, seat] of seats) { const e = agents.ents.get(role); if (e) e.seat = stationIndex(seat); }
    rebuildFurniture();                            // o'rin indekslari yangi layout'ga — stul masshtabi to'g'ri o'ringa
    pipe.fitLights(layout);
    rig.setRoom(layout, firstLayout || atHome);   // foydalanuvchi qimirlatmagan bo'lsa yangi pod ham kadrga sig'sin
    firstLayout = false;
    fx.screens.setStations(layout.stations);
    agents.setStations(layout.stations);
    fx.rack.set(layout.rack, services);
    updateRackRing();
    updateWallVisibility(room.sides, rig.azimuth());
    pipe.renderer.shadowMap.needsUpdate = true;
    invalid = true;
  }
  // Pol AO: birinchi kadrni to'smaydi — bake bo'sh vaqtda (requestIdleCallback) qilinadi va layout hash bo'yicha
  // keshlanadi (ofis almashtirishda qayta bake qilinmaydi). Shader o'zgarmasin deb aoMap doim bor (1×1 oq zaxira).
  const aoBlank = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  aoBlank.needsUpdate = true;
  M.floor.aoMap = aoBlank;
  M.floor.aoMapIntensity = 1;
  const aoCache = new Map();                           // hash → CanvasTexture (oxirgi 3 tasi)
  let aoJob = 0;
  function scheduleAO(placements) {
    const R = layout.rack, extra = [{ x: R.x, z: R.z, w: R.w, d: R.d, h: R.h }];
    const key = JSON.stringify([layout.room.W, layout.room.D, placements, extra, !!lib]);
    const apply = (tex) => { if (M.floor.aoMap !== tex) { M.floor.aoMap = tex; invalid = true; wake(); } };
    if (aoCache.has(key)) return apply(aoCache.get(key));
    const job = ++aoJob, L = layout, lb = lib;
    const run = () => {
      if (disposed || job !== aoJob) return;
      const tex = timed("floorAO", () => bakeFloorAO({ ...L, placements }, lb || {}, extra));
      aoCache.set(key, tex);
      if (aoCache.size > 3) { const [k, t] = aoCache.entries().next().value; if (t !== tex) t.dispose(); aoCache.delete(k); }
      apply(tex);
    };
    if (typeof requestIdleCallback === "function") requestIdleCallback(run, { timeout: 800 }); else setTimeout(run, 50);
  }
  // Stullar o'tirgan odam bo'yiga moslashadi va ayolda stolga suriladi (agents.chairScales): mebel bitta statik mesh — masshtab o'zgarsa qayta bake
  // (draw call o'zgarmaydi; faqat xodimlar tarkibi/odam modeli almashganda, ~20–30 ms).
  let chairKey = "";
  function furniturePlacements() {
    const list = agents.chairScales();
    chairKey = JSON.stringify([nPods, list]);
    if (!list.length) return layout.placements;
    const P = layout.placements.slice();
    for (const [seat, k, dz] of list) {   // dz — stul ish joyi +z (stol) tomonga surilishi (agents seat-fit)
      const st = layout.stations[seat], i = st && st.chair;
      if (i == null || !P[i]) continue;
      P[i] = P[i].slice(); P[i][5] *= k;
      if (dz) { P[i][1] += dz * Math.sin(st.ry); P[i][2] += dz * Math.cos(st.ry); }
    }
    return P;
  }
  function rebuildFurniture() {
    if (furn) { furn.dispose(); furn = null; }
    const placements = furniturePlacements();
    if (lib) { furn = timed("furniture", () => buildFurniture(lib, placements, kmat)); world.add(furn.group); }
    scheduleAO(placements);
  }
  function syncChairs() {
    if (JSON.stringify([nPods, agents.chairScales()]) === chairKey) return;
    rebuildFurniture();
    pipe.renderer.shadowMap.needsUpdate = true;
    invalid = true;
  }
  function updateRackRing() {
    const dead = services.some((s) => !s.running);
    fx.rings.set("__rack", { x: layout.rack.x, z: layout.rack.z + 0.75, state: dead ? "error" : "none", phase: 0, scale: 0.9 });
  }

  // ---------------------------------------------------------------- asset'lar (fonda)
  // Shader'lar oldindan (parallel) kompilyatsiya qilinadi; 4 s dan oshsa kutmasdan davom etamiz
  // Shader'lar bo'laklab kompilyatsiya qilinadi: material (va instancing/skinning varianti) boshiga alohida task.
  // Bu drayverda KHR_parallel_shader_compile amalda sinxron — hammasini bir task'da qilish 1–2 s long task beradi.
  const nextTask = () => new Promise((r) => setTimeout(r, 0));
  async function precompile(root, stage) {
    const t0 = performance.now(), seen = new Map();
    root.traverse((o) => {
      if (!(o.isMesh || o.isPoints || o.isSprite) || !o.material) return;
      const ms = Array.isArray(o.material) ? o.material : [o.material];
      const key = ms.map((m) => m.uuid).join() + (o.isInstancedMesh ? "i" : "") + (o.isSkinnedMesh ? "s" : "") + (o.receiveShadow ? "r" : "") + (o.geometry.attributes.color ? "c" : "");
      if (!seen.has(key)) seen.set(key, o);
    });
    for (const o of seen.values()) {
      if (disposed) return;
      const c = o.clone(false);
      c.visible = true;
      const tmp = new THREE.Group();
      tmp.add(c);
      tmp.updateMatrixWorld(true);
      try { pipe.compileFor(tmp, camera); } catch (err) { console.warn("[scene] compile", err); }
      await nextTask();
    }
    startup[`compile_${stage}`] = Math.round(performance.now() - t0);
    startup[`programs_${stage}`] = seen.size;
  }
  // birinchi kadr: avval qobiq shader'lari (bo'laklab), keyin chiziladi
  holdRender++;
  const shellReady = nextTask().then(() => precompile(scene, "shell")).finally(() => { holdRender--; invalid = true; wake(); });
  // bloom shader'lari birinchi kadrdan keyin, bittadan (bloom shu paytgacha o'chiq)
  shellReady.then(() => nextTask()).then(async () => { const t = performance.now(); await pipe.warmBloom(nextTask, camera); startup.compile_bloom = Math.round(performance.now() - t); invalid = true; wake(); });
  // progress: {loaded, total, ratio, stage} — mehmon "yuklanmoqda" kartasi uchun
  const prog = { f: [0, 0], h: [0, 7], done: false };
  function progress(stage, loaded, total) {
    if (stage === "furniture") prog.f = [loaded, total]; else prog.h = [loaded, total];
    const l = prog.f[0] + prog.h[0], t = Math.max(1, prog.f[1] + prog.h[1]);
    emit("progress", { loaded: l, total: t, ratio: Math.min(0.99, l / t), stage });
  }
  rebuild(1);
  // personaj paketi — bitta so'rov: mebel (ish joyi qurilmalari) va odamlar yuklovchisi shu natijani ishlatadi
  const packP = resolveCharacterPack();
  (async () => {
    try {
      if (opts.debug) console.log("[scene] furniture…");
      // personaj paketi manifestida "devices" bo'lsa (OW) — ish joyi qurilmalari o'sha paketdan (layout to'plami ham)
      const devBase = packP.then((m) => (m && typeof m.devices === "string" ? packRoot + m.devices : null));
      lib = await loadFurniture(furnitureBase, (name, err) => console.warn(`[scene] mebel yuklanmadi: ${name}`, err), (loaded, total) => progress("furniture", loaded, total), devBase, commonDevicesBase);
      if (disposed) return;
      if (lib.__catalog) kmat.setPalette(lib.__catalog.palette);
      if (DEVICE_SETS[lib.__devices] !== devices) { devices = DEVICE_SETS[lib.__devices]; rebuild(nPods); }
      else rebuildFurniture();
      pipe.renderer.shadowMap.needsUpdate = true;
      holdRender++;
      timed("compileWorldSync", () => 0);
      const tw = performance.now();
      await shellReady;
      await precompile(world, "world");
      startup.compileWorldWait = Math.round(performance.now() - tw);
      holdRender--;
      invalid = true; wake();
    } catch (err) { emit("error", { stage: "assets", err }); }
    try {
      if (opts.debug) console.log("[scene] humans…");
      const kit = await loadPeople();
      if (opts.debug) console.log("[scene] humans loaded");
      if (disposed) return;
      // 1) bitta vaqtinchalik odam bilan shader'lar parallel kompilyatsiya (asosiy oqim to'silmaydi)
      const w = timed("humansWarmup", () => agents.warmup(kit));
      w.object.position.set(0, -50, 0);
      scene.add(w.object);
      const tp = performance.now();
      await precompile(w.object, "people");
      startup.compilePeopleWait = Math.round(performance.now() - tp);
      w.object.removeFromParent(); w.dispose();
      // 2) odamlar bo'laklab: har task'da 2 ta, oralarida kadr chiziladi
      const yieldFn = () => new Promise((r) => setTimeout(r, 0)).then(() => { invalid = true; wake(); });
      const tb = performance.now();
      await agents.setKit(kit, { per: 2, yieldFn });
      startup.humansBuildWall = Math.round(performance.now() - tb);
      if (!disposed) syncChairs();
      invalid = true; wake();
    } catch (err) { holdRender = 0; emit("error", { stage: "assets", err }); console.warn("[scene] odamlar yuklanmadi — placeholder qoladi", err); }
    if (!disposed) { prog.done = true; emit("progress", { loaded: prog.f[1] + prog.h[1], total: prog.f[1] + prog.h[1], ratio: 1, stage: "compile" }); emit("ready"); }
  })();

  // Odamlar — personaj paketi (ADR-0029, public/packs/<id>/pack.json). Tanlov: opts.characters (URL ?chars=<id>) →
  // packs/index.json "active" → sukut quaternius-ubc (Quaternius UBC, CC0). ixtiyoriy ow paketi (shaxsiy, notijoriy) faqat aniq yoqilganda;
  // paket topilmasa yoki yuklanmasa — UBC. Faol paket manifesti: "pack" hodisasi va stats().pack (credits oynasi uchun).
  // dev: opts.owUrl / opts.owFemaleUrl — "url,url" (OW paketida sukut ro'yxat o'rniga); opts.ow === false — doim UBC (eski ?ow=0)
  async function loadPeople() {
    const m = await packP;
    if (m && m.loader === "ow") {
      const base = opts.owBase ?? packRoot + m.base;
      const list = (v, names) => (v ? String(v).split(",").filter(Boolean) : names.map((n) => `${base}${n}.glb`));
      try {
        // OW kodi dinamik: faqat shu paket faol bo'lganda yuklanadi, tijoriy build'da fayl yo'q (build.sh --commercial)
        const { loadOWKits, OW_FILES } = await import("./characters/humans-ow.js");
        const kit = await loadOWKits(list(opts.owUrl, OW_FILES.male), list(opts.owFemaleUrl, OW_FILES.female), (l, t) => progress("humans", l, t), { mocap: mocapUrl });
        setPack(m);
        return kit;
      } catch (err) { console.warn(`[scene] '${m.id}' personaj paketi yuklanmadi — sukut (UBC)`, err); }
    }
    const kit = await loadHumanKit(opts.humansBase ?? (m && m.loader === "ubc" ? packRoot + m.base : humansBase), (loaded, total) => progress("humans", loaded, total), { mocap: mocapUrl });
    setPack(m && m.loader === "ubc" ? m : await fetchPack(DEFAULT_PACK));
    return kit;
  }
  function setPack(m) { if (!m) return; activePack = m; emit("pack", m); }
  async function fetchPack(id) {
    if (!PACK_ID.test(id)) return null;
    try {
      const r = await fetch(`${packsBase}${id}/pack.json`, { credentials: "same-origin" });
      const m = r.ok ? await r.json() : null;
      return m && m.id === id && m.kind === "character" && (m.loader === "ubc" || m.loader === "ow") && typeof m.base === "string" ? m : null;
    } catch { return null; }
  }
  async function resolveCharacterPack() {
    if (opts.ow === false) return fetchPack(DEFAULT_PACK);
    let id = opts.characters;
    if (!id) {
      try { const r = await fetch(`${packsBase}index.json`, { credentials: "same-origin" }); if (r.ok) id = (await r.json()).active; } catch {}
    }
    return (id && (await fetchPack(id))) || (id !== DEFAULT_PACK ? fetchPack(DEFAULT_PACK) : null);
  }

  // Devordagi brend belgisi (white-label): config/brand.json (public/ ildiziga nisbatan; opts.brandUrl). Fayl yo'q, bo'sh yoki
  // noto'g'ri — belgi ko'rinmaydi; logo rasmi noto'g'ri/katta — faqat nom (ogohlantirish, xato emas). Bitta material, draw call o'zgarmaydi.
  async function applyBrand() {
    const url = opts.brandUrl ?? `${assetsBase}../config/brand.json`, root = url.slice(0, url.lastIndexOf("config/"));
    let brand;
    try {
      const r = await fetch(url, { credentials: "same-origin" });
      if (!r.ok) return;
      brand = normalizeBrand(await r.json());
    } catch (err) { console.warn("[scene] brand.json o'qilmadi — belgi yo'q", err); return; }
    brand.warnings.forEach((w) => console.warn(`[scene] brand.json: ${w}`));
    let image = null;
    if (brand.logo && typeof createImageBitmap === "function") {
      try {
        const r = await fetch(root + brand.logo, { credentials: "same-origin" });
        const blob = r.ok ? await r.blob() : null;
        const chk = blob ? checkLogoBlob(blob.size, blob.type) : { ok: false, reason: `HTTP ${r.status}` };
        if (!chk.ok) throw new Error(chk.reason);
        image = await createImageBitmap(blob);
        if (image.width > LOGO_MAX_PX || image.height > LOGO_MAX_PX) { image.close(); image = null; throw new Error(`logo o'lchami > ${LOGO_MAX_PX} px`); }
      } catch (err) { console.warn(`[scene] brand logo (${brand.logo}) ishlatilmadi — faqat nom`, err.message || err); brand.logo = ""; }
    }
    if (disposed || !brandVisible(brand)) { if (image) image.close(); return; }
    const old = M.logo.map;
    M.logo.map = logoTexture(brand, image);
    M.logo.visible = true;
    old.dispose();
    if (image) image.close();
    invalid = true; wake();
  }

  // ---------------------------------------------------------------- setOffice
  function setOffice(snap) {
    if (disposed || !snap) return;
    const list = (snap.agents || []).map((a) => ({ ...a, state: STATES.has(a.state) ? a.state : "idle" }));
    const key = JSON.stringify([snap.sess, list.map((a) => [a.role, a.state, a.color, a.what, (a.helpers || []).map((h) => h.type)]), (snap.services || []).map((s) => [s.name, !!s.running])]);
    if (key === lastKey) return;                        // bir xil snapshot — 0 ish
    lastKey = key;
    lastSnap = snap;
    if (snap.sess !== sess) {                           // boshqa ofis — to'liq qayta qurish
      sess = snap.sess;
      for (const role of [...agents.ents.keys()]) agents.remove(role);
      seats.clear();
      const pods = podsFor(list.filter((a) => !isLead(a.role)).length || 1);
      if (pods !== nPods) rebuild(pods);
      rig.home(0.01);
    }
    // o'rinlar: mavjud xodim o'z joyida qoladi; yangisi eng kichik bo'sh o'ringa; team-lead — o'z xonasida
    const seen = new Set(list.map((a) => a.role));
    for (const role of [...seats.keys()]) if (!seen.has(role)) { seats.delete(role); agents.remove(role); }
    const usedN = new Set([...seats.values()].filter((s) => !s.lead).map((s) => s.n));
    const leadTaken = [...seats.values()].some((s) => s.lead);
    let maxN = Math.max(-1, ...usedN);
    for (const a of list) {
      if (seats.has(a.role)) continue;
      if (isLead(a.role) && !leadTaken && ![...seats.values()].some((s) => s.lead)) { seats.set(a.role, { lead: true }); continue; }
      let n = 0;
      while (usedN.has(n)) n++;
      usedN.add(n); maxN = Math.max(maxN, n);
      seats.set(a.role, { n });
    }
    const need = podsFor(maxN + 1);
    if (need > nPods) rebuild(need);
    for (const a of list) agents.upsert(a, stationIndex(seats.get(a.role)), list, snap.repo);
    syncChairs();
    services = (snap.services || []).map((s) => ({ name: s.name, running: !!s.running }));
    fx.rack.set(layout.rack, services);
    updateRackRing();
    updateProxies();
    if (selectedRole) { const e = agents.ents.get(selectedRole); fx.select.show(e ? { x: e.st.x, z: e.st.z } : null); if (!e) selectedRole = null; agents.setSelected(selectedRole); }
    invalid = true; wake();
  }

  // ---------------------------------------------------------------- tanlash (raycast proksilar orqali, sahnada emas)
  const raycaster = new THREE.Raycaster();
  const proxyGeo = new THREE.CylinderGeometry(0.42, 0.42, 1.6, 10).translate(0, 0.8, 0);
  const rackGeo = new THREE.BoxGeometry(1, 1, 1);
  const proxyMat = new THREE.MeshBasicMaterial();
  let proxies = [];
  function updateProxies() {
    proxies = [...agents.ents.values()].map((e) => {
      const m = new THREE.Mesh(proxyGeo, proxyMat);
      m.position.set(e.st.x, 0, e.st.z); m.updateMatrixWorld(true);
      m.userData.target = { kind: "agent", role: e.role };
      return m;
    });
    const R = layout.rack, r = new THREE.Mesh(rackGeo, proxyMat);
    r.position.set(R.x, R.h / 2, R.z); r.scale.set(R.w, R.h, R.d); r.updateMatrixWorld(true);
    r.userData.target = { kind: "rack" };
    proxies.push(r);
  }
  function pick(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    const hit = raycaster.intersectObjects(proxies, false)[0];
    return hit ? hit.object.userData.target : null;
  }
  const sameTarget = (a, b) => (a && b ? a.kind === b.kind && a.role === b.role : a === b);
  let down = null, hoverT = null, pendingMove = null, highlight = null, selectedRole = null;
  function setHoverRing() {
    const role = (hoverT && hoverT.kind === "agent" && hoverT.role) || (highlight && highlight.kind === "agent" && highlight.role) || null;
    agents.setHover(role);
    canvas.style.cursor = hoverT ? "pointer" : "grab";      // eski ofisdagidek
    invalid = true; wake();
  }
  const onDown = (e) => { atHome = false; down = { x: e.clientX, y: e.clientY, button: e.button }; interactiveUntil = performance.now() + 200; wake(); };
  const onUp = (e) => {
    if (isClick(down, { x: e.clientX, y: e.clientY })) emit("select", pick(e.clientX, e.clientY));   // ≤ 6 px, faqat chap tugma
    down = null;
  };
  const onMove = (e) => { if (e.buttons) return; pendingMove = [e.clientX, e.clientY]; wake(); };
  const onLeave = () => { pendingMove = null; if (hoverT) { hoverT = null; emit("hover", null); setHoverRing(); } };
  // Touchpad 2 barmoq — surish (eski ofisdagidek); g'ildirak va chimdish — kursorga silliq zoom (rig.zoomAt).
  // Kanvas/yorliqlar ustida hammasi shu yerda: preventDefault — brauzer sahifasi zoom bo'lmaydi va aylanmaydi,
  // stopPropagation — OrbitControls'ning zinali zoom'i ishlamaydi (sensor 2 barmoq zoom'i OrbitControls'da qoladi).
  let padStreamUntil = 0, gestureScale = 1;
  const overScene = (ev) => ev.target === canvas || !!(labelLayer && labelLayer.contains(ev.target));
  const zoomAtEvent = (f, ev) => {
    const r = canvas.getBoundingClientRect();
    rig.zoomAt(f, ev.clientX - r.left, ev.clientY - r.top);
  };
  const onWheelCapture = (ev) => {
    if (!overScene(ev)) return;
    ev.preventDefault();
    ev.stopPropagation();
    const now = performance.now();
    atHome = false;
    if (isTouchpadPan(ev, now, padStreamUntil)) {
      padStreamUntil = now + PAD_STREAM_MS;
      rig.pan(-ev.deltaX, -ev.deltaY, 0);
    } else zoomAtEvent(wheelZoomFactor(ev), ev);
    interactiveUntil = now + 250; wake();
  };
  // Safari (macOS) chimdishni Ctrl+g'ildirak emas, gesture* hodisalari bilan beradi
  const onGesture = (ev) => {
    if (!overScene(ev)) return;
    ev.preventDefault();
    if (ev.type === "gesturestart") { gestureScale = 1; return; }
    if (ev.type !== "gesturechange" || !(ev.scale > 0)) return;
    atHome = false;
    zoomAtEvent(ev.scale / gestureScale, ev);
    gestureScale = ev.scale;
    interactiveUntil = performance.now() + 250; wake();
  };
  container.addEventListener("wheel", onWheelCapture, { capture: true, passive: false });
  for (const t of ["gesturestart", "gesturechange", "gestureend"]) container.addEventListener(t, onGesture, { capture: true, passive: false });
  canvas.addEventListener("pointerdown", onDown);
  canvas.addEventListener("pointerup", onUp);
  canvas.addEventListener("pointermove", onMove);
  canvas.addEventListener("pointerleave", onLeave);
  rig.controls.addEventListener("change", () => { interactiveUntil = performance.now() + 150; wake(); });

  // ---------------------------------------------------------------- yorliqlar
  const labels = new Map();                             // key → {el, anchor, offsetY, x, y, vis, depth}
  let layerOff = { x: 0, y: 0 };
  const _lp = new THREE.Vector3(), _vz = new THREE.Vector3();
  function anchorWorld(key, anchor, offsetY, out) {
    if (key === "rack") { const R = layout.rack; return out.set(R.x, R.h + 0.35 + offsetY, R.z); }
    return agents.anchor(key, anchor, offsetY, out);
  }
  function toScreen(p) {
    _lp.copy(p).project(camera);
    const w = canvas.clientWidth, h = canvas.clientHeight;
    return { x: ((_lp.x + 1) / 2) * w, y: ((1 - _lp.y) / 2) * h, visible: Math.abs(_lp.x) <= 1.02 && Math.abs(_lp.y) <= 1.02 };
  }
  let depthRange = [0, 1];
  function updateDepthRange() {
    const r = layout.room;
    let lo = Infinity, hi = -Infinity;
    for (const x of [r.x0, r.x1]) for (const z of [r.z0, r.z1]) { const d = _vz.set(x, 1, z).applyMatrix4(camera.matrixWorldInverse).z; lo = Math.min(lo, -d); hi = Math.max(hi, -d); }
    depthRange = [lo, hi];
  }
  // To'qnashuv (art-direction §8): ustma-ust tushgan yorliqlardan ustuvorligi pasti `data-collapsed` oladi
  // (UI CSS uni nuqtaga qisqartiradi, hover'da ochadi). Ustuvorlik (labels-compact §4): waiting > tanlangan > hover >
  // busy > talk > idle > off. waiting, tanlangan va hover hech qachon siqilmaydi (hover'da nuqta ochiladi); teng
  // bo'lsa kameraga yaqini. Avval o'lchamlar o'qiladi, keyin yoziladi — kadr boshiga bitta reflow.
  function labelBox(L) {
    const t = L.el.querySelector("[data-collide], .l3-tag, .co-label__chip") || L.el.firstElementChild || L.el;
    const r = t.getBoundingClientRect(), o = L.el.getBoundingClientRect();
    if (!r.width) return null;
    return { dx: r.left - o.left, dy: r.top - o.top, w: r.width, h: r.height };
  }
  function updateLabels() {
    if (!labels.size) return;
    updateDepthRange();
    const p = new THREE.Vector3(), list = [];
    const hoverRole = (hoverT && hoverT.role) || (highlight && highlight.role) || null, selRole = selectedRole;
    for (const [key, L] of labels) {
      const w = anchorWorld(key, L.anchor, L.offsetY, p);
      if (!w) { if (L.vis !== false) { L.el.style.visibility = "hidden"; L.vis = false; } continue; }
      const depth = THREE.MathUtils.clamp((-_vz.copy(w).applyMatrix4(camera.matrixWorldInverse).z - depthRange[0]) / Math.max(1e-3, depthRange[1] - depthRange[0]), 0, 1);
      const s = toScreen(w);
      const e = agents.ents.get(key);
      L.nx = Math.round((s.x + layerOff.x) * 2) / 2; L.ny = Math.round((s.y + layerOff.y) * 2) / 2; L.nvis = s.visible; L.ndepth = Math.round(depth * 100) / 100;
      L.prio = labelPrio(key, e, { hover: hoverRole, selected: selRole });
      if (!L.box || !L.collapsed) L.box = labelBox(L) || L.box;      // o'lcham faqat ochiq holatda o'lchanadi
      list.push(L);
    }
    list.sort((a, b) => b.prio - a.prio || a.ndepth - b.ndepth);
    const placed = [];
    for (const L of list) {
      let hit = false;
      if (L.box && L.nvis) {
        const x0 = L.nx + L.box.dx + 3, y0 = L.ny + L.box.dy + 2, x1 = x0 + L.box.w - 6, y1 = y0 + L.box.h - 4;
        hit = !pinned(L.prio) && placed.some((q) => x0 < q[2] && x1 > q[0] && y0 < q[3] && y1 > q[1]);
        if (!hit) placed.push([x0, y0, x1, y1]);
      }
      if (hit !== !!L.collapsed) { L.collapsed = hit; if (hit) L.el.setAttribute("data-collapsed", ""); else L.el.removeAttribute("data-collapsed"); }
      if (L.nvis !== L.vis) { L.el.style.visibility = L.nvis ? "" : "hidden"; L.vis = L.nvis; }
      if (L.nx !== L.x || L.ny !== L.y) { L.el.style.transform = `translate3d(${L.nx}px, ${L.ny}px, 0)`; L.x = L.nx; L.y = L.ny; }
      if (L.ndepth !== L.depth) { L.el.style.setProperty("--depth", L.ndepth); L.depth = L.ndepth; }
    }
  }

  // ---------------------------------------------------------------- kun / kech
  let todMode = opts.timeOfDay || "auto", evening = 0, eveningTarget = 0, todTimer = 0;
  function autoEvening(d = new Date()) {
    const m = d.getHours() * 60 + d.getMinutes();
    if (m >= 7 * 60 && m < 17 * 60 + 30) return 0;            // kunduz 07:00–17:30
    if (m >= 17 * 60 + 30 && m < 18 * 60) return (m - 1050) / 30;   // 30 daqiqalik silliq o'tish
    if (m >= 6 * 60 + 30 && m < 7 * 60) return 1 - (m - 390) / 30;
    return 1;
  }
  function applyEvening(k) {
    evening = k;
    pipe.setEvening(k);
    M.sky.map = k > 0.5 ? M.skyEve : M.skyDay;
    kmat.lamp.emissiveIntensity = 1.5 * k;          // bloom threshold 1.1 — lampa porlaydi, lekin kuydirmaydi
    fx.screens.uniforms.uBright.value = THREE.MathUtils.lerp(1.05, 1.5, k);
    fx.screens.setEvening(k);
    fx.rings.uniforms.uDay.value = 0.2 * (1 - k);       // kunduz yorug' polda halqa +0.2 opacity
  }
  function setTimeOfDay(mode) {
    todMode = mode === "night" ? "evening" : ["day", "evening", "auto"].includes(mode) ? mode : "auto";
    eveningTarget = todMode === "auto" ? autoEvening() : todMode === "evening" ? 1 : 0;
    clearInterval(todTimer);
    if (todMode === "auto") todTimer = setInterval(() => { const k = autoEvening(); if (Math.abs(k - eveningTarget) > 1e-3) { eveningTarget = k; wake(); } }, 60000);
    wake();
  }
  eveningTarget = todMode === "auto" ? autoEvening() : todMode === "evening" || todMode === "night" ? 1 : 0;
  applyEvening(eveningTarget);
  setTimeOfDay(todMode);

  // ---------------------------------------------------------------- o'lcham, sifat
  let width = 1, height = 1;
  function resize() {
    const w = container.clientWidth || 1, h = container.clientHeight || 1;
    if (labelLayer) {
      const a = canvas.getBoundingClientRect(), b = labelLayer.getBoundingClientRect();
      layerOff = { x: a.left - b.left, y: a.top - b.top };
    }
    if (w === width && h === height) { invalid = true; wake(); return; }
    width = w; height = h;
    pipe.setSize(w, h);
    rig.setSize(w, h);
    if (atHome) rig.setRoom(layout, true);       // foydalanuvchi kamerani qimirlatmagan — "uy" kadri yangi o'lchamga
    invalid = true; wake();
  }
  const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => resize()) : null;
  if (ro) ro.observe(container);
  resize();

  // ---------------------------------------------------------------- kadr sikli (render-on-demand)
  let lastView = null, lowSince = 0;
  const stats = { fps: 0, calls: 0, tris: 0, frameMs: 0, mode: "idle", rendered: 0 };
  let fpsN = 0, fpsT = 0;
  function wake() { if (!raf && !disposed && !document.hidden) raf = requestAnimationFrame(frame); }
  function frame(now) {
    raf = 0;
    if (disposed || document.hidden) return;
    const dt = Math.min(0.1, (now - lastT) / 1000);
    lastT = now;
    if (rig.update(dt)) interactiveUntil = now + 150;
    if (rig.tweening) interactiveUntil = now + 50;
    if (pendingMove) {
      const [x, y] = pendingMove; pendingMove = null;
      const h = pick(x, y);
      if (!sameTarget(h, hoverT)) { hoverT = h; emit("hover", h); setHoverRing(); }
      canvas.style.cursor = h ? "pointer" : "grab";    // eski ofisdagidek: birinchi harakatdan keyin grab
    }
    const todMoving = Math.abs(eveningTarget - evening) > 1e-3;
    mode = now < interactiveUntil ? "interactive" : animating || todMoving || fx.envelopes.active ? "ambient" : "idle";
    const due = !holdRender && (invalid || mode === "interactive" || (mode === "ambient" && now - lastDraw >= 1000 / 30 - 3));
    if (due) draw(now);
    // draw() animating'ni yangilagan bo'lishi mumkin (idle → busy): rejim chizilgandan keyin qayta baholanadi
    const live = now < interactiveUntil || animating || Math.abs(eveningTarget - evening) > 1e-3 || fx.envelopes.active;
    if (live || invalid || holdRender) wake();
    else { mode = "idle"; armIdleWake(); }            // loop to'xtadi — stats() darhol idle/0 ko'rsatsin
  }
  // idle 0 fps: keyingi idle poza almashinuvida (agents.nextWake) bitta kadr — u o'tish (~1 s) davomida loop'ni o'zi ushlaydi
  let idleWakeT = 0;
  function armIdleWake() {
    clearTimeout(idleWakeT);
    const at = agents.nextWake();
    if (at < Infinity) idleWakeT = setTimeout(() => { idleWakeT = 0; invalid = true; wake(); }, Math.max(0, at * 1000 - performance.now()) + 20);
  }
  function draw(now) {
    const dt = lastDraw ? Math.min(0.1, (now - lastDraw) / 1000) : 0.016;
    lastDraw = now;
    t += dt;
    const t0 = performance.now();
    if (Math.abs(eveningTarget - evening) > 1e-3) applyEvening(evening + Math.sign(eveningTarget - evening) * Math.min(Math.abs(eveningTarget - evening), dt / 0.8));
    fx.rings.uniforms.uTime.value = t;
    fx.screens.uniforms.uTime.value = t;
    const lod = rig.pxPerMeter() < HUMAN_LOD_PX ? 1 : 0;
    animating = agents.step(dt, t, camera, lod, motion, rig.pxPerMeter());
    animating = (fx.rings.animated() && motion > 0) || animating;
    fx.envelopes.update(dt);
    if (fx.select.update(dt)) animating = true;
    if (updateWallVisibility(room.sides, rig.azimuth())) pipe.renderer.shadowMap.needsUpdate = true;
    if (pipe.Q.humanShadow && animating) pipe.renderer.shadowMap.needsUpdate = true;
    const ri = pipe.renderer.info;
    ri.reset();
    const tf = performance.now();
    pipe.render(camera);
    const dr = Math.round(performance.now() - tf);
    if (startup.firstDraw == null) startup.firstDraw = dr;
    if (dr > (startup.maxDraw || 0)) { startup.maxDraw = dr; startup.maxDrawAt = stats.rendered; }   // sinxron shader kompilyatsiyasi shu yerda ko'rinadi
    Object.assign(stats, { calls: ri.render.calls, tris: ri.render.triangles, frameMs: performance.now() - t0, mode });
    stats.rendered++;
    invalid = false;
    updateLabels();
    const zoom = Math.round((rig.pxPerMeter() / PX_PER_M_REF) * 100) / 100, az = Math.round(rig.azimuth() * 100) / 100;
    const homeZoom = Math.round((rig.homePxPerMeter() / PX_PER_M_REF) * 100) / 100;
    if (!lastView || lastView.zoom !== zoom || lastView.azimuth !== az || lastView.homeZoom !== homeZoom) {
      lastView = { zoom, azimuth: az, pxPerUnit: Math.round(rig.pxPerMeter() * 10) / 10, homeZoom };   // UI LOD: zoom / homeZoom
      emit("view", { ...lastView });
    }
    fpsN++; fpsT += dt;
    if (fpsT >= 0.5) {
      stats.fps = fpsN / fpsT; fpsN = 0; fpsT = 0;
      emit("stats", { ...stats });
      // eco: interaktiv rejimda 3 s davomida < 30 fps → low (art-direction §5)
      if (opts.autoQuality !== false && mode === "interactive" && pipe.quality !== "low") {
        if (stats.fps < 30) { lowSince = lowSince || now; if (now - lowSince > 3000) setQuality("low"); } else lowSince = 0;
      }
    }
  }
  const onVis = () => { if (!document.hidden) { lastT = performance.now(); lastDraw = 0; invalid = true; wake(); } };
  document.addEventListener("visibilitychange", onVis);

  function setQuality(level) {
    if (!pipe.setQuality(level)) return;
    agents.setShadows(pipe.Q.humanShadow);
    pipe.setSize(width, height);
    invalid = true; wake();
  }

  function focusPos(target) {
    if (!target) return null;
    if (target.kind === "rack") { const R = layout.rack; return new THREE.Vector3(R.x, 1.0, R.z + 0.6); }
    const e = agents.ents.get(target.role);
    return e ? new THREE.Vector3(e.st.x, 1.0, e.st.z) : null;
  }

  wake();

  // ---------------------------------------------------------------- API
  return {
    setOffice,
    focus(target) {
      const p = focusPos(target);
      if (p) {
        if (homeBeforeFocus === null) homeBeforeFocus = atHome;
        atHome = false;
        rig.focusOn(p);
        const e = target.kind === "agent" ? agents.ents.get(target.role) : null;
        selectedRole = e ? e.role : null;
        fx.select.show(e ? { x: e.st.x, z: e.st.z } : null);
      } else {
        // fokus yopildi: uy kadridan kelgan bo'lsa — yangi (balki o'zgargan) uy kadriga, aks holda oldingi kadrga.
        // Fokus bo'lmagan holda focus(null) (ilova ishga tushganda) kamera holatiga tegmaydi — atHome saqlanadi.
        const back = homeBeforeFocus;
        homeBeforeFocus = null;
        if (back) { atHome = true; rig.home(); } else if (back === false) rig.restore();
        fx.select.show(null); selectedRole = null;
      }
      agents.setSelected(selectedRole);
      animating = true; wake();
    },
    setHighlight(target) { highlight = target || null; setHoverRing(); },
    setViewportInsets(i) { rig.setInsets(i || {}); if (atHome) rig.setRoom(layout, true); invalid = true; wake(); },
    /** Kanvas ustida suzuvchi panellar (rail): markaz siljimaydi, uy kadri ularning ostida qolmaydi */
    setOverlayInsets(o) { rig.setOverlay(o || {}); if (atHome) rig.setRoom(layout, true); invalid = true; wake(); },
    resize,
    setQuality,
    invalidate() { invalid = true; wake(); },
    setTimeOfDay,
    cameraCommand(action, arg = {}) {
      atHome = action === "home";
      const k = arg.k || 1.35;
      if (action === "rotate-left") rig.rotate(-1, arg.dur);
      else if (action === "rotate-right") rig.rotate(1, arg.dur);
      else if (action === "zoom-in") rig.zoomBy(k, arg.dur);
      else if (action === "zoom-out") rig.zoomBy(1 / k, arg.dur);
      else if (action === "pan") rig.pan(arg.dx || 0, arg.dy || 0, arg.dur);
      else if (action === "home") rig.home(arg.dur);
      wake();
    },
    attachLabel(key, el, o = {}) {
      labels.set(key, { el, anchor: o.anchor || "head", offsetY: o.offsetY || 0, x: NaN, y: NaN, vis: null, depth: NaN });
      if (labelLayer && el.parentNode !== labelLayer) labelLayer.appendChild(el);
      el.style.position = "absolute";
      el.style.left = "0px"; el.style.top = "0px";
      el.style.willChange = "transform";
      invalid = true; wake();
    },
    detachLabel(key) { const L = labels.get(key); if (L) { L.el.remove(); labels.delete(key); } },
    projectToScreen(key) {
      const L = labels.get(key);
      const w = anchorWorld(key, L ? L.anchor : "head", L ? L.offsetY : 0, new THREE.Vector3());
      return w ? toScreen(w) : null;
    },
    on(name, cb) { (listeners[name] ||= []).push(cb); return () => { listeners[name] = (listeners[name] || []).filter((f) => f !== cb); }; },
    // mode — joriy rejim (oxirgi chizilgan kadrniki emas); idle'da fps 0
    stats: () => ({ ...stats, startup: { ...startup }, mode, fps: mode === "idle" || document.hidden ? 0 : stats.fps, quality: pipe.quality, evening, pixelRatio: pipe.renderer.getPixelRatio(), agents: agents.ents.size, pods: nPods, pack: activePack && activePack.id }),
    /** dev/QA: ichki obyektlar (faqat diagnostika uchun) */
    get _debug() {
      return { scene, camera, renderer: pipe.renderer, layout, agents, rig, fx,
        programs: () => (pipe.renderer.info.programs || []).map((p) => p.name || p.cacheKey.slice(0, 60)),
        why: () => ({ animating, mode, invalid, holdRender, interactiveUntil: interactiveUntil - performance.now(), evening, eveningTarget, env: fx.envelopes.active, rings: fx.rings.animated(),
          ents: [...agents.ents.values()].map((e) => [e.role, e.state, +e.settle.toFixed(2), +e.anchorOff.toFixed(3), e.helpers.length]) }) };
    },
    dispose() {
      disposed = true;
      cancelAnimationFrame(raf);
      clearInterval(todTimer);
      clearTimeout(idleWakeT);
      ro && ro.disconnect();
      document.removeEventListener("visibilitychange", onVis);
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointerup", onUp);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerleave", onLeave);
      container.removeEventListener("wheel", onWheelCapture, { capture: true });
      for (const t of ["gesturestart", "gesturechange", "gestureend"]) container.removeEventListener(t, onGesture, { capture: true });
      rig.dispose();
      agents.dispose();
      Object.values(fx).forEach((f) => f.dispose());
      if (furn) furn.dispose();
      if (room) room.dispose();
      for (const m of kmat.all()) m.dispose();
      for (const v of Object.values(M)) { if (v && v.isTexture) v.dispose(); else if (v && v.isMaterial) { for (const x of Object.values(v)) if (x && x.isTexture) x.dispose(); v.dispose(); } }
      proxyGeo.dispose(); rackGeo.dispose(); proxyMat.dispose();
      aoJob++; for (const t of aoCache.values()) t.dispose(); aoBlank.dispose();
      for (const L of labels.values()) L.el.remove();
      labels.clear();
      pipe.dispose();
      clearCache();
      canvas.remove();
      for (const k of Object.keys(listeners)) delete listeners[k];
    },
  };
}
