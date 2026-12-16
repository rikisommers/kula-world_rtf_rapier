// Inca stone blocks (issue #43): dressed stone cubes with rounded edges and
// corners and chiselled Voronoi facets (the Voronoi distortion from
// cubes.blend). Each block's mesh is built once on the CPU (no per-frame
// cost). The facets are sampled at WORLD position, so faces two blocks share
// agree; the fine hammer pecking is a bump in the fragment shader.
// The ball still moves on the grid: faces move a few cm at most.
import * as THREE from "three";

// ------------------------------------------------------------------ settings
export const INCA = {
  round: 0.07, // radius of the rounded edges and corners (m)
  facets: 1.4, // chiselled planes (geometry)
  facetSize: 0.35, // their size (m)
  edgeFade: 0.15, // the facets fade out over this band before each edge (m)
  pecks: 0.6, // hammer marks (shader)
  seed: 0,
  version: 0, // bumped when a setting changes: meshes rebuild
};

const smoothstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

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
// The facet relief, one copy per axis (moves the faces across that axis,
// faded in over the rounded edge by displace(); skipped deep inside)
const facets = (wx, wy, wz, salt, a) => {
  if (a < 0.3) return 0;
  const k = 1 / INCA.facetSize, o = salt * 31.7;
  return (voronoiF2(wx * k + o, wy * k + o * 0.7, wz * k + o * 1.3) - 0.48) * 0.5 * INCA.facets / 9;
};

// The stone surface point for point l on the block's cube (centred at c):
// pulled onto a rounded box (radius R), then moved by the facets. The facets
// fade out over INCA.edgeFade before the rounded edges, so every edge and
// corner is the plain rounded box and neighbouring blocks meet cleanly. Returns
// how far from a rounded edge it is (0 in the joint, 1 on the flat).
const _q = [0, 0, 0];
function displace(l, c, out, R) {
  const wx = c.x + l.x, wy = c.y + l.y, wz = c.z + l.z;
  const ax = Math.abs(l.x), ay = Math.abs(l.y), az = Math.abs(l.z);
  const m = 0.5 - R;
  _q[0] = Math.max(-m, Math.min(m, l.x)); _q[1] = Math.max(-m, Math.min(m, l.y)); _q[2] = Math.max(-m, Math.min(m, l.z));
  const dx = l.x - _q[0], dy = l.y - _q[1], dz = l.z - _q[2];
  const d = Math.hypot(dx, dy, dz) || 1;
  const k = R > 0 ? R / d : 0;
  // 1 on a face's flat middle, 0 from edgeFade before its rounded edge
  const e0 = 0.5 - R - INCA.edgeFade, e1 = 0.5 - R;
  const fade = (p, q) => 1 - smoothstep(e0, e1, Math.max(p, q));
  out.set(
    _q[0] + dx * k + facets(wx, wy, wz, 1, ax) * smoothstep(0.5 - R, 0.5, ax) * fade(ay, az),
    _q[1] + dy * k + facets(wx, wy, wz, 2, ay) * smoothstep(0.5 - R, 0.5, ay) * fade(ax, az),
    _q[2] + dz * k + facets(wx, wy, wz, 3, az) * smoothstep(0.5 - R, 0.5, az) * fade(ax, ay)
  );
  const med = ax + ay + az - Math.max(ax, ay, az) - Math.min(ax, ay, az);
  return R > 0 ? Math.min(1, Math.max(0, (0.5 - med) / R)) : 1;
}

// ------------------------------------------------------------------ meshes
// Grid lines across a face: closer together at the edges, where the round is
const stepsFor = (R) => {
  const band = Math.max(R, 0.02) * 1.15, inner = 10, edge = 5;
  const a = [];
  for (let i = 0; i < edge; i++) a.push(-0.5 + band * (1 - Math.cos((Math.PI / 2) * (i / edge))));
  for (let i = 0; i <= inner; i++) a.push(-0.5 + band + ((1 - 2 * band) * i) / inner);
  for (let i = edge - 1; i >= 0; i--) a.push(-a[i]);
  return a;
};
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

// The block at grid cell [x, y, z]: its own mesh (the facets depend on where
// it is). `blocks` = the level's blocks: a block with nothing open around it
// builds nothing. Faces against another block are built too: their rounded
// edges make the lower half of the groove between the two stones.
export function incaGeometry([x, y, z], blocks = []) {
  const map = cells(blocks);
  const open = FACES.map(([n]) => !map.has(k3(x + n[0], y + n[1], z + n[2])));
  const anyOpen = open.some(Boolean);
  const key = `${x},${y},${z}:${anyOpen}:${INCA.version}`;
  if (cache.has(key)) return cache.get(key);
  _c.set(x, y, z);
  const STEPS = stepsFor(INCA.round);
  const pos = [], ao = [], idx = [];
  const grid = (nn, uu, vv) => {
    const S = STEPS; // faces that meet share their edge points exactly
    const n = S.length, base = pos.length / 3;
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        _l.set(
          nn[0] * 0.5 + uu[0] * S[i] + vv[0] * S[j],
          nn[1] * 0.5 + uu[1] * S[i] + vv[1] * S[j],
          nn[2] * 0.5 + uu[2] * S[i] + vv[2] * S[j]
        );
        const t = displace(_l, _c, _o, INCA.round);
        pos.push(_o.x, _o.y, _o.z);
        ao.push(0.6 + 0.4 * Math.sqrt(t)); // a little darker down in the groove
      }
    }
    for (let j = 0; j < n - 1; j++) {
      for (let i = 0; i < n - 1; i++) {
        const a = base + j * n + i, b = a + 1, c = a + n, d = c + 1;
        idx.push(a, b, d, a, d, c);
      }
    }
  };
  if (anyOpen) FACES.forEach(([nn, uu, vv]) => grid(nn, uu, vv));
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

export const incaMaterial = new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.88, metalness: 0, });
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
