// public/humans.js (af71e4d) dan AYNAN ko'chirilgan runtime tayyorlash kodi (prepBody, lengthenHair va yordamchilari).
// Bu yerda u offline (tools/assets/bake-humans.mjs) bir marta bajariladi; natija GLB'ga yoziladi.
// O'ZGARTIRISH: kodni qo'lda tahrirlamang — humans.js'dagi asl mantiq bilan bir xil bo'lishi kerak.
// Yagona farq: oxirida export qatori.
import * as THREE from "three";

// Suyak → kiyim: ko'ylak (tana, yelka, uzun yeng), shim (chanoq, son, boldir), tufli (oyoq panjasi); qolgani — teri
const SHIRT = /^(spine_0[123]|clavicle_|upperarm_|lowerarm_)/;
const PANTS = /^(pelvis|thigh_|calf_)/;
const SHOES = /^(foot_|ball_)/;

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

export { prepBody, lengthenHair, SHIRT, PANTS, SHOES };
