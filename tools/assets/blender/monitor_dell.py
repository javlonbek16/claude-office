# Dell P2314H 23" monitor (Sketchfab, muallif dub / dub12, CC BY 4.0) → sahna monitori (o'zgartirilgan versiya).
#   blender -b --disable-autoexec --factory-startup --python tools/assets/blender/monitor_dell.py -- <asl.glb> <chiqish_papka>
# Asl fayl repoga kirmaydi (dell_p2314h_23_led_monitor.glb, sha256 64855ce8970676c761b533d3808e652aedc05be1ebc632429c9688f55eb1900e,
# https://sketchfab.com/3d-models/dell-p2314h-23-led-monitor-bb9d6552c2604ef19fa3d879ca6642e7).
# O'zgarishlar: teksturalar olib tashlanadi (old va orqa "DELL" logotipi teksturada — u bilan birga yo'qoladi), orqadagi logotip
# halqasi, stiker qog'ozlar, kabel, tugmalar, portlar, oyoqchalar o'chiriladi; qolgan qismlar palitra slotlariga (material
# nomi = slot) o'tadi, soddalashtiriladi (≤ 1.5k uchburchak), displey 5° orqaga qiyalanadi, metrga (eni 0.5535 m) keltiriladi.
# Chiqish: <chiqish_papka>/computerScreen.obj/.mtl — Blender (+Y old) → OBJ (forward −Z, up Y) → three: old tomon −Z.
# Keyingi qadam: node tools/assets/build.mjs devices (devices.mjs: GLB, catalog.json display, gltfpack).
import bpy, bmesh, sys, math, os
from mathutils import Matrix, Vector

args = sys.argv[sys.argv.index("--") + 1:]
SRC, OUT = args[0], args[1]

# glTF node nomi → (palitra sloti, maqsad uchburchak soni). Ro'yxatda yo'q qismlar o'chiriladi.
KEEP = {
    "Object_4":  ("graphite", 480),    # orqa qopqoq
    "Object_6":  ("metalDark", 120),   # old ramka (bezel)
    "Object_10": ("graphite", 80),     # yon cheti
    "Object_12": ("graphite", 120),    # pastki orqa bo'rtma
    "Object_79": ("graphite", 6),      # tepa shamollatish tasmasi
    "Object_54": ("graphite", 24),     # sharnir bloki
    "Object_77": ("graphite", 24),     # VESA plastinasi
    "Object_69": ("graphite", 90),     # tirgak → sharnir qo'li
    "Object_71": ("aluminium", 170),   # tirgak
    "Object_73": ("metalDark", 20),    # tirgak qopqog'i
    "Object_83": ("metalDark", 60),    # taglik osti
    "Object_95": ("graphite", 150),    # taglik usti (to'q — pastda izoh)
    "Object_85": ("screen", 2),        # displey
}
# Taglik usti to'q (graphite; mebelda bor slot — draw call qo'shilmaydi): och/kumush taglik kunduzgi yorug'likda stolda oq dog' bo'ladi va yaltiroq
# displey pastida aks etadi (sukut kadrda "porlayotgan" monitor). Tirgak kumush qoladi (Dell ko'rinishi, orqadan).
HEAD = {"Object_4", "Object_6", "Object_10", "Object_12", "Object_79", "Object_54", "Object_77", "Object_85"}
FLAT = {"Object_83", "Object_95", "Object_85"}
TILT = math.radians(5)                 # displey tepasi orqaga (asl: tik)
WIDTH = 0.5535                         # P2314H eni (stendsiz), m

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC)
scene = bpy.context.scene
objs = {o.name: o for o in scene.objects if o.type == "MESH"}
WORLD = {n: o.matrix_world.copy() for n, o in objs.items()}   # glTF ierarxiyasi (bo'sh node'lar) o'chirilishidan oldin
missing = set(KEEP) - set(objs)
if missing: raise SystemExit(f"asl faylda yo'q: {sorted(missing)} (boshqa fayl?)")

for name, o in list(objs.items()):
    if name not in KEEP:
        bpy.data.objects.remove(o, do_unlink=True)
        del objs[name]
for o in [o for o in scene.objects if o.type != "MESH"]:
    bpy.data.objects.remove(o, do_unlink=True)

def slot_mat(slot):
    return bpy.data.materials.get(slot) or bpy.data.materials.new(slot)

def tris(me):
    return sum(len(p.vertices) - 2 for p in me.polygons)

# Sharnir o'qi (asl koordinatalar: old +X, eni Y, tepa Z): sharnir bloki markazi
hinge = objs["Object_54"]
hb = [WORLD["Object_54"] @ Vector(c) for c in hinge.bound_box]
pivot = sum(hb, Vector()) / 8
R = Matrix.Translation(pivot) @ Matrix.Rotation(-TILT, 4, "Y") @ Matrix.Translation(-pivot)   # tepa −X (orqaga)

for name, o in objs.items():
    slot, target = KEEP[name]
    me = o.data.copy()
    me.transform(WORLD[name])
    if name in HEAD: me.transform(R)
    o.data, o.parent, o.matrix_world = me, None, Matrix.Identity(4)
    me.materials.clear()
    me.materials.append(slot_mat(slot))
    for p in me.polygons: p.material_index = 0
    bm = bmesh.new(); bm.from_mesh(me)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)   # asl modelda o'ralish aralash (doubleSided); sahna orqa yuzni kesadi
    bm.to_mesh(me); bm.free()
    bpy.context.view_layer.objects.active = o
    if tris(me) > target:   # avval tekis yuzalarni birlashtirish, keyin collapse
        m = o.modifiers.new("planar", "DECIMATE"); m.decimate_type = "DISSOLVE"; m.angle_limit = math.radians(1.5)
        bpy.ops.object.modifier_apply(modifier=m.name)
        m = o.modifiers.new("tri", "TRIANGULATE"); bpy.ops.object.modifier_apply(modifier=m.name)
    if tris(o.data) > target:
        m = o.modifiers.new("collapse", "DECIMATE"); m.ratio = target / tris(o.data); m.use_collapse_triangulate = True
        bpy.ops.object.modifier_apply(modifier=m.name)
    me = o.data
    while me.uv_layers: me.uv_layers.remove(me.uv_layers[0])
    print(f"PART {name:10s} {slot:10s} {tris(me)}")

# Sharnir bloki orqa qopqoq ichiga kirib turadi (asl modelda ham); soddalashtirilgan qopqoq ichidagi uchlari uning sirtidan
# ~6 mm uzoqda — kontakt tekshiruvi (tools/qa/scene-contact.js D, ≤ 2 mm) buni tirqish deb ko'radi. Qopqoq ichidagi uchlar
# orqaga (−X) qopqoq sirtiga suriladi: blok qopqoqqa zich tegadi, tashqaridan ko'rinish o'zgarmaydi.
from mathutils.bvhtree import BVHTree
SNAP = ("Object_54", "Object_4", Vector((-1, 0, 0)), 0.15)   # blok, qopqoq, yo'nalish, max masofa (asl birlik ≈ 18 mm)
blk, cov = objs[SNAP[0]].data, objs[SNAP[1]].data
bvh = BVHTree.FromPolygons([v.co.copy() for v in cov.vertices], [tuple(p.vertices) for p in cov.polygons])
moved = 0
for v in blk.vertices:
    hit, nrm, _, d = bvh.ray_cast(v.co, SNAP[2], SNAP[3])
    if hit is not None and nrm.dot(SNAP[2]) > 0:   # chiqish yuzi — uch qopqoq ichida
        v.co = hit; moved += 1
blk.update()
print(f"SNAP {SNAP[0]} → {SNAP[1]}: {moved} uch")

# Metr va orientatsiya: eni bezel bo'yicha, old +X → +Y (OBJ eksportida −Z)
bez = objs["Object_6"]
ys = [v.co.y for v in bez.data.vertices]
k = WIDTH / (max(ys) - min(ys))
# asl displey to'rtburchagi ramka markazidan ~1 mm siljigan — markazlanadi (sahna kod ekrani monitor o'qida, VIS-08)
scr = objs["Object_85"].data
sy = [v.co.y for v in scr.vertices]
scr.transform(Matrix.Translation(((max(ys) + min(ys)) / 2 - (max(sy) + min(sy)) / 2) * Vector((0, 1, 0))))
M = Matrix.Rotation(math.radians(90), 4, "Z") @ Matrix.Scale(k, 4)
for o in objs.values():
    o.data.transform(M)
    o.data.update()

bpy.ops.object.select_all(action="DESELECT")
for o in objs.values(): o.select_set(True)
bpy.context.view_layer.objects.active = objs["Object_4"]
bpy.ops.object.shade_smooth_by_angle(angle=math.radians(35))
for n in FLAT:                         # tekis taglik: silliq normal soddalashtirilgan uchburchaklarda dog' beradi
    for p in objs[n].data.polygons: p.use_smooth = False
total = sum(tris(o.data) for o in objs.values())
print(f"TOTAL {total}")
if total > 1500: raise SystemExit(f"uchburchak ko'p: {total} > 1500")

os.makedirs(OUT, exist_ok=True)
path = os.path.join(OUT, "computerScreen.obj")
bpy.ops.wm.obj_export(filepath=path, export_selected_objects=True, export_materials=True, apply_modifiers=True,
                      export_normals=True, export_uv=False, export_triangulated_mesh=True, forward_axis="NEGATIVE_Z", up_axis="Y",
                      export_object_groups=False, export_material_groups=False)
print("OK", path)
