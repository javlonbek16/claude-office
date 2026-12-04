// Kod bilan chiziladigan teksturalar (0 bayt asset): parket, fon, osmon, halqa, belgilar, kanban, logotip.
import * as THREE from "three";
import { C, rng } from "./palette.js";

export function canvasTex(w, h, draw, srgb = true) {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  draw(c.getContext("2d"), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// Eman parket: taxtalar ±4% farq, juda ingichka choklar
export function floorTexture() {
  const r = rng(7);
  const t = canvasTex(1024, 1024, (g, w, h) => {
    const rows = 16, rh = h / rows, base = new THREE.Color(C.floor);
    for (let i = 0; i < rows; i++) {
      let x = -r() * 300;
      while (x < w) {
        const len = 260 + r() * 260, c = base.clone().offsetHSL(0, (r() - 0.5) * 0.03, (r() - 0.5) * 0.06);
        g.fillStyle = c.getStyle(); g.fillRect(x, i * rh, len, rh);
        g.fillStyle = "rgba(60,40,20,0.10)"; g.fillRect(x, i * rh, 2, rh);
        x += len;
      }
      g.fillStyle = "rgba(60,40,20,0.12)"; g.fillRect(0, i * rh, w, 1.5);
    }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

export function radialBg() {
  return canvasTex(512, 512, (g, w, h) => {
    const gr = g.createRadialGradient(w / 2, h * 0.45, 10, w / 2, h / 2, w * 0.7);
    gr.addColorStop(0, C.bg0); gr.addColorStop(1, C.bg1);
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
  });
}

export function skyTexture(evening) {
  return canvasTex(256, 256, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h);
    if (evening) { gr.addColorStop(0, "#141B33"); gr.addColorStop(0.7, "#2A3560"); gr.addColorStop(1, "#4A4470"); }
    else { gr.addColorStop(0, "#A9CBEA"); gr.addColorStop(0.65, "#D7E6F2"); gr.addColorStop(1, "#F2E2C8"); }
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    const r = rng(3);   // uzoqdagi shahar siluetlari
    for (let x = 0; x < w; x += 10 + r() * 14) {
      const bw = 10 + r() * 16, bh = 30 + r() * 70;
      g.fillStyle = evening ? "#1A2140" : "rgba(150,170,195,0.55)";
      g.fillRect(x, h - bh, bw, bh);
      if (evening) for (let k = 0; k < 6; k++) if (r() < 0.45) { g.fillStyle = r() < 0.7 ? "#FFD79A" : "#9FC3FF"; g.fillRect(x + 2 + r() * (bw - 4), h - bh + 4 + r() * (bh - 8), 2, 2); }
    }
  });
}

// Poldagi holat halqasi: qorong'i halo (rgb 0 — tint ta'sir qilmaydi) + qalin oq halqa (tint bilan bo'yaladi)
export function ringTexture() {
  return canvasTex(256, 256, (g, w) => {
    const c = w / 2;
    const halo = g.createRadialGradient(c, c, c * 0.62, c, c, c);
    halo.addColorStop(0, "rgba(0,0,0,0)"); halo.addColorStop(0.3, "rgba(0,0,0,0.22)"); halo.addColorStop(0.85, "rgba(0,0,0,0.22)"); halo.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = halo; g.fillRect(0, 0, w, w);
    const glow = g.createRadialGradient(c, c, c * 0.2, c, c, c * 0.98);
    glow.addColorStop(0, "rgba(255,255,255,0)"); glow.addColorStop(0.66, "rgba(255,255,255,0.10)"); glow.addColorStop(0.76, "rgba(255,255,255,0.35)");
    glow.addColorStop(0.8, "rgba(255,255,255,0.95)"); glow.addColorStop(0.89, "rgba(255,255,255,0.95)"); glow.addColorStop(0.93, "rgba(255,255,255,0.3)"); glow.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = glow; g.fillRect(0, 0, w, w);
  }, false);
}

// Tanlangan xodim: ikki qavatli accent halqa
export function selectTexture() {
  return canvasTex(256, 256, (g, w) => {
    const c = w / 2;
    g.lineWidth = 9; g.strokeStyle = "rgba(255,255,255,0.95)";
    g.beginPath(); g.arc(c, c, c * 0.86, 0, Math.PI * 2); g.stroke();
    g.lineWidth = 4; g.strokeStyle = "rgba(255,255,255,0.6)";
    g.beginPath(); g.arc(c, c, c * 0.72, 0, Math.PI * 2); g.stroke();
  }, false);
}

// Yumshoq kontakt soya (blob)
export function blobTexture() {
  return canvasTex(128, 128, (g, w) => {
    const gr = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
    gr.addColorStop(0, "rgba(0,0,0,0.55)"); gr.addColorStop(0.55, "rgba(0,0,0,0.3)"); gr.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = gr; g.fillRect(0, 0, w, w);
  }, false);
}

export function glyphTexture(ch, color = "#fff") {
  return canvasTex(64, 64, (g) => { g.fillStyle = color; g.font = "bold 46px ui-sans-serif, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(ch, 32, 34); });
}

export function kanbanTexture() {
  return canvasTex(512, 256, (g, w, h) => {
    g.fillStyle = "#F7F5F1"; g.fillRect(0, 0, w, h);
    const cols = ["TODO", "DOING", "QA", "DONE"], cw = w / 4, r = rng(11), notes = ["#F0916B", "#FFD37A", "#9ED3B5", "#A9C8F0", "#D9C2F0"];
    cols.forEach((c, i) => {
      g.fillStyle = "#2A2E36"; g.font = "bold 16px sans-serif"; g.fillText(c, i * cw + 12, 24);
      if (i) { g.fillStyle = "#D9D4CC"; g.fillRect(i * cw, 8, 2, h - 16); }
      for (let k = 0; k < 2 + ((r() * 3) | 0); k++) { g.fillStyle = notes[(r() * notes.length) | 0]; g.fillRect(i * cw + 12 + (k % 2) * 58, 40 + Math.floor(k / 2) * 58, 50, 46); }
    });
  });
}

/** Devordagi brend belgisi (1.6 × 0.4 m, 512 × 128): doira (accent) yoki logo rasmi + nom (sig'masa kichrayadi).
 *  brand = world/brand.js normalizeBrand natijasi; image — tekshirilgan ImageBitmap (ixtiyoriy). Bo'sh brend — shaffof. */
export function logoTexture(brand = {}, image = null) {
  return canvasTex(512, 128, (g, w, h) => {
    const name = brand.name || "";
    if (image) {
      // logo: nom bo'lsa chap kvadratda (contain), bo'lmasa butun belgida
      const bw = name ? 112 : w - 16, bh = h - 16, k = Math.min(bw / image.width, bh / image.height);
      const dw = image.width * k, dh = image.height * k;
      g.drawImage(image, 8 + (bw - dw) / 2, 8 + (bh - dh) / 2, dw, dh);
    } else if (name) {
      g.fillStyle = brand.accent || C.accent; g.beginPath(); g.arc(56, 64, 34, 0, Math.PI * 2); g.fill();
    }
    if (!name) return;
    let px = 54;
    g.font = `bold ${px}px sans-serif`;
    const maxW = w - 110 - 12;
    while (px > 34 && g.measureText(name).width > maxW) { px -= 2; g.font = `bold ${px}px sans-serif`; }
    g.fillStyle = "#2A2E36"; g.textBaseline = "middle"; g.fillText(name, 110, 66, maxW);
  });
}
