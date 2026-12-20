# Skyboxes (issue #46) in Blender: builds kula_skies.blend's sky scenes.
# Run it in Blender (Text editor > Run, or exec(open(path).read())).
#
# One scene per level theme, "Sky <theme>", each with:
#   - a world "SKY_<theme>" whose nodes paint the sky, in frames you can edit:
#       Gradient   a colour ramp from straight down (left) through the horizon
#                  (middle) to straight up (right)
#       Sun        drag the Normal node's ball to aim it; disc size and glow
#       Clouds     noise seen in perspective overhead; the ramp sets cover
#       Stars      strength 0 = none
#       Aurora     strength 0 = none; the ramp gives its colours
#   - a collection "SKY_<theme> horizon": silhouettes on a ring 500 m out
#     (mountains, dunes, hills or a city), plain meshes you can move, scale or
#     sculpt. Their materials are flat colours, hazed toward the horizon.
#   - "Preview platform": a few blocks and a ball at the middle, for judging
#     the look. Hidden from renders.
#   - cameras: "SkyView" to look around, "SkyPano" a 360 panorama (Cycles,
#     equirectangular) for rendering the sky the game will load.
# Re-running rebuilds the sky scenes from THEMES below (your edits in them are
# replaced), so once you're directing in Blender, change things there instead.
import bpy, math, random

THEMES = {
    "test": dict(
        ramp=[(0.0, "#6e7c8d"), (0.47, "#8c9aab"), (0.5, "#cfe3f7"), (0.62, "#8fb6e2"), (1.0, "#3a78c9")],
        sun=(0.5, -0.6, 0.55), sun_color="#fff4d6", sun_size=0.025, glow=0.35,
        clouds=0.3, cloud_scale=1.0, cloud_lit="#ffffff", cloud_shade="#b4c2d6",
        stars=0, aurora=0, horizon=None),
    "sand": dict(
        ramp=[(0.0, "#a07848"), (0.47, "#c99a62"), (0.5, "#f4d7a2"), (0.6, "#a9c3d8"), (1.0, "#3d78bd")],
        sun=(1, 0.4, 0.22), sun_color="#ffe2a6", sun_size=0.035, glow=0.8,
        clouds=0.12, cloud_scale=0.6, cloud_lit="#fff1dc", cloud_shade="#d9b892",
        stars=0, aurora=0,
        horizon=dict(style="dunes", far=0.05, near=0.035, far_color="#e2b57c", near_color="#c98f55", haze=0.55)),
    "tarmac": dict(
        ramp=[(0.0, "#1a1524"), (0.47, "#2a2235"), (0.5, "#ff9566"), (0.56, "#b0607a"), (0.7, "#4a3470"), (1.0, "#1b2150")],
        sun=(1, -0.6, 0.02), sun_color="#ff7a4a", sun_size=0.04, glow=1.0,
        clouds=0.25, cloud_scale=0.8, cloud_lit="#ff9f7a", cloud_shade="#3a3058",
        stars=0.35, aurora=0,
        horizon=dict(style="city", far=0.07, near=0.045, far_color="#4a3a5c", near_color="#1c1a2c", haze=0.35, lights=0.8)),
    "longGrass": dict(
        ramp=[(0.0, "#56784a"), (0.47, "#6f9a5c"), (0.5, "#d6ecff"), (0.62, "#88b6ea"), (1.0, "#2a73d6")],
        sun=(0.3, -0.2, 1), sun_color="#fffbe8", sun_size=0.03, glow=0.4,
        clouds=0.45, cloud_scale=1.2, cloud_lit="#ffffff", cloud_shade="#a9bcd6",
        stars=0, aurora=0,
        horizon=dict(style="hills", far=0.05, near=0.03, far_color="#9cc48e", near_color="#6e9f5c", haze=0.6)),
    "moss": dict(
        ramp=[(0.0, "#3a4636"), (0.47, "#4d5c48"), (0.5, "#b8c6b2"), (0.65, "#8a9c8f"), (1.0, "#5e7166")],
        sun=(0, -1, 0.6), sun_color="#e6f0d8", sun_size=0.05, glow=0.25,
        clouds=0.8, cloud_scale=0.7, cloud_lit="#c9d4c4", cloud_shade="#76857a",
        stars=0, aurora=0,
        horizon=dict(style="mountains", far=0.09, near=0.05, far_color="#8d9c8b", near_color="#56664f", haze=0.8)),
    "garden": dict(
        ramp=[(0.0, "#62794e"), (0.47, "#7d9a64"), (0.5, "#ffe4c2"), (0.6, "#c4d4e6"), (1.0, "#78acdf")],
        sun=(-1, -0.3, 0.4), sun_color="#fff0c8", sun_size=0.03, glow=0.6,
        clouds=0.3, cloud_scale=1.0, cloud_lit="#fff6ea", cloud_shade="#c2c6d6",
        stars=0, aurora=0,
        horizon=dict(style="hills", far=0.06, near=0.035, far_color="#b2c49a", near_color="#7f9d66", haze=0.65)),
    "ice": dict(
        ramp=[(0.0, "#060c18"), (0.47, "#0c1626"), (0.5, "#1d3a5c"), (0.6, "#0d1d36"), (1.0, "#040a1c")],
        sun=(0.2, 1, 0.3), sun_color="#cfe6ff", sun_size=0.02, glow=0.12,
        clouds=0.08, cloud_scale=0.7, cloud_lit="#9fb8d8", cloud_shade="#16243a",
        stars=1.0, aurora=0.9,
        horizon=dict(style="mountains", far=0.08, near=0.05, far_color="#5d7a9c", near_color="#22344d", haze=0.3)),
}
RING = 500.0  # metres out to the silhouettes


def rgb(h):
    h = h.lstrip("#")
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    # sRGB -> linear, which is what node colours are in
    return tuple(((v + 0.055) / 1.055) ** 2.4 if v > 0.04045 else v / 12.92 for v in c) + (1.0,)


# ------------------------------------------------------------------ world nodes
class G:
    def __init__(self, nt):
        self.nt = nt

    def node(self, kind, loc, parent=None, label=None, **inputs):
        n = self.nt.nodes.new(kind)
        n.location = loc
        if parent: n.parent = parent
        if label: n.label = label
        for k, v in inputs.items():
            if k in ("operation", "data_type", "noise_dimensions", "feature", "distance", "wave_type", "bands_direction", "blend_type", "clamp_result", "interpolation_type", "voronoi_dimensions", "distance"):
                setattr(n, k, v)
            else:
                n.inputs[k].default_value = v
        return n

    def link(self, a, b):
        self.nt.links.new(a, b)

    def math(self, op, a, b=None, loc=(0, 0), parent=None, label=None):
        n = self.node("ShaderNodeMath", loc, parent, label, operation=op)
        for i, x in enumerate((a, b)):
            if x is None: continue
            if isinstance(x, (int, float)): n.inputs[i].default_value = x
            else: self.link(x, n.inputs[i])
        return n.outputs[0]

    def frame(self, name, color):
        f = self.nt.nodes.new("NodeFrame")
        f.label = name
        f.use_custom_color = True
        f.color = color
        f.label_size = 28
        return f

    def ramp(self, loc, parent, stops, label):
        n = self.node("ShaderNodeValToRGB", loc, parent, label)
        cr = n.color_ramp
        while len(cr.elements) > 1: cr.elements.remove(cr.elements[-1])
        cr.elements[0].position, cr.elements[0].color = stops[0][0], stops[0][1]
        for p, c in stops[1:]:
            e = cr.elements.new(p)
            e.color = c
        return n


def build_world(name, t):
    w = bpy.data.worlds.get(name) or bpy.data.worlds.new(name)
    w.use_nodes = True
    nt = w.node_tree
    nt.nodes.clear()
    g = G(nt)
    # direction and height (z = up)
    tc = g.node("ShaderNodeTexCoord", (-1800, 0))
    dirn = g.node("ShaderNodeVectorMath", (-1600, 0), operation="NORMALIZE")
    g.link(tc.outputs["Generated"], dirn.inputs[0])
    sep = g.node("ShaderNodeSeparateXYZ", (-1400, 0))
    g.link(dirn.outputs[0], sep.inputs[0])
    z = sep.outputs["Z"]

    # Gradient
    fg = g.frame("Gradient: down (left) - horizon (middle) - up (right)", (0.25, 0.35, 0.5))
    mr = g.node("ShaderNodeMapRange", (-1100, 400), fg, "height", **{"From Min": -1.0, "From Max": 1.0})
    g.link(z, mr.inputs["Value"])
    grad = g.ramp((-850, 400), fg, [(p, rgb(c)) for p, c in t["ramp"]], "Sky gradient")
    g.link(mr.outputs[0], grad.inputs[0])
    col = grad.outputs["Color"]

    # Stars
    fs = g.frame("Stars", (0.2, 0.2, 0.35))
    sc = g.node("ShaderNodeVectorMath", (-1100, -300), fs, operation="SCALE")
    g.link(dirn.outputs[0], sc.inputs[0]); sc.inputs["Scale"].default_value = 260
    vor = g.node("ShaderNodeTexVoronoi", (-900, -300), fs, voronoi_dimensions="3D")
    vor.inputs["Randomness"].default_value = 1.0
    g.link(sc.outputs[0], vor.inputs["Vector"])
    dot = g.node("ShaderNodeMapRange", (-700, -300), fs, "star size", **{"From Min": 0.12, "From Max": 0.0})
    g.link(vor.outputs["Distance"], dot.inputs["Value"])
    rare = g.node("ShaderNodeMapRange", (-700, -500), fs, "how many", **{"From Min": 0.9, "From Max": 1.0})
    g.link(vor.outputs["Color"], rare.inputs["Value"])  # (Color.r is random per cell)
    st = g.math("MULTIPLY", dot.outputs[0], rare.outputs[0], (-500, -350), fs)
    above = g.node("ShaderNodeMapRange", (-700, -700), fs, "fade at horizon", **{"From Min": -0.05, "From Max": 0.3})
    g.link(z, above.inputs["Value"])
    st = g.math("MULTIPLY", st, above.outputs[0], (-350, -400), fs)
    stars_k = g.node("ShaderNodeValue", (-500, -600), fs, "Stars strength")
    stars_k.outputs[0].default_value = t["stars"] * 3
    st = g.math("MULTIPLY", st, stars_k.outputs[0], (-200, -450), fs)
    add_s = g.node("ShaderNodeMix", (100, 200), None, "+ stars", data_type="RGBA", blend_type="ADD")
    add_s.inputs[0].default_value = 1.0
    g.link(col, add_s.inputs[6]); g.link(st, add_s.inputs[7])
    col = add_s.outputs[2]

    # Aurora
    fa = g.frame("Aurora", (0.15, 0.35, 0.25))
    zp = g.math("ADD", z, 0.35, (-1100, -900), fa)
    xy = g.node("ShaderNodeCombineXYZ", (-900, -900), fa)
    g.link(g.math("DIVIDE", sep.outputs["X"], zp, (-1000, -1000), fa), xy.inputs["X"])
    g.link(g.math("DIVIDE", sep.outputs["Y"], zp, (-1000, -1100), fa), xy.inputs["Y"])
    wv = g.node("ShaderNodeTexWave", (-700, -950), fa, wave_type="BANDS", bands_direction="Y",
                Scale=0.35, Distortion=9.0, Detail=3.0, **{"Detail Scale": 1.2})
    g.link(xy.outputs[0], wv.inputs["Vector"])
    rays = g.node("ShaderNodeTexWave", (-700, -1250), fa, wave_type="BANDS", bands_direction="X", Scale=4.0, Distortion=2.0)
    g.link(xy.outputs[0], rays.inputs["Vector"])
    band = g.node("ShaderNodeMapRange", (-500, -950), fa, "curtain width", **{"From Min": 0.7, "From Max": 1.0})
    g.link(wv.outputs["Fac"], band.inputs["Value"])
    ar = g.math("MULTIPLY", band.outputs[0], g.math("ADD", g.math("MULTIPLY", rays.outputs["Fac"], 0.5, (-500, -1250), fa), 0.5, (-350, -1250), fa), (-300, -1000), fa)
    up2 = g.node("ShaderNodeMapRange", (-500, -1450), fa, "fade low", **{"From Min": 0.02, "From Max": 0.3})
    g.link(z, up2.inputs["Value"])
    ar = g.math("MULTIPLY", ar, up2.outputs[0], (-150, -1050), fa)
    acol = g.ramp((-350, -1600), fa, [(0.0, rgb("#3dffa0")), (0.6, rgb("#3dffa0")), (1.0, rgb("#8a5cff"))], "Aurora colours (low - high)")
    g.link(z, acol.inputs[0])
    ak = g.node("ShaderNodeValue", (-150, -1300), fa, "Aurora strength")
    ak.outputs[0].default_value = t["aurora"]
    ar = g.math("MULTIPLY", ar, ak.outputs[0], (0, -1100), fa)
    aur = g.node("ShaderNodeMix", (150, -1100), fa, data_type="RGBA", blend_type="MULTIPLY")
    aur.inputs[0].default_value = 1.0
    g.link(acol.outputs["Color"], aur.inputs[6])
    g.link(ar, aur.inputs[7])  # float -> grey
    add_a = g.node("ShaderNodeMix", (350, 200), None, "+ aurora", data_type="RGBA", blend_type="ADD")
    add_a.inputs[0].default_value = 1.0
    g.link(col, add_a.inputs[6]); g.link(aur.outputs[2], add_a.inputs[7])
    col = add_a.outputs[2]

    # Sun
    fsun = g.frame("Sun: drag the ball to aim it", (0.5, 0.4, 0.15))
    nrm = g.node("ShaderNodeNormal", (-1100, 900), fsun, "Sun direction")
    sx, sy, sz = t["sun"]
    l = math.sqrt(sx * sx + sy * sy + sz * sz)
    nrm.outputs["Normal"].default_value = (sx / l, sy / l, sz / l)
    g.link(dirn.outputs[0], nrm.inputs["Normal"])
    cs = g.math("MAXIMUM", nrm.outputs["Dot"], 0.0, (-900, 900), fsun)
    glow = g.math("ADD", g.math("MULTIPLY", g.math("POWER", cs, 8.0, (-700, 1000), fsun), 0.6, (-550, 1000), fsun),
                  g.math("MULTIPLY", g.math("POWER", cs, 64.0, (-700, 850), fsun), 0.8, (-550, 850), fsun), (-400, 950), fsun)
    gk = g.node("ShaderNodeValue", (-400, 1100), fsun, "Glow")
    gk.outputs[0].default_value = t["glow"]
    glow = g.math("MULTIPLY", glow, gk.outputs[0], (-250, 1000), fsun)
    size = t["sun_size"]
    disc = g.node("ShaderNodeMapRange", (-700, 700), fsun, "Disc size", **{"From Min": math.cos(size), "From Max": math.cos(size * 0.8)})
    g.link(nrm.outputs["Dot"], disc.inputs["Value"])
    disc_s = g.math("MULTIPLY", disc.outputs[0], 6.0, (-500, 700), fsun)
    sunk = g.math("ADD", glow, disc_s, (-100, 900), fsun)
    sunc = g.node("ShaderNodeRGB", (-300, 750), fsun, "Sun colour")
    sunc.outputs[0].default_value = rgb(t["sun_color"])
    sunl = g.node("ShaderNodeMix", (100, 850), fsun, data_type="RGBA", blend_type="MULTIPLY")
    sunl.inputs[0].default_value = 1.0
    g.link(sunc.outputs[0], sunl.inputs[6]); g.link(sunk, sunl.inputs[7])
    add_sun = g.node("ShaderNodeMix", (600, 200), None, "+ sun", data_type="RGBA", blend_type="ADD")
    add_sun.inputs[0].default_value = 1.0
    g.link(col, add_sun.inputs[6]); g.link(sunl.outputs[2], add_sun.inputs[7])
    col = add_sun.outputs[2]

    # Clouds
    fc = g.frame("Clouds: the ramp sets how much sky they cover", (0.4, 0.4, 0.45))
    zc = g.math("ADD", z, 0.12, (-1100, 1500), fc)
    cxy = g.node("ShaderNodeCombineXYZ", (-900, 1500), fc)
    g.link(g.math("DIVIDE", sep.outputs["X"], zc, (-1000, 1600), fc), cxy.inputs["X"])
    g.link(g.math("DIVIDE", sep.outputs["Y"], zc, (-1000, 1450), fc), cxy.inputs["Y"])
    nz = g.node("ShaderNodeTexNoise", (-700, 1500), fc, "Cloud shapes", noise_dimensions="2D",
                Scale=1.3 * t["cloud_scale"], Detail=6.0, Roughness=0.55)
    g.link(cxy.outputs[0], nz.inputs["Vector"])
    cov = t["clouds"]
    lo = max(0.0, 1 - cov - 0.05) * 0.5 + 0.25
    cramp = g.ramp((-450, 1500), fc, [(0.0, rgb(t["cloud_shade"])), (min(0.99, lo), rgb(t["cloud_shade"])), (min(1.0, lo + 0.2), rgb(t["cloud_lit"]))], "Cloud colours")
    camt = g.node("ShaderNodeMapRange", (-450, 1250), fc, "Cover", **{"From Min": lo, "From Max": min(1.0, lo + 0.15)})
    g.link(nz.outputs["Fac"], cramp.inputs[0]); g.link(nz.outputs["Fac"], camt.inputs["Value"])
    hz = g.node("ShaderNodeMapRange", (-450, 1050), fc, "fade at horizon", **{"From Min": 0.0, "From Max": 0.15})
    g.link(z, hz.inputs["Value"])
    ck = g.node("ShaderNodeValue", (-450, 900), fc, "Clouds strength")
    ck.outputs[0].default_value = 0.95 if cov > 0 else 0.0
    cm = g.math("MULTIPLY", g.math("MULTIPLY", camt.outputs[0], hz.outputs[0], (-250, 1200), fc), ck.outputs[0], (-100, 1150), fc)
    mixc = g.node("ShaderNodeMix", (850, 200), None, "clouds over", data_type="RGBA")
    g.link(cm, mixc.inputs[0]); g.link(col, mixc.inputs[6]); g.link(cramp.outputs["Color"], mixc.inputs[7])
    col = mixc.outputs[2]

    bg = g.node("ShaderNodeBackground", (1100, 200))
    g.link(col, bg.inputs["Color"])
    out = g.node("ShaderNodeOutputWorld", (1300, 200))
    g.link(bg.outputs[0], out.inputs["Surface"])
    return w


# ------------------------------------------------------------------ horizon meshes
def ridge(style, a, freq, seed):
    rnd = random.Random(seed)
    if style == "city":
        return None
    # sum of sines round the ring: wraps seamlessly
    terms = [(k, rnd.random() * 6.28, 1 / k ** (1.1 if style == "mountains" else 1.6)) for k in range(1, 40)]
    v = sum(amp * math.sin(k * a * freq / 1.6 + ph) for k, ph, amp in terms)
    norm = sum(amp for _, _, amp in terms)
    v = v / norm * 0.5 + 0.5
    if style == "mountains":
        v = 1 - abs(v * 2 - 1)  # ridged
        return v ** 1.5 * 1.4
    if style == "dunes":
        return v ** 1.6 * 1.3
    return v  # hills


def flat_material(name, color, haze_color, haze):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    c = [a * (1 - haze) + b * haze for a, b in zip(rgb(color)[:3], rgb(haze_color)[:3])] + [1.0]
    rgbn = nt.nodes.new("ShaderNodeRGB"); rgbn.location = (-400, 0); rgbn.label = "Colour (hazed)"
    rgbn.outputs[0].default_value = c
    em = nt.nodes.new("ShaderNodeEmission"); em.location = (-150, 0)
    nt.links.new(rgbn.outputs[0], em.inputs["Color"])
    out = nt.nodes.new("ShaderNodeOutputMaterial"); out.location = (100, 0)
    nt.links.new(em.outputs[0], out.inputs["Surface"])
    return m


def window_material(name, color, haze_color, haze, lights):
    m = flat_material(name, color, haze_color, haze)
    nt = m.node_tree
    em = next(n for n in nt.nodes if n.type == "EMISSION")
    base = em.inputs["Color"].links[0].from_node
    br = nt.nodes.new("ShaderNodeTexBrick"); br.location = (-700, -250); br.label = "Windows"
    br.inputs["Scale"].default_value = 1.0
    br.inputs["Mortar Size"].default_value = 0.35
    br.inputs["Color1"].default_value = rgb("#ffd27a")
    br.inputs["Color2"].default_value = rgb("#3a2a18")
    br.inputs["Mortar"].default_value = (0, 0, 0, 1)
    tc = nt.nodes.new("ShaderNodeTexCoord"); tc.location = (-1100, -250)
    mp = nt.nodes.new("ShaderNodeMapping"); mp.location = (-900, -250)
    mp.inputs["Scale"].default_value = (0.6, 0.6, 1.6)
    nt.links.new(tc.outputs["Object"], mp.inputs[0]); nt.links.new(mp.outputs[0], br.inputs["Vector"])
    mix = nt.nodes.new("ShaderNodeMix"); mix.location = (-400, -150); mix.data_type = "RGBA"; mix.blend_type = "ADD"
    mix.inputs[0].default_value = lights
    nt.links.new(base.outputs[0], mix.inputs[6]); nt.links.new(br.outputs["Color"], mix.inputs[7])
    nt.links.new(mix.outputs[2], em.inputs["Color"])
    return m


def ring_mesh(name, style, height, seed, freq, coll, mat, z0=-0.03):
    """A band of silhouette round the ring: height is radians of sky"""
    verts, faces = [], []
    n = 720
    for i in range(n):
        a = i / n * math.tau
        h = ridge(style, a, freq, seed)
        top = math.tan(height * h) * RING
        bot = math.tan(z0) * RING - 40
        x, y = math.cos(a) * RING, math.sin(a) * RING
        verts += [(x, y, bot), (x, y, top)]
    for i in range(n):
        j = (i + 1) % n
        faces.append((i * 2, j * 2, j * 2 + 1, i * 2 + 1))
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.materials.append(mat)
    ob = bpy.data.objects.new(name, me)
    coll.objects.link(ob)
    return ob


def city(name, height, seed, coll, mat, radius):
    rnd = random.Random(seed)
    me = bpy.data.meshes.new(name)
    verts, faces = [], []
    a = 0.0
    while a < math.tau:
        w = rnd.uniform(0.006, 0.02)
        h = rnd.random()
        top = math.tan(height * (0.25 + h * h * 0.9 + (0.5 if h > 0.93 else 0))) * radius
        d = rnd.uniform(4, 12)
        base = len(verts)
        for (aa, r) in ((a, radius), (a + w, radius), (a + w, radius + d), (a, radius + d)):
            verts.append((math.cos(aa) * r, math.sin(aa) * r, -40))
        for (aa, r) in ((a, radius), (a + w, radius), (a + w, radius + d), (a, radius + d)):
            verts.append((math.cos(aa) * r, math.sin(aa) * r, top))
        faces += [(base, base + 1, base + 5, base + 4), (base + 1, base + 2, base + 6, base + 5),
                  (base + 3, base, base + 4, base + 7), (base + 4, base + 5, base + 6, base + 7)]
        a += w + rnd.uniform(0, 0.004)
    me.from_pydata(verts, [], faces)
    me.materials.append(mat)
    ob = bpy.data.objects.new(name, me)
    coll.objects.link(ob)
    return ob


def build_horizon(theme, t, coll):
    hzn = t["horizon"]
    if not hzn:
        return
    horizon_col = t["ramp"][[p for p, _ in t["ramp"]].index(0.5)][1]
    s = hzn["style"]
    if s == "city":
        far = window_material(f"SKY_{theme}_far", hzn["far_color"], horizon_col, hzn["haze"], hzn.get("lights", 0) * 0.5)
        near = window_material(f"SKY_{theme}_near", hzn["near_color"], horizon_col, hzn["haze"] * 0.25, hzn.get("lights", 0))
        city(f"{theme} far", hzn["far"], 2, coll, far, RING)
        city(f"{theme} near", hzn["near"], 7, coll, near, RING * 0.8)
    else:
        far = flat_material(f"SKY_{theme}_far", hzn["far_color"], horizon_col, hzn["haze"])
        near = flat_material(f"SKY_{theme}_near", hzn["near_color"], horizon_col, hzn["haze"] * 0.25)
        ring_mesh(f"{theme} far", s, hzn["far"], 2, 1.6, coll, far)
        o = ring_mesh(f"{theme} near", s, hzn["near"], 7, 1.1, coll, near)
        o.scale = (0.8, 0.8, 0.8)


# ------------------------------------------------------------------ preview
def preview_platform(coll):
    if coll.objects:
        return
    mat = bpy.data.materials.get("SKY_preview_block") or bpy.data.materials.new("SKY_preview_block")
    mat.diffuse_color = (0.75, 0.7, 0.6, 1)
    for x in range(-2, 3):
        for y in range(-1, 4):
            if (x + y) % 5 == 0: continue
            bpy.ops.mesh.primitive_cube_add(size=1, location=(x, y, -1.5))
            ob = bpy.context.object
            ob.data.materials.append(mat)
            for c in ob.users_collection: c.objects.unlink(ob)
            coll.objects.link(ob)
    bpy.ops.mesh.primitive_uv_sphere_add(radius=0.5, location=(0, 0, -0.5))
    ball = bpy.context.object
    bm = bpy.data.materials.new("SKY_preview_ball"); bm.diffuse_color = (0.9, 0.45, 0.15, 1)
    ball.data.materials.append(bm)
    for c in ball.users_collection: c.objects.unlink(ball)
    coll.objects.link(ball)
    coll.hide_render = True


def build():
    prev = bpy.data.collections.get("Preview platform") or bpy.data.collections.new("Preview platform")
    for theme, t in THEMES.items():
        name = f"Sky {theme}"
        sc = bpy.data.scenes.get(name) or bpy.data.scenes.new(name)
        sc.world = build_world(f"SKY_{theme}", t)
        sc.render.engine = "BLENDER_EEVEE"
        sc.render.resolution_x, sc.render.resolution_y = 4096, 2048
        sc.cycles.samples = 32
        sc.view_settings.view_transform = "Standard"
        # horizon collection (rebuilt)
        cname = f"SKY_{theme} horizon"
        old = bpy.data.collections.get(cname)
        if old:
            for o in list(old.objects): bpy.data.objects.remove(o)
            bpy.data.collections.remove(old)
        coll = bpy.data.collections.new(cname)
        sc.collection.children.link(coll)
        build_horizon(theme, t, coll)
        if prev.name not in sc.collection.children: sc.collection.children.link(prev)
        # cameras
        for cam_name, pano in (("SkyView", False), ("SkyPano", True)):
            full = f"{cam_name} {theme}"
            ob = bpy.data.objects.get(full)
            if not ob:
                cd = bpy.data.cameras.new(full)
                ob = bpy.data.objects.new(full, cd)
                sc.collection.objects.link(ob)
            cd = ob.data
            cd.clip_end = 3000
            if pano:
                cd.type = "PANO"
                cd.panorama_type = "EQUIRECTANGULAR"
                ob.location = (0, 0, 0)
                ob.rotation_euler = (math.pi / 2, 0, -math.pi / 2)
            else:
                cd.lens = 24
                ob.location = (0, -6, 1.5)
                ob.rotation_euler = (math.radians(84), 0, 0)
                sc.camera = ob
    preview_platform(prev)


build()
