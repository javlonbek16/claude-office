# Soch turmaklari generatori (Blender headless, TA-2). UBC (Quaternius, CC0) boshiga moslab protsedurali yasaydi.
# Usul: bosh markazidan sferik to'r (azimut α × qutb burchagi β), har yo'nalishda bosh sirtigacha ray-cast + qalinlik T(α, v).
# Soch chizig'i β_max(α) — turmakka xos; uzun turmaklarda chegara qatoridan pastga osilgan "parda"; qo'shimchalar:
# dumcha (ponytail), tepa tugun (bun), jingalak bo'rtiqlar. Hammasi Head suyagiga qattiq bog'langan (uzun pardaning pasti
# spine_03 bilan aralash). 30 px da ko'rinishi uchun hajm (siluet) asosiy; mayda tola izlari geometriya + COLOR_0.g da.
# COLOR_0: r asosiy soch, g tola izi (0 = chuqurcha, runtime qoraytiradi), b aksessuar (rezinka).
#   blender -b --python hair.py -- <ubc body.glb> <out.glb> <male|female>
import bpy, bmesh, sys, math
from mathutils import Vector
from mathutils.bvhtree import BVHTree

SRC, OUT, GENDER = sys.argv[sys.argv.index("--") + 1:][:3]
F = GENDER == "female"

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC)
ARM = [o for o in bpy.data.objects if o.type == "ARMATURE"][0]
BODY = max([o for o in bpy.data.objects if o.type == "MESH" and o.parent == ARM], key=lambda o: len(o.data.vertices))
for o in list(bpy.data.objects):
    if o not in (ARM, BODY): bpy.data.objects.remove(o, do_unlink=True)
DG = bpy.context.evaluated_depsgraph_get()
BVH = BVHTree.FromObject(BODY, DG)
GN = [g.name for g in BODY.vertex_groups]

def bone(n, tail=False):
    b = ARM.data.bones[n]
    return ARM.matrix_world @ (b.tail_local if tail else b.head_local)

HEADV = []
for v in BODY.data.vertices:
    g = max(v.groups, key=lambda g: g.weight) if v.groups else None
    if g and GN[g.group] == "Head": HEADV.append(BODY.matrix_world @ v.co)
HZ = bone("Head").z
top = max(p.z for p in HEADV)
hv = [p for p in HEADV if p.z > HZ + 0.02]
C = Vector(((min(p.x for p in hv) + max(p.x for p in hv)) / 2, (min(p.y for p in hv) + max(p.y for p in hv)) / 2, HZ + 0.6 * (top - HZ)))
Z_NB = bone("neck_01").z + 0.012
JAW = HZ - (0.03 if F else 0.035)

def d_of(a, b):  # α=0 old (-Y), +X tomonga; β=0 tepa
    return Vector((math.sin(b) * math.sin(a), -math.sin(b) * math.cos(a), math.cos(b)))

def surf(a, b):
    """Bosh sirti (tashqaridan ichkariga ray)."""
    d = d_of(a, b)
    hit = BVH.ray_cast(C + d * 0.35, -d)
    return (hit[0] if hit[0] is not None else C + d * 0.09), d

def wrapa(a):  # -π..π
    return (a + math.pi) % (2 * math.pi) - math.pi

def bump(a, b, s=1.0):
    return (math.sin(5 * a + 1.3) * math.sin(6 * b + 0.4) + 0.6 * math.sin(11 * a + 0.7) * math.sin(9 * b + 2.1)
            + 0.4 * math.sin(17 * a) * math.sin(13 * b + 1.0)) / 2.0 * s

def hairline(front, temple, side, back):
    """β_max(α) gradusda: old, chakka (±45°), yon (±90°), orqa."""
    pts = [(0, front), (45, temple), (90, side), (135, (side + back) / 2), (180, back)]
    def f(a):
        x = abs(math.degrees(wrapa(a)))
        for (x0, y0), (x1, y1) in zip(pts, pts[1:]):
            if x <= x1:
                t = (x - x0) / (x1 - x0); t = t * t * (3 - 2 * t)
                return math.radians(y0 + (y1 - y0) * t)
        return math.radians(back)
    return f

class B:
    def __init__(s): s.v, s.f, s.c, s.w = [], [], [], []   # c: vertex rang (r,g,b); w: vertex vazni {bone: w}
    def add(s, p, c=(1, 1, 0), w=None): s.v.append(p); s.c.append(c); s.w.append(w or {"Head": 1.0}); return len(s.v) - 1

def build_cap(b, style, M, R):
    """Qopqoq: qutb nuqtasi + R qator × M ustun. Qaytaradi: oxirgi qator indekslari (soch chizig'i)."""
    bmax = style["hairline"]
    T = style["T"]
    a_s = [2 * math.pi * k / M for k in range(M)]
    rows = []
    for j in range(1, R + 1):
        v = j / R; row = []
        for a in a_s:
            be = bmax(a) * v
            p, d = surf(a, be)
            t, g = T(a, v, be)
            # soch chizig'ida qalinlik kamayadi (shlyapa "chekkasi" bo'lmasin); parda ulanadigan ustunlarda emas
            ao = math.radians(style["curtain"]["open"]) if "curtain" in style else 9
            if abs(wrapa(a)) < ao:
                e = min(1.0, max(0.0, (v - style.get("taper_from", 0.72)) / (1 - style.get("taper_from", 0.72))))
                t *= 1.0 - style.get("taper", 0.7) * e * e * (3 - 2 * e)
            q = p + d * t
            if "shape" in style: q = style["shape"](q, a, v)
            row.append(b.add(q, (1, g, 0)))
        rows.append(row)
    tp, d = surf(0, 0); t, g = T(0, 0, 0)
    pole = b.add(tp + d * t, (1, g, 0))
    for k in range(M):
        b.f.append((pole, rows[0][k], rows[0][(k + 1) % M]))
    for j in range(R - 1):
        for k in range(M):
            k2 = (k + 1) % M
            b.f.append((rows[j][k], rows[j + 1][k], rows[j + 1][k2], rows[j][k2]))
    return rows[-1], a_s

def build_curtain(b, edge, a_s, style):
    """Soch chizig'idan pastga osilgan parda (yuz oldi ochiq)."""
    cu = style["curtain"]; ao = math.radians(cu["open"]); n = cu.get("rows", 6)
    ks = [k for k, a in enumerate(a_s) if abs(wrapa(a)) >= ao]
    ks.sort(key=lambda k: (a_s[k] - ao) % (2 * math.pi))
    cols = []
    for k in ks:
        a = a_s[k]; top = Vector(b.v[edge[k]])
        out = Vector((top.x - C.x, top.y - C.y, 0)).normalized()
        zend = cu["z"](a)
        col = [edge[k]]
        for i in range(1, n + 1):
            t = i / n
            p = Vector((top.x, top.y, top.z + (zend - top.z) * t)) + out * (cu["flare"] * math.sin(t * math.pi * 0.6) + cu.get("wave", 0) * math.sin(t * 7 + a * 3))
            if i == n: p -= out * cu.get("curl", 0.0)
            g = 0.5 + 0.5 * math.cos(a * 24)
            wsp = cu.get("spine", 0.0) * t
            col.append(b.add(p, (1, g, 0), {"Head": 1.0 - wsp, "spine_03": wsp} if wsp > 0 else None))
        cols.append(col)
    for c0, c1 in zip(cols, cols[1:]):
        for i in range(n):
            b.f.append((c0[i], c0[i + 1], c1[i + 1], c1[i]))

def tube(b, path, radii, nside=10, col=(1, 1, 0), wf=None):
    rings = []
    for i, p in enumerate(path):
        tg = (path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)]).normalized()
        u = tg.cross(Vector((1, 0, 0)));  u = u if u.length > 1e-3 else tg.cross(Vector((0, 1, 0)))
        u.normalize(); v = tg.cross(u)
        rings.append([b.add(p + (u * math.cos(2 * math.pi * s / nside) + v * math.sin(2 * math.pi * s / nside)) * radii[i],
                            (col[0], 0.5 + 0.5 * math.cos(s * 2.0), col[2]), wf(i) if wf else None) for s in range(nside)])
    for r0, r1 in zip(rings, rings[1:]):
        for s in range(nside):
            s2 = (s + 1) % nside; b.f.append((r0[s], r1[s], r1[s2], r0[s2]))
    tip = b.add(path[-1] + (path[-1] - path[-2]).normalized() * radii[-1] * 0.8, col, wf(len(path) - 1) if wf else None)
    for s in range(nside): b.f.append((rings[-1][s], tip, rings[-1][(s + 1) % nside]))
    return rings

def bezier(p0, p1, p2, p3, n):
    out = []
    for i in range(n):
        t = i / (n - 1); m = 1 - t
        out.append(p0 * m ** 3 + p1 * 3 * m * m * t + p2 * 3 * m * t * t + p3 * t ** 3)
    return out

def groove(a, k=26, depth=0.004):
    g = 0.5 + 0.5 * math.cos(a * k)
    return depth * g, g

# ---------------- turmaklar
def T_short(base, top_extra=0.0, front_extra=0.0, k=26, gd=0.004, roll=0.0, side=0.0):
    def T(a, v, be):
        gz, g = groove(a, k, gd)
        fr = math.cos(wrapa(a) / 2) ** 6
        # roll: soch chizig'i bo'ylab hajmli chekka (peshona va chakka) — "suzish qalpog'i" bo'lmasin
        fa = max(0.0, 1 - abs(wrapa(a)) / math.radians(110))
        e = min(1.0, max(0.0, (v - 0.55) / 0.35))
        sd = abs(math.sin(a)) ** 2
        return base + top_extra * (1 - v) + front_extra * fr * (1 - v) ** 0.5 + gz * v + roll * fa * e * e * (3 - 2 * e) + side * sd * v, g
    return T

STYLES = {}

# erkak: old tomoni ko'tarilgan (quiff)
def quiff_shape(q, a, v):
    fr = math.cos(wrapa(a) / 2) ** 3
    return q + Vector((0, -0.008 * fr * (1 - v) ** 0.7, 0.006 * fr * (1 - v) ** 0.5))
STYLES["hair_quiff"] = dict(hairline=hairline(54, 70, 92, 120), T=T_short(0.013, 0.010, 0.020, roll=0.012, side=0.006), shape=quiff_shape, M=36, R=10, taper=0.15)

# kalta jingalak
def T_curly(base, amp, top_extra=0.0):
    def T(a, v, be):
        bb = bump(a, be, 1.0)
        return base + top_extra * (1 - v) ** 1.5 + amp * bb * min(1.0, v * 3), 0.5 + 0.5 * bb
    return T
STYLES["hair_curly_short"] = dict(hairline=hairline(50, 66, 92, 120), T=T_curly(0.030, 0.010, 0.012), M=40, R=11, taper=0.6)

# afro / katta jingalak (siluet)
STYLES["hair_afro"] = dict(hairline=hairline(48, 68, 104, 126), T=T_curly(0.058 if not F else 0.062, 0.014, 0.030), M=44, R=12, taper=0.35, taper_from=0.65)

# ayol: kare (bob) — peshonada chakka sochi, jag'gacha parda, uchlari ichkariga
STYLES["hair_bob"] = dict(hairline=hairline(74, 72, 82, 112), T=T_short(0.016, 0.010, 0.004, k=30, gd=0.004), M=36, R=10,
                          curtain=dict(open=52, z=lambda a: JAW + 0.005, flare=0.022, curl=0.012, rows=5))

# uzun to'lqinli
STYLES["hair_long"] = dict(hairline=hairline(56, 66, 82, 110), T=T_short(0.016, 0.010, 0.0, k=28), M=36, R=10,
                                curtain=dict(open=48, z=lambda a: Z_NB - (0.035 if abs(wrapa(a)) > 2.2 else 0.015), flare=0.035, wave=0.007,
                                             rows=7, spine=0.4))   # yelkagacha: kapyushon/yoqa bilan to'qnashmaydi

# dumcha (ponytail): silliq qopqoq + orqadan osilgan tutam + rezinka
STYLES["hair_ponytail"] = dict(hairline=hairline(50, 66, 90, 120), T=T_short(0.012, 0.006, 0.0, k=34, gd=0.003, roll=0.013, side=0.006), M=36, R=10, extra="ponytail", taper=0.12)

# tepa tugun (bun)
STYLES["hair_bun_top"] = dict(hairline=hairline(50, 66, 90, 120), T=T_short(0.012, 0.006, 0.0, k=34, gd=0.003, roll=0.013, side=0.006), M=36, R=10, extra="bun", taper=0.12)

def extras(b, style):
    e = style.get("extra")
    if e == "ponytail":
        a, be = math.pi, math.radians(62)
        p, d = surf(a, be); p0 = p + d * 0.010
        back = Vector((0, 1, 0)); down = Vector((0, 0, -1))
        path = bezier(p0, p0 + back * 0.06 + down * 0.01, p0 + back * 0.07 + down * 0.14, p0 + back * 0.035 + down * 0.27, 12)
        radii = [0.028, 0.026, 0.034, 0.036, 0.035, 0.033, 0.030, 0.026, 0.022, 0.017, 0.012, 0.007]
        wf = lambda i: {"Head": 1.0 - 0.4 * i / 11, "neck_01": 0.4 * i / 11}
        tube(b, path, radii, 10, wf=wf)
        tie = bezier(p0, p0 + back * 0.06 + down * 0.01, p0 + back * 0.07 + down * 0.14, p0 + back * 0.035 + down * 0.27, 12)
        tube(b, [tie[0] + (tie[1] - tie[0]) * 0.6, tie[1] + (tie[2] - tie[1]) * 0.15], [0.031, 0.031], 10, col=(0, 0, 1))
    elif e == "bun":
        a, be = math.pi, math.radians(38)
        p, d = surf(a, be); c = p + d * 0.045
        bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=14, v_segments=9, radius=1.0)
        base = len(b.v)
        for v in bm.verts:
            q = Vector((v.co.x * 0.048, v.co.y * 0.046, v.co.z * 0.040))
            q += Vector((v.co.x, v.co.y, v.co.z)) * 0.004 * math.sin(7 * math.atan2(v.co.y, v.co.x) + 3 * v.co.z)
            b.add(c + q, (1, 0.5 + 0.5 * math.sin(7 * math.atan2(v.co.y, v.co.x)), 0))
        for f in bm.faces: b.f.append(tuple(base + v.index for v in f.verts))
        bm.free()
        tube(b, [p + d * 0.004, p + d * 0.016], [0.026, 0.026], 10, col=(0, 0, 1))

def make(name, style):
    b = B()
    edge, a_s = build_cap(b, style, style["M"], style["R"])
    if "curtain" in style: build_curtain(b, edge, a_s, style)
    extras(b, style)
    me = bpy.data.meshes.new(name); me.from_pydata([tuple(p) for p in b.v], [], b.f); me.update()
    o = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(o)
    ca = me.color_attributes.new("Color", "BYTE_COLOR", "POINT")
    for i, c in enumerate(b.c): ca.data[i].color = (c[0], c[1], c[2], 1.0)
    for g in GN: o.vertex_groups.new(name=g)
    for i, w in enumerate(b.w):
        for n, x in w.items(): o.vertex_groups[n].add([i], x, "REPLACE")
    bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free()
    for p in me.polygons: p.use_smooth = True
    bpy.context.view_layer.objects.active = o
    col = o.modifiers.new("col", "SHRINKWRAP"); col.target = BODY; col.wrap_method = "NEAREST_SURFACEPOINT"; col.wrap_mode = "OUTSIDE"; col.offset = 0.004
    bpy.ops.object.modifier_apply(modifier="col")
    rim = o.modifiers.new("rim", "SOLIDIFY"); rim.thickness = 0.010; rim.offset = -1; rim.use_rim = True; rim.use_rim_only = True
    bpy.ops.object.modifier_apply(modifier="rim")
    o.parent = ARM
    md = o.modifiers.new("arm", "ARMATURE"); md.object = ARM
    m = bpy.data.materials.new("hair"); m.use_backface_culling = False; me.materials.append(m)
    return o

made = []
for name, st in STYLES.items():
    made.append(make(name, st))
for o in list(made):
    l = o.copy(); l.data = o.data.copy(); l.name = o.name + "_lod1"; l.data.name = l.name
    bpy.context.scene.collection.objects.link(l); bpy.context.view_layer.objects.active = l
    l.modifiers.remove(l.modifiers["arm"])
    d = l.modifiers.new("dec", "DECIMATE"); d.ratio = 0.45; bpy.ops.object.modifier_apply(modifier="dec")
    bpy.ops.object.vertex_group_limit_total(group_select_mode="ALL", limit=4)
    bpy.ops.object.vertex_group_normalize_all(lock_active=False)
    md = l.modifiers.new("arm", "ARMATURE"); md.object = ARM
    made.append(l)

bpy.ops.object.select_all(action="DESELECT")
bpy.data.objects.remove(BODY, do_unlink=True)
ARM.select_set(True)
for o in made: o.select_set(True)
import json
tris = {}
for o in made:
    o.data.calc_loop_triangles(); tris[o.name] = len(o.data.loop_triangles); print("HAIR", o.name, "tris", tris[o.name])
bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", use_selection=True, export_animations=False, export_skins=True,
                          export_vertex_color="ACTIVE", export_yup=True, export_materials="EXPORT", export_texcoords=False)
json.dump({"tris": tris, "styles": [n for n in STYLES]}, open(OUT[:-4] + ".json", "w"), indent=1)
print("WROTE", OUT)
