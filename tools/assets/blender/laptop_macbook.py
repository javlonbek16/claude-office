# MacBook Pro 16" (Sketchfab "macbook pro M3 16 inch 2024", muallif jackbaeten, CC BY 4.0) → team-lead noutbuki (o'zgartirilgan).
#   blender -b --disable-autoexec --factory-startup --python tools/assets/blender/laptop_macbook.py -- <asl.glb> <chiqish_papka>
# Asl fayl repoga kirmaydi (macbook_pro_m3_16_inch_2024.glb, sha256 234c2b69cbf0327b46c4440610da0845679ae51ee84d4b5d46dd3bf5a1392b02,
# https://sketchfab.com/3d-models/macbook-pro-m3-16-inch-2024-8e34fc2b303144f78490007d91ff57c4).
# O'zgarishlar: asl 112k uchburchak ≤ 1.5k ga tushadi. Ochiq va yumaloq qobiqlar decimate'da tikan beradi, shuning uchun korpus,
# qopqoq va sharnir asl qismlarning o'lchovlaridan qayta quriladi:
#   - korpus: yumaloq burchakli plita (yuqori korpus Object_68: eni, chuqurligi, burchak radiusi; pastki qopqoq Object_42: tag);
#   - klaviatura o'yig'i: Object_36 to'rtburchagi;
#   - touchpad: Object_32 va uning atrofidagi ingichka ramka;
#   - qopqoq: Object_103/131/129/123 nuqtalari displey tekisligi (Object_123 normali, ~20°) tizimida o'lchanadi va
#     yumaloq plita sifatida quriladi; old yuzasi ramka, displey va kamera chuqurchasi;
#   - sharnir: Object_90 o'lchamidagi elliptik silindr;
#   - tugmalar: Object_84 bo'laklari XY bo'yicha to'planadi, har biri o'z joyi va o'lchamida tekis to'rtburchak (2 tri).
# Teksturalar (tugma yozuvlari, ekran fon rasmi, "MacBook Pro" yozuvi), Apple logotipi (Object_125, savdo belgisi), tugma yozuvlari
# geometriyasi, kamera, portlar, vintlar va oyoqchalar natijaga kirmaydi. Materiallar palitra slotlariga o'tadi; metrga (eni 0.3557 m)
# keltiriladi.
# Chiqish: <chiqish_papka>/laptop.obj/.mtl — Blender (+Y foydalanuvchi tomoni) → OBJ (forward −Z, up Y) → three: foydalanuvchi −Z.
# Oxirida layout.js LEAD_LAPTOP uchun o'lchovlar chiqadi (three tizimi, convert() pivoti: x/z bbox markazi, y = 0 — tag).
# Keyingi qadam: node tools/assets/build.mjs devices.
import bpy, bmesh, sys, math, os
from mathutils import Matrix, Vector

args = sys.argv[sys.argv.index("--") + 1:]
SRC, OUT = args[0], args[1]
WIDTH = 0.3557          # MacBook Pro 16" eni, m
SEG = 6                 # burchak yoyi bo'laklari
MIN_KEY = 0.6           # bundan kichik to'plamlar (asl birlik — sm) tugma emas
EPS = 0.02              # ustma-ust yuzalar orasidagi masofa (sm): z-fighting bo'lmasin, kontakt ≤ 2 mm
NOTCH = (3.2, 0.75)     # kamera chuqurchasi eni va balandligi (sm, MacBook Pro 16" ~32 × 7.5 mm)
FRAME = 0.12            # touchpad ramkasi eni (sm)
# Rang: kumush (foydalanuvchi qarori 2026-12-07). Umumiy aluminium sloti (metalness 0.6, stul oyoqlari, monitor tirgagi) sukut
# kadrda qopqoq orqasida oq yaltiroq dog' beradi — ekran yonib turgandek; shuning uchun noutbukka alohida macbookSilver sloti
# (furniture.json palette: xiraroq kulrang, roughness yuqori, metalness past — bead-blast aluminium). Tugmalar — metalDark,
# o'yiq — screen (eng to'q, tugmalar orasidagi chiziqlar ko'rinadi), touchpad ramkasi va sharnir — metalDark.
BODY, KEYS_SLOT, WELL, TRIM = "macbookSilver", "metalDark", "screen", "metalDark"
NEED = ["Object_68", "Object_42", "Object_36", "Object_32", "Object_84", "Object_90", "Object_103", "Object_131", "Object_129", "Object_123"]

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC)
src = {o.name: o for o in bpy.context.scene.objects if o.type == "MESH"}
missing = set(NEED) - set(src)
if missing: raise SystemExit(f"asl faylda yo'q: {sorted(missing)} (boshqa fayl?)")
PTS = {n: [src[n].matrix_world @ v.co for v in src[n].data.vertices] for n in NEED}

def bbox(vs):
    return [Vector((min(v[i] for v in vs) for i in range(3))), Vector((max(v[i] for v in vs) for i in range(3)))]

def corner_radius(vs):
    """Yumaloq to'rtburchak: eng chekka (y max) tomondagi to'g'ri qism uzunligidan radius."""
    ymax = max(v.y for v in vs); top = [v.x for v in vs if v.y > ymax - 0.01]
    return ((max(v.x for v in vs) - min(v.x for v in vs)) - (max(top) - min(top))) / 2

def rrect(x0, x1, y0, y1, r):
    """Yumaloq burchakli to'rtburchak konturi (soat strelkasiga qarshi)."""
    out = []
    for cx, cy, a0 in ((x1 - r, y0 + r, -90), (x1 - r, y1 - r, 0), (x0 + r, y1 - r, 90), (x0 + r, y0 + r, 180)):
        for i in range(SEG + 1):
            a = math.radians(a0 + 90 * i / SEG)
            out.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    return out

MATS = {}
def mat(slot):
    if slot not in MATS: MATS[slot] = bpy.data.materials.get(slot) or bpy.data.materials.new(slot)
    return MATS[slot]

PARTS = []
def part(name, verts, faces, slots, face_mat=None, M=None, hint=None):
    """hint — ochiq yuzalar normali shu yo'nalishga qaraydi (asl tizimda; yopiq plitalarda recalc yetarli)."""
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(M @ Vector(v)) if M else v for v in verts], [], faces)
    for s in slots: me.materials.append(mat(s))
    if face_mat:
        for p, m in zip(me.polygons, face_mat): p.material_index = m
    bm = bmesh.new(); bm.from_mesh(me)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if hint is not None:
        h = (M.to_3x3() @ Vector(hint)) if M else Vector(hint)
        bmesh.ops.reverse_faces(bm, faces=[f for f in bm.faces if f.normal.dot(h) < 0])
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bm.to_mesh(me); bm.free(); me.update()
    o = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(o)
    PARTS.append(o)
    return o

def slab(name, contour, z0, z1, slots, top=0, bottom=0, side=0, M=None):
    """contour (x, y) bo'yicha z0..z1 qalinlikdagi plita; top/bottom/side — slots indeksi."""
    n = len(contour)
    verts = [(x, y, z0) for x, y in contour] + [(x, y, z1) for x, y in contour]
    faces = [tuple(range(n))[::-1], tuple(range(n, 2 * n))] + [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)]
    return part(name, verts, faces, slots, [bottom, top] + [side] * n, M)

def quad(name, x0, x1, y0, y1, z, slot, M=None, hint=(0, 0, 1)):
    return part(name, [(x0, y0, z), (x1, y0, z), (x1, y1, z), (x0, y1, z)], [(0, 1, 2, 3)], [slot], None, M, hint)

# Korpus (asl birlik — sm; foydalanuvchi tomoni −Y)
deck_lo, deck_hi = bbox(PTS["Object_68"])
base_z0 = bbox(PTS["Object_42"])[0].z
rb = corner_radius(PTS["Object_68"])
slab("base", rrect(deck_lo.x, deck_hi.x, deck_lo.y, deck_hi.y, rb), base_z0, deck_hi.z, [BODY])
top = deck_hi.z
w_lo, w_hi = bbox(PTS["Object_36"])
quad("well", w_lo.x, w_hi.x, w_lo.y, w_hi.y, top + EPS / 2, WELL)

# Tugmalar: bo'laklar XY bo'yicha ustma-ust tushganlari bitta tugma
km = src["Object_84"].data.copy(); km.transform(src["Object_84"].matrix_world)
bm = bmesh.new(); bm.from_mesh(km)
seen, boxes = set(), []
for v0 in bm.verts:
    if v0.index in seen: continue
    stack, part_pts = [v0], []
    seen.add(v0.index)
    while stack:
        v = stack.pop(); part_pts.append(v.co.copy())
        for e in v.link_edges:
            w = e.other_vert(v)
            if w.index not in seen: seen.add(w.index); stack.append(w)
    lo, hi = bbox(part_pts)
    boxes.append([lo.x, hi.x, lo.y, hi.y])
bm.free()
merged = True
while merged:
    merged = False
    for i in range(len(boxes)):
        for j in range(i + 1, len(boxes)):
            a, b = boxes[i], boxes[j]
            if a[0] < b[1] and b[0] < a[1] and a[2] < b[3] and b[2] < a[3]:
                boxes[i] = [min(a[0], b[0]), max(a[1], b[1]), min(a[2], b[2]), max(a[3], b[3])]
                del boxes[j]; merged = True; break
        if merged: break
boxes = sorted(b for b in boxes if b[1] - b[0] > MIN_KEY and b[3] - b[2] > MIN_KEY)
kv, kf = [], []
for x0, x1, y0, y1 in boxes:
    n = len(kv); kv += [(x0, y0, top + EPS), (x1, y0, top + EPS), (x1, y1, top + EPS), (x0, y1, top + EPS)]; kf.append((n, n + 1, n + 2, n + 3))
part("keys", kv, kf, [KEYS_SLOT], hint=(0, 0, 1))
print(f"KEYS {len(boxes)} tugma")

# Touchpad: ramka (TRIM) + yuzasi (korpus rangi)
t_lo, t_hi = bbox(PTS["Object_32"])
quad("touchpad", t_lo.x, t_hi.x, t_lo.y, t_hi.y, top + EPS / 2, BODY)
X0, X1, Y0, Y1, f, z = t_lo.x, t_hi.x, t_lo.y, t_hi.y, FRAME, top + EPS / 2
part("touchpadFrame", [(X0 - f, Y0 - f, z), (X1 + f, Y0 - f, z), (X1 + f, Y1 + f, z), (X0 - f, Y1 + f, z), (X0, Y0, z), (X1, Y0, z), (X1, Y1, z), (X0, Y1, z)],
     [(0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)], [TRIM], hint=(0, 0, 1))

# Qopqoq: displey normali bo'yicha tik holatga keltirib o'lchanadi (old yuzasi −Y), plita quriladi va qaytariladi
o = src["Object_123"]
nrm = Vector()
for p in o.data.polygons: nrm += (o.matrix_world.to_3x3() @ p.normal) * p.area
nrm.normalize()
if nrm.y > 0: nrm = -nrm
tilt = math.atan2(nrm.z, -nrm.y)                       # displey tepasi orqaga (vertikaldan), rad
R = Matrix.Rotation(tilt, 4, "X")                      # qopqoqni tik qiladi
Ri = R.inverted()
lid = [R @ v for n in ("Object_103", "Object_131", "Object_129", "Object_123") for v in PTS[n]]
l_lo, l_hi = bbox(lid)
d_lo, d_hi = bbox([R @ v for v in PTS["Object_123"]])
rl = corner_radius([Vector((v.x, v.z, 0)) for v in [R @ v for v in PTS["Object_103"]]])
# tik qopqoq tizimi: x — eni, y — qalinlik (old −Y), z — balandlik. Plita XZ konturi bo'yicha Y yo'nalishida: (x, z) → (x, y, z)
cont = rrect(l_lo.x, l_hi.x, l_lo.z, l_hi.z, rl)
SW = Matrix(((1, 0, 0, 0), (0, 0, 1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))   # (x, y, z) ↔ (x, z, y)
slab("lid", cont, l_lo.y, l_hi.y, [BODY, "metalDark"], top=0, bottom=1, side=0, M=Ri @ SW)
fy = l_lo.y - EPS / 2                                  # displey ramkadan biroz oldinda
quad("display", d_lo.x, d_hi.x, d_lo.z, d_hi.z, fy, "screen", Ri @ SW, hint=(0, 0, -1))
quad("notch", -NOTCH[0] / 2, NOTCH[0] / 2, d_hi.z - NOTCH[1], d_hi.z, fy - EPS / 2, "metalDark", Ri @ SW, hint=(0, 0, -1))

# Sharnir: Object_90 o'lchamidagi elliptik silindr (x o'qi bo'ylab)
h_lo, h_hi = bbox(PTS["Object_90"])
cy, cz, ry_, rz_ = (h_lo.y + h_hi.y) / 2, (h_lo.z + h_hi.z) / 2, (h_hi.y - h_lo.y) / 2, (h_hi.z - h_lo.z) / 2
ring = [(cy + ry_ * math.cos(2 * math.pi * i / 12), cz + rz_ * math.sin(2 * math.pi * i / 12)) for i in range(12)]
slab("hinge", ring, h_lo.x, h_hi.x, [TRIM], M=Matrix(((0, 0, 1, 0), (1, 0, 0, 0), (0, 1, 0, 0), (0, 0, 0, 1))))

for o in list(src.values()):
    bpy.data.objects.remove(o, do_unlink=True)
for o in [o for o in bpy.context.scene.objects if o.type != "MESH"]:
    bpy.data.objects.remove(o, do_unlink=True)

# Metr va orientatsiya: eni korpus bo'yicha; asl foydalanuvchi tomoni −Y → +Y (Z atrofida 180°)
k = WIDTH / (deck_hi.x - deck_lo.x)
M = Matrix.Rotation(math.pi, 4, "Z") @ Matrix.Scale(k, 4)
for o in PARTS:
    o.data.transform(M); o.data.update()
bpy.ops.object.select_all(action="DESELECT")
for o in PARTS: o.select_set(True)
bpy.context.view_layer.objects.active = PARTS[0]
bpy.ops.object.shade_smooth_by_angle(angle=math.radians(35))   # yumaloq burchak yon yuzalari silliq, tekisliklar keskin

def tris(me): return sum(len(p.vertices) - 2 for p in me.polygons)
for o in PARTS: print(f"PART {o.name:14s} {tris(o.data)}")
total = sum(tris(o.data) for o in PARTS)
print(f"TOTAL {total} tilt {math.degrees(tilt):.2f}")
if total > 1500: raise SystemExit(f"uchburchak ko'p: {total} > 1500")

# LEAD_LAPTOP o'lchovlari (three: x, y — tepa, z = −Blender y; pivot x/z bbox markazi, y — eng past nuqta)
allv = [v.co for o in PARTS for v in o.data.vertices]
cx = (min(v.x for v in allv) + max(v.x for v in allv)) / 2
cyy = (min(v.y for v in allv) + max(v.y for v in allv)) / 2
z0 = min(v.z for v in allv)
T = lambda v: (v.x - cx, v.z - z0, -(v.y - cyy))
by = {o.name: o for o in PARTS}
def bb3(name):
    vs = [T(v.co) for v in by[name].data.vertices]
    return [round(min(p[i] for p in vs), 4) for i in range(3)], [round(max(p[i] for p in vs), 4) for i in range(3)]
print("MEASURE size", [round(max(v.x for v in allv) - min(v.x for v in allv), 4), round(max(v.z for v in allv) - z0, 4), round(max(v.y for v in allv) - min(v.y for v in allv), 4)])
for n in ("keys", "well", "touchpad", "display", "lid"):
    print("MEASURE", n, *bb3(n))
# tugma qatorlari (old tomondan): har qator markazi z va tugmalar soni — home row (ASDF) LEAD_LAPTOP.keys.z uchun
rows = {}
for f in by["keys"].data.polygons:
    zc = round(T(by["keys"].matrix_world @ f.center)[2], 3)
    key = next((r for r in rows if abs(r - zc) < 0.006), zc); rows.setdefault(key, []).append(zc)
print("MEASURE rows", [(round(sum(v) / len(v), 4), len(v) // 2) for _, v in sorted(rows.items())])

os.makedirs(OUT, exist_ok=True)
path = os.path.join(OUT, "laptop.obj")
bpy.ops.wm.obj_export(filepath=path, export_selected_objects=True, export_materials=True, apply_modifiers=True,
                      export_normals=True, export_uv=False, export_triangulated_mesh=True, forward_axis="NEGATIVE_Z", up_axis="Y",
                      export_object_groups=False, export_material_groups=False)
print("OK", path)
