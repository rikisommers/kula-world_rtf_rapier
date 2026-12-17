# Fall-away block (issue #49): a sandstone block already split into loose
# chunks, with dark gaps between them, so it reads as "this won't hold".
# Builds Block_FallAway in the Floors collection of kula_assets.blend.
# Re-running rebuilds it.
import bpy, bmesh, math, random
from mathutils import Vector

NAME = "Block_FallAway"
AT = (-6.4, 0, 0.5)
GAP = 0.022  # each chunk shrinks toward its centre by this much: the cracks
SEED = 7
# Cut planes (point, normal): uneven, so the chunks look broken, not sliced
CUTS = [
    ((0.06, 0.0, 0.0), (1.0, 0.18, 0.12)),
    ((0.0, -0.1, 0.0), (0.15, 1.0, -0.2)),
    ((0.0, 0.0, -0.18), (0.1, -0.08, 1.0)),
]


def lin(h):
    h = h.lstrip("#")
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(((v + 0.055) / 1.055) ** 2.4 if v > 0.04045 else v / 12.92 for v in c) + (1.0,)


def stone_material():
    """Sandstone: warm strata bands along z, mottling, a grainy bump; the
    freshly broken faces (material 1) are paler and rougher"""
    m = bpy.data.materials.get("M_FallAway") or bpy.data.materials.new("M_FallAway")
    m.use_nodes = True
    nt = m.node_tree; nt.nodes.clear()
    N = nt.nodes.new; L = nt.links.new
    tc = N("ShaderNodeTexCoord"); tc.location = (-1400, 0)
    # strata: wavy horizontal layers
    wn = N("ShaderNodeTexNoise"); wn.location = (-1200, 250); wn.inputs["Scale"].default_value = 2.5; wn.label = "Strata wobble"
    L(tc.outputs["Object"], wn.inputs["Vector"])
    mix = N("ShaderNodeVectorMath"); mix.operation = "MULTIPLY_ADD"; mix.location = (-1000, 200)
    mix.inputs[1].default_value = (0.25, 0.25, 0.12)
    L(wn.outputs["Color"], mix.inputs[0]); L(tc.outputs["Object"], mix.inputs[2])
    sep = N("ShaderNodeSeparateXYZ"); sep.location = (-850, 200); L(mix.outputs[0], sep.inputs[0])
    wave = N("ShaderNodeTexWave"); wave.location = (-700, 200); wave.label = "Strata"
    wave.wave_type = "BANDS"; wave.bands_direction = "Z"
    wave.inputs["Scale"].default_value = 1.3; wave.inputs["Distortion"].default_value = 4.0; wave.inputs["Detail"].default_value = 2
    wave.inputs["Detail Roughness"].default_value = 0.7
    L(mix.outputs[0], wave.inputs["Vector"])
    band = N("ShaderNodeValToRGB"); band.location = (-500, 200); band.label = "Strata colours"
    cr = band.color_ramp
    cr.interpolation = "EASE"
    cr.elements[0].color = lin("#b98a5c"); cr.elements[1].color = lin("#d7b086"); cr.elements[1].position = 0.75
    e = cr.elements.new(0.45); e.color = lin("#c99d70")
    e = cr.elements.new(0.92); e.color = lin("#b0805a")
    L(wave.outputs["Fac"], band.inputs[0])
    # mottling and darker weathering
    mo = N("ShaderNodeTexNoise"); mo.location = (-700, -50); mo.inputs["Scale"].default_value = 9; mo.inputs["Detail"].default_value = 6
    L(tc.outputs["Object"], mo.inputs["Vector"])
    mr = N("ShaderNodeMapRange"); mr.location = (-500, -50)
    mr.inputs["From Min"].default_value, mr.inputs["From Max"].default_value = 0.35, 0.75
    mr.inputs["To Min"].default_value, mr.inputs["To Max"].default_value = 0.0, 0.35
    L(mo.outputs["Fac"], mr.inputs["Value"])
    dark = N("ShaderNodeMix"); dark.data_type = "RGBA"; dark.blend_type = "MULTIPLY"; dark.location = (-300, 150); dark.label = "Weathering"
    dark.inputs[7].default_value = lin("#7a4a2a")
    L(mr.outputs[0], dark.inputs[0]); L(band.outputs["Color"], dark.inputs[6])
    # broken faces: paler, fresh stone
    fresh = N("ShaderNodeMix"); fresh.data_type = "RGBA"; fresh.location = (-120, 150); fresh.label = "Fresh break"
    fresh.inputs[7].default_value = lin("#3a2414")  # dark: the cracks read as gaps
    attr = N("ShaderNodeAttribute"); attr.attribute_name = "broken"; attr.attribute_type = "GEOMETRY"; attr.location = (-500, 380)
    fm = N("ShaderNodeMath"); fm.operation = "MULTIPLY"; fm.inputs[1].default_value = 0.85; fm.location = (-300, 380)
    L(attr.outputs["Fac"], fm.inputs[0]); L(fm.outputs[0], fresh.inputs[0])
    L(dark.outputs[2], fresh.inputs[6])
    # grain + pits bump
    gr = N("ShaderNodeTexNoise"); gr.location = (-700, -300); gr.inputs["Scale"].default_value = 60; gr.inputs["Detail"].default_value = 8
    L(tc.outputs["Object"], gr.inputs["Vector"])
    vo = N("ShaderNodeTexVoronoi"); vo.location = (-700, -520); vo.inputs["Scale"].default_value = 14; vo.label = "Pits"
    L(tc.outputs["Object"], vo.inputs["Vector"])
    pit = N("ShaderNodeMath"); pit.operation = "ADD"; pit.location = (-500, -400)
    L(gr.outputs["Fac"], pit.inputs[0]); L(vo.outputs["Distance"], pit.inputs[1])
    bump = N("ShaderNodeBump"); bump.location = (-300, -300); bump.inputs["Strength"].default_value = 0.35; bump.inputs["Distance"].default_value = 0.02
    L(pit.outputs[0], bump.inputs["Height"])
    b = N("ShaderNodeBsdfPrincipled"); b.location = (100, 0)
    b.inputs["Roughness"].default_value = 0.92
    L(fresh.outputs[2], b.inputs["Base Color"]); L(bump.outputs["Normal"], b.inputs["Normal"])
    o = N("ShaderNodeOutputMaterial"); o.location = (400, 0); L(b.outputs[0], o.inputs["Surface"])
    return m


def chunk(signs):
    """The part of the unit cube on the given side of each cut plane"""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for (p, n), s in zip(CUTS, signs):
        nv = Vector(n).normalized() * s
        geom = bm.verts[:] + bm.edges[:] + bm.faces[:]
        res = bmesh.ops.bisect_plane(bm, geom=geom, plane_co=p, plane_no=nv, clear_outer=True)
        edges = [e for e in res["geom_cut"] if isinstance(e, bmesh.types.BMEdge)]
        if edges:
            bmesh.ops.contextual_create(bm, geom=edges)
    if len(bm.verts) < 4:
        bm.free(); return None
    return bm


def build():
    old = bpy.data.objects.get(NAME)
    if old: bpy.data.objects.remove(old, do_unlink=True)
    rnd = random.Random(SEED)
    out = bmesh.new()
    for i in range(8):
        signs = [1 if i & (1 << k) else -1 for k in range(3)]
        bm = chunk(signs)
        if not bm: continue
        c = sum((v.co for v in bm.verts), Vector()) / len(bm.verts)
        # shrink toward its centre (the gap), and knock it a hair out of true
        jitter = Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(-1, 1))) * 0.004
        for v in bm.verts:
            d = v.co - c
            v.co = c + d * (1 - GAP / max(0.05, d.length)) + jitter
        me = bpy.data.meshes.new("tmp"); bm.to_mesh(me); bm.free()
        out.from_mesh(me); bpy.data.meshes.remove(me)
    me = bpy.data.meshes.new(NAME); out.to_mesh(me); out.free()
    # broken faces: the ones not on the cube's outside (they face into a crack)
    br = me.attributes.new("broken", "FLOAT", "FACE")
    for f in me.polygons:
        c, n = f.center, f.normal
        outside = any(abs(n[k]) > 0.97 and abs(c[k]) > 0.46 for k in range(3))
        br.data[f.index].value = 0.0 if outside else 1.0
    me.materials.append(stone_material())
    ob = bpy.data.objects.new(NAME, me)
    bpy.data.collections["Floors"].objects.link(ob)
    ob.location = AT
    bev = ob.modifiers.new("chipped edges", "BEVEL"); bev.width = 0.025; bev.segments = 2; bev.limit_method = "ANGLE"
    sub = ob.modifiers.new("detail", "SUBSURF"); sub.levels = sub.render_levels = 2; sub.subdivision_type = "SIMPLE"
    tex = bpy.data.textures.get("FallAway_chips") or bpy.data.textures.new("FallAway_chips", "VORONOI")
    tex.noise_scale = 0.18
    dsp = ob.modifiers.new("chips", "DISPLACE"); dsp.texture = tex; dsp.strength = -0.02; dsp.mid_level = 0.0; dsp.texture_coords = "OBJECT"
    for p in me.polygons: p.use_smooth = False
    return ob


build()


# ---------------------------------------------------------------------------
# Game version (PR #50 feedback): no cracks, the sand block's own surface.
# Cut the baked sand block (EXP_block-sand: its UVs and GLB_block-sand
# material) along the same planes into flush chunks, so it looks exactly like
# a sand block until it comes apart. The new inside faces get the sand top's
# texture. Exports public/block-fallaway.glb: fall_away > fall_chunk_<n>.
def build_game(public):
    src = bpy.data.objects["EXP_block-sand"]
    uv_top = (0.351, 0.649, 0.527, 0.973)  # the top face's region of the sand atlas
    ex = bpy.data.collections["Export"]
    for o in list(ex.objects):
        if o.name.startswith("fall_chunk_") or o.name == "fall_away":
            bpy.data.objects.remove(o, do_unlink=True)
    root = bpy.data.objects.new("fall_away", None); ex.objects.link(root)
    parts = []
    # smaller pieces: two uneven cuts per axis, up to 27 chunks
    cuts = [
        [((-0.17, 0, 0), (1.0, 0.15, 0.1)), ((0.16, 0, 0), (1.0, -0.12, 0.18))],
        [((0, -0.15, 0), (0.12, 1.0, -0.15)), ((0, 0.18, 0), (-0.18, 1.0, 0.1))],
        [((0, 0, -0.16), (0.1, -0.1, 1.0)), ((0, 0, 0.17), (-0.12, 0.14, 1.0))],
    ]
    for i in range(27):
        cell = (i % 3, (i // 3) % 3, i // 9)
        keep = []  # (plane, side): keep the part on the side of each plane
        for ax in range(3):
            lo, hi = cuts[ax]
            if cell[ax] == 0: keep.append((lo, -1))
            elif cell[ax] == 1: keep += [(lo, 1), (hi, -1)]
            else: keep.append((hi, 1))
        bm = bmesh.new(); bm.from_mesh(src.data)
        uv = bm.loops.layers.uv.active
        for (p, n), s in keep:
            geom = bm.verts[:] + bm.edges[:] + bm.faces[:]
            # clear_outer drops the side the normal points to: point it away from the kept side
            res = bmesh.ops.bisect_plane(bm, geom=geom, plane_co=p, plane_no=Vector(n).normalized() * -s, clear_outer=True)
            edges = [e for e in res["geom_cut"] if isinstance(e, bmesh.types.BMEdge)]
            if edges:
                for f in bmesh.ops.contextual_create(bm, geom=edges)["faces"]:
                    f.material_index = 0
                    nrm = f.normal
                    ax = max(range(3), key=lambda k: abs(nrm[k]))
                    a, b = [k for k in range(3) if k != ax]
                    for l in f.loops:
                        u = (l.vert.co[a] + 0.5); v = (l.vert.co[b] + 0.5)
                        l[uv].uv = (uv_top[0] + u * (uv_top[1] - uv_top[0]), uv_top[2] + v * (uv_top[3] - uv_top[2]))
        if len(bm.verts) < 4:
            bm.free(); continue
        c = sum((v.co for v in bm.verts), Vector()) / len(bm.verts)
        for v in bm.verts: v.co -= c
        me = bpy.data.meshes.new(f"fall_chunk_{i}"); bm.to_mesh(me); bm.free()
        me.materials.append(src.data.materials[0])
        o = bpy.data.objects.new(f"fall_chunk_{i}", me); ex.objects.link(o)
        o.location = c; o.parent = root
        parts.append(o)
    vl = bpy.context.view_layer
    prev = ex.hide_viewport; ex.hide_viewport = False
    lc = vl.layer_collection.children.get("Export"); prev_ex = lc.exclude; lc.exclude = False
    for o in vl.objects: o.select_set(False)
    root.select_set(True); vl.objects.active = root
    for o in parts: o.select_set(True)
    bpy.ops.export_scene.gltf(filepath=public + "block-fallaway.glb", export_format="GLB", use_selection=True, use_active_scene=True,
        export_image_format="JPEG", export_jpeg_quality=82, export_cameras=False, export_lights=False, export_apply=True)
    ex.hide_viewport = prev; lc.exclude = prev_ex
    return parts
