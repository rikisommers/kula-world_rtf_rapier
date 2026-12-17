# Button blocks (issue #48): look-and-feel concept, in the start / end pad
# family (StartEnd collection: same body, hazard corner bands, steel plate).
# Builds scene "Buttons" (its own camera and lights; the Buttons collection):
#   - a button block, off: a big mushroom cap in the switch's colour, raised
#   - the same button, on: pressed down, glowing
#   - a linked button in another colour
#   - switched blocks (the segment a button drives): an ordinary block with a
#     small lamp in each side face, in the switch's colour, lit when on
# Re-running rebuilds it.
import bpy, bmesh, math
from mathutils import Vector

Y = 0.0
COLL = "Buttons"
COLOURS = {"red": "#ff4a2e", "blue": "#2ea8ff"}  # the switch's colour: collar light ring + segment lamps
CAP = "#f2c418"  # the hazard stripes' yellow  # every cap is industrial yellow (PR feedback)


def lin(h):
    h = h.lstrip("#")
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(((v + 0.055) / 1.055) ** 2.4 if v > 0.04045 else v / 12.92 for v in c) + (1.0,)


def coll():
    sc = bpy.data.scenes.get("Buttons") or bpy.data.scenes.new("Buttons")
    sc.world = bpy.data.scenes["KulaAssets"].world
    sc.render.engine = "BLENDER_EEVEE"
    old = bpy.data.collections.get(COLL)
    if old:
        for o in list(old.objects): bpy.data.objects.remove(o, do_unlink=True)
    else:
        old = bpy.data.collections.new(COLL)
    if old.name not in sc.collection.children: sc.collection.children.link(old)
    return old, sc


def copy_of(name, new, c, loc):
    s = bpy.data.objects[name]
    o = s.copy(); o.data = s.data.copy(); o.name = new
    o.parent = None; o.hide_render = False; o.hide_viewport = False; o.hide_set(False) if False else None
    c.objects.link(o)
    o.location = loc
    return o


def yellow_cap(on):
    """Industrial yellow, glossy; a warm glow when pressed"""
    m = bpy.data.materials.get(f"M_BTN_cap_{'on' if on else 'off'}") or bpy.data.materials.new(f"M_BTN_cap_{'on' if on else 'off'}")
    m.use_nodes = True; b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = lin(CAP)
    b.inputs["Roughness"].default_value = 0.35
    b.inputs["Coat Weight"].default_value = 0.5
    b.inputs["Emission Color"].default_value = lin(CAP)
    b.inputs["Emission Strength"].default_value = 0.5 if on else 0.0
    return m


def hazard_material():
    """Yellow and black stripes round the ring (by angle)"""
    m = bpy.data.materials.get("M_BTN_Hazard") or bpy.data.materials.new("M_BTN_Hazard")
    m.use_nodes = True; nt = m.node_tree; nt.nodes.clear()
    tc = nt.nodes.new("ShaderNodeTexCoord"); sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(tc.outputs["Object"], sep.inputs[0])
    at2 = nt.nodes.new("ShaderNodeMath"); at2.operation = "ARCTAN2"
    nt.links.new(sep.outputs["Y"], at2.inputs[0]); nt.links.new(sep.outputs["X"], at2.inputs[1])
    mul = nt.nodes.new("ShaderNodeMath"); mul.operation = "MULTIPLY"; mul.inputs[1].default_value = 16 / math.pi
    nt.links.new(at2.outputs[0], mul.inputs[0])
    fr = nt.nodes.new("ShaderNodeMath"); fr.operation = "FRACT"; nt.links.new(mul.outputs[0], fr.inputs[0])
    st = nt.nodes.new("ShaderNodeMath"); st.operation = "GREATER_THAN"; st.inputs[1].default_value = 0.5
    nt.links.new(fr.outputs[0], st.inputs[0])
    mx = nt.nodes.new("ShaderNodeMix"); mx.data_type = "RGBA"
    mx.inputs[6].default_value = lin("#f2c418"); mx.inputs[7].default_value = lin("#151515")
    nt.links.new(st.outputs[0], mx.inputs[0])
    b = nt.nodes.new("ShaderNodeBsdfPrincipled"); b.inputs["Roughness"].default_value = 0.6
    nt.links.new(mx.outputs[2], b.inputs["Base Color"])
    o = nt.nodes.new("ShaderNodeOutputMaterial"); nt.links.new(b.outputs[0], o.inputs["Surface"])
    return m


def cap_material(colour, on, hexcol=None):
    name = f"M_BTN_{colour}_{'on' if on else 'off'}"
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True; nt = m.node_tree; b = nt.nodes["Principled BSDF"]
    col = lin(hexcol or COLOURS[colour])
    b.inputs["Base Color"].default_value = col if on else tuple(v * 0.3 for v in col[:3]) + (1,)
    b.inputs["Roughness"].default_value = 0.28
    b.inputs["Coat Weight"].default_value = 0.6  # glossy plastic
    b.inputs["Emission Color"].default_value = col
    b.inputs["Emission Strength"].default_value = 0.9 if on else 0.0
    return m


def lathe(name, profile, c, mat, segs=64):
    """A round part from a (radius, z) profile, bottom to top"""
    bm = bmesh.new()
    rings = []
    for r, z in profile:
        ring = [bm.verts.new((math.cos(a) * r, math.sin(a) * r, z)) for a in (i / segs * math.tau for i in range(segs))]
        rings.append(ring)
    for a, b in zip(rings, rings[1:]):
        for i in range(segs):
            j = (i + 1) % segs
            bm.faces.new((a[i], a[j], b[j], b[i]))
    bm.faces.new(rings[-1])
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    for p in me.polygons: p.use_smooth = True
    me.materials.append(mat)
    o = bpy.data.objects.new(name, me); c.objects.link(o)
    return o


def button(c, x, colour, on):
    tag = f"BTN_{colour}_{'on' if on else 'off'}"
    at = Vector((x, Y, 0.5))
    # the pad's body and hazard corners, as on the start pad
    copy_of("SE_Start_Body", f"{tag}_Body", c, at)
    for i, (dx, dy) in enumerate(((-0.45, -0.45), (0.45, -0.45), (-0.45, 0.45), (0.45, 0.45))):
        copy_of(f"SE_Start_Band{i}", f"{tag}_Band{i}", c, at + Vector((dx, dy, 0)))
    plate = bpy.data.materials["M_SE_Plate"]
    # a heavy steel top plate, bolted at the corners
    bpy.ops.mesh.primitive_cube_add(size=1, location=at + Vector((0, 0, 0.52)))
    top = bpy.context.object; top.name = f"{tag}_Plate"; top.scale = (0.86, 0.86, 0.04)
    for cc in top.users_collection: cc.objects.unlink(top)
    c.objects.link(top); top.data.materials.append(plate)
    bv = top.modifiers.new("bevel", "BEVEL"); bv.width = 0.012; bv.segments = 2
    for i, (dx, dy) in enumerate(((-1, -1), (1, -1), (-1, 1), (1, 1))):
        bolt = lathe(f"{tag}_Bolt{i}", [(0.032, 0), (0.032, 0.014), (0.024, 0.024), (0.0, 0.026)], c, plate, segs=6)  # hex heads
        bolt.location = at + Vector((dx * 0.35, dy * 0.35, 0.54))
    # a deep collar round the cap, with a hazard-striped ring
    collar = lathe(f"{tag}_Collar", [(0.38, 0.0), (0.38, 0.06), (0.36, 0.075), (0.3, 0.075), (0.3, 0.02)], c, plate)
    collar.location = at + Vector((0, 0, 0.54))
    ring = lathe(f"{tag}_Hazard", [(0.43, 0.0), (0.43, 0.004), (0.385, 0.004)], c, hazard_material(), segs=96)
    ring.location = at + Vector((0, 0, 0.54))
    # the cap: a thick machine push-button with a grip lip; it stands proud
    # of the collar when off, and sits down inside it, lit, when on
    sink = -0.05 if on else 0.0
    cap = lathe(f"{tag}_Cap", [(0.27, 0.0), (0.27, 0.1), (0.285, 0.105), (0.285, 0.125), (0.26, 0.135), (0.18, 0.145), (0.0, 0.148)], c, yellow_cap(on))
    cap.location = at + Vector((0, 0, 0.56 + sink))
    # a light ring set in the collar: dark when off, lit with the cap when on
    led = lathe(f"{tag}_LED", [(0.365, 0.0), (0.365, 0.006), (0.3, 0.006)], c, cap_material(colour, on))
    led.location = at + Vector((0, 0, 0.54 + 0.075))
    if on:  # light spills onto the bezel
        bpy.ops.object.light_add(type="POINT", location=at + Vector((0, 0, 0.75)))
        l = bpy.context.object; l.name = f"{tag}_Light"
        for cc in l.users_collection: cc.objects.unlink(l)
        c.objects.link(l)
        l.data.energy = 6; l.data.color = lin(COLOURS[colour])[:3]; l.data.shadow_soft_size = 0.2


def switched_block(c, x, colour, on):
    """An ordinary block in a switched segment: a small lamp set in each side face"""
    tag = f"SEG_{colour}_{'on' if on else 'off'}"
    at = Vector((x, Y, 0.5))
    copy_of("EXP_block-tarmac", f"{tag}_Block", c, at)
    plate = bpy.data.materials["M_SE_Plate"]
    for i, (n, rot) in enumerate((((0, -1, 0), (math.pi / 2, 0, 0)), ((1, 0, 0), (math.pi / 2, 0, math.pi / 2)), ((0, 1, 0), (math.pi / 2, 0, math.pi)), ((-1, 0, 0), (math.pi / 2, 0, -math.pi / 2)))):
        rim = lathe(f"{tag}_LampRim{i}", [(0.085, 0), (0.085, 0.012), (0.065, 0.018)], c, plate, segs=32)
        lamp = lathe(f"{tag}_Lamp{i}", [(0.065, 0), (0.06, 0.02), (0.0, 0.03)], c, cap_material(colour, on), segs=32)
        for o in (rim, lamp):
            o.location = at + Vector(n) * 0.5 + Vector((0, 0, 0.12))
            o.rotation_euler = rot


def build():
    c, sc = coll()
    button(c, 0.0, "red", False)
    button(c, 1.6, "red", True)
    button(c, 3.2, "blue", False)
    switched_block(c, 5.0, "red", False)
    switched_block(c, 6.2, "red", True)
    # camera and lights, like the StartEnd studio
    cam = bpy.data.objects.new("BTN_Cam", bpy.data.cameras.new("BTN_Cam")); c.objects.link(cam)
    target = Vector((3.1, Y, 0.55))
    cam.location = target + Vector((0, -7.4, 3.9))
    cam.rotation_euler = (target - cam.location).to_track_quat("-Z", "Y").to_euler()
    cam.data.lens = 38
    for name, loc, e in (("BTN_Key", (2, Y - 5, 6), 900), ("BTN_Fill", (8, Y + 3, 3), 300)):
        bpy.ops.object.light_add(type="AREA", location=loc)  # lands in the active scene: moved below
        l = bpy.context.object; l.name = name
        for cc in l.users_collection: cc.objects.unlink(l)
        c.objects.link(l)
        l.data.energy = e; l.data.size = 4
        l.rotation_euler = (Vector((3, Y, 0.5)) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    sc.camera = cam
    return cam, sc


build()
