// GLB tuzilishini ko'rsatadi (node, skin, material, atributlar, uchburchaklar). node tools/assets/inspect.mjs <file.glb>...
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
for (const f of process.argv.slice(2)) {
  const doc = await io.read(f); const r = doc.getRoot();
  console.log('==', f, 'ext:', r.listExtensionsUsed().map(e=>e.extensionName).join(','));
  console.log(' scenes', r.listScenes().length, 'nodes', r.listNodes().length, 'skins', r.listSkins().map(s=>s.listJoints().length), 'anims', r.listAnimations().map(a=>a.getName()).join(','));
  console.log(' textures', r.listTextures().map(t=>t.getName()+':'+t.getMimeType()+':'+t.getImage().byteLength));
  console.log(' materials', r.listMaterials().map(m=>m.getName()));
  for (const n of r.listNodes()) if (n.getMesh()) {
    const m = n.getMesh();
    for (const p of m.listPrimitives()) {
      const sem = p.listSemantics().map(s=>{const a=p.getAttribute(s);return s+':'+a.getType()+'/'+a.getComponentType()+(a.getNormalized()?'n':'')});
      console.log(' node', n.getName(), JSON.stringify(n.getExtras()), 'T'+n.getTranslation()+' S'+n.getScale(), 'mesh', m.getName(), 'skin', !!n.getSkin(), 'mat', p.getMaterial()?.getName(), 'verts', p.getAttribute('POSITION').getCount(), 'tris', (p.getIndices()?.getCount()||0)/3, 'targets', p.listTargets().length, sem.join(' '));
    }
  }
  const roots = r.listScenes()[0].listChildren();
  console.log(' roots', roots.map(n=>n.getName()+' T'+n.getTranslation()+' R'+n.getRotation()+' S'+n.getScale()));
}
