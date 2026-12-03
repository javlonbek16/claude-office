#!/usr/bin/env bash
# Claude Office'ni tarqatish uchun yig'adi: faqat kerakli fayllar (source map'larsiz), npm/internet kerak emas.
# Foydalanish: ./build.sh <chiqish-papkasi>
set -eu
src="$(cd "$(dirname "$0")" && pwd)"
out="$1"
rm -rf "$out"
mkdir -p "$out/node_modules/@xterm/xterm/lib" "$out/node_modules/@xterm/xterm/css"
cp "$src/server.js" "$src/package.json" "$out/"
cp -r "$src/server" "$out/server"
cp -r "$src/public" "$out/public"
cp -r "$src/node_modules/ws" "$out/node_modules/ws"
x="$src/node_modules/@xterm/xterm"
cp "$x/package.json" "$x/LICENSE" "$out/node_modules/@xterm/xterm/"
cp "$x/lib/xterm.js" "$out/node_modules/@xterm/xterm/lib/"
cp "$x/css/xterm.css" "$out/node_modules/@xterm/xterm/css/"
t="$src/node_modules/three"
for f in build/three.module.js build/three.core.js examples/jsm/controls/OrbitControls.js examples/jsm/renderers/CSS2DRenderer.js \
  examples/jsm/loaders/GLTFLoader.js examples/jsm/utils/SkeletonUtils.js examples/jsm/utils/BufferGeometryUtils.js \
  examples/jsm/postprocessing/EffectComposer.js examples/jsm/postprocessing/Pass.js examples/jsm/postprocessing/ShaderPass.js examples/jsm/postprocessing/MaskPass.js examples/jsm/postprocessing/RenderPass.js examples/jsm/postprocessing/GTAOPass.js examples/jsm/postprocessing/OutputPass.js examples/jsm/shaders/CopyShader.js examples/jsm/shaders/GTAOShader.js examples/jsm/shaders/PoissonDenoiseShader.js examples/jsm/shaders/OutputShader.js examples/jsm/math/SimplexNoise.js \
         examples/jsm/environments/RoomEnvironment.js examples/jsm/geometries/RoundedBoxGeometry.js; do
  mkdir -p "$out/node_modules/three/$(dirname "$f")"
  cp "$t/$f" "$out/node_modules/three/$f"
done
cp "$t/package.json" "$t/LICENSE" "$out/node_modules/three/"
echo "Yig'ildi: $out ($(du -sh "$out" | cut -f1))"
