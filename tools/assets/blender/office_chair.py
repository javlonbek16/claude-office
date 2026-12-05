# blender -b --factory-startup --disable-autoexec --python tools/assets/blender/office_chair.py -- <out_dir>
# Ofis stuli (barcha xodimlar, team-lead ham): claude-office o'zi yasagan model, CC0. Uslub ilhomi — baland 3 bo'lakli
# yumshoq suyanchiqli rahbar stuli (nusxa emas: referens mesh ishlatilmagan, geometriya shu skriptda protsedural).
# Kontrakt (Kenney chairDesk bilan bir xil, o'tirish kalibrlashi o'zgarmasin): 1 birlik = 1 m, pivot — model kelib chiqishi
# (furniture.json "_pivot": "origin": x/z markazlashtirilmaydi, y = 0 — pol), old tomon −Z, o'rindiq tepasi y = 0.458 (sahna
# masshtabi k bilan kichraytiradi), suyanchiq old yuzasi (bel, markaz) z ≥ 0.19, qo'ltiq quvuri ichki yuzasi |x| ≥ 0.29
# (Kenney qo'ltig'i 0.264 — tirsak/bilak to'qnashmasin). Material nomi = palitra sloti (furniture.json palette), faqat
# mavjud slotlar: fabric (mato), aluminium (asos, qo'ltiq, ustun), graphite (g'ildirak, mexanizm) → yangi draw call yo'q.
# Koordinatalar three.js tizimida yoziladi (x, y — tepaga, z — orqaga), Blender'ga T() bilan o'tadi; OBJ eksport
# (forward −Z, up Y) uni yana three tizimiga qaytaradi.
import bpy, bmesh, sys, os, math

args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
OUT = args[0] if args else "/tmp/chairs"
SEAT = 0.458

def T(x, y, z):
    return (x, -z, y)

def clear():
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    for m in list(bpy.data.meshes):
        bpy.data.meshes.remove(m)

MATS = {}
def mat(slot):
    if slot not in MATS:
        MATS[slot] = bpy.data.materials.get(slot) or bpy.data.materials.new(slot)
    return MATS[slot]

def obj_from_bm(bm, name, slot, smooth=0.0, bevel=None):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    o = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(o)
    me.materials.append(mat(slot))
    if bevel:
        w, seg = bevel
        m = o.modifiers.new("bevel", "BEVEL")
        m.width = w; m.segments = seg; m.limit_method = "ANGLE"; m.angle_limit = math.radians(35)
        m.harden_normals = False
    if smooth:
        for p in me.polygons:
            p.use_smooth = True
        m = o.modifiers.new("smooth", "SMOOTH_BY_ANGLE") if hasattr(bpy.types, "SmoothByAngleModifier") else None
        try:
            bpy.context.view_layer.objects.active = o
            o.select_set(True)
            bpy.ops.object.shade_smooth_by_angle(angle=smooth)
            o.select_set(False)
        except Exception:
            pass
    return o

def superellipse(a, b, n, t):
    c, s = math.cos(t), math.sin(t)
    return (a * math.copysign(abs(c) ** (2 / n), c), b * math.copysign(abs(s) ** (2 / n), s))

def disc_slab(name, slot, a, b, n, thick, place, rings=3, segs=32, bevel=(0.012, 2), smooth=0.9, crown=0.0):
    """Superellips plastina: lokal (u, v) tekislikda yarim o'qlar a, b, daraja n; qalinlik thick (w 0..thick).
    place(u, v, w) → three (x, y, z). crown — tepa yuzaning markazdagi bo'rtishi (yostiq)."""
    bm = bmesh.new()
    layers = []
    for w0, top in ((0.0, False), (thick, True)):
        center = bm.verts.new(T(*place(0, 0, w0 + (crown if top else 0))))
        ringv = []
        nr = rings if top else 1          # tagi tekis — bitta halqa (uchburchak tejash)
        for k in range(1, nr + 1):
            r = k / nr
            row = []
            for j in range(segs):
                u, v = superellipse(a * r, b * r, n, 2 * math.pi * j / segs)
                cw = crown * (1 - r * r) if top else 0
                row.append(bm.verts.new(T(*place(u, v, w0 + cw))))
            ringv.append(row)
        layers.append((center, ringv, top))
    for center, ringv, top in layers:
        r0 = ringv[0]
        for j in range(segs):
            f = (center, r0[j], r0[(j + 1) % segs])
            bm.faces.new(f if top else f[::-1])
        for k in range(1, len(ringv)):
            A, B = ringv[k - 1], ringv[k]
            for j in range(segs):
                q = (A[j], B[j], B[(j + 1) % segs], A[(j + 1) % segs])
                bm.faces.new(q if top else q[::-1])
    bot, topr = layers[0][1][-1], layers[1][1][-1]
    for j in range(segs):
        bm.faces.new((bot[j], bot[(j + 1) % segs], topr[(j + 1) % segs], topr[j]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return obj_from_bm(bm, name, slot, smooth=smooth, bevel=bevel)

def box(name, slot, pts8, bevel=None, smooth=0.0):
    """8 burchak (three): pastki 4 (soat strelkasiga qarshi), keyin tepadagi 4."""
    bm = bmesh.new()
    v = [bm.verts.new(T(*p)) for p in pts8]
    for f in ((0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)):
        bm.faces.new([v[i] for i in f])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return obj_from_bm(bm, name, slot, smooth=smooth, bevel=bevel)

def cyl(name, slot, r0, r1, y0, y1, segs=12, x=0.0, z=0.0, axis="y", smooth=0.7):
    bm = bmesh.new()
    def P(rr, yy, t):
        c, s = rr * math.cos(t), rr * math.sin(t)
        if axis == "y":
            return T(x + c, yy, z + s)
        return T(x + yy, c + 0.0, z + s) if axis == "x" else None
    bot = [bm.verts.new(P(r0, y0, 2 * math.pi * j / segs)) for j in range(segs)]
    top = [bm.verts.new(P(r1, y1, 2 * math.pi * j / segs)) for j in range(segs)]
    bm.faces.new(bot[::-1]); bm.faces.new(top)
    for j in range(segs):
        bm.faces.new((bot[j], bot[(j + 1) % segs], top[(j + 1) % segs], top[j]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return obj_from_bm(bm, name, slot, smooth=smooth)

def caster_wheel(name, slot, x, z, ang, r=0.026, w=0.022):
    """G'ildirak: o'qi nurga perpendikulyar (ang — nur yo'nalishi), markazi y = r."""
    bm = bmesh.new()
    segs = 8
    ax = (math.cos(ang), math.sin(ang))   # nur yo'nalishi (x, z) — g'ildirak shu tomonga dumalaydi
    side = (-ax[1], ax[0])                # o'q
    rings = []
    for s in (-w / 2, w / 2):
        row = []
        for j in range(segs):
            t = 2 * math.pi * j / segs
            d, h = r * math.cos(t), r * math.sin(t)
            row.append(bm.verts.new(T(x + ax[0] * d + side[0] * s, r + h, z + ax[1] * d + side[1] * s)))
        rings.append(row)
    bm.faces.new(rings[0][::-1]); bm.faces.new(rings[1])
    for j in range(segs):
        bm.faces.new((rings[0][j], rings[0][(j + 1) % segs], rings[1][(j + 1) % segs], rings[1][j]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return obj_from_bm(bm, name, slot, smooth=0.8)

def star_base(prefix, slot, wheel_slot, n=5, R=0.29, hub_y=0.075, ang0=-math.pi / 2):
    """N nurli oyoq: markaziy gupchak, ingichkalashgan nurlar, uchida g'ildirak. ang0 = −π/2 → bitta nur oldinga (−Z)."""
    parts = [cyl(prefix + "_hub", slot, 0.045, 0.04, hub_y - 0.03, hub_y + 0.02, segs=12)]
    for i in range(n):
        a = ang0 + 2 * math.pi * i / n
        c, s = math.cos(a), math.sin(a)
        px, pz = -s, c
        def at(d, half, y):
            return (c * d + px * half, y, s * d + pz * half)
        r0, r1 = 0.03, R - 0.012
        y0b, y0t, y1b, y1t = hub_y - 0.03, hub_y + 0.015, 0.058, 0.078
        pts = [at(r0, -0.024, y0b), at(r1, -0.015, y1b), at(r1, 0.015, y1b), at(r0, 0.024, y0b),
               at(r0, -0.024, y0t), at(r1, -0.015, y1t), at(r1, 0.015, y1t), at(r0, 0.024, y0t)]
        parts.append(box(f"{prefix}_arm{i}", slot, pts, smooth=0.6))
        parts.append(caster_wheel(f"{prefix}_w{i}", wheel_slot, c * (R - 0.01), s * (R - 0.01), a))
        # (g'ildirak tirgagi chizilmaydi — kadrda ko'rinmaydi, ~100 tri tejaladi)
    return parts

def lift(prefix, slot_tube, slot_sleeve, y0=0.07, y1=0.38, top_slot="graphite", plate=(0.2, 0.2)):
    p = [cyl(prefix + "_sleeve", slot_sleeve, 0.03, 0.028, y0, 0.24, segs=12),
         cyl(prefix + "_tube", slot_tube, 0.019, 0.019, 0.24, y1, segs=10)]
    w, d = plate
    yb, yt = y1 - 0.005, y1 + 0.025
    p.append(box(prefix + "_mech", top_slot, [(-w / 2, yb, -d / 2), (w / 2, yb, -d / 2), (w / 2, yb, d / 2), (-w / 2, yb, d / 2),
                                              (-w / 2, yt, -d / 2), (w / 2, yt, -d / 2), (w / 2, yt, d / 2), (-w / 2, yt, d / 2)], bevel=(0.006, 1)))
    return p


def tube(name, slot, pts, r=0.011, sides=6, closed=True, fillet=0.03, fseg=2):
    """Quvur: three nuqtalar ro'yxati bo'ylab (burchaklar fillet radiusida yumaloqlanadi), kesim — sides burchakli."""
    P = [tuple(p) for p in pts]
    n = len(P)
    path = []
    def sub(a, b): return tuple(a[i] - b[i] for i in range(3))
    def add(a, b): return tuple(a[i] + b[i] for i in range(3))
    def mul(a, k): return tuple(a[i] * k for i in range(3))
    def norm(a):
        l = math.sqrt(sum(c * c for c in a)) or 1.0
        return mul(a, 1 / l)
    rng = range(n) if closed else range(1, n - 1)
    if not closed:
        path.append(P[0])
    for i in rng:
        p0, p1, p2 = P[i - 1], P[i], P[(i + 1) % n]
        d0, d1 = norm(sub(p1, p0)), norm(sub(p2, p1))
        a, b = sub(p1, mul(d0, fillet)), add(p1, mul(d1, fillet))
        for k in range(fseg + 1):            # kvadratik Bezier: a → p1 → b
            t = k / fseg
            q = add(add(mul(a, (1 - t) ** 2), mul(p1, 2 * t * (1 - t))), mul(b, t * t))
            path.append(q)
    if not closed:
        path.append(P[-1])
    m = len(path)
    bm = bmesh.new()
    rings = []
    for i in range(m):
        prv, nxt = path[i - 1] if (closed or i > 0) else path[i], path[(i + 1) % m] if (closed or i < m - 1) else path[i]
        tng = norm(sub(nxt, prv))
        ref = (1.0, 0.0, 0.0) if abs(tng[0]) < 0.9 else (0.0, 1.0, 0.0)
        # ref × tng → u, tng × u → v (kesim tekisligi)
        u = norm((ref[1] * tng[2] - ref[2] * tng[1], ref[2] * tng[0] - ref[0] * tng[2], ref[0] * tng[1] - ref[1] * tng[0]))
        v = (tng[1] * u[2] - tng[2] * u[1], tng[2] * u[0] - tng[0] * u[2], tng[0] * u[1] - tng[1] * u[0])
        row = []
        for j in range(sides):
            t = 2 * math.pi * (j + 0.5) / sides
            row.append(bm.verts.new(T(*add(path[i], add(mul(u, r * math.cos(t)), mul(v, r * math.sin(t)))))))
        rings.append(row)
    last = m if closed else m - 1
    for i in range(last):
        A, B = rings[i], rings[(i + 1) % m]
        for j in range(sides):
            bm.faces.new((A[j], A[(j + 1) % sides], B[(j + 1) % sides], B[j]))
    if not closed:
        bm.faces.new(rings[0][::-1]); bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return obj_from_bm(bm, name, slot, smooth=1.0)

# ---------------------------------------------------------------- ofis stuli
FAB, MET, DARK = "fabric", "aluminium", "graphite"
REC = math.radians(8)             # suyanchiq orqaga qiyaligi (vertikaldan)
BACK_Y0, BACK_Z0 = 0.50, 0.195    # suyanchiq old yuzasi (markaz) y = BACK_Y0 da z = BACK_Z0
CUSH_T, CROWN, WRAP = 0.055, 0.018, 0.45   # yostiq qalinligi, old bo'rtig'i, gorizontal egilish (yonlari oldinga)

def back_point(u, v, w):
    """Suyanchiq lokal: u — eni (x), v — qiya o'q bo'ylab balandlik (BACK_Y0 dan), w — old normal bo'ylab (oldinga +).
    Old tekislik (yostiq bo'rtig'i cho'qqisi): (0, BACK_Y0, BACK_Z0) dan, o'q (0, cos, sin) — tepasi orqaga; yonlari WRAP·u² oldinda."""
    c, s = math.cos(REC), math.sin(REC)
    return (u, BACK_Y0 + v * c + w * s, BACK_Z0 + v * s - w * c - WRAP * u * u)

def chair():
    star_base("base", MET, DARK, R=0.30)
    lift("lift", MET, MET, y1=0.352, top_slot=DARK, plate=(0.22, 0.24))
    # o'rindiq: yumshoq yostiq (tepasi aniq SEAT), qalin, burchaklari yumaloq; ostida yupqa qobiq
    zc, a, b = -0.055, 0.252, 0.245
    sa, sb, y0, y1 = a - 0.03, b - 0.03, 0.372, 0.392
    box("seatShell", DARK, [(-sa, y0, zc - sb), (sa, y0, zc - sb), (sa, y0, zc + sb), (-sa, y0, zc + sb),
                            (-sa, y1, zc - sb), (sa, y1, zc - sb), (sa, y1, zc + sb), (-sa, y1, zc + sb)])
    disc_slab("seat", FAB, a, b, 3.6, 0.062, lambda u, v, w: (u, SEAT - 0.062 - 0.016 + w, zc - v), rings=2, segs=24,
              bevel=(0.018, 1), crown=0.016)
    # suyanchiq: uch bo'lak qavariq yostiq (pastdan tepaga biroz kengayadi), bo'laklar orasida chuqur egat
    parts = ((0.000, 0.235, 0.205), (0.240, 0.235, 0.218), (0.480, 0.250, 0.226))   # (v0, balandlik, yarim eni)
    for i, (v0, h, hw) in enumerate(parts):
        vm = v0 + h / 2
        disc_slab(f"back{i}", FAB, hw, h / 2 - 0.002, 5.0, CUSH_T,
                  lambda u, v, w, vm=vm: back_point(u, vm + v, w - CUSH_T - CROWN), rings=3, segs=20, bevel=None, smooth=1.2, crown=CROWN)
    # suyanchiq orqa paneli (yostiqlarni ushlab turadi; kamera ko'p stulni orqadan ko'radi)
    H = parts[-1][0] + parts[-1][1]
    disc_slab("backPanel", FAB, 0.20, H / 2 - 0.01, 4.0, 0.016,
              lambda u, v, w: back_point(u * 1.0, H / 2 + v, -CUSH_T - CROWN - 0.016 + w), rings=1, segs=20, bevel=None, smooth=0.8)
    # suyanchiq kronshteyni: o'rindiq ostidan suyanchiq orqasiga (grafit)
    pts = [(0.06, 0.37), (0.20, 0.375), (0.285, 0.47), (0.30, 0.62)]
    for i in range(len(pts) - 1):
        (z0, ya), (z1, yb) = pts[i], pts[i + 1]
        hw = 0.03
        box(f"bracket{i}", DARK, [(-hw, ya, z0), (hw, ya, z0), (hw, ya, z0 + 0.018), (-hw, ya, z0 + 0.018),
                                  (-hw, yb, z1), (hw, yb, z1), (hw, yb, z1 + 0.018), (-hw, yb, z1 + 0.018)], smooth=0.6)
    # qo'ltiqlar: yupqa metall halqa (yon tekislikda yopiq trapetsiya), o'rindiq yon chetiga mahkamlangan
    X = 0.30
    for sgn, nm in ((1, "L"), (-1, "R")):
        x = sgn * X
        loop = [(x, 0.405, 0.11), (x, 0.640, 0.075), (x, 0.640, -0.175), (x, 0.430, -0.215), (x, 0.405, -0.13)]
        tube(f"arm{nm}", MET, loop, r=0.0105, sides=6, closed=True, fillet=0.03, fseg=1)

os.makedirs(OUT, exist_ok=True)
clear()
chair()
bpy.ops.object.select_all(action="SELECT")
path = os.path.join(OUT, "chairOffice.obj")
bpy.ops.wm.obj_export(filepath=path, export_selected_objects=True, export_materials=True, apply_modifiers=True,
                      export_normals=True, export_uv=False, export_triangulated_mesh=True, forward_axis="NEGATIVE_Z", up_axis="Y",
                      export_object_groups=False, export_material_groups=False)
dg = bpy.context.evaluated_depsgraph_get()
tris = 0
for o in bpy.data.objects:
    me = o.evaluated_get(dg).to_mesh()
    tris += sum(len(p.vertices) - 2 for p in me.polygons)
print(f"[chair] {path} objects={len(bpy.data.objects)} tris={tris}")
for o in bpy.data.objects:
    me = o.evaluated_get(dg).to_mesh()
    print("[chair]  ", o.name, sum(len(p.vertices) - 2 for p in me.polygons))
