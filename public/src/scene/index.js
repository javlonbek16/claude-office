// Sahna fasadi — kontrakt (docs/architecture.md §3.4). UI faqat shu fayl orqali sahna bilan ishlaydi.
// 4-bosqich: standart — yangi sahna (scene/new.js, technical-artist); `?scene=legacy` — eski sahna adapteri.
// Eski sahna faqat kerak bo'lganda dinamik yuklanadi: tijoriy build'da (build.sh --commercial) scene/legacy/ yo'q,
// u holda fallback xato ekranini ko'rsatadi ("error" stage 'init').
const loadLegacy = () => import("./legacy/adapter.js").then((m) => m.createLegacyScene);

/**
 * @typedef {'busy'|'waiting'|'idle'|'off'} AgentState
 * @typedef {{ role:string, state:AgentState, color:string, model?:string, helpers:{type:string}[], what?:string }} Agent
 *   color — hex (UI core/roles.js colorOf bilan hisoblaydi); what — faqat SendMessage animatsiyasi uchun
 * @typedef {{ name:string, running:boolean }} Service
 * @typedef {{ sess:string, repo:string, agents:Agent[], services:Service[] }} Snapshot
 *   Bir xil snapshot (yoki bir xil agent/servis obyektlari) — sahnada 0 ish.
 * @typedef {{kind:'agent', role:string} | {kind:'rack'}} Target
 * @typedef {'low'|'med'|'high'} Quality
 * @typedef {{ assetsBase?:string, quality?:Quality, labelLayer?:HTMLElement, reducedMotion?:boolean, roles?:object }} SceneOpts
 *
 * Hodisalar (on(name, cb) → off):
 *   select   — Target | null (bo'sh joy bosilganda null)
 *   hover    — Target | null
 *   ready    — {} asset'lar yuklandi
 *   error    — { stage:'init'|'webgl'|'assets', err }
 *   view     — { zoom, azimuth, pxPerUnit? } faqat o'zgarganda (yorliq LOD'i uchun)
 *   activity — { role, doing:'game'|'pong'|'console'|null, game:string|null, talkTo:string|null, listenTo:string|null, walking:boolean }
 *              ixtiyoriy, faqat o'zgarganda (yorliqdagi faoliyat matni)
 *
 * @typedef {Object} Scene
 * @property {(snap:Snapshot|null)=>void} setOffice
 * @property {(t:Target|null)=>void} focus           kamera tween; Target bo'lsa tanlangan
 * @property {(t:Target|null)=>void} setHighlight    roster hover
 * @property {(v:{top?:number,left?:number,right?:number,bottom?:number})=>void} setViewportInsets
 * @property {(v:{top?:number,left?:number,right?:number,bottom?:number})=>void} [setOverlayInsets]  kanvas ustida
 *           suzuvchi panellar, px: kadr markazi siljimaydi, faqat "uy" kadri ish zonasini ulardan chetga oladi
 * @property {()=>void} resize
 * @property {(q:Quality)=>void} setQuality
 * @property {(m:'day'|'night'|'auto')=>void} setTimeOfDay
 * @property {()=>void} invalidate                    tashqaridan bitta kadr so'rash
 * @property {()=>void} dispose
 * @property {(key:string, el:HTMLElement, o?:{anchor?:'head'|'desk', offsetY?:number})=>void} attachLabel  key — role yoki 'rack'
 * @property {(key:string)=>void} detachLabel
 * @property {(key:string)=>({x:number,y:number,visible:boolean}|null)} projectToScreen
 * @property {(name:string, cb:Function)=>(()=>void)} on
 * @property {()=>{fps:number, calls:number, tris:number, frameMs:number, mode:'idle'|'ambient'|'interactive'}} stats
 * @property {(action:'rotate-left'|'rotate-right'|'zoom-in'|'zoom-out'|'home'|'pan', arg?:{dx?:number, dy?:number})=>void} [cameraCommand]
 *   ixtiyoriy; bo'lmasa HUD kamera tugmalari yashiriladi
 */

/**
 * Yangi sahna (scene/new.js) — standart; `?scene=legacy` — eski sahna.
 * Sahna modullari dinamik yuklanadi: yangi sahna yuklanmasa yoki ishga tushmasa (masalan server three.js addon'ini
 * bermasa), eski sahnaga o'tiladi; eski sahna ham bo'lmasa (tijoriy build) — "error" {stage:'init'}.
 * Yuklanguncha chaqiruvlar yoziladi va keyin qayta o'ynaladi — UI uchun Scene darhol (sinxron) qaytadi.
 * @param {HTMLElement} container
 * @param {SceneOpts} opts
 * @returns {Scene} (Promise emas — asset'lar fonda yuklanadi, tayyor bo'lganda 'ready')
 */
export function createScene(container, opts = {}) {
  const which = new URLSearchParams(location.search).get("scene");
  return createDeferredScene(container, opts, which === "legacy");
}

function createDeferredScene(container, opts, legacyOnly) {
  let real = null, disposed = false;
  const listeners = new Map();            // name → Set(cb) — haqiqiy sahnaga ko'chiriladi
  const offs = new Map();                 // cb → off (haqiqiy sahnada)
  const state = { office: undefined, focus: undefined, highlight: undefined, insets: null, overlay: null, quality: null, tod: null, labels: new Map(), invalidate: false };
  const call = (name, ...args) => (real ? real[name](...args) : undefined);

  function attach(scene) {
    real = scene;
    for (const [name, set] of listeners) for (const cb of set) offs.set(cb, scene.on(name, cb));
    if (state.insets) scene.setViewportInsets(state.insets);
    if (state.overlay && scene.setOverlayInsets) scene.setOverlayInsets(state.overlay);
    if (state.quality) scene.setQuality(state.quality);
    if (state.tod) scene.setTimeOfDay(state.tod);
    for (const [key, [el, o]] of state.labels) scene.attachLabel(key, el, o);
    if (state.office !== undefined) scene.setOffice(state.office);
    if (state.focus !== undefined) scene.focus(state.focus);
    if (state.highlight !== undefined) scene.setHighlight(state.highlight);
    scene.resize();
  }
  function start(create) {
    if (disposed) return;
    let sc = null;
    try { sc = create(container, opts); attach(sc); }
    catch (err) { real = null; offs.clear(); try { sc && sc.dispose(); } catch {} throw err; }   // keyingisidan oldin tozalash
  }
  const legacy = () => loadLegacy().then(start);
  (legacyOnly ? legacy() : import("./new.js").then((m) => start(m.createScene)).catch((err) => {
    console.warn("[scene] yangi sahna yuklanmadi — eski sahna ishlatiladi", err);
    return legacy();
  })).catch((err) => {
    console.warn("[scene] sahna yuklanmadi", err);
    if (!disposed && !real) for (const cb of [...(listeners.get("error") || [])]) cb({ stage: "init", err });
  });

  const remember = (key) => (v) => { state[key] = v; call(key === "office" ? "setOffice" : key === "highlight" ? "setHighlight" : key, v); };
  return {
    setOffice: remember("office"),
    focus: remember("focus"),
    setHighlight: remember("highlight"),
    setViewportInsets(v) { state.insets = { ...(state.insets || {}), ...v }; call("setViewportInsets", state.insets); },
    setOverlayInsets(v) { state.overlay = { ...(state.overlay || {}), ...v }; if (real && real.setOverlayInsets) real.setOverlayInsets(state.overlay); },
    resize: () => call("resize"),
    setQuality(q) { state.quality = q; call("setQuality", q); },
    setTimeOfDay(m) { state.tod = m; call("setTimeOfDay", m); },
    invalidate: () => call("invalidate"),
    attachLabel(key, el, o) { state.labels.set(key, [el, o]); call("attachLabel", key, el, o); },
    detachLabel(key) { const l = state.labels.get(key); state.labels.delete(key); if (real) real.detachLabel(key); else if (l) l[0].remove(); },
    projectToScreen: (key) => (real ? real.projectToScreen(key) : null),
    cameraCommand: (action, arg) => (real && real.cameraCommand ? real.cameraCommand(action, arg) : undefined),
    on(name, cb) {
      if (!listeners.has(name)) listeners.set(name, new Set());
      listeners.get(name).add(cb);
      if (real) offs.set(cb, real.on(name, cb));
      return () => { listeners.get(name)?.delete(cb); const off = offs.get(cb); if (off) { off(); offs.delete(cb); } };
    },
    stats: () => (real ? real.stats() : { fps: 0, calls: 0, tris: 0, frameMs: 0, mode: "idle" }),
    dispose() { disposed = true; if (real) real.dispose(); real = null; listeners.clear(); offs.clear(); },
    get debug() { return real ? real.debug || real._debug : null; },
  };
}
