# Bryce 3D-style sky concepts (issue #46): late-90s fractal landscapes.
# Nothing but terrain, water, sky and cloud - the way Bryce 2-4 built them:
#   - fractal (ridged multifractal) terrains rising out of an infinite water plane,
#     square heightfields sunk into the water at their edges
#   - "altitude + slope" procedural materials: strata bands, a snow line, a green
#     shore, glossy plasticky highlights and a fine bump
#   - mirror water with small ripples
#   - a gradient sky dome with a sun disc and big halo; a flat cloud plane overhead
#     (it casts shadows on the land)
#   - uniform distance haze that melts everything into the horizon colour
#   - a hard-shadowed sun, flat ambient fill, Standard (not filmic) colour, 640x480
# Run headless:
#   Blender -b --python sky_bryce.py -- <out.blend> <render dir>
# It builds one scene per look, "Bryce <look>", with cameras "View A", "View B"
# and "Pano" (360, the image the game would load), renders them, and saves.
import bpy, math, random, sys, os
from mathutils import noise, Vector

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
OUT_BLEND = argv[0] if argv else None
OUT_DIR = argv[1] if len(argv) > 1 else None
ONLY = argv[2].split(",") if len(argv) > 2 and argv[2] != "all" else None
# ALT: camera height in metres. 0 = the sea-level views (round 1); e.g. 15000
# puts the camera in the stratosphere, over a landscape scaled to match.
ALT = float(argv[3]) if len(argv) > 3 else 0.0

# Skies seen from high up: deep blue (near black) overhead, the colour packed
# into a thin band at the horizon
HIGH_SKY = {
    "classic": [(0.0, "#9fb4c8"), (0.5, "#d6e2ee"), (0.51, "#a9c6e6"), (0.56, "#4f86d6"), (0.7, "#1a3c9a"), (1.0, "#050e3a")],
    "sunset": [(0.0, "#3a1830"), (0.5, "#ffb050"), (0.508, "#ff7a3c"), (0.53, "#c8407a"), (0.6, "#4a2a7a"), (1.0, "#05051a")],
    "alien": [(0.0, "#2a3a2a"), (0.5, "#d8f0b0"), (0.51, "#8ad8a0"), (0.56, "#1f8a7a"), (0.7, "#0a3a4a"), (1.0, "#020e18")],
    "canyon": [(0.0, "#8a7060"), (0.5, "#e8dcc8"), (0.51, "#a8c8e8"), (0.56, "#3a76d0"), (0.7, "#0a2a8a"), (1.0, "#020a30")],
    "dawn": [(0.0, "#8a7a8a"), (0.5, "#ffd8c0"), (0.51, "#ffc0b0"), (0.55, "#c8a0d0"), (0.66, "#6a78c0"), (1.0, "#101a4a")],
    "volcanic": [(0.0, "#5a4a5a"), (0.5, "#f0c8b8"), (0.51, "#e8a8b0"), (0.55, "#a888b8"), (0.66, "#5a5a9a"), (1.0, "#101030")],
    "polar": [(0.0, "#30405a"), (0.5, "#c8d8f0"), (0.508, "#f0c8d8"), (0.53, "#7088c0"), (0.62, "#1a2a6a"), (1.0, "#02040f")],
}


def stratos(key, L):
    """The same look, rescaled for a camera ALT metres up."""
    L = dict(L)
    L["sky"] = HIGH_SKY[key]
    L["haze_dist"] = L["haze_dist"] * 28
    L["clouds"] = dict(L["clouds"], height=L["clouds"]["height"] * 2.2, scale=L["clouds"]["scale"] * 3)
    L["ripple_scale"] = 0.002
    L["ripple"] = L["ripple"] * 0.5
    for k, v in HIGH_TWEAK.get(key, {}).items():
        L[k] = dict(L[k], **v) if isinstance(v, dict) else v
    return L


# 360 sizes for the high skies; 4096 x 2048 unless named here
HIGH_PANO_SIZE = {"alien": (8192, 4096)}  # moss levels use it (#46)

# per look, on top of stratos(): streaky clouds smear up close, so they get
# rounder; less haze so the land and water keep their colour
HIGH_TWEAK = {
    "sunset": dict(haze_dist=3800 * 55, clouds=dict(stretch=0.55, cover=0.56)),
    "alien": dict(clouds=dict(cover=0.53)),
    "dawn": dict(haze_dist=4500 * 42, water="#3a4a8a"),
    "polar": dict(haze_dist=5000 * 38),
    "volcanic": dict(haze_dist=5000 * 80, water="#3a8a8a", land_count=90, land_scale=1.7,
                     clouds=dict(cover=0.6, soft=0.08),
                     # bold bands like the reference, matte rock
                     band_m=1200.0, band_vary=2.2, terrace_soft=0.45, rock_rough=0.9, rock_spec=0.15,
                     # stops spaced unevenly: wide beds next to thin seams
                     rock=[(0.0, "#5e2a26"), (0.05, "#a0402a"), (0.22, "#d0806e"), (0.26, "#f0e2cc"),
                           (0.31, "#a89ab8"), (0.47, "#7a5478"), (0.5, "#5a8a88"), (0.53, "#b0a0b8"),
                           (0.71, "#b84a30"), (0.75, "#d0a060"), (0.9, "#eadcc6"), (1.0, "#8a5a70")]),  # a little less cloud than 0.5
    "canyon": dict(haze_dist=6500 * 50, water="#0a3a5a", gloss=0.01, clouds=dict(stretch=0.45, cover=0.57, soft=0.12)),
}

LOOKS = {
    # Classic: blue sky, cumulus, pink-tan strata peaks with snow, mirror lake
    "classic": dict(
        sky=[(0.0, "#9fb4c8"), (0.5, "#d6e2ee"), (0.53, "#a9c6e6"), (0.65, "#5f93d6"), (1.0, "#1846a8")],
        haze="#d6e2ee", haze_dist=5200,
        sun=(0.75, -0.35, 0.5), sun_color="#fff6e6", sun_power=4.2, disc=0.9, halo=0.6,
        ambient="#8fa6c4", amb=0.35,
        clouds=dict(height=1400, scale=1800, cover=0.47, lit="#ffffff", shade="#9eb0cc", stretch=1.0, soft=0.08),
        rock=[(0.0, "#7a5048"), (0.35, "#c98f72"), (0.55, "#e7bf98"), (0.75, "#b07462"), (1.0, "#e9cfae")],
        strata=7.0, shore="#5f7a3a", shore_line=0.16, snow="#f4f6fa", snow_line=0.72,
        water="#0b2c48", ripple=0.06, gloss=0.03,
        terrace=0, seed=3, hero=dict(yaw=0, dist=1000, size=1300, height=520),
        views=[dict(yaw=0, pitch=4, z=18, lens=28), dict(yaw=140, pitch=3, z=30, lens=24)]),
    # Sunset: low orange sun straight ahead, glitter path on the water, dark peaks
    "sunset": dict(
        sky=[(0.0, "#3a1830"), (0.5, "#ffb050"), (0.515, "#ff8a3c"), (0.56, "#d8507a"), (0.68, "#6a3a8a"), (1.0, "#16104a")],
        haze="#ffa050", haze_dist=3800,
        sun=(0.0, 1.0, 0.06), sun_color="#ffb070", sun_power=3.2, disc=1.4, halo=1.6,
        ambient="#6a4a8a", amb=0.45,
        clouds=dict(height=1700, scale=2600, cover=0.52, lit="#ffb08a", shade="#5a3a7a", stretch=0.18, soft=0.05),
        rock=[(0.0, "#2a1a2a"), (0.4, "#5a3040"), (0.6, "#8a4a48"), (1.0, "#b06a50")],
        strata=5.0, shore="#3a2a2a", shore_line=0.1, snow="#ffd0c0", snow_line=0.85,
        water="#1a0e2a", ripple=0.09, gloss=0.04,
        terrace=0, seed=11, hero=dict(yaw=-28, dist=1300, size=1500, height=560),
        views=[dict(yaw=0, pitch=3, z=14, lens=30), dict(yaw=-60, pitch=2, z=24, lens=26)]),
    # Alien: the green-sky, magenta-rock look every Bryce gallery had
    "alien": dict(
        sky=[(0.0, "#2a3a2a"), (0.5, "#d8f0b0"), (0.53, "#9ee0a8"), (0.66, "#2fa08a"), (1.0, "#0a3a4a")],
        haze="#d8f0b0", haze_dist=4500,
        sun=(0.6, 0.6, 0.3), sun_color="#fff8c0", sun_power=4.0, disc=1.2, halo=0.9,
        ambient="#5a8a7a", amb=0.4,
        clouds=dict(height=1200, scale=1400, cover=0.5, lit="#fffbd8", shade="#7aa88a", stretch=1.0, soft=0.12),
        rock=[(0.0, "#3a1040"), (0.3, "#8a2a7a"), (0.5, "#d860a0"), (0.7, "#6a2a8a"), (1.0, "#f0a0c8")],
        strata=10.0, shore="#c0b040", shore_line=0.08, snow="#e8fff0", snow_line=0.9,
        water="#2a0a3a", ripple=0.05, gloss=0.02,
        terrace=0, seed=27, hero=dict(yaw=20, dist=1100, size=1200, height=600),
        views=[dict(yaw=20, pitch=5, z=16, lens=28), dict(yaw=200, pitch=3, z=26, lens=24)]),
    # Canyon: terraced red-rock mesas in a still lake, deep blue sky, high cirrus
    "canyon": dict(
        sky=[(0.0, "#8a7060"), (0.5, "#e8dcc8"), (0.53, "#b8d0e8"), (0.62, "#4a86d8"), (1.0, "#0a2a8a")],
        haze="#e8dcc8", haze_dist=6500,
        sun=(0.7, -0.2, 0.55), sun_color="#fff2dc", sun_power=4.5, disc=0.8, halo=0.4,
        ambient="#8a9ab8", amb=0.3,
        clouds=dict(height=2400, scale=3000, cover=0.6, lit="#ffffff", shade="#c8d4e8", stretch=0.12, soft=0.18),
        rock=[(0.0, "#6a2a18"), (0.25, "#b0502a"), (0.45, "#d8884a"), (0.6, "#e8c088"), (0.8, "#a8482a"), (1.0, "#d89a68")],
        strata=14.0, shore="#8a6a3a", shore_line=0.05, snow="#ffffff", snow_line=2.0,
        water="#0a2a3a", ripple=0.03, gloss=0.015,
        terrace=6, seed=5, hero=dict(yaw=-15, dist=900, size=1100, height=330),
        views=[dict(yaw=-15, pitch=4, z=12, lens=28), dict(yaw=120, pitch=3, z=20, lens=24)]),
    # Dawn (garden): soft low morning sun, peach and lilac, green islands, pink-lit puffs
    "dawn": dict(
        sky=[(0.0, "#8a7a8a"), (0.5, "#ffd8c0"), (0.53, "#ffc0b0"), (0.6, "#c8a0d0"), (0.75, "#7a88c8"), (1.0, "#3a4a9a")],
        haze="#ffd8c0", haze_dist=4500,
        sun=(0.55, 0.8, 0.14), sun_color="#ffe0c0", sun_power=3.4, disc=1.1, halo=1.0,
        ambient="#9a8ab0", amb=0.45,
        clouds=dict(height=1300, scale=1500, cover=0.52, lit="#ffe0d8", shade="#a88ab8", stretch=1.0, soft=0.1),
        rock=[(0.0, "#5a4a50"), (0.4, "#9a8080"), (0.65, "#c8a8a0"), (1.0, "#e8d0c8")],
        strata=5.0, shore="#5a8a3a", shore_line=0.42, snow="#fff4f0", snow_line=0.86,
        water="#2a3a6a", ripple=0.05, gloss=0.025,
        terrace=0, seed=41, hero=dict(yaw=-30, dist=1100, size=1300, height=420),
        views=[dict(yaw=-35, pitch=3, z=16, lens=28), dict(yaw=150, pitch=3, z=24, lens=24)]),
    # Polar (ice): the sun just over the horizon, a near-black sky, peaks deep in snow
    "polar": dict(
        sky=[(0.0, "#30405a"), (0.5, "#c8d8f0"), (0.515, "#f0c8d8"), (0.56, "#7088c0"), (0.7, "#1a2a6a"), (1.0, "#040820")],
        haze="#c8d8f0", haze_dist=5000,
        sun=(-0.3, 1.0, 0.05), sun_color="#ffe8e0", sun_power=2.6, disc=1.0, halo=0.8,
        ambient="#6a80b0", amb=0.55,
        clouds=dict(height=1500, scale=2000, cover=0.58, lit="#e8f0ff", shade="#5a6a9a", stretch=0.7, soft=0.08),
        rock=[(0.0, "#1a2030"), (0.4, "#3a4a60"), (0.7, "#6a7a90"), (1.0, "#a8b8c8")],
        strata=6.0, shore="#d8e4f0", shore_line=0.05, snow="#f4f8ff", snow_line=0.22,
        water="#050a1a", ripple=0.04, gloss=0.015,
        terrace=0, seed=53, hero=dict(yaw=20, dist=1000, size=1300, height=620),
        views=[dict(yaw=15, pitch=3, z=16, lens=28), dict(yaw=-160, pitch=3, z=24, lens=24)]),
    # Volcanic ancient ocean (#54): terraced mesas banded like the strata block,
    # teal mineral flats where the old sea dried, a violet sky glowing pink low
    "volcanic": dict(
        sky=[(0.0, "#5a4a5a"), (0.5, "#f0c8b8"), (0.53, "#e8a8b0"), (0.6, "#a888b8"), (0.75, "#6a6aa8"), (1.0, "#2a2a6a")],
        haze="#f0c8b8", haze_dist=5000,
        sun=(-0.85, 0.3, 0.16), sun_color="#ffe0c8", sun_power=3.6, disc=1.1, halo=1.0,
        ambient="#9a88b0", amb=0.45,
        clouds=dict(height=1500, scale=1600, cover=0.5, lit="#f6d8dc", shade="#8a7aa8", stretch=1.0, soft=0.1),
        rock=[(0.0, "#6e3a34"), (0.18, "#a5503b"), (0.32, "#c58e86"), (0.46, "#e9dccb"), (0.58, "#b7aab8"),
              (0.7, "#8c6e86"), (0.82, "#a5503b"), (0.92, "#c69a5c"), (1.0, "#e9dccb")],
        strata=16.0, shore="#7ab8b0", shore_line=0.1, snow="#ffffff", snow_line=2.0,
        water="#2a6a72", ripple=0.04, gloss=0.02,
        terrace=5, seed=61, hero=dict(yaw=-20, dist=1000, size=1200, height=380),
        views=[dict(yaw=-25, pitch=3, z=14, lens=28), dict(yaw=140, pitch=3, z=22, lens=24)]),
}


def lin(h):
    h = h.lstrip("#")
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(((v + 0.055) / 1.055) ** 2.4 if v > 0.04045 else v / 12.92 for v in c) + (1.0,)


def unit(v):
    v = Vector(v)
    v.normalize()
    return v


# ------------------------------------------------------------------ node helpers
class N:
    def __init__(self, nt):
        self.nt = nt
        self.x = 0

    def add(self, kind, **kw):
        n = self.nt.nodes.new(kind)
        n.location = (self.x, 0)
        self.x += 200
        for k, v in kw.items():
            if hasattr(n, k) and not k[0].isupper():
                setattr(n, k, v)
            else:
                n.inputs[k].default_value = v
        return n

    def link(self, a, b):
        self.nt.links.new(a, b)

    def m(self, op, a, b=None, clamp=False):
        n = self.add("ShaderNodeMath", operation=op, use_clamp=clamp)
        for i, x in enumerate((a, b)):
            if x is None: continue
            if isinstance(x, (int, float)): n.inputs[i].default_value = x
            else: self.link(x, n.inputs[i])
        return n.outputs[0]

    def smooth(self, x, lo, hi):
        n = self.add("ShaderNodeMapRange", interpolation_type="SMOOTHSTEP")
        self.link(x, n.inputs["Value"])
        n.inputs["From Min"].default_value = lo
        n.inputs["From Max"].default_value = hi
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
        for sock, v in (("Factor", f), ("A", a), ("B", b)):
            s = n.inputs[sock] if sock == "Factor" else [i for i in n.inputs if i.name == sock and i.type == "RGBA"][0]
            if isinstance(v, (int, float)): s.default_value = v
            elif isinstance(v, tuple): s.default_value = v
            else: self.link(v, s)
        return [o for o in n.outputs if o.type == "RGBA"][0]


def new_mat(name):
    m = bpy.data.materials.get(name)
    if m: bpy.data.materials.remove(m)
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    m.node_tree.nodes.clear()
    return m, N(m.node_tree)


def hazed(g, shader, L, mask=None):
    """Bryce haze: blend toward the horizon colour with distance from the eye."""
    cam = g.add("ShaderNodeCameraData")
    d = g.m("DIVIDE", cam.outputs["View Distance"], -L["haze_dist"])
    f = g.m("SUBTRACT", 1.0, g.m("EXPONENT", d), clamp=True)
    if mask is not None: f = g.m("MULTIPLY", f, mask)  # only haze what is there
    em = g.add("ShaderNodeEmission", Color=lin(L["haze"]), Strength=1.0)
    mix = g.add("ShaderNodeMixShader")
    g.link(f, mix.inputs[0]); g.link(shader, mix.inputs[1]); g.link(em.outputs[0], mix.inputs[2])
    out = g.add("ShaderNodeOutputMaterial")
    g.link(mix.outputs[0], out.inputs["Surface"])


# ------------------------------------------------------------------ sky
def build_world(name, L):
    w = bpy.data.worlds.get(name) or bpy.data.worlds.new(name)
    w.use_nodes = True
    w.node_tree.nodes.clear()
    g = N(w.node_tree)
    tc = g.add("ShaderNodeTexCoord")
    nv = g.add("ShaderNodeVectorMath", operation="NORMALIZE")
    g.link(tc.outputs["Generated"], nv.inputs[0])
    sep = g.add("ShaderNodeSeparateXYZ"); g.link(nv.outputs[0], sep.inputs[0])
    fac = g.m("MULTIPLY_ADD", sep.outputs["Z"], 0.5)
    fac.node.inputs[2].default_value = 0.5
    sky = g.ramp(fac, L["sky"])
    # sun disc + halo
    s = unit(L["sun"])
    dot = g.add("ShaderNodeVectorMath", operation="DOT_PRODUCT")
    g.link(nv.outputs[0], dot.inputs[0]); dot.inputs[1].default_value = s
    d = dot.outputs["Value"]
    r = math.radians(L["disc"])
    disc = g.smooth(d, math.cos(r * 1.15), math.cos(r))
    halo = g.m("POWER", g.m("MAXIMUM", d, 0.0), 60.0)
    halo2 = g.m("POWER", g.m("MAXIMUM", d, 0.0), 8.0)
    glow = g.m("ADD", g.m("MULTIPLY", halo, L["halo"]), g.m("MULTIPLY", halo2, L["halo"] * 0.25))
    sc = lin(L["sun_color"])
    sky = g.mixc(g.m("MINIMUM", glow, 1.0), sky, sc)
    sky = g.mixc(disc, sky, (sc[0] * 6, sc[1] * 6, sc[2] * 6, 1))
    bg_sky = g.add("ShaderNodeBackground", Strength=1.0); g.link(sky, bg_sky.inputs["Color"])
    # flat ambient fill for lighting, the real sky only for the eye and reflections
    bg_amb = g.add("ShaderNodeBackground", Color=lin(L["ambient"]), Strength=L["amb"])
    lp = g.add("ShaderNodeLightPath")
    see = g.m("MAXIMUM", lp.outputs["Is Camera Ray"], lp.outputs["Is Glossy Ray"])
    mix = g.add("ShaderNodeMixShader")
    g.link(see, mix.inputs[0]); g.link(bg_amb.outputs[0], mix.inputs[1]); g.link(bg_sky.outputs[0], mix.inputs[2])
    out = g.add("ShaderNodeOutputWorld"); g.link(mix.outputs[0], out.inputs["Surface"])
    return w


# ------------------------------------------------------------------ terrain
TERRACE_SOFT = 0.12  # width of each terrace's riser (0..1 of a step); build() sets it per look


def heightfield(seed, size, height, terrace, res=240):
    rnd = random.Random(seed)
    off = Vector((rnd.uniform(-500, 500), rnd.uniform(-500, 500), rnd.uniform(-500, 500)))
    fr = 3.2
    hs = []
    for j in range(res):
        for i in range(res):
            u, v = i / (res - 1) - 0.5, j / (res - 1) - 0.5
            p = Vector((u * fr, v * fr, 0)) + off
            h = noise.ridged_multi_fractal(p, 0.9, 2.1, 7, 1.0, 2.2, noise_basis="PERLIN_ORIGINAL")
            # warped falloff so the island edge is irregular and sinks under the water
            w = noise.noise(p * 0.7 + Vector((9, 9, 9))) * 0.18
            rr = math.sqrt(u * u + v * v) * 2 + w
            mask = max(0.0, 1 - rr * rr) ** 1.5
            hs.append(h * mask)
    top = max(hs) or 1
    verts = []
    for k, h in enumerate(hs):
        i, j = k % res, k // res
        h = h / top
        if terrace:
            t = h * terrace
            f = math.floor(t)
            k = TERRACE_SOFT
            h = (f + min(1.0, max(0.0, (t - f - (0.84 - k)) / k))) / terrace
        verts.append(((i / (res - 1) - 0.5) * size, (j / (res - 1) - 0.5) * size, h * height * 1.08 - height * 0.08))
    faces = [(j * res + i, j * res + i + 1, (j + 1) * res + i + 1, (j + 1) * res + i)
             for j in range(res - 1) for i in range(res - 1)]
    return verts, faces


def elevation_rest(g, tc, z, col, L, m):
    """Shore, snow, bump and the surface, on top of the rock colour."""
    geo = g.add("ShaderNodeNewGeometry")
    nz = g.add("ShaderNodeSeparateXYZ"); g.link(geo.outputs["Normal"], nz.inputs[0])
    nzz = nz.outputs["Z"]
    jit = g.add("ShaderNodeTexNoise", Scale=12.0, Detail=4.0)
    g.link(tc.outputs["Generated"], jit.inputs["Vector"])
    zj = g.m("ADD", z, g.m("MULTIPLY", g.m("SUBTRACT", jit.outputs["Fac"], 0.5), 0.12))
    shore = g.m("MULTIPLY", g.m("SUBTRACT", 1.0, g.smooth(zj, L["shore_line"], L["shore_line"] + 0.06)),
                g.smooth(nzz, 0.6, 0.8))
    col = g.mixc(shore, col, lin(L["shore"]))
    snow = g.m("MULTIPLY", g.smooth(zj, L["snow_line"], L["snow_line"] + 0.05), g.smooth(nzz, 0.45, 0.7))
    col = g.mixc(snow, col, lin(L["snow"]))
    bn = g.add("ShaderNodeTexNoise", Scale=300.0, Detail=8.0, Roughness=0.6)
    g.link(tc.outputs["Generated"], bn.inputs["Vector"])
    bump = g.add("ShaderNodeBump", Strength=0.55, Distance=2.0)
    g.link(bn.outputs["Fac"], bump.inputs["Height"])
    p = g.add("ShaderNodeBsdfPrincipled", Roughness=L.get("rock_rough", 0.38),
              **{"Specular IOR Level": L.get("rock_spec", 0.6)})
    g.link(col, p.inputs["Base Color"]); g.link(bump.outputs[0], p.inputs["Normal"])
    hazed(g, p.outputs[0], L)
    return m


def terrain_material(name, L):
    m, g = new_mat(name)
    tc = g.add("ShaderNodeTexCoord")
    sep = g.add("ShaderNodeSeparateXYZ"); g.link(tc.outputs["Generated"], sep.inputs[0])
    z = sep.outputs["Z"]
    wave = g.add("ShaderNodeTexWave", wave_type="BANDS", bands_direction="Z", Scale=L["strata"],
                 Distortion=L.get("strata_distort", 3.0), Detail=3.0, **{"Detail Scale": 1.5})
    sw = L.get("strata_swirl", 0.0)
    if L.get("band_m"):
        # layers by absolute elevation, the same across every terrain: the
        # ground's own relief cuts through them (a little wobble so the lines
        # aren't ruler-straight)
        geo0 = g.add("ShaderNodeNewGeometry")
        ps = g.add("ShaderNodeSeparateXYZ"); g.link(geo0.outputs["Position"], ps.inputs[0])
        wob = g.add("ShaderNodeTexNoise", Scale=1.0 / 4000.0, Detail=3.0)
        g.link(geo0.outputs["Position"], wob.inputs["Vector"])
        e = g.m("ADD", g.m("DIVIDE", ps.outputs["Z"], L["band_m"]), g.m("MULTIPLY", wob.outputs["Fac"], 0.35))
        bv = L.get("band_vary", 0.0)
        if bv:
            # vary layer thickness with height only (noise of z alone), so
            # beds stay level across every mesa but run thin and thick
            cz0 = g.add("ShaderNodeCombineXYZ")
            g.link(g.m("DIVIDE", ps.outputs["Z"], L["band_m"] * 3.0), cz0.inputs["Z"])
            vn = g.add("ShaderNodeTexNoise", Scale=1.0, Detail=4.0, Roughness=0.65)
            g.link(cz0.outputs[0], vn.inputs["Vector"])
            e = g.m("ADD", e, g.m("MULTIPLY", vn.outputs["Fac"], bv))
        band = g.m("FRACT", e)
        col = g.ramp(band, L["rock"])
        g.link(tc.outputs["Generated"], wave.inputs["Vector"])
        return elevation_rest(g, tc, z, col, L, m)
    if sw:
        # bend the bands with a broad noise field, so flat ground shows
        # swirling contour stripes where it cuts across the layers
        bn = g.add("ShaderNodeTexNoise", Scale=2.5, Detail=3.0, Roughness=0.5)
        g.link(tc.outputs["Generated"], bn.inputs["Vector"])
        zw = g.m("ADD", z, g.m("MULTIPLY", bn.outputs["Fac"], sw))
        cz = g.add("ShaderNodeCombineXYZ"); g.link(zw, cz.inputs["Z"])
        g.link(cz.outputs[0], wave.inputs["Vector"])
    else:
        g.link(tc.outputs["Generated"], wave.inputs["Vector"])
    # strata_mix: how much the bands (vs height) pick the rock colour
    sm = L.get("strata_mix", 0.3)
    strata = g.m("ADD", g.m("MULTIPLY", wave.outputs["Fac"], sm), g.m("MULTIPLY", z, 1 - sm))
    col = g.ramp(strata, L["rock"])
    return elevation_rest(g, tc, z, col, L, m)


def add_terrain(name, coll, mat, x, y, size, height, seed, terrace, rot, res=240):
    verts, faces = heightfield(seed, size, height, terrace, res)
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.update()
    me.shade_smooth()
    me.materials.append(mat)
    ob = bpy.data.objects.new(name, me)
    ob.location = (x, y, 0)
    ob.rotation_euler.z = rot
    coll.objects.link(ob)
    return ob


# ------------------------------------------------------------------ water, clouds
def plane(name, coll, mat, size, z):
    h = size / 2
    me = bpy.data.meshes.new(name)
    me.from_pydata([(-h, -h, 0), (h, -h, 0), (h, h, 0), (-h, h, 0)], [], [(0, 1, 2, 3)])
    me.materials.append(mat)
    ob = bpy.data.objects.new(name, me)
    ob.location.z = z
    coll.objects.link(ob)
    return ob


def water(coll, L):
    m, g = new_mat("BRYCE water " + L["_name"])
    tc = g.add("ShaderNodeTexCoord")
    mp = g.add("ShaderNodeMapping"); mp.inputs["Scale"].default_value = (1, 2.5, 1)
    g.link(tc.outputs["Object"], mp.inputs["Vector"])
    n = g.add("ShaderNodeTexNoise", Scale=L.get("ripple_scale", 0.12), Detail=6.0, Roughness=0.55)
    g.link(mp.outputs[0], n.inputs["Vector"])
    bump = g.add("ShaderNodeBump", Strength=L["ripple"], Distance=0.5)
    g.link(n.outputs["Fac"], bump.inputs["Height"])
    p = g.add("ShaderNodeBsdfPrincipled", Roughness=L["gloss"], IOR=1.33, **{"Specular IOR Level": 1.0})
    p.inputs["Base Color"].default_value = lin(L["water"])
    g.link(bump.outputs[0], p.inputs["Normal"])
    hazed(g, p.outputs[0], L)
    plane("Water", coll, m, 4e6 if ALT else 60000, 0)


def clouds(coll, L):
    C = L["clouds"]
    m, g = new_mat("BRYCE clouds " + L["_name"])
    tc = g.add("ShaderNodeTexCoord")
    mp = g.add("ShaderNodeMapping")
    s = 1.0 / C["scale"]
    mp.inputs["Scale"].default_value = (s * C["stretch"], s, s)
    g.link(tc.outputs["Object"], mp.inputs["Vector"])
    n = g.add("ShaderNodeTexNoise", Scale=1.0, Detail=10.0, Roughness=0.62, Distortion=0.3)
    g.link(mp.outputs[0], n.inputs["Vector"])
    a = g.smooth(n.outputs["Fac"], C["cover"], C["cover"] + C["soft"])
    # fake self-shadow: denser cores are lit, thin edges and undersides darker
    core = g.smooth(n.outputs["Fac"], C["cover"], C["cover"] + 0.22)
    col = g.mixc(core, lin(C["shade"]), lin(C["lit"]))
    em = g.add("ShaderNodeEmission", Strength=1.0); g.link(col, em.inputs["Color"])
    tr = g.add("ShaderNodeBsdfTransparent")
    mix = g.add("ShaderNodeMixShader")
    g.link(a, mix.inputs[0]); g.link(tr.outputs[0], mix.inputs[1]); g.link(em.outputs[0], mix.inputs[2])
    hazed(g, mix.outputs[0], L, mask=a)
    plane("Cloud layer", coll, m, 1.5e6 if ALT else 50000, C["height"])


# ------------------------------------------------------------------ scene
def camera(scene, coll, name, yaw, pitch, z, lens, pano=False):
    cd = bpy.data.cameras.new(name)
    cd.clip_end = 5e6
    if pano:
        cd.type = "PANO"
        cd.panorama_type = "EQUIRECTANGULAR"
    else:
        cd.lens = lens
    ob = bpy.data.objects.new(name, cd)
    ob.location = (0, 0, z)
    ob.rotation_euler = (math.radians(90 + pitch), 0, math.radians(yaw))
    coll.objects.link(ob)
    return ob


def build(key, L):
    global TERRACE_SOFT
    if ALT: L = stratos(key, L)
    TERRACE_SOFT = L.get("terrace_soft", 0.12)
    L = dict(L, _name=key)
    name = "Bryce " + key + (" high" if ALT else "")
    old = bpy.data.scenes.get(name)
    if old: bpy.data.scenes.remove(old)
    sc = bpy.data.scenes.new(name)
    coll = bpy.data.collections.new(name.upper())
    sc.collection.children.link(coll)
    sc.world = build_world("BRYCE sky " + key, L)
    water(coll, L)
    clouds(coll, L)
    sun = bpy.data.lights.new("Sun " + key, "SUN")
    sun.color = lin(L["sun_color"])[:3]
    sun.energy = L["sun_power"]
    sun.angle = math.radians(0.6)  # raytraced, near-hard shadows
    so = bpy.data.objects.new("Sun", sun)
    so.rotation_euler = Vector((0, 0, 1)).rotation_difference(unit(L["sun"])).to_euler()
    coll.objects.link(so)
    mat = terrain_material("BRYCE terrain " + key, L)
    rnd = random.Random(L["seed"])
    sun_yaw = math.atan2(-L["sun"][0], L["sun"][1])
    H = L["hero"]
    yaw = math.radians(H["yaw"])
    # yaw 0 looks along +Y; positive yaw turns left (toward -X)
    hx, hy = -math.sin(yaw) * H["dist"], math.cos(yaw) * H["dist"]
    if ALT:
        stratos_land(coll, mat, L, rnd, yaw, sun_yaw)
        cams = [camera(sc, coll, "View " + "AB"[i], v["yaw"], -24 + i * 6, ALT, 24) for i, v in enumerate(L["views"])]
        pano = camera(sc, coll, "Pano", 0, 0, ALT, 0, pano=True)
        return finish(sc, cams, pano)
    add_terrain("Terrain hero", coll, mat, hx, hy, H["size"], H["height"], L["seed"], L["terrace"], rnd.uniform(0, 6))
    # a ring of terrains so every direction of the 360 has land
    for i in range(11):
        a = (i / 11) * math.tau + rnd.uniform(-0.25, 0.25)
        if abs(((a - yaw + math.pi) % math.tau) - math.pi) < 0.4: continue
        if L["sun"][2] < 0.2 and abs(((a - sun_yaw + math.pi) % math.tau) - math.pi) < 0.3: continue  # keep a low sun clear
        dist = rnd.uniform(1400, 5200)
        size = rnd.uniform(500, 2600) * (dist / 3000) ** 0.5
        add_terrain(f"Terrain {i}", coll, mat, -math.sin(a) * dist, math.cos(a) * dist,
                    size, size * rnd.uniform(0.18, 0.5), L["seed"] * 31 + i, L["terrace"], rnd.uniform(0, 6))
    # a couple of low islets near the camera, very Bryce
    for i in range(2):
        a = yaw + rnd.choice((-1, 1)) * rnd.uniform(0.35, 0.7)
        dist = rnd.uniform(350, 600)
        size = rnd.uniform(160, 260)
        add_terrain(f"Islet {i}", coll, mat, -math.sin(a) * dist, math.cos(a) * dist,
                    size, size * 0.3, L["seed"] * 7 + i, L["terrace"], rnd.uniform(0, 6))
    cams = []
    for i, v in enumerate(L["views"]):
        cams.append(camera(sc, coll, "View " + "AB"[i], v["yaw"], v["pitch"], v["z"], v["lens"]))
    pano = camera(sc, coll, "Pano", 0, 0, 40, 0, pano=True)
    return finish(sc, cams, pano)


def stratos_land(coll, mat, L, rnd, yaw, sun_yaw):
    """Mountain ranges and islands spread over ~150 km, seen from ALT up."""
    H = L["hero"]
    d = 26000
    add_terrain("Range hero", coll, mat, -math.sin(yaw) * d, math.cos(yaw) * d,
                34000, 7000 if not L["terrace"] else 4200, L["seed"], L["terrace"], rnd.uniform(0, 6), res=360)
    for i in range(L.get("land_count", 38)):
        a = rnd.uniform(0, math.tau)
        dist = 9000 + (rnd.random() ** 0.7) * 150000
        if abs(((a - yaw + math.pi) % math.tau) - math.pi) < 0.35 and dist < 45000: continue
        size = rnd.uniform(6000, 30000) * (0.7 + dist / 150000) * L.get("land_scale", 1.0)
        add_terrain(f"Range {i}", coll, mat, -math.sin(a) * dist, math.cos(a) * dist,
                    size, size * rnd.uniform(0.12, 0.26), L["seed"] * 31 + i, L["terrace"], rnd.uniform(0, 6), res=170)


def finish(sc, cams, pano):
    sc.camera = cams[0]
    r = sc.render
    r.engine = "CYCLES"
    sc.cycles.samples = 64
    sc.cycles.use_denoising = True
    sc.cycles.max_bounces = 4
    sc.cycles.diffuse_bounces = 1
    sc.cycles.glossy_bounces = 2
    sc.cycles.transparent_max_bounces = 8
    sc.cycles.device = "GPU"
    sc.view_settings.view_transform = "Standard"
    sc.view_settings.look = "None"
    return sc, cams, pano


def gpu():
    try:
        p = bpy.context.preferences.addons["cycles"].preferences
        p.compute_device_type = "METAL"
        p.get_devices()
        for d in p.devices: d.use = True
    except Exception as e:
        print("GPU setup:", e)


def render(sc, cam, path, w, h):
    sc.camera = cam
    sc.render.resolution_x, sc.render.resolution_y = w, h
    sc.render.resolution_percentage = int(os.environ.get("PCT", 100))  # PCT=25 for a quick look
    sc.render.filepath = path
    sc.render.image_settings.file_format = "PNG"
    bpy.ops.render.render(write_still=True, scene=sc.name)
    print("rendered", path)


if __name__ == "__main__":
    gpu()
    blank = bpy.context.scene.name
    built = []
    for k, L in LOOKS.items():
        if ONLY and k not in ONLY: continue
        built.append((k,) + build(k, L))
    if blank == "Scene" and blank in bpy.data.scenes and len(bpy.data.scenes) > 1:
        bpy.data.scenes.remove(bpy.data.scenes[blank])
    if OUT_BLEND:
        bpy.ops.wm.save_as_mainfile(filepath=OUT_BLEND)
    if OUT_DIR:
        os.makedirs(OUT_DIR, exist_ok=True)
        for k, sc, cams, pano in built:
            for i, c in enumerate(cams):
                if ALT: render(sc, c, os.path.join(OUT_DIR, f"bryce-{k}-high-{'ab'[i]}.png"), 2048, 1536)
                else: render(sc, c, os.path.join(OUT_DIR, f"bryce-{k}-{'ab'[i]}.png"), 640, 480)
            if ALT: render(sc, pano, os.path.join(OUT_DIR, f"bryce-{k}-high-pano.png"), *HIGH_PANO_SIZE.get(k, (4096, 2048)))
            else: render(sc, pano, os.path.join(OUT_DIR, f"bryce-{k}-pano.png"), 2048, 1024)
