// Special stages (issue #42): runs you reach through a gate block in a normal
// level. Gravity keeps you rolling forward: you can steer left and right and
// jump, but you can't stop. Reach the end and you go back to the gate.
//
// A stage is a design (plain JSON, see stages/*.json, made and changed in the
// level builder's stage mode) that buildTrack() turns into a track:
//   tube:     legs of a winding descent, corkscrews, holes (s range, angle
//             range), spikes, coins; angles round the tube in degrees, 0 = floor
//   downhill: terraces (length, drop at the end, and optionally a ramp: the
//             height of a kicker before the drop, and walls: banks on both
//             sides to ride), crevasses (s and x ranges), boulders, coins
//             (height above the ground)
//   Any leg or terrace can have a surface: a level block's look (SURFACES)
//   tiled over its floor. It only changes how it looks.
//
// A track is a centre line the ball rides along. The ball's place on it is
//   s  distance along the track (metres)
//   x  sideways: an angle round the tube (radians), or metres across a slope
//   y  height above the track's surface (metres); the surface itself is at
//      floor(s, x), -Infinity over a hole
// and place(s, x, y) turns that into a world position with the ball's up and
// forward. Coins, obstacles and holes all use the same (s, x, y).
import * as THREE from "three";
import tubeDesign from "./stages/tube.json";
import downhillDesign from "./stages/downhill.json";

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const WORLD_UP = new THREE.Vector3(0, 1, 0);

const RAD = Math.PI / 180;

// Floor surfaces a leg or terrace can use: the level's own blocks (the baked
// GLBs in BlockCube.jsx), bent onto the track one block per metre. Look only:
// they don't change how the ball rolls. grass: long grass grows on top.
export const SURFACES = {
  grass: { model: "./block-grass.glb" },
  longGrass: { model: "./block-grass.glb", grass: true, label: "long grass" },
  moss: { model: "./block-moss.glb" },
  dirt: { model: "./block-dirt.glb" },
  mud: { model: "./block-mud.glb" },
  sand: { model: "./block-sand.glb" },
  tarmac: { model: "./block-tarmac.glb" },
  wood: { model: "./block-wood.glb" },
  ice: { model: "./block-ice2.glb" },
  crackedIce: { model: "./block-ice-cracked.glb", label: "cracked ice" },
  glass: { model: "./block-glass.glb" },
  water: { model: "./block-water.glb" },
  lava: { model: "./block-lava.glb" },
  strata: { model: "./block-strata.glb" },
};
// Downhill pieces: a ramp is a kicker this long before a terrace's drop; a
// wall is a bank curving up from each edge (a quarter circle of BANK_R,
// running BANK_W out from the edge: about 60 degrees at the top)
export const RAMP_LEN = 5;
export const BANK_R = 3;
export const BANK_W = 2.6;

// Which surface is at s: sections = [[a, b, surface], ...] along the track
const surfaceIn = (sections) => (s) => sections.find(([a, b]) => s >= a && s < b)?.[2] ?? null;

// A centre line sampled every `step` metres, with an up vector carried along
// it without twisting (parallel transport), plus an optional extra twist(s).
function sampleLine(points, step, twist = () => 0) {
  const curve = new THREE.CatmullRomCurve3(points, false, "centripetal");
  const length = curve.getLength();
  const n = Math.ceil(length / step);
  const P = [], T = [], U = [];
  let up = WORLD_UP.clone();
  for (let i = 0; i <= n; i++) {
    const u = i / n;
    const t = curve.getTangentAt(u).normalize();
    up = up.clone().addScaledVector(t, -up.dot(t)).normalize();
    const r = new THREE.Vector3().crossVectors(t, up);
    const w = twist(u * length);
    P.push(curve.getPointAt(u));
    T.push(t);
    U.push(up.clone().multiplyScalar(Math.cos(w)).addScaledVector(r, Math.sin(w)).normalize());
  }
  // frame at s: position, forward, up, right (written into `out`)
  const frame = (s, out) => {
    const f = THREE.MathUtils.clamp(s / length, 0, 1) * n;
    const i = Math.min(n - 1, Math.floor(f));
    const k = f - i;
    out.p.lerpVectors(P[i], P[i + 1], k);
    out.t.lerpVectors(T[i], T[i + 1], k).normalize();
    out.u.lerpVectors(U[i], U[i + 1], k).normalize();
    out.r.crossVectors(out.t, out.u).normalize();
    return out;
  };
  return { length, frame };
}
export const newFrame = () => ({ p: new THREE.Vector3(), t: new THREE.Vector3(), u: new THREE.Vector3(), r: new THREE.Vector3() });

// ------------------------------------------------------------------ tube run
// Inside a long winding tube, Sonic-style. x = 0 is the bottom of the tube;
// steering rolls you up the wall and right round the roof if you keep going.
// Holes open in the floor: ride round them on the wall, or jump them.
// Corkscrews twist the whole tube round you.
function tubeRun(d) {
  const R = d.radius ?? 3;
  // the centre line: each leg turns (degrees) and drops (metres)
  const pts = [];
  let p = new THREE.Vector3(0, 0, 0);
  let heading = 0; // radians about world up, 0 = -z
  pts.push(p.clone());
  d.legs.forEach(({ turn = 0, drop = 0 }) => {
    heading += turn * RAD;
    p = p.clone().add(new THREE.Vector3(-Math.sin(heading) * d.legLength, -drop, -Math.cos(heading) * d.legLength));
    pts.push(p.clone());
  });
  if (pts.length < 3) pts.push(p.clone().add(new THREE.Vector3(0, 0, -d.legLength)));
  // corkscrews: the tube turns a full circle round you over these stretches
  const screws = d.screws ?? [];
  const twist = (s) =>
    screws.reduce((w, [a, b, dir]) => w + dir * Math.PI * 2 * THREE.MathUtils.smootherstep(s, a, b), 0);
  const line = sampleLine(pts, 0.5, twist);
  const L = line.length;

  // holes in the floor: s range, angle range
  const holes = (d.holes ?? []).map(([s0, s1, a0, a1]) => [Math.min(s0, s1), Math.max(s0, s1), Math.min(a0, a1) * RAD, Math.max(a0, a1) * RAD]);
  const wrap = (x) => THREE.MathUtils.euclideanModulo(x + Math.PI, Math.PI * 2) - Math.PI;
  const inHole = (s, x) => {
    const a = wrap(x);
    return holes.some(([s0, s1, a0, a1]) => s >= s0 && s <= s1 && a >= a0 && a <= a1);
  };
  const coins = (d.coins ?? []).filter(([s]) => s <= L).map(([s, x, y = 0.15]) => [s, x * RAD, y]);
  // each leg's stretch of the track: its share of the length (by its chord)
  const chord = d.legs.map((l) => Math.hypot(d.legLength, l.drop ?? 0));
  const total = chord.reduce((a, b) => a + b, 0) || 1;
  let at = 0;
  const sections = chord.map((c, i) => [at, (at += (c / total) * L), d.legs[i].surface ?? null]);
  const spikes = (d.spikes ?? []).filter(([s]) => s <= L).map(([s, x]) => [s, x * RAD]);

  return {
    id: d.id ?? "tube",
    name: d.name ?? "Tube Run",
    kind: "tube",
    design: d,
    radius: R,
    length: L,
    latScale: R, // metres per unit of x (x is an angle)
    frame: line.frame,
    // the ball's centre sits 0.5 in from the wall, y further in
    place(s, x, y, f, out) {
      line.frame(s, f);
      // floor direction: down from the tube's axis, turned x round it
      _a.copy(f.u).multiplyScalar(-Math.cos(x)).addScaledVector(f.r, Math.sin(x));
      out.pos.copy(f.p).addScaledVector(_a, R - 0.5 - y);
      out.up.copy(_a).negate();
      out.fwd.copy(f.t);
      return out;
    },
    floor: (s, x) => (inHole(s, x) ? -Infinity : 0),
    fallOut: -4, // y below this = out of the tube
    holes,
    screws,
    coins,
    spikes,
    sections,
    surfaceAt: surfaceIn(sections),
    target: Math.round(coins.length * (d.target ?? 0.5)),
    start: { speed: 12, min: 10, max: 20, accel: 0.12, ...d.start },
    steer: d.steer ?? 7, // metres a second across the wall
    look: { floorA: "#e8641e", floorB: "#f6dcb4", sky: { sunPosition: [0.2, 0.08, -1], turbidity: 8, rayleigh: 3 }, ...d.look },
  };
}

// ------------------------------------------------------------------ downhill
// A terraced hillside (stepped like Andean farm terraces): each terrace tilts
// gently downhill, then drops to the next. Roll off the edges, jump the
// crevasses, steer round boulders, and don't go over the side.
function downhill(d) {
  const W = d.width ?? 9; // terrace width
  const TILT = d.tilt ?? 0.07; // drop per metre along a terrace
  const terraces = [];
  let s = 0, top = 0;
  d.terraces.forEach(({ length, drop, ramp = 0, walls = false, surface = null }, i) => {
    const last = i === d.terraces.length - 1; // (the finish: no ramp)
    terraces.push({ a: s, b: s + length, drop, top, ramp: last ? 0 : Math.max(0, Math.min(ramp, length - 1)), walls: !!walls, surface });
    s += length;
    top -= TILT * length + drop;
  });
  const L = s;
  // the hillside winds a little as it goes down
  const pts = [];
  for (let k = 0; k <= Math.ceil(L / 20); k++) pts.push(new THREE.Vector3(Math.sin(k * 0.35) * 14, 0, -k * 20));
  const line = sampleLine(pts, 0.5);

  // a bank narrows to nothing over its terrace's last 6 m when the next one has
  // no walls, easing the ball back in so it lands on the terrace below
  terraces.forEach((t, i) => (t.taper = t.walls && !terraces[i + 1]?.walls));
  const terraceAt = (s) => terraces.find((t) => s >= t.a && s < t.b) ?? terraces[terraces.length - 1];
  // crevasses across a terrace: s range, x range
  const pits = (d.pits ?? []).map(([s0, s1, x0, x1]) => [Math.min(s0, s1), Math.max(s0, s1), Math.min(x0, x1), Math.max(x0, x1)]);
  // (a crevasse reaching an edge cuts through that side's bank too)
  const inPit = (s, x) => {
    const c = Math.max(-W / 2, Math.min(W / 2, x));
    return pits.some(([s0, s1, x0, x1]) => s >= s0 && s <= s1 && c >= x0 && c <= x1);
  };
  // the terrace's top, without ramps or banks
  const surface = (s) => {
    const t = terraceAt(s);
    return t.top - TILT * (Math.min(s, t.b) - t.a);
  };
  // the kicker before the drop: rises evenly to its height at the lip
  const rampAt = (t, s, x) => (t.ramp > 0 && Math.abs(x) <= W / 2 && s > t.b - RAMP_LEN ? (t.ramp * (s - (t.b - RAMP_LEN))) / RAMP_LEN : 0);
  // the bank: d = how far out past the edge
  const bankOut = (x) => Math.abs(x) - W / 2;
  const bankWidth = (t, s) => (!t.walls ? 0 : t.taper ? BANK_W * Math.min(1, Math.max(0, (t.b - s) / 6)) : BANK_W);
  const bankAt = (t, s, x) => {
    const d = Math.min(bankOut(x), bankWidth(t, s));
    return d > 0 ? BANK_R - Math.sqrt(BANK_R * BANK_R - d * d) : 0;
  };
  const edgeOf = (t, s) => W / 2 + bankWidth(t, s);
  // the ground's height, ramps and banks included (holes ignored)
  const height = (s, x) => {
    const t = terraceAt(s);
    return surface(s) + rampAt(t, s, x) + bankAt(t, s, x);
  };
  const floor = (s, x) => {
    const t = terraceAt(s);
    return Math.abs(x) > edgeOf(t, s) + 1e-6 || inPit(s, x) ? -Infinity : height(s, x);
  };
  // how steep the bank is under x: sin of its angle, signed outward (0 off it)
  const bank = (s, x) => {
    const t = terraceAt(s);
    const d = Math.min(bankOut(x), bankWidth(t, s));
    return d > 0 ? (Math.sign(x) * d) / BANK_R : 0;
  };
  const boulders = (d.boulders ?? []).filter(([s]) => s <= L).map(([s, x]) => [s, x, height(s, x)]);
  const coins = (d.coins ?? []).filter(([s]) => s <= L).map(([s, x, dy = 0.15]) => [s, x, height(s, x) + dy]);
  const sections = terraces.map((t) => [t.a, t.b, t.surface]);

  return {
    id: d.id ?? "downhill",
    name: d.name ?? "Downhill Race",
    kind: "downhill",
    design: d,
    width: W,
    length: L,
    latScale: 1,
    frame: line.frame,
    place(s, x, y, f, out) {
      line.frame(s, f);
      // the hill's ground is level side to side: only the centre line bends
      _b.copy(f.t).setY(0).normalize();
      _a.crossVectors(_b, WORLD_UP);
      out.pos.set(f.p.x, 0, f.p.z).addScaledVector(_a, x);
      out.pos.y = y + 0.5;
      out.up.copy(WORLD_UP);
      out.fwd.copy(_b);
      return out;
    },
    floor,
    surface,
    height,
    bank,
    walled: (s) => terraceAt(s).walls, // banks here: the ball can't go over the side
    edgeOf: (s) => edgeOf(terraceAt(s), s),
    rampAt: (s) => rampAt(terraceAt(s), s, 0),
    sections,
    surfaceAt: surfaceIn(sections),
    fallOut: -9, // this far below the surface = fell off the hill
    terraces,
    pits,
    tilt: TILT,
    coins,
    boulders,
    target: Math.round(coins.length * (d.target ?? 0.4)),
    start: { speed: 9, min: 8, max: 20, accel: 0, ...d.start },
    steer: d.steer ?? 6,
    look: { sky: { sunPosition: [-0.6, 0.25, -1], turbidity: 4, rayleigh: 1.2 }, ...d.look },
  };
}

// A design -> a track (throws if it isn't a stage)
export function buildTrack(design) {
  const d = validStage(design);
  return d.kind === "tube" ? tubeRun(d) : downhill(d);
}

// Is it a stage design? Returns it, or throws saying what's wrong.
export function validStage(d) {
  const num = (v) => typeof v === "number" && Number.isFinite(v);
  const rows = (list, n) => list === undefined || (Array.isArray(list) && list.every((r) => Array.isArray(r) && r.length >= n && r.every(num)));
  const okSurface = (r) => r.surface == null || r.surface in SURFACES;
  if (!d || typeof d !== "object") throw new Error("not a stage");
  if (d.kind === "tube") {
    if (!Array.isArray(d.legs) || !d.legs.length || !d.legs.every((l) => num(l.turn ?? 0) && num(l.drop ?? 0) && okSurface(l))) throw new Error("a tube needs legs: [{ turn, drop }, ...]");
    if (!num(d.legLength) || d.legLength <= 0) throw new Error("a tube needs a legLength");
    if (!rows(d.holes, 4) || !rows(d.screws, 3) || !rows(d.spikes, 2) || !rows(d.coins, 2)) throw new Error("holes / screws / spikes / coins must be lists of numbers");
  } else if (d.kind === "downhill") {
    if (!Array.isArray(d.terraces) || !d.terraces.length || !d.terraces.every((t) => num(t.length) && t.length > 0 && num(t.drop) && num(t.ramp ?? 0) && okSurface(t))) throw new Error("a downhill needs terraces: [{ length, drop, ramp?, walls?, surface? }, ...]");
    if (!rows(d.pits, 4) || !rows(d.boulders, 2) || !rows(d.coins, 2)) throw new Error("pits / boulders / coins must be lists of numbers");
  } else throw new Error('kind must be "tube" or "downhill"');
  return d;
}

// Stage JSON as written to a file: one leg / terrace / feature per line
export function stageToJSON(d) {
  const lines = ["{"];
  const entries = Object.entries(d).filter(([k]) => k !== "id");
  entries.forEach(([k, v], i) => {
    const comma = i < entries.length - 1 ? "," : "";
    if (Array.isArray(v) && v.length) {
      lines.push(`  ${JSON.stringify(k)}: [`);
      v.forEach((item, j) => lines.push(`    ${JSON.stringify(item)}${j < v.length - 1 ? "," : ""}`));
      lines.push(`  ]${comma}`);
    } else lines.push(`  ${JSON.stringify(k)}: ${JSON.stringify(v)}${comma}`);
  });
  lines.push("}");
  return lines.join("\n") + "\n";
}

// ------------------------------------------------------------------ the stages

// The built-in stages. The level builder's stage mode adds "edited" (the one
// being made) and keeps it in localStorage, so gates can lead to it.
export const STAGE_DESIGNS = { tube: tubeDesign, downhill: downhillDesign };
export const SPECIALS = { tube: buildTrack(tubeDesign), downhill: buildTrack(downhillDesign) };
export const SPECIAL_LABELS = { tube: "Tube Run", downhill: "Downhill Race" };
const EDITED = "kula-stage-editor";
try {
  const saved = JSON.parse(globalThis.localStorage?.getItem(EDITED) ?? "null");
  if (saved?.design) setEditedStage(saved.design);
} catch {
  /* nothing saved, or it no longer builds */
}
// The stage made in the level builder, playable as "edited"
export function setEditedStage(design) {
  SPECIALS.edited = { ...buildTrack(design), id: "edited" };
  SPECIAL_LABELS.edited = design.name || "Edited stage";
  return SPECIALS.edited;
}
