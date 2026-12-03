const { chromium } = require("/home/everlast/.npm/_npx/9833c18b2d85bc59/node_modules/playwright-core");
(async () => {
  const b = await chromium.launch({ headless: false, executablePath: "/usr/bin/google-chrome", args: ["--window-position=4000,4000", "--window-size=1600,900", "--disable-backgrounding-occluded-windows", "--disable-renderer-backgrounding"] });
  const page = await (await b.newContext({ viewport: { width: 1600, height: 900 } })).newPage();
  await page.goto(`http://127.0.0.1:${process.env.PORT || 7802}/`); await page.waitForTimeout(4000);
  await page.evaluate(() => [...document.querySelectorAll("#offices button")].find((x) => x.textContent === "claude-office").click());
  await page.waitForTimeout(8000);
  const r = await page.evaluate(() => { const { scene, renderer } = window.__office3d; let meshes = 0, skinned = 0, instanced = 0, castS = 0, vis = 0, lights = 0, plights = 0, cssObjs = 0; const mats = new Set(), geos = new Set(), tex = new Set();
    scene.traverse((o) => { if (o.isMesh) { meshes++; if (o.visible) vis++; if (o.isSkinnedMesh) skinned++; if (o.isInstancedMesh) instanced++; if (o.castShadow) castS++; (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => { mats.add(m); for (const k in m) if (m[k] && m[k].isTexture) tex.add(m[k]); }); geos.add(o.geometry); } if (o.isLight) lights++; if (o.isPointLight && o.intensity > 0) plights++; if (o.isCSS2DObject) cssObjs++; });
    return { meshes, visibleMeshes: vis, skinned, instanced, castShadow: castS, uniqueMaterials: mats.size, uniqueGeometries: geos.size, textures: tex.size, lights, activePointLights: plights, css2dObjects: cssObjs, programs: renderer.info.programs.length, gpuGeometries: renderer.info.memory.geometries, gpuTextures: renderer.info.memory.textures, pixelRatio: renderer.getPixelRatio() }; });
  console.log(JSON.stringify(r)); await b.close();
})();
