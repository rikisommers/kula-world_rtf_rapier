// Helpers for writing levels as data.
//
// A level entry is [x, y, z, type, material, hasCoin, options?] (see
// Player.jsx / Level.jsx). The ball starts on top of the block at (0, -1, 0),
// so every level puts a block there.

const key = (x, y, z) => `${x},${y},${z}`;
const range = (a, b) => {
  const out = [];
  const step = a <= b ? 1 : -1;
  for (let i = a; i !== b + step; i += step) out.push(i);
  return out;
};

export const cube = (x, y, z, material, coin = false, options) =>
  options ? [x, y, z, "cube", material, coin, options] : [x, y, z, "cube", material, coin];

// A filled box of blocks, corners inclusive: box([x0, x1], [y0, y1], [z0, z1], "s")
export const box = ([x0, x1], [y0, y1], [z0, z1], material) =>
  range(x0, x1).flatMap((x) => range(y0, y1).flatMap((y) => range(z0, z1).map((z) => cube(x, y, z, material))));

// A one-block-wide path through axis-aligned corner points.
export const path = (points, material) => {
  const out = [];
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1], points[i]];
    const axis = a.findIndex((v, k) => v !== b[k]);
    if (axis < 0) continue;
    range(a[axis], b[axis]).forEach((v) => {
      const p = [...a];
      p[axis] = v;
      out.push(cube(p[0], p[1], p[2], material));
    });
  }
  return out;
};

// A level's block list: later entries replace earlier ones in the same cell,
// `remove` empties cells (gaps), `coins` puts coins on cells, `keys` turns
// cells into key blocks, `end` marks the end block, `drops` has a drone deliver
// a supply crate onto a cell: [x, y, z, "gun" | "ammo"] (issue #30), `rations`
// lays one on a cell: [x, y, z, "can" | "pouch" | "cigs" | "joint"] (issue #31).
export const level = ({ blocks, remove = [], coins = [], keys = [], end = null, drops = [], rations = [] }) => {
  const cells = new Map();
  // items are single blocks (cube) or lists of them (box, path)
  blocks
    .flatMap((item) => (typeof item[0] === "number" ? [item] : item))
    .forEach((b) => cells.set(key(b[0], b[1], b[2]), b));
  remove.forEach(([x, y, z]) => cells.delete(key(x, y, z)));
  coins.forEach(([x, y, z]) => {
    const b = cells.get(key(x, y, z));
    if (b) cells.set(key(x, y, z), [b[0], b[1], b[2], b[3], b[4], true, ...b.slice(6)]);
  });
  keys.forEach(([x, y, z]) => {
    const b = cells.get(key(x, y, z));
    cells.set(key(x, y, z), [x, y, z, "key", b ? b[4] : "c"]);
  });
  const option = (x, y, z, opts) => {
    const b = cells.get(key(x, y, z));
    if (b) cells.set(key(x, y, z), [b[0], b[1], b[2], b[3], b[4], b[5] ?? false, { ...(b[6] || {}), ...opts }]);
  };
  drops.forEach(([x, y, z, drop]) => option(x, y, z, { drop }));
  rations.forEach(([x, y, z, ration]) => option(x, y, z, { ration }));
  if (end) cells.set(key(...end), [...end, "end", "c"]);
  if (!cells.has(key(0, -1, 0))) throw new Error("a level needs a block under the start (0, -1, 0)");
  return [...cells.values()];
};

// Deterministic 0..1 per cell, for mixing materials without Math.random
export const cellNoise = (x, y, z, seed = 0) => {
  let h = (x * 374761393 + y * 668265263 + z * 2147483647 + seed * 144665) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
};
