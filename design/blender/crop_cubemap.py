# Crops sky_cubemap.py's -wide.png faces to their 90 degrees and saves the JPGs
# the game loads:  python3 crop_cubemap.py <render dir> <public/sky dir> <face px>
import os, sys
from PIL import Image
src, dst, N = sys.argv[1], sys.argv[2], int(sys.argv[3])
for look in sorted(os.listdir(src)):
    d = os.path.join(src, look)
    if not os.path.isdir(d): continue
    os.makedirs(os.path.join(dst, look), exist_ok=True)
    for face in ("px", "nx", "py", "ny", "pz", "nz"):
        im = Image.open(os.path.join(d, face + "-wide.png")).convert("RGB")
        M = (im.size[0] - N) // 2  # the overlap sky_cubemap.py added
        im.crop((M, M, M + N, M + N)).save(os.path.join(dst, look, face + ".jpg"), quality=90)
    print(look, N)
