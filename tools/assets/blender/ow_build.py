# blender -b --disable-autoexec <office_worker.blend> --python tools/assets/blender/ow_build.py -- <out.glb> <armature> [--hair-smooth 3.5]
# Fab Office Worker → bitta atlas material (rang/normal 2048 WebP, ORM 256) + 2 mesh (bosh: morph'lar bilan; tana: morph'siz) = 2 draw call.
# Dekimatsiya obyektma-obyekt (bosh, tana/qo'l, soch kesilmaydi). TEXCOORD_1.x = qism id / 8 (rol rangini tint qilish uchun; gltfpack -kv). --tie-stripes: galstuk naqshi almashtiriladi, id 8.
import bpy, sys, numpy as np

args = sys.argv[sys.argv.index("--") + 1:]
OUT, ARM = args[0], args[1]
HAIR_SMOOTH = float(args[args.index("--hair-smooth") + 1]) if "--hair-smooth" in args else 0
TIE_STRIPES = "--tie-stripes" in args   # OW2 galstugidagi brend-monogramma (LV uslubi) → diagonal yo'l-yo'l, alohida qism id 8
TIE_ID = 8
MORPHS = args[args.index("--morphs") + 1] if "--morphs" in args else None    # ow_morphs_dump.py npz (morph'siz RPM boshi uchun)
STRIP_PREFIX = "--strip-prefix" in args
NEUTRAL = "--neutral" in args             # ko'ylak (id 1) va shim (id 2) teksturasi neytral kulrang — rol tinti har asosda bir xil tushsin
APPLY_XFORM = "--apply-xform" in args     # Mixamo FBX: armatura 0.01 masshtab + X 90° → transformlar qo'llanadi (suyaklar metrda, OW2 kabi)
NO_ANIM = "--no-anim" in args             # o'z klipi kerak emas yoki eski birlikda (OW3: sm) — eksport qilinmaydi   # "mixamorig:Hips" → "Hips" (OW2/RPM nomlari bilan bir xil)
# --lod1: uzoq kadr uchun ~3.5k tri, bitta mesh (1 draw call), morph'siz, tishsiz, sochi silliqlanmaydi; UV — LOD0 atlasi bilan bir xil
# (material LOD0 dan olinadi, GLB'ga tekstura yozilmaydi), skelet o'sha.
LOD1 = "--lod1" in args
LOD1_RATIO = {"top": 0.15, "bottom": 0.22, "shoes": 0.15, "body": 0.35, "hair": 0.6, "head": 0.3, "eyes": 0.5, "glasses": 0.3}
if LOD1:
    HAIR_SMOOTH = 0
A = 2048                    # atlas tomoni (px). Har qism manba rezolyutsiyasida (foydalanuvchi: sifat siqish uchun pasaytirilmaydi)
PAD = 8                     # slot ichki chegarasi (px) — mip'larda qo'shni slot oqib kirmasin
# qism → (atlas slot u0, v0, o'lcham [UV, chap-past burchak], dekimatsiya ulushi, guruh, id)
# px: ko'ylak/shim 1024, bosh/poyabzal/tish/tana 512 (tana normali 2048 → 512: faqat qo'l/bo'yin ko'rinadi), soch 256, ko'z 128
SLOTS = {
    "top":    (0.0,   0.5,   0.5,    0.45, "body", 1),
    "bottom": (0.5,   0.5,   0.5,    0.5,  "body", 2),
    "head":   (0.0,   0.25,  0.25,   1.0,  "head", 5),
    "shoes":  (0.25,  0.25,  0.25,   0.45, "body", 3),
    "teeth":  (0.5,   0.25,  0.25,   1.0,  "head", 7),
    "body":   (0.75,  0.25,  0.25,   1.0,  "body", 5),
    "hair":   (0.0,   0.0,   0.125,  1.0,  "body", 4),
    "eyes":   (0.125, 0.0,   0.0625, 1.0,  "head", 6),
    "glasses": (0.1875, 0.0, 0.0625, 1.0,  "head", 9),     # OW1: ko'zoynak (id 9 — tint qilinmaydi)
}

def part_of_name(o):
    n = o.data.materials[0].name if o.data.materials else o.name
    n = {"Wolf3D_Outfit_Top": "top", "Wolf3D_Teeth": "teeth"}.get(n, n)
    return "eyes" if "eye" in n.lower() else "teeth" if "teeth" in n.lower() else n

arm = bpy.data.objects[ARM]
meshes = [o for o in bpy.data.objects if o.parent == arm and o.type == "MESH"]
if LOD1:
    for o in [o for o in meshes if part_of_name(o) == "teeth"]:
        meshes.remove(o); bpy.data.objects.remove(o, do_unlink=True)
for o in list(bpy.data.objects):
    if o != arm and o not in meshes:
        bpy.data.objects.remove(o, do_unlink=True)

def cull_under_hair(meshes):
    """LOD1: bosh yuzalaridan soch bilan yopilganlarini o'chiradi (normal bo'ylab 4 sm ichida soch bor) — dekimatsiyadan keyin
    bosh terisi sochdan chiqib qolmaydi, tri ham kamayadi."""
    import bmesh
    from mathutils.bvhtree import BVHTree
    hair = next((o for o in meshes if part_of(o) == "hair"), None)
    head = next((o for o in meshes if part_of(o) == "head"), None)
    if not hair or not head:
        return
    hb = bmesh.new(); hb.from_mesh(hair.data); hb.transform(hair.matrix_world)
    tree = BVHTree.FromBMesh(hb)
    bm = bmesh.new(); bm.from_mesh(head.data)
    M = head.matrix_world; N = M.to_3x3().inverted().transposed()
    dead = []
    for f in bm.faces:
        c = M @ f.calc_center_median(); n = (N @ f.normal).normalized()
        hit = tree.ray_cast(c + n * 0.001, n, 0.04)
        if hit[0] is not None:
            dead.append(f)
    bmesh.ops.delete(bm, geom=dead, context="FACES")
    bm.to_mesh(head.data); bm.free(); hb.free()
    print("head faces under hair removed", len(dead))

def strip_prefix(arm):
    """Suyak nomlaridan "mixamorig:" prefiksi (RNA orqali — vertex guruh va animatsiya yo'llari ham yangilanadi)."""
    k = 0
    for b in arm.data.bones:
        if b.name.startswith("mixamorig:"):
            b.name = b.name[len("mixamorig:"):]; k += 1
    print("bones renamed", k)

def add_morphs(meshes, path):
    """Bir xil topologiyali RPM bosh/ko'z/tishga boshqa avatar morph deltalari (dunyo → lokal)."""
    D = np.load(path)
    for o in meshes:
        n = o.name.lower()
        r = ("eyeL" if "left" in n else "eyeR") if "eye" in n else "teeth" if "teeth" in n else "head" if n == "head" else None
        if not r or o.data.shape_keys or (r + "|#count") not in D:
            continue
        nv = len(o.data.vertices)
        idx = np.arange(nv)
        if int(D[r + "|#count"][0]) != nv:
            # verteks soni boshqa (FBX importi chok verteksларini payvandlagan): bir xil RPM topologiyasi → bir xil UV;
            # har verteks loop UV'lari bo'yicha manbaning eng yaqin verteksiga moslanadi
            if (r + "|#uv") not in D:
                print("morph skip", o.name, "verts", nv); continue
            from mathutils import kdtree
            src = D[r + "|#uv"]; kd = kdtree.KDTree(len(src))
            for i, (u, v) in enumerate(src):
                kd.insert((float(u), float(v), 0.0), i)
            kd.balance()
            uvl = o.data.uv_layers.active.data; best = np.full(nv, 9.0); idx = np.zeros(nv, int)
            for poly in o.data.polygons:
                for li in poly.loop_indices:
                    vi = o.data.loops[li].vertex_index; u, v = uvl[li].uv
                    _, j, dist = kd.find((u, v, 0.0))
                    if dist < best[vi]:
                        best[vi], idx[vi] = dist, j
            print("morph uv-map", o.name, nv, "->", len(src), "max", round(float(best.max()), 4), "p95", round(float(np.percentile(best, 95)), 4))
        Rinv = np.array(o.matrix_world.to_3x3().inverted(), np.float32)
        basis = o.shape_key_add(name="Basis", from_mix=False)
        base = np.empty(nv * 3, np.float32); basis.data.foreach_get("co", base); base = base.reshape(nv, 3)
        keys = [k for k in D.files if k.startswith(r + "|") and "#" not in k]
        for k in keys:
            sk = o.shape_key_add(name=k.split("|", 1)[1], from_mix=False)
            sk.data.foreach_set("co", (base + D[k][idx] @ Rinv.T).ravel())
        for kb in o.data.shape_keys.key_blocks:      # yangi key'lar eksportda og'irlik 1 bilan chiqmasin (bind pozada yuz buziladi)
            kb.value = 0.0
        o.active_shape_key_index = 0; o.show_only_shape_key = False
        print("morphs added", o.name, len(keys))

def relink_images():
    """Blend ichidagi yo'li buzilgan (o'lchami 0) rasmlarni <blend>/../textures/ dan nom bo'yicha topadi (kengaytma farq qilishi mumkin)."""
    import os, glob
    tdir = os.path.join(os.path.dirname(bpy.data.filepath), "..", "textures")
    for img in bpy.data.images:
        if img.size[0] or not img.filepath:
            continue
        stem = os.path.splitext(os.path.basename(bpy.path.abspath(img.filepath)))[0]
        cand = [c for c in glob.glob(os.path.join(tdir, stem + ".*")) if "@" not in os.path.basename(c)]
        if cand:
            img.filepath = cand[0]; img.reload()
        print("relink", img.name, "->", os.path.basename(cand[0]) if cand else "TOPILMADI", img.size[0])

def part_of(o):
    n = o.data.materials[0].name if o.data.materials else o.name
    n = {"Wolf3D_Outfit_Top": "top", "Wolf3D_Teeth": "teeth"}.get(n, n)
    return "eyes" if "eye" in n.lower() else "teeth" if "teeth" in n.lower() else n

def img_of(mat, socket):
    nt = mat.node_tree
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    def walk(node, depth=0):
        if node.type == "TEX_IMAGE":
            return node.image
        if depth > 3:
            return None
        for inp in node.inputs:
            for l in inp.links:
                r = walk(l.from_node, depth + 1)
                if r:
                    return r
        return None
    for l in bsdf.inputs[socket].links:
        return walk(l.from_node)
    return None

def pixels(img, size):
    im = img.copy()
    if tuple(im.size) != (size, size):
        im.scale(size, size)
    px = np.empty(size * size * 4, np.float32)
    im.pixels.foreach_get(px)
    bpy.data.images.remove(im)
    return px.reshape(size, size, 4)

def put(atlas, px, u0, v0, s):
    S = int(round(s * A)); x0 = int(round(u0 * A)); y0 = int(round(v0 * A)); n = S - 2 * PAD
    block = np.pad(px, ((PAD, PAD), (PAD, PAD), (0, 0)), mode="edge")   # chet piksellari padding'ga cho'ziladi
    atlas[y0:y0 + S, x0:x0 + S] = block[:S, :S]
    return n

def box(x, r):
    """Ikki o'qli box-blur (cumsum, chetlari cho'zilgan)."""
    for ax in (0, 1):
        pad = [(r + 1, r) if i == ax else (0, 0) for i in range(2)]
        c = np.cumsum(np.pad(x, pad, mode="edge"), axis=ax)
        n = x.shape[ax]
        x = (np.take(c, range(2 * r + 1, n + 2 * r + 1), axis=ax) - np.take(c, range(0, n), axis=ax)) / (2 * r + 1)
    return x

def neutralize(px, keep=None, target=0.8):
    """Rangni olib tashlaydi (yorqinlik, burma, tikuvlar qoladi), median yorqinlik = target. keep — o'zgarmaydigan joy niqobi (0..1)."""
    rgb = px[..., :3]; L = rgb @ np.array([0.2126, 0.7152, 0.0722], np.float32)
    sel = (keep < 0.5) if keep is not None else np.ones(L.shape, bool)
    sel &= px[..., 3] > 0.5
    k = target / max(float(np.median(L[sel])), 1e-4)
    g = np.clip(L * k, 0, 1)[..., None].repeat(3, -1)
    a = (1 - keep)[..., None] if keep is not None else 1.0
    out = px.copy(); out[..., :3] = rgb * (1 - a) + g * a
    return out

def restripe(px):
    """Pushti galstuk piksellari: monogramma o'rniga 45° yo'l-yo'l, burma soyasi (katta radiusli yorqinlik) saqlanadi.
    Qaytaradi: yangi piksellar va galstuk niqobi (0..1)."""
    rgb = px[..., :3]; r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    mx = rgb.max(-1); sat = (mx - rgb.min(-1)) / np.maximum(mx, 1e-4)
    pink = ((r > g * 1.5) & (r > b) & (sat > 0.35)).astype(np.float32)
    a = np.clip((sat - 0.3) / 0.2, 0, 1) * pink
    L = rgb @ np.array([0.2126, 0.7152, 0.0722], np.float32)
    R = 14                                               # monogramma motivlari (~20 px) yo'qolsin, burmalar qolsin
    Lb = box(L * pink, R) / np.maximum(box(pink, R), 1e-4)
    sel = pink > 0.5
    base = np.median(rgb[sel], axis=0); shade = np.clip(Lb / max(float(np.median(L[sel])), 1e-4), 0.55, 1.35)
    yy, xx = np.mgrid[0:px.shape[0], 0:px.shape[1]]
    tone = np.where(((xx + yy) // 10) % 2 == 0, 1.0, 0.7).astype(np.float32)
    new = base[None, None, :] * (tone * shade)[..., None]
    out = px.copy(); out[..., :3] = rgb * (1 - a[..., None]) + new * a[..., None]
    print("tie pixels", int(sel.sum()), "base", np.round(base, 3))
    return out, a

TIE_MASK = None
col = np.zeros((A, A, 4), np.float32); col[..., 3] = 1
nrm = np.zeros((A, A, 4), np.float32); nrm[...] = (0.5, 0.5, 1.0, 1.0)
orm = np.zeros((A, A, 4), np.float32); orm[...] = (1.0, 0.6, 0.0, 1.0)

def bsdf_of(mat):
    return next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")

relink_images()
if APPLY_XFORM and NO_ANIM:
    # FBX: faol aksiya (masalan "T-pose", sm birligida) masshtab qo'llangach pozani buzadi — aksiya va poza tozalanadi
    if arm.animation_data:
        arm.animation_data_clear()
    for pb in arm.pose.bones:
        pb.matrix_basis.identity()
if APPLY_XFORM:
    # avval armatura (bolalari joyida qoladi), keyin mesh'lar — hammasi identity transformga
    for group in ([arm], meshes):
        bpy.ops.object.select_all(action="DESELECT")
        for o in group:
            o.select_set(True)
        bpy.context.view_layer.objects.active = group[0]
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    print("xform applied", [tuple(round(x, 3) for x in o.matrix_world.to_scale()) for o in [arm] + meshes][:3])
if STRIP_PREFIX:
    strip_prefix(arm)
if MORPHS and not LOD1:
    add_morphs(meshes, MORPHS)
done = set()
PARTS = {o.name: part_of(o) for o in meshes}
if LOD1:
    for o in meshes:
        if o.data.shape_keys:
            o.shape_key_clear()
    cull_under_hair(meshes)
for o in meshes:
    part = part_of(o); u0, v0, s, ratio, grp, pid = SLOTS[part]
    mat = o.data.materials[0]
    n = int(round(s * A)) - 2 * PAD
    if part not in done:
        done.add(part)
        b = img_of(mat, "Base Color")
        if b and b.size[0] > 1:
            px = pixels(b, n)
            if part == "top" and TIE_STRIPES:
                px, TIE_MASK = restripe(px)
            if NEUTRAL and part in ("top", "bottom"):
                px = neutralize(px, TIE_MASK if part == "top" else None, 0.8 if part == "top" else 0.5)
                print("neutral", part)
            put(col, px, u0, v0, s)
        else:   # tekis rang (tana: 1×1 tekstura)
            c = (np.array(list(b.pixels[:4])) if b and len(b.pixels) >= 4 else np.array(list(bsdf_of(mat).inputs["Base Color"].default_value)))
            put(col, np.tile(c.astype(np.float32), (n, n, 1)), u0, v0, s)
        nm = img_of(mat, "Normal")
        if nm:
            put(nrm, pixels(nm, n), u0, v0, s)
        bs = bsdf_of(mat)
        rough = bs.inputs["Roughness"].default_value if not bs.inputs["Roughness"].links else 0.6
        metal = bs.inputs["Metallic"].default_value if not bs.inputs["Metallic"].links else 0.0
        if part == "shoes":
            rough, metal = 0.35, 0.0      # charm poyabzal — yaltiroq
        if part == "eyes":
            rough = 0.25
        put(orm, np.tile(np.array([1.0, rough, metal, 1.0], np.float32), (n, n, 1)), u0, v0, s)
    if part == "glasses":
        # atlas materiali opaque — yarim shaffof oynalar oq dog' bo'lib ko'rinadi: UV markazidagi alfa < 0.5 yuzalar o'chiriladi (ramka qoladi)
        import bmesh
        gi = img_of(mat, "Base Color"); gw, gh = gi.size
        gp = np.empty(gw * gh * 4, np.float32); gi.pixels.foreach_get(gp); gp = gp.reshape(gh, gw, 4)
        bm = bmesh.new(); bm.from_mesh(o.data); uvk = bm.loops.layers.uv.active
        dead = []
        for f in bm.faces:
            u = sum(l[uvk].uv[0] for l in f.loops) / len(f.loops); v = sum(l[uvk].uv[1] for l in f.loops) / len(f.loops)
            if gp[min(max(int(v * gh), 0), gh - 1), min(max(int(u * gw), 0), gw - 1), 3] < 0.5:
                dead.append(f)
        bmesh.ops.delete(bm, geom=dead, context="FACES"); bm.to_mesh(o.data); bm.free()
        print("glasses lens faces removed", len(dead))
    # UV → slot (shim UV'si u bo'yicha 0..2: har yuz o'z butun qismiga suriladi)
    me = o.data; uvl = me.uv_layers.active; uvname = uvl.name
    k = n / A; base_u = u0 + PAD / A; base_v = v0 + PAD / A
    loop_pid = [pid] * len(me.loops)
    tie = TIE_MASK if part == "top" else None
    for poly in me.polygons:
        us = [uvl.data[li].uv[0] for li in poly.loop_indices]
        off = np.floor(min(us) + 1e-6)
        if max(us) - off > 1.0001:
            off = 0.0
        for li in poly.loop_indices:
            u, v = uvl.data[li].uv
            uu, vv = min(max(u - off, 0), 1), min(max(v, 0), 1)
            if tie is not None and tie[int(vv * (n - 1)), int(uu * (n - 1))] > 0.5:
                loop_pid[li] = TIE_ID
            uvl.data[li].uv = (base_u + uu * k, base_v + vv * k)
    # qism id → vertex rang
    pl = me.uv_layers.new(name="part")                    # glTF: TEXCOORD_1.u = qism id (gltfpack maxsus atributlarni tashlaydi)
    for li, d in enumerate(pl.data):
        d.uv = (loop_pid[li] / 8, 0.0)
    if tie is not None:
        print("tie loops", sum(1 for x in loop_pid if x == TIE_ID))
    me.uv_layers.active = me.uv_layers[uvname]; me.uv_layers[uvname].active_render = True
    # dekimatsiya (morph'siz mesh'lar)
    if LOD1:
        if me.shape_keys:
            o.shape_key_clear()
        ratio = LOD1_RATIO.get(part, ratio)
    if ratio < 1 and not me.shape_keys:
        bpy.context.view_layer.objects.active = o
        mod = o.modifiers.new("dec", "DECIMATE"); mod.ratio = ratio
        while o.modifiers[0] != mod:
            bpy.ops.object.modifier_move_up(modifier=mod.name)
        bpy.ops.object.modifier_apply(modifier=mod.name)
    if part == "hair" and HAIR_SMOOTH:
        # peshona tishlari (arra): Subdivision 1 daraja — uchlar va qirralar yumaloqlanadi, keyin Decimate bilan tri ~×2 ga qaytariladi
        bpy.context.view_layer.objects.active = o
        # Displace: subdivision qobiqni ichkariga tortadi (bosh terisi ko'rinadi) — normal bo'ylab 3 mm tashqariga
        for typ, kw in (("WELD", {"merge_threshold": 0.0005}), ("SUBSURF", {"levels": 1, "render_levels": 1, "uv_smooth": "NONE"}), ("DISPLACE", {"strength": 0.003, "mid_level": 0.0}),
                        ("DECIMATE", {"ratio": HAIR_SMOOTH / 10})):
            mod = o.modifiers.new(typ.lower(), typ)
            for k, v in kw.items():
                setattr(mod, k, v)
            while o.modifiers[0] != mod:
                bpy.ops.object.modifier_move_up(modifier=mod.name)
            bpy.ops.object.modifier_apply(modifier=mod.name)
        me.calc_loop_triangles(); print("hair tris", len(me.loop_triangles))

def img_from(arr, name, cs):
    im = bpy.data.images.new(name, A, A, alpha=False)
    im.colorspace_settings.name = cs
    im.pixels.foreach_set(arr.ravel())
    im.pack()
    return im

i_col, i_nrm, i_orm = img_from(col, "ow_col", "sRGB"), img_from(nrm, "ow_nrm", "Non-Color"), img_from(orm, "ow_orm", "Non-Color")
i_orm.scale(256, 256)
M = bpy.data.materials.new("ow_atlas"); M.use_nodes = True
nt = M.node_tree; b = nt.nodes["Principled BSDF"]
t1 = nt.nodes.new("ShaderNodeTexImage"); t1.image = i_col; nt.links.new(t1.outputs["Color"], b.inputs["Base Color"])
t2 = nt.nodes.new("ShaderNodeTexImage"); t2.image = i_nrm
nm = nt.nodes.new("ShaderNodeNormalMap"); nt.links.new(t2.outputs["Color"], nm.inputs["Color"]); nt.links.new(nm.outputs["Normal"], b.inputs["Normal"])
t3 = nt.nodes.new("ShaderNodeTexImage"); t3.image = i_orm
sep = nt.nodes.new("ShaderNodeSeparateColor"); nt.links.new(t3.outputs["Color"], sep.inputs["Color"])
nt.links.new(sep.outputs["Green"], b.inputs["Roughness"]); nt.links.new(sep.outputs["Blue"], b.inputs["Metallic"])

# guruhlab birlashtirish
groups = {}
for o in meshes:
    groups.setdefault("body" if LOD1 else SLOTS[PARTS[o.name]][4], []).append(o)
    o.data.materials.clear(); o.data.materials.append(M)
names = {"head": "ow_head", "body": "ow_lod1" if LOD1 else "ow_body"}
for g, objs in groups.items():
    bpy.ops.object.select_all(action="DESELECT")
    main = next((o for o in objs if o.data.shape_keys), objs[0])
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = main
    if len(objs) > 1:
        bpy.ops.object.join()
    main.name = names[g]; main.data.name = names[g]     # glTF mesh nomi ham (gltfpack -kn)
    # Bo'sh shape key'larni olib tashlash shart emas: glTF eksporti nomlarni saqlaydi

bpy.ops.object.select_all(action="SELECT")
extra = dict(export_morph=False, export_animations=False, export_materials="PLACEHOLDER") if LOD1 else \
    dict(export_morph=True, export_animations=not NO_ANIM, export_image_format="WEBP", export_image_quality=90)
bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", use_selection=True, export_yup=True, export_skins=True,
                          export_vertex_color="NONE", **extra)
tris = {}
for o in bpy.data.objects:
    if o.type == "MESH":
        o.data.calc_loop_triangles(); tris[o.name] = len(o.data.loop_triangles)
print("OK", OUT, tris, "total", sum(tris.values()))
