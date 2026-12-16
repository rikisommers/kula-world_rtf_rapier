// Special stages (issue #42): runs you reach through a gate block in a normal
// level. Gravity keeps you rolling forward: you can steer left and right and
// jump, but you can't stop. Reach the end and you go back to the gate.
//
// A track is a centre line the ball rides along. The ball's place on it is
//   s  distance along the track (metres)
//   x  sideways: an angle round the tube (radians), or metres across a slope
//   y  height above the track's surface (metres); the surface itself is at
//      floor(s, x), -Infinity over a hole
// and place(s, x, y) turns that into a world position with the ball's up and
// forward. Coins, obstacles and holes all use the same (s, x, y).
import * as THREE from "three";

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const WORLD_UP = new THREE.Vector3(0, 1, 0);

// Deterministic 0..1 noise from an integer, so tracks build the same each time
const hash = (n) => {
  let h = Math.imul(n | 0, 2654435761) ^ 0x9e3779b9;
  h = Math.imul(h ^ (h >>> 15), 2246822507);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967295;
};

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
function tubeRun() {
  const R = 3; // tube radius
  // the centre line: a long descending ride with sweeping bends
  const pts = [];
  let p = new THREE.Vector3(0, 0, 0);
  let heading = 0; // radians about world up, 0 = -z
  for (let i = 0; i < 26; i++) {
    pts.push(p.clone());
    const bend = i < 2 ? 0 : Math.sin(i * 0.9) * 0.55 + (hash(i) - 0.5) * 0.5;
    heading += bend;
    const drop = i < 2 ? 0 : 3 + hash(i + 50) * 5; // keep going downhill
    p = p.clone().add(new THREE.Vector3(-Math.sin(heading) * 24, -drop, -Math.cos(heading) * 24));
  }
  // corkscrews: the tube turns a full circle round you over these stretches
  const screws = [[170, 230, 1], [380, 450, -1]];
  const twist = (s) =>
    screws.reduce((w, [a, b, dir]) => w + dir * Math.PI * 2 * THREE.MathUtils.smootherstep(s, a, b), 0);
  const line = sampleLine(pts, 0.5, twist);
  const L = line.length;

  // holes in the floor: s range, angle range
  const holes = [
    [70, 82, -0.9, 0.9],
    [130, 140, -0.6, 2.2],
    [150, 160, -2.2, 0.6],
    [260, 272, -1.3, 1.3],
    [300, 306, -Math.PI, Math.PI], // all the way round: jump it
    [330, 345, 0.3, 2.6],
    [345, 360, -2.6, -0.3],
    [480, 492, -1.6, 1.6],
    [520, 527, -Math.PI, Math.PI],
  ].filter(([a]) => a < L - 30);
  const wrap = (x) => THREE.MathUtils.euclideanModulo(x + Math.PI, Math.PI * 2) - Math.PI;
  const inHole = (s, x) => {
    const a = wrap(x);
    return holes.some(([s0, s1, a0, a1]) => s >= s0 && s <= s1 && a >= a0 && a <= a1);
  };

  // coins: lines along the floor, rings round the wall, arcs over holes
  const coins = [];
  const line_ = (s0, s1, x, every = 3) => { for (let s = s0; s <= s1; s += every) coins.push([s, x, 0.15]); };
  line_(15, 45, 0);
  line_(50, 66, 0.7);
  holes.forEach(([s0, s1, a0, a1]) => {
    if (a1 - a0 > 6) { // full ring: an arc of coins over it
      for (let k = 0; k <= 4; k++) coins.push([s0 - 3 + ((s1 - s0 + 6) * k) / 4, 0, 0.15 + Math.sin((Math.PI * k) / 4) * 1.4]);
    } else { // ride round it: coins on the wall beside it
      const side = a1 < 0.2 ? a1 + 0.6 : a0 > -0.2 ? a0 - 0.6 : a1 + 0.6;
      for (let s = s0; s <= s1; s += 3) coins.push([s, side, 0.15]);
    }
  });
  for (let s = 95; s < 125; s += 4) coins.push([s, Math.sin(s * 0.2) * 1.4, 0.15]); // slalom
  screws.forEach(([a, b]) => { for (let s = a + 4; s < b; s += 4) coins.push([s, 0, 0.15]); });
  for (let s = 400; s < L - 40; s += 9) coins.push([s, (hash(s) - 0.5) * 2.4, 0.15]);
  const clear = coins.filter(([s, x]) => !inHole(s, x) && s < L - 12);

  // spikes: steer round them (or jump them)
  const spikes = [];
  for (let s = 36; s < L - 30; s += 23) {
    const x = (hash(s * 7) - 0.5) * 2.2;
    if (!inHole(s, x) && !holes.some(([s0, s1]) => s > s0 - 8 && s < s1 + 8)) spikes.push([s, x]);
  }

  return {
    id: "tube",
    name: "Tube Run",
    kind: "tube",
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
    coins: clear,
    spikes,
    target: Math.round(clear.length * 0.5),
    start: { speed: 12, min: 10, max: 20, accel: 0.12 },
    steer: 7, // metres a second across the wall
    look: { floorA: "#e8641e", floorB: "#f6dcb4", sky: { sunPosition: [0.2, 0.08, -1], turbidity: 8, rayleigh: 3 } },
  };
}

// ------------------------------------------------------------------ downhill
// A terraced hillside (stepped like Andean farm terraces): each terrace tilts
// gently downhill, then drops to the next. Roll off the edges, jump the
// crevasses, steer round boulders, and don't go over the side.
function downhill() {
  const W = 9; // terrace width
  const TILT = 0.07; // drop per metre along a terrace
  // terraces: [length, drop at its end]
  const terraces = [];
  let s = 0;
  for (let i = 0; s < 640; i++) {
    const len = i === 0 ? 30 : 16 + Math.round(hash(i * 3) * 14);
    const drop = 2 + hash(i * 5 + 1) * 2.5;
    terraces.push({ a: s, b: s + len, drop });
    s += len;
  }
  let top = 0;
  terraces.forEach((t) => {
    t.top = top;
    top -= TILT * (t.b - t.a) + t.drop;
  });
  const L = s;
  // the hillside winds a little as it goes down
  const pts = [];
  for (let k = 0; k <= Math.ceil(L / 20); k++) pts.push(new THREE.Vector3(Math.sin(k * 0.35) * 14, 0, -k * 20));
  const line = sampleLine(pts, 0.5);

  const terraceAt = (s) => terraces.find((t) => s >= t.a && s < t.b) ?? terraces[terraces.length - 1];
  // crevasses across a terrace: s range, x range. Never in the landing zone
  // after a drop (at top speed a 4.5 m drop carries you ~13 m), so there's
  // always ground to jump from.
  const LANDING = 16;
  const pits = [];
  terraces.forEach((t, i) => {
    if (i < 2 || t.b - t.a < LANDING + 8 || i % 2) return;
    const m = Math.max((t.a + t.b) / 2, t.a + LANDING + 2);
    const half = hash(i * 11) < 0.5;
    pits.push(half ? [m - 2, m + 2, hash(i) < 0.5 ? -W / 2 : -0.5, hash(i) < 0.5 ? 0.5 : W / 2] : [m - 1.5, m + 1.5, -W / 2, W / 2]);
  });
  const inPit = (s, x) => pits.some(([s0, s1, x0, x1]) => s >= s0 && s <= s1 && x >= x0 && x <= x1);
  const surface = (s) => {
    const t = terraceAt(s);
    return t.top - TILT * (Math.min(s, t.b) - t.a);
  };
  const floor = (s, x) => (Math.abs(x) > W / 2 || inPit(s, x) ? -Infinity : surface(s));

  // boulders in the way, never where you land off a drop (you can't see them)
  const boulders = [];
  terraces.forEach((t, i) => {
    if (i === 0) return;
    for (let k = 0; k < 2; k++) {
      if (t.b - t.a < 18) return;
      const s = t.a + 12 + hash(i * 13 + k) * (t.b - t.a - 15);
      const x = (hash(i * 17 + k) - 0.5) * (W - 2);
      if (!inPit(s, x) && !pits.some(([s0, s1]) => Math.abs(s - (s0 + s1) / 2) < 5)) boulders.push([s, x, surface(s)]);
    }
  });

  // coins: lanes down each terrace and an arc off every drop
  const coins = [];
  terraces.forEach((t, i) => {
    const lane = ((i % 3) - 1) * 2.5;
    for (let s = t.a + 3; s < t.b - 3; s += 3) coins.push([s, lane, surface(s) + 0.15]);
    if (t.b < L - 10) for (let k = 1; k <= 3; k++) coins.push([t.b + k * 2, lane, surface(t.b) + 0.5 - k * 0.3 * t.drop]);
  });
  pits.forEach(([s0, s1, x0, x1]) => {
    const x = (x0 + x1) / 2;
    for (let k = 0; k <= 2; k++) coins.push([s0 - 1 + ((s1 - s0 + 2) * k) / 2, x, surface(s0) + 0.3 + Math.sin((Math.PI * k) / 2) * 1.2]);
  });
  const clear = coins.filter(([s, x, y]) => s < L - 8 && !boulders.some(([bs, bx]) => Math.hypot(bs - s, bx - x) < 2) && (y > surface(s) + 0.3 || !inPit(s, x)));

  return {
    id: "downhill",
    name: "Downhill Race",
    kind: "downhill",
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
    fallOut: -9, // this far below the surface = fell off the hill
    terraces,
    pits,
    tilt: TILT,
    coins: clear,
    boulders,
    target: Math.round(clear.length * 0.4),
    start: { speed: 9, min: 8, max: 20, accel: 0 },
    steer: 6,
    look: { sky: { sunPosition: [-0.6, 0.25, -1], turbidity: 4, rayleigh: 1.2 } },
  };
}

export const SPECIALS = { tube: tubeRun(), downhill: downhill() };
export const SPECIAL_LABELS = { tube: "Tube Run", downhill: "Downhill Race" };
