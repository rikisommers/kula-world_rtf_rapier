"""Greyscale, evenly lit hieroglyph faces with matched contrast (issue #40).

Each candidate crop (candidates.py) is turned to greyscale, its large-scale
lighting is flattened, broad dark or light blotches (stains, chips, cast
shadows) are patched back toward the surrounding stone, and its tones are histogram-matched to the reference
face (met544201a), so shadows and highlights read the same on every face.

    python3 normalize.py <dir with the full-size source images> <out dir>
"""
import os, re, sys, numpy as np
from PIL import Image, ImageFilter
from candidates import CANDIDATES
REF = "met544201a"
N = 1024

def grey_flat(path, box):
    x, y, s = box
    im = Image.open(path).convert("L").crop((x, y, x + s, y + s)).resize((N, N), Image.LANCZOS)
    a = np.asarray(im).astype(np.float32) / 255
    blur = np.asarray(im.filter(ImageFilter.GaussianBlur(N / 6))).astype(np.float32) / 255 + 1e-3
    return np.clip(a / blur * a.mean(), 0, 1)  # even out light falloff across the face

def patch_spots(a, size=28, keep=0.04):
    # local mean over a glyph-sized window; where it strays more than `keep`
    # from the face's mean, pull it back, leaving the fine glyph detail
    im = Image.fromarray((a * 255).astype(np.uint8))
    local = np.asarray(im.filter(ImageFilter.GaussianBlur(size))).astype(np.float32) / 255
    dev = local - a.mean()
    excess = np.sign(dev) * np.maximum(np.abs(dev) - keep, 0)
    return np.clip(a - excess, 0, 1)

def match(a, ref):
    # map a's tone distribution onto the reference's (histogram matching)
    order = np.argsort(a, axis=None)
    out = np.empty(a.size, np.float32)
    out[order] = np.sort(ref, axis=None)[np.linspace(0, ref.size - 1, a.size).astype(int)]
    return out.reshape(a.shape)

def main(src, out):
    os.makedirs(out, exist_ok=True)
    path = lambda cid: os.path.join(src, re.sub(r"[ab]$", "", cid) + ".jpg")
    box = {c[0]: c[2] for c in CANDIDATES}
    ref = patch_spots(grey_flat(path(REF), box[REF]))
    for cid, cls, b, *_ in CANDIDATES:
        g = match(patch_spots(grey_flat(path(cid), b)), ref)
        Image.fromarray((g * 255).astype(np.uint8)).save(os.path.join(out, f"{cls}_{cid}.png"))
    print(len(CANDIDATES), "faces ->", out)

if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
