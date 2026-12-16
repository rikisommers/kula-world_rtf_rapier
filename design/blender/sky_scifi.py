# 70s sci-fi landscape concept for the sand theme (issue #46): scene
# "Sky sand 70s" in kula_skies.blend. Run skies.py first (it defines the
# world builder this reuses). Re-running rebuilds this scene.
#   - airbrushed banded sky: indigo -> purple -> magenta -> orange -> pale gold
#   - a big low sun, thin streaked clouds, stars showing in the daytime sky
#   - a huge ringed planet and a small moon
#   - flat-topped mesas all the way round (far, hazed), and nearer rock
#     formations lit by the sun: spires, an arch, floating rocks
import bpy, math, random

THEME = "sand70s"
SUN = (1.0, 0.25, 0.14)  # direction (z up); low over the horizon
HORIZON = "#ffd7a0"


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


# ------------------------------------------------------------------ world
def world():
    t = dict(
        ramp=[(0.0, "#5a3a4a"), (0.46, "#b07058"), (0.5, HORIZON), (0.53, "#ff9a5c"), (0.6, "#d8507a"),
              (0.7, "#6a2e78"), (0.82, "#2c2160"), (1.0, "#0b1030")],
        sun=SUN, sun_color="#ffd9a0", sun_size=0.07, glow=1.3,
        clouds=0.22, cloud_scale=0.5, cloud_lit="#ffc8a0", cloud_shade="#8a3c6a",
        stars=0.45, aurora=0, horizon=None)
    w = build_world(f"SKY_{THEME}", t)
    nt = w.node_tree
    # streak the clouds: stretch their pattern one way
    noise = next(n for n in nt.nodes if n.type == "TEX_NOISE")
    src = noise.inputs["Vector"].links[0].from_socket
    mp = nt.nodes.new("ShaderNodeMapping")
    mp.location = (noise.location.x - 150, noise.location.y - 200)
    mp.parent = noise.parent
    mp.label = "Streaks (stretch)"
    mp.inputs["Scale"].default_value = (0.35, 4.0, 1.0)
    nt.links.new(src, mp.inputs["Vector"])
    nt.links.new(mp.outputs[0], noise.inputs["Vector"])
    noise.inputs["Detail"].default_value = 3.0
    return w


# ------------------------------------------------------------------ materials
def flat(name, color, emit=1.0):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree; nt.nodes.clear()
    e = nt.nodes.new("ShaderNodeEmission"); e.inputs["Color"].default_value = lin(color); e.inputs["Strength"].default_value = emit
    o = nt.nodes.new("ShaderNodeOutputMaterial"); o.location = (250, 0)
    nt.links.new(e.outputs[0], o.inputs["Surface"])
    return m


def rock(name, lit, shadow, haze=0.0):
    """Airbrushed rock: lit colour toward the sun, shadow colour away, a warm
    rim along the top, hazed toward the horizon colour"""
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree; nt.nodes.clear()
    geo = nt.nodes.new("ShaderNodeNewGeometry"); geo.location = (-900, 0)
    sd = nt.nodes.new("ShaderNodeVectorMath"); sd.operation = "DOT_PRODUCT"; sd.location = (-700, 0)
    sd.inputs[1].default_value = sun_vec()
    nt.links.new(geo.outputs["Normal"], sd.inputs[0])
    ramp = nt.nodes.new("ShaderNodeValToRGB"); ramp.location = (-500, 0); ramp.label = "Shadow - lit"
    cr = ramp.color_ramp
    cr.elements[0].position, cr.elements[0].color = 0.35, lin(shadow)
    cr.elements[1].position, cr.elements[1].color = 0.75, lin(lit)
    mr = nt.nodes.new("ShaderNodeMapRange"); mr.location = (-600, 200)
    mr.inputs["From Min"].default_value, mr.inputs["From Max"].default_value = -1, 1
    nt.links.new(sd.outputs["Value"], mr.inputs["Value"]); nt.links.new(mr.outputs[0], ramp.inputs[0])
    # rim: normals facing up catch a warm edge
    sep = nt.nodes.new("ShaderNodeSeparateXYZ"); sep.location = (-700, -250)
    nt.links.new(geo.outputs["Normal"], sep.inputs[0])
    rim = nt.nodes.new("ShaderNodeMapRange"); rim.location = (-500, -250); rim.label = "Rim on top"
    rim.inputs["From Min"].default_value, rim.inputs["From Max"].default_value = 0.6, 1.0
    nt.links.new(sep.outputs["Z"], rim.inputs["Value"])
    mix = nt.nodes.new("ShaderNodeMix"); mix.data_type = "RGBA"; mix.blend_type = "SCREEN"; mix.location = (-250, 0)
    mix.inputs[7].default_value = lin("#ffb070")
    nt.links.new(rim.outputs[0], mix.inputs[0]); nt.links.new(ramp.outputs["Color"], mix.inputs[6])
    hz = nt.nodes.new("ShaderNodeMix"); hz.data_type = "RGBA"; hz.location = (0, 0); hz.label = "Haze"
    hz.inputs[0].default_value = haze; hz.inputs[7].default_value = lin(HORIZON)
    nt.links.new(mix.outputs[2], hz.inputs[6])
    e = nt.nodes.new("ShaderNodeEmission"); e.location = (200, 0)
    nt.links.new(hz.outputs[2], e.inputs["Color"])
    o = nt.nodes.new("ShaderNodeOutputMaterial"); o.location = (400, 0)
    nt.links.new(e.outputs[0], o.inputs["Surface"])
    return m


def planet_material():
    """Banded gas giant, lit from the sun side, with a soft terminator"""
    m = bpy.data.materials.get("SKY_70s_planet") or bpy.data.materials.new("SKY_70s_planet")
    m.use_nodes = True
    nt = m.node_tree; nt.nodes.clear()
    tc = nt.nodes.new("ShaderNodeTexCoord"); tc.location = (-1100, 0)
    wave = nt.nodes.new("ShaderNodeTexWave"); wave.location = (-850, 100)
    wave.wave_type = "BANDS"; wave.bands_direction = "Z"
    wave.inputs["Scale"].default_value = 3.0; wave.inputs["Distortion"].default_value = 4.0; wave.inputs["Detail"].default_value = 4
    nt.links.new(tc.outputs["Generated"], wave.inputs["Vector"])  # 0..1 across the planet
    bands = nt.nodes.new("ShaderNodeValToRGB"); bands.location = (-600, 100); bands.label = "Bands"
    cr = bands.color_ramp
    cr.elements[0].color = lin("#3c8a96"); cr.elements[1].color = lin("#f2e2c0")
    e = cr.elements.new(0.45); e.color = lin("#d98a5a")
    e = cr.elements.new(0.7); e.color = lin("#8cc6c0")
    nt.links.new(wave.outputs["Fac"], bands.inputs[0])
    geo = nt.nodes.new("ShaderNodeNewGeometry"); geo.location = (-850, -250)
    d = nt.nodes.new("ShaderNodeVectorMath"); d.operation = "DOT_PRODUCT"; d.location = (-650, -250)
    d.inputs[1].default_value = sun_vec()
    nt.links.new(geo.outputs["Normal"], d.inputs[0])
    term = nt.nodes.new("ShaderNodeMapRange"); term.location = (-450, -250); term.label = "Terminator"
    term.inputs["From Min"].default_value, term.inputs["From Max"].default_value = -0.75, 0.15
    term.inputs["To Min"].default_value = 0.3
    nt.links.new(d.outputs["Value"], term.inputs["Value"])
    mul = nt.nodes.new("ShaderNodeMix"); mul.data_type = "RGBA"; mul.blend_type = "MULTIPLY"; mul.location = (-250, 0)
    mul.inputs[0].default_value = 1
    nt.links.new(bands.outputs["Color"], mul.inputs[6]); nt.links.new(term.outputs[0], mul.inputs[7])
    hz = nt.nodes.new("ShaderNodeMix"); hz.data_type = "RGBA"; hz.location = (0, 0); hz.label = "Haze (sky through it)"
    hz.inputs[0].default_value = 0.18; hz.inputs[7].default_value = lin("#d8507a")
    nt.links.new(mul.outputs[2], hz.inputs[6])
    em = nt.nodes.new("ShaderNodeEmission"); em.location = (200, 0)
    nt.links.new(hz.outputs[2], em.inputs["Color"])
    o = nt.nodes.new("ShaderNodeOutputMaterial"); o.location = (400, 0)
    nt.links.new(em.outputs[0], o.inputs["Surface"])
    return m


def ring_material():
    m = bpy.data.materials.get("SKY_70s_rings") or bpy.data.materials.new("SKY_70s_rings")
    m.use_nodes = True
    nt = m.node_tree; nt.nodes.clear()
    tc = nt.nodes.new("ShaderNodeTexCoord"); tc.location = (-1000, 0)
    ln = nt.nodes.new("ShaderNodeVectorMath"); ln.operation = "LENGTH"; ln.location = (-800, 0)
    nt.links.new(tc.outputs["Object"], ln.inputs[0])
    r = nt.nodes.new("ShaderNodeValToRGB"); r.location = (-600, 0); r.label = "Rings (inner - outer)"
    cr = r.color_ramp
    stops = [(0.0, "#000000", 0), (0.55, "#000000", 0), (0.58, "#e8d2a8", 0.85), (0.7, "#c89a70", 0.6), (0.73, "#000000", 0.05),
             (0.76, "#f0e0c0", 0.8), (0.9, "#b08060", 0.4), (0.95, "#000000", 0)]
    cr.elements[0].position, cr.elements[0].color = 0.0, (0, 0, 0, 0)
    cr.elements[1].position, cr.elements[1].color = 1.0, (0, 0, 0, 0)
    for p, c, a in stops[1:]:
        e = cr.elements.new(p); e.color = lin(c)[:3] + (a,)
    # (the ring mesh is 1 unit across in object space: length 0..0.5 -> ramp 0..1)
    mr = nt.nodes.new("ShaderNodeMath"); mr.operation = "MULTIPLY"; mr.inputs[1].default_value = 2.0; mr.location = (-700, -150)
    nt.links.new(ln.outputs["Value"], mr.inputs[0]); nt.links.new(mr.outputs[0], r.inputs[0])
    em = nt.nodes.new("ShaderNodeEmission"); em.location = (-300, 100)
    nt.links.new(r.outputs["Color"], em.inputs["Color"])
    tr = nt.nodes.new("ShaderNodeBsdfTransparent"); tr.location = (-300, -100)
    mix = nt.nodes.new("ShaderNodeMixShader"); mix.location = (-50, 0)
    nt.links.new(r.outputs["Alpha"], mix.inputs[0]); nt.links.new(tr.outputs[0], mix.inputs[1]); nt.links.new(em.outputs[0], mix.inputs[2])
    o = nt.nodes.new("ShaderNodeOutputMaterial"); o.location = (150, 0)
    nt.links.new(mix.outputs[0], o.inputs["Surface"])
    m.blend_method = "BLEND" if hasattr(m, "blend_method") else None
    return m


# ------------------------------------------------------------------ shapes
def obj(name, me, coll, mat):
    me.materials.append(mat)
    ob = bpy.data.objects.new(name, me)
    coll.objects.link(ob)
    return ob


def mesa_ring(name, coll, mat, radius, height, seed, count, z0=-60):
    """Flat-topped buttes round the ring, steep sides, run together in places"""
    rnd = random.Random(seed)
    n = 1440
    tops = [0.0] * n
    for _ in range(count):
        c = rnd.randrange(n); w = rnd.randint(6, 45); h = rnd.uniform(0.3, 1.0)
        for k in range(-w, w + 1):
            i = (c + k) % n
            edge = max(0, abs(k) - w + 4) / 4  # steep edges over 4 steps
            tops[i] = max(tops[i], h * (1 - edge) + rnd.uniform(-0.02, 0.02) * (1 - edge))
    verts, faces = [], []
    for i in range(n):
        a = i / n * math.tau
        top = math.tan(height * tops[i]) * radius - 2  # (0 between buttes: under the ground)
        x, y = math.cos(a) * radius, math.sin(a) * radius
        verts += [(x, y, z0), (x, y, top)]
    for i in range(n):
        j = (i + 1) % n
        faces.append((i * 2, j * 2, j * 2 + 1, i * 2 + 1))
    me = bpy.data.meshes.new(name); me.from_pydata(verts, [], faces)
    return obj(name, me, coll, mat)


def rock_form(name, coll, mat, loc, radius, height, taper=0.8, seed=0, twist=0.0, flip=False):
    """A rock column (spire / butte / floating rock): a noisy, tapering cylinder"""
    rnd = random.Random(seed)
    rings, segs = 24, 40
    verts, faces = [], []
    off = [rnd.uniform(0, 6.28) for _ in range(4)]
    for r in range(rings + 1):
        t = r / rings
        z = (1 - t if flip else t) * height * (-1 if flip else 1)
        rad = radius * (1 - taper * t) * (1 + 0.12 * math.sin(t * 9 + off[0]))
        for s in range(segs):
            a = s / segs * math.tau + twist * t
            bump = 1 + 0.18 * math.sin(a * 3 + off[1] + t * 4) + 0.08 * math.sin(a * 7 + off[2]) + 0.1 * math.sin(t * 23 + a * 2 + off[3])
            verts.append((math.cos(a) * rad * bump, math.sin(a) * rad * bump, z if not flip else -t * height))
    for r in range(rings):
        for s in range(segs):
            a = r * segs + s; b = r * segs + (s + 1) % segs
            faces.append((a, b, b + segs, a + segs))
    top = len(verts); verts.append((0, 0, (-height if flip else height) * 1.0))
    for s in range(segs):
        faces.append((rings * segs + s, rings * segs + (s + 1) % segs, top))
    me = bpy.data.meshes.new(name); me.from_pydata(verts, [], faces)
    for p in me.polygons: p.use_smooth = True
    ob = obj(name, me, coll, mat)
    ob.location = loc
    return ob


def ground(coll):
    """The desert floor out to the horizon: darker near, hazing to the horizon"""
    m = bpy.data.materials.get("SKY_70s_ground") or bpy.data.materials.new("SKY_70s_ground")
    m.use_nodes = True
    nt = m.node_tree; nt.nodes.clear()
    tc = nt.nodes.new("ShaderNodeTexCoord"); tc.location = (-1000, 0)
    ln = nt.nodes.new("ShaderNodeVectorMath"); ln.operation = "LENGTH"; ln.location = (-800, 0)
    nt.links.new(tc.outputs["Object"], ln.inputs[0])
    mr = nt.nodes.new("ShaderNodeMapRange"); mr.location = (-600, 0)
    mr.inputs["From Min"].default_value, mr.inputs["From Max"].default_value = 0, 3000
    nt.links.new(ln.outputs["Value"], mr.inputs["Value"])
    # long dune streaks across the floor
    wv = nt.nodes.new("ShaderNodeTexWave"); wv.location = (-800, -250); wv.label = "Dune streaks"
    wv.inputs["Scale"].default_value = 0.01; wv.inputs["Distortion"].default_value = 6; wv.inputs["Detail"].default_value = 2
    nt.links.new(tc.outputs["Object"], wv.inputs["Vector"])
    add = nt.nodes.new("ShaderNodeMath"); add.operation = "ADD"; add.location = (-400, -100)
    sw = nt.nodes.new("ShaderNodeMath"); sw.operation = "MULTIPLY"; sw.inputs[1].default_value = 0.06; sw.location = (-600, -250)
    nt.links.new(wv.outputs["Fac"], sw.inputs[0])
    nt.links.new(mr.outputs[0], add.inputs[0]); nt.links.new(sw.outputs[0], add.inputs[1])
    r = nt.nodes.new("ShaderNodeValToRGB"); r.location = (-200, 0); r.label = "Near - far"
    cr = r.color_ramp
    cr.elements[0].position, cr.elements[0].color = 0.0, lin("#6a3a48")
    cr.elements[1].position, cr.elements[1].color = 1.0, lin(HORIZON)
    e = cr.elements.new(0.2); e.color = lin("#a05a50")
    e = cr.elements.new(0.55); e.color = lin("#e0a070")
    nt.links.new(add.outputs[0], r.inputs[0])
    em = nt.nodes.new("ShaderNodeEmission"); em.location = (100, 0)
    nt.links.new(r.outputs["Color"], em.inputs["Color"])
    o = nt.nodes.new("ShaderNodeOutputMaterial"); o.location = (300, 0)
    nt.links.new(em.outputs[0], o.inputs["Surface"])
    bpy.ops.mesh.primitive_circle_add(vertices=256, radius=3000, fill_type="TRIFAN", location=(0, 0, -40))
    g = bpy.context.object; g.name = "desert floor"
    for c in g.users_collection: c.objects.unlink(g)
    coll.objects.link(g)
    g.data.materials.append(m)
    return g


def arch(name, coll, mat, az, dist, span, thick):
    bpy.ops.mesh.primitive_torus_add(major_radius=span / 2, minor_radius=thick, major_segments=48, minor_segments=16)
    ob = bpy.context.object
    for c in ob.users_collection: c.objects.unlink(ob)
    coll.objects.link(ob)
    ob.name = name
    ob.data.materials.append(mat)
    a = math.radians(az)
    ob.location = (math.cos(a) * dist, math.sin(a) * dist, -40 - span * 0.25)  # feet in the ground
    ob.rotation_euler = (math.pi / 2, 0, a + math.pi / 2)
    ob.scale = (1, 1.25, 1.6)
    # cut the lower half away under the ground: displace for a rough look
    tex = bpy.data.textures.get("SKY_70s_rock") or bpy.data.textures.new("SKY_70s_rock", "CLOUDS")
    tex.noise_scale = 0.6
    ob.modifiers.new("smooth", "SUBSURF").levels = 2
    d = ob.modifiers.new("rough", "DISPLACE"); d.texture = tex; d.strength = thick * 0.35
    for p in ob.data.polygons: p.use_smooth = True
    return ob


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
    # far mesas (hazed), then a nearer, darker row
    mesa_ring("mesas far", coll, rock("SKY_70s_mesa_far", "#e0a070", "#a0607a", haze=0.6), 800, 0.07, 3, 40)
    mesa_ring("mesas near", coll, rock("SKY_70s_mesa_near", "#d08050", "#5a2c4c", haze=0.25), 520, 0.05, 11, 28)
    # rock formations, lit by the sun
    rk = rock("SKY_70s_rock", "#f0a060", "#4a2040", haze=0.12)
    for i, (az, d, r, h, tp) in enumerate([(200, 420, 14, 140, 0.75), (207, 460, 10, 190, 0.85), (194, 380, 9, 95, 0.7), (214, 400, 7, 120, 0.9)]):
        a = math.radians(az)
        rock_form(f"spire {i}", coll, rk, (math.cos(a) * d, math.sin(a) * d, -40), r, h, tp, seed=i + 1, twist=0.6)
    arch("arch", coll, rk, 305, 430, 150, 16)
    # floating rocks: flat tops, hanging points
    for i, (az, el, d, r) in enumerate([(-25, 9, 520, 30), (-12, 14, 600, 18), (-34, 16, 650, 12)]):
        rock_form(f"floating rock {i}", coll, rk, at(az, el, d), r, r * 2.6, 0.95, seed=20 + i, flip=True)
    # the ringed planet and a small moon
    pa, pe, pd = 62, 20, 1400
    bpy.ops.mesh.primitive_uv_sphere_add(radius=230, segments=96, ring_count=48, location=at(pa, pe, pd))
    planet = bpy.context.object; planet.name = "ringed planet"
    for c in planet.users_collection: c.objects.unlink(planet)
    coll.objects.link(planet)
    planet.data.materials.append(planet_material())
    for p in planet.data.polygons: p.use_smooth = True
    planet.rotation_euler = (math.radians(12), math.radians(-18), 0)
    bpy.ops.mesh.primitive_circle_add(vertices=128, radius=0.5, fill_type="NGON", location=planet.location)
    ring = bpy.context.object; ring.name = "planet rings"
    for c in ring.users_collection: c.objects.unlink(ring)
    coll.objects.link(ring)
    ring.scale = (1150, 1150, 1150)
    ring.rotation_euler = (math.radians(72), math.radians(-10), math.radians(pa + 15))
    ring.data.materials.append(ring_material())
    bpy.ops.mesh.primitive_uv_sphere_add(radius=40, segments=48, ring_count=24, location=at(160, 38, 1500))
    moon = bpy.context.object; moon.name = "moon"
    for c in moon.users_collection: c.objects.unlink(moon)
    coll.objects.link(moon)
    mm = rock("SKY_70s_moon", "#f4e8d8", "#a07a9a", haze=0.25)
    moon.data.materials.append(mm)

    # cameras: a view toward the sun and planet, and the 360 panorama
    for cam_name, pano in (("SkyView", False), ("SkyPano", True)):
        full = f"{cam_name} {THEME}"
        ob = bpy.data.objects.get(full)
        if not ob:
            ob = bpy.data.objects.new(full, bpy.data.cameras.new(full))
            sc.collection.objects.link(ob)
        cd = ob.data; cd.clip_end = 5000
        if pano:
            cd.type = "PANO"; cd.panorama_type = "EQUIRECTANGULAR"
            ob.location = (0, 0, 0); ob.rotation_euler = (math.pi / 2, 0, -math.pi / 2)
        else:
            cd.lens = 20
            ob.location = (-5, -5, 1.2)
            ob.rotation_euler = (math.radians(88), 0, math.radians(-115))
            sc.camera = ob


build()
