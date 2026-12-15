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

const DUST_MAX = 520;
const GRIT_MAX = 900;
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
  const geo = useMemo(() => ({ dust: pointsGeometry(DUST_MAX), fire: pointsGeometry(FIRE_MAX), grit: pointsGeometry(GRIT_MAX) }), []);
  const parts = useMemo(() => {
    const puff = () => ({ p: new THREE.Vector3(), v: new THREE.Vector3(), delay: 0, life: 0, size: 0, spin: 0, rot: 0, on: false, tint: new THREE.Color() });
    return {
      dust: Array.from({ length: DUST_MAX }, puff),
      fire: Array.from({ length: FIRE_MAX }, puff),
      grit: Array.from({ length: GRIT_MAX }, puff),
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
      state.current = { t: 0, flash: S.flash, end: 3.4 * S.life + 0.5, coreSize: S.baseSize, taper: S.taper };
      blast.current.visible = true;
      // A dense billowing core, with jets bursting out of it in every
      // direction over the ground. Each jet is thick at the core and thins to
      // a point: its puffs get smaller the further out they are (see step),
      // and speeds are spread so puffs lie all along the jet. Each jet has
      // its own shade between the smoke and soot colours.
      const nJets = Math.max(1, Math.round(S.sideCones));
      const jets = Array.from({ length: nJets }, (_, k) => ({
        tilt: Math.min(1.4, rand(0.1, 1.3) * S.radius), // from straight up to near flat
        az: (k / nJets) * Math.PI * 2 + rand(-0.35, 0.35),
        half: rand(0.04, 0.09),
        tint: new THREE.Color().copy(DUSTY).lerp(SOOT, Math.random()),
        reach: rand(0.7, 1.2),
      }));
      const coreTint = new THREE.Color().copy(DUSTY).lerp(SOOT, 0.5);
      const spawnPuff = (q, i, n) => {
        q.on = true;
        q.p.set(rand(-0.1, 0.1), 0.55, rand(-0.1, 0.1));
        q.delay = rand(0, 0.1);
        q.life = rand(1.6, 2.8) * S.life;
        q.spin = rand(-1.2, 1.2);
        q.rot = rand(0, Math.PI * 2);
        if (i < n * 0.28) {
          // core: slow, all directions over the ground, big
          q.v.copy(coneDir(0, 0, 1.4)).multiplyScalar(rand(0.3, 1.8) * S.height);
          q.size = rand(1.8, 2.6) * S.puffSize;
          q.tint.copy(coreTint).lerp(Math.random() < 0.5 ? DUSTY : SOOT, rand(0, 0.6));
        } else {
          const j = jets[i % jets.length];
          q.v.copy(coneDir(j.tilt, j.az, j.half)).multiplyScalar(rand(0.8, 13) * j.reach * S.height);
          q.size = rand(1.4, 2.0) * S.puffSize;
          q.tint.copy(j.tint);
        }
      };
      const spawnGrit = (q, i) => {
        const j = jets[i % jets.length];
        q.on = true;
        q.p.set(rand(-0.1, 0.1), 0.55, rand(-0.1, 0.1));
        q.v.copy(coneDir(j.tilt, j.az, j.half * 1.6)).multiplyScalar(rand(2, 16) * j.reach * S.height);
        q.delay = rand(0, 0.06);
        q.life = rand(0.9, 1.8) * S.life;
        q.size = rand(0.025, 0.06);
        q.rot = 0;
        q.spin = 0;
        q.tint.copy(j.tint).multiplyScalar(rand(0.55, 0.9));
      };
      const nDust = Math.round(DUST_MAX * Math.min(1, S.density));
      const nGrit = Math.round(GRIT_MAX * Math.min(1, S.grit ?? 0.6));
      const nFire = Math.round(FIRE_MAX * Math.min(1, S.fire) * Math.min(1, S.density + 0.3));
      parts.dust.forEach((q, i) => (i < nDust ? spawnPuff(q, i, nDust) : (q.on = false)));
      parts.grit.forEach((q, i) => (i < nGrit ? spawnGrit(q, i) : (q.on = false)));
      parts.fire.forEach((q, i) => {
        if (i >= nFire) return (q.on = false);
        q.on = true;
        q.p.set(rand(-0.1, 0.1), 0.55, rand(-0.1, 0.1));
        q.v.copy(coneDir(0, 0, 1.2)).multiplyScalar(rand(1, 4) * S.height);
        q.delay = rand(0, 0.04);
        q.life = rand(0.3, 0.55);
        q.size = rand(0.35, 0.65) * S.puffSize;
        q.spin = rand(-1.5, 1.5);
        q.rot = rand(0, Math.PI * 2);
      });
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
  const step = (list, g, dt, t, fire, grit = false) => {
    const s = state.current;
    const op = fxSettings.explosion.opacity; // live, so the slider shows at once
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
        q.v.multiplyScalar(Math.exp(-(fire ? 5 : grit ? 2.2 : 3.4) * dt));
        q.v.y += (fire ? 0.4 : grit ? -3 : 0.35) * dt; // smoke drifts up, grit falls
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
        if (grit) {
          _c.copy(q.tint);
          size.setX(i, live ? q.size * fxSettings.explosion.gritSize : 0); // live
          alpha.setX(i, live ? Math.min(1, op * 1.3) * (1 - k * k) : 0);
        } else {
          if (age < 0.2) _c.copy(HOT).lerp(q.tint, Math.max(0, age) / 0.2);
          else _c.copy(q.tint);
          // thick at the core, thinning to a point out along each jet
          const dist = Math.hypot(q.p.x, q.p.y - 0.55, q.p.z);
          const grow = 0.6 + 0.4 * (1 - Math.exp(-age * 2.5));
          size.setX(i, live ? (q.size * s.coreSize * grow) / (1 + s.taper * dist) : 0);
          alpha.setX(i, live ? op * Math.min(1, age * 14) * (k < 0.5 ? 1 : 1 - (k - 0.5) / 0.5) : 0);
        }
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
    step(parts.grit, geo.grit, dt, t, false, true);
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
        <points geometry={geo.grit} material={mats.dust} frustumCulled={false} renderOrder={2} />
        <points geometry={geo.fire} material={mats.fire} frustumCulled={false} renderOrder={3} />
        <sprite ref={flash} material={mats.flash} position={[0, 0.8, 0]} renderOrder={3} />
        {parts.debris.map((_, i) => (
          <mesh key={`d${i}`} ref={(m) => (debris.current[i] = m)} geometry={shard} material={mats.debris} castShadow visible={false} />
        ))}
      </group>
    </group>
  );
});

export default Explosion;
