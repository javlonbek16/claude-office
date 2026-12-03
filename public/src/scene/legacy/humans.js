// Haqiqiy odam modellari (Quaternius, CC0): skeletli tana, soch, kiyim (shader), animatsiyalar,
// qo'llar uchun IK va barmoqlar. office3d.js xodimlarni shu yerdan yaratadi; modellar yuklanmasa eski
// geometrik odamlar qoladi.
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import * as SkeletonUtils from "three/addons/utils/SkeletonUtils.js";

// Suyak → kiyim: ko'ylak (tana, yelka, uzun yeng), shim (chanoq, son, boldir), tufli (oyoq panjasi); qolgani — teri
const SHIRT = /^(spine_0[123]|clavicle_|upperarm_|lowerarm_)/;
const PANTS = /^(pelvis|thigh_|calf_)/;
const SHOES = /^(foot_|ball_)/;
// O'tirish animatsiyasida chanoq ildizdan 0.33 m orqada va stul o'rindig'i ~7 sm balandroq
export const SIT_BACK = 0.331, SIT_LIFT = 0.07;
export const WALK_SPEED = 1.45;   // Walk_Loop qadamiga mos (m/s)

export async function loadHumanKit(base) {
  const loader = new GLTFLoader();
  const [m, f, h, a] = await Promise.all(["male", "female", "hair", "anims"].map((n) => loader.loadAsync(`${base}${n}.glb`)));
  const kit = { male: prepBody(m.scene), female: prepBody(f.scene, true), hair: {}, clips: {} };
  h.scene.traverse((o) => { if (o.isSkinnedMesh) kit.hair[o.name] = o; });
  if (kit.hair.Hair_Long) lengthenHair(kit.hair.Hair_Long);
  for (const c of a.animations) kit.clips[c.name] = c;
  return kit;
}

// Tana mesh'iga har uchida (vertex) kiyim ulushlarini yozadi: x — ko'ylak, y — shim, z — tufli
function prepBody(scene, female = false) {
  scene.traverse((o) => {
    if (!o.isSkinnedMesh || !/Superhero/i.test(o.material.name)) return;
    const g = o.geometry, idx = g.attributes.skinIndex, w = g.attributes.skinWeight, names = o.skeleton.bones.map((b) => b.name);
    const cloth = new Float32Array(idx.count * 3);
    for (let i = 0; i < idx.count; i++) {
      for (let k = 0; k < 4; k++) {
        const n = names[idx.getComponent(i, k)] || "", wt = w.getComponent(i, k);
        if (SHIRT.test(n)) cloth[i * 3] += wt;
        else if (PANTS.test(n)) cloth[i * 3 + 1] += wt;
        else if (SHOES.test(n)) cloth[i * 3 + 2] += wt;
      }
    }
    g.setAttribute("aCloth", new THREE.BufferAttribute(cloth, 3));
    // silliqlanadigan joylar: kiyim ostidagi mushaklar va oyoq kiyimi (barmoqlar ko'rinmasin)
    const smooth = shapeBody(o, cloth, female);
    for (let i = 0; i < idx.count; i++) if (cloth[i * 3 + 2] > 0.6) smooth[i] = 1;
    smoothBody(o, smooth);
    o.userData.body = true;
    clothes(o, cloth, female);
    // kiyim ostidagi tana ichkariga — silliqlangan kiyimdan mushaklar "teshib" chiqmasin
    const pos = g.attributes.position, nrm = g.attributes.normal;
    for (let i = 0; i < pos.count; i++) {
      const k = 0.02 * THREE.MathUtils.smoothstep(cloth[i * 3] + cloth[i * 3 + 1], 0.6, 0.85);
      if (k) pos.setXYZ(i, pos.getX(i) - nrm.getX(i) * k, pos.getY(i) - nrm.getY(i) * k, pos.getZ(i) - nrm.getZ(i) * k);
    }
    pos.needsUpdate = true;
  });
  return scene;
}

// To'plamdagi "uzun" soch aslida bo'yingacha. Pastki tolalarni kurak suyagigacha cho'zamiz, orqaga va ichkariga
// yig'amiz (yelkaga kirmasin); cho'zilgan qism boshdan yuqori bel suyagiga o'tib boradi — bosh burilganda soch
// orqaga kirib ketmaydi. Yuz oldidagi tolalar o'zgarmaydi. Koordinatalar: y — tepaga, +z — oldinga, metr.
function lengthenHair(mesh) {
  const g = mesh.geometry, pos = g.attributes.position, si = g.attributes.skinIndex, sw = g.attributes.skinWeight;
  const names = mesh.skeleton.bones.map((b) => b.name);
  const find = (n) => names.findIndex((x) => x === n || new RegExp(`^${n}_\\d+$`).test(x));   // birlashtirishda "_1" qo'shilgan bo'lishi mumkin
  const HEAD = find("Head"), BACK = find("spine_03");
  const TOP = 1.6, K = 3.2, LEN = (TOP - 1.501) * K;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    if (y >= TOP) continue;
    const f = 1 - THREE.MathUtils.smoothstep(z, 0.0, 0.07);   // oldingi (yuz) tolalar qimirlamaydi
    if (!f) continue;
    const drop = (TOP - y) * (K - 1) * f, s = THREE.MathUtils.clamp(((TOP - y) * K * f) / LEN, 0, 1);
    y -= drop;
    z -= drop * (0.25 + 0.5 * Math.min(1, Math.abs(x) / 0.12));
    x *= 1 - 0.3 * s;
    pos.setXYZ(i, x, y, z);
    if (BACK >= 0 && HEAD >= 0) { si.setXYZW(i, HEAD, BACK, 0, 0); sw.setXYZW(i, 1 - 0.8 * s, 0.8 * s, 0, 0); }
  }
  pos.needsUpdate = si.needsUpdate = sw.needsUpdate = true;
  g.computeVertexNormals();
  g.computeBoundingSphere();
}

// Bog'lanish (bind) pozasida suyak boshi — mesh koordinatalarida
function bonePos(mesh, n) {
  const i = mesh.skeleton.bones.findIndex((b) => b.name === n);
  return new THREE.Vector3().setFromMatrixPosition(mesh.skeleton.boneInverses[i].clone().invert()).applyMatrix4(mesh.bindMatrixInverse);
}

// Kiyim: tanadan alohida qobiqlar (tana bilan bir xil skelet va material — rangi ham birga o'zgaradi).
//  ko'ylak — kattaroq, ko'krakdan pastga mato osilib tushadi (tanaga yopishmaydi);
//  shim — sondan kengroq, tizzadan pastda to'g'ri tushadi (boldirni o'ramaydi).
function clothes(body, cloth, female) {
  const shirt = shell(body, (i) => cloth[i * 3] > 0.5);
  {
    const pos = shirt.geometry.attributes.position, nrm = shirt.geometry.attributes.normal, n = pos.count;
    // gavda old tomoni: har nuqta o'zidan yuqoridagi nuqtalardan osilgan mato chizig'idan ichkariga kirmaydi
    const front = [];
    for (let i = 0; i < n; i++) if (shirt.userData.keep[i] && nrm.getZ(i) > 0.15 && Math.abs(pos.getX(i)) < 0.19 && pos.getY(i) > 1.0 && pos.getY(i) < 1.45) front.push(i);
    const dz = new Float32Array(n);
    for (const i of front) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      let best = z, left = -1, right = -1;
      for (const j of front) {
        const xj = pos.getX(j), ddx = Math.abs(xj - x), ddy = pos.getY(j) - y;
        if (ddy > 0 && ddx < 0.02) best = Math.max(best, pos.getZ(j) - 0.18 * ddy);   // pastga deyarli tik osiladi
        // ko'krak orasi: ikki tomonda ham balandroq nuqta bo'lsa, mato tortilib o'tadi (chuqurlik to'ladi)
        if (Math.abs(ddy) < 0.015) {
          const zz = pos.getZ(j) - 0.45 * ddx;
          if (xj < x) left = Math.max(left, zz); else right = Math.max(right, zz);
        }
      }
      dz[i] = Math.max(best, Math.min(left, right)) - z;
    }
    // tana qismi kuchli silliqlanadi (mushak bo'rtiqlari yo'qoladi, kichrayishi kattalashtirish bilan qoplanadi),
    // yenglar yengil (ingichka qo'l ichiga kirib ketmasin)
    const si = shirt.geometry.attributes.skinIndex, sw = shirt.geometry.attributes.skinWeight, names = body.skeleton.bones.map((b) => b.name);
    const mode = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      if (!shirt.userData.keep[i]) continue;
      let arm = 0;
      for (let k = 0; k < 4; k++) if (/^(upper|lower)arm_/.test(names[si.getComponent(i, k)] || "")) arm += sw.getComponent(i, k);
      mode[i] = arm < 0.3 ? 2 : 1;
      const k = mode[i] === 2 ? 0.022 : 0.01;
      pos.setXYZ(i, pos.getX(i) + nrm.getX(i) * k, pos.getY(i) + nrm.getY(i) * k, pos.getZ(i) + nrm.getZ(i) * k + dz[i]);
    }
    smoothBody(shirt, mode, 36);
  }
  const pants = shell(body, (i) => cloth[i * 3 + 1] > 0.5);
  {
    const pos = pants.geometry.attributes.position, nrm = pants.geometry.attributes.normal, n = pos.count;
    const v = new THREE.Vector3(), ax = new THREE.Vector3(), pr = new THREE.Vector3(), r = new THREE.Vector3();
    const leg = { l: [bonePos(body, "thigh_l"), bonePos(body, "calf_l"), bonePos(body, "foot_l")], r: [bonePos(body, "thigh_r"), bonePos(body, "calf_r"), bonePos(body, "foot_r")] };
    const knee = leg.l[1].y, R = female ? 0.058 : 0.066;
    for (let i = 0; i < n; i++) {
      if (!pants.userData.keep[i]) continue;
      v.fromBufferAttribute(pos, i);
      v.addScaledVector(r.fromBufferAttribute(nrm, i), 0.012);
      const L = leg[v.x >= 0 ? "l" : "r"];
      // tizzadan pastda: oyoq o'qidan kamida R masofada — to'g'ri tushgan shim pochasi
      const below = 1 - THREE.MathUtils.smoothstep(v.y, knee - 0.02, knee + 0.1);
      if (below > 0 && Math.abs(v.x) > 0.03) {
        ax.subVectors(L[2], L[1]);
        const t = THREE.MathUtils.clamp(v.clone().sub(L[1]).dot(ax) / ax.lengthSq(), 0, 1);
        pr.copy(L[1]).addScaledVector(ax, t);
        r.subVectors(v, pr);
        const d = r.length();
        if (d < R && d > 1e-4) v.copy(pr).addScaledVector(r, THREE.MathUtils.lerp(1, R / d, below));
      }
      pos.setXYZ(i, v.x, v.y, v.z);
    }
    smoothBody(pants, pants.userData.keep, 20);
  }
}

function shell(body, pick) {
  const src = body.geometry, g = new THREE.BufferGeometry();
  for (const [n, a] of Object.entries(src.attributes)) g.setAttribute(n, a.clone());
  const ix = src.index.array, keep = [], used = new Uint8Array(src.attributes.position.count);
  for (let f = 0; f < ix.length; f += 3) {
    if (!pick(ix[f]) || !pick(ix[f + 1]) || !pick(ix[f + 2])) continue;
    keep.push(ix[f], ix[f + 1], ix[f + 2]);
    used[ix[f]] = used[ix[f + 1]] = used[ix[f + 2]] = 1;
  }
  g.setIndex(keep);
  const m = new THREE.SkinnedMesh(g, body.material);
  m.bind(body.skeleton, body.bindMatrix);
  m.userData.shell = true;
  m.userData.keep = used;
  body.parent.add(m);
  return m;
}

// Model "superqahramon" gavdali (keng yelka, yo'g'on qo'l, bo'rtib chiqqan ko'krak/dumba, mushaklar). Bind pozada bir
// marta: qo'l va bo'yinni ingichkalashtiramiz, ko'krakni (ayollarda dumba va belni ham) kichraytiramiz; kiyim ostidagi
// joylarni qaytaradi — ular silliqlanadi.
function shapeBody(mesh, cloth, female) {
  const g = mesh.geometry, pos = g.attributes.position, idx = g.attributes.skinIndex, w = g.attributes.skinWeight;
  const names = mesh.skeleton.bones.map((b) => b.name);
  const bp = (n) => bonePos(mesh, n);
  // [suyak nomi qolipi, o'q boshi, o'q oxiri, ingichkalash]
  const SEG = [];
  for (const s of ["l", "r"]) {
    SEG.push([new RegExp(`^upperarm_.*${s}$`), bp("upperarm_" + s), bp("lowerarm_" + s), female ? 0.78 : 0.84]);
    SEG.push([new RegExp(`^lowerarm_.*${s}$`), bp("lowerarm_" + s), bp("hand_" + s), female ? 0.84 : 0.88]);
  }
  SEG.push([/^neck_/, bp("neck_01"), bp("Head"), female ? 0.86 : 0.93]);
  const ARM = /^(upper|lower)arm_/;
  const v = new THREE.Vector3(), ax = new THREE.Vector3(), pr = new THREE.Vector3(), d = new THREE.Vector3();
  const torso = new Uint8Array(pos.count);
  // bel: yon tomonga (yelkadan yelkaga o'q) ingichkalash, son-chanoq o'zgarmaydi
  const side = bp("upperarm_l").sub(bp("upperarm_r")).normalize(), mid = bp("spine_01");
  const WAIST = female ? { spine_01: 0.86, spine_02: 0.91, spine_03: 0.96 } : {};
  // to'sh (ko'krak o'rtasi) chizig'i har balandlikda — ko'krak shu tekislikdan ortiqcha chiqmasin
  const ster = new Map();
  for (let i = 0; i < pos.count; i++) {
    if (Math.abs(pos.getX(i)) > 0.015 || pos.getZ(i) < 0) continue;
    const b = Math.round(pos.getY(i) * 100);
    ster.set(b, Math.max(ster.get(b) ?? -1, pos.getZ(i)));
  }
  const sternum = (y) => {
    const b = Math.round(y * 100);
    for (let k = 0; k < 6; k++) { if (ster.has(b + k)) return ster.get(b + k); if (ster.has(b - k)) return ster.get(b - k); }
    return 1;
  };
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    d.set(0, 0, 0);
    let arm = 0;
    for (let k = 0; k < 4; k++) {
      const wt = w.getComponent(i, k), n = names[idx.getComponent(i, k)] || "";
      if (!wt) continue;
      if (ARM.test(n)) arm += wt;
      const sg = SEG.find((x) => x[0].test(n));
      if (sg) {
        // o'qqa proyeksiya, radial masofani qisqartirish
        ax.subVectors(sg[2], sg[1]);
        const t = THREE.MathUtils.clamp(v.clone().sub(sg[1]).dot(ax) / ax.lengthSq(), 0, 1);
        pr.copy(sg[1]).addScaledVector(ax, t);
        d.addScaledVector(v.clone().sub(pr), (sg[3] - 1) * wt);
      }
      const f = WAIST[n];
      if (f) d.addScaledVector(side, v.clone().sub(mid).dot(side) * (f - 1) * wt);
    }
    v.add(d);
    if (arm < 0.25 && Math.abs(v.x) < 0.19) {
      const chest = THREE.MathUtils.smoothstep(v.y, 1.13, 1.2) * (1 - THREE.MathUtils.smoothstep(v.y, 1.38, 1.44));
      const ref = sternum(v.y) + (female ? 0 : 0.01);
      if (v.z > ref) v.z -= (v.z - ref) * (female ? 0.6 : 0.5) * chest;
      if (female) {
        const seat = THREE.MathUtils.smoothstep(v.y, 0.72, 0.8) * (1 - THREE.MathUtils.smoothstep(v.y, 0.98, 1.06));
        if (v.z < -0.095) v.z += (-0.095 - v.z) * 0.8 * seat;
        v.x *= 1 - 0.07 * seat;   // son-chanoq biroz torroq
      }
    }
    pos.setXYZ(i, v.x, v.y, v.z);
    torso[i] = (cloth[i * 3] > 0.55 && arm < 0.25) || cloth[i * 3 + 1] > 0.6 ? 1 : 0;   // ko'ylak va shim ostidagi mushaklar silliqlanadi
  }
  pos.needsUpdate = true;
  return torso;
}

// Belgilangan uchlarni Taubin usulida silliqlash (hajm kichraymaydi), normallarni qayta hisoblash
function smoothBody(mesh, mask, iters = 40) {
  const g = mesh.geometry, pos = g.attributes.position;
  // UV choklarida takrorlangan uchlarni joyi bo'yicha birlashtirish
  const key = new Map(), grp = new Int32Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    const k = `${Math.round(pos.getX(i) * 1e4)},${Math.round(pos.getY(i) * 1e4)},${Math.round(pos.getZ(i) * 1e4)}`;
    if (!key.has(k)) key.set(k, key.size);
    grp[i] = key.get(k);
  }
  const G = key.size, gp = new Float32Array(G * 3), sel = new Uint8Array(G), nb = Array.from({ length: G }, () => new Set());
  for (let i = 0; i < pos.count; i++) { gp.set([pos.getX(i), pos.getY(i), pos.getZ(i)], grp[i] * 3); if (mask[i]) sel[grp[i]] = Math.max(sel[grp[i]], mask[i]); }
  const ix = g.index.array;
  for (let f = 0; f < ix.length; f += 3) {
    const a = grp[ix[f]], b = grp[ix[f + 1]], c = grp[ix[f + 2]];
    nb[a].add(b).add(c); nb[b].add(a).add(c); nb[c].add(a).add(b);
  }
  // Taubin silliqlash (hajm kichraymaydi)
  const tmp = new Float32Array(G * 3);
  for (let it = 0; it < iters; it++) {
    const odd = it % 2;
    tmp.set(gp);
    for (let q = 0; q < G; q++) {
      if (!sel[q] || !nb[q].size) continue;
      const lam = sel[q] === 2 ? 0.5 : odd ? -0.64 : 0.62;   // 2 — oddiy (kuchli, bo'rtiqlarni yo'qotadi), 1 — Taubin
      let x = 0, y = 0, z = 0;
      for (const r of nb[q]) { x += tmp[r * 3]; y += tmp[r * 3 + 1]; z += tmp[r * 3 + 2]; }
      const n = nb[q].size;
      gp[q * 3] += lam * (x / n - tmp[q * 3]); gp[q * 3 + 1] += lam * (y / n - tmp[q * 3 + 1]); gp[q * 3 + 2] += lam * (z / n - tmp[q * 3 + 2]);
    }
  }
  for (let i = 0; i < pos.count; i++) pos.setXYZ(i, gp[grp[i] * 3], gp[grp[i] * 3 + 1], gp[grp[i] * 3 + 2]);
  pos.needsUpdate = true;
  // normallar: birlashtirilgan uchlar bo'yicha (choklarda chiziq qolmasin), faqat o'zgargan joylarda
  const gn = new Float32Array(G * 3), A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3();
  for (let f = 0; f < ix.length; f += 3) {
    const a = grp[ix[f]], b = grp[ix[f + 1]], c = grp[ix[f + 2]];
    A.fromArray(gp, a * 3); B.fromArray(gp, b * 3); C.fromArray(gp, c * 3);
    const n = B.sub(A).cross(C.sub(A));
    for (const q of [a, b, c]) { gn[q * 3] += n.x; gn[q * 3 + 1] += n.y; gn[q * 3 + 2] += n.z; }
  }
  const nrm = g.attributes.normal;
  for (let i = 0; i < pos.count; i++) {
    const q = grp[i];
    if (!sel[q] && ![...nb[q]].some((r) => sel[r])) continue;
    A.fromArray(gn, q * 3).normalize();
    nrm.setXYZ(i, A.x, A.y, A.z);
  }
  // qo'l/bo'yin ingichkalashganda normal yo'nalishi deyarli o'zgarmaydi — qayta hisoblash shart emas
  nrm.needsUpdate = true;
  g.computeBoundingSphere();
}

function clothMaterial(src, look, shirt, female) {
  const m = src.clone();
  const u = {
    uShirt: { value: new THREE.Color(shirt) },
    uPants: { value: new THREE.Color(look.pants || "#2b2f3a") },
    uShoes: { value: new THREE.Color("#1b1b20") },
    uSkin: { value: new THREE.Color(look.skin || "#d9a77c") },
    // teksturaning o'rtacha (chiziqli) rangi: ayollarda aniq o'lchangan — teri berilgan rangda chiqadi
    uSkinRef: { value: female ? new THREE.Vector3(0.37, 0.2, 0.1) : new THREE.Vector3(0.8, 0.6, 0.47) },
  };
  m.userData.u = u;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec3 aCloth;\nvarying vec3 vCloth;\nvarying vec3 vObj;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvCloth = aCloth;\nvObj = position;");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform vec3 uShirt, uPants, uShoes, uSkin, uSkinRef;\nvarying vec3 vCloth;\nvarying vec3 vObj;")
      .replace("#include <map_fragment>", `#include <map_fragment>
        float clothAmt = clamp(vCloth.x + vCloth.y + vCloth.z, 0.0, 1.0);
        vec3 cw = pow(vCloth / max(clothAmt, 1e-3), vec3(6.0));   // chegaralar keskin (kamar, yeng uchi)
        cw /= max(cw.x + cw.y + cw.z, 1e-4);
        // mato: mayda to'qima va choklar uchun sezilar-sezilmas shovqin
        float weave = 0.93 + 0.07 * fract(sin(dot(floor(vObj * 260.0), vec3(12.9898, 78.233, 37.719))) * 43758.5453);
        vec3 clothCol = (uShirt * cw.x + uPants * cw.y + uShoes * cw.z) * weave;
        vec3 skinCol = diffuseColor.rgb * uSkin / uSkinRef;
        // choklar: yoqa, yeng uchi, kamar, pocha — kiyim chegarasida to'qroq tasma (kiyim terida "bo'yalgan"dek ko'rinmasin)
        float edge = smoothstep(0.5, 0.6, clothAmt) * (1.0 - smoothstep(0.62, 0.82, clothAmt));
        float waist = 1.0 - abs(cw.x - cw.y) * 1.0;
        clothCol *= 1.0 - 0.38 * edge - 0.3 * smoothstep(0.55, 0.95, waist) * step(0.6, clothAmt);
        diffuseColor.rgb = mix(skinCol, clothCol, smoothstep(0.42, 0.58, clothAmt));
        vec3 skinGlow = skinCol * 0.10 * (1.0 - smoothstep(0.42, 0.58, clothAmt));   // terining yorug'lik o'tkazishi (soyada qoraymasin)`)
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance += skinGlow;")
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.88, smoothstep(0.35, 0.65, clamp(vCloth.x + vCloth.y + vCloth.z, 0.0, 1.0)));")
      .replace("#include <normal_fragment_maps>", "#include <normal_fragment_maps>\nnormal = normalize(mix(normal, nonPerturbedNormal, smoothstep(0.35, 0.65, clamp(vCloth.x + vCloth.y + vCloth.z, 0.0, 1.0))));");
  };
  m.customProgramCacheKey = () => "office-cloth-v4";
  return m;
}

// ---------- odam ----------
const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _v4 = new THREE.Vector3();
const _q1 = new THREE.Quaternion(), _q2 = new THREE.Quaternion();
const FINGERS = ["index", "middle", "ring", "pinky"];

export function makeHuman(kit, look, shirt, seed = 0) {
  const female = look.style === "long" || look.style === "bun";
  const model = SkeletonUtils.clone(female ? kit.female : kit.male);
  const root = new THREE.Group();
  root.add(model);
  const bones = {};
  model.traverse((o) => { if (o.isBone) bones[o.name] = o; });
  let body = null;
  const shells = [];
  model.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = true;
    o.receiveShadow = true;
    o.frustumCulled = false;   // skinned mesh chegarasi bind pozadan olinadi — o'tirganda kesilib qolmasin
    if (o.userData.shell) shells.push(o);
    else if (o.userData.body) { body = o; o.material = clothMaterial(o.material, look, shirt, female); }
    else if (/Hair/.test(o.material.name)) { o.material = o.material.clone(); o.material.color.set(look.hair || "#2b1d14").multiplyScalar(2.1); }
  });
  for (const sh of shells) sh.material = body.material;
  // soch turmagi (va soqol) — skelet suyaklariga nom bo'yicha ulanadi
  const hairName = female ? "Hair_Long" : (seed % 3 === 0 ? "Hair_Buzzed" : "Hair_SimpleParted");
  const extras = [hairName];
  if ((look.acc || []).includes("beard")) extras.push("Hair_Beard");
  for (const name of extras) {
    const src = kit.hair[name];
    if (!src) continue;
    const mapped = src.skeleton.bones.map((b) => bones[b.name] || bones[b.name.replace(/_\d+$/, "")] || bones.Head);
    const mesh = new THREE.SkinnedMesh(src.geometry, src.material.clone());
    mesh.material.color.set(look.hair || "#2b1d14").multiplyScalar(2.1);
    mesh.castShadow = true;
    mesh.frustumCulled = false;
    mesh.bind(new THREE.Skeleton(mapped, src.skeleton.boneInverses), src.bindMatrix);
    body.parent.add(mesh);
  }
  model.updateMatrixWorld(true);
  const H = { root, model, bones, body, female, shirt: body.material.userData.u.uShirt.value, mixer: new THREE.AnimationMixer(model), actions: {}, cur: null, human: true };
  for (const [n, c] of Object.entries(kit.clips)) H.actions[n] = H.mixer.clipAction(c);
  H.rest = new Map(Object.values(bones).map((b) => [b, b.quaternion.clone()]));   // bog'lanish pozasi (barmoqlar tekis)
  // bind pozada (T-poza) model o'qlariga tekislab, suyakka qattiq biriktirish
  H.attach = (boneName, obj, x, y, z) => {
    const b = bones[boneName];
    model.updateMatrixWorld(true);
    obj.position.copy(b.worldToLocal(_v1.set(x, y, z).applyMatrix4(root.matrixWorld)));
    b.getWorldQuaternion(_q1).invert();
    obj.quaternion.copy(_q1.multiply(root.getWorldQuaternion(_q2)));
    b.add(obj);
    return obj;
  };
  H.handPos = (side) => bones["hand_" + side].getWorldPosition(new THREE.Vector3());
  return H;
}

// Animatsiyani almashtirish (silliq o'tish bilan)
export function play(H, name, fade = 0.35, timeScale = 1) {
  const a = H.actions[name];
  if (!a) return;
  a.timeScale = timeScale;
  if (H.cur === a) return;
  a.reset().setEffectiveWeight(1).fadeIn(fade).play();
  if (H.cur) H.cur.fadeOut(fade);
  H.cur = a;
  H.curName = name;
}

// Animatsiyani yangilash. MUHIM: AnimationMixer qiymati o'zgarmagan suyakni qayta yozmaydi (o'tirganda bel, bosh
// qimirlamaydi) — shuning uchun oldingi kadrdagi IK/engashish tuzatishlari ustma-ust yig'ilib, odam "pirildoq"
// bo'lib aylanib ketadi. Har kadr boshida suyaklarni animatsiya holatiga qaytaramiz.
export function updateAnim(H, dt) {
  if (H.base) H.base.forEach(([q, p], b) => { b.quaternion.copy(q); b.position.copy(p); });
  H.mixer.update(dt);
  if (!H.base) H.base = new Map(Object.values(H.bones).map((b) => [b, [b.quaternion.clone(), b.position.clone()]]));
  else H.base.forEach(([q, p], b) => { q.copy(b.quaternion); p.copy(b.position); });
  // yelka torroq (superqahramon emas): qo'l bo'g'imi o'mrov suyagiga yaqinroq
  for (const s of ["l", "r"]) H.bones["upperarm_" + s].position.multiplyScalar(H.female ? 0.8 : 0.9);
}

// Suyakni dunyo koordinatalarida aylantirish
const _rq1 = new THREE.Quaternion(), _rq2 = new THREE.Quaternion();   // faqat rotateWorld uchun (q bilan aralashmasin)
// Yurishda butun gavda: qo'llar kengroq silkinadi (qarama-qarshi oyoq bilan), yelkalar qadam bilan ozgina buriladi,
// bosh oldinga qarab qoladi, mushtlar bo'shashadi. s ∈ [-1, 1] — chap oyoq oldinda bo'lsa musbat.
export function walkSway(H, s) {
  const side = _v1.set(1, 0, 0).applyQuaternion(H.root.quaternion), up = _v2.set(0, 1, 0);
  rotateWorld(H.bones.upperarm_r, _q1.setFromAxisAngle(side, -0.32 * s));
  rotateWorld(H.bones.upperarm_l, _q1.setFromAxisAngle(side, 0.32 * s));
  // oldinga ketgan qo'l tirsakda biroz bukiladi
  rotateWorld(H.bones.lowerarm_r, _q1.setFromAxisAngle(side, -0.25 * Math.max(0, s)));
  rotateWorld(H.bones.lowerarm_l, _q1.setFromAxisAngle(side, -0.25 * Math.max(0, -s)));
  rotateWorld(H.bones.spine_02, _q1.setFromAxisAngle(up, 0.05 * s));
  rotateWorld(H.bones.spine_03, _q1.setFromAxisAngle(up, 0.07 * s));
  rotateWorld(H.bones.neck_01, _q1.setFromAxisAngle(up, -0.1 * s));
  // animatsiyada barmoqlar musht — tekis holatdan boshlab yengil bukamiz (bo'shashgan qo'l)
  for (const [b, q] of H.rest) if (/^(index|middle|ring|pinky|thumb)_0[123]_/.test(b.name)) b.quaternion.copy(q);
  for (const sd of ["l", "r"]) curlFingers(H, sd, (i) => 0.45 + i * 0.12, 0.1);
}

function rotateWorld(bone, q) {
  bone.parent.getWorldQuaternion(_rq1);
  bone.getWorldQuaternion(_rq2);
  _rq2.premultiply(q);
  bone.quaternion.copy(_rq1.invert().multiply(_rq2));
  bone.updateMatrixWorld(true);
}
function wpos(b, out) { return b.getWorldPosition(out); }

// Ikki bo'g'inli IK (yelka → tirsak → bilak): bilak nishonga, tirsak "pole" tomonga qaraydi. w — ta'sir (0..1)
export function armIK(H, side, target, pole, w = 1) {
  const a = H.bones["upperarm_" + side], b = H.bones["lowerarm_" + side], c = H.bones["hand_" + side];
  const A = wpos(a, new THREE.Vector3()), B = wpos(b, new THREE.Vector3()), C = wpos(c, new THREE.Vector3());
  const T = new THREE.Vector3().lerpVectors(C, target, w);
  const l1 = A.distanceTo(B), l2 = B.distanceTo(C);
  const d = Math.min(l1 + l2 - 1e-3, Math.max(0.05, A.distanceTo(T)));
  // 1) tirsakni kerakli burchakkacha bukish
  const cur = _v1.copy(A).sub(B).angleTo(_v2.copy(C).sub(B));
  const want = Math.acos(Math.min(1, Math.max(-1, (l1 * l1 + l2 * l2 - d * d) / (2 * l1 * l2))));
  const axis = _v3.copy(B).sub(A).cross(_v4.copy(C).sub(B));
  if (axis.lengthSq() < 1e-8) axis.copy(T).sub(A).cross(pole);
  axis.normalize();
  if (Math.abs(want - cur) > 1e-4) {
    rotateWorld(b, _q1.setFromAxisAngle(axis, cur - want));
    wpos(c, C);
    if (Math.abs(A.distanceTo(C) - d) > 0.01) {   // noto'g'ri tomonga bukilgan bo'lsa — teskarisi
      rotateWorld(b, _q1.setFromAxisAngle(axis, 2 * (want - cur)));
      wpos(c, C);
    }
  }
  // 2) butun qo'lni nishonga burish
  rotateWorld(a, _q1.setFromUnitVectors(_v1.copy(C).sub(A).normalize(), _v2.copy(T).sub(A).normalize()));
  // 3) tirsakni pole tomonga aylantirish (qo'l o'qi atrofida)
  wpos(b, B);
  const ax = _v1.copy(T).sub(A).normalize();
  const eb = _v2.copy(B).sub(A); eb.sub(_v3.copy(ax).multiplyScalar(eb.dot(ax))).normalize();
  const ep = _v3.copy(pole); ep.sub(_v4.copy(ax).multiplyScalar(ep.dot(ax))).normalize();
  if (eb.lengthSq() > 0.5 && ep.lengthSq() > 0.5) {
    let ang = eb.angleTo(ep);
    if (_v4.copy(eb).cross(ep).dot(ax) < 0) ang = -ang;
    rotateWorld(a, _q1.setFromAxisAngle(ax, ang));
  }
}

// Kaftni yo'naltirish: barmoqlar fwd tomonga, kaft ichi palm tomonga (masalan klaviaturada — pastga)
export function orientHand(H, side, fwd, palm, w = 1) {
  const h = H.bones["hand_" + side];
  const P = wpos(h, new THREE.Vector3());
  const f = wpos(H.bones["middle_01_" + side], new THREE.Vector3()).sub(P).normalize();
  _q1.setFromUnitVectors(f, _v1.copy(fwd).normalize());
  if (w < 1) _q1.slerp(_q2.identity(), 1 - w);
  rotateWorld(h, _q1);
  const n = palmNormal(H, side, P);
  const fw = wpos(H.bones["middle_01_" + side], new THREE.Vector3()).sub(P).normalize();
  const pa = _v2.copy(palm); pa.sub(_v3.copy(fw).multiplyScalar(pa.dot(fw))).normalize();
  n.sub(_v3.copy(fw).multiplyScalar(n.dot(fw))).normalize();
  let ang = n.angleTo(pa);
  if (_v4.copy(n).cross(pa).dot(fw) < 0) ang = -ang;
  rotateWorld(h, _q1.setFromAxisAngle(fw, ang * w));
}
function palmNormal(H, side, P) {
  const f = wpos(H.bones["middle_01_" + side], new THREE.Vector3()).sub(P);
  const across = wpos(H.bones["index_01_" + side], new THREE.Vector3()).sub(wpos(H.bones["pinky_01_" + side], _v4));
  return side === "l" ? f.cross(across).normalize() : across.cross(f).normalize();
}

// Barmoqlarni bukish: curl(i) — har barmoq uchun burchak (radian, 3 bo'g'inga taqsimlanadi), thumb — bosh barmoq
export function curlFingers(H, side, curl, thumb = 0.3) {
  const P = wpos(H.bones["hand_" + side], new THREE.Vector3());
  const n = palmNormal(H, side, P);
  FINGERS.forEach((name, i) => {
    const c = curl(i);
    for (let s = 1; s <= 3; s++) {
      const b = H.bones[`${name}_0${s}_${side}`];
      const B = wpos(b, new THREE.Vector3());
      const f = wpos(H.bones[`${name}_0${s + 1}${s === 3 ? "_leaf" : ""}_${side}`] || b, _v2).sub(B).normalize();
      const axis = _v3.copy(f).cross(n).normalize();
      rotateWorld(b, _q1.setFromAxisAngle(axis, c * (s === 1 ? 0.45 : 0.3)));
    }
  });
  const t = H.bones["thumb_02_" + side];
  if (t) {
    const B = wpos(t, new THREE.Vector3());
    const f = wpos(H.bones["thumb_03_" + side], _v2).sub(B).normalize();
    rotateWorld(t, _q1.setFromAxisAngle(_v3.copy(f).cross(n).normalize(), thumb));
  }
}

// Bosh (va bo'yin) nishonga qaraydi
export function lookAt(H, target, w = 0.7) {
  for (const [name, k] of [["neck_01", 0.4], ["Head", 0.6]]) {
    const b = H.bones[name];
    const P = wpos(b, new THREE.Vector3());
    const fwd = _v1.set(0, 0, 1).applyQuaternion(H.root.quaternion);
    // boshning hozirgi "oldi" — modelning oldi bo'yicha (bosh suyagi o'qlari noma'lum)
    const want = _v2.copy(target).sub(P).normalize();
    const cur = _v3.copy(fwd).add(_v4.set(0, want.y, 0)).normalize();
    _q1.setFromUnitVectors(cur, want);
    _q1.slerp(_q2.identity(), 1 - w * k);
    rotateWorld(b, _q1);
  }
}

// Tananing yuqori qismini oldinga engashtirish (radian)
export function leanForward(H, ang) {
  const right = _v1.set(1, 0, 0).applyQuaternion(H.root.quaternion);
  for (const [name, k] of [["spine_01", 0.3], ["spine_02", 0.4], ["spine_03", 0.3]]) rotateWorld(H.bones[name], _q1.setFromAxisAngle(right, ang * k));
}
