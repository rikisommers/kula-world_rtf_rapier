// Level difficulty (issue #21).
//
// measureLevel(blocks) walks a level with the ball's real move rules (the same
// rules as Player.jsx: roll, climb walls, roll round edges, 2- and 3-tile
// jumps, mud / slippery-ice slides and throws, warps, hazard blocks) as a
// shortest-time search from the start, and scores it.
//
// Plain data in, plain data out: no three.js, so it runs in node too
// (scripts/difficulty.mjs) and in the generator (generate.js).
//
// If you change the move rules or timings in Player.jsx, change them here too.

// ---------------------------------------------------------------- rules (mirrors Player.jsx)
const RUN = 1 / 1.8; // a good player holds run: rolls, climbs and edges are this much shorter
const T = {
  step: 0.22 * RUN,
  edge: 0.4 * RUN,
  climb: 0.18 * RUN,
  turn: 0.2,
  warp: 1.1, // stretch in + out
  spikesWait: 1.8, // waiting for a spike strip to drop, on average
};
const JUMPS = {
  walk: { tiles: 2, time: 0.5, height: 1 },
  run: { tiles: 3, time: 0.6, height: 1.25 },
};
const MAX_FALL_TILES = 12;
const MAX_JUMP_HEIGHT = 2; // the biggest jumpHeight in Player.jsx's ball physics
const SLIPPERY = { u: 0.22, k: 0.18 }; // material -> seconds per tile
const WARP = "v";
// Hazard materials (issue #20). They only trigger on a block's top face.
//   x spike strip: passable if you time it (costs a wait, counts as a hazard)
//   p pit trap, b buried mine: rolling or landing on top kills
const HAZARDS = { x: "spikes", p: "pit", b: "mine" };
const DEADLY = { p: true, b: true };
import { switchedCell } from "../switches.js";

export const DEFAULT_TIME_LIMIT = 120;

// ---------------------------------------------------------------- vectors as [x, y, z]
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const neg = (a) => [-a[0], -a[1], -a[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const eq = (a, b) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const k3 = (v) => `${v[0]},${v[1]},${v[2]}`;
const isTop = (up) => up[1] === 1; // hazards and pickups work on top faces only

// ---------------------------------------------------------------- the level as a lookup
export const indexLevel = (blocks) => {
  const cells = new Map();
  const warps = [];
  const keys = [];
  let end = null;
  blocks.forEach(([x, y, z, type, material, coin, options]) => {
    const p = [x, y, z];
    cells.set(k3(p), { type, material, coin: !!coin, options });
    if (material === WARP) warps.push(p);
    if (type === "key") keys.push(p);
    if (type === "end") end = p;
  });
  return { cells, warps, keys, end };
};

// The ball's heading after a portal turns it from `up` to `to`: the shortest
// turn that carries up onto to (a half turn about the ball's right when they
// are opposite), so forward goes along with it.
const turnFwd = (fwd, up, to) => {
  if (eq(up, to)) return fwd;
  if (eq(up, neg(to))) return neg(fwd);
  if (eq(fwd, to)) return neg(up);
  if (eq(fwd, neg(to))) return up;
  return fwd; // fwd is the turn's axis: it stays
};

// One move from a resting state. Returns { to, time, kind, path, died } where
// `to` is the resting state afterwards (null if the ball died), and `path` the
// cells the ball rested on or slid over on the way (for pickups).
// A state is { pos, fwd, up }.
const makeRules = (L) => {
  const has = (v) => L.cells.has(k3(v));
  const cell = (v) => L.cells.get(k3(v));
  const slip = (v) => SLIPPERY[cell(v)?.material];
  const hazardUnder = (s) => (isTop(s.up) ? cell(sub(s.pos, s.up))?.material : null);

  // Drop along -up from `to`: the landing cell, or null (fell out of the world)
  const drop = (to, up) => {
    for (let k = 0; k <= MAX_FALL_TILES; k++) if (has(add(to, mul(up, -(k + 1))))) return { at: add(to, mul(up, -k)), k };
    return null;
  };

  // After any move finishes (Player.jsx finish()): end block, warps, then
  // slides on mud / ice. Mutates and returns the move.
  // moved = false for turns and pushes on mud: the ball is still on the
  // block it already settled on, so hazards, end and warps don't fire again.
  const settle = (m, depth = 0, moved = true) => {
    if (!m.to || depth > 8) return m;
    const s = m.to;
    const under = sub(s.pos, s.up);
    const mat = cell(under)?.material;
    if (!moved) return slip(under) ? slideFrom(m, depth) : m;
    if (HAZARDS[mat] && isTop(s.up)) {
      m.hazards = (m.hazards ?? 0) + 1;
      if (DEADLY[mat]) return { ...m, to: null, died: HAZARDS[mat] };
      m.time += T.spikesWait;
    }
    if (cell(under)?.type === "end") return { ...m, end: true };
    if (mat === WARP && !m.warpedTo) {
      const custom = cell(under).options?.warpTo;
      let target = custom ?? null;
      if (!target) {
        const i = L.warps.findIndex((w) => eq(w, under));
        if (L.warps.length >= 2 && i >= 0) target = L.warps[(i + 1) % L.warps.length];
      }
      if (target) {
        // warpUp: come out on that face of the target, turned to match
        // (Player.jsx turnTo); otherwise keep the same up
        const up = cell(under).options?.warpUp ?? s.up;
        m.to = { pos: add(target, up), up, fwd: turnFwd(s.fwd, s.up, up) };
        m.time += T.warp;
        m.warps = (m.warps ?? 0) + 1;
        m.path.push(m.to.pos);
        m.warpedTo = k3(target);
        return settle(m, depth + 1);
      }
    }
    if (slip(under)) return slideFrom(m, depth);
    return m;
  };

  // Slide on mud / ice until solid ground, a wall, or thrown off the end
  const slideFrom = (m, depth) => {
    const { fwd, up } = m.to;
    let cur = m.to.pos;
    let tiles = 0;
    let thrown = false;
    let rate = slip(sub(cur, up));
    for (let i = 0; i < 64; i++) {
      if (has(add(cur, fwd))) break;
      if (!has(add(sub(cur, up), fwd))) {
        thrown = true;
        break;
      }
      cur = add(cur, fwd);
      m.time += rate;
      m.path.push(cur);
      tiles++;
      const under = slip(sub(cur, up));
      if (!under) break;
      rate = under;
    }
    if (!tiles && !thrown) return m; // nowhere to go: rests here
    m.slides = (m.slides ?? 0) + 1;
    m.slideTiles = (m.slideTiles ?? 0) + tiles + (thrown ? 1 : 0);
    if (thrown) {
      m.time += rate * 1.8;
      const land = drop(add(cur, fwd), up);
      if (!land) return { ...m, to: null, died: "fall" };
      m.time += 0.15 * Math.sqrt(land.k);
      m.to = { ...m.to, pos: land.at };
      m.path.push(land.at);
      return settle({ ...m, warpedTo: null }, depth + 1);
    }
    m.to = { ...m.to, pos: cur };
    // landed on solid ground (or a wall stopped it): hazards / end / warp there
    return settle({ ...m, warpedTo: null }, depth + 1);
  };

  const move = (s, kind) => {
    const { pos, fwd, up } = s;
    const right = cross(fwd, up);
    const base = { kind, time: 0, path: [], to: s };
    if (kind === "left" || kind === "right" || kind === "back") {
      const f = kind === "left" ? neg(right) : kind === "right" ? right : neg(fwd);
      return settle({ ...base, time: T.turn, to: { pos, fwd: f, up } }, 0, false);
    }
    if (kind === "forward") {
      if (slip(sub(pos, up))) return settle({ ...base, to: { ...s } }, 0, false); // forward on mud = slide
      if (has(add(pos, fwd))) return settle({ ...base, kind: "climb", time: T.climb, to: { pos, fwd: up, up: neg(fwd) } });
      const below = sub(pos, up);
      if (has(add(below, fwd))) {
        const to = add(pos, fwd);
        return settle({ ...base, kind: "roll", time: T.step, path: [to], to: { pos: to, fwd, up } });
      }
      const to = add(below, fwd);
      return settle({ ...base, kind: "edge", time: T.edge, path: [to], to: { pos: to, fwd: neg(up), up: fwd } });
    }
    // jumps
    const J = JUMPS[kind];
    let to = add(pos, mul(fwd, J.tiles));
    // clear for the highest-jumping ball too (the basketball's arc is twice as
    // tall, Player.jsx BALL_PHYSICS), so a route works whichever ball you have
    const clearance = Math.ceil(J.height * MAX_JUMP_HEIGHT);
    for (let i = 1; i <= J.tiles && !eq(to, pos); i++) {
      const c = add(pos, mul(fwd, i));
      for (let h = 0; h <= clearance; h++) if (has(add(c, mul(up, h)))) to = pos;
    }
    if (eq(to, pos)) return { ...base, to: null, blocked: true }; // hops on the spot: useless
    const land = drop(to, up);
    if (!land) return { ...base, time: J.time, to: null, died: "fall", jump: kind };
    return settle({ ...base, jump: kind, time: J.time + 0.15 * Math.sqrt(land.k), path: [land.at], to: { pos: land.at, fwd, up } });
  };

  return { move, has, cell, hazardUnder };
};

const MOVES = ["forward", "left", "right", "back", "walk", "run"];
const stateKey = (s) => `${k3(s.pos)}|${k3(s.fwd)}|${k3(s.up)}`;

// ---------------------------------------------------------------- the search
// Dijkstra over (state, keys collected). Small levels: a few thousand states.
const search = (L, rules, start) => {
  const keyIdx = new Map(L.keys.map((p, i) => [k3(add(p, [0, 1, 0])), i])); // rest on top of a key block
  const allKeys = (1 << L.keys.length) - 1;
  const pick = (mask, path) => path.reduce((m, p) => (keyIdx.has(k3(p)) ? m | (1 << keyIdx.get(k3(p))) : m), mask);

  const dist = new Map();
  const prev = new Map();
  const heap = new MinHeap();
  const startMask = pick(0, [start.pos]);
  const sk = `${stateKey(start)}#${startMask}`;
  dist.set(sk, 0);
  heap.push(0, { s: start, mask: startMask, key: sk });
  let goal = null;
  let expanded = 0;
  while (heap.size) {
    const { p: d, v } = heap.pop();
    if (d > dist.get(v.key)) continue;
    if (++expanded > 400000) break;
    for (const kind of MOVES) {
      const m = rules.move(v.s, kind);
      if (!m.to && !m.end) continue;
      const mask = pick(v.mask, m.path);
      const nd = d + m.time;
      if (m.end) {
        if (mask === allKeys && (!goal || nd < goal.time)) goal = { time: nd, from: v.key, move: m };
        continue;
      }
      const nk = `${stateKey(m.to)}#${mask}`;
      if (nd < (dist.get(nk) ?? Infinity)) {
        dist.set(nk, nd);
        prev.set(nk, { from: v.key, move: m, s: m.to });
        heap.push(nd, { s: m.to, mask, key: nk });
      }
    }
  }
  if (!goal) return null;
  const moves = [goal.move];
  const states = [];
  for (let k = goal.from; prev.has(k); k = prev.get(k).from) {
    moves.unshift(prev.get(k).move);
    states.unshift(prev.get(k).s);
  }
  states.unshift(start);
  return { time: goal.time, moves, states };
};

// Every resting state reachable from the start (ignoring keys), and which of
// them can still reach the end block.
const reachability = (L, rules, start) => {
  const seen = new Map([[stateKey(start), start]]);
  const edges = new Map(); // key -> [next keys]
  const queue = [start];
  const toEnd = new Set();
  for (let qi = 0; qi < queue.length; qi++) {
    const s = queue[qi];
    const sk = stateKey(s);
    const next = [];
    for (const kind of MOVES) {
      const m = rules.move(s, kind);
      if (m.end) toEnd.add(sk);
      if (!m.to) continue;
      const nk = stateKey(m.to);
      next.push(nk);
      if (!seen.has(nk)) {
        seen.set(nk, m.to);
        queue.push(m.to);
      }
    }
    edges.set(sk, next);
  }
  // back-propagate "can reach the end"
  const rev = new Map();
  edges.forEach((ns, k) => ns.forEach((n) => (rev.get(n) ?? rev.set(n, []).get(n)).push(k)));
  const ok = new Set(toEnd);
  const q = [...toEnd];
  for (let qi = 0; qi < q.length; qi++) (rev.get(q[qi]) ?? []).forEach((k) => !ok.has(k) && (ok.add(k), q.push(k)));
  return { seen, ok };
};

// ---------------------------------------------------------------- scoring
// Weights picked so the starter levels spread roughly easy -> hard (see the
// table in scripts/difficulty.mjs). Score is 0..MAX_SCORE.
// The par time is a perfect run (run held, no pauses). People take a few times
// longer, so time pressure is measured on par * HUMAN_PACE.
export const HUMAN_PACE = 4;
export const WEIGHTS = {
  timeShare: 6, // par time * HUMAN_PACE / time limit
  jump: 0.35,
  runJump: 0.5, // on top of jump
  slide: 0.35,
  slideTile: 0.04,
  faceChange: 0.25,
  hazard: 0.6, // hazard tiles crossed on the route
  hazardNear: 0.12, // hazard tiles one move off the route
  easyFall: 0.08, // moves off the route that kill
  deadEnd: 0.15, // moves off the route into a place you can't finish from
  warp: 0.4, // portals taken on the route (one that turns you also counts as a face change)
};
// Difficulty is numbered 1..7. Tiers 1-4 are the old easy / medium / hard /
// very hard bands (same cut-offs); 5-7 sit above them.
// TIERS[i] is the score where tier i + 1 ends.
export const TIERS = [2.5, 4.5, 7, 10, 12.5, 15, Infinity];
export const MAX_TIER = TIERS.length;
export const MAX_SCORE = 20;
export const tierOf = (score) => TIERS.findIndex((max) => score < max) + 1;
// The score range of a tier, and the middle of it (what the generator aims for)
export const tierRange = (tier) => [TIERS[tier - 2] ?? 0, Math.min(TIERS[tier - 1], MAX_SCORE)];
export const tierTarget = (tier) => {
  const [lo, hi] = tierRange(tier);
  return tier === MAX_TIER ? lo + 2 : (lo + hi) / 2;
};
// "difficulty 3 (5.2)"
export const difficultyLabel = (m) => (m?.solvable ? `difficulty ${m.tier} (${m.score})` : "unsolvable");

const START = { pos: [0, 0, 0], fwd: [0, 0, -1], up: [0, 1, 0] };

// Switched segments (#48): an optimistic view where every switched block is
// in both its off and its on place. It doesn't check that the buttons can be
// pressed in the right order, but levels that need a switch still read as
// solvable.
const bothSwitchStates = (blocks) => {
  if (!blocks.some((b) => b[6]?.switch)) return blocks;
  const seen = new Set();
  const out = [];
  const put = (b) => {
    const k = k3(b);
    if (seen.has(k)) return;
    seen.add(k);
    out.push(b);
  };
  blocks.forEach((b) => {
    if (!b[6]?.switch) return put(b);
    for (const state of [{}, { [b[6].switch]: true }]) {
      const c = switchedCell(b, b[6], state);
      if (c) put([...c, ...b.slice(3)]);
    }
  });
  return out;
};

export function measureLevel(blocks, { timeLimit = DEFAULT_TIME_LIMIT, weights = WEIGHTS } = {}) {
  blocks = bothSwitchStates(blocks);
  const L = indexLevel(blocks);
  const rules = makeRules(L);
  if (!L.end) return { solvable: false, reason: "no end block", score: null };
  const route = search(L, rules, START);
  if (!route) return { solvable: false, reason: "can't reach the end with every key", score: null };

  const { seen, ok } = reachability(L, rules, START);

  const m = { jumps: 0, runJumps: 0, slides: 0, slideTiles: 0, faceChanges: 0, hazards: 0, warps: 0, moves: route.moves.length };
  route.moves.forEach((mv) => {
    if (mv.jump) m.jumps++;
    if (mv.jump === "run") m.runJumps++;
    m.slides += mv.slides ?? 0;
    m.slideTiles += mv.slideTiles ?? 0;
    m.hazards += mv.hazards ?? 0;
    m.warps += mv.warps ?? 0;
  });
  for (let i = 1; i < route.states.length; i++) if (!eq(route.states[i].up, route.states[i - 1].up)) m.faceChanges++;

  // What's one wrong move away from the route
  const onRoute = new Set(route.states.map(stateKey));
  const nearHazards = new Set();
  let easyFalls = 0;
  let deadEnds = 0;
  route.states.forEach((s) => {
    for (const kind of MOVES) {
      const mv = rules.move(s, kind);
      if (mv.end || mv.blocked) continue;
      if (mv.died) {
        easyFalls++;
        if (mv.died !== "fall") nearHazards.add(k3(mv.path.at(-1) ?? s.pos));
        continue;
      }
      if (mv.hazards) nearHazards.add(k3(mv.to.pos));
      const nk = stateKey(mv.to);
      if (!onRoute.has(nk) && seen.has(nk) && !ok.has(nk)) deadEnds++;
    }
  });

  const par = Math.round(route.time * 10) / 10;
  const W = weights;
  const parts = {
    time: W.timeShare * Math.min(1, (par * HUMAN_PACE) / timeLimit),
    jumps: W.jump * m.jumps + W.runJump * m.runJumps,
    slides: W.slide * m.slides + W.slideTile * m.slideTiles,
    faces: W.faceChange * m.faceChanges + W.warp * m.warps,
    hazards: W.hazard * m.hazards + W.hazardNear * nearHazards.size,
    risk: W.easyFall * easyFalls + W.deadEnd * deadEnds,
  };
  const raw = Object.values(parts).reduce((a, b) => a + b, 0);
  const score = Math.round(Math.min(MAX_SCORE, raw) * 10) / 10;

  return {
    solvable: true,
    score,
    tier: tierOf(score),
    par,
    timeLimit,
    metrics: { ...m, nearHazards: nearHazards.size, easyFalls, deadEnds, reachable: seen.size, stuck: seen.size - ok.size },
    parts,
    route: route.states.map((s) => s.pos),
    // the moves along it: forward (roll, climb or edge), left, right, back,
    // walk or run (jumps); tools/tests replay these in the game
    moves: route.moves.map((mv) => (mv.jump ? mv.jump : ["roll", "climb", "edge", "forward"].includes(mv.kind) ? "forward" : mv.kind)),
  };
}

// ---------------------------------------------------------------- binary heap
class MinHeap {
  constructor() {
    this.a = [];
  }
  get size() {
    return this.a.length;
  }
  push(p, v) {
    const a = this.a;
    a.push({ p, v });
    for (let i = a.length - 1; i > 0; ) {
      const j = (i - 1) >> 1;
      if (a[j].p <= a[i].p) break;
      [a[i], a[j]] = [a[j], a[i]];
      i = j;
    }
  }
  pop() {
    const a = this.a;
    const top = a[0];
    const last = a.pop();
    if (a.length) {
      a[0] = last;
      for (let i = 0; ; ) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < a.length && a[l].p < a[m].p) m = l;
        if (r < a.length && a[r].p < a[m].p) m = r;
        if (m === i) break;
        [a[i], a[m]] = [a[m], a[i]];
        i = m;
      }
    }
    return top;
  }
}
