// Xona qobig'i: plinth, pol, devorlar (deraza, ramka, osmon), team-lead shisha to'sig'i, gilamlar, kanban, logotip, rack korpusi.
// Statik geometriya material bo'yicha birlashtiriladi: guruh × material boshiga 1 draw call.
// Devorlar 4 tomonga bo'lingan (N, W, S, E) — kamera burilganda kameraga yaqin ikki devor yashiriladi. Yashirin devor
// soyani baribir tashlaydi (colorWrite'siz "soya proksisi"), shuning uchun derazadan tushgan nur dog'i yo'qolmaydi.
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { C } from "./palette.js";
import { floorTexture, skyTexture, kanbanTexture, logoTexture } from "./textures.js";
import { SILL, WIN_TOP } from "./layout.js";

export const mat = (color, roughness = 0.7, metalness = 0, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });

/** Sahna bo'yi yashaydigan materiallar (xona qayta qurilganda ham qayta ishlatiladi). */
export function createRoomMaterials() {
  const M = {
    floor: mat(C.floorTint, 0.65, 0, { map: floorTexture() }),   // tint: kunduzgi pol ~#D6BC98 (designer v2.1)
    wall: mat(C.wall, 0.9), trim: mat(C.trim, 0.6, 0.1),
    plinth: mat(C.plinth, 0.85), plinthEdge: mat(C.plinthEdge, 0.7),
    glass: new THREE.MeshStandardMaterial({ color: C.glass, transparent: true, opacity: 0.16, roughness: 0.05, metalness: 0.1, depthWrite: false, envMapIntensity: 2 }),
    alu: mat(C.alu, 0.4, 0.5),
    rugLead: mat(C.rugLead, 1), rugSage: mat(C.rugSage, 1), rugLav: mat(C.rugLav, 1),
    rack: mat(C.rack, 0.45, 0.35), rackFace: mat("#2B3039", 0.5, 0.3),
    kanban: mat("#ffffff", 0.5, 0, { map: kanbanTexture() }),
    // brend belgisi: sukut bo'sh va ko'rinmaydi; new.js config/brand.json'dan chizadi (applyBrand)
    logo: new THREE.MeshStandardMaterial({ map: logoTexture(), transparent: true, roughness: 0.6, visible: false }),
    shadowProxy: new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }),
  };
  M.skyDay = skyTexture(false);
  M.skyEve = skyTexture(true);
  M.sky = new THREE.MeshBasicMaterial({ map: M.skyDay });
  return M;
}

/**
 * @param {import('./layout.js').Layout} L
 * @param {ReturnType<typeof createRoomMaterials>} M
 * @returns {{ group: THREE.Group, sides: Record<'N'|'W'|'S'|'E', {group: THREE.Group, proxy: THREE.Mesh}>, dispose(): void }}
 */
export function buildRoom(L, M) {
  const { x0, x1, z0, z1, h: H, t: T, W, D } = L.room;
  const root = new THREE.Group();
  root.name = "room";
  const geos = [];                                   // dispose uchun

  // guruh bo'yicha bucket'lar: material → geometriyalar
  function bucketSet() {
    const b = new Map();
    const add = (geo, m, x, y, z, ry = 0) => {
      geo.rotateY(ry); geo.translate(x, y, z);
      if (!b.has(m)) b.set(m, []);
      b.get(m).push(geo.index ? geo.toNonIndexed() : geo);
    };
    const box = (w, h, d, m, x, y, z, ry = 0) => add(new THREE.BoxGeometry(w, h, d), m, x, y + h / 2, z, ry);
    return { b, add, box };
  }
  function flush(set, group, { proxy = false } = {}) {
    const opaque = [];
    for (const [m, list] of set.b) {
      const g = mergeGeometries(list.map((x) => { x.deleteAttribute("uv1"); return x; }), false);
      geos.push(g);
      const msh = new THREE.Mesh(g, m);
      const transparent = m.transparent || m === M.sky;
      msh.castShadow = !transparent && m !== M.floor && !proxy;
      msh.receiveShadow = m !== M.sky;
      if (m.transparent) msh.renderOrder = 2;
      group.add(msh);
      if (!transparent && m !== M.floor) opaque.push(g);
    }
    if (!proxy) return null;
    // soya proksisi: shu tomonning barcha opaque geometriyasi, rang yozmaydi — devor yashirilganda soya qoladi
    const pg = mergeGeometries(opaque.map((g) => { const c = new THREE.BufferGeometry(); c.setAttribute("position", g.getAttribute("position")); return c; }), false);
    geos.push(pg);
    const p = new THREE.Mesh(pg, M.shadowProxy);
    p.castShadow = true; p.visible = false; p.frustumCulled = false;
    p.name = "shadow-proxy";
    return p;
  }

  // ---------------------------------------------------------------- asos: plinth, pol, gilam, shisha, rack
  const base = bucketSet();
  base.box(W + 0.6, 0.45, D + 0.6, M.plinth, 0, -0.47, 0);
  base.box(W + 0.64, 0.04, D + 0.64, M.plinthEdge, 0, -0.04, 0);
  base.add(new THREE.PlaneGeometry(W, D).rotateX(-Math.PI / 2), M.floor, 0, 0.001, 0);
  M.floor.map.repeat.set(W / 2.9, D / 2.9);
  for (const r of L.rugs) base.add(new RoundedBoxGeometry(r.w, 0.012, r.d, 2, 0.006), M[r.mat], r.x, 0.008, r.z);
  for (const g of L.glass) {
    const len = g.to - g.from, c = (g.from + g.to) / 2;
    if (g.axis === "x") { base.box(len, H - 0.02, 0.02, M.glass, c, 0, g.fixed); base.box(len, 0.05, 0.05, M.alu, c, 0, g.fixed); base.box(len, 0.04, 0.05, M.alu, c, H - 0.04, g.fixed); }
    else { base.box(0.02, H - 0.02, len, M.glass, g.fixed, 0, c); base.box(0.05, 0.05, len, M.alu, g.fixed, 0, c); base.box(0.05, 0.04, len, M.alu, g.fixed, H - 0.04, c); }
    const n = Math.max(1, Math.round(len / 1.2));
    for (let i = 0; i <= n; i++) {
      const p = g.from + (len * i) / n;
      if (g.axis === "x") base.box(0.035, H, 0.05, M.alu, p, 0, g.fixed); else base.box(0.05, H, 0.035, M.alu, g.fixed, 0, p);
    }
  }
  // server rack: korpus + old panel (LED'lar fx/rack'da, instanced)
  const R = L.rack;
  base.box(R.w, R.h, R.d, M.rack, R.x, 0, R.z);
  base.box(R.w - 0.08, R.h - 0.16, 0.01, M.rackFace, R.x, 0.08, R.z + R.d / 2 + 0.005);
  for (let i = 0; i < 6; i++) base.box(R.w - 0.12, 0.012, 0.012, M.rack, R.x, 0.2 + i * 0.27, R.z + R.d / 2 + 0.012);
  const baseGroup = new THREE.Group();
  baseGroup.name = "room-base";
  flush(base, baseGroup);
  root.add(baseGroup);

  // ---------------------------------------------------------------- devorlar (4 tomon)
  // side: N (z0, ichkari +z), S (z1, ichkari −z), W (x0, ichkari +x), E (x1, ichkari −x)
  const SIDES = {
    N: { axis: "x", fixed: z0 - T / 2, inward: 1, from: x0 - T, to: x1 + T, wins: L.windows.N },
    S: { axis: "x", fixed: z1 + T / 2, inward: -1, from: x0 - T, to: x1 + T, wins: L.windows.S },
    W: { axis: "z", fixed: x0 - T / 2, inward: 1, from: z0, to: z1, wins: L.windows.W },
    E: { axis: "z", fixed: x1 + T / 2, inward: -1, from: z0, to: z1, wins: L.windows.E },
  };
  const sides = {};
  for (const [key, s] of Object.entries(SIDES)) {
    const set = bucketSet();
    const put = (len, h, y, c, m, depth = T) => (s.axis === "x" ? set.box(len, h, depth, m, c, y, s.fixed) : set.box(depth, h, len, m, s.fixed, y, c));
    const L0 = s.to - s.from, mid = (s.from + s.to) / 2;
    put(L0, SILL, 0, mid, M.wall);
    put(L0, H - WIN_TOP, WIN_TOP, mid, M.wall);
    let cur = s.from;
    for (const w of s.wins) {
      const a = w.c - w.w / 2, b = w.c + w.w / 2;
      if (a > cur) put(a - cur, WIN_TOP - SILL, SILL, (cur + a) / 2, M.wall);
      put(w.w, 0.06, SILL, w.c, M.trim, T + 0.04); put(w.w, 0.06, WIN_TOP - 0.06, w.c, M.trim, T + 0.04);
      put(0.05, WIN_TOP - SILL, SILL, a + 0.025, M.trim, T + 0.04); put(0.05, WIN_TOP - SILL, SILL, b - 0.025, M.trim, T + 0.04);
      put(0.04, WIN_TOP - SILL, SILL, w.c, M.trim, 0.06);
      put(w.w, WIN_TOP - SILL, SILL, w.c, M.glass, 0.02);
      const out = s.fixed - s.inward * 0.3;   // tashqaridagi osmon/shahar
      const g = new THREE.PlaneGeometry(w.w + 0.5, WIN_TOP - SILL + 0.4);
      if (s.axis === "x") set.add(g, M.sky, w.c, (SILL + WIN_TOP) / 2, out, s.inward > 0 ? 0 : Math.PI);
      else set.add(g, M.sky, out, (SILL + WIN_TOP) / 2, w.c, s.inward > 0 ? Math.PI / 2 : -Math.PI / 2);
      cur = b;
    }
    if (s.to > cur) put(s.to - cur, WIN_TOP - SILL, SILL, (cur + s.to) / 2, M.wall);
    // devor tepasidagi to'q qirra (diorama kesimi) va plintus
    put(L0, 0.025, H, mid, M.trim, T + 0.01);
    const inner = s.fixed + s.inward * (T / 2 + 0.01);
    if (s.axis === "x") set.box(L0 - 2 * T, 0.08, 0.02, M.trim, mid, 0, inner);
    else set.box(0.02, 0.08, L0, M.trim, inner, 0, mid);
    // kanban tokchasi devor trim'i bilan birga merge (alohida draw call emas)
    if (key === "N") set.box(L.kanban.w + 0.06, 0.03, 0.05, M.trim, L.kanban.x, L.kanban.y - L.kanban.h / 2 - 0.035, z0 + 0.025);
    const group = new THREE.Group();
    group.name = `wall-${key}`;
    const proxy = flush(set, group, { proxy: true });
    // devordagi kanban (orqa) va logotip (chap)
    if (key === "N") {
      const k = L.kanban, gk = new THREE.PlaneGeometry(k.w, k.h);
      geos.push(gk);
      const board = new THREE.Mesh(gk, M.kanban);
      board.position.set(k.x, k.y, z0 + 0.012);
      group.add(board);
    }
    if (key === "W") {
      const gl = new THREE.PlaneGeometry(1.6, 0.4); geos.push(gl);
      const sign = new THREE.Mesh(gl, M.logo);
      sign.position.set(x0 + 0.012, L.logo.y, L.logo.z); sign.rotation.y = Math.PI / 2;
      group.add(sign);
    }
    root.add(group, proxy);
    sides[key] = { group, proxy };
  }

  return {
    group: root, sides,
    dispose() { geos.forEach((g) => g.dispose()); root.removeFromParent(); },
  };
}

/** Kamera azimutiga qarab kameraga yaqin ikki devorni yashiradi (soya proksisi yoqiladi). */
export function updateWallVisibility(sides, azimuth) {
  // kamera yo'nalishi (sin az, cos az): +z tomonda bo'lsa S yashiriladi, +x tomonda — E
  const sx = Math.sin(azimuth), sz = Math.cos(azimuth);
  const hide = { N: sz < -0.05, S: sz > 0.05, W: sx < -0.05, E: sx > 0.05 };
  let changed = false;
  for (const [k, s] of Object.entries(sides)) {
    const vis = !hide[k];
    if (s.group.visible !== vis) { s.group.visible = vis; s.proxy.visible = !vis; changed = true; }
  }
  return changed;
}
