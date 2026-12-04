# blender -b --disable-autoexec <ow2.blend> --python tools/assets/blender/ow_morphs_dump.py -- <out.npz>
# RPM boshi/ko'zlari/tishlarining shape key deltalari (dunyo koordinatasida, basis'ga nisbatan) — bir xil topologiyali
# boshqa RPM boshiga (morph'siz OW3) ow_build.py --morphs bilan ko'chirish uchun. Kalit: "<rol>|<shape key>".
import bpy, sys, numpy as np
out = sys.argv[sys.argv.index("--") + 1]

def role(o):
    n = o.name.lower()
    if "eye" in n:
        return "eyeL" if "left" in n else "eyeR"
    return "teeth" if "teeth" in n else "head" if n == "head" else None

data = {}
for o in bpy.data.objects:
    r = role(o) if o.type == "MESH" else None
    if not r or not o.data.shape_keys:
        continue
    kb = o.data.shape_keys.key_blocks
    n = len(o.data.vertices)
    base = np.empty(n * 3, np.float32); kb[0].data.foreach_get("co", base)
    R = np.array(o.matrix_world.to_3x3(), np.float32)
    data[r + "|#count"] = np.array([n])
    uvl = o.data.uv_layers.active.data; uv = np.zeros((n, 2), np.float32)
    for poly in o.data.polygons:
        for li in poly.loop_indices:
            uv[o.data.loops[li].vertex_index] = uvl[li].uv
    data[r + "|#uv"] = uv                              # verteks soni farq qilsa (FBX payvandlagan) — UV bo'yicha moslash
    for k in kb[1:]:
        co = np.empty(n * 3, np.float32); k.data.foreach_get("co", co)
        d = (co - base).reshape(n, 3) @ R.T          # lokal → dunyo
        data[r + "|" + k.name] = d.astype(np.float32)
np.savez_compressed(out, **data)
print("OK", out, len([k for k in data if "#" not in k]), "keys")
