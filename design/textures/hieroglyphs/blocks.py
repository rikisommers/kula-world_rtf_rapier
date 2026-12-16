"""Bold and text hieroglyph blocks (issue #40).

Six normalized faces per block (greyscale, spots patched, contrast matched,
see normalize.py), each with a normal map made from its relief, packed into a
3x2 atlas in the order of the Blender block's UV cells: +X, +Y, -X, -Y, +Z, -Z.

    python3 blocks.py <dir with the full-size source images>
"""
import os, re, sys, numpy as np
from PIL import Image, ImageFilter
from candidates import CANDIDATES
from normalize import grey_flat, patch_spots, match, REF, N

BLOCKS = {
    "bold": ["met544215", "cma101380a", "met560807", "tile2", "met544139", "cma101380b"],
    "text": ["met544201a", "met544005", "met549236b", "met549236a", "met545869", "met544201b"],
}

def normal_from(g, strength=2.4):
    im = Image.fromarray((g * 255).astype(np.uint8))
    h = np.asarray(im.filter(ImageFilter.GaussianBlur(1.0))).astype(np.float32) / 255
    h = h - np.asarray(im.filter(ImageFilter.GaussianBlur(40))).astype(np.float32) / 255
    dx = np.zeros_like(h); dy = np.zeros_like(h)
    dx[:, 1:-1] = (h[:, 2:] - h[:, :-2]) * 0.5
    dy[1:-1, :] = (h[2:, :] - h[:-2, :]) * 0.5
    nx, ny, nz = -dx * strength * 10, dy * strength * 10, np.ones_like(h)  # OpenGL (+Y up), as three.js expects
    l = np.sqrt(nx * nx + ny * ny + nz * nz)
    return Image.fromarray(((np.stack([nx / l, ny / l, nz / l], 2) * 0.5 + 0.5) * 255).astype(np.uint8))

def main(src):
    here = os.path.dirname(os.path.abspath(__file__))
    path = lambda cid: os.path.join(src, re.sub(r"[ab]$", "", cid) + ".jpg")
    box = {c[0]: c[2] for c in CANDIDATES}
    ref = patch_spots(grey_flat(path(REF), box[REF]))
    for name, faces in BLOCKS.items():
        col = Image.new("L", (3 * N, 2 * N)); nrm = Image.new("RGB", (3 * N, 2 * N))
        for i, cid in enumerate(faces):
            g = match(patch_spots(grey_flat(path(cid), box[cid])), ref)
            at = ((i % 3) * N, (1 - i // 3) * N)  # UV row 0 is the bottom of the image
            col.paste(Image.fromarray((g * 255).astype(np.uint8)), at); nrm.paste(normal_from(g), at)
        col.save(os.path.join(here, f"hieroglyph_{name}_color.jpg"), quality=92)
        nrm.save(os.path.join(here, f"hieroglyph_{name}_normal.jpg"), quality=92)
        print(name, faces)

if __name__ == "__main__":
    main(sys.argv[1])
