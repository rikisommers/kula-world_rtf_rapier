// Inca stone blocks (issue #43): plain cubes reshaped so neighbouring blocks
// interlock like the fitted stone walls of Cusco. Ported from the Blender
// concept (GR_Inca_Morph in design/blender/kula_assets.blend).
//
// Every vertex is moved by one field sampled at its WORLD position, so two
// blocks sharing a face move it the same way: whatever shapes come out, they
// always fit. Each block's mesh is built once on the CPU (static, no per-frame
// cost); the fine hammer-dressed pecking is a bump in the fragment shader.
//   interlock: joints between two stone blocks shift sideways in steps
//            (smooth square waves), so they run in L-shapes instead of
//            straight grid lines. Only shared joints shift: a face with
//            nothing against it stays flat, so nothing looks warped.
//   round:   each block's edges roll over into a hairline joint
//   facets:  chiselled planes (the Voronoi distortion from cubes.blend),
//            real geometry, so they show on edges and silhouettes too
//   pecks (shader): hammer marks
// The ball still moves on the grid: faces move a few cm at most.
import * as THREE from "three";

// ------------------------------------------------------------------ settings
export const INCA = {
  jog: 0.2, // how far vertical joints step sideways (m)
  jogUp: 0.15, // how far horizontal joints step up and down (m)
  round: 0.02, // edge roll into the joint (m)
  facets: 1.4, // chiselled planes (geometry)
  facetSize: 0.35, // their size (m)
  pecks: 0.6, // hammer marks (shader)
  seed: 0,
  version: 0, // bumped when a setting changes: meshes rebuild
};

// ------------------------------------------------------------------ noise
// 3D gradient (Perlin) noise, about -1..1
const P = new Uint8Array(512);
{
  const p = [...Array(256).keys()];
  let s = 43;
  for (let i = 255; i > 0; i--) {
    s = (s * 16807) % 2147483647;
    const j = s % (i + 1);
    [p[i], p[j]] = [p[j], p[i]];
  }
  for (let i = 0; i < 512; i++) P[i] = p[i & 255];
}
const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
const grad = (h, x, y, z) => {
  const u = (h & 15) < 8 ? x : y;
  const v = (h & 15) < 4 ? y : (h & 15) === 12 || (h & 15) === 14 ? x : z;
  return ((h & 1) ? -u : u) + ((h & 2) ? -v : v);
};
export function perlin(x, y, z) {
  const X = Math.floor(x) & 255, Y = Math.floor(y) & 255, Z = Math.floor(z) & 255;
  x -= Math.floor(x); y -= Math.floor(y); z -= Math.floor(z);
  const u = fade(x), v = fade(y), w = fade(z);
  const A = P[X] + Y, AA = P[A] + Z, AB = P[A + 1] + Z, B = P[X + 1] + Y, BA = P[B] + Z, BB = P[B + 1] + Z;
  const l = (a, b, t) => a + t * (b - a);
  return l(
    l(l(grad(P[AA], x, y, z), grad(P[BA], x - 1, y, z), u), l(grad(P[AB], x, y - 1, z), grad(P[BB], x - 1, y - 1, z), u), v),
    l(l(grad(P[AA + 1], x, y, z - 1), grad(P[BA + 1], x - 1, y, z - 1), u), l(grad(P[AB + 1], x, y - 1, z - 1), grad(P[BB + 1], x - 1, y - 1, z - 1), u), v),
    w
  );
}
const smoothstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// ------------------------------------------------------------------ the field
// A joint-shaping term: steps between -1 and 1 twice per metre along `c`, at
// a place (and strength) that drift smoothly through the world. Continuous
// everywhere, so nothing jumps where blocks meet.
const TAU = Math.PI * 2;
const notchTerm = (c, wx, wy, wz, salt) => {
  const s = salt * 17.31 + INCA.seed * 3.7;
  const phase = 0.5 + 0.5 * perlin(wx * 0.9 + s, wy * 0.9 + 41, wz * 0.9);
  const amp = Math.max(-1, Math.min(1, perlin(wx * 0.8 + 11, wy * 0.8 + s, wz * 0.8 + 7) * 2.5));
  return amp * Math.tanh(4 * Math.sin(TAU * (c - phase)));
};
// Voronoi in 3D: second-nearest distance, chebychev (square cells), like
// cubes.blend's Voronoi.003. Hash per cell from integer coordinates.
const hash3 = (x, y, z, k) => {
  let h = (x * 374761393 + y * 668265263 + z * 2147483647 + k * 1274126177 + INCA.seed * 97) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
const voronoiF2 = (x, y, z) => {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  let f1 = 9, f2 = 9;
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) {
    const cx = ix + a, cy = iy + b, cz = iz + c;
    const d = Math.max(
      Math.abs(cx + hash3(cx, cy, cz, 1) - x),
      Math.abs(cy + hash3(cx, cy, cz, 2) - y),
      Math.abs(cz + hash3(cx, cy, cz, 3) - z)
    );
    if (d < f1) { f2 = f1; f1 = d; } else if (d < f2) f2 = d;
  }
  return f2;
};
// The facet relief, one copy per axis (moves faces across that axis). Only
// faces across the axis need it, so it fades in over the last 6 cm toward
// them (`a` = |local coordinate| on that axis) and is skipped elsewhere.
const facets = (wx, wy, wz, salt, a) => {
  if (a < 0.44) return 0;
  const k = 1 / INCA.facetSize, o = salt * 31.7;
  return smoothstep(0.44, 0.5, a) * (voronoiF2(wx * k + o, wy * k + o * 0.7, wz * k + o * 1.3) - 0.48) * 0.5 * INCA.facets / 9;
};

// Displaced position of local point l on the block centred at c (both
// Vector3). gate(axis, l) = how much the interlock may shift that axis here
// (0..1, from which neighbours are stone; see gateOf).
function displace(l, c, out, round, gate) {
  const wx = c.x + l.x, wy = c.y + l.y, wz = c.z + l.z;
  const ax = Math.abs(l.x), ay = Math.abs(l.y), az = Math.abs(l.z);
  // round: distance to the nearest edge of this face, rolled over into the joint
  const med = ax + ay + az - Math.max(ax, ay, az) - Math.min(ax, ay, az);
  const R = round;
  const t = R > 0 ? Math.min(1, Math.max(0, (0.5 - med) / R)) : 1;
  const inset = R * (1 - Math.sqrt(1 - (1 - t) * (1 - t)));
  // inward along the face normal, or the corner's diagonal (from position
  // only, so the faces meeting at an edge agree)
  let dx = ax > 0.4999 ? Math.sign(l.x) : 0, dy = ay > 0.4999 ? Math.sign(l.y) : 0, dz = az > 0.4999 ? Math.sign(l.z) : 0;
  const dl = Math.hypot(dx, dy, dz) || 1;
  // interlock: each axis shifts near the joints across it, where they're shared
  const fx = INCA.jog * gate(0, l) * smoothstep(0.12, 0.5, ax) * 0.5 * (notchTerm(wy, wx, wy, wz, 1) + notchTerm(wz, wx, wy, wz, 2));
  const fy = INCA.jogUp * gate(1, l) * smoothstep(0.12, 0.5, ay) * 0.5 * (notchTerm(wx, wx, wy, wz, 3) + notchTerm(wz, wx, wy, wz, 4));
  const fz = INCA.jog * gate(2, l) * smoothstep(0.12, 0.5, az) * 0.5 * (notchTerm(wx, wx, wy, wz, 5) + notchTerm(wy, wx, wy, wz, 6));
  out.set(
    l.x - (inset * dx) / dl + fx + facets(wx, wy, wz, 1, ax),
    l.y - (inset * dy) / dl + fy + facets(wx, wy, wz, 2, ay),
    l.z - (inset * dz) / dl + fz + facets(wx, wy, wz, 3, az)
  );
  return t; // 0 at the joint, 1 on the face: darkens the joint
}

// ------------------------------------------------------------------ meshes
// Grid lines across a face: closer together at the edges, where the round is
const STEPS = (() => {
  const inner = 14;
  const a = [-0.5, -0.495, -0.485, -0.47];
  for (let i = 0; i <= inner; i++) a.push(-0.44 + (0.88 * i) / inner);
  a.push(0.47, 0.485, 0.495, 0.5);
  return a;
})();
const FACES = [
  [[1, 0, 0], [0, 0, -1], [0, 1, 0]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]],
  [[0, 1, 0], [1, 0, 0], [0, 0, -1]], [[0, -1, 0], [1, 0, 0], [0, 0, 1]],
  [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [-1, 0, 0], [0, 1, 0]],
];

const cache = new Map();
const _l = new THREE.Vector3(), _o = new THREE.Vector3(), _c = new THREE.Vector3();
// The level's blocks by cell ("x,y,z" -> material code)
const cellsOf = new WeakMap();
const cells = (blocks) => {
  if (!cellsOf.has(blocks)) cellsOf.set(blocks, new Map(blocks.map((b) => [`${b[0]},${b[1]},${b[2]}`, b[4]])));
  return cellsOf.get(blocks);
};
const k3 = (x, y, z) => `${x},${y},${z}`;
const enclosed = (map, x, y, z) => FACES.every(([n]) => map.has(k3(x + n[0], y + n[1], z + n[2])));

// The interlock gate for the block at c. Along an axis, the joint plane on
// one side of the block (between this cell and the next) shifts where both
// cells are stone; not where stone meets air (open faces and their edges and
// corners stay straight) or another kind of block (it would open a gap).
// Near the edge of its column a vertex blends to the value shared by all the
// columns meeting there: it shifts if one is a stone pair and none is stone
// against something else.
// Every block works that out the same way at the same point, so neighbours
// still meet exactly.
const AX = [[0, 1, 2], [1, 0, 2], [2, 0, 1]]; // axis, then the two across it
function gateOf(map, c) {
  const isI = (p) => map.get(k3(p[0], p[1], p[2])) === "I";
  const table = new Int8Array(54).fill(9); // axis, side, du, dv -> 1 / 0 / -1
  const pair = (axis, side, du, dv) => {
    const key = ((axis * 2 + (side > 0 ? 1 : 0)) * 3 + du + 1) * 3 + dv + 1;
    if (table[key] === 9) {
      const [a, u, v] = AX[axis];
      const p = [c[0], c[1], c[2]];
      p[u] += du; p[v] += dv;
      const q = [...p];
      q[a] += side;
      const a1 = isI(p), a2 = isI(q), s1 = map.has(k3(p[0], p[1], p[2])), s2 = map.has(k3(q[0], q[1], q[2]));
      // stone pair: shift / stone against anything else (an open face or
      // another kind of block): hold still / no stone: no say
      table[key] = a1 && a2 ? 1 : a1 || a2 ? -1 : 0;
    }
    return table[key];
  };
  const comb2 = (a, b) => (a < 0 || b < 0 ? 0 : Math.max(a, b));
  const comb4 = (a, b, c, d) => (a < 0 || b < 0 || c < 0 || d < 0 ? 0 : Math.max(a, b, c, d));
  const L = [0, 0, 0];
  return (axis, l) => {
    L[0] = l.x; L[1] = l.y; L[2] = l.z;
    const [a, u, v] = AX[axis];
    const side = Math.sign(L[a]);
    if (!side) return 0;
    const su = Math.sign(L[u]) || 1, sv = Math.sign(L[v]) || 1;
    const bu = smoothstep(0.3, 0.5, Math.abs(L[u])), bv = smoothstep(0.3, 0.5, Math.abs(L[v]));
    const p0 = pair(axis, side, 0, 0), pu = pair(axis, side, su, 0), pv = pair(axis, side, 0, sv);
    const g0 = Math.max(0, p0);
    const gu = comb2(p0, pu);
    const gv = comb2(p0, pv);
    const guv = comb4(p0, pu, pv, pair(axis, side, su, sv));
    return g0 * (1 - bu) * (1 - bv) + gu * bu * (1 - bv) + gv * (1 - bu) * bv + guv * bu * bv;
  };
}

// The block at grid cell [x, y, z]: its own mesh (shapes depend on where it
// is). `blocks` = the level's blocks, to know which faces are against others.
//   open face (nothing next to it): the dressed stone surface
//   face against a block: a dark joint face, bent by the same field but not
//     rounded, so it fills the joint behind the rounded edges exactly (seen
//     as a hairline). Two Inca blocks share it, so only one builds it.
//   a block with no open face builds nothing
export function incaGeometry([x, y, z], blocks = []) {
  const map = cells(blocks);
  const open = FACES.map(([n]) => !map.has(k3(x + n[0], y + n[1], z + n[2])));
  const anyOpen = open.some(Boolean);
  const build = FACES.map(([n], f) => {
    if (open[f]) return "stone";
    if (!anyOpen) return null;
    const nx = x + n[0], ny = y + n[1], nz = z + n[2];
    const shared = map.get(k3(nx, ny, nz)) === "I" && !enclosed(map, nx, ny, nz);
    return !shared || n[0] + n[1] + n[2] > 0 ? "joint" : null;
  });
  const key = `${x},${y},${z}:${blocks.length}:${build.map((b) => (b ? b[0] : "-")).join("")}:${INCA.version}`;
  if (cache.has(key)) return cache.get(key);
  _c.set(x, y, z);
  const gate = gateOf(map, [x, y, z]);
  const pos = [], ao = [], idx = [];
  const grid = (nn, uu, vv, joint) => {
    const S = STEPS; // joint faces too: their edges must follow the stone's exactly
    const n = S.length, base = pos.length / 3;
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        _l.set(
          nn[0] * 0.5 + uu[0] * S[i] + vv[0] * S[j],
          nn[1] * 0.5 + uu[1] * S[i] + vv[1] * S[j],
          nn[2] * 0.5 + uu[2] * S[i] + vv[2] * S[j]
        );
        const t = displace(_l, _c, _o, joint ? 0 : INCA.round, gate);
        pos.push(_o.x, _o.y, _o.z);
        ao.push(joint ? 0.12 : 0.55 + 0.45 * Math.sqrt(t));
      }
    }
    for (let j = 0; j < n - 1; j++) {
      for (let i = 0; i < n - 1; i++) {
        const a = base + j * n + i, b = a + 1, c = a + n, d = c + 1;
        idx.push(a, b, d, a, d, c);
      }
    }
  };
  FACES.forEach(([nn, uu, vv], f) => build[f] && grid(nn, uu, vv, build[f] === "joint"));
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("ao", new THREE.Float32BufferAttribute(ao, 1));
  g.setIndex(idx);
  g.computeVertexNormals(); // per face: sharp at the cube's own edges, as in Blender
  g.computeBoundingSphere();
  cache.set(key, g);
  return g;
}
export const clearIncaCache = () => {
  cache.forEach((g) => g.dispose());
  cache.clear();
};

// ------------------------------------------------------------------ material
// Weathered andesite: one tone per stone, mottled, darker down in the joints,
// with hammer pecks as a world-space bump.
const NOISE_GLSL = /* glsl */ `
  vec3 incaHash3(vec3 p) {
    p = vec3(dot(p, vec3(127.1, 311.7, 74.7)), dot(p, vec3(269.5, 183.3, 246.1)), dot(p, vec3(113.5, 271.9, 124.6)));
    return fract(sin(p) * 43758.5453123);
  }
  float incaValue(vec3 p) {
    vec3 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float n000 = incaHash3(i).x, n100 = incaHash3(i + vec3(1,0,0)).x, n010 = incaHash3(i + vec3(0,1,0)).x, n110 = incaHash3(i + vec3(1,1,0)).x;
    float n001 = incaHash3(i + vec3(0,0,1)).x, n101 = incaHash3(i + vec3(1,0,1)).x, n011 = incaHash3(i + vec3(0,1,1)).x, n111 = incaHash3(i + vec3(1,1,1)).x;
    return mix(mix(mix(n000, n100, f.x), mix(n010, n110, f.x), f.y), mix(mix(n001, n101, f.x), mix(n011, n111, f.x), f.y), f.z);
  }
  // Voronoi: x = F1 (euclidean), y = F2 (chebychev)
  vec2 incaVoronoi(vec3 p) {
    vec3 i = floor(p), f = fract(p);
    float f1 = 8.0, c1 = 8.0, c2 = 8.0;
    for (int z = -1; z <= 1; z++) for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
      vec3 o = vec3(x, y, z);
      vec3 d = o + incaHash3(i + o) - f;
      f1 = min(f1, length(d));
      float c = max(abs(d.x), max(abs(d.y), abs(d.z)));
      if (c < c1) { c2 = c1; c1 = c; } else if (c < c2) { c2 = c; }
    }
    return vec2(f1, c2);
  }
`;

export const incaUniforms = { uPecks: { value: INCA.pecks } };

export const incaMaterial = new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.88, metalness: 0, side: THREE.DoubleSide }); // joint faces are seen from both sides
incaMaterial.onBeforeCompile = (shader) => {
  Object.assign(shader.uniforms, incaUniforms);
  shader.vertexShader = shader.vertexShader
    .replace(
      "#include <common>",
      `#include <common>
      attribute float ao;
      varying float vAo;
      varying vec3 vIncaWorld;
      varying float vTone;`
    )
    .replace(
      "#include <worldpos_vertex>",
      `#include <worldpos_vertex>
      vAo = ao;
      vIncaWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
      vec3 incaCell = floor(modelMatrix[3].xyz + 0.5);
      vTone = fract(sin(dot(incaCell, vec3(12.9898, 78.233, 37.719))) * 43758.5453);`
    );
  shader.fragmentShader = shader.fragmentShader
    .replace(
      "#include <common>",
      `#include <common>
      uniform float uPecks;
      varying float vAo;
      varying vec3 vIncaWorld;
      varying float vTone;
      ${NOISE_GLSL}
      float incaHeight(vec3 w) {
        vec2 a = incaVoronoi(w * 12.6);            // hammer pecks, ~8 cm
        return (a.x - 0.35) * 0.28 * uPecks / 9.0; // (the facets are geometry)
      }`
    )
    .replace(
      "#include <color_fragment>",
      `#include <color_fragment>
      {
        float m = incaValue(vIncaWorld * 3.0) * 0.6 + incaValue(vIncaWorld * 11.0) * 0.25 + incaValue(vIncaWorld * 60.0) * 0.15;
        float f = clamp(0.3 + vTone * 0.4 + (m - 0.5) * 0.45, 0.0, 1.0);
        vec3 stone = mix(vec3(0.13, 0.118, 0.1), vec3(0.42, 0.38, 0.32), f);
        stone *= 0.97 + 0.06 * (vTone - 0.5) * vec3(1.2, 1.0, 0.7); // warmer and cooler stones
        diffuseColor.rgb = stone * vAo;
      }`
    )
    .replace(
      "#include <normal_fragment_maps>",
      `#include <normal_fragment_maps>
      {
        // bump from the world-space height (surface gradient, view space)
        vec3 pos = -vViewPosition;
        vec3 dpdx = dFdx(pos), dpdy = dFdy(pos);
        float h = incaHeight(vIncaWorld);
        float dhx = dFdx(h), dhy = dFdy(h);
        vec3 r1 = cross(dpdy, normal), r2 = cross(normal, dpdx);
        float det = dot(dpdx, r1);
        vec3 g = sign(det) * (dhx * r1 + dhy * r2);
        normal = normalize(abs(det) * normal - g * 4.0);
      }`
    );
};
