#!/usr/bin/env python3
# gltfpack skinned mesh nomlarini (-kn bilan ham) tashlab yuboradi. Packdan keyin nomlarni qayta yozadi:
# morph target'li mesh → ow_head, qolgani → <body> (standart ow_body; LOD1 uchun ow_lod1). Mesh va uning node'i bir xil nomda.
#   python3 tools/assets/blender/ow_glb_names.py <in.glb> <out.glb> [body_name]
import json, struct, sys

src, dst = sys.argv[1], sys.argv[2]
body = sys.argv[3] if len(sys.argv) > 3 else "ow_body"
data = open(src, "rb").read()
magic, ver, _ = struct.unpack_from("<4sII", data, 0)
assert magic == b"glTF" and ver == 2, "GLB 2.0 emas"
jlen, jtype = struct.unpack_from("<I4s", data, 12)
assert jtype == b"JSON"
j = json.loads(data[20:20 + jlen])
rest = data[20 + jlen:]
for i, m in enumerate(j["meshes"]):
    m["name"] = "ow_head" if any(p.get("targets") for p in m["primitives"]) else body
    for n in j["nodes"]:
        if n.get("mesh") == i:
            n["name"] = m["name"]
js = json.dumps(j, separators=(",", ":")).encode()
js += b" " * (-len(js) % 4)
out = struct.pack("<4sII", b"glTF", 2, 12 + 8 + len(js) + len(rest)) + struct.pack("<I4s", len(js), b"JSON") + js + rest
open(dst, "wb").write(out)
print("OK", dst, [m["name"] for m in j["meshes"]])
