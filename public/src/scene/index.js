// Sahna fasadi — kontrakt (docs/architecture.md §3.4). UI faqat shu fayl orqali sahna bilan ishlaydi.
// 2-bosqich: createScene eski sahna adapterini qaytaradi. 4-bosqich: `?scene=new` flag'i bilan yangi sahna (technical-artist).
import { createLegacyScene } from "./legacy/adapter.js";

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
 * @param {HTMLElement} container
 * @param {SceneOpts} opts
 * @returns {Scene} (Promise emas — asset'lar fonda yuklanadi, tayyor bo'lganda 'ready')
 */
export function createScene(container, opts = {}) {
  return createLegacyScene(container, opts);
}
