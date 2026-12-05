# Oq klaviatura: Sketchfab "Keyboard" (muallif Scarecrow_original, CC BY 4.0) → sahna klaviaturasi (o'zgartirilgan versiya).
#   blender -b --disable-autoexec --factory-startup --python tools/assets/blender/keyboard_white.py -- <asl.glb> <chiqish_papka>
# Asl fayl repoga kirmaydi (keyboard.glb, sha256 2b8d3491e742dc3b3aef9506a8a6d3adeb6812cfb444cc780f5cdbddec3c5895,
# https://sketchfab.com/3d-models/keyboard-a36310c1988c4b7abaa63443fcf73b81).
# O'zgarishlar: teksturalar (tugma yozuvlari) olib tashlanadi, orqadagi ulagich o'chiriladi; har bir tugma (XY bo'yicha
# ustma-ust tushgan bo'laklar to'plami) o'z o'lchami va balandligidagi kesik piramidaga (tugma qalpoqchasi, 10 tri)
# soddalashtiriladi, korpus — qavariq qobiq + tekis yuzalar birlashtiriladi; palitra slotlari (tugmalar "white", korpus
# "metalLight"); eni 0.40 m ga keltiriladi (stol/qo'l nisbati, Fab/Kenney klaviaturalari bilan bir qatorda).
# Chiqish: <chiqish_papka>/keyboardWhite.obj/.mtl — Blender (+Y foydalanuvchi tomoni) → OBJ (forward −Z, up Y) → three −Z.
# Keyingi qadam: node tools/assets/build.mjs devices.
import bpy, bmesh, sys, math, os
from mathutils import Matrix, Vector

args = sys.argv[sys.argv.index("--") + 1:]
SRC, OUT = args[0], args[1]
KEYS, CASE, DROP = "1_1_0", "3_2_0", "2_2_0"
WIDTH = 0.40          # m
INSET = 0.18          # qalpoqcha tepasi tag qismiga nisbatan har tomondan shuncha (ulush) ichkarida
MIN_KEY = 0.006       # bundan kichik to'plamlar (bo'lak qoldiqlari) tashlanadi, m (asl masshtab)

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC)
objs = {o.name: o for o in bpy.context.scene.objects if o.type == "MESH"}
if {KEYS, CASE, DROP} - set(objs): raise SystemExit(f"asl faylda yo'q: {sorted({KEYS, CASE, DROP} - set(objs))}")
WORLD = {n: o.matrix_world.copy() for n, o in objs.items()}

def world_verts(name):
    me = objs[name].data
    return [WORLD[name] @ v.co for v in me.vertices], me

def islands(name):
    """Bog'langan yuza guruhlari → har biri uchun uchlar ro'yxati (dunyo koordinatalari)."""
    bm = bmesh.new(); bm.from_mesh(objs[name].data); bm.transform(WORLD[name])
    bm.faces.ensure_lookup_table()
    seen, out = set(), []
    for f in bm.faces:
        if f.index in seen: continue
        seen.add(f.index); stack, vs = [f], set()
        while stack:
            g = stack.pop(); vs.update(v.co.copy().freeze() for v in g.verts)
            for e in g.edges:
                for h in e.link_faces:
                    if h.index not in seen: seen.add(h.index); stack.append(h)
        out.append(list(vs))
    bm.free()
    return out

def bbox(vs):
    return (Vector([min(v[i] for v in vs) for i in range(3)]), Vector([max(v[i] for v in vs) for i in range(3)]))

# --- tugmalar: XY qutilari kesishgan bo'laklarni bitta tugmaga yig'ish (union-find)
parts = [bbox(vs) for vs in islands(KEYS)]
parent = list(range(len(parts)))
def find(i):
    while parent[i] != i: parent[i] = parent[parent[i]]; i = parent[i]
    return i
T = 0.0005
for i, (a0, a1) in enumerate(parts):
    for j in range(i + 1, len(parts)):
        b0, b1 = parts[j]
        if a0.x < b1.x - T and b0.x < a1.x - T and a0.y < b1.y - T and b0.y < a1.y - T:
            parent[find(i)] = find(j)
groups = {}
for i, b in enumerate(parts): groups.setdefault(find(i), []).append(b)
keys = []
for bs in groups.values():
    lo = Vector([min(b[0][k] for b in bs) for k in range(3)]); hi = Vector([max(b[1][k] for b in bs) for k in range(3)])
    if min(hi.x - lo.x, hi.y - lo.y) >= MIN_KEY: keys.append((lo, hi))
print(f"KEYS {len(keys)}")

def mat(slot):
    return bpy.data.materials.get(slot) or bpy.data.materials.new(slot)

def new_obj(name, bm, slot):
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    me.materials.append(mat(slot))
    o = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(o)
    return o

bm = bmesh.new()
for lo, hi in keys:
    dx, dy = (hi.x - lo.x) * INSET, (hi.y - lo.y) * INSET
    dx = dy = min(dx, dy, 0.004)                       # keng tugmalar (probel) ham bir xil qiyalikda
    b = [bm.verts.new((x, y, lo.z)) for x, y in ((lo.x, lo.y), (hi.x, lo.y), (hi.x, hi.y), (lo.x, hi.y))]
    t = [bm.verts.new((x, y, hi.z)) for x, y in ((lo.x + dx, lo.y + dy), (hi.x - dx, lo.y + dy), (hi.x - dx, hi.y - dy), (lo.x + dx, hi.y - dy))]
    bm.faces.new(t)                                     # tepa
    for k in range(4): bm.faces.new((b[k], b[(k + 1) % 4], t[(k + 1) % 4], t[k]))
bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
bmesh.ops.triangulate(bm, faces=bm.faces)
keys_obj = new_obj("keys", bm, "white")

# --- korpus: qavariq qobiq, tekis yuzalar birlashtiriladi, pastki yuza olib tashlanadi (stolda turadi)
vs, _ = world_verts(CASE)
bm = bmesh.new()
for v in vs: bm.verts.new(v)
bmesh.ops.convex_hull(bm, input=bm.verts[:])
bmesh.ops.dissolve_limit(bm, angle_limit=math.radians(12), verts=bm.verts[:], edges=bm.edges[:])
zmin = min(v.co.z for v in bm.verts)
bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.normal.z < -0.99 and all(abs(v.co.z - zmin) < 1e-4 for v in f.verts)], context="FACES_ONLY")
bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
bmesh.ops.triangulate(bm, faces=bm.faces)
case_obj = new_obj("case", bm, "metalLight")

for n in list(objs): bpy.data.objects.remove(objs[n], do_unlink=True)
for o in [o for o in bpy.context.scene.objects if o.type != "MESH"]: bpy.data.objects.remove(o, do_unlink=True)

# metr va orientatsiya: foydalanuvchi tomoni (asl −Y, probel) → +Y (OBJ eksportida −Z)
xs = [v.co.x for v in case_obj.data.vertices]
k = WIDTH / (max(xs) - min(xs))
M = Matrix.Rotation(math.pi, 4, "Z") @ Matrix.Scale(k, 4)
for o in (keys_obj, case_obj):
    o.data.transform(M)
    for p in o.data.polygons: p.use_smooth = False
tris = lambda me: sum(len(p.vertices) - 2 for p in me.polygons)
total = tris(keys_obj.data) + tris(case_obj.data)
print(f"PART keys {tris(keys_obj.data)} case {tris(case_obj.data)} TOTAL {total}")
if total > 1000: raise SystemExit(f"uchburchak ko'p: {total} > 1000")

os.makedirs(OUT, exist_ok=True)
path = os.path.join(OUT, "keyboardWhite.obj")
bpy.ops.object.select_all(action="DESELECT")
for o in (keys_obj, case_obj): o.select_set(True)
bpy.ops.wm.obj_export(filepath=path, export_selected_objects=True, export_materials=True, apply_modifiers=True,
                      export_normals=True, export_uv=False, export_triangulated_mesh=True, forward_axis="NEGATIVE_Z", up_axis="Y",
                      export_object_groups=False, export_material_groups=False)
print("OK", path)
