# Volcanic ancient ocean (issue #54): a layered-earth block and a hot mud pool
# hazard, in kula_assets.blend. Palette and patterns from the issue's painted-
# desert panorama: swirling contour layers of cream, lilac-grey, mauve, dusty
# pink, rust and red-brown, stepped like eroded ledges, a rare teal seam.
#
# Run headless, one step at a time (each saves the file):
#   Blender -b kula_assets.blend --python volcanic.py -- <step> [bake dir]
# steps:
#   block       Block_Strata (Floors): bevelled cube with M_Strata, procedural
#   pool        HZ_MudPool sources (Hazards): pool_base_src (block with a basin),
#               pool_mud_src (the hot mud surface), pool_blob_src (a spat glob)
#   bake        bakes them and builds the export objects: EXP_block-strata ->
#               public/block-strata.glb; pool_base, pool_mud, pool_blob ->
#               public/hazard-mudpool.glb
# Materials are node trees you can edit in Blender; re-run "bake" after.
import bpy, bmesh, math, os, sys
from mathutils import Vector

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
STEP = argv[0] if argv else "block"
BLEND_DIR = os.path.dirname(bpy.data.filepath)
BAKES = argv[1] if len(argv) > 1 else os.path.join(BLEND_DIR, "bakes")
PUBLIC = os.path.normpath(os.path.join(BLEND_DIR, "..", "..", "public"))

# from the reference image
PALETTE = {
    "cream": "#e9dccb", "lilac": "#b7aab8", "mauve": "#8c6e86", "pink": "#c58e86",
    "rust": "#a5503b", "redbrown": "#6e3a34", "slate": "#6d6a74", "ochre": "#c69a5c",
    "teal": "#5f9e98",
}
# the layer sequence, bottom to top of one cycle (position 0..1 of a band cycle)
LAYERS = [
    (0.00, "lilac"), (0.12, "slate"), (0.2, "lilac"), (0.3, "cream"), (0.36, "pink"),
    (0.44, "rust"), (0.55, "redbrown"), (0.62, "rust"), (0.68, "pink"), (0.72, "teal"),
    (0.735, "lilac"), (0.8, "mauve"), (0.88, "cream"), (0.94, "ochre"), (1.0, "lilac"),
]


def lin(h):
    h = h.lstrip("#")
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(((v + 0.055) / 1.055) ** 2.4 if v > 0.04045 else v / 12.92 for v in c) + (1.0,)


class N:
    """Small node-building helper."""
    def __init__(self, nt):
        self.nt = nt
        self.x = -1600

    def add(self, kind, **kw):
        n = self.nt.nodes.new(kind)
        n.location = (self.x, 0)
        self.x += 180
        for k, v in kw.items():
            if hasattr(n, k) and not k[0].isupper():
                setattr(n, k, v)
            else:
                n.inputs[k].default_value = v
        return n

    def link(self, a, b):
        self.nt.links.new(a, b)

    def m(self, op, a, b=None, c=None, clamp=False):
        n = self.add("ShaderNodeMath", operation=op, use_clamp=clamp)
        for i, x in enumerate((a, b, c)):
            if x is None: continue
            if isinstance(x, (int, float)): n.inputs[i].default_value = x
            else: self.link(x, n.inputs[i])
        return n.outputs[0]

    def smooth(self, x, lo, hi):
        n = self.add("ShaderNodeMapRange", interpolation_type="SMOOTHSTEP")
        self.link(x, n.inputs["Value"])
        n.inputs["From Min"].default_value, n.inputs["From Max"].default_value = lo, hi
        return n.outputs["Result"]

    def ramp(self, x, stops, interp="LINEAR"):
        n = self.add("ShaderNodeValToRGB")
        cr = n.color_ramp
        cr.interpolation = interp
        while len(cr.elements) > 1: cr.elements.remove(cr.elements[-1])
        cr.elements[0].position, cr.elements[0].color = stops[0][0], lin(stops[0][1])
        for p, c in stops[1:]:
            cr.elements.new(p).color = lin(c)
        self.link(x, n.inputs["Fac"])
        return n.outputs["Color"]

    def mixc(self, f, a, b):
        n = self.add("ShaderNodeMix", data_type="RGBA")
        socks = [i for i in n.inputs if i.type == "RGBA"]
        for s, v in ((n.inputs["Factor"], f), (socks[0], a), (socks[1], b)):
            if isinstance(v, (int, float, tuple)): s.default_value = v
            else: self.link(v, s)
        return [o for o in n.outputs if o.type == "RGBA"][0]

    def noise(self, vec, scale, detail=4.0, rough=0.55, dist=0.0, w=None):
        n = self.add("ShaderNodeTexNoise", Scale=scale, Detail=detail, Roughness=rough, Distortion=dist)
        if w is not None:
            n.noise_dimensions = "4D"
            n.inputs["W"].default_value = w
        self.link(vec, n.inputs["Vector"])
        return n


def new_mat(name):
    m = bpy.data.materials.get(name)
    if m:
        m.node_tree.nodes.clear()
    else:
        m = bpy.data.materials.new(name)
        m.use_nodes = True
        m.node_tree.nodes.clear()
    return m, N(m.node_tree)


# ------------------------------------------------------------------ strata
def strata_shader(g, seed=0.0, cycles=7.0):
    """Layered earth: contour bands of a warped noise field, stepped like ledges.
    Returns (base colour, roughness, height) sockets. Object coordinates, so the
    same pattern runs over every face and round the bevels."""
    tc = g.add("ShaderNodeTexCoord")
    p = tc.outputs["Object"]
    # domain warp, for the swirls
    warp = g.noise(p, 1.3, 3.0, 0.5, w=seed)
    wv = g.add("ShaderNodeVectorMath", operation="SUBTRACT")
    g.link(warp.outputs["Color"], wv.inputs[0]); wv.inputs[1].default_value = (0.5, 0.5, 0.5)
    ws = g.add("ShaderNodeVectorMath", operation="SCALE"); g.link(wv.outputs[0], ws.inputs[0]); ws.inputs["Scale"].default_value = 0.9
    pw = g.add("ShaderNodeVectorMath", operation="ADD"); g.link(p, pw.inputs[0]); g.link(ws.outputs[0], pw.inputs[1])
    # the field whose contours are the layers: tilted, near-parallel beds,
    # folded by broad swells, with a little detail. Where a face cuts the beds
    # at a slant they show as swirls, like an eroded surface.
    sep = g.add("ShaderNodeSeparateXYZ"); g.link(pw.outputs[0], sep.inputs[0])
    beds = g.m("ADD", g.m("MULTIPLY", sep.outputs["Z"], 0.55), g.m("MULTIPLY", sep.outputs["X"], 0.18))
    beds = g.m("ADD", beds, g.m("MULTIPLY", sep.outputs["Y"], 0.1))
    f1 = g.noise(pw.outputs[0], 0.7, 2.0, 0.4, w=seed + 3.1)
    f2 = g.noise(pw.outputs[0], 2.6, 2.0, 0.45, w=seed + 7.7)
    field = g.m("ADD", beds, g.m("MULTIPLY", f1.outputs["Fac"], 0.7))
    field = g.m("ADD", field, g.m("MULTIPLY", f2.outputs["Fac"], 0.08))
    t = g.m("MULTIPLY", field, cycles)
    band = g.m("FRACT", t)  # position within a band cycle
    col = g.ramp(band, [(pos, PALETTE[c]) for pos, c in LAYERS])
    # fine laminations inside each layer
    lam = g.m("SINE", g.m("MULTIPLY", t, 60.0))
    lam = g.m("MULTIPLY_ADD", lam, 0.08, 0.92)
    tint = g.add("ShaderNodeMix", data_type="RGBA", blend_type="MULTIPLY")
    tint.inputs["Factor"].default_value = 1.0
    cs = [i for i in tint.inputs if i.type == "RGBA"]
    g.link(col, cs[0]); g.link(g.add("ShaderNodeCombineColor").outputs[0], cs[1])
    comb = cs[1].links[0].from_node
    for ch in ("Red", "Green", "Blue"): g.link(lam, comb.inputs[ch])
    col = [o for o in tint.outputs if o.type == "RGBA"][0]
    # broad zones: some areas grey-lilac, others rust-red, as in the reference
    zone = g.noise(p, 0.6, 2.0, 0.5, w=seed + 19.0)
    zf = zone.outputs["Fac"]
    col = g.mixc(g.m("MULTIPLY", g.smooth(zf, 0.5, 0.65), 0.35), col, lin("#a85a44"))
    col = g.mixc(g.m("MULTIPLY", g.m("SUBTRACT", 1.0, g.smooth(zf, 0.35, 0.5)), 0.3), col, lin("#9a90a2"))
    # weathering: blotchy pale dust and dark grime
    dust = g.noise(p, 6.0, 6.0, 0.6, w=seed + 11.0)
    col = g.mixc(g.m("MULTIPLY", g.smooth(dust.outputs["Fac"], 0.55, 0.75), 0.35), col, lin("#efe4d6"))
    grime = g.noise(p, 14.0, 4.0, 0.6, w=seed + 13.0)
    col = g.mixc(g.m("MULTIPLY", g.smooth(grime.outputs["Fac"], 0.6, 0.8), 0.3), col, lin("#4a3436"))
    # ledges: each band a step, softer layers worn back
    steps = g.m("ADD", g.m("FLOOR", t), g.smooth(band, 0.82, 1.0))
    soft = g.m("MULTIPLY", g.smooth(band, 0.2, 0.32), g.m("SUBTRACT", 1.0, g.smooth(band, 0.36, 0.48)))
    grit = g.noise(p, 40.0, 4.0, 0.6, w=seed + 17.0)
    # height in metres (bump distance 1): ~4 mm ledges, worn soft layers
    h = g.m("ADD", g.m("MULTIPLY", steps, 0.004), g.m("MULTIPLY", soft, -0.003))
    h = g.m("ADD", h, g.m("MULTIPLY", grit.outputs["Fac"], 0.0015))
    rough = g.m("ADD", 0.72, g.m("MULTIPLY", dust.outputs["Fac"], 0.2))
    return col, rough, h


def finish(g, col, rough, h, bump_dist=0.02, emit=None, emit_strength=0.0):
    bump = g.add("ShaderNodeBump", Strength=1.0, Distance=bump_dist)
    g.link(h, bump.inputs["Height"])
    p = g.add("ShaderNodeBsdfPrincipled")
    g.link(col, p.inputs["Base Color"]); g.link(rough, p.inputs["Roughness"]); g.link(bump.outputs[0], p.inputs["Normal"])
    if emit is not None:
        g.link(emit, p.inputs["Emission Color"])
        p.inputs["Emission Strength"].default_value = emit_strength
    out = g.add("ShaderNodeOutputMaterial")
    g.link(p.outputs[0], out.inputs["Surface"])
    return p


def strata_material():
    m, g = new_mat("M_Strata")
    col, rough, h = strata_shader(g, 0.0)
    finish(g, col, rough, h, 1.0)
    return m


# ------------------------------------------------------------------ mud
def mud_shader(g, seed=0.0):
    """Hot volcanic mud: dark, glossy, bubbling, with faint glowing cracks."""
    tc = g.add("ShaderNodeTexCoord")
    p = tc.outputs["Object"]
    swirl = g.noise(p, 3.0, 4.0, 0.55, dist=1.5, w=seed)
    col = g.ramp(swirl.outputs["Fac"], [(0.3, "#2a1e1c"), (0.5, "#4a342c"), (0.65, "#6e4a3a"), (0.8, "#8c5e48")])
    # crusted cracks, with heat showing through
    vor = g.add("ShaderNodeTexVoronoi", feature="DISTANCE_TO_EDGE", Scale=18.0, Randomness=1.0)
    wp = g.add("ShaderNodeVectorMath", operation="ADD"); g.link(p, wp.inputs[0]); g.link(swirl.outputs["Color"], wp.inputs[1])
    g.link(wp.outputs[0], vor.inputs["Vector"])
    crack = g.m("SUBTRACT", 1.0, g.smooth(vor.outputs["Distance"], 0.0, 0.025))
    heat = g.m("MULTIPLY", crack, g.smooth(swirl.outputs["Fac"], 0.42, 0.62))
    emit = g.ramp(heat, [(0.0, "#000000"), (0.5, "#a02808"), (1.0, "#ff7a2a")])
    col = g.mixc(g.m("MULTIPLY", heat, 0.8), col, lin("#c0481a"))
    # bubbles: round domes
    bub = g.add("ShaderNodeTexVoronoi", feature="F1", Scale=14.0)
    g.link(p, bub.inputs["Vector"])
    dome = g.m("SUBTRACT", 1.0, g.smooth(bub.outputs["Distance"], 0.0, 0.32))
    h = g.m("ADD", g.m("MULTIPLY", dome, 0.03), g.m("MULTIPLY", swirl.outputs["Fac"], 0.02))
    h = g.m("SUBTRACT", h, g.m("MULTIPLY", crack, 0.01))
    rough = g.m("ADD", 0.18, g.m("MULTIPLY", crack, 0.5))
    return col, rough, h, emit


def mud_material():
    m, g = new_mat("M_HotMud")
    col, rough, h, emit = mud_shader(g)
    finish(g, col, rough, h, 0.01, emit, 1.0)
    return m


def pool_base_material():
    """Strata stone, stained with mud inside the basin and splashed round the rim."""
    m, g = new_mat("M_MudPoolBase")
    col, rough, h = strata_shader(g, 21.0)
    tc = g.add("ShaderNodeTexCoord")
    sep = g.add("ShaderNodeSeparateXYZ"); g.link(tc.outputs["Object"], sep.inputs[0])
    r = g.add("ShaderNodeVectorMath", operation="LENGTH")
    cxy = g.add("ShaderNodeCombineXYZ"); g.link(sep.outputs["X"], cxy.inputs["X"]); g.link(sep.outputs["Y"], cxy.inputs["Y"])
    g.link(cxy.outputs[0], r.inputs[0])
    rr = r.outputs["Value"]
    splat = g.noise(tc.outputs["Object"], 9.0, 5.0, 0.6, w=5.0)
    inside = g.m("MULTIPLY", g.m("SUBTRACT", 1.0, g.smooth(rr, 0.33, 0.36)), g.m("SUBTRACT", 1.0, g.smooth(sep.outputs["Z"], 0.47, 0.49)))
    ring = g.m("MULTIPLY", g.m("SUBTRACT", 1.0, g.smooth(rr, 0.36, 0.5)), g.smooth(splat.outputs["Fac"], 0.45, 0.6))
    stain = g.m("MAXIMUM", inside, ring)
    col = g.mixc(stain, col, lin("#3a2824"))
    rough_out = g.m("ADD", g.m("MULTIPLY", stain, -0.45), 0.78)
    finish(g, col, rough_out, h, 1.0)
    return m


# ------------------------------------------------------------------ meshes
def coll(name, parent):
    c = bpy.data.collections.get(name)
    if not c:
        c = bpy.data.collections.new(name)
        bpy.data.collections[parent].children.link(c)
    return c


def replace_object(name, mesh, collection, loc):
    old = bpy.data.objects.get(name)
    if old: bpy.data.objects.remove(old)
    ob = bpy.data.objects.new(name, mesh)
    ob.location = loc
    collection.objects.link(ob)
    return ob


def bevel_cube_mesh(name):
    """The floor blocks' bevelled cube, with its BakeUV layout (3 x 2 faces)."""
    me = bpy.data.objects["Block_Mud"].data.copy()
    me.name = name
    me.materials.clear()
    return me


def smart_uv(ob, uv="UVMap", margin=0.02):
    me = ob.data
    if uv not in me.uv_layers: me.uv_layers.new(name=uv)
    me.uv_layers.active = me.uv_layers[uv]
    vl = bpy.context.view_layer
    for o in vl.objects: o.select_set(False)
    vl.objects.active = ob
    ob.select_set(True)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(island_margin=margin)
    bpy.ops.object.mode_set(mode="OBJECT")


def evaluated_copy(ob, name):
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
    me.name = name
    return me


def step_block():
    me = bevel_cube_mesh("Block_Strata")
    me.materials.append(strata_material())
    ob = replace_object("Block_Strata", me, bpy.data.collections["Floors"], (6.4, 0.0, 0.5))
    return ob


def step_pool():
    c = coll("HZ_MudPool", "Hazards")
    at = Vector((16.0, 46.0, 0.0))
    # base: the block with a round basin cut in its top
    tmp = replace_object("tmp_block", bevel_cube_mesh("tmp_block"), c, at + Vector((0, 0, 0.5)))
    cut = bpy.data.meshes.new("tmp_cut")
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=64, radius1=0.34, radius2=0.36, depth=0.2)
    bmesh.ops.translate(bm, verts=bm.verts, vec=(0, 0, 0.5))  # basin 0.1 deep
    bm.to_mesh(cut); bm.free()
    cutter = replace_object("tmp_cutter", cut, c, tmp.location)
    mod = tmp.modifiers.new("basin", "BOOLEAN")
    mod.operation, mod.object, mod.solver = "DIFFERENCE", cutter, "EXACT"
    bev = tmp.modifiers.new("lip", "BEVEL")
    bev.width, bev.segments, bev.limit_method, bev.angle_limit = 0.012, 3, "ANGLE", math.radians(40)
    base_me = evaluated_copy(tmp, "pool_base_src")
    bpy.data.objects.remove(tmp); bpy.data.objects.remove(cutter)
    bpy.data.meshes.remove(cut)
    base_me.materials.clear()
    base_me.materials.append(pool_base_material())
    for l in list(base_me.uv_layers): base_me.uv_layers.remove(l)
    base = replace_object("pool_base_src", base_me, c, at + Vector((0, 0, 0.5)))
    smart_uv(base)
    # mud surface: a gently domed disc just below the rim
    mud = bpy.data.meshes.new("pool_mud_src")
    bm = bmesh.new()
    bmesh.ops.create_circle(bm, cap_ends=True, segments=64, radius=0.345)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bmesh.ops.subdivide_edges(bm, edges=bm.edges, cuts=3, use_grid_fill=True)
    for v in bm.verts:
        r = (v.co.x ** 2 + v.co.y ** 2) ** 0.5
        v.co.z = 0.012 * max(0.0, 1 - (r / 0.345) ** 2)
    bm.to_mesh(mud); bm.free()
    mud.materials.append(mud_material())
    for p in mud.polygons: p.use_smooth = True
    mo = replace_object("pool_mud_src", mud, c, at + Vector((0, 0, 0.5 + 0.44)))
    smart_uv(mo)
    # a glob of spat mud: a lumpy, slightly stretched ball
    blob = bpy.data.meshes.new("pool_blob_tmp")
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=4, radius=0.09)
    bm.to_mesh(blob); bm.free()
    bo = replace_object("tmp_blob", blob, c, at + Vector((0, 0, 1.4)))
    tex = bpy.data.textures.get("T_BlobLumps") or bpy.data.textures.new("T_BlobLumps", "CLOUDS")
    tex.noise_scale = 0.06
    disp = bo.modifiers.new("lumps", "DISPLACE")
    disp.texture, disp.strength, disp.mid_level = tex, 0.04, 0.5
    blob_me = evaluated_copy(bo, "pool_blob_src")
    bpy.data.objects.remove(bo); bpy.data.meshes.remove(blob)
    blob_me.transform(__import__("mathutils").Matrix.Diagonal((1, 1, 1.25, 1)))
    for p in blob_me.polygons: p.use_smooth = True
    blob_me.materials.append(bpy.data.materials["M_HotMud"])
    bl = replace_object("pool_blob_src", blob_me, c, at + Vector((0, 0, 1.4)))
    smart_uv(bl)


# ------------------------------------------------------------------ bake + export
def bake(ob, mat, prefix, size, uv, emit=False):
    """Bake mat on ob (through uv) into prefix_diffuse/roughness/normal[/emit]."""
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.samples = 16
    sc.cycles.device = "GPU"
    os.makedirs(BAKES, exist_ok=True)
    me = ob.data
    me.uv_layers.active = me.uv_layers[uv]
    vl = bpy.context.view_layer
    for o in vl.objects: o.select_set(False)
    vl.objects.active = ob
    ob.select_set(True)
    imgs = {}
    kinds = [("diffuse", "DIFFUSE", "sRGB"), ("roughness", "ROUGHNESS", "Non-Color"), ("normal", "NORMAL", "Non-Color")]
    if emit: kinds.append(("emit", "EMIT", "sRGB"))
    for kind, bt, cs in kinds:
        name = f"{prefix}_{kind}"
        img = bpy.data.images.get(name)
        if img: bpy.data.images.remove(img)
        img = bpy.data.images.new(name, size[0], size[1], alpha=False)
        img.colorspace_settings.name = cs
        node = mat.node_tree.nodes.new("ShaderNodeTexImage")
        node.image = img
        mat.node_tree.nodes.active = node
        if bt == "DIFFUSE":
            bpy.ops.object.bake(type=bt, pass_filter={"COLOR"}, margin=8, use_clear=True)
        else:
            bpy.ops.object.bake(type=bt, margin=8, use_clear=True)
        mat.node_tree.nodes.remove(node)
        img.filepath_raw = os.path.join(BAKES, name + ".png")
        img.file_format = "PNG"
        img.save()
        imgs[kind] = img
        print("baked", name)
    return imgs


def glb_material(name, imgs, emit_strength=0.0):
    m, g = new_mat(name)
    p = g.add("ShaderNodeBsdfPrincipled")
    out = g.add("ShaderNodeOutputMaterial")
    g.link(p.outputs[0], out.inputs["Surface"])
    d = g.add("ShaderNodeTexImage"); d.image = imgs["diffuse"]; g.link(d.outputs["Color"], p.inputs["Base Color"])
    r = g.add("ShaderNodeTexImage"); r.image = imgs["roughness"]; g.link(r.outputs["Color"], p.inputs["Roughness"])
    n = g.add("ShaderNodeTexImage"); n.image = imgs["normal"]
    nm = g.add("ShaderNodeNormalMap"); g.link(n.outputs["Color"], nm.inputs["Color"]); g.link(nm.outputs[0], p.inputs["Normal"])
    if "emit" in imgs:
        e = g.add("ShaderNodeTexImage"); e.image = imgs["emit"]
        g.link(e.outputs["Color"], p.inputs["Emission Color"])
        p.inputs["Emission Strength"].default_value = emit_strength
    return m


def export_object(src, name, imgs, uv, emit_strength=0.0):
    me = src.data.copy()
    me.name = name
    for l in list(me.uv_layers):
        if l.name != uv: me.uv_layers.remove(l)
    me.uv_layers[0].name = "UVMap"
    me.materials.clear()
    me.materials.append(glb_material("GLB_" + name.replace("EXP_", ""), imgs, emit_strength))
    ob = replace_object(name, me, bpy.data.collections["Export"], (0, 0, 0))
    ob.hide_render = True
    return ob


def export_glb(objs, path):
    """Exports just objs, from a scene of their own (so nothing else that
    happens to be selected in the file comes along)."""
    tmp = bpy.data.scenes.new("tmp_export")
    for o in objs:
        tmp.collection.objects.link(o)
        o.hide_render = False
    with bpy.context.temp_override(scene=tmp, view_layer=tmp.view_layers[0]):
        bpy.ops.export_scene.gltf(filepath=path, use_active_scene=True, use_selection=False, export_format="GLB",
                                  export_image_format="JPEG", export_yup=True, export_apply=True)
    for o in objs: o.hide_render = True
    bpy.data.scenes.remove(tmp)
    print("exported", path)


def step_bake():
    hz = bpy.data.collections["Hazards"]
    hz_render = hz.hide_render
    hz.hide_render = False  # the bake needs the sources renderable
    try:
        _bake_all()
    finally:
        hz.hide_render = hz_render


def _bake_all():
    # every bake first, then the exports (an export swaps the active scene)
    blk = bpy.data.objects["Block_Strata"]
    imgs = bake(blk, blk.data.materials[0], "strata", (1536, 1024), "BakeUV")
    exp = export_object(blk, "EXP_block-strata", imgs, "BakeUV")
    parts = []
    for src, name, size, emit, strength in (
        ("pool_base_src", "pool_base", (1024, 1024), False, 0.0),
        ("pool_mud_src", "pool_mud", (1024, 1024), True, 1.0),
        ("pool_blob_src", "pool_blob", (512, 512), True, 1.0),
    ):
        ob = bpy.data.objects[src]
        imgs = bake(ob, ob.data.materials[0], "hz_" + name, size, "UVMap", emit)
        e = export_object(ob, name, imgs, "UVMap", strength)
        # sit like the pit parts: the block centred on the origin
        e.location = ob.location - Vector((16.0, 46.0, 0.5))
        parts.append(e)
    export_glb([exp], os.path.join(PUBLIC, "block-strata.glb"))
    export_glb(parts, os.path.join(PUBLIC, "hazard-mudpool.glb"))


def step_preview(path):
    """Renders the sources (procedural, before baking) on a little stage:
    3 x 3 strata blocks, turned different ways, with the mud pool in the
    middle and a glob in the air. Nothing is saved."""
    import random
    sc = bpy.data.scenes.new("tmp_preview")
    sc.render.engine = "CYCLES"; sc.cycles.samples = 64; sc.cycles.device = "GPU"
    sc.render.resolution_x, sc.render.resolution_y = 1600, 1000
    sc.view_settings.view_transform = "AgX"
    w = bpy.data.worlds.new("tmp_preview"); w.use_nodes = True
    w.node_tree.nodes["Background"].inputs["Color"].default_value = lin("#b9a8c0")
    w.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.6
    sc.world = w
    rnd = random.Random(4)
    blk = bpy.data.objects["Block_Strata"]
    for i in range(-1, 2):
        for j in range(-1, 2):
            if i == 0 and j == 0:
                for nm in ("pool_base_src", "pool_mud_src"):
                    src = bpy.data.objects.get(nm)
                    if src:
                        o = bpy.data.objects.new("pv_" + nm, src.data); sc.collection.objects.link(o)
                        o.location = (0, 0, 0.5 + (0.44 if "mud" in nm else 0))
                continue
            o = bpy.data.objects.new(f"pv_{i}{j}", blk.data); sc.collection.objects.link(o)
            o.location = (i * 1.0, j * 1.0, 0.5)
            o.rotation_euler = (rnd.choice((0, 1, 2, 3)) * math.pi / 2, rnd.choice((0, 1)) * math.pi / 2, rnd.choice((0, 1, 2, 3)) * math.pi / 2)
    # a taller column and a glob in the air
    for k in range(2):
        o = bpy.data.objects.new(f"pv_col{k}", blk.data); sc.collection.objects.link(o)
        o.location = (1.0, 1.0, 1.5 + k); o.rotation_euler = (k * math.pi / 2, 0, k)
    src = bpy.data.objects.get("pool_blob_src")
    if src:
        o = bpy.data.objects.new("pv_blob", src.data); sc.collection.objects.link(o); o.location = (0.05, -0.1, 1.55)
    sun = bpy.data.lights.new("tmp_sun", "SUN"); sun.energy = 3.5; sun.angle = math.radians(3)
    so = bpy.data.objects.new("tmp_sun", sun); so.rotation_euler = (math.radians(50), 0, math.radians(30)); sc.collection.objects.link(so)
    cd = bpy.data.cameras.new("tmp_cam"); cd.lens = 40
    cam = bpy.data.objects.new("tmp_cam", cd); sc.collection.objects.link(cam)
    cam.location = (2.6, -3.4, 3.0)
    d = Vector((0, 0, 0.8)) - cam.location
    cam.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()
    sc.camera = cam
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True, scene=sc.name)
    print("preview", path)


if __name__ == "__main__":
    if STEP == "preview":
        step_preview(argv[1])
    else:
        {"block": step_block, "pool": step_pool, "bake": step_bake}[STEP]()
        bpy.ops.wm.save_mainfile()
    print("saved", bpy.data.filepath, "after", STEP)
