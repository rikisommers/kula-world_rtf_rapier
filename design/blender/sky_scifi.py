# 70s sci-fi scape for the sand theme, leaning Moebius (issue #46): scene
# "Sky sand 70s" in kula_skies.blend. Run skies.py first (it defines the
# world builder this reuses). Re-running rebuilds this scene.
# Direction so far (PR #47): Moebius - pale, clean, flat colour; the level is
# high up and the land falls away below; a small planet, no rings; few
# landforms; keep the floating rocks; no structures.
#   - pale sky: mint / turquoise overhead -> cream at the horizon, a white sun,
#     a few flat hard-edged clouds
#   - the land ~500 m below, hazing into the horizon
#   - a handful of buttes and two spires rising from far below
#   - floating rocks around the level, at its height
#   - a small banded planet
#   - shading in flat bands (2-3 tones) with dark outlines (an inverted hull,
#     so it works in the 360 panorama too)
import bpy, math, random

THEME = "sand70s"
SUN = (1.0, 0.3, 0.35)  # direction (z up)
BELOW = 500.0  # how far down the land is (m)
LINE = "#3b2c3e"  # outline colour (moebius)

# Looks to try. STYLE picks one; the rest of the scene is the same.
#   moebius: pale, flat tones with hard steps, dark outlines (round 2)
#   foss:    bold, saturated, airbrushed: smooth shading with strong contrast,
#            hot lit sides, deep blue shadows, a bright rim light (round 3)
STYLES = {
    "moebius": dict(
        horizon="#f6e8cc", smooth=False, outlines=True, rim=None,
        sky=[(0.0, "#d9a68e"), (0.44, "#e6bfa6"), (0.5, "#f6e8cc"), (0.56, "#e4efd8"), (0.7, "#b9e0d6"), (1.0, "#7cc4c4")],
        sun_color="#fffdf2", sun_size=0.045, glow=0.35,
        clouds=0.18, cloud_scale=0.45, cloud_lit="#fffaf0", cloud_shade="#e2d2e2", hard_clouds=True,
        land=["#e2b590", "#cf9a86"], dunes=True,
        rock=[(0.0, "#8f7095"), (0.42, "#d99c7e"), (0.6, "#f4d4a6")], rock_haze=0.15,
        butte=[(0.0, "#a98aa6"), (0.42, "#d6a48e"), (0.62, "#f0cfa8")], butte_haze=0.45,
        planet=["#f2d8c0", "#e8b8a8", "#f6e6d0", "#d9c0d8", "#f6e6d0"], planet_night="#c4b4d8", planet_sky="#b9e0d6"),
    "foss": dict(
        horizon="#ffb347", smooth=True, outlines=False, rim="#7fe8ff",
        sky=[(0.0, "#3a1420"), (0.44, "#8a3a22"), (0.5, "#ffc35a"), (0.53, "#ff7a2a"), (0.6, "#c8406a"),
             (0.68, "#1f6fa8"), (0.82, "#0d3f8c"), (1.0, "#06184a")],
        sun_color="#fff3c0", sun_size=0.05, glow=1.6,
        clouds=0.3, cloud_scale=0.4, cloud_lit="#ffb070", cloud_shade="#2a3a7a", hard_clouds=False,
        land=["#5a1e1a", "#7a2e1e"], dunes=False,
        rock=[(0.0, "#1a1440"), (0.35, "#3a2a6a"), (0.55, "#c0502a"), (0.8, "#ffb050"), (1.0, "#fff0b0")], rock_haze=0.08,
        butte=[(0.0, "#2a2050"), (0.4, "#5a3060"), (0.6, "#d0602a"), (0.85, "#ffb850")], butte_haze=0.35,
        planet=["#1aa0a0", "#f08a3a", "#20c0b8", "#e0602a", "#30d0c0"], planet_night="#203060", planet_sky="#1f6fa8"),
}
STYLE = "foss"
S = STYLES[STYLE]
HORIZON = S["horizon"]


def lin(h):
    h = h.lstrip("#")
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(((v + 0.055) / 1.055) ** 2.4 if v > 0.04045 else v / 12.92 for v in c) + (1.0,)


def sun_vec():
    l = math.sqrt(sum(v * v for v in SUN))
    return tuple(v / l for v in SUN)


def at(az_deg, el_deg, dist):
    a, e = math.radians(az_deg), math.radians(el_deg)
    return (math.cos(a) * math.cos(e) * dist, math.sin(a) * math.cos(e) * dist, math.sin(e) * dist)


def unlink_to(ob, coll):
    for c in ob.users_collection: c.objects.unlink(ob)
    coll.objects.link(ob)


# ------------------------------------------------------------------ world
def world():
    t = dict(
        ramp=S["sky"],  # down (haze over the far land) - horizon - up
        sun=SUN, sun_color=S["sun_color"], sun_size=S["sun_size"], glow=S["glow"],
        clouds=S["clouds"], cloud_scale=S["cloud_scale"], cloud_lit=S["cloud_lit"], cloud_shade=S["cloud_shade"],
        stars=0, aurora=0, horizon=None)
    w = build_world(f"SKY_{THEME}", t)
    nt = w.node_tree
    # clouds: long flat shapes with hard edges
    noise = next(n for n in nt.nodes if n.type == "TEX_NOISE")
    src = noise.inputs["Vector"].links[0].from_socket
    mp = nt.nodes.new("ShaderNodeMapping")
    mp.location = (noise.location.x - 150, noise.location.y - 200)
    mp.parent = noise.parent
    mp.label = "Cloud stretch"
    mp.inputs["Scale"].default_value = (0.5, 2.5, 1.0)
    nt.links.new(src, mp.inputs["Vector"])
    nt.links.new(mp.outputs[0], noise.inputs["Vector"])
    noise.inputs["Detail"].default_value = 2.0
    for n in nt.nodes:
        if not S["hard_clouds"]:
            break
        if n.type == "VALTORGB" and n.label == "Cloud colours":
            n.color_ramp.interpolation = "CONSTANT"
        if n.type == "MAP_RANGE" and n.label == "Cover":
            n.interpolation_type = "STEPPED"  # hard-edged: in or out
            n.inputs["Steps"].default_value = 1
    return w


# ------------------------------------------------------------------ materials
def emission_material(name, build):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree; nt.nodes.clear()
    col = build(nt)
    e = nt.nodes.new("ShaderNodeEmission"); e.location = (300, 0)
    nt.links.new(col, e.inputs["Color"])
    o = nt.nodes.new("ShaderNodeOutputMaterial"); o.location = (500, 0)
    nt.links.new(e.outputs[0], o.inputs["Surface"])
    return m


def cel(name, tones, haze=0.0):
    """Flat Moebius shading: tones = [(from, colour), ...] by how much the
    surface faces the sun (0 = away, 1 = straight at it), hard steps,
    hazed toward the horizon colour"""
    def build(nt):
        geo = nt.nodes.new("ShaderNodeNewGeometry"); geo.location = (-900, 0)
        d = nt.nodes.new("ShaderNodeVectorMath"); d.operation = "DOT_PRODUCT"; d.location = (-700, 0)
        d.inputs[1].default_value = sun_vec()
        nt.links.new(geo.outputs["Normal"], d.inputs[0])
        mr = nt.nodes.new("ShaderNodeMapRange"); mr.location = (-500, 0)
        mr.inputs["From Min"].default_value, mr.inputs["From Max"].default_value = -1, 1
        nt.links.new(d.outputs["Value"], mr.inputs["Value"])
        r = nt.nodes.new("ShaderNodeValToRGB"); r.location = (-300, 0); r.label = "Tones: away - toward the sun"
        cr = r.color_ramp; cr.interpolation = "EASE" if S["smooth"] else "CONSTANT"
        cr.elements[0].position, cr.elements[0].color = tones[0][0], lin(tones[0][1])
        cr.elements[1].position, cr.elements[1].color = tones[1][0], lin(tones[1][1])
        for p, c in tones[2:]:
            e = cr.elements.new(p); e.color = lin(c)
        nt.links.new(mr.outputs[0], r.inputs[0])
        col = r.outputs["Color"]
        if S["rim"]:
            # Foss rim light: a bright edge where the surface turns away from view
            lw = nt.nodes.new("ShaderNodeLayerWeight"); lw.location = (-500, -250); lw.inputs["Blend"].default_value = 0.25
            rr = nt.nodes.new("ShaderNodeMapRange"); rr.location = (-300, -250); rr.label = "Rim width"
            rr.inputs["From Min"].default_value, rr.inputs["From Max"].default_value = 0.55, 0.95
            nt.links.new(lw.outputs["Facing"], rr.inputs["Value"])
            rim = nt.nodes.new("ShaderNodeMix"); rim.data_type = "RGBA"; rim.blend_type = "SCREEN"; rim.location = (-150, -100); rim.label = "Rim light"
            rim.inputs[7].default_value = lin(S["rim"])
            nt.links.new(rr.outputs[0], rim.inputs[0]); nt.links.new(col, rim.inputs[6])
            col = rim.outputs[2]
        hz = nt.nodes.new("ShaderNodeMix"); hz.data_type = "RGBA"; hz.location = (0, 0); hz.label = "Haze"
        hz.inputs[0].default_value = haze; hz.inputs[7].default_value = lin(HORIZON)
        nt.links.new(col, hz.inputs[6])
        return hz.outputs[2]
    return emission_material(name, build)


def outline_material():
    """The inverted hull: dark where its inside faces the camera, see-through elsewhere"""
    m = bpy.data.materials.get("SKY_70s_line") or bpy.data.materials.new("SKY_70s_line")
    m.use_nodes = True
    nt = m.node_tree; nt.nodes.clear()
    geo = nt.nodes.new("ShaderNodeNewGeometry"); geo.location = (-400, 200)
    e = nt.nodes.new("ShaderNodeEmission"); e.location = (-400, 0); e.inputs["Color"].default_value = lin(LINE)
    t = nt.nodes.new("ShaderNodeBsdfTransparent"); t.location = (-400, -150)
    mix = nt.nodes.new("ShaderNodeMixShader"); mix.location = (-150, 0)
    nt.links.new(geo.outputs["Backfacing"], mix.inputs[0]); nt.links.new(e.outputs[0], mix.inputs[1]); nt.links.new(t.outputs[0], mix.inputs[2])
    o = nt.nodes.new("ShaderNodeOutputMaterial"); o.location = (50, 0)
    nt.links.new(mix.outputs[0], o.inputs["Surface"])
    m.use_backface_culling = False
    return m


def outline(ob, width):
    if not S["outlines"]:
        return
    if len(ob.data.materials) < 2:
        ob.data.materials.append(outline_material())
    s = ob.modifiers.new("outline", "SOLIDIFY")
    s.thickness = width; s.offset = 1.0
    s.use_flip_normals = True; s.use_rim = False
    s.material_offset = 1


# ------------------------------------------------------------------ shapes
def rock_form(name, coll, mat, loc, radius, height, taper=0.8, seed=0, twist=0.0, flip=False, flat_top=0.0):
    """A rock column: a lumpy, tapering cylinder (flip: hanging down, for
    floating rocks). flat_top keeps the top wide (buttes)."""
    rnd = random.Random(seed)
    rings, segs = 20, 36
    verts, faces = [], []
    off = [rnd.uniform(0, 6.28) for _ in range(4)]
    for r in range(rings + 1):
        t = r / rings
        k = 1 - taper * (t if not flat_top else max(0.0, t - flat_top) / (1 - flat_top) * t)
        rad = radius * k * (1 + 0.1 * math.sin(t * 9 + off[0]))
        z = (-t if flip else t) * height
        for s in range(segs):
            a = s / segs * math.tau + twist * t
            bump = 1 + 0.16 * math.sin(a * 3 + off[1] + t * 4) + 0.07 * math.sin(a * 7 + off[2]) + 0.08 * math.sin(t * 19 + a * 2 + off[3])
            verts.append((math.cos(a) * rad * bump, math.sin(a) * rad * bump, z))
    for r in range(rings):
        for s in range(segs):
            a = r * segs + s; b = r * segs + (s + 1) % segs
            faces.append((a, a + segs, b + segs, b) if flip else (a, b, b + segs, a + segs))
    # cap at the start (the floating rocks' flat top, the buttes' foot)
    c0 = len(verts); verts.append((0, 0, 0))
    for s in range(segs):
        faces.append((c0, (s + 1) % segs, s) if not flip else (c0, s, (s + 1) % segs))
    # and the end (point or top)
    c1 = len(verts); verts.append((0, 0, -height if flip else height))
    for s in range(segs):
        a, b = rings * segs + s, rings * segs + (s + 1) % segs
        faces.append((a, b, c1) if not flip else (b, a, c1))
    me = bpy.data.meshes.new(name); me.from_pydata(verts, [], faces)
    for p in me.polygons: p.use_smooth = True  # clean tone edges, not facets
    me.materials.append(mat)
    ob = bpy.data.objects.new(name, me)
    coll.objects.link(ob)
    ob.location = loc
    ob.modifiers.new("smooth", "SUBSURF").levels = 1
    return ob


def ground(coll):
    """The land far below: pale ochre, hazing to the horizon, with long dune
    streaks in flat bands"""
    def build(nt):
        tc = nt.nodes.new("ShaderNodeTexCoord"); tc.location = (-1000, 0)
        ln = nt.nodes.new("ShaderNodeVectorMath"); ln.operation = "LENGTH"; ln.location = (-800, 0)
        nt.links.new(tc.outputs["Object"], ln.inputs[0])
        mr = nt.nodes.new("ShaderNodeMapRange"); mr.location = (-600, 0)
        mr.inputs["From Min"].default_value, mr.inputs["From Max"].default_value = 0, 9000
        nt.links.new(ln.outputs["Value"], mr.inputs["Value"])
        wv = nt.nodes.new("ShaderNodeTexWave"); wv.location = (-800, -250); wv.label = "Dunes"
        wv.inputs["Scale"].default_value = 0.004; wv.inputs["Distortion"].default_value = 5; wv.inputs["Detail"].default_value = 1
        nt.links.new(tc.outputs["Object"], wv.inputs["Vector"])
        dn = nt.nodes.new("ShaderNodeValToRGB"); dn.location = (-600, -250); dn.label = "Dune tones"
        dn.color_ramp.interpolation = "CONSTANT" if S["dunes"] else "EASE"
        dn.color_ramp.elements[0].color = lin(S["land"][0]); dn.color_ramp.elements[1].position = 0.6; dn.color_ramp.elements[1].color = lin(S["land"][1])
        if not S["dunes"]:
            wv.inputs["Scale"].default_value = 0.0006  # broad airbrushed swells, not lines
        nt.links.new(wv.outputs["Fac"], dn.inputs[0])
        hz = nt.nodes.new("ShaderNodeMix"); hz.data_type = "RGBA"; hz.location = (-300, 0); hz.label = "Haze with distance"
        hz.inputs[7].default_value = lin(HORIZON)
        sq = nt.nodes.new("ShaderNodeMath"); sq.operation = "SQRT"; sq.location = (-450, 100)
        nt.links.new(mr.outputs[0], sq.inputs[0]); nt.links.new(sq.outputs[0], hz.inputs[0])
        nt.links.new(dn.outputs["Color"], hz.inputs[6])
        return hz.outputs[2]
    m = emission_material("SKY_70s_ground", build)
    bpy.ops.mesh.primitive_circle_add(vertices=256, radius=9000, fill_type="TRIFAN", location=(0, 0, -BELOW))
    g = bpy.context.object; g.name = "land below"
    unlink_to(g, coll)
    g.data.materials.append(m)
    return g


def planet(coll):
    def build(nt):
        tc = nt.nodes.new("ShaderNodeTexCoord"); tc.location = (-1100, 100)
        sep = nt.nodes.new("ShaderNodeSeparateXYZ"); sep.location = (-900, 100)
        nt.links.new(tc.outputs["Generated"], sep.inputs[0])
        b = nt.nodes.new("ShaderNodeValToRGB"); b.location = (-700, 100); b.label = "Bands (bottom - top)"
        cr = b.color_ramp
        cr.interpolation = "EASE" if S["smooth"] else "CONSTANT"
        P = S["planet"]
        cr.elements[0].color = lin(P[0])
        cr.elements[1].position, cr.elements[1].color = 0.36, lin(P[1])
        for p, c in [(0.46, P[2]), (0.62, P[3]), (0.7, P[4])]:
            e = cr.elements.new(p); e.color = lin(c)
        nt.links.new(sep.outputs["Z"], b.inputs[0])
        geo = nt.nodes.new("ShaderNodeNewGeometry"); geo.location = (-900, -200)
        d = nt.nodes.new("ShaderNodeVectorMath"); d.operation = "DOT_PRODUCT"; d.location = (-700, -200)
        d.inputs[1].default_value = sun_vec()
        nt.links.new(geo.outputs["Normal"], d.inputs[0])
        if S["smooth"]:
            st = nt.nodes.new("ShaderNodeMapRange"); st.location = (-500, -200); st.label = "Terminator"
            st.inputs["From Min"].default_value, st.inputs["From Max"].default_value = -0.4, 0.2
        else:
            st = nt.nodes.new("ShaderNodeMath"); st.operation = "GREATER_THAN"; st.inputs[1].default_value = -0.15; st.location = (-500, -200)
        nt.links.new(d.outputs["Value"], st.inputs[0])
        sh = nt.nodes.new("ShaderNodeMix"); sh.data_type = "RGBA"; sh.blend_type = "MULTIPLY"; sh.location = (-300, 0); sh.label = "Night side"
        sh.inputs[7].default_value = lin(S["planet_night"])
        inv = nt.nodes.new("ShaderNodeMath"); inv.operation = "SUBTRACT"; inv.inputs[0].default_value = 1.0; inv.location = (-400, -200)
        nt.links.new(st.outputs[0], inv.inputs[1]); nt.links.new(inv.outputs[0], sh.inputs[0])
        nt.links.new(b.outputs["Color"], sh.inputs[6])
        hz = nt.nodes.new("ShaderNodeMix"); hz.data_type = "RGBA"; hz.location = (-100, 0); hz.label = "Sky through it"
        hz.inputs[0].default_value = 0.25; hz.inputs[7].default_value = lin(S["planet_sky"])
        nt.links.new(sh.outputs[2], hz.inputs[6])
        return hz.outputs[2]
    bpy.ops.mesh.primitive_uv_sphere_add(radius=70, segments=96, ring_count=48, location=at(70, 26, 1600))
    p = bpy.context.object; p.name = "planet"
    unlink_to(p, coll)
    p.data.materials.append(emission_material("SKY_70s_planet", build))
    for f in p.data.polygons: f.use_smooth = True
    p.rotation_euler = (math.radians(14), math.radians(-12), 0)
    outline(p, 3.0)
    return p


# ------------------------------------------------------------------ scene
def build():
    name = "Sky sand 70s"
    sc = bpy.data.scenes.get(name) or bpy.data.scenes.new(name)
    sc.world = world()
    sc.render.engine = "BLENDER_EEVEE"
    sc.render.resolution_x, sc.render.resolution_y = 4096, 2048
    sc.cycles.samples = 32
    sc.view_settings.view_transform = "Standard"
    cname = f"SKY_{THEME} scape"
    old = bpy.data.collections.get(cname)
    if old:
        for o in list(old.objects): bpy.data.objects.remove(o)
        bpy.data.collections.remove(old)
    coll = bpy.data.collections.new(cname)
    sc.collection.children.link(coll)
    prev = bpy.data.collections.get("Preview platform")
    if prev and prev.name not in sc.collection.children: sc.collection.children.link(prev)

    ground(coll)
    # buttes and spires rising from the land far below (tops still under the level)
    stone_far = cel("SKY_70s_butte", S["butte"], haze=S["butte_haze"])
    for i, (az, d, r, h) in enumerate([(160, 2600, 160, 380), (205, 3200, 220, 330), (300, 2400, 120, 420), (20, 3600, 260, 300), (95, 4200, 200, 360)]):
        a = math.radians(az)
        o = rock_form(f"butte {i}", coll, stone_far, (math.cos(a) * d, math.sin(a) * d, -BELOW), r, h, 0.35, seed=40 + i, flat_top=0.85)
        outline(o, d * 0.0025)
    stone = cel("SKY_70s_rock", S["rock"], haze=S["rock_haze"])
    for i, (az, d, r, h) in enumerate([(232, 1500, 40, 560), (240, 1650, 28, 470)]):
        a = math.radians(az)
        o = rock_form(f"spire {i}", coll, stone, (math.cos(a) * d, math.sin(a) * d, -BELOW), r, h, 0.85, seed=i + 1, twist=0.5)
        outline(o, d * 0.0022)
    # floating rocks around the level, at its height: flat tops, hanging points
    for i, (az, el, d, r) in enumerate([(-30, -4, 240, 26), (-12, 6, 420, 20), (-45, 10, 520, 12), (130, -8, 300, 34),
                                        (150, 3, 650, 22), (255, -2, 380, 18), (275, 9, 700, 28), (45, -10, 560, 16), (195, 14, 900, 14)]):
        o = rock_form(f"floating rock {i}", coll, stone, at(az, el, d), r, r * 2.4, 0.95, seed=20 + i, flip=True)
        outline(o, d * 0.003)
    planet(coll)

    # cameras: a view toward the sun and planet, and the 360 panorama
    for cam_name, pano in (("SkyView", False), ("SkyPano", True)):
        full = f"{cam_name} {THEME}"
        ob = bpy.data.objects.get(full)
        if not ob:
            ob = bpy.data.objects.new(full, bpy.data.cameras.new(full))
            sc.collection.objects.link(ob)
        cd = ob.data; cd.clip_end = 20000
        if pano:
            cd.type = "PANO"; cd.panorama_type = "EQUIRECTANGULAR"
            ob.location = (0, 0, 0); ob.rotation_euler = (math.pi / 2, 0, -math.pi / 2)
        else:
            cd.lens = 20
            ob.location = (-5, -5, 1.2)
            ob.rotation_euler = (math.radians(84), 0, math.radians(-50))
            sc.camera = ob


build()
