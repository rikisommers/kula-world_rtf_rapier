"""Inca stone blocks (issue #43): polygonal masonry like the walls of Cusco.
Irregular many-sided stones, faces bulging like pillows, joints so tight they
are only a dark line. Makes colour, normal and height maps for two variants:

  melded  one 3 m x 3 m tile, mapped by world position in the game, so stones
          run across block edges and a wall reads as one piece of masonry
  fitted  one 1 m face per block side (3x2 atlas, +X +Y -X -Y +Z -Z as the
          Blender cube's UVs): the stones are cut to the block, a joint runs
          round every edge, so the grid still reads

Stones are Voronoi cells; some neighbours are merged so stones get the notched,
L-shaped outlines of the reference. Everything is generated, nothing scanned.

    python3 build.py            # writes inca_{melded,fitted}_{color,normal,height}.png here
"""
import os, numpy as np
from PIL import Image
from scipy import ndimage
from scipy.spatial import cKDTree

HERE = os.path.dirname(os.path.abspath(__file__))
P = {
    "px_per_m": 512,
    "stones_per_m2": 5.5,  # before merging
    "merge": 0.3,  # share of stones merged with a neighbour (notched shapes)
    "joint": 0.0025,  # joint half-width, metres: a hairline
    "round": 0.085,  # how far in from the joint the edge rounds over, metres
    "dome": 0.35,  # extra bulge of the whole face (0..1 of the edge rounding)
    "grain": 0.06,  # pitting on the stone surface
    "normal": 7.0,  # normal map strength
}
BASE = np.array([0.50, 0.47, 0.43])  # weathered andesite, grey-brown


def fbm(n, seed, power=1.8):
    """Periodic fractal noise, n x n, mean 0 std 1 (tiles seamlessly)."""
    rng = np.random.default_rng(seed)
    f = np.fft.fftfreq(n)[:, None] ** 2 + np.fft.rfftfreq(n)[None, :] ** 2
    f[0, 0] = 1
    spec = (rng.normal(size=f.shape) + 1j * rng.normal(size=f.shape)) / f ** (power / 2)
    spec[0, 0] = 0
    a = np.fft.irfft2(spec, s=(n, n))
    return (a - a.mean()) / a.std()


def stones(size_m, seed, periodic, density=None):
    """Label image of stones over a size_m square, plus per-stone random tone."""
    n = int(size_m * P["px_per_m"])
    rng = np.random.default_rng(seed)
    k = int(size_m * size_m * (density or P["stones_per_m2"]))
    pts = rng.random((k, 2)) * size_m
    # relax (Lloyd) so the stones are even in size, like dressed masonry
    yy, xx = (np.mgrid[0:n, 0:n] + 0.5) / P["px_per_m"]
    grid = np.stack([xx.ravel(), yy.ravel()], 1)[:: 7]
    for _ in range(4):
        if periodic:
            tiles = np.concatenate([pts + np.array([dx, dy]) * size_m for dx in (-1, 0, 1) for dy in (-1, 0, 1)])
            lab = cKDTree(tiles).query(grid)[1] % k
        else:
            lab = cKDTree(pts).query(grid)[1]
        for i in range(k):
            m = lab == i
            if m.any():
                if periodic:  # circular mean so cells over the seam stay put
                    ang = grid[m] / size_m * 2 * np.pi
                    c = np.arctan2(np.sin(ang).mean(0), np.cos(ang).mean(0)) / (2 * np.pi) * size_m
                    pts[i] = c % size_m
                else:
                    pts[i] = grid[m].mean(0)
    # wobble the boundaries a little so cuts aren't ruler-straight
    warp = np.stack([fbm(n, seed + 1, 2.6), fbm(n, seed + 2, 2.6)], -1) * 0.012
    q = np.stack([xx, yy], -1) + warp
    if periodic:
        tiles = np.concatenate([pts + np.array([dx, dy]) * size_m for dx in (-1, 0, 1) for dy in (-1, 0, 1)])
        lab = cKDTree(tiles).query(q.reshape(-1, 2))[1].reshape(n, n) % k
    else:
        lab = cKDTree(pts).query(q.reshape(-1, 2))[1].reshape(n, n)
    # merge some neighbours: notched, many-angled stones
    nb = set()
    for a, b in ((lab[:, :-1], lab[:, 1:]), (lab[:-1, :], lab[1:, :])):
        d = a != b
        nb |= set(zip(a[d].tolist(), b[d].tolist()))
    parent = list(range(k))
    find = lambda i: i if parent[i] == i else find(parent[i])
    merged = set()
    for a, b in sorted(nb, key=lambda _: rng.random()):
        if a in merged or b in merged or rng.random() > P["merge"]:
            continue
        parent[find(a)] = find(b)
        merged |= {a, b}
    lab = np.vectorize(find)(lab)
    tone = rng.random(k)
    return lab, tone, n


def joint_distance(lab, periodic, border):
    """Distance (metres) from each pixel to the nearest joint."""
    n = lab.shape[0]
    big = np.pad(lab, n // 4, mode="wrap") if periodic else lab
    edge = np.zeros(big.shape, bool)
    edge[:, 1:] |= big[:, 1:] != big[:, :-1]
    edge[1:, :] |= big[1:, :] != big[:-1, :]
    if border:  # the block's own edges are joints too
        edge[0, :] = edge[-1, :] = edge[:, 0] = edge[:, -1] = True
    d = ndimage.distance_transform_edt(~edge)
    if periodic:
        d = d[n // 4 : n // 4 + n, n // 4 : n // 4 + n]
    return d / P["px_per_m"]


def surface(lab, tone, d, seed):
    """Height, colour from labels and joint distance."""
    n = lab.shape[0]
    j, r = P["joint"], P["round"]
    t = np.clip((d - j) / r, 0, 1)
    edge = np.sqrt(1 - (1 - t) ** 2)  # quarter-round edge into the joint
    # whole-face bulge: relative to the stone's own widest point
    dmax = ndimage.maximum(d, lab, index=np.arange(lab.max() + 1))[lab]
    dome = np.sqrt(np.clip(d / np.maximum(dmax, 1e-3), 0, 1))
    grain = fbm(n, seed + 7, 1.2) * 0.6 + fbm(n, seed + 8, 2.0) * 0.4
    h = edge * (1 - P["dome"]) + dome * P["dome"] * edge
    h = h + grain * P["grain"] * edge
    h[d < j] = -0.15  # the joint itself
    # colour: one tone per stone, mottling, darker down in the joints
    st = tone[lab]
    col = BASE[None, None, :] * (0.82 + 0.34 * st[..., None])
    warm = (st - 0.5)[..., None] * np.array([0.04, 0.01, -0.03])  # some stones warmer, some cooler
    mott = fbm(n, seed + 9, 1.6)[..., None] * 0.045 + fbm(n, seed + 10, 0.9)[..., None] * 0.03
    # fine crystals: andesite is speckled light and dark
    rs = np.random.default_rng(seed + 11)
    speck = (rs.random((n, n)) - 0.5) * 0.07 + (rs.random((n, n)) > 0.985) * 0.08 - (rs.random((n, n)) > 0.99) * 0.08
    speck = ndimage.uniform_filter(speck, 2)[..., None]
    # the rounded edges fall away into shadow, so each stone reads as a cushion
    ao = (0.35 + 0.65 * np.clip(h + 0.15, 0, 1.15) ** 0.9)[..., None]
    col = np.clip((col + warm + mott + speck) * ao, 0, 1)
    return h, col


def normal_map(h, periodic):
    s = P["normal"] * P["px_per_m"] / 512
    if periodic:
        dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * 0.5
        dy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * 0.5
    else:
        dx, dy = np.gradient(h, axis=1), np.gradient(h, axis=0)
    nx, ny, nz = -dx * s, dy * s, np.ones_like(h)  # OpenGL (+Y up), as three.js expects
    l = np.sqrt(nx * nx + ny * ny + nz * nz)
    return np.stack([nx / l, ny / l, nz / l], -1) * 0.5 + 0.5


def save(name, col, nrm, h):
    Image.fromarray((col * 255).astype(np.uint8)).save(os.path.join(HERE, f"inca_{name}_color.png"))
    Image.fromarray((nrm * 255).astype(np.uint8)).save(os.path.join(HERE, f"inca_{name}_normal.png"))
    hh = (h - h.min()) / (h.max() - h.min())
    Image.fromarray((hh * 65535).astype(np.uint16)).save(os.path.join(HERE, f"inca_{name}_height.png"))


def melded():
    lab, tone, n = stones(3, 43, True)
    d = joint_distance(lab, True, False)
    h, col = surface(lab, tone, d, 43)
    save("melded", col, normal_map(h, True), h)


def fitted():
    # six different faces in a 3x2 atlas
    faces = []
    for f in range(6):
        lab, tone, n = stones(1, 100 + f, False, 8.5)
        d = joint_distance(lab, False, True)
        h, col = surface(lab, tone, d, 100 + f)
        faces.append((col, normal_map(h, False), h))
    row = lambda i, k: np.concatenate([faces[i + c][k] for c in range(3)], 1)
    col, nrm, h = (np.concatenate([row(0, k), row(3, k)], 0) for k in range(3))
    save("fitted", col, nrm, h)


if __name__ == "__main__":
    melded()
    fitted()
