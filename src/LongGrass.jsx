import * as THREE from "three";
import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { useGLTF } from "@react-three/drei";
import { playerTracker } from "./stores/useGame.jsx";

// Long grass + flowers on every exposed face of the level's long-grass blocks.
// One tiny clump (9 triangles) and one flower (12 triangles) from grass.glb are
// drawn as two InstancedMeshes: two draw calls for the whole level, however
// many blocks. Wind and the ball pushing blades aside happen in the vertex
// shader, so nothing is updated on the CPU per frame except two uniforms.

export const LONG_GRASS = "h"; // material code
const BLADES_PER_FACE = 140;
const FLOWERS_PER_FACE = 7;
const BLADE_HEIGHT = [0.28, 0.5]; // min, max (ball radius is 0.5)
const FLOWER_HEIGHT = [0.35, 0.5];
const PUSH_RADIUS = 0.8; // blades within this of the ball's centre bend away

const GRASS_TINTS = ["#ffffff", "#e8f5c8", "#c9e0a0", "#f2efb0"].map((c) => new THREE.Color(c));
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
// near the ball are pushed away from it. The root (height 0) never moves.
const addWind = (material, uniforms) => {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.uniforms.uBall = uniforms.uBall;
    shader.vertexShader = `
      uniform float uTime;
      uniform vec3 uBall;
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
      float sway = sin(uTime * 1.8 + wpos.x * 0.7 + wpos.z * 0.45) * 0.07
                 + sin(uTime * 3.1 + wpos.x * 2.3 - wpos.z * 1.7) * 0.02;
      wpos.xz += vec2(sway, sway * 0.5) * h;
      vec3 away = wpos.xyz - uBall;
      float dist = length(away);
      float push = (1.0 - smoothstep(0.3, ${PUSH_RADIUS.toFixed(2)}, dist)) * h;
      wpos.xyz += away / max(dist, 1e-3) * push * 0.4;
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

export default function LongGrass({ positions }) {
  const { nodes } = useGLTF("./grass.glb");
  const blades = useRef();
  const flowers = useRef();
  const uniforms = useMemo(() => ({ uTime: { value: 0 }, uBall: { value: new THREE.Vector3() } }), []);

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
    const occupied = new Set(positions.map(([x, y, z]) => `${x},${y},${z}`));
    const list = [];
    positions.forEach(([x, y, z, , material]) => {
      if (material !== LONG_GRASS) return;
      FACES.forEach((n, i) => {
        if (!occupied.has(`${x + n.x},${y + n.y},${z + n.z}`)) list.push({ x, y, z, n, seed: x * 73856093 ^ y * 19349663 ^ z * 83492791 ^ i });
      });
    });
    return list;
  }, [positions]);

  const bladeCount = faces.length * BLADES_PER_FACE;
  const flowerCount = faces.length * FLOWERS_PER_FACE;

  useEffect(() => {
    const scatter = (mesh, perFace, [hMin, hMax], tints, width) => {
      if (!mesh) return;
      let i = 0;
      faces.forEach(({ x, y, z, n, seed }) => {
        const rand = rng(seed + perFace);
        _q.setFromUnitVectors(_up, n);
        // two axes across the face
        const a = Math.abs(n.y) > 0.5 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
        const b = new THREE.Vector3().crossVectors(n, a);
        for (let k = 0; k < perFace; k++) {
          const u = (rand() - 0.5) * 0.94;
          const v = (rand() - 0.5) * 0.94;
          _p.set(x, y, z).addScaledVector(n, 0.5).addScaledVector(a, u).addScaledVector(b, v);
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
    scatter(blades.current, BLADES_PER_FACE, BLADE_HEIGHT, GRASS_TINTS, 1);
    scatter(flowers.current, FLOWERS_PER_FACE, FLOWER_HEIGHT, FLOWER_TINTS, 0.55);
    // per-instance colours were added after the first compile
    materials.blade.needsUpdate = true;
    materials.flower.needsUpdate = true;
  }, [faces, materials]);

  useFrame((_, delta) => {
    uniforms.uTime.value += delta;
    uniforms.uBall.value.set(playerTracker.x, playerTracker.y, playerTracker.z);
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
        args={[nodes.Flower.geometry, materials.flower, flowerCount]}
        frustumCulled={false}
      />
    </>
  );
}

useGLTF.preload("./grass.glb");
