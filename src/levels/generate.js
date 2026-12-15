// Level generator (issue #21).
//
// generateLevel({ theme, target, seed }) lays out a course from theme pieces
// (platforms, paths, gaps, stepping stones, slides, steps, towers, hazards),
// measures it with measureLevel(), and keeps adjusting how hard the pieces are
// until the score lands within `tolerance` of the target (0..10).
// Same theme + target + seed = same level.
import { box, path, cube, level } from "./build.js";
import { measureLevel } from "./difficulty.js";

// What each theme can build with. floor/accent/extra come from THEMES;
// slippery = the slide block, hazard = the trap block (issue #20).
const KIT = {
  Sand: { slippery: null, hazard: "b" },
  Tarmac: { slippery: null, hazard: "x" },
  "Long Grass": { slippery: null, hazard: "p" },
  Moss: { slippery: "u", hazard: null },
  Ice: { slippery: "k", hazard: null },
};
const kitOf = (theme) => KIT[theme.name] ?? (theme.name?.startsWith("Overgrown") ? { slippery: null, hazard: "p" } : { slippery: null, hazard: null });

// Seeded random (mulberry32)
const rng = (seed) => {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ (t + t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

// Headings on the ground plane, turning left = +1
const DIRS = [
  [0, -1], // -z (the ball starts facing this way)
  [-1, 0],
  [0, 1],
  [1, 0],
];

// Build one course. h (0..1) is how hard the pieces are: it picks which
// pieces come up, how narrow paths are, how wide the gaps.
const layout = (theme, h, seed) => {
  const r = rng(seed);
  const pickOf = (list) => list[Math.floor(r() * list.length)];
  const mats = theme.blocks ?? {};
  const floor = mats.floor ?? "c";
  const kit = kitOf(theme);
  // stones, walls and spurs need grip: slippery accents (moss mud, ice) are
  // kept for slides
  const solid = (m) => (m && m !== "u" && m !== "k" ? m : null);
  const accent = solid(mats.accent) ?? solid(mats.extra) ?? floor;

  const blocks = [box([-1, 1], [-1, -1], [1, -1], floor)]; // start pad
  const remove = [];
  const coins = [];
  const keys = [];
  const hazards = [];
  let at = [0, -1, -2]; // next free cell along the course
  let dir = 0;
  let width = 1;
  const fwd = (p, n = 1) => [p[0] + DIRS[dir][0] * n, p[1], p[2] + DIRS[dir][1] * n];
  const side = (p, n) => [p[0] + DIRS[(dir + 1) % 4][0] * n, p[1], p[2] + DIRS[(dir + 1) % 4][1] * n];
  const lane = (p, mat) => {
    // a cross-section `width` wide centred on p
    const half = (width - 1) / 2;
    for (let s = -half; s <= half; s++) blocks.push(cube(...side(p, s), mat));
  };

  const pieces = {
    path: () => {
      width = r() < h ? 1 : 3;
      const n = 3 + Math.floor(r() * 3);
      for (let i = 0; i < n; i++) {
        lane(at, r() < 0.2 ? accent : floor);
        if (r() < 0.35) coins.push(at);
        at = fwd(at);
      }
    },
    gap: () => {
      // a run jump (2 empty tiles) when hard, a walk jump (1) otherwise
      const g = r() < h * 0.8 ? 2 : 1;
      lane(at, floor);
      at = fwd(at, 1 + g);
      lane(at, floor);
      coins.push(at);
      at = fwd(at);
    },
    stones: () => {
      width = 1;
      const n = 2 + Math.floor(r() * (2 + h * 3));
      for (let i = 0; i < n; i++) {
        blocks.push(cube(...at, accent));
        if (r() < 0.5) coins.push(at);
        at = fwd(at, 2);
      }
    },
    step: () => {
      lane(at, floor);
      at = fwd(at);
      at = [at[0], at[1] + (r() < 0.5 ? 1 : -1), at[2]];
      lane(at, floor);
      at = fwd(at);
    },
    tower: () => {
      // a wall to roll up and over
      const tall = 1 + Math.floor(r() * (1 + h * 2));
      lane(at, floor);
      at = fwd(at);
      for (let y = 0; y <= tall; y++) lane([at[0], at[1] + y, at[2]], accent);
      at = fwd(at);
      lane(at, floor);
      at = fwd(at);
    },
    slide: () => {
      if (!kit.slippery) return pieces.path();
      width = 1;
      const n = 3 + Math.floor(r() * (2 + h * 4));
      for (let i = 0; i < n; i++) {
        blocks.push(cube(...at, kit.slippery));
        at = fwd(at);
      }
      blocks.push(cube(...at, floor)); // solid ground to stop on
      coins.push(at);
      at = fwd(at);
    },
    hazard: () => {
      if (!kit.hazard) return pieces.gap();
      width = r() < h ? 1 : 3;
      lane(at, floor);
      at = fwd(at);
      lane(at, floor);
      hazards.push(at); // in the middle of the lane: go round it, or jump it
      at = fwd(at);
      lane(at, floor);
      at = fwd(at);
    },
    platform: () => {
      // 3x3 or 5x5, and maybe turn; sometimes a key on a spur off the side
      const half = r() < 0.5 ? 1 : 2;
      const c = fwd(at, half);
      blocks.push(box([c[0] - half, c[0] + half], [c[1], c[1]], [c[2] - half, c[2] + half], floor));
      coins.push(side(c, half));
      if (r() < 0.6) dir = (dir + (r() < 0.5 ? 1 : 3)) % 4;
      at = fwd(c, half + 1);
    },
  };

  // How often each piece comes up at hardness h
  const weights = {
    path: 3 - 2 * h,
    platform: 2 - h,
    gap: 0.5 + 2 * h,
    stones: 2 * h,
    step: 1,
    tower: 0.3 + h,
    slide: kit.slippery ? 0.5 + 1.5 * h : 0,
    hazard: kit.hazard ? 2.5 * h : 0,
  };
  const total = Object.values(weights).reduce((a, b) => a + b, 0);
  const choose = () => {
    let x = r() * total;
    for (const [k, w] of Object.entries(weights)) if ((x -= w) < 0) return k;
    return "path";
  };

  const count = 4 + Math.round(h * 6);
  const keyAt = new Set([Math.floor(count / 2), ...(h > 0.5 ? [count - 2] : [])]);
  for (let i = 0; i < count; i++) {
    pieces[choose()]();
    if (keyAt.has(i)) {
      // a key on a spur off to one side
      const s = pickOf([-1, 1]);
      const spur = side(at, s * (width === 3 ? 2 : 1));
      blocks.push(cube(...at, floor));
      const keyCell = side(spur, s * Math.round(h * 2));
      blocks.push(path([at, side(at, s * (Math.round(h * 2) + (width === 3 ? 2 : 1)))], accent));
      keys.push(keyCell);
      at = fwd(at);
    }
  }
  blocks.push(cube(...at, floor));
  return {
    blocks: [...blocks, ...hazards.map((p) => cube(...p, kit.hazard))],
    remove,
    coins: coins.filter((c) => !hazards.some((p) => p[0] === c[0] && p[1] === c[1] && p[2] === c[2])),
    keys,
    end: at,
  };
};

// The level, or null if it can't be built (overlapping pieces, unsolvable)
const build = (theme, h, seed) => {
  try {
    const L = layout(theme, h, seed);
    const blocks = level(L);
    // keys are only collectable if nothing sits on top of them
    const filled = new Set(blocks.map((b) => `${b[0]},${b[1]},${b[2]}`));
    if (L.keys.some(([x, y, z]) => filled.has(`${x},${y + 1},${z}`))) return null;
    return blocks;
  } catch {
    return null;
  }
};

export function generateLevel({ theme, target = 4, seed = 1, tolerance = 0.5, tries = 40 }) {
  let h = Math.min(1, Math.max(0, target / 10));
  let best = null;
  for (let i = 0; i < tries; i++) {
    const blocks = build(theme, h, seed * 1000 + i);
    const m = blocks && measureLevel(blocks);
    if (m?.solvable) {
      const err = m.score - target;
      if (!best || Math.abs(err) < Math.abs(best.measure.score - target)) best = { blocks, measure: m, hardness: h, tries: i + 1 };
      if (Math.abs(err) <= tolerance) break;
      h = Math.min(1, Math.max(0, h - err * 0.05)); // too hard: ease off; too easy: harder
    }
  }
  return best;
}
