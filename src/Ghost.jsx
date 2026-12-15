// The ball's ghost (#27): after the ball explodes, a glowing, see-through
// copy of it rises from the spot with feathered wings beating and a gold
// halo, up a faint shaft of light, and fades out. World space; play(pos, up).
import { forwardRef, useImperativeHandle, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { AFTER } from "./deaths.js";

const additive = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false };

// see-through sphere: bright rim, faint middle
const bodyMaterial = new THREE.ShaderMaterial({
  ...additive,
  uniforms: { uI: { value: 0 }, uTime: { value: 0 } },
  vertexShader: /* glsl */ `
    varying vec3 vN; varying vec3 vV; varying vec3 vP;
    void main() {
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); vP = position;
      gl_Position = projectionMatrix * mv;
    }`,
  fragmentShader: /* glsl */ `
    uniform float uI; uniform float uTime;
    varying vec3 vN; varying vec3 vV; varying vec3 vP;
    void main() {
      float rim = pow(1.0 - abs(dot(vN, vV)), 2.2);
      float swirl = 0.75 + 0.25 * sin(vP.y * 14.0 - uTime * 3.0 + sin(vP.x * 9.0 + uTime) * 1.5);
      vec3 col = mix(vec3(0.75, 0.9, 1.0), vec3(1.0, 0.97, 0.85), rim);
      gl_FragColor = vec4(col * 1.6, uI * (0.12 + rim * 0.9) * swirl);
    }`,
});

// feathered wing: white at the root, warm and fading at the tips
const wingMaterial = new THREE.ShaderMaterial({
  ...additive,
  side: THREE.DoubleSide,
  uniforms: { uI: { value: 0 } },
  vertexShader: /* glsl */ `
    varying vec2 vP;
    void main() { vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform float uI; varying vec2 vP;
    void main() {
      float out_ = clamp(length(vP) / 1.1, 0.0, 1.0);
      float vanes = 0.75 + 0.25 * sin(atan(vP.y, vP.x) * 38.0);
      vec3 col = mix(vec3(1.0), vec3(1.0, 0.9, 0.65), out_);
      gl_FragColor = vec4(col * 1.4, uI * (0.85 - out_ * 0.55) * vanes);
    }`,
});

const haloMaterial = new THREE.MeshBasicMaterial({ color: "#ffd66b", ...additive, opacity: 0 });
const shaftMaterial = new THREE.ShaderMaterial({
  ...additive,
  side: THREE.DoubleSide,
  uniforms: { uI: { value: 0 } },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform float uI; varying vec2 vUv;
    void main() {
      float edge = 0.5 + 0.5 * sin(vUv.x * 6.2832 * 6.0);
      gl_FragColor = vec4(vec3(1.0, 0.96, 0.85), uI * (0.06 + 0.05 * edge) * smoothstep(0.0, 0.15, vUv.y));
    }`,
});

// Wing outline: a swept shape with scalloped feather tips along its
// trailing edge, root at the origin, reaching out along +X and up
const wingShape = () => {
  const s = new THREE.Shape();
  s.moveTo(0, 0);
  s.bezierCurveTo(0.25, 0.32, 0.65, 0.55, 1.05, 0.62); // leading edge up and out
  const tips = 7;
  let x = 1.05, y = 0.62;
  for (let i = 1; i <= tips; i++) {
    const t = i / tips;
    const nx = 1.05 - t * 0.95;
    const ny = 0.62 - t * 0.78;
    // each feather tip bulges out and down
    s.quadraticCurveTo((x + nx) / 2 + 0.06, (y + ny) / 2 - 0.12 - (1 - t) * 0.08, nx, ny);
    x = nx;
    y = ny;
  }
  s.quadraticCurveTo(0.05, -0.1, 0, 0);
  return new THREE.ShapeGeometry(s, 24);
};

export default forwardRef(function Ghost(_, ref) {
  const root = useRef();
  const lift = useRef();
  const wings = [useRef(), useRef()];
  const halo = useRef();
  const st = useRef({ t: -1 });
  const wingGeometry = useMemo(wingShape, []);

  useImperativeHandle(ref, () => ({
    play(pos, up) {
      if (!AFTER.ghost) return;
      root.current.position.copy(pos);
      root.current.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), up);
      root.current.visible = true;
      st.current = { t: -AFTER.ghostDelay };
    },
    clear() {
      st.current.t = -1e9;
      if (root.current) root.current.visible = false;
    },
    // where the ghost is now (for the camera to look at)
    position(out) {
      return lift.current ? lift.current.getWorldPosition(out) : out;
    },
  }));

  useFrame((state, dt) => {
    const s = st.current;
    if (!root.current?.visible) return;
    s.t += dt;
    const t = Math.max(0, s.t);
    const total = AFTER.duration - AFTER.ghostDelay;
    const k = Math.min(1, t / total);
    // fade in, hold, fade out near the top
    const I = Math.min(1, t / 0.5) * (1 - THREE.MathUtils.smoothstep(k, 0.7, 1.0));
    bodyMaterial.uniforms.uI.value = I;
    bodyMaterial.uniforms.uTime.value = state.clock.elapsedTime;
    wingMaterial.uniforms.uI.value = I;
    haloMaterial.opacity = I * 0.9;
    shaftMaterial.uniforms.uI.value = Math.min(1, t / 0.8) * (1 - THREE.MathUtils.smoothstep(k, 0.8, 1.0));
    // rise slowly at first, then faster; a gentle drift side to side
    lift.current.position.set(Math.sin(t * 1.3) * 0.12, 0.2 + AFTER.ghostRise * k * k * (1.4 - 0.4 * k), 0);
    lift.current.rotation.y = Math.sin(t * 0.8) * 0.3;
    // wing beats: quick at first, slower as it glides
    const beat = Math.sin(t * AFTER.flap * (1.2 - 0.4 * k));
    wings[0].current.rotation.set(0, -0.35 + beat * 0.25, 0.15 + beat * 0.5);
    wings[1].current.rotation.set(0, Math.PI + 0.35 - beat * 0.25, 0.15 + beat * 0.5);
    halo.current.rotation.z = Math.sin(t * 1.7) * 0.08;
    if (s.t > total + 0.2) root.current.visible = false;
  });

  return (
    <group ref={root} visible={false}>
      {/* a faint shaft of light up from the spot */}
      <mesh position={[0, 15, 0]} material={shaftMaterial} renderOrder={5}>
        <cylinderGeometry args={[0.9, 0.9, 30, 32, 1, true]} />
      </mesh>
      <group ref={lift}>
        <mesh material={bodyMaterial} renderOrder={6}>
          <sphereGeometry args={[0.5, 48, 32]} />
        </mesh>
        {/* wings from the back of the ball, one mirrored */}
        <group position={[0.18, 0.12, 0.3]}>
          <mesh ref={wings[0]} geometry={wingGeometry} material={wingMaterial} renderOrder={6} />
        </group>
        <group position={[-0.18, 0.12, 0.3]}>
          <mesh ref={wings[1]} geometry={wingGeometry} material={wingMaterial} renderOrder={6} />
        </group>
        <mesh ref={halo} position={[0, 0.78, 0]} rotation={[Math.PI / 2 - 0.25, 0, 0]} material={haloMaterial} renderOrder={6}>
          <torusGeometry args={[0.26, 0.028, 10, 48]} />
        </mesh>
        <pointLight color="#fff3d6" intensity={2} distance={4} />
      </group>
    </group>
  );
});
