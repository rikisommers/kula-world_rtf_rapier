import * as THREE from "three";
import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { useGLTF } from "@react-three/drei";
import { useControls } from "leva";

// Long grass + flowers on every exposed face of the level's long-grass blocks.
// One tiny clump (9 triangles) and one flower (12 triangles) from grass.glb are
// drawn as two InstancedMeshes: two draw calls for the whole level, however
// many blocks. The wind happens in the vertex shader, so nothing is updated
// on the CPU per frame except one uniform. The ball doesn't part the grass:
// it sinks into it and gets a bit lost.

export const LONG_GRASS = "h"; // material code
const BLADES_PER_FACE = 420;
const FLOWERS_PER_FACE = 7;
const BLADE_HEIGHT = [0.2, 0.35]; // min, max (ball radius is 0.5)
const FLOWER_HEIGHT = [0.35, 0.5];
const BLADE_WIDTH = 0.5; // scale across the blade (1 = as modelled)
const FLOWER_SIZE = 0.4;
// Round over the edges: within this distance of an edge whose other face is
// also grassy, blades lean outward (up to 45° at the edge), so the grass on the
// two faces meets and wraps the corner instead of leaving a bald strip.
const EDGE_BAND = 0.18;

const GRASS_TINTS = ["#ffffff", "#e8f5c8", "#c9e0a0", "#f2efb0"].map((c) => new THREE.Color(c));
const STALK_COLOR = new THREE.Color("#8fd45a"); // flower stalks: lighter than the blades
const FLOWER_TINTS = ["#ffffff", "#ffd84a", "#7fb2ff", "#ff9fc8", "#ffffff"].map((c) => new THREE.Color(c));

const FACES = [
  [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1],
].map((n) => new THREE.Vector3(...n));

// Small seeded random so a block's grass looks the same on every load
const rng = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

// Bend the instances in world space: wind sways the upper part, and blades
// The root (height 0) never moves.
const addWind = (material, uniforms) => {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = `
      uniform float uTime;
      uniform float uWindStrength;
      uniform float uGust;
      uniform vec2 uWindDir;
      ${shader.vertexShader}
    `.replace(
      "#include <project_vertex>",
      /* glsl */ `
      vec4 mvPosition = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        mvPosition = instanceMatrix * mvPosition;
      #endif
      vec4 wpos = modelMatrix * mvPosition;
      float h = clamp(position.y, 0.0, 1.0);
      h *= h;
      // waves travel along the wind; gusts are a slow swell on top that
      // pushes everything further downwind
      float along = dot(wpos.xz, uWindDir);
      float sway = sin(uTime * 1.8 - along * 0.7 + wpos.x * 0.2) * 0.07
                 + sin(uTime * 3.1 + wpos.x * 2.3 - wpos.z * 1.7) * 0.02;
      float gust = max(0.0, sin(uTime * 0.6 - along * 0.25)) * uGust * 0.12;
      vec2 side = vec2(-uWindDir.y, uWindDir.x);
      wpos.xz += (uWindDir * (sway + gust) + side * sway * 0.3) * uWindStrength * h;
      mvPosition = viewMatrix * wpos;
      gl_Position = projectionMatrix * mvPosition;
      `
    );
  };
};

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _spin = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _dir = new THREE.Vector3();

// positions: the level's blocks (grass on the exposed faces of long-grass
// ones). Or, for a special stage (#42): faces, a ready list of { x, y, z, n,
// open, seed } in the stage's own grid, and bend(p, dir), which turns a point
// and a direction in that grid into world space in place (the track curves).
export default function LongGrass({ positions, faces: givenFaces, bend }) {
  // Level controls: size scales blade height and width, density the number of
  // blades per face (1 = the defaults above). Flowers keep their size.
  const { size, width, density } = useControls("long grass", {
    size: { value: 1, min: 0.3, max: 2.5, step: 0.05 },
    width: { value: 1, min: 0.3, max: 3, step: 0.05 }, // blade width, on top of size
    density: { value: 1, min: 0.1, max: 2.5, step: 0.05 },
  });
  const bladesPerFace = Math.max(1, Math.round(BLADES_PER_FACE * density));

  const { nodes } = useGLTF("./grass.glb");
  // The flower model's stalk is the same dark green as the blades: repaint
  // its stalk vertices (green-dominant) lighter, on a copy of the geometry.
  const flowerGeometry = useMemo(() => {
    const geo = nodes.Flower.geometry.clone();
    const col = geo.attributes.color;
    for (let i = 0; i < col.count; i++) {
      const r = col.getX(i), g = col.getY(i), b = col.getZ(i);
      if (g > r * 1.5 && g > b * 1.5) col.setXYZ(i, STALK_COLOR.r, STALK_COLOR.g, STALK_COLOR.b);
    }
    return geo;
  }, [nodes]);
  const blades = useRef();
  const flowers = useRef();
  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uWindStrength: { value: 1 },
      uGust: { value: 0 },
      uWindDir: { value: new THREE.Vector2(1, 0) },
    }),
    []
  );
  // Wind: strength scales the sway, speed how fast it moves, gusts adds slow
  // swells that lean the grass downwind, direction is a compass angle.
  const wind = useControls("wind", {
    strength: { value: 1, min: 0, max: 4, step: 0.05 },
    speed: { value: 1, min: 0, max: 4, step: 0.05 },
    gusts: { value: 0.5, min: 0, max: 3, step: 0.05 },
    direction: { value: 0, min: 0, max: 360, step: 1 },
  });
  uniforms.uWindStrength.value = wind.strength;
  uniforms.uGust.value = wind.gusts;
  uniforms.uWindDir.value.set(Math.cos((wind.direction * Math.PI) / 180), Math.sin((wind.direction * Math.PI) / 180));

  const materials = useMemo(() => {
    const make = () => {
      const m = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.85 });
      addWind(m, uniforms);
      return m;
    };
    return { blade: make(), flower: make() };
  }, [uniforms]);

  // Exposed faces of every long-grass block
  const faces = useMemo(() => {
    if (givenFaces) return givenFaces;
    const occupied = new Set(positions.map(([x, y, z]) => `${x},${y},${z}`));
    const list = [];
    positions.forEach(([x, y, z, , material]) => {
      if (material !== LONG_GRASS) return;
      const open = FACES.filter((n) => !occupied.has(`${x + n.x},${y + n.y},${z + n.z}`));
      FACES.forEach((n, i) => {
        if (open.includes(n)) list.push({ x, y, z, n, open, seed: x * 73856093 ^ y * 19349663 ^ z * 83492791 ^ i });
      });
    });
    return list;
  }, [positions, givenFaces]);

  const bladeCount = faces.length * bladesPerFace;
  const flowerCount = faces.length * FLOWERS_PER_FACE;

  useEffect(() => {
    const scatter = (mesh, perFace, [hMin, hMax], tints, width, roundEdges) => {
      if (!mesh) return;
      let i = 0;
      faces.forEach(({ x, y, z, n, open, seed }) => {
        const rand = rng(seed + perFace);
        // two axes across the face
        const a = Math.abs(n.y) > 0.5 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
        const b = new THREE.Vector3().crossVectors(n, a);
        // which of the four edges have grass on the other side too
        const openA = open.some((f) => f.equals(a)), openNA = open.some((f) => f.x === -a.x && f.y === -a.y && f.z === -a.z);
        const openB = open.some((f) => f.equals(b)), openNB = open.some((f) => f.x === -b.x && f.y === -b.y && f.z === -b.z);
        const lean = (t, plus, minus) => {
          const d = Math.abs(t) - (0.5 - EDGE_BAND);
          if (d <= 0 || !(t > 0 ? plus : minus)) return 0;
          return Math.sign(t) * (d / EDGE_BAND); // 0 inside the band edge -> ±1 at the edge
        };
        for (let k = 0; k < perFace; k++) {
          const spread = roundEdges ? 1 : 0.84; // flowers stay upright, in from the edge
          const u = (rand() - 0.5) * spread;
          const v = (rand() - 0.5) * spread;
          _p.set(x, y, z).addScaledVector(n, 0.5).addScaledVector(a, u).addScaledVector(b, v);
          _dir.copy(n);
          if (roundEdges) _dir.addScaledVector(a, lean(u, openA, openNA)).addScaledVector(b, lean(v, openB, openNB)).normalize();
          if (bend) bend(_p, _dir);
          _q.setFromUnitVectors(_up, _dir);
          _spin.setFromAxisAngle(_up, rand() * Math.PI * 2);
          const h = hMin + rand() * (hMax - hMin);
          _s.set(width, h, width);
          _m.compose(_p, _q.clone().multiply(_spin), _s);
          mesh.setMatrixAt(i, _m);
          mesh.setColorAt(i, tints[Math.floor(rand() * tints.length)]);
          i++;
        }
      });
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.computeBoundingSphere();
    };
    scatter(blades.current, bladesPerFace, BLADE_HEIGHT.map((h) => h * size), GRASS_TINTS, BLADE_WIDTH * size * width, true);
    scatter(flowers.current, FLOWERS_PER_FACE, FLOWER_HEIGHT, FLOWER_TINTS, FLOWER_SIZE, false);
    // per-instance colours were added after the first compile
    materials.blade.needsUpdate = true;
    materials.flower.needsUpdate = true;
  }, [faces, bend, materials, bladesPerFace, size, width, bladeCount]);

  useFrame((_, delta) => {
    uniforms.uTime.value += delta * wind.speed; // scaled step: changing speed doesn't jump
  });

  if (!faces.length) return null;
  return (
    <>
      <instancedMesh
        key={`b${bladeCount}`}
        ref={blades}
        args={[nodes.GrassBlade.geometry, materials.blade, bladeCount]}
        frustumCulled={false}
      />
      <instancedMesh
        key={`f${flowerCount}`}
        ref={flowers}
        args={[flowerGeometry, materials.flower, flowerCount]}
        frustumCulled={false}
      />
    </>
  );
}

useGLTF.preload("./grass.glb");
