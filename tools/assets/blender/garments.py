# Ofis kiyimlari generatori (Blender headless, TA-2). UBC (Quaternius, CC0) tanasiga moslab protsedurali yasaydi:
# blazer (lacan + etak), xudi (kapyushon halqasi + bog'ich + rezinka), ko'ylak yoqasi, krossovka.
# Kiyim — tana kesimlarining qavariq qobig'i (anatomiya silliqlanadi) + qo'shimcha; vaznlar tanadan ko'chiriladi.
# Natija: bitta GLB, har kiyim alohida skinlangan mesh (node nomi = kiyim id), COLOR_0: r asosiy, g aksent, b oq detal.
#   blender -b --python garments.py -- <ubc body.glb> <out.glb> <male|female>
import bpy, bmesh, sys, math
from mathutils import Vector, geometry

SRC, OUT, GENDER = sys.argv[sys.argv.index("--") + 1:][:3]
F = GENDER == "female"

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC)
ARM = [o for o in bpy.data.objects if o.type == "ARMATURE"][0]
BODY = max([o for o in bpy.data.objects if o.type == "MESH" and o.parent == ARM], key=lambda o: len(o.data.vertices))
for o in list(bpy.data.objects):
    if o not in (ARM, BODY): bpy.data.objects.remove(o, do_unlink=True)

def bone(n, tail=False):
    b = ARM.data.bones[n]
    return ARM.matrix_world @ (b.tail_local if tail else b.head_local)

GN = [g.name for g in BODY.vertex_groups]
PTS = []  # (world pos, dominant bone)
for v in BODY.data.vertices:
    g = max(v.groups, key=lambda g: g.weight) if v.groups else None
    PTS.append((BODY.matrix_world @ v.co, GN[g.group] if g else ""))

# --- belgilar (rest poza, Z yuqori, old tomon -Y, xarakterning chapi +X)
Z_NB = bone("neck_01").z + 0.012                       # bo'yin asosi
CROTCH = min(p.z for p, b in PTS if b == "pelvis" and abs(p.x) < 0.03)
Z_WAIST = bone("spine_01").z
SH_X = bone("upperarm_l").x
# etak balandligi (chotdan) — kamar to'qasi etak ostida qolsin
HEM_UP = {"top_hoodie": 0.08 if F else 0.05, "top_long": 0.088 if F else 0.075}   # ayolda chot oldida etak tirqishga kirmasin
NECK_HW = max(abs(p.x) for p, b in PTS if b == "neck_01" and abs(p.z - Z_NB) < 0.03)
TRUNK = {"pelvis", "spine_01", "spine_02", "spine_03", "clavicle_l", "clavicle_r"}

def front_dir(t):  # t=0 old (-Y), +X tomonga ortadi
    return Vector((math.sin(t), -math.cos(t)))

def hull_r(pts2d, c, thetas, dirf=front_dir):
    """2D qavariq qobiq; markaz c dan har yo'nalishda chegaragacha masofa."""
    if len(pts2d) < 3: return None
    idx = geometry.convex_hull_2d(pts2d)
    poly = [Vector(pts2d[i]) for i in idx]
    out = []
    for t in thetas:
        d = dirf(t); best = 0.0
        for i in range(len(poly)):
            a, b = poly[i], poly[(i + 1) % len(poly)]
            e = b - a; den = d.x * (-e.y) - d.y * (-e.x)
            if abs(den) < 1e-12: continue
            w = a - c
            tt = (w.x * (-e.y) - w.y * (-e.x)) / den
            s = (d.x * w.y - d.y * w.x) / den
            if tt > 0 and -1e-6 <= s <= 1 + 1e-6: best = max(best, tt)
        out.append(best)
    return out

def smooth_rows(M, it=2, wrap=True):
    for _ in range(it):
        n = len(M[0])
        M = [[(r[(j - 1) % n if wrap else max(j - 1, 0)] + 2 * r[j] + r[(j + 1) % n if wrap else min(j + 1, n - 1)]) / 4 for j in range(n)] for r in M]
    return M

def smooth_cols(M, it=2):
    for _ in range(it):
        M = [M[0]] + [[(M[i - 1][j] + 2 * M[i][j] + M[i + 1][j]) / 4 for j in range(len(M[0]))] for i in range(1, len(M) - 1)] + [M[-1]]
    return M

def keep_peaks(raw, sm, tol=0.004):
    return [[max(b, a - tol) for a, b in zip(ra, rs)] for ra, rs in zip(raw, sm)]

FINE = [2 * math.pi * k / 96 for k in range(96)]

def sample(rfine, t):
    u = (t % (2 * math.pi)) / (2 * math.pi) * 96; i = int(u) % 96; f = u - int(u)
    return rfine[i] * (1 - f) + rfine[(i + 1) % 96] * f

class Builder:
    def __init__(s): s.v, s.f, s.col, s.coll, s.wok = [], [], [], [], []   # col: yuz uchun (r,g,b); coll: vertex to'qnashuv vazni
    def add_grid(s, rings, closed=False, colf=None, coll=lambda i: 1.0, wok=1.0):
        """rings: [[Vector..]] bir xil uzunlikda; i — halqa, j — ustun."""
        base = len(s.v); n = len(rings[0])
        for i, r in enumerate(rings): s.v.extend(r); s.coll.extend([coll(i)] * len(r)); s.wok.extend([wok] * len(r))
        for i in range(len(rings) - 1):
            for j in range(n if closed else n - 1):
                j2 = (j + 1) % n
                s.f.append((base + i * n + j, base + i * n + j2, base + (i + 1) * n + j2, base + (i + 1) * n + j))
                s.col.append(colf(i, j) if colf else (1, 0, 0))
        return base
    def add_fan(s, ring_idx, tip, col=(1, 0, 0), flip=False):
        t = len(s.v); s.v.append(tip); s.coll.append(1.0); s.wok.append(1.0); n = len(ring_idx)
        for j in range(n):
            a, b = ring_idx[j], ring_idx[(j + 1) % n]
            s.f.append((a, b, t) if not flip else (b, a, t)); s.col.append(col)
    def obj(s, name, rim=0.0, merge=1e-5, pre=None, gap=0.008):
        while len(s.coll) < len(s.v): s.coll.append(1.0)
        while len(s.wok) < len(s.v): s.wok.append(1.0)
        me = bpy.data.meshes.new(name); me.from_pydata([tuple(p) for p in s.v], [], s.f); me.update()
        o = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(o)
        cg = o.vertex_groups.new(name="_coll")
        for i, w in enumerate(s.coll):
            if w > 0: cg.add([i], w, "REPLACE")
        wg = o.vertex_groups.new(name="_wok")   # yelka shrinkwrap'i faqat shu vertexlarga (yeng boshi tanaga tortilmaydi)
        for i, w in enumerate(s.wok):
            if w > 0: wg.add([i], w, "REPLACE")
        ca = me.color_attributes.new("Color", "BYTE_COLOR", "CORNER")
        for poly, c in zip(me.polygons, s.col):
            for li in poly.loop_indices: ca.data[li].color = (c[0], c[1], c[2], 1.0)
        bm = bmesh.new(); bm.from_mesh(me)
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=merge)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.to_mesh(me); bm.free()
        for p in me.polygons: p.use_smooth = True
        if pre: pre(o)
        if gap:  # to'qnashuv: tana ichiga yoki unga gap'dan yaqin kirgan vertexlar tashqariga suriladi
            m = o.modifiers.new("col", "SHRINKWRAP"); m.target = BODY; m.wrap_method = "NEAREST_SURFACEPOINT"
            m.wrap_mode = "OUTSIDE"; m.offset = gap; m.vertex_group = "_coll"
            bpy.context.view_layer.objects.active = o; bpy.ops.object.modifier_apply(modifier="col")
        o.vertex_groups.remove(o.vertex_groups["_coll"]); o.vertex_groups.remove(o.vertex_groups["_wok"])
        if rim:
            m = o.modifiers.new("rim", "SOLIDIFY"); m.thickness = rim; m.offset = -1; m.use_rim = True; m.use_rim_only = True
            m.use_even_offset = False   # keskin qaytarmada (yoqa bandi) "even" tikan hosil qiladi
            bpy.context.view_layer.objects.active = o; bpy.ops.object.modifier_apply(modifier="rim")
        return o

# ---------------- tanaga (torso) halqalar
def torso_rings(zs, offset, gap=lambda z: 0.0, N=28, extra=lambda z, t: 0.0, force_neck=False, thigh_up=0.04):
    """Har z uchun kesim: zs past→yuqori. Ochiq yoy θe..2π-θe (old tomonda yoriq), N+1 ustun."""
    R, C = [], []
    for z in zs:
        bones = TRUNK | ({"thigh_l", "thigh_r"} if z < CROTCH + thigh_up else set())   # blazer: son yuqorisi ham (son bo'rtig'i etakdan chiqmasin)
        if force_neck or z > Z_NB - 0.035:   # bo'yin teshigi: faqat bo'yin atrofi (aks holda yelkaga yotgan keng "qopqoq" chiqadi)
            pts = [(p.x, p.y) for p, b in PTS if abs(p.z - z) < 0.015 and b in ("neck_01", "spine_03", "clavicle_l", "clavicle_r") and abs(p.x) < NECK_HW + 0.012]
        else:
            pts = [(p.x, p.y) for p, b in PTS if abs(p.z - z) < 0.018 and (b in bones or (b.startswith("upperarm") and abs(p.x) < SH_X - 0.01 and z > Z_NB - 0.16))]
        hidx = geometry.convex_hull_2d(pts); poly = [Vector(pts[i]) for i in hidx]
        c = sum(poly, Vector((0, 0))) / len(poly)
        C.append(c); R.append(hull_r(pts, c, FINE))
    R = keep_peaks(R, smooth_cols(smooth_rows(R, 2), 2))
    C = [C[0]] + [(C[i - 1] + 2 * C[i] + C[i + 1]) / 4 for i in range(1, len(C) - 1)] + [C[-1]]
    rings = []
    for z, c, rf in zip(zs, C, R):
        w = gap(z)
        r0 = sample(rf, 0) + offset
        te = math.asin(min(0.95, w / r0)) if w > 0 else 0.0
        ring = []
        for k in range(N + 1):
            u = k / N; u = u - 0.55 * math.sin(2 * math.pi * u) / (2 * math.pi)   # old tomonda zichroq ustunlar
            t = te + (2 * math.pi - 2 * te) * u
            r = sample(rf, t) + offset + extra(z, t)
            d = front_dir(t); ring.append(Vector((c.x + d.x * r, c.y + d.y * r, z)))
        rings.append(ring)
    return rings

def front_w(p, c, power=4):
    t = math.atan2(p.x - c.x, -(p.y - c.y)); return math.cos(t / 2) ** power

def dip_ring(ring, dip):
    c = sum(ring, Vector()) / len(ring)
    return [p - Vector((0, 0, dip * front_w(p, c))) for p in ring]

def facing(b, top, z, gap=lambda z: 0.0, N=26, dip=0.0, depth=0.016):
    """Ichki qaytarma (yoqa bandi): yoqa chetidan tana sirtigacha — bo'yin atrofida tirqish/tishli chet ko'rinmaydi."""
    zi = min(z - depth, Z_NB - 0.02)
    inner = torso_rings([zi, zi + 0.004], 0.0015, gap, N, force_neck=True)[0]
    inner = [Vector((q.x, q.y, p.z - depth)) for p, q in zip(top, inner)]
    if len(inner) != len(top): return
    b.add_grid([top, inner], colf=lambda i, j: (0, 1, 0), coll=lambda i: 0.0, wok=0.0)

# ---------------- yeng (qo'l o'qi bo'ylab)
def arm_axis(side):
    a, e, w = bone(f"upperarm_{side}"), bone(f"lowerarm_{side}"), bone(f"hand_{side}")
    return a, e, w

def sleeve_rings(side, offset, n_side=12, start_in=0.05, end_out=0.0, cuff=None, taper=0.0, end_x=None, flare=0.0):
    a, e, w = arm_axis(side)
    d = (w - a).normalized()
    p0, p1 = a - d * start_in, w + d * end_out
    if end_x is not None: p1 = p0 + d * ((end_x - abs(p0.x)) / abs(d.x))
    L = (p1 - p0).length
    ts = [0, .06, .14, .24, .34, .44, .52, .60, .70, .80, .90, 1.0]
    up = Vector((0, 0, 1)); u = (up - d * up.dot(d)).normalized(); v = d.cross(u)
    bones = {f"upperarm_{side}", f"lowerarm_{side}", f"clavicle_{side}"}
    thetas = [2 * math.pi * k / 96 for k in range(96)]
    dirf = lambda t: Vector((math.cos(t), math.sin(t)))
    R = []
    for t in ts:
        p = p0 + d * (L * t)
        pts = [((q - p).dot(u), (q - p).dot(v)) for q, b in PTS if b in bones and abs((q - p).dot(d)) < 0.02]
        if len(pts) < 8:  # yelka ichida yoki bilak oxiri — qo'shnidan olinadi
            R.append(None); continue
        R.append(hull_r(pts, Vector((0, 0)), thetas, dirf))
    for i in range(len(R)):
        if R[i] is None: R[i] = next(R[j] for j in sorted(range(len(R)), key=lambda j: abs(j - i)) if R[j] is not None)
    R = keep_peaks(R, smooth_cols(smooth_rows(R, 2), 1))
    rings = []
    for i, t in enumerate(ts):
        p = p0 + d * (L * t); ring = []
        for k in range(n_side):
            th = 2 * math.pi * k / n_side
            r = sample(R[i], th) + offset - taper * t + flare * max(0.0, (t - 0.6) / 0.4)
            if i < 2: r *= 0.8           # yeng boshi torso ichida qoladi (yelkada tikan chiqmasin)
            ring.append(p + (u * math.cos(th) + v * math.sin(th)) * r)
        rings.append(ring)
    return rings, (p1, d, u, v)

# ---------------- yelka: yuqori qism tana sirtiga (offset bilan) yopishtiriladi — qiya yelka, to'rtburchak emas
def wrap_top(o, offset, z0=None, z1=None):
    z0 = Z_NB - 0.19 if z0 is None else z0; z1 = Z_NB - 0.08 if z1 is None else z1
    g = o.vertex_groups.new(name="_wrap"); wi = o.vertex_groups["_wok"].index
    for vx in o.data.vertices:
        p = o.matrix_world @ vx.co
        if abs(p.x) > SH_X + 0.03: continue
        if not any(gg.group == wi and gg.weight > 0 for gg in vx.groups): continue
        t = min(1.0, max(0.0, (p.z - z0) / (z1 - z0)))
        if t > 0: g.add([vx.index], t * t * (3 - 2 * t), "REPLACE")
    m = o.modifiers.new("sw", "SHRINKWRAP"); m.target = BODY; m.wrap_method = "NEAREST_SURFACEPOINT"
    m.wrap_mode = "OUTSIDE_SURFACE"; m.offset = offset; m.vertex_group = "_wrap"
    sm = o.modifiers.new("sm", "SMOOTH"); sm.factor = 0.5; sm.iterations = 4; sm.vertex_group = "_wrap"
    m2 = o.modifiers.new("sw2", "SHRINKWRAP"); m2.target = BODY; m2.wrap_method = "NEAREST_SURFACEPOINT"
    m2.wrap_mode = "OUTSIDE_SURFACE"; m2.offset = offset; m2.vertex_group = "_wrap"
    bpy.context.view_layer.objects.active = o
    for n in ("sw", "sm", "sw2"): bpy.ops.object.modifier_apply(modifier=n)
    o.vertex_groups.remove(o.vertex_groups["_wrap"])

# ---------------- vaznlar
def skin(o, override=None, smooth_region=None):
    o.parent = ARM
    for g in GN: o.vertex_groups.new(name=g)
    dt = o.modifiers.new("dt", "DATA_TRANSFER"); dt.object = BODY
    dt.use_vert_data = True; dt.data_types_verts = {"VGROUP_WEIGHTS"}; dt.vert_mapping = "POLYINTERP_NEAREST"
    dt.layers_vgroup_select_src = "ALL"; dt.layers_vgroup_select_dst = "NAME"
    bpy.context.view_layer.objects.active = o; o.select_set(True)
    bpy.ops.object.modifier_apply(modifier="dt")
    if override:
        for vx in o.data.vertices:
            ws = override(o.matrix_world @ vx.co)
            if ws is None: continue
            for g in o.vertex_groups: g.remove([vx.index])
            for n, wt in ws.items(): o.vertex_groups[n].add([vx.index], wt, "REPLACE")
    if smooth_region:
        bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.select_all(action="DESELECT"); bpy.ops.object.mode_set(mode="OBJECT")
        for vx in o.data.vertices: vx.select = smooth_region(o.matrix_world @ vx.co)
        bpy.ops.object.mode_set(mode="WEIGHT_PAINT"); o.data.use_paint_mask_vertex = True
        bpy.ops.object.vertex_group_smooth(group_select_mode="ALL", factor=0.6, repeat=6)
        bpy.ops.object.mode_set(mode="OBJECT"); o.data.use_paint_mask_vertex = False
    bpy.ops.object.vertex_group_limit_total(group_select_mode="ALL", limit=4)
    bpy.ops.object.vertex_group_normalize_all(lock_active=False)
    md = o.modifiers.new("arm", "ARMATURE"); md.object = ARM
    o.select_set(False)

def material(o, name):
    m = bpy.data.materials.new(name); m.use_nodes = True; m.use_backface_culling = False
    m.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = 0.85
    o.data.materials.append(m)

made = []

# ================= BLAZER
def blazer():
    hem = CROTCH - (0.03 if F else 0.06)
    zs = [hem, hem + 0.04, CROTCH - 0.02, CROTCH + 0.03, CROTCH + 0.08, Z_WAIST - 0.03, Z_WAIST + 0.03, Z_WAIST + 0.09,
          Z_WAIST + 0.16, Z_WAIST + 0.23, Z_WAIST + 0.30, Z_NB - 0.14, Z_NB - 0.09, Z_NB - 0.05, Z_NB - 0.02, Z_NB]
    zs = sorted(set(round(z, 4) for z in zs))
    zb, zt = Z_WAIST + 0.01, Z_NB
    wtop = 0.07 if F else 0.085
    def gap(z):
        if z >= zb: return wtop * ((z - zb) / (zt - zb)) ** 0.85
        return 0.055 * ((zb - z) / (zb - hem)) ** 1.3
    def extra(z, t):  # etak biroz kengayadi, yelkada yostiqcha
        e = (0.05 if F else 0.03) * min(1.0, max(0.0, (CROTCH + (0.13 if F else 0.07) - z) / (0.16 if F else 0.12)))
        zb_ = 0.97 if F else 1.0                          # kamar ustida bo'shliq (kamar blazerdan chiqmasin)
        e = max(e, 0.012 * max(0.0, 1 - abs(z - (zb_ - 0.015)) / 0.07))
        return e
    rings = torso_rings(zs, 0.016, gap, N=26, extra=extra, thigh_up=0.13)
    # lacan: yoriq chetidagi 2 ustun tashqariga, yuqori qismida
    N = len(rings[0]) - 1
    lap_rows = [i for i, z in enumerate(zs) if z >= zb]
    for i in lap_rows:
        c = sum(rings[i], Vector()) / len(rings[i]); c.z = rings[i][0].z
        for j, push in ((0, 0.010), (1, 0.006), (N, 0.010), (N - 1, 0.006)):
            p = rings[i][j]; r = Vector((p.x - c.x, p.y - c.y, 0)).normalized(); rings[i][j] = p + r * push
    # orqa yoqa: yuqori halqa orqada ko'tariladi
    top = rings[-1]
    for j, p in enumerate(top):
        t = j / N; back = math.sin(math.pi * t) ** 2
        top[j] = Vector((p.x, p.y, p.z + 0.03 * back))
    def colf(i, j):
        if i in lap_rows and (j == 0 or j == N - 1): return (0, 1, 0)  # lacan qopqog'i (tor chiziq)
        return (1, 0, 0)
    b = Builder(); b.add_grid(rings, colf=colf)
    facing(b, rings[-1], zs[-1], gap, N=26)
    # yenglar + ko'ylak manjeti
    for side in ("l", "r"):
        sr, (p1, d, u, v) = sleeve_rings(side, 0.014, start_in=0.06, end_out=-0.012)
        b.add_grid(sr, closed=True, coll=lambda i: 0.0 if i < 2 else 1.0, wok=0.0)
        last = sr[-1]; cen = sum(last, Vector()) / len(last)
        cuff1 = [cen + (p - cen) * 0.88 + d * 0.004 for p in last]
        cuff2 = [cen + (p - cen) * 0.86 + d * 0.016 for p in last]
        b.add_grid([cuff1, cuff2], closed=True, colf=lambda i, j: (0, 0, 1))
    o = b.obj("top_blazer", rim=0.006, pre=lambda o: wrap_top(o, 0.016))
    cy = bone("pelvis").y
    def skirt(p):   # etak: orqa/yon — pelvis, old pastki qismi o'tirganda son bilan birga ko'tariladi
        if p.z > CROTCH + 0.04: return None
        depth = min(1.0, (CROTCH + 0.04 - p.z) / 0.08)
        front = max(0.0, min(1.0, (cy - p.y) / 0.12 + 0.3))
        if front > 0.35: return None          # old/yon: tanadan ko'chgan vaznlar (son bilan birga, shim kabi)
        side = "thigh_l" if p.x > 0 else "thigh_r"
        return {"pelvis": 1.0 - 0.5 * depth, side: 0.5 * depth}   # orqa: yarmi pelvis (orqa yoriq cho'zilmaydi)
    skin(o, override=skirt)
    material(o, "garment"); made.append(o)

# ================= XUDI
def hoodie():
    hem = CROTCH + HEM_UP["top_hoodie"]
    zs = [hem, hem + 0.05, Z_WAIST - 0.03, Z_WAIST + 0.04, Z_WAIST + 0.12, Z_WAIST + 0.20, Z_WAIST + 0.28,
          Z_NB - 0.14, Z_NB - 0.09, Z_NB - 0.05, Z_NB - 0.025]
    zs = sorted(set(round(z, 4) for z in zs))
    def extra(z, t):  # bo'sh-bo'sh, pastki rezinka tor
        return 0.008 if z < hem + 0.01 else 0.012 * (1 - abs(math.cos(t)) * 0.3)   # etak kamar/to'qa ustidan o'tadi
    rings = torso_rings(zs, 0.020, N=28, extra=extra)
    for r in rings: r[-1] = r[0]
    b = Builder(); b.add_grid(rings, colf=lambda i, j: (0, 1, 0) if i == 0 else (1, 0, 0))
    facing(b, rings[-1], zs[-1], N=28, depth=0.02)
    for side in ("l", "r"):
        sr, (p1, d, u, v) = sleeve_rings(side, 0.020, start_in=0.06, end_out=-0.005)
        last = sr[-1]; cen = sum(last, Vector()) / len(last)
        sr[-1] = [cen + (p - cen) * 0.82 for p in last]                    # rezinka manjet
        n = len(sr)
        b.add_grid(sr, closed=True, colf=lambda i, j, n=n: (0, 1, 0) if i >= n - 2 else (1, 0, 0), coll=lambda i: 0.0 if i < 2 else 1.0, wok=0.0)
    o = b.obj("top_hoodie", rim=0.007, pre=lambda o: wrap_top(o, 0.022))
    skin(o)
    material(o, "garment"); made.append(o)
    # kapyushon: bo'yin atrofida yotgan qalin halqa (orqada katta), oldida ikki bog'ich
    zr = Z_NB - 0.015
    pts = [(p.x, p.y) for p, bn in PTS if abs(p.z - zr) < 0.02 and bn in ("neck_01", "spine_03", "clavicle_l", "clavicle_r")]
    cy = sum(q[1] for q in pts) / len(pts)
    rx = max(abs(q[0]) for q in pts if q[0] * q[0] < 0.016) + 0.035
    ry_b = max(q[1] - cy for q in pts) + 0.03; ry_f = max(cy - q[1] for q in pts) + 0.02
    hb = Builder(); segs = 18; nside = 10; path = []
    for k in range(segs + 1):
        phi = -math.radians(150) + math.radians(300) * k / segs      # 0 = orqa; oldida uchlari yaqinlashib V hosil qiladi
        back = math.cos(min(abs(phi), math.radians(118)) * 0.75) ** 2
        front = max(0.0, (abs(phi) - math.radians(110)) / math.radians(40))
        y = cy + (ry_b if abs(phi) < math.pi / 2 else ry_f) * math.cos(phi)
        x = rx * math.sin(phi) * (1.0 + 0.15 * back)
        z = zr + 0.012 - 0.045 * back - 0.035 * front
        path.append((Vector((x, y, z)), back))
    rings = []
    for k, (p, back) in enumerate(path):
        q = path[min(k + 1, segs)][0] - path[max(k - 1, 0)][0]; tng = q.normalized()
        out = Vector((p.x, p.y - cy, 0)).normalized(); upv = tng.cross(out).normalized()
        if upv.z < 0: upv = -upv
        out = upv.cross(tng).normalized()
        if out.dot(Vector((p.x, p.y - cy, 0))) < 0: out = -out
        k_s = 0.78 if F else 1.0
        a_out = (0.022 + 0.030 * back) * k_s; a_up = (0.020 + 0.040 * back) * k_s
        ring = []
        for s in range(nside):
            th = 2 * math.pi * s / nside
            ring.append(p + out * (math.cos(th) * a_out + 0.012) + upv * (math.sin(th) * a_up))
        rings.append(ring)
    base = hb.add_grid(rings, closed=True)
    hb.add_fan([base + s for s in range(nside)], path[0][0] + Vector((0, 0, 0)), flip=True)
    hb.add_fan([base + segs * nside + s for s in range(nside)], path[-1][0])
    for sx in (-1, 1):  # bog'ichlar
        top = Vector((sx * 0.035, cy - ry_f + 0.005, zr - 0.01)); bot = top + Vector((sx * 0.004, -0.012, -0.17))
        rr = []
        for t in (0, 0.5, 1):
            c = top.lerp(bot, t); rr.append([c + Vector((math.cos(a) * 0.0045, math.sin(a) * 0.0045, 0)) for a in (0, 2.1, 4.2)])
        bb = hb.add_grid(rr, closed=True, colf=lambda i, j: (0, 0, 1))
        hb.add_fan([bb + 6 + s for s in range(3)], bot + Vector((0, 0, -0.012)), col=(0, 0, 1))
    h = hb.obj("hood_hoodie")
    skin(h, override=lambda p: {"spine_03": 1.0})
    material(h, "garment"); made.append(h)

# ================= KO'YLAK YOQASI
def collar():
    """Ko'ylak yoqasi (oldi ochiq): orqada bo'yinga yopishgan past band (1.0–1.2 sm) + qayrilma; old uchlari orasida ~4 sm
    bo'shliq, uchlar pastga va yonga ~3 sm tushadi. Silliq to'r, bo'yinni oldidan o'ramaydi."""
    N = 22
    hb = 0.010 if F else 0.012
    z0, z1 = Z_NB - 0.010, Z_NB - 0.010 + hb
    gap = lambda z: 0.020                          # old tomonda yarim kenglik (uchlar orasi ~4 sm)
    band = torso_rings([z0, z1], 0.0045, gap, N, force_neck=True)
    endw_of = lambda j: max(0.0, 1 - min(j / N, 1 - j / N) / 0.25) ** 1.5      # 1 — old uchlarida
    band = [[p - Vector((0, 0, 0.016 * endw_of(j))) for j, p in enumerate(r)] for r in band]   # oldi ko'krakka pasayadi
    o_c = sum(band[1], Vector()) / len(band[1])
    fall = []
    rows = 4
    for k in range(rows):
        v = (k + 1) / rows; row = []
        for j, p in enumerate(band[1]):
            endw = endw_of(j)
            out = Vector((p.x - o_c.x, p.y - o_c.y, 0)).normalized()
            L = 0.014 + 0.018 * endw                                          # orqada qisqa, uchlarda ~3 sm
            q = p + out * (0.005 + (0.006 + 0.008 * endw) * math.sin(v * math.pi / 2)) + Vector((0, 0, -L * v))
            if endw > 0:
                sx = 1.0 if p.x >= 0 else -1.0
                q += Vector((sx * 0.012 * endw * v, -0.006 * endw * v, 0))    # uchlar yonga va ko'krak ustiga
            row.append(q)
        fall.append(row)
    b = Builder()
    b.add_grid(band, colf=lambda i, j: (1, 0, 0), coll=lambda i: 0.0)
    b.add_grid([band[1]] + fall, colf=lambda i, j: (1, 0, 0))
    o = b.obj("collar_shirt", rim=0.003, gap=0.004)
    skin(o, override=lambda p: {"spine_03": 0.6, "neck_01": 0.4} if p.z > z1 - 0.004 else {"spine_03": 1.0})
    material(o, "garment"); made.append(o)

# ================= KROSSOVKA
def sneakers():
    """Oyoq kafti bo'ylab kesimlar; taglik — pastki halqa qismi (kaftning qiyaligiga ergashadi, ayolda tovon baland)."""
    b = Builder()
    for side in ("l", "r"):
        bones = {f"foot_{side}", f"ball_{side}"}
        fp = [p for p, bn in PTS if bn in bones]
        ymin, ymax = min(p.y for p in fp), max(p.y for p in fp)
        nY, nS = 11, 14
        ys = [ymax - (ymax - ymin) * (k / (nY - 1)) for k in range(nY)]
        ys[0] -= 0.004; ys[-1] += 0.004
        Rr, Cc, Zb = [], [], []
        dirf = lambda t: Vector((math.sin(t), math.cos(t)))   # (x, z): t=0 yuqori
        for y in ys:
            pts = [(p.x, p.z) for p in fp if abs(p.y - y) < 0.018 and p.z < 0.115]
            if len(pts) < 5: pts = [(p.x, p.z) for p in fp if abs(p.y - y) < 0.035 and p.z < 0.115]
            zb = min(q[1] for q in pts); Zb.append(zb)
            c = Vector((sum(q[0] for q in pts) / len(pts), (zb + max(q[1] for q in pts)) / 2)); Cc.append(c)
            Rr.append(hull_r(pts, c, FINE, dirf))
        Rr = keep_peaks(Rr, smooth_cols(smooth_rows(Rr, 2), 1))
        Zb = [Zb[0]] + [(Zb[i - 1] + 2 * Zb[i] + Zb[i + 1]) / 4 for i in range(1, nY - 1)] + [Zb[-1]]
        rings = []
        for k, (y, c, rf, zb) in enumerate(zip(ys, Cc, Rr, Zb)):
            ring = []
            for s_ in range(nS):
                t = 2 * math.pi * s_ / nS; d = dirf(t)
                r = sample(rf, t) + 0.009
                z = max(zb - 0.017, c.y + d.y * r)
                x = c.x + d.x * r
                if z < zb + 0.004: x = c.x + d.x * (r + 0.006)        # taglik biroz chiqib turadi
                ring.append(Vector((x, y, z)))
            rings.append(ring)
        calf = bone(f"calf_{side}", tail=True)
        base = len(b.v); n = nS
        for r in rings: b.v.extend(r); b.coll.extend([1.0] * len(r))
        for i in range(nY - 1):
            for j in range(nS):
                j2 = (j + 1) % nS
                qv = [rings[i][j], rings[i][j2], rings[i + 1][j2], rings[i + 1][j]]
                cen = sum(qv, Vector()) / 4
                if cen.z > 0.072 and Vector((cen.x - calf.x, cen.y - calf.y)).length < 0.055: continue   # to'piq teshigi
                b.f.append((base + i * n + j, base + i * n + j2, base + (i + 1) * n + j2, base + (i + 1) * n + j))
                b.col.append((0, 1, 0) if cen.z < (Zb[i] + Zb[i + 1]) / 2 + 0.004 else (1, 0, 0))
        b.add_fan([base + s_ for s_ in range(nS)], sum(rings[0], Vector()) / nS + Vector((0, 0.012, 0)), flip=True)
        b.add_fan([base + (nY - 1) * nS + s_ for s_ in range(nS)], sum(rings[-1], Vector()) / nS + Vector((0, -0.014, -0.004)))
    o = b.obj("shoes_sneaker", rim=0.004)
    skin(o)
    material(o, "garment"); made.append(o)

# ================= OLDI YOPIQ USTKI KIYIM (uzun yengli / futbolka)
ELBOW_X = abs(bone("lowerarm_l").x)
TEE_X = 0.29 if F else 0.34
def crew_top(name, sleeve_end_x=None, offset=0.010, hem_up=None):
    hem = CROTCH + HEM_UP["top_long"]
    zs = [hem, hem + 0.04, Z_WAIST - 0.03, Z_WAIST + 0.04, Z_WAIST + 0.12, Z_WAIST + 0.20, Z_WAIST + 0.28,
          Z_NB - 0.14, Z_NB - 0.09, Z_NB - 0.05, Z_NB - 0.03, Z_NB - 0.012]
    zs = sorted(set(round(z, 4) for z in zs))
    zbelt = 0.97 if F else 1.0     # etak kamar/to'qa ustidan bo'sh o'tadi
    rings = torso_rings(zs, offset, N=26, extra=lambda z, t: 0.012 if z < zbelt + 0.03 else (0.004 if z < Z_WAIST else 0.0))
    for r in rings: r[-1] = r[0]
    nz = len(rings)
    for i, dip in ((nz - 1, 0.035), (nz - 2, 0.02)):   # old tomonda yoqa pastroq (crew)
        rings[i] = dip_ring(rings[i], dip)
    b = Builder(); b.add_grid(rings, colf=lambda i, j: (0, 1, 0) if i == nz - 2 else (1, 0, 0))   # bo'yin rezinkasi
    facing(b, rings[-1], zs[-1], N=26)
    for side in ("l", "r"):
        if sleeve_end_x:
            sr, (p1, d, u, v) = sleeve_rings(side, offset + 0.004, start_in=0.06, end_x=sleeve_end_x, flare=0.008)
        else:
            sr, (p1, d, u, v) = sleeve_rings(side, offset, start_in=0.06, end_out=-0.008)
            last = sr[-1]; cen = sum(last, Vector()) / len(last); sr[-1] = [cen + (p - cen) * 0.9 for p in last]
        n = len(sr)
        b.add_grid(sr, closed=True, coll=lambda i: 0.0 if i < 2 else 1.0, wok=0.0,
                   colf=(lambda i, j, n=n: (0, 1, 0) if i >= n - 2 else (1, 0, 0)) if not sleeve_end_x else None)
    o = b.obj(name, rim=0.005, pre=lambda o: wrap_top(o, offset))
    skin(o); material(o, "garment"); made.append(o)

# ================= SHIM (kamar bilan)
Z_BELT = 0.97 if F else 1.0
ANKLE = 0.094 if F else 0.108
def pants():
    """Tana qobig'idan: bel..to'piq oralig'i, tekislikda bisect (toza chet), silliqlash, offset, to'qnashuv, dekimatsiya."""
    me = BODY.data.copy(); me.name = "pants"; o = bpy.data.objects.new("pants", me); bpy.context.scene.collection.objects.link(o)
    o.matrix_world = BODY.matrix_world.copy()
    bm = bmesh.new(); bm.from_mesh(me)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=2e-3)    # UV choklari — aks holda offset'da yoriq ochiladi
    for z, keep_below in ((Z_BELT, True), (ANKLE, False)):
        geom = bm.verts[:] + bm.edges[:] + bm.faces[:]
        bmesh.ops.bisect_plane(bm, geom=geom, plane_co=(0, 0, z), plane_no=(0, 0, 1), clear_outer=keep_below, clear_inner=not keep_below)
    # oyoq kafti/qo'llar (T-pozada qo'l bel ustida) — qolgan bo'laklar olib tashlanadi
    bm.verts.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if abs(v.co.x) > 0.32], context="VERTS")
    bm.to_mesh(me); bm.free()
    bpy.context.view_layer.objects.active = o
    # silliqlash faqat ichki vertexlarda (chegara — bisect chizig'i — joyida qoladi)
    bm = bmesh.new(); bm.from_mesh(me); inner = [v.index for v in bm.verts if not v.is_boundary]; bm.free()
    g = o.vertex_groups.new(name="_in"); g.add(inner, 1.0, "REPLACE")
    sm = o.modifiers.new("sm", "SMOOTH"); sm.factor = 0.6; sm.iterations = 6; sm.vertex_group = "_in"
    bpy.ops.object.modifier_apply(modifier="sm")
    # pastda pocha biroz kengayadi
    for v in me.vertices:
        p = o.matrix_world @ v.co
        if p.z < ANKLE + 0.12:
            side = 1 if p.x > 0 else -1; ax = bone("calf_l" if side > 0 else "calf_r", tail=True)
            r = Vector((p.x - ax.x, p.y - ax.y, 0)); k = 0.010 * (1 - (p.z - ANKLE) / 0.12)
            if r.length > 1e-6: v.co += o.matrix_world.inverted().to_3x3() @ (r.normalized() * k)
    dsp = o.modifiers.new("dsp", "DISPLACE"); dsp.strength = 0.011; dsp.mid_level = 0.0; dsp.direction = "NORMAL"
    bpy.ops.object.modifier_apply(modifier="dsp")
    dec = o.modifiers.new("dec", "DECIMATE"); me.calc_loop_triangles(); dec.ratio = min(1.0, 1000 / max(1, len(me.loop_triangles)))
    bpy.ops.object.modifier_apply(modifier="dec")
    col = o.modifiers.new("col", "SHRINKWRAP"); col.target = BODY; col.wrap_method = "NEAREST_SURFACEPOINT"; col.wrap_mode = "OUTSIDE"; col.offset = 0.008
    bpy.ops.object.modifier_apply(modifier="col")
    for g in list(o.vertex_groups): o.vertex_groups.remove(g)
    for m in list(me.materials): pass
    me.materials.clear()
    for a in [a.name for a in me.color_attributes]: me.color_attributes.remove(me.color_attributes[a])
    for a in [u.name for u in me.uv_layers]: me.uv_layers.remove(me.uv_layers[a])
    ca = me.color_attributes.new("Color", "BYTE_COLOR", "CORNER")
    for poly in me.polygons:
        zc = (o.matrix_world @ poly.center).z
        c = (1, 0, 0)
        for li in poly.loop_indices: ca.data[li].color = (c[0], c[1], c[2], 1.0)
        poly.use_smooth = True
    rim = o.modifiers.new("rim", "SOLIDIFY"); rim.thickness = 0.005; rim.offset = -1; rim.use_rim = True; rim.use_rim_only = True
    bpy.ops.object.modifier_apply(modifier="rim")
    # kamar: alohida toza halqa (shim ustida), oldida to'qa
    zs = [Z_BELT - 0.036, Z_BELT - 0.018, Z_BELT + 0.002]
    rings = torso_rings(zs, 0.013, N=26)
    for r in rings: r[-1] = r[0]
    bb = Builder(); bb.add_grid(rings, colf=lambda i, j: (0, 1, 0))
    c = rings[1][0]; f = Vector((0, -1, 0)) * 0.0015
    q = [c + Vector((-0.02, 0, -0.016)) + f, c + Vector((0.02, 0, -0.016)) + f, c + Vector((0.02, 0, 0.016)) + f, c + Vector((-0.02, 0, 0.016)) + f]
    # to'qa olib tashlandi (2026-12-04): ustki kiyim etagi ostidan oltin to'rtburchak bo'lib chiqib turardi
    # kamar alohida node: ustki kiyim (xudi/sviter/futbolka) ostida runtime yashiradi — etak ostidan tishli qora chiziq ko'rinmasin
    belt = bb.obj("belt", rim=0.004, gap=0.0)
    skin(o); material(o, "garment"); made.append(o)
    skin(belt, override=lambda p: {"pelvis": 0.7, "spine_01": 0.3}); material(belt, "garment"); made.append(belt)

for fn in (blazer, hoodie, collar, sneakers, lambda: crew_top("top_long"), lambda: crew_top("top_tee", sleeve_end_x=TEE_X), pants):
    fn()

# LOD1: ~45% dekimatsiya (vaznlar interpolyatsiya qilinadi)
for o in list(made):
    l = o.copy(); l.data = o.data.copy(); l.name = o.name + "_lod1"; l.data.name = l.name
    bpy.context.scene.collection.objects.link(l)
    bpy.context.view_layer.objects.active = l
    l.modifiers.remove(l.modifiers["arm"])
    d = l.modifiers.new("dec", "DECIMATE"); d.ratio = 0.45
    bpy.ops.object.modifier_apply(modifier="dec")
    bpy.ops.object.vertex_group_limit_total(group_select_mode="ALL", limit=4)
    bpy.ops.object.vertex_group_normalize_all(lock_active=False)
    md = l.modifiers.new("arm", "ARMATURE"); md.object = ARM
    made.append(l)

bpy.ops.object.select_all(action="DESELECT")
BODY.hide_set(False)
bpy.data.objects.remove(BODY, do_unlink=True)
ARM.select_set(True)
for o in made: o.select_set(True)
for o in made:
    me = o.data; me.calc_loop_triangles(); print("GARMENT", o.name, "tris", len(me.loop_triangles), "verts", len(me.vertices))
bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", use_selection=True, export_animations=False, export_skins=True,
                          export_vertex_color="ACTIVE", export_yup=True, export_materials="EXPORT", export_texcoords=False)
# belgilar (bind poza, glTF: y yuqori, old +z) — runtime cull chegaralari uchun
import json
HEM = {"top_blazer": CROTCH - (0.03 if F else 0.06), "top_hoodie": CROTCH + HEM_UP["top_hoodie"], "top_long": CROTCH + HEM_UP["top_long"], "top_tee": CROTCH + HEM_UP["top_long"]}
json.dump({"neckY": round(Z_NB, 4), "neckCullY": round(Z_NB - 0.05, 4), "neckHalfW": round(NECK_HW + 0.02, 4), "crotchY": round(CROTCH, 4), "waistY": round(Z_WAIST, 4), "beltY": Z_BELT, "ankleY": ANKLE,
           "teeSleeveX": TEE_X, "hemY": {k: round(v, 4) for k, v in HEM.items()},
           "tris": {o.name: len(o.data.loop_triangles) for o in made}}, open(OUT[:-4] + ".json", "w"), indent=1)
print("WROTE", OUT)
