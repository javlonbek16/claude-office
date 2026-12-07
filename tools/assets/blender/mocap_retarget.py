# Real mocap (Anderson Rohr, "Free mocap pack 07: Everyday Actions 2", UE5 Manny skeleti) → UBC (Quaternius) o'tirish klipi.
# Asl FBX repoda yo'q (litsenziya: paketni alohida tarqatish mumkin emas) — ~/Desktop/claude-office-assets/ dagi zipdan:
#   blender -b --disable-autoexec --factory-startup --python tools/assets/blender/mocap_retarget.py -- \
#     <17_Seated_Typing_ue5.fbx> tools/assets/src/humans/anims.glb tools/assets/src/mocap/typing.glb \
#     Sitting_Typing:61:661 Sitting_Mouse:1061:1381
# Natija (src/mocap/typing.glb) ham repoga kirmaydi (.gitignore); asl nusxa ~/Desktop/claude-office-assets/mocap/.
# Keyin: node tools/assets/build.mjs mocap → public/models/mocap/typing.glb (gltfpack).
# Tananing yuqori qismi (umurtqa..barmoqlar) mocap'dan: dunyo tizimida tinch pozaga nisbatan burilish, tinch poza suyak
# yo'nalishlari bo'yicha moslangan, yuz +Z ga (glTF) burilgan. Pastki qism (root, chanoq, oyoqlar) va barcha
# translation/scale — UBC Sitting_Idle_Loop 0-kadri (mavjud kliplar bilan bir xil o'rindiq; seat-fit kodiga ta'sir yo'q).
# Kliplar 30 fps, oxiri boshiga 0.6 s silliq ulanadi (halqa). Natija skelet node'lari — anims.glb'niki (UBC nomlari).
import bpy, sys, json, struct, math
from mathutils import Quaternion, Matrix, Vector

argv = sys.argv[sys.argv.index("--") + 1:]
FBX, ANIMS, OUT = argv[0], argv[1], argv[2]
SEGS = [(s.split(":")[0], int(s.split(":")[1]), int(s.split(":")[2])) for s in argv[3:]]
FPS_OUT = 30
BLEND_S = 0.6     # loop crossfade (s)

# target bone -> source bone
MAP = {"spine_01": "spine_02", "spine_02": "spine_03", "spine_03": "spine_05", "neck_01": "neck_01", "Head": "head"}
for sd in "lr":
    # o'mrov (clavicle) mocap'dan olinmaydi: Manny o'mrovi umurtqa markazidan boshlanadi (tinch yo'nalishi UBC'dan ~35° farq),
    # ko'chirilsa yelkalar quloqqa ko'tariladi — UBC idle'dagi tabiiy o'mrov qoladi
    for b in ["upperarm", "lowerarm", "hand"]: MAP[f"{b}_{sd}"] = f"{b}_{sd}"
    for f in ["index", "middle", "ring", "pinky", "thumb"]:
        for i in (1, 2, 3): MAP[f"{f}_0{i}_{sd}"] = f"{f}_0{i}_{sd}"
# child used for rest-direction alignment (target name -> target child, source child)
def child_of(t):
    ch = {"spine_01": ("spine_02", "spine_04"), "spine_02": ("spine_03", "spine_05"), "spine_03": ("neck_01", "neck_01"), "neck_01": ("Head", "head")}
    if t in ch: return ch[t]
    sd = t[-1]
    base = t[:-2]
    nxt = {"clavicle": "upperarm", "upperarm": "lowerarm", "lowerarm": "hand", "hand": "middle_01"}
    if base in nxt: return (f"{nxt[base]}_{sd}", f"{nxt[base]}_{sd}")
    for f in ["index", "middle", "ring", "pinky", "thumb"]:
        for i in (1, 2):
            if base == f"{f}_0{i}": return (f"{f}_0{i+1}_{sd}", f"{f}_0{i+1}_{sd}")
    return None

# ---------- target (glTF JSON) ----------
def read_glb(p):
    d = open(p, "rb").read()
    l = struct.unpack("<I", d[12:16])[0]
    j = json.loads(d[20:20 + l])
    off = 20 + l
    bl = struct.unpack("<I", d[off:off + 4])[0]
    return j, d[off + 8: off + 8 + bl]
J, BIN = read_glb(ANIMS)
nodes = J["nodes"]
names = [n.get("name") for n in nodes]
parent = {}
for i, n in enumerate(nodes):
    for c in n.get("children", []): parent[c] = i
idx = {n: i for i, n in enumerate(names)}

def acc_read(ai):
    a = J["accessors"][ai]; bv = J["bufferViews"][a["bufferView"]]
    comp = {"SCALAR": 1, "VEC3": 3, "VEC4": 4}[a["type"]]
    o = bv.get("byteOffset", 0) + a.get("byteOffset", 0)
    vals = struct.unpack_from("<%df" % (a["count"] * comp), BIN, o)
    return [vals[i * comp:(i + 1) * comp] for i in range(a["count"])]

idle = next(a for a in J["animations"] if a["name"] == "Sitting_Idle_Loop")
pose0 = {}   # node -> {path: value at frame 0}
for ch in idle["channels"]:
    s = idle["samplers"][ch["sampler"]]
    pose0.setdefault(ch["target"]["node"], {})[ch["target"]["path"]] = acc_read(s["output"])[0]

def q_gl(v): return Quaternion((v[3], v[0], v[1], v[2]))   # glTF xyzw -> mathutils wxyz
def local_rest(i):
    n = nodes[i]
    return Vector(n.get("translation", (0, 0, 0))), q_gl(n.get("rotation", (0, 0, 0, 1)))
def local_idle(i):
    t, r = local_rest(i); p = pose0.get(i, {})
    if "translation" in p: t = Vector(p["translation"])
    if "rotation" in p: r = q_gl(p["rotation"])
    return t, r
def world(i, localf, over=None):
    chain = []
    k = i
    while k is not None: chain.append(k); k = parent.get(k)
    q = Quaternion(); t = Vector((0, 0, 0))
    for k in reversed(chain):
        lt, lr = localf(k)
        if over and names[k] in over: lr = over[names[k]]
        t = t + q @ lt; q = q @ lr
    return t, q

WB = {n: world(idx[n], local_rest) for n in names if n}
# target rest facing (+Z expected)
fb = (WB["ball_l"][0] - WB["foot_l"][0]); fb.y = 0; fb.normalize()
print("TARGET rest facing", tuple(round(x, 3) for x in fb))

# ---------- source (Blender FBX) ----------
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.fbx(filepath=FBX)
sc = bpy.context.scene
arm = next(o for o in bpy.data.objects if o.type == "ARMATURE")
pb = arm.pose.bones
CONV = Matrix(((1, 0, 0), (0, 0, 1), (0, -1, 0)))       # Blender Z-up -> glTF Y-up
CQ = CONV.to_quaternion()
def src_rest(n):
    m = arm.matrix_world @ arm.data.bones[n].matrix_local
    return CONV @ m.to_translation(), (CQ @ m.to_quaternion()).normalized()
def src_pose(n):
    m = arm.matrix_world @ pb[n].matrix
    return CONV @ m.to_translation(), (CQ @ m.to_quaternion()).normalized()

def yaw_to(src_dir, dst_dir):
    a = math.atan2(src_dir.x, src_dir.z); b = math.atan2(dst_dir.x, dst_dir.z)
    return Quaternion((0, 1, 0), b - a)

WA = {n: src_rest(n) for n in set(MAP.values()) | {"foot_l", "ball_l", "foot_r", "ball_r", "spine_04", "neck_01", "upperarm_l", "upperarm_r"}}
fa = (WA["ball_l"][0] - WA["foot_l"][0]) + (WA["ball_r"][0] - WA["foot_r"][0]); fa.y = 0; fa.normalize()
Rr = yaw_to(fa, fb)
def chest_facing(get):
    lat = get("upperarm_l")[0] - get("upperarm_r")[0]
    f = Vector((0, 1, 0)).cross(lat); f.y = 0; return f.normalized()
# sign check: chest facing at rest must equal foot facing
cr = chest_facing(lambda n: WA[n])
SIGN = 1 if cr.dot(fa) > 0 else -1
print("SOURCE rest facing", tuple(round(x, 3) for x in fa), "chest sign", SIGN)

S = {}
for t, s in MAP.items():
    c = child_of(t)
    if not c or c[1] not in arm.data.bones: S[t] = Quaternion(); continue
    dA = Rr @ (src_rest(c[1])[0] - WA[s][0]); dB = WB[c[0]][0] - WB[t][0]
    S[t] = dA.rotation_difference(dB) if dA.length > 1e-6 and dB.length > 1e-6 else Quaternion()
    ang = math.degrees(S[t].angle)
    if ang > 15: print("WARN big rest align", t, round(ang, 1))

out_anims = []
for name, f0, f1 in SEGS:
    # facing of the actor during the segment (chest), averaged
    acc = Vector((0, 0, 0))
    for f in range(f0, f1 + 1, 10):
        sc.frame_set(f); acc += SIGN * chest_facing(src_pose)
    acc.y = 0; acc.normalize()
    Ranim = yaw_to(Rr @ acc, fb)
    step = sc.render.fps / FPS_OUT
    frames = [f0 + i * step for i in range(int((f1 - f0) / step) + 1)]
    keys = []   # per key: {target: local quat}
    for f in frames:
        sc.frame_set(int(f), subframe=f - int(f))
        G = {}
        for t, s in MAP.items():
            GA = src_pose(s)[1]
            G[t] = (Ranim @ Rr @ GA @ WA[s][1].inverted() @ Rr.inverted() @ S[t].inverted() @ WB[t][1]).normalized()
        loc = {}
        for t in MAP:
            p = parent[idx[t]]; pn = names[p]
            if pn in G: pq = G[pn]
            else: pq = world(p, local_idle)[1]
            loc[t] = (pq.inverted() @ G[t]).normalized()
        keys.append(loc)
    # loop: crossfade tail into head
    nb = int(BLEND_S * FPS_OUT)
    for k in range(nb):
        w = (k + 1) / (nb + 1)
        i = len(keys) - nb + k
        for t in MAP:
            a = keys[i][t]; b = keys[k][t]
            keys[i][t] = a.slerp(b, w)
    keys.append(dict(keys[0]))
    # hemisphere continuity
    for t in MAP:
        for i in range(1, len(keys)):
            if keys[i][t].dot(keys[i - 1][t]) < 0: keys[i][t] = -keys[i][t]
    times = [i / FPS_OUT for i in range(len(keys))]
    print("SEG", name, "keys", len(keys), "dur", round(times[-1], 2), "Ranim deg", round(math.degrees(Ranim.angle), 1))
    out_anims.append((name, times, keys))

# ---------- write GLB: anims skeleton nodes + new clips ----------
buf = bytearray(); accessors = []; views = []
def add(vals, typ):
    comp = {"SCALAR": 1, "VEC3": 3, "VEC4": 4}[typ]
    flat = [x for v in vals for x in (v if comp > 1 else (v,))]
    while len(buf) % 4: buf.append(0)
    off = len(buf); buf.extend(struct.pack("<%df" % len(flat), *flat))
    views.append({"buffer": 0, "byteOffset": off, "byteLength": len(flat) * 4})
    a = {"bufferView": len(views) - 1, "componentType": 5126, "count": len(vals), "type": typ}
    if typ == "SCALAR": a["min"] = [min(vals)]; a["max"] = [max(vals)]
    accessors.append(a); return len(accessors) - 1
gl_anims = []
for name, times, keys in out_anims:
    tin = add(times, "SCALAR"); t2 = add([0.0, times[-1]], "SCALAR")
    samplers = []; channels = []
    def chan(node, path, inp, vals, typ):
        samplers.append({"input": inp, "output": add(vals, typ), "interpolation": "LINEAR"})
        channels.append({"sampler": len(samplers) - 1, "target": {"node": node, "path": path}})
    for i, n in enumerate(names):
        p = pose0.get(i)
        if p is None: continue
        if n in MAP:
            chan(i, "rotation", tin, [(q.x, q.y, q.z, q.w) for q in (k[n] for k in keys)], "VEC4")
        elif "rotation" in p:
            chan(i, "rotation", t2, [p["rotation"]] * 2, "VEC4")
        if "translation" in p: chan(i, "translation", t2, [p["translation"]] * 2, "VEC3")
        if "scale" in p: chan(i, "scale", t2, [p["scale"]] * 2, "VEC3")
    gl_anims.append({"name": name, "samplers": samplers, "channels": channels})
gj = {"asset": {"version": "2.0", "generator": "claude-office mocap retarget"},
      "scene": 0, "scenes": J["scenes"], "nodes": nodes, "animations": gl_anims,
      "accessors": accessors, "bufferViews": views, "buffers": [{"byteLength": len(buf)}]}
js = json.dumps(gj, separators=(",", ":")).encode()
while len(js) % 4: js += b" "
while len(buf) % 4: buf.append(0)
total = 12 + 8 + len(js) + 8 + len(buf)
with open(OUT, "wb") as fo:
    fo.write(struct.pack("<III", 0x46546C67, 2, total))
    fo.write(struct.pack("<II", len(js), 0x4E4F534A)); fo.write(js)
    fo.write(struct.pack("<II", len(buf), 0x004E4942)); fo.write(buf)
print("WROTE", OUT, total)
