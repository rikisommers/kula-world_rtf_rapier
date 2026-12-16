"""Hieroglyph block faces (issue #40).

Square crops of public-domain photos (Met Museum Open Access, CC0) plus the
original tile1/tile2 block images, colour-matched to tile1 and given normal
maps, then packed into a 3x2 atlas for one cube (one face per cell, same
cell order as the Blender block's UVs).

    python3 design/textures/hieroglyphs/build.py
"""
import os, numpy as np
from PIL import Image, ImageFilter
HERE = os.path.dirname(os.path.abspath(__file__))
PUB = os.path.join(HERE, "../../../public/cube")
N = 1024
# face name: (source, crop (x, y, size) or None, existing normal map or None)
FACES = {
    "tile1":     (f"{PUB}/tile1.jpg", None, f"{PUB}/tile1-normal.jpg"),
    "tile2":     (f"{PUB}/tile2.jpg", None, f"{PUB}/tile2-normal.jpg"),
    "met544215": ("src/met544215.jpg", None, None),
    "met560807": ("src/met560807.jpg", None, None),
    "met545878": ("src/met545878.jpg", None, None),
}
# atlas cells (col, row from the top-left) for +X, +Y, -X, -Y, +Z, -Z
ATLAS = ["met544215", "tile2", "met560807", "tile1", "met545878", "tile2"]

def lab_match(a, ref, amount):
    # match per-channel mean and spread to the reference, part of the way
    out = a.copy()
    for c in range(3):
        m, s = a[..., c].mean(), a[..., c].std() + 1e-4
        rm, rs = ref[..., c].mean(), ref[..., c].std()
        out[..., c] = (a[..., c] - m) / s * (s + (rs - s) * amount * 0.5) + (m + (rm - m) * amount)
    return np.clip(out, 0, 1)

def normal_from(img, strength=2.2):
    g = np.asarray(img.convert("L").filter(ImageFilter.GaussianBlur(1.0))).astype(np.float32) / 255
    g = g - np.asarray(img.convert("L").filter(ImageFilter.GaussianBlur(40))).astype(np.float32) / 255
    dx = np.zeros_like(g); dy = np.zeros_like(g)
    dx[:, 1:-1] = (g[:, 2:] - g[:, :-2]) * 0.5
    dy[1:-1, :] = (g[2:, :] - g[:-2, :]) * 0.5
    nx, ny, nz = -dx * strength * 10, dy * strength * 10, np.ones_like(g)  # OpenGL (+Y up), as three.js expects
    l = np.sqrt(nx * nx + ny * ny + nz * nz)
    return Image.fromarray(((np.stack([nx / l, ny / l, nz / l], 2) * 0.5 + 0.5) * 255).astype(np.uint8))

def main():
    os.chdir(HERE)
    ref = np.asarray(Image.open(FACES["tile1"][0]).convert("RGB")).astype(np.float32) / 255
    col, nrm = {}, {}
    for name, (src, crop, nsrc) in FACES.items():
        im = Image.open(src).convert("RGB")
        if crop: x, y, s = crop; im = im.crop((x, y, x + s, y + s))
        im = im.resize((N, N), Image.LANCZOS)
        a = np.asarray(im).astype(np.float32) / 255
        if not name.startswith("tile"): a = lab_match(a, ref, 0.7)
        col[name] = Image.fromarray((a * 255).astype(np.uint8))
        nrm[name] = Image.open(nsrc).convert("RGB").resize((N, N), Image.LANCZOS) if nsrc else normal_from(im)
    for kind, maps in (("color", col), ("normal", nrm)):
        atlas = Image.new("RGB", (3 * N, 2 * N))
        for i, name in enumerate(ATLAS):
            cx, cy = i % 3, i // 3
            atlas.paste(maps[name], (cx * N, (1 - cy) * N))  # row 0 = bottom of the UV square
        atlas.save(f"hieroglyph_block_{kind}.jpg", quality=92)
    print("ok")

if __name__ == "__main__":
    main()
