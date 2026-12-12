import * as THREE from "three";
import { forwardRef, useImperativeHandle, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";

// Dust puffs: one fixed pool of soft round sprites drawn as a single Points
// object (one draw call, no textures). Puffs reuse the oldest particles, so
// the cost is the same however many dusty blocks a level has.
const POOL = 96;
const LIFE = 0.8; // seconds

const vertexShader = /* glsl */ `
  attribute float aSize;
  attribute float aAlpha;
  attribute vec3 aColor;
  varying float vAlpha;
  varying vec3 vColor;
  void main() {
    vAlpha = aAlpha;
    vColor = aColor;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = aSize * (420.0 / -mv.z);
    gl_Position = projectionMatrix * mv;
  }
`;
const fragmentShader = /* glsl */ `
  varying float vAlpha;
  varying vec3 vColor;
  void main() {
    float r = length(gl_PointCoord - 0.5) * 2.0;
    float a = (1.0 - smoothstep(0.2, 1.0, r)) * vAlpha;
    if (a < 0.01) discard;
    gl_FragColor = vec4(vColor, a);
  }
`;

const _tan1 = new THREE.Vector3();
const _tan2 = new THREE.Vector3();

const _col = new THREE.Color();
let newColors = false; // colour attribute needs uploading
const DEFAULT_LOOK = { density: 1, size: 1, color: "#c9ad84" };

// Each puff carries its own look (colour, particle size, particles per puff),
// so dirt, sand etc. share the one pool but look different.
const Dust = forwardRef(function Dust(_, ref) {
  const { points, pos, vel, age, size, alpha, colors, scale } = useMemo(() => {
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(POOL * 3);
    const size = new Float32Array(POOL);
    const alpha = new Float32Array(POOL);
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("aSize", new THREE.BufferAttribute(size, 1));
    geo.setAttribute("aAlpha", new THREE.BufferAttribute(alpha, 1));
    const colors = new Float32Array(POOL * 3);
    geo.setAttribute("aColor", new THREE.BufferAttribute(colors, 3));
    const mat = new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader,
      transparent: true,
      depthWrite: false,
    });
    const points = new THREE.Points(geo, mat);
    points.frustumCulled = false;
    return {
      points,
      pos,
      size,
      alpha,
      colors,
      scale: new Float32Array(POOL).fill(1),
      vel: new Float32Array(POOL * 3),
      age: new Float32Array(POOL).fill(LIFE), // all dead
    };
  }, []);

  const next = useRef(0); // next pool slot to reuse

  // puff(point, up axis, amount 0..2, optional direction to throw it,
  //      optional look { density, size, color })
  useImperativeHandle(ref, () => ({
    puff(at, up, amount = 1, back = null, lookIn = null) {
      const look = { ...DEFAULT_LOOK, ...lookIn };
      const n = Math.round(12 * amount * look.density);
      _col.set(look.color);
      if (n <= 0) return;
      _tan1.set(1, 0, 0);
      if (Math.abs(up.x) > 0.9) _tan1.set(0, 0, 1);
      _tan1.cross(up).normalize();
      _tan2.crossVectors(up, _tan1);
      for (let k = 0; k < n; k++) {
        const i = next.current;
        next.current = (i + 1) % POOL;
        const a = Math.random() * Math.PI * 2;
        const s = (0.6 + Math.random() * 0.8) * amount;
        const dx = Math.cos(a) * s, dz = Math.sin(a) * s, dy = 0.25 + Math.random() * 0.5;
        pos[i * 3] = at.x + (_tan1.x * dx + _tan2.x * dz) * 0.15;
        pos[i * 3 + 1] = at.y + (_tan1.y * dx + _tan2.y * dz) * 0.15;
        pos[i * 3 + 2] = at.z + (_tan1.z * dx + _tan2.z * dz) * 0.15;
        const bk = back ? 0.6 * amount : 0;
        vel[i * 3] = _tan1.x * dx + _tan2.x * dz + up.x * dy + (back ? back.x * bk : 0);
        vel[i * 3 + 1] = _tan1.y * dx + _tan2.y * dz + up.y * dy + (back ? back.y * bk : 0);
        vel[i * 3 + 2] = _tan1.z * dx + _tan2.z * dz + up.z * dy + (back ? back.z * bk : 0);
        colors[i * 3] = _col.r;
        colors[i * 3 + 1] = _col.g;
        colors[i * 3 + 2] = _col.b;
        scale[i] = look.size;
        age[i] = 0;
        newColors = true;
      }
    },
  }));

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    const drag = Math.exp(-4 * dt);
    let live = false;
    for (let i = 0; i < POOL; i++) {
      if (age[i] >= LIFE) {
        if (alpha[i] !== 0) {
          alpha[i] = 0;
          live = true; // upload once more so it disappears
        }
        continue;
      }
      live = true;
      age[i] += dt;
      const t = Math.min(1, age[i] / LIFE);
      for (let c = 0; c < 3; c++) {
        pos[i * 3 + c] += vel[i * 3 + c] * dt;
        vel[i * 3 + c] *= drag;
      }
      size[i] = (0.45 + t * 1.1) * scale[i];
      alpha[i] = 0.9 * (1 - t) * Math.min(1, t * 8);
    }
    points.visible = live;
    if (!live) return; // nothing to upload when no dust is alive
    const g = points.geometry;
    g.attributes.position.needsUpdate = true;
    g.attributes.aSize.needsUpdate = true;
    g.attributes.aAlpha.needsUpdate = true;
    if (newColors) {
      g.attributes.aColor.needsUpdate = true;
      newColors = false;
    }
  });

  return <primitive object={points} />;
});

export default Dust;
