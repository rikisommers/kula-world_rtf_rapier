// A ground blast (issue #20): a flash, then a set of cone-shaped clouds
// shooting up (a tall central plume and smaller angled ones), hot orange at
// the core turning to brown-grey dust that billows, rises and thins out, with
// clods thrown out. Tunable from Leva (see fxSettings.js).
//   ref.fire(at?)  at = world point on the ground to blow from (optional: the
//                  component's own position otherwise)
// Used by HazardMine.jsx, and by the Leva preview in Player.jsx.
import { forwardRef, useImperativeHandle, useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import { fxSettings } from "./fxSettings.js";

const DUST_MAX = 360;
const FIRE_MAX = 120;
const DEBRIS_MAX = 60;
const rand = (a, b) => a + Math.random() * (b - a);

const softTexture = (() => {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d");
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, "rgba(255,255,255,1)");
  grad.addColorStop(0.35, "rgba(255,255,255,0.75)");
  grad.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
})();

// Lumpy cloud puff: overlapping soft blobs, so puffs don't read as discs
const puffTexture = (() => {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d");
  for (let i = 0; i < 14; i++) {
    const a = Math.random() * Math.PI * 2;
    const d = Math.random() * 26;
    const x = 64 + Math.cos(a) * d;
    const y = 64 + Math.sin(a) * d;
    const r = 18 + Math.random() * 22;
    const grad = g.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, "rgba(255,255,255,0.55)");
    grad.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
  }
  return new THREE.CanvasTexture(c);
})();
const shard = new THREE.TetrahedronGeometry(1);

// Points with per-particle size, colour, alpha and spin (one draw call each)
const puffMaterial = (additive) =>
  new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    uniforms: { uMap: { value: puffTexture } },
    vertexShader: /* glsl */ `
      attribute float aSize; attribute float aAlpha; attribute float aRot; attribute vec3 aColor;
      varying float vAlpha; varying float vRot; varying vec3 vColor;
      void main() {
        vAlpha = aAlpha; vRot = aRot; vColor = aColor;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = aSize * (420.0 / -mv.z);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      varying float vAlpha; varying float vRot; varying vec3 vColor;
      void main() {
        vec2 p = gl_PointCoord - 0.5;
        float c = cos(vRot), s = sin(vRot);
        p = mat2(c, -s, s, c) * p + 0.5;
        float a = texture2D(uMap, p).a * vAlpha;
        if (a < 0.01) discard;
        gl_FragColor = vec4(vColor, a);
      }`,
  });

const pointsGeometry = (n) => {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  g.setAttribute("aColor", new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  g.setAttribute("aSize", new THREE.BufferAttribute(new Float32Array(n), 1));
  g.setAttribute("aAlpha", new THREE.BufferAttribute(new Float32Array(n), 1));
  g.setAttribute("aRot", new THREE.BufferAttribute(new Float32Array(n), 1));
  return g;
};

// A direction inside a cone (tilt from vertical, azimuth, half angle)
const coneDir = (tilt, azimuth, half) => {
  const axis = new THREE.Vector3(Math.sin(tilt) * Math.cos(azimuth), Math.cos(tilt), Math.sin(tilt) * Math.sin(azimuth));
  const r = half * Math.sqrt(Math.random());
  const a = Math.random() * Math.PI * 2;
  const side = new THREE.Vector3(1, 0, 0).cross(axis);
  if (side.lengthSq() < 1e-4) side.set(0, 0, 1);
  side.normalize();
  const side2 = axis.clone().cross(side);
  return axis.multiplyScalar(Math.cos(r)).addScaledVector(side, Math.sin(r) * Math.cos(a)).addScaledVector(side2, Math.sin(r) * Math.sin(a)).normalize();
};

const HOT = new THREE.Color(1.0, 0.72, 0.38);
const DUSTY = new THREE.Color(); // smoke colours: set from fxSettings on each blast
const SOOT = new THREE.Color();
const FIRE_A = new THREE.Color(1.0, 0.85, 0.5);
const FIRE_B = new THREE.Color(0.9, 0.3, 0.05);

const Explosion = forwardRef(function Explosion(props, ref) {
  const root = useRef();
  const blast = useRef();
  const light = useRef();
  const flash = useRef();
  const debris = useRef([]);
  const mats = useMemo(
    () => ({
      flash: new THREE.SpriteMaterial({ map: softTexture, color: "#fff1c2", transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
      dust: puffMaterial(false),
      fire: puffMaterial(true),
      debris: new THREE.MeshStandardMaterial({ color: "#a07a4e", roughness: 1 }),
    }),
    []
  );
  const geo = useMemo(() => ({ dust: pointsGeometry(DUST_MAX), fire: pointsGeometry(FIRE_MAX) }), []);
  const parts = useMemo(() => {
    const puff = () => ({ p: new THREE.Vector3(), v: new THREE.Vector3(), delay: 0, life: 0, size: 0, spin: 0, rot: 0, on: false });
    return {
      dust: Array.from({ length: DUST_MAX }, puff),
      fire: Array.from({ length: FIRE_MAX }, puff),
      debris: Array.from({ length: DEBRIS_MAX }, () => ({ v: new THREE.Vector3(), p: new THREE.Vector3(), spin: new THREE.Vector3(), size: rand(0.02, 0.06), on: false })),
    };
  }, []);
  const state = useRef({ t: -1, flash: 1, end: 3 });

  useImperativeHandle(ref, () => ({
    fire(at) {
      const S = fxSettings.explosion;
      if (at) root.current.position.copy(at);
      // the shader writes colours as given, so keep the picker's sRGB values
      DUSTY.set(S.smokeColor).convertLinearToSRGB();
      SOOT.set(S.sootColor).convertLinearToSRGB();
      state.current = { t: 0, flash: S.flash, end: 3.4 * S.life + 0.5, baseSize: S.baseSize, taper: S.taper };
      blast.current.visible = true;
      // cones: the central plume, plus side cones round it
      // speeds spread wide so puffs end up all along each jet, not bunched at its tip
      const cones = [{ tilt: 0, az: 0, half: 0.16 * S.radius, speed: [1.5, 11], weight: 0.4, big: 1 }];
      const sides = Math.round(S.sideCones);
      for (let k = 0; k < sides; k++) {
        cones.push({ tilt: rand(0.22, 0.5) * Math.min(2, S.radius), az: (k / sides) * Math.PI * 2 + rand(-0.3, 0.3), half: 0.07 * S.radius, speed: [1.5, 10], weight: 0.6 / sides, big: 0.85 });
      }
      const pick = () => {
        let r = Math.random() * cones.reduce((n, c) => n + c.weight, 0);
        for (const c of cones) if ((r -= c.weight) <= 0) return c;
        return cones[0];
      };
      const spawn = (q, fire) => {
        const c = pick();
        const dir = coneDir(c.tilt, c.az, c.half);
        q.on = true;
        q.p.set(rand(-0.12, 0.12), 0.55, rand(-0.12, 0.12));
        q.v.copy(dir).multiplyScalar(rand(c.speed[0], c.speed[1]) * S.height * (fire ? 0.7 : 1));
        q.delay = fire ? rand(0, 0.04) : rand(0, 0.2);
        q.life = (fire ? rand(0.3, 0.55) : rand(1.8, 3.1)) * (fire ? 1 : S.life);
        q.size = (fire ? rand(0.35, 0.65) : rand(0.4, 0.85) * c.big) * S.puffSize;
        q.spin = rand(-1.5, 1.5);
        q.rot = rand(0, Math.PI * 2);
      };
      const nDust = Math.round(DUST_MAX * Math.min(1, S.density));
      const nFire = Math.round(FIRE_MAX * Math.min(1, S.fire) * Math.min(1, S.density + 0.3));
      parts.dust.forEach((q, i) => (i < nDust ? spawn(q, false) : (q.on = false)));
      parts.fire.forEach((q, i) => (i < nFire ? spawn(q, true) : (q.on = false)));
      parts.debris.forEach((d, i) => {
        d.on = i < S.debris;
        d.p.set(rand(-0.15, 0.15), 0.55, rand(-0.15, 0.15));
        d.v.set(rand(-1, 1), 0, rand(-1, 1)).normalize().multiplyScalar(rand(1.2, 3.2) * S.radius);
        d.v.y = rand(3, 7) * S.height;
        d.spin.set(rand(-12, 12), rand(-12, 12), rand(-12, 12));
      });
    },
  }));

  const _c = useMemo(() => new THREE.Color(), []);
  const step = (list, g, dt, t, fire) => {
    const s = state.current;
    const pos = g.attributes.position;
    const col = g.attributes.aColor;
    const size = g.attributes.aSize;
    const alpha = g.attributes.aAlpha;
    const rot = g.attributes.aRot;
    list.forEach((q, i) => {
      const age = t - q.delay;
      const live = q.on && age >= 0 && age < q.life;
      if (live) {
        // drag slows the jet; the cloud then drifts up
        q.v.multiplyScalar(Math.exp(-(fire ? 5 : 3.4) * dt));
        q.v.y += (fire ? 0.4 : 0.9) * dt;
        q.p.addScaledVector(q.v, dt);
        q.rot += q.spin * dt;
      }
      const k = live ? age / q.life : 1;
      pos.setXYZ(i, q.p.x, q.p.y, q.p.z);
      rot.setX(i, q.rot);
      if (fire) {
        _c.copy(FIRE_A).lerp(FIRE_B, Math.min(1, k * 1.4));
        size.setX(i, live ? q.size * (0.6 + 1.2 * Math.sqrt(k)) : 0);
        alpha.setX(i, live ? (1 - k) ** 1.5 : 0);
      } else {
        if (age < 0.25) _c.copy(HOT).lerp(DUSTY, Math.max(0, age) / 0.25);
        else _c.copy(DUSTY).lerp(SOOT, Math.min(1, (age - 0.25) / 1.5));
        // taper: small puffs at the ground, growing with height, so the
        // plume is narrow at the base and fans out (an upside-down cone)
        const h = Math.max(0, q.p.y - 0.55);
        const grow = 0.55 + 0.45 * (1 - Math.exp(-age * 2.5));
        size.setX(i, live ? q.size * (s.baseSize + s.taper * 0.6 * h) * grow : 0);
        alpha.setX(i, live ? 0.85 * Math.min(1, age * 14) * (k < 0.45 ? 1 : 1 - (k - 0.45) / 0.55) : 0);
      }
      col.setXYZ(i, _c.r, _c.g, _c.b);
    });
    pos.needsUpdate = col.needsUpdate = size.needsUpdate = alpha.needsUpdate = rot.needsUpdate = true;
  };

  useFrame((_, delta) => {
    const s = state.current;
    if (s.t < 0) return;
    const dt = Math.min(delta, 1 / 30);
    s.t += dt;
    const t = s.t;
    flash.current.scale.setScalar((0.6 + 3.2 * Math.min(1, t / 0.08)) * s.flash);
    mats.flash.opacity = Math.max(0, 1 - t / 0.2);
    light.current.intensity = Math.max(0, 60 * s.flash * (1 - t / 0.4));
    step(parts.fire, geo.fire, dt, t, true);
    step(parts.dust, geo.dust, dt, t, false);
    debris.current.forEach((m, i) => {
      if (!m) return;
      const d = parts.debris[i];
      m.visible = d.on;
      if (!d.on) return;
      if (d.p.y > -2) {
        d.v.y -= 14 * dt;
        d.p.addScaledVector(d.v, dt);
      }
      m.position.copy(d.p);
      m.rotation.x += d.spin.x * dt;
      m.rotation.y += d.spin.y * dt;
      m.scale.setScalar(d.size);
    });
    if (t > s.end) {
      blast.current.visible = false;
      s.t = -1;
    }
  });

  return (
    <group ref={root} {...props}>
      <group ref={blast} visible={false}>
        <pointLight ref={light} color="#ffb060" intensity={0} distance={6} decay={2} position={[0, 1, 0]} />
        <points geometry={geo.dust} material={mats.dust} frustumCulled={false} renderOrder={1} />
        <points geometry={geo.fire} material={mats.fire} frustumCulled={false} renderOrder={2} />
        <sprite ref={flash} material={mats.flash} position={[0, 0.8, 0]} renderOrder={3} />
        {parts.debris.map((_, i) => (
          <mesh key={`d${i}`} ref={(m) => (debris.current[i] = m)} geometry={shard} material={mats.debris} castShadow visible={false} />
        ))}
      </group>
    </group>
  );
});

export default Explosion;
