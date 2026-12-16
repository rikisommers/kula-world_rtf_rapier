// Level generator (issue #21).
//
// generateLevel({ theme, tier, seed }) builds a maze in three dimensions:
// several flat mazes ("planes") hung in space facing different ways (a
// floor, a wall, a ceiling), joined by portals that drop the ball onto another
// plane's face, so "down" changes as you go through. Every block is one thick,
// so the ball can roll over any edge and carry on underneath: the underside of
// a floor maze is the same maze again, upside down. Keys sit in dead ends, the
// end in the farthest corner. It measures each try with measureLevel() and
// adjusts how hard (h) until the score lands in the asked tier (1..7):
// harder = more and bigger planes, fewer loops, more gaps, traps and slides.
// The planes are built as architecture: stepped ziggurats on hanging columns,
// colonnades with gateway arches, plazas with obelisks.
// Same theme + tier + seed = same level. `target` (a score) still works.
import { cube, level } from "./build.js";
import { measureLevel, tierOf, tierTarget, MAX_SCORE, HUMAN_PACE, DEFAULT_TIME_LIMIT } from "./difficulty.js";

// What each theme can build with. floor/accent/extra come from THEMES;
// slippery = the slide block, hazards = the trap blocks it uses (issue #20):
// x spike strip, p pit trap, b buried mine. Every theme has some.
// breakable = what its breakable walls are built of (#29: the rifle shoots
// them out): y clay brick, j red brick, a thin ice.
const KIT = {
  Sand: { slippery: null, hazards: ["b", "x"], breakable: "y" },
  Tarmac: { slippery: null, hazards: ["x"], breakable: "j" },
  "Long Grass": { slippery: null, hazards: ["p", "x"], breakable: "j" },
  Moss: { slippery: "u", hazards: ["x", "p"], breakable: "j" },
  Ice: { slippery: "k", hazards: ["x"], breakable: "a" },
  Andes: { slippery: null, hazards: ["p", "x"], breakable: "y" }, // adobe walls among the stone (#43)
};
const kitOf = (theme) =>
  KIT[theme.name] ?? (theme.name?.startsWith("Overgrown") ? { slippery: null, hazards: ["p", "x"], breakable: "y" } : { slippery: null, hazards: ["x"], breakable: "y" });

// Rations (issue #31) and how often each comes up
const RATIONS = [["pouch", 0.35], ["can", 0.3], ["cigs", 0.2], ["joint", 0.15]];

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

// Two planes came out too close, or there weren't enough dead ends for the
// portals: this layout is thrown away.
class Overlap extends Error {}

// The ways a plane can face. n: the face the ball lands on (its "up" there),
// a, b: the plane's two in-plane axes.
const FACINGS = {
  floor: { n: [0, 1, 0], a: [1, 0, 0], b: [0, 0, -1] },
  ceiling: { n: [0, -1, 0], a: [1, 0, 0], b: [0, 0, -1] },
  wallN: { n: [0, 0, 1], a: [1, 0, 0], b: [0, 1, 0] },
  wallS: { n: [0, 0, -1], a: [1, 0, 0], b: [0, 1, 0] },
  wallE: { n: [1, 0, 0], a: [0, 0, -1], b: [0, 1, 0] },
  wallW: { n: [-1, 0, 0], a: [0, 0, -1], b: [0, 1, 0] },
};
// Architecture each plane can take:
//   ziggurat: terraces stepping up ring by ring to the middle, each node on a
//             column hanging down to the lowest terrace
//   colonnade: flat, every node on a column, gateway arches over passages
//   plaza:    flat, with obelisks standing off its corners
// A ceiling ziggurat hangs like an upside-down vault, a wall one is a stepped
// facade.
const STYLES = ["ziggurat", "colonnade", "plaza"];
const vadd = (p, q) => [p[0] + q[0], p[1] + q[1], p[2] + q[2]];
const vmul = (p, k) => [p[0] * k, p[1] * k, p[2] * k];
// Nodes are 4 apart: a missing passage leaves 3 tiles of air, one more than a
// run jump clears, and every block can be climbed, so walls have to be air.
const S = 4;

// Build one maze level. h (0..1) is how hard and how big.
const layout = (theme, h, seed) => {
  const r = rng(seed);
  const pickOf = (list) => list[Math.floor(r() * list.length)];
  const int = (lo, hi) => lo + Math.floor(r() * (hi - lo + 1));
  const shuffle = (list) => {
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      [list[i], list[j]] = [list[j], list[i]];
    }
    return list;
  };
  const mats = theme.blocks ?? {};
  // floor can be one block or several picked by position (sand: hieroglyph
  // blocks, #40); position, not the seeded random, keeps baked layouts as they were
  const floorMats = [].concat(mats.floor ?? "c");
  const floor = floorMats[0];
  const pick = (list, k) => list[Math.abs(k.reduce((a, b) => a * 31 + b, 7)) % list.length];
  const floorAt = (...k) => pick(floorMats, k);
  const kit = kitOf(theme);
  const solid = (m) => (m && m !== "u" && m !== "k" ? m : null);
  const accent = solid(mats.accent) ?? solid(mats.extra) ?? floor;
  const stone = solid(mats.extra) ?? accent; // columns, arches, obelisks
  // a theme can cut its monuments from several stones (sand: hieroglyph
  // blocks, #40); picked by position, not the seeded random, so the layouts
  // stay as they were baked
  const stones = mats.stone ?? [stone];
  const stoneAt = (...k) => pick(stones, k);

  // ---- the planes: how many, how big, which way they face, what they're built as
  // two planes (one portal) at the easy end, three at most: hard levels get
  // harder through gaps, traps and turns, not sheer size
  const nPlanes = 2 + Math.round(h);
  const others = ["floor", "wallN", "ceiling", "wallE", "floor", "wallW", "wallS"];
  const planes = Array.from({ length: nPlanes }, (_, i) => {
    const facing = i === 0 ? "floor" : pickOf(others);
    const size = () => int(2, 3 + Math.round(h));
    return { facing, ...FACINGS[facing], style: pickOf(STYLES), w: size(), d: size() };
  });

  // Each plane is a maze on a grid of nodes S apart. A random spanning tree
  // (every node reachable, one way between them), then a few extra passages
  // for loops: fewer when hard.
  const nk = (n) => `${n[0]},${n[1]}`;
  planes.forEach((P) => {
    const seen = new Set(["0,0"]);
    const edges = [];
    const stack = [[0, 0]];
    while (stack.length) {
      const [i, k] = stack.at(-1);
      const next = shuffle([[1, 0], [-1, 0], [0, 1], [0, -1]])
        .map(([di, dk]) => [i + di, k + dk])
        .find(([x, z]) => x >= 0 && z >= 0 && x < P.w && z < P.d && !seen.has(nk([x, z])));
      if (!next) {
        stack.pop();
        continue;
      }
      seen.add(nk(next));
      edges.push([[i, k], next]);
      stack.push(next);
    }
    const ek = ([p, q]) => [nk(p), nk(q)].sort().join("|");
    const have = new Set(edges.map(ek));
    const loops = Math.round(P.w * P.d * (0.4 - 0.2 * h));
    for (let t = 0; t < loops; t++) {
      const i = int(0, P.w - 1), k = int(0, P.d - 1);
      const e = r() < 0.5 ? [[i, k], [i + 1, k]] : [[i, k], [i, k + 1]];
      if (e[1][0] < P.w && e[1][1] < P.d && !have.has(ek(e))) have.add(ek(e)) && edges.push(e);
    }
    P.edges = edges;
    P.degree = new Map();
    edges.forEach((e) => e.forEach((n) => P.degree.set(nk(n), (P.degree.get(nk(n)) ?? 0) + 1)));
    P.dist = new Map([["0,0", 0]]); // passages from node 0,0
    const q = [[0, 0]];
    for (let qi = 0; qi < q.length; qi++)
      edges.forEach(([a, b]) => {
        const o = nk(a) === nk(q[qi]) ? b : nk(b) === nk(q[qi]) ? a : null;
        if (o && !P.dist.has(nk(o))) P.dist.set(nk(o), P.dist.get(nk(q[qi])) + 1) && q.push(o);
      });
    // how high each node stands off the plane (along n)
    const ring = (i, k) => Math.min(i, k, P.w - 1 - i, P.d - 1 - k);
    P.lift = (i, k) => (P.style === "ziggurat" ? ring(i, k) : 0);
  });

  // ---- each plane's blocks in its own coordinates: [u, v, t, material]
  // (u along a, v along b, t along n)
  const coinsAt = [];
  const hazardsAt = []; // [plane, u, v, t, material]
  const spots = []; // free tops on floor planes for rations and supply drops
  const trap = () => pickOf(kit.hazards);
  let slides = 0;
  // Breakable walls, on levels with a gun drop (see the drops below). Every
  // block can be climbed, so a wall never shuts a passage: it's a climb up
  // and over, or a shortcut for whoever shoots it out.
  const armed = h > 0.1;
  let walls = armed ? 1 + Math.round(h * 2) : 0;
  planes.forEach((P, pi) => {
    const cells = new Map();
    const put = (u, v, t, mat, tag) => cells.set(`${u},${v},${t}`, { u, v, t, mat, tag });
    const span = [S * (P.w - 1), S * (P.d - 1)];
    for (let i = 0; i < P.w; i++)
      for (let k = 0; k < P.d; k++) {
        const L = P.lift(i, k);
        put(S * i, S * k, L, floorAt(pi, S * i, S * k), `node ${i},${k}`);
        // some nodes are 3x3 plazas: room to move, and two plazas side by
        // side are only a walk jump apart
        const start = pi === 0 && k === 0 && i === Math.floor(P.w / 2);
        if (start || r() < 0.45 - 0.25 * h) {
          for (let du = -1; du <= 1; du++) for (let dv = -1; dv <= 1; dv++) put(S * i + du, S * k + dv, L, r() < 0.2 ? accent : floorAt(pi, S * i + du, S * k + dv));
          if (P.facing === "floor") {
            // a trap in the plaza to go round, coins and room for supplies
            const ring = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]];
            const trapAt = !start && r() < 0.25 + 0.4 * h ? int(0, 7) : -1;
            ring.forEach(([du, dv], j) => {
              const c = [pi, S * i + du, S * k + dv, L];
              if (j === trapAt) hazardsAt.push([...c, trap()]);
              else if (r() < 0.25) coinsAt.push(c);
              else spots.push(c);
            });
          }
        }
        // the column under the node: down to the lowest terrace, and further
        // under a colonnade or ziggurat
        const depth = P.style === "plaza" ? 0 : L + int(1, 2 + Math.round(h * 2));
        for (let t = L - 1; t >= L - depth; t--) put(S * i, S * k, t, stoneAt(pi, i, k));
      }
    P.edges.forEach(([p, q]) => {
      const L = Math.min(P.lift(...p), P.lift(...q));
      const du = Math.sign(q[0] - p[0]), dv = Math.sign(q[1] - p[1]);
      const len = S - 1;
      // a gap (jump it, or go round underneath), a trap, a slide, or plain
      const roll = r();
      const gap = roll < 0.3 * h ? (r() < h ? 2 : 1) : 0;
      const trapOdds = 0.3 * h + 0.15 + 0.25 * h;
      // slides only on floors, and two at most: the sides and underside of a
      // mud or ice strip can leave the ball sliding nowhere (stuck)
      const canSlide = kit.slippery && P.facing === "floor" && slides < 2;
      const kind = gap ? "gap" : P.facing === "floor" && roll < trapOdds ? "trap" : canSlide && roll < trapOdds + 0.25 * h ? "slide" : "path";
      if (kind === "slide") slides++;
      const from = gap === 2 ? 1 : int(1, len - gap + 1);
      const arch = P.style === "colonnade" && kind === "path" && r() < 0.6;
      const walled = kind === "path" && walls > 0 && r() < 0.4;
      if (walled) walls--;
      for (let s = 1; s <= len; s++) {
        if (kind === "gap" && s >= from && s < from + gap) continue;
        const u = S * p[0] + du * s, v = S * p[1] + dv * s;
        const mat = kind === "slide" ? kit.slippery : s === 2 && r() < 0.3 ? accent : floorAt(pi, u, v);
        put(u, v, L, mat);
        if (kind === "trap" && s === 2) hazardsAt.push([pi, u, v, L, trap()]);
        else if (P.facing === "floor" && kind !== "slide" && s === 2 && r() < 0.6 && !walled) coinsAt.push([pi, u, v, L]);
        else if (P.facing === "floor" && kind === "path" && s !== 2) spots.push([pi, u, v, L]);
      }
      // a gateway arch over the middle of the passage
      const mu = S * p[0] + du * 2, mv = S * p[1] + dv * 2;
      if (arch) {
        const st = stoneAt(pi, mu, mv);
        for (let t = L + 1; t <= L + 3; t++) [-1, 1].forEach((sd) => put(mu + dv * sd, mv + du * sd, t, st));
        [-1, 0, 1].forEach((sd) => put(mu + dv * sd, mv + du * sd, L + 4, st));
      }
      // a breakable wall across the middle: a bricked-up gateway under an
      // arch, otherwise a wall two or three high
      if (walled) {
        const tall = arch ? 3 : int(2, 3);
        for (let t = L + 1; t <= L + tall; t++) put(mu, mv, t, kit.breakable);
      }
    });
    // obelisks standing off the corners, well clear of the maze
    if (P.style === "plaza" || r() < 0.3) {
      const tall = int(5, 7 + Math.round(h * 4));
      [[-S, -S], [span[0] + S, -S], [-S, span[1] + S], [span[0] + S, span[1] + S]].forEach(([u, v]) => {
        if (pi === 0 && v < 0) return; // keep the view from the start open
        for (let t = -1; t < tall; t++) put(u, v, t, stoneAt(pi, u, v));
        put(u, v, tall, accent); // the cap
      });
    }
    P.cells = [...cells.values()];
  });

  // ---- hang the planes in space, apart from each other
  const world = (P, u, v, t) => vadd(P.origin, vadd(vadd(vmul(P.a, u), vmul(P.b, v)), vmul(P.n, t)));
  const bbox = (P) => {
    const box = [[Infinity, -Infinity], [Infinity, -Infinity], [Infinity, -Infinity]];
    P.cells.forEach(({ u, v, t }) => world(P, u, v, t).forEach((x, ax) => {
      box[ax][0] = Math.min(box[ax][0], x);
      box[ax][1] = Math.max(box[ax][1], x);
    }));
    return box;
  };
  const GAP = 5; // more than a run jump: planes only join through portals (or falls)
  const clear = (A, B) => [0, 1, 2].some((ax) => A[ax][1] + GAP < B[ax][0] || B[ax][1] + GAP < A[ax][0]);
  // plane 0: a floor whose node (mid, 0) is the start block (0, -1, 0)
  const P0 = planes[0];
  const mid = Math.floor(P0.w / 2);
  P0.origin = [-S * mid, -1 - P0.lift(mid, 0), 0];
  P0.box = bbox(P0);
  for (let i = 1; i < nPlanes; i++) {
    const P = planes[i];
    let placed = false;
    for (let t = 0; t < 60 && !placed; t++) {
      // off to one side of a plane already hung: beside, above, below, beyond
      const Q = planes[int(0, i - 1)];
      const c = Q.box.map(([lo, hi]) => Math.round((lo + hi) / 2));
      const reach = S * Math.max(P.w, P.d) + GAP + 4;
      const off = pickOf([[1, 0, 0], [-1, 0, 0], [0, 0, -1], [0, 1, 0], [0, -1, 0], [1, 1, -1], [-1, -1, -1], [1, -1, -1]]);
      P.origin = vadd(c, vadd(vmul(off, reach), [int(-4, 4), int(-4, 4), int(-4, 4)]));
      P.box = bbox(P);
      placed = planes.slice(0, i).every((Q2) => clear(P.box, Q2.box));
    }
    if (!placed) throw new Overlap();
  }

  // ---- portals: a chain through the planes, plus extra links when hard.
  // Each sits on a dead end; it sends you to the other plane's portal, landing
  // on that plane's face ("warpUp"), and that one sends you back.
  const nodeAt = (P, [i, k]) => world(P, S * i, S * k, P.lift(i, k));
  // the start block (plane 0's node mid,0) stays plain: no portal, key or end
  const startNode = `${Math.floor(P0.w / 2)},0`;
  const deadEnds = planes.map((P, pi) =>
    shuffle([...P.degree.entries()].filter(([n, d]) => d === 1 && n !== "0,0" && !(pi === 0 && n === startNode)).map(([n]) => n.split(",").map(Number))),
  );
  // nodes already holding a portal, key or the end
  const used = planes.map((_, pi) => new Set(["0,0", ...(pi === 0 ? [startNode] : [])]));
  const take = (pi) => {
    const n = deadEnds[pi].pop() ?? null;
    if (n) used[pi].add(nk(n));
    return n;
  };
  const links = [];
  for (let i = 1; i < nPlanes; i++) links.push([int(0, i - 1), i]);
  for (let t = 0; t < Math.round(h * 2) && nPlanes > 2; t++) links.push([int(0, nPlanes - 1), int(0, nPlanes - 1)]);
  const portals = [];
  links.forEach(([p, q]) => {
    if (p === q) return;
    const a = take(p), b = take(q);
    if (!a || !b) throw new Overlap(); // not enough dead ends: try again
    const A = nodeAt(planes[p], a), B = nodeAt(planes[q], b);
    portals.push([A, B, planes[q].n], [B, A, planes[p].n]);
  });

  // ---- keys and the end: dead ends far from each plane's first node.
  // Keys are picked up from the top, so they go on floor planes.
  const far = (pi) => {
    const P = planes[pi];
    deadEnds[pi] = deadEnds[pi].filter((n) => !used[pi].has(nk(n)));
    if (!deadEnds[pi].length) {
      // out of dead ends: any free node, farthest last
      deadEnds[pi] = [...P.dist.keys()].filter((k) => !used[pi].has(k)).map((k) => k.split(",").map(Number));
    }
    deadEnds[pi].sort((m, n) => P.dist.get(nk(m)) - P.dist.get(nk(n)));
    return take(pi);
  };
  const keys = [];
  const floors = planes.map((_, i) => i).filter((i) => planes[i].facing === "floor");
  for (let t = 0; t < 1 + Math.round(h * 3); t++) {
    const pi = floors[(t + 1) % floors.length];
    const n = far(pi);
    if (n) keys.push(nodeAt(planes[pi], n));
  }
  const last = nPlanes - 1;
  const PL = planes[last];
  const end = nodeAt(PL, far(last) ?? [PL.w - 1, PL.d - 1]);

  const blocks = planes.flatMap((P) => P.cells.map(({ u, v, t, mat }) => cube(...world(P, u, v, t), mat)));
  portals.forEach(([A, B, up]) => blocks.push(cube(...A, "v", false, { warpTo: B, warpUp: up })));
  hazardsAt.forEach(([pi, u, v, t, mat]) => blocks.push(cube(...world(planes[pi], u, v, t), mat)));

  // supplies on free floor tops: rations (more when hard, the clock is
  // tighter), a gun crate near the start and ammo further in
  const at = (c) => world(planes[c[0]], c[1], c[2], c[3]);
  const free = shuffle(spots.filter((c) => !hazardsAt.some((d) => d.slice(0, 4) + "" === c + "")));
  const rations = [];
  for (let t = 0; t < 1 + Math.round(h * 2) && free.length; t++) {
    let x = r();
    const kind = RATIONS.find(([, p]) => (x -= p) < 0)?.[0] ?? "pouch";
    rations.push([...at(free.pop()), kind]);
  }
  const drops = [];
  const near = free.findIndex((c) => c[0] === 0);
  if (h > 0.1 && near >= 0) drops.push([...at(free.splice(near, 1)[0]), "gun"]);
  if (h > 0.1 && free.length) drops.push([...at(free.pop()), "ammo"]);
  return {
    blocks,
    coins: coinsAt.map(at),
    keys,
    end,
    rations,
    drops,
  };
};

// The level, or null if it can't be built (planes overlap, buried keys)
const build = (theme, h, seed) => {
  try {
    const L = layout(theme, h, seed);
    const blocks = level(L);
    // the ball starts on (0, -1, 0): it must be a plain block (a portal there
    // fires the moment the level starts)
    const start = blocks.find((b) => b[0] === 0 && b[1] === -1 && b[2] === 0);
    if (start[3] !== "cube" || start[4] === "v" || start[6]) return null;
    // keys are only collectable if nothing sits on top of them
    const filled = new Set(blocks.map((b) => `${b[0]},${b[1]},${b[2]}`));
    if (L.keys.some(([x, y, z]) => filled.has(`${x},${y + 1},${z}`))) return null;
    return blocks;
  } catch (e) {
    if (e instanceof Overlap) return null;
    throw e;
  }
};

// generateLevel({ theme, tier: 1..7, seed }), or { target: score } instead of
// a tier. Returns the closest level it found: { blocks, measure, hardness,
// tries }, or null if nothing it built was solvable.
// `accept(blocks, measure)` can turn down levels it doesn't want (too big,
// somewhere to get stuck): the search carries on past them.
export function generateLevel({ theme, tier, target, seed = 1, tolerance = 0.5, tries = 80, accept = () => true }) {
  if (tier) target = tierTarget(tier);
  const hit = (score) => (tier ? tierOf(score) === tier && Math.abs(score - target) <= tolerance * 4 : Math.abs(score - target) <= tolerance);
  let h = Math.min(1, Math.max(0, (target - 1) / (MAX_SCORE - 4)));
  let best = null;
  for (let i = 0; i < tries; i++) {
    const blocks = build(theme, h, seed * 1000 + i);
    const m = blocks && measureLevel(blocks);
    // a course people can't get round inside the time limit is too long
    if (m?.solvable && m.par * HUMAN_PACE > DEFAULT_TIME_LIMIT * 0.85) {
      h = Math.max(0, h - 0.05);
      continue;
    }
    if (m?.solvable && !accept(blocks, m)) continue;
    if (m?.solvable) {
      const err = m.score - target;
      if (!best || Math.abs(err) < Math.abs(best.measure.score - target)) best = { blocks, measure: m, hardness: h, tries: i + 1 };
      if (hit(m.score)) break;
      h = Math.min(1, Math.max(0, h - err * 0.03)); // too hard: ease off; too easy: harder
    }
  }
  return best;
}
