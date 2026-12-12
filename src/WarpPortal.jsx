import * as THREE from "three";
import { useMemo } from "react";
import { useFrame } from "@react-three/fiber";

// Warp block look (mockup): a swirling portal on the top face (spiral arms
// turning into a dark centre with a glowing ring) and deep purple sides with
// faint stars. Animated, unlit; shares colours with the warp tube.
const uniforms = { uTime: { value: 0 } };

const material = new THREE.ShaderMaterial({
  uniforms,
  vertexShader: /* glsl */ `
    varying vec3 vPos;
    varying vec3 vNormal;
    void main() {
      vPos = position;
      vNormal = normal;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform float uTime;
    varying vec3 vPos;
    varying vec3 vNormal;
    float hash(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
    void main() {
      vec3 n = normalize(vNormal);
      vec3 deep = vec3(0.03, 0.015, 0.08);

      // sides: deep purple, faint stars, glowing up toward the portal
      vec3 cell = floor(vPos * 28.0);
      vec3 f = fract(vPos * 28.0) - 0.5;
      f -= n * dot(f, n); // in the face's plane: round dots
      float star = step(0.97, hash(cell)) * smoothstep(0.3, 0.1, length(f))
                 * (0.55 + 0.45 * sin(uTime * 2.0 + hash(cell + 1.0) * 30.0));
      vec3 side = deep + vec3(0.8, 0.85, 1.0) * star * 0.7
                + vec3(0.35, 0.15, 0.8) * smoothstep(0.1, 0.5, vPos.y) * 0.35;

      // top: the swirl
      vec2 q = vPos.xz;
      float r = length(q);
      float a = atan(q.y, q.x);
      float arms = 0.5 + 0.5 * sin(3.0 * a - 9.0 * log(r + 0.03) + uTime * 3.0);
      float fine = 0.5 + 0.5 * sin(7.0 * a - 16.0 * log(r + 0.03) + uTime * 5.0);
      float swirl = pow(arms, 3.0) * 0.85 + pow(fine, 6.0) * 0.35;
      float glow = swirl * (1.0 - smoothstep(0.15, 0.68, r)) + 0.12 * (1.0 - smoothstep(0.1, 0.5, r));
      float ring = exp(-pow((r - 0.14) / 0.035, 2.0));
      float hole = smoothstep(0.09, 0.125, r);
      vec3 armCol = mix(vec3(0.45, 0.15, 1.0), vec3(0.25, 0.9, 1.0), 1.0 - smoothstep(0.1, 0.4, r));
      vec3 top = deep + armCol * glow * 1.6 + vec3(0.5, 0.95, 1.0) * ring * 1.4;
      top *= hole;

      float isTop = smoothstep(0.55, 0.9, n.y);
      gl_FragColor = vec4(mix(side, top, isTop), 1.0);
    }
  `,
});

export default function WarpPortal({ model }) {
  const geometry = useMemo(() => {
    let g = null;
    model.scene.traverse((o) => { if (!g && o.isMesh) g = o.geometry; });
    return g;
  }, [model]);
  useFrame((state) => { uniforms.uTime.value = state.clock.elapsedTime; }); // same value from every block
  return <mesh geometry={geometry} material={material} castShadow receiveShadow />;
}
