# blender -b --factory-startup --disable-autoexec --python tools/assets/blender/ow_fbx2blend.py -- <in.fbx> <out.blend> [global_scale=1]
# Fab OW FBX (OW6) → .blend (ow_build.py kirishi). Blend <dir>/../textures yonida bo'lishi kerak (ow_build relink).
import bpy, sys
src, out = sys.argv[sys.argv.index("--") + 1:][:2]
bpy.ops.wm.read_factory_settings(use_empty=True)
scale = float(sys.argv[sys.argv.index("--") + 3]) if len(sys.argv) > sys.argv.index("--") + 3 else 1.0
bpy.ops.import_scene.fbx(filepath=src, global_scale=scale)
arm = next(o for o in bpy.data.objects if o.type == "ARMATURE")
import mathutils
bb = [o.matrix_world @ mathutils.Vector(c) for o in bpy.data.objects if o.parent == arm and o.type == "MESH" for c in o.bound_box]
print("world height", round(max(v.z for v in bb) - min(v.z for v in bb), 3), "arm scale", tuple(round(x, 3) for x in arm.matrix_world.to_scale()))
bpy.ops.wm.save_as_mainfile(filepath=out)
print("OK", out, [(o.name, o.type) for o in bpy.data.objects])
