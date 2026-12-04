# blender -b --disable-autoexec <office_worker_2.blend> --python tools/assets/blender/fab_devices.py -- <out_dir>
# Fab "Office Worker" (Tony Flanagan, CC-BY) sahnasidagi ish joyi qurilmalari → furniture.mjs uchun OBJ/MTL (material = palitra sloti):
#   "Table" mesh'i ichida birlashtirilgan monitor va klaviatura alohida (loose) bo'laklardan ajratiladi, sichqoncha — alohida obyekt.
#   monitor: old (foydalanuvchi) tomonga qaragan eng katta tekis yuza(lar) → "screen", qolgani → "graphite";
#   klaviatura: tugmalar (asos tepasidan baland yuzalar) → "metalDark", asos → "graphite"; planar dekimatsiya (KB_ANGLE);
#   sichqoncha → "graphite". Eksport: metr, OBJ -Z oldinga / Y tepaga (Blender +Y — foydalanuvchi tomoni → GLB −Z, Kenney bilan bir xil).
import bpy, bmesh, sys, os
from mathutils import Vector

OUT = sys.argv[sys.argv.index("--") + 1]
import math
# klaviatura: planar dekimatsiya (bir tekislikdagi yuzalar birlashadi) — tugma qutichalari shaklini saqlaydi; collapse (×0.25)
# tugma qatorlarini dog'larga aylantirardi (QA fab-devices kb-zoom)
KB_ANGLE = math.radians(1.0)
os.makedirs(OUT, exist_ok=True)

table = bpy.data.objects["Table"]
mouse = bpy.data.objects["mouse"]
for o in list(bpy.data.objects):
    if o not in (table, mouse):
        bpy.data.objects.remove(o, do_unlink=True)
bpy.ops.object.select_all(action="DESELECT")
bpy.context.view_layer.objects.active = table; table.select_set(True)
bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.select_all(action="SELECT"); bpy.ops.mesh.separate(type="LOOSE"); bpy.ops.object.mode_set(mode="OBJECT")

def wbox(o):
    ws = [o.matrix_world @ v.co for v in o.data.vertices]
    return Vector([min(v[i] for v in ws) for i in range(3)]), Vector([max(v[i] for v in ws) for i in range(3)])

parts = [o for o in bpy.data.objects if o.name.startswith("Table")]
monitor = max(parts, key=lambda o: wbox(o)[1].z)                         # eng baland bo'lak (stol ustida ~37 sm)
desk_top = max(wbox(o)[1].z for o in parts if o is not monitor and len(o.data.polygons) < 100)   # stol plitasi tepasi
keyboard = max((o for o in parts if o is not monitor and wbox(o)[0].z >= desk_top - 0.002), key=lambda o: len(o.data.polygons))
print("monitor", monitor.name, len(monitor.data.polygons), "keyboard", keyboard.name, len(keyboard.data.polygons), "desk_top", round(desk_top, 4))

def slots(o, names):
    o.data.materials.clear()
    for n in names:
        m = bpy.data.materials.get(n) or bpy.data.materials.new(n)
        o.data.materials.append(m)

# monitor: old tomonga (+Y) qaragan, panel balandligidagi eng katta tekis yuza(lar) — displey
slots(monitor, ["graphite", "screen"])
M3 = monitor.matrix_world.to_3x3()
front = [p for p in monitor.data.polygons if (M3 @ p.normal).normalized().y > 0.9]
amax = max(p.area for p in front)
disp = [p for p in front if p.area > 0.5 * amax]
for p in monitor.data.polygons:
    p.material_index = 1 if p in disp else 0
print("display faces", len(disp), "area", round(sum(p.area for p in disp), 4))

# klaviatura: dekimatsiya, keyin tugma/asos slotlari
bpy.context.view_layer.objects.active = keyboard
mod = keyboard.modifiers.new("dec", "DECIMATE"); mod.decimate_type = "DISSOLVE"; mod.angle_limit = KB_ANGLE
bpy.ops.object.modifier_apply(modifier=mod.name)
# yashirin yuzalar: pastga qaragan (tugma ostlari asos ichida, asos osti stolga tegadi) — hech qachon ko'rinmaydi
bm = bmesh.new(); bm.from_mesh(keyboard.data)
Mk = keyboard.matrix_world.to_3x3()
down = [f for f in bm.faces if (Mk @ f.normal).normalized().z < -0.9]
bmesh.ops.delete(bm, geom=down, context="FACES"); bm.to_mesh(keyboard.data); bm.free()
print("keyboard hidden down faces removed", len(down))
slots(keyboard, ["graphite", "metalDark"])
kmin, kmax = wbox(keyboard)
key_z = kmin.z + 0.55 * (kmax.z - kmin.z)
for p in keyboard.data.polygons:
    p.material_index = 1 if (keyboard.matrix_world @ p.center).z > key_z else 0
slots(mouse, ["graphite"])

for name, o in (("computerScreen", monitor), ("computerKeyboard", keyboard), ("computerMouse", mouse)):
    bpy.ops.object.select_all(action="DESELECT"); o.select_set(True); bpy.context.view_layer.objects.active = o
    o.data.calc_loop_triangles()
    bpy.ops.wm.obj_export(filepath=os.path.join(OUT, name + ".obj"), export_selected_objects=True, forward_axis="NEGATIVE_Z", up_axis="Y",
                          export_materials=True, export_normals=True, export_uv=False, apply_modifiers=True)
    mn, mx = wbox(o)
    print("OBJ", name, "tris", len(o.data.loop_triangles), "size", tuple(round(x, 3) for x in (mx - mn)))
print("OK")
