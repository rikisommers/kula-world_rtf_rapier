// Transporter beam-out (issue #23): played when the ball rolls onto an open
// end pad. Lives inside the player's oriented group, so +Y is the ball's up
// and the origin is the ball's centre; the pad's top is at y = -0.5.
//   0.0s  a column of light rises from the pad, as wide as the ball
//   0.3s  gold sparkles gather round the ball, inside the beam
//   0.9s  the ball shimmers and fades out among the sparkles
//   2.0s  the sparkles drift up and fade, the beam goes out -> onDone
// play(objects, onDone) starts it (the ball, plus anything it wears); clear() puts the ball back (restart).
import { forwardRef, useImperativeHandle, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { gsap } from "gsap";

export const TP = { radius: 0.5, height: 3.2, sparkles: 160 };

const beamMaterial = new THREE.ShaderMaterial({
  transparent: true,
  depthWrite: false,
  side: THREE.DoubleSide,
  blending: THREE.AdditiveBlending,
  toneMapped: false,
  uniforms: { uI: { value: 0 }, uTime: { value: 0 }, uColor: { value: new THREE.Color("#bfe2ff") } },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform float uI; uniform float uTime; uniform vec3 uColor;
    varying vec2 vUv;
    void main() {
      float fall = pow(1.0 - vUv.y, 1.6);                       // bright at the pad, fading up
      float streak = 0.6 + 0.4 * sin(vUv.x * 6.2832 * 9.0 + sin(vUv.y * 7.0 - uTime * 3.0) * 1.5);
      float shimmer = 0.75 + 0.25 * sin(vUv.y * 40.0 - uTime * 9.0);
      gl_FragColor = vec4(uColor * 1.4, uI * fall * streak * shimmer * 0.42);
    }`,
});

const padGlowMaterial = new THREE.ShaderMaterial({
  transparent: true,
  depthWrite: false,
  blending: THREE.AdditiveBlending,
  toneMapped: false,
  uniforms: { uI: { value: 0 }, uColor: { value: new THREE.Color("#cfe9ff") } },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform float uI; uniform vec3 uColor; varying vec2 vUv;
    void main() {
      float d = length(vUv - 0.5) * 2.0;
      gl_FragColor = vec4(uColor * 2.0, uI * smoothstep(1.0, 0.2, d) * 0.8);
    }`,
});

const sparkMaterial = new THREE.ShaderMaterial({
  transparent: true,
  depthWrite: false,
  blending: THREE.AdditiveBlending,
  toneMapped: false,
  uniforms: { uI: { value: 0 }, uTime: { value: 0 }, uRise: { value: 0 }, uGather: { value: 0 }, uSize: { value: 75 } },
  vertexShader: /* glsl */ `
    attribute vec4 aSeed; // angle, radius 0..1, height 0..1, twinkle phase
    uniform float uTime; uniform float uRise; uniform float uGather; uniform float uSize;
    varying float vTw;
    void main() {
      float a = aSeed.x + uTime * (0.6 + aSeed.w * 0.8);           // slow swirl round the ball
      float r = ${TP.radius.toFixed(2)} * aSeed.y * mix(1.0, 0.75, uGather);
      float h = -0.45 + aSeed.z * 1.5 + uRise * (0.6 + aSeed.z * 1.6) + sin(uTime * 2.0 + aSeed.w * 6.0) * 0.04;
      vec4 mv = modelViewMatrix * vec4(cos(a) * r, h, sin(a) * r, 1.0);
      vTw = 0.5 + 0.5 * sin(uTime * (7.0 + aSeed.w * 9.0) + aSeed.w * 40.0);
      gl_PointSize = uSize * (0.35 + vTw) / -mv.z;
      gl_Position = projectionMatrix * mv;
    }`,
  fragmentShader: /* glsl */ `
    uniform float uI; varying float vTw;
    void main() {
      vec2 p = gl_PointCoord - 0.5;
      float d = length(p) * 2.0;
      float core = smoothstep(1.0, 0.0, d);
      float star = max(0.0, 1.0 - abs(p.x) * 14.0) * max(0.0, 1.0 - abs(p.y) * 1.6)
                 + max(0.0, 1.0 - abs(p.y) * 14.0) * max(0.0, 1.0 - abs(p.x) * 1.6);
      vec3 gold = mix(vec3(1.0, 0.62, 0.12), vec3(1.0, 0.88, 0.55), core * vTw * 0.6);
      gl_FragColor = vec4(gold * 1.8, uI * (core * core + star * 0.5) * (0.35 + 0.65 * vTw));
    }`,
});

export default forwardRef(function Transporter(_, ref) {
  const root = useRef();
  const sparkGeometry = useMemo(() => {
    const g = new THREE.BufferGeometry();
    const n = TP.sparkles;
    const seed = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      seed[i * 4] = Math.random() * Math.PI * 2;
      seed[i * 4 + 1] = Math.sqrt(Math.random()) * 0.95 + 0.05; // even over the disc, inside the beam
      seed[i * 4 + 2] = Math.random();
      seed[i * 4 + 3] = Math.random();
    }
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    g.setAttribute("aSeed", new THREE.BufferAttribute(seed, 4));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1, 0), 3);
    return g;
  }, []);

  const state = useRef({ tl: null, faded: [] });

  const restoreBall = () => {
    state.current.faded.forEach(([m, opacity, transparent, depthWrite]) => {
      m.opacity = opacity;
      m.transparent = transparent;
      m.depthWrite = depthWrite;
      m.needsUpdate = true;
    });
    state.current.faded = [];
    (state.current.ball ?? []).forEach((b) => (b.visible = true));
    state.current.ball = null;
  };

  useImperativeHandle(ref, () => ({
    play(ball, onDone) {
      state.current.tl?.kill();
      restoreBall();
      // fade the ball's own materials (put back by clear())
      const mats = new Set();
      const objs = [ball].flat().filter(Boolean);
      objs.forEach((b) => b.traverse((o) => o.material && [o.material].flat().forEach((m) => mats.add(m))));
      state.current.faded = [...mats].map((m) => [m, m.opacity, m.transparent, m.depthWrite]);
      state.current.ball = objs;
      mats.forEach((m) => {
        m.transparent = true;
        m.depthWrite = false; // the beam and sparkles show through as it goes
        m.needsUpdate = true;
      });
      const fade = { v: 1 };
      const setFade = () => mats.forEach((m) => (m.opacity = fade.v));
      root.current.visible = true;
      const u = sparkMaterial.uniforms;
      u.uRise.value = 0;
      u.uGather.value = 0;
      const tl = gsap.timeline({
        onComplete: () => {
          root.current.visible = false;
          onDone?.();
        },
      });
      tl.to(beamMaterial.uniforms.uI, { value: 1, duration: 0.5, ease: "power2.out" }, 0)
        .to(padGlowMaterial.uniforms.uI, { value: 1, duration: 0.4 }, 0)
        .to(u.uI, { value: 1, duration: 0.7, ease: "power1.in" }, 0.3)
        .to(u.uGather, { value: 1, duration: 1.2, ease: "sine.inOut" }, 0.3)
        // shimmer: the ball flickers as it goes
        .to(fade, { v: 0, duration: 1.1, ease: "power1.in", onUpdate: () => {
          fade.v = Math.max(0, fade.v * (0.85 + Math.random() * 0.3));
          setFade();
        } }, 0.9)
        .call(() => {
          fade.v = 0;
          setFade();
          objs.forEach((b) => (b.visible = false));
        }, null, 2.0)
        .to(u.uRise, { value: 1, duration: 0.9, ease: "power1.in" }, 1.9)
        .to(u.uI, { value: 0, duration: 0.8 }, 2.0)
        .to(beamMaterial.uniforms.uI, { value: 0, duration: 0.7 }, 2.1)
        .to(padGlowMaterial.uniforms.uI, { value: 0, duration: 0.6 }, 2.2);
      state.current.tl = tl;
    },
    clear() {
      state.current.tl?.kill();
      state.current.tl = null;
      restoreBall();
      if (root.current) root.current.visible = false;
      beamMaterial.uniforms.uI.value = 0;
      padGlowMaterial.uniforms.uI.value = 0;
      sparkMaterial.uniforms.uI.value = 0;
    },
  }));

  useFrame(({ clock }) => {
    if (!root.current?.visible) return;
    beamMaterial.uniforms.uTime.value = clock.elapsedTime;
    sparkMaterial.uniforms.uTime.value = clock.elapsedTime;
  });

  return (
    <group ref={root} visible={false}>
      {/* the beam: an open tube as wide as the ball, standing on the pad */}
      <mesh position={[0, -0.5 + TP.height / 2, 0]} material={beamMaterial} renderOrder={3}>
        <cylinderGeometry args={[TP.radius, TP.radius, TP.height, 40, 1, true]} />
      </mesh>
      <mesh position={[0, -0.49, 0]} rotation={[-Math.PI / 2, 0, 0]} material={padGlowMaterial} renderOrder={3}>
        <planeGeometry args={[TP.radius * 2.4, TP.radius * 2.4]} />
      </mesh>
      <points geometry={sparkGeometry} material={sparkMaterial} renderOrder={4} frustumCulled={false} />
    </group>
  );
});
