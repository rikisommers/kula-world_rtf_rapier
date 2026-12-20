# Cube-map skies (issue #46): renders the six faces of each high Bryce sky
# from its Pano camera, for the game's PanoSky.jsx. Per pixel a cube map is
# sharper than an equirectangular image of the same size, and spends no pixels
# squashed at the poles. Run on kula_skies_bryce_high.blend (built by
# sky_bryce.py):
#   Blender -b kula_skies_bryce_high.blend --python sky_cubemap.py -- <out dir> <face px> [look,look]
# Writes <out dir>/<look>/{px,nx,py,ny,pz,nz}.png in three.js axes (y up;
# three's -z is Blender's +y). Each face is rendered a little wider and
# cropped (crop_cubemap.py: the -wide.png files lose M px each side), so the
# denoiser leaves no seams at the edges.
import bpy, math, os, sys

argv = sys.argv[sys.argv.index("--") + 1:]
OUT = argv[0]
N = int(argv[1]) if len(argv) > 1 else 2048
ONLY = argv[2].split(",") if len(argv) > 2 else None
M = max(8, N // 128)  # overlap, px each side

# face: Blender rotation (camera looks down its -Z, up is its +Y)
FACES = {
    # px / nx swapped: three mirrors cube maps in x (PanoSky samples -x)
    "px": (math.pi / 2, 0, math.pi / 2),   # Blender -x
    "nx": (math.pi / 2, 0, -math.pi / 2),  # Blender +x
    "py": (math.pi, 0, math.pi),           # up; image top toward three -z
    "ny": (0, 0, math.pi),                 # down; image top toward three +z
    "pz": (math.pi / 2, 0, math.pi),       # three +z = Blender -y
    "nz": (math.pi / 2, 0, 0),             # three -z = Blender +y
}

p = bpy.context.preferences.addons["cycles"].preferences
p.compute_device_type = "METAL"
p.get_devices()
for d in p.devices: d.use = True

for sc in bpy.data.scenes:
    if not (sc.name.startswith("Bryce ") and sc.name.endswith(" high")): continue
    look = sc.name.split()[1]
    if ONLY and look not in ONLY: continue
    pano = next(o for o in sc.objects if o.name.startswith("Pano"))
    cd = bpy.data.cameras.get("Cube") or bpy.data.cameras.new("Cube")
    cd.type = "PERSP"
    cd.sensor_fit = "HORIZONTAL"
    cd.angle = 2 * math.atan((N + 2 * M) / N)  # 90 degrees plus the overlap
    cd.clip_start, cd.clip_end = 1.0, 5e6
    cam = next((o for o in sc.objects if o.name.startswith("Cube")), None)
    if cam is None:
        cam = bpy.data.objects.new("Cube", cd)
        sc.collection.objects.link(cam)
    cam.data = cd
    cam.location = pano.location
    sc.camera = cam
    r = sc.render
    r.resolution_x = r.resolution_y = N + 2 * M
    r.resolution_percentage = 100
    r.image_settings.file_format = "PNG"
    os.makedirs(os.path.join(OUT, look), exist_ok=True)
    for face, rot in FACES.items():
        cam.rotation_euler = rot
        path = os.path.join(OUT, look, face + "-wide.png")
        r.filepath = path
        bpy.ops.render.render(write_still=True, scene=sc.name)
        print("face", look, face, "overlap", M)
