import * as THREE from "three";
import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { useGLTF } from "@react-three/drei";
import { useControls, button } from "leva";
import { gsap } from "gsap";
import useGame, { playerTracker } from "./stores/useGame.jsx";

// Weapon (issue #29): once a supply crate has given the rifle (#30), the ball
// wears a Rambo headband and carries an AK on its right side. F fires one
// round straight ahead along the ball's facing; the first block in the line
// takes the hit. Brick blocks break after `shotsToBreak` hits, thin ice after
// `shotsThinIce` (Leva "weapon"), and bring down the breakable blocks stacked
// above them;
// anything else sparks.
// Drawn, the rifle sits in front of the ball like a first-person view and
// fires straight ahead; rolling forward tilts it left and up. Hold F for
// automatic fire.
// H holsters the rifle (slung on the ball's back, can't fire); G drops it on
// the block, and rolling back over it picks it up. With the rifle drawn the
// camera comes in close behind the ball, near first person (WCAM).
// Models: public/weapon.glb (headband, its two tails, the AK) and
// public/breakables.glb, baked from the Weapons collection in
// design/blender/kula_assets.blend.
const URL = "./weapon.glb";
useGLTF.preload(URL);

export const BREAKABLE = { y: "#b58a5a", j: "#9c3b2a", a: "#d9eef7" }; // clay brick, red brick, thin ice
const FIRE_KEYS = ["KeyF"];
const HOLSTER_KEY = "KeyH";
const DROP_KEY = "KeyG";

// Tuning, edited live from the "weapon" Leva folder
const W = {
  range: 10, // tiles
  shotsToBreak: 3, // hits a brick block takes before it breaks
  shotsThinIce: 1, // ...and a thin-ice block
  cooldown: 0.11, // seconds between shots (held F fires at this rate)
  gunScale: 1.5, // bigger than life so it reads in the game camera
  // in hand: in front of the ball, right of centre, first-person style
  gunX: 0.36,
  gunY: 0.4,
  gunZ: -0.28,
  gunYaw: 0.14, // barrel angled in toward the middle of the view
  tiltRoll: 0.16, // rolling forward: the rifle leans left (radians)...
  tiltPitch: 0.1, // ...and lifts its barrel
  tiltShift: 0.06, // ...and moves toward the middle
  bob: 0.018, // bob while rolling
  sway: 1, // headband tail sway
  trail: 1, // how far the tails trail behind motion
  bandHeight: 1.7, // headband stretched taller on the head
  weave: 260, // cotton weave threads across the texture
  weaveDepth: 0.0035, // weave bump strength
};

// Muzzle flash: a hot core with soft spikes, drawn on a camera-facing quad
const flashMaterial = new THREE.ShaderMaterial({
  transparent: true,
  depthWrite: false,
  side: THREE.DoubleSide,
  blending: THREE.AdditiveBlending,
  toneMapped: false,
  uniforms: { uSeed: { value: 0 } },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      // billboard: keep the quad's centre, face the camera
      vec4 mv = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
      float s = length(modelMatrix[0].xyz);
      mv.xy += position.xy * s;
      gl_Position = projectionMatrix * mv;
    }`,
  fragmentShader: /* glsl */ `
    uniform float uSeed; varying vec2 vUv;
    void main() {
      vec2 p = vUv - 0.5;
      float r = length(p) * 2.0;
      float a = atan(p.y, p.x);
      float spikes = pow(abs(sin(a * 3.5 + uSeed)), 6.0) * 0.8 + pow(abs(sin(a * 2.0 + uSeed * 1.7)), 12.0) * 0.6;
      float core = smoothstep(0.45, 0.0, r);
      float glow = smoothstep(1.0, 0.0, r / (0.35 + spikes));
      vec3 col = mix(vec3(1.0, 0.55, 0.15), vec3(1.0, 0.95, 0.8), core);
      gl_FragColor = vec4(col * 2.0, clamp(glow * 0.9 + core, 0.0, 1.0));
    }`,
});

// Firing effects, edited live from the "weapon fx" Leva folder
export const FX = {
  flashSize: 0.38,
  flashTime: 0.05,
  tracerWidth: 0.025,
  tracerTime: 0.08,
  tracerColor: "#ffe2a0",
  light: 6,
  sparks: 10,
  sparkSpread: 0.8,
  recoil: 0.09, // kick back along the barrel
  kick: 0.08, // barrel lift per shot (radians)
  casings: true,
};

// Camera with the rifle drawn: close behind the ball, near first person.
// Player.jsx blends its own camera toward this by WCAM.aim (0 = normal, 1 = armed).
export const WCAM = { height: 1.05, distance: 0.85, side: 0.1, lookHeight: 0.75, lookAhead: 5, fov: 72, aim: 0 };

// Rifle poses in the gear's frame (forward -Z): in hand on the right side, and
// slung across the back with the barrel up over the left shoulder
const BACK_POS = new THREE.Vector3(0.02, 0.04, 0.6);
const BACK_QUAT = new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2, Math.PI, Math.PI / 6, "ZYX"));
// the strap goes round the ball in the plane of the slung rifle
const STRAP_QUAT = new THREE.Quaternion().setFromUnitVectors(
  new THREE.Vector3(0, 0, 1),
  new THREE.Vector3(0, 0, -1).applyQuaternion(BACK_QUAT).cross(new THREE.Vector3(0, 0, 1)).normalize()
);

// Knot of the headband relative to the ball centre (from Blender, Z up -> Y up)
const KNOT = new THREE.Vector3(0.001, 0.29, -0.443);

// --------------------------------------------------------------- cotton weave
// A plain weave drawn in the fragment shader over the baked cloth: threads
// darken the colour in their gaps and bump the normal. Fades out where the
// threads get smaller than a pixel, so it doesn't shimmer at a distance.
const weaveUniforms = { uWeave: { value: W.weave }, uWeaveDepth: { value: W.weaveDepth } };
const addWeave = (shader) => {
  Object.assign(shader.uniforms, weaveUniforms);
  shader.fragmentShader = shader.fragmentShader
    .replace(
      "#include <common>",
      `#include <common>
       uniform float uWeave; uniform float uWeaveDepth;
       float weaveH(vec2 uv) {
         vec2 p = uv * uWeave;
         vec2 c = floor(p); vec2 f = fract(p);
         float over = mod(c.x + c.y, 2.0);
         float warp = sin(f.y * 3.14159) * (0.75 + 0.25 * sin(f.x * 6.2832));
         float weft = sin(f.x * 3.14159) * (0.75 + 0.25 * sin(f.y * 6.2832));
         return mix(warp, weft, over);
       }
       float weaveFade(vec2 uv) { return clamp(1.6 - length(fwidth(uv * uWeave)) * 2.0, 0.0, 1.0); }`
    )
    .replace(
      "#include <map_fragment>",
      `#include <map_fragment>
       diffuseColor.rgb *= mix(1.0, 0.72 + 0.36 * weaveH(vMapUv), weaveFade(vMapUv));`
    )
    .replace(
      "#include <normal_fragment_maps>",
      `#include <normal_fragment_maps>
       {
         float h = weaveH(vMapUv) * uWeaveDepth * weaveFade(vMapUv);
         vec2 dH = vec2(dFdx(h), dFdy(h));
         vec3 sx = dFdx(-vViewPosition); vec3 sy = dFdy(-vViewPosition);
         vec3 r1 = cross(sy, normal); vec3 r2 = cross(normal, sx);
         float det = dot(sx, r1) * faceDirection;
         normal = normalize(abs(det) * normal - sign(det) * (dH.x * r1 + dH.y * r2));
       }`
    );
};
const weaveMaterial = (src) => {
  const m = src.clone();
  m.side = THREE.DoubleSide;
  m.roughness = 1;
  m.onBeforeCompile = addWeave;
  m.customProgramCacheKey = () => "headband-weave";
  return m;
};

// Taller band: stretch it up and down about its middle, then put each vertex
// back at its own distance from the ball's centre, so its clearance from the
// ball (and its thickness) stay as modelled and it can't clip into the ball.
const stretchBand = (obj, k) => {
  obj.traverse((n) => {
    if (!n.isMesh) return;
    const src = n.userData.srcGeometry ?? (n.userData.srcGeometry = n.geometry);
    const g = src.clone();
    g.computeBoundingBox();
    const cy = (g.boundingBox.min.y + g.boundingBox.max.y) / 2;
    const p = g.attributes.position;
    const v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      const len = v.length();
      v.y = cy + (v.y - cy) * k;
      v.setLength(len);
      p.setXYZ(i, v.x, v.y, v.z);
    }
    g.computeVertexNormals();
    n.geometry = g;
  });
};

// --------------------------------------------------------------- tail sway
// Tails sway in the wind and trail behind the ball's motion: a vertex shader
// bends each vertex by how far it is from the knot.
const tailUniforms = {
  uTime: { value: 0 },
  uVel: { value: new THREE.Vector3() }, // ball velocity in the gear's own frame
  uKnot: { value: KNOT.clone() },
  uSway: { value: 1 },
  uTrail: { value: 1 },
};
const swayMaterial = (src) => {
  const m = src.clone();
  m.side = THREE.DoubleSide;
  m.onBeforeCompile = (shader) => {
    addWeave(shader);
    Object.assign(shader.uniforms, tailUniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
         uniform float uTime; uniform vec3 uVel; uniform vec3 uKnot; uniform float uSway; uniform float uTrail;`
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
         float d = distance(position, uKnot);
         float k = smoothstep(0.02, 0.5, d);
         float speed = length(uVel);
         // wind: always a little, more when moving
         float flutter = (0.012 + 0.02 * min(speed, 3.0)) * k * uSway;
         transformed.x += sin(uTime * 7.0 + d * 16.0) * flutter;
         transformed.y += sin(uTime * 9.0 + d * 13.0 + 1.3) * flutter * 0.6;
         transformed.z += cos(uTime * 6.0 + d * 11.0) * flutter * 0.5;
         // trail behind the motion: lag grows along the tail
         vec3 lag = -uVel * 0.07 * k * k * uTrail;
         float len = length(lag);
         if (len > 0.32) lag *= 0.32 / len;
         transformed += lag;`
      );
  };
  m.customProgramCacheKey = () => "headband-sway";
  return m;
};

const prepare = (obj, sway = false) => {
  const c = obj.clone(true);
  c.traverse((n) => {
    if (!n.isMesh) return;
    n.castShadow = true;
    if (sway === "band") n.material = weaveMaterial(n.material);
    else if (sway) {
      n.material = swayMaterial(n.material);
      n.material.roughness = 1;
      n.frustumCulled = false;
    }
  });
  return c;
};

export function WeaponGear({ fx, hasBlock, materialAt }) {
  const gun = useGame((s) => s.gun);
  const v = useControls("weapon", {
    gunScale: { value: W.gunScale, min: 0.5, max: 3, step: 0.05, label: "gun size" },
    gunX: { value: W.gunX, min: -0.8, max: 1.2, step: 0.01, label: "gun side" },
    gunY: { value: W.gunY, min: -0.5, max: 1, step: 0.01, label: "gun height" },
    gunZ: { value: W.gunZ, min: -1.2, max: 0.6, step: 0.01, label: "gun fore/aft" },
    gunYaw: { value: W.gunYaw, min: -0.6, max: 0.6, step: 0.01, label: "gun angle in" },
    tiltRoll: { value: W.tiltRoll, min: 0, max: 0.6, step: 0.01, label: "moving: lean left" },
    tiltPitch: { value: W.tiltPitch, min: 0, max: 0.5, step: 0.01, label: "moving: barrel up" },
    tiltShift: { value: W.tiltShift, min: 0, max: 0.3, step: 0.005, label: "moving: shift in" },
    bob: { value: W.bob, min: 0, max: 0.08, step: 0.002, label: "moving: bob" },
    range: { value: W.range, min: 1, max: 30, step: 1, label: "range (tiles)" },
    shotsToBreak: { value: W.shotsToBreak, min: 1, max: 12, step: 1, label: "shots: brick" },
    shotsThinIce: { value: W.shotsThinIce, min: 1, max: 12, step: 1, label: "shots: thin ice" },
    cooldown: { value: W.cooldown, min: 0.05, max: 1.5, step: 0.01, label: "fire delay (s)" },
    sway: { value: W.sway, min: 0, max: 3, step: 0.05, label: "headband sway" },
    trail: { value: W.trail, min: 0, max: 3, step: 0.05, label: "headband trail" },
    bandHeight: { value: W.bandHeight, min: 1, max: 2.5, step: 0.05, label: "headband height" },
    weave: { value: W.weave, min: 40, max: 600, step: 10, label: "weave threads" },
    weaveDepth: { value: W.weaveDepth, min: 0, max: 0.02, step: 0.0005, label: "weave depth" },
    "holster (H)": button(() => useGame.getState().toggleHolster()),
    "drop (G)": button(() => dropRef.current?.()),
    "give rifle": button(() => useGame.setState((s) => ({ gun: true, ammo: Math.max(s.ammo, s.dropRounds) }))),
    "+30 rounds": button(() => useGame.setState((s) => ({ ammo: s.ammo + 30 }))),
    "take rifle": button(() => useGame.setState({ gun: false, ammo: 0 })),
    "fire (F)": button(() => fireRef.current?.()),
  });
  Object.assign(W, v);
  Object.assign(
    FX,
    useControls("weapon fx", {
      flashSize: { value: FX.flashSize, min: 0.05, max: 1.5, step: 0.01, label: "muzzle flash size" },
      flashTime: { value: FX.flashTime, min: 0.01, max: 0.2, step: 0.005, label: "muzzle flash time" },
      tracerWidth: { value: FX.tracerWidth, min: 0.003, max: 0.1, step: 0.001, label: "tracer width" },
      tracerTime: { value: FX.tracerTime, min: 0.02, max: 0.4, step: 0.01, label: "tracer time" },
      tracerColor: { value: FX.tracerColor, label: "tracer colour" },
      light: { value: FX.light, min: 0, max: 20, step: 0.5, label: "flash light" },
      sparks: { value: FX.sparks, min: 0, max: 40, step: 1, label: "impact sparks" },
      sparkSpread: { value: FX.sparkSpread, min: 0.1, max: 2, step: 0.05, label: "spark spread" },
      recoil: { value: FX.recoil, min: 0, max: 0.3, step: 0.005, label: "recoil" },
      kick: { value: FX.kick, min: 0, max: 0.4, step: 0.01, label: "barrel kick" },
      casings: { value: FX.casings, label: "eject casings" },
    })
  );
  tailUniforms.uSway.value = W.sway;
  tailUniforms.uTrail.value = W.trail;
  weaveUniforms.uWeave.value = W.weave;
  weaveUniforms.uWeaveDepth.value = W.weaveDepth;
  const cv = useControls("weapon camera", {
    height: { value: WCAM.height, min: 0, max: 3, step: 0.02 },
    distance: { value: WCAM.distance, min: 0.3, max: 6, step: 0.05 },
    side: { value: WCAM.side, min: -1.5, max: 1.5, step: 0.02, label: "side offset" },
    lookHeight: { value: WCAM.lookHeight, min: -1, max: 3, step: 0.05, label: "look height" },
    lookAhead: { value: WCAM.lookAhead, min: -2, max: 10, step: 0.1, label: "look ahead" },
    fov: { value: WCAM.fov, min: 25, max: 110, step: 1 },
  });
  Object.assign(WCAM, cv);
  const holstered = useGame((s) => s.holstered);
  const fireRef = useRef();
  const dropRef = useRef();
  const trigger = useRef(false); // F held: automatic fire
  const kickRef = useRef();
  const tiltRef = useRef();
  const port = useRef(); // ejection port, for casings
  const move = useRef(0); // 0 still .. 1 rolling forward
  const gltf = useGLTF(URL);
  const parts = useMemo(
    () => ({
      band: prepare(gltf.scene.getObjectByName("headband"), "band"),
      tails: [prepare(gltf.scene.getObjectByName("headband_tail0"), true), prepare(gltf.scene.getObjectByName("headband_tail1"), true)],
      ak: prepare(gltf.scene.getObjectByName("ak47")),
    }),
    [gltf]
  );
  useMemo(() => stretchBand(parts.band, W.bandHeight), [parts, v.bandHeight]); // eslint-disable-line react-hooks/exhaustive-deps
  const pose = useRef(); // the rifle's place: in hand <-> on the back
  const strap = useRef();
  const sling = useRef({ h: holstered ? 1 : 0 });
  const root = useRef();
  const gunRef = useRef();
  const muzzle = useRef();
  const flash = useRef();
  const appear = useRef();
  const last = useRef({ pos: new THREE.Vector3(), ok: false, cool: 0 });
  const _p = useMemo(() => new THREE.Vector3(), []);
  const _q = useMemo(() => new THREE.Quaternion(), []);
  const _v = useMemo(() => new THREE.Vector3(), []);
  const _up = useMemo(() => new THREE.Vector3(0, 1, 0), []);

  // gear pops on when the rifle is picked up
  useEffect(() => {
    if (!gun || !appear.current) return;
    appear.current.scale.setScalar(0.01);
    gsap.to(appear.current.scale, { x: 1, y: 1, z: 1, duration: 0.45, ease: "back.out(2.2)" });
  }, [gun]);

  const fire = () => {
    const state = useGame.getState();
    if (!state.gun || state.holstered || last.current.cool > 0) return;
    last.current.cool = W.cooldown;
    const g = root.current.parent; // the ball's group: position + facing, no roll
    g.getWorldPosition(_p);
    g.getWorldQuaternion(_q);
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(_q).round();
    const from = muzzle.current.getWorldPosition(new THREE.Vector3());
    if (!state.fire()) {
      fx.current?.dryFire(from);
      return;
    }
    // recoil + kick + flash
    gsap.fromTo(gunRef.current.position, { z: FX.recoil }, { z: 0, duration: Math.min(0.16, W.cooldown * 0.9), ease: "power2.out", overwrite: "auto" });
    gsap.fromTo(kickRef.current.rotation, { x: FX.kick }, { x: 0, duration: Math.min(0.18, W.cooldown), ease: "power2.out", overwrite: "auto" });
    flash.current.visible = true;
    flash.current.scale.setScalar(FX.flashSize / 0.35);
    flashMaterial.uniforms.uSeed.value = Math.random() * 6.28;
    gsap.delayedCall(FX.flashTime, () => flash.current && (flash.current.visible = false));
    if (FX.casings) fx.current?.casing(port.current.getWorldPosition(new THREE.Vector3()), new THREE.Vector3(1, 0.9, 0.3).applyQuaternion(_q));
    // first block in the line of fire
    const cell = _p.clone().round();
    let hit = null;
    for (let k = 1; k <= W.range; k++) {
      cell.add(fwd);
      if (hasBlock(cell)) {
        hit = cell.clone();
        break;
      }
    }
    // the round hits the near face of the block, at the muzzle's height off the floor
    const to = hit ? hit.clone().addScaledVector(fwd, -0.5) : from.clone().addScaledVector(fwd, W.range);
    if (hit) to.add(from.clone().sub(_p).projectOnPlane(fwd));
    // muzzle already past the face (right up against a wall): no tracer back
    if (to.clone().sub(from).dot(fwd) > 0.05) fx.current?.shot(from, to);
    if (!hit) return;
    const mat = materialAt(hit);
    if (BREAKABLE[mat]) {
      const key = (c) => `${c.x},${c.y},${c.z}`;
      state.hitBlock(key(hit));
      const needed = mat === "a" ? W.shotsThinIce : W.shotsToBreak;
      if (useGame.getState().blockHits[key(hit)] < needed) {
        fx.current?.sparks(to, fwd.clone().negate()); // chipped, still standing
        return;
      }
      // it gives way, and the breakable blocks stacked on it (above, the way
      // the ball stands) come down with it, one after another
      const up = new THREE.Vector3(0, 1, 0).applyQuaternion(_q).round();
      const column = [hit.clone()];
      for (let c = hit.clone().add(up); hasBlock(c) && BREAKABLE[materialAt(c)]; c = c.clone().add(up)) column.push(c);
      const mats = column.map((c) => materialAt(c));
      state.breakBlocks(column.map(key));
      column.forEach((c, i) => gsap.delayedCall(i * 0.07, () => fx.current?.shatter(c, BREAKABLE[mats[i]], mats[i] === "a")));
    } else {
      fx.current?.sparks(to, fwd.clone().negate());
    }
  };

  // Drop: the rifle lies on the block where the ball is
  const drop = () => {
    const g = root.current?.parent;
    if (!g || !useGame.getState().gun) return;
    const p = new THREE.Vector3();
    const q = new THREE.Quaternion();
    g.getWorldPosition(p);
    g.getWorldQuaternion(q);
    useGame.getState().dropGun({ position: p.toArray(), quaternion: q.toArray() });
  };
  dropRef.current = drop;

  // Holster / draw: swing the rifle between its two places
  useEffect(() => {
    gsap.to(sling.current, { h: holstered ? 1 : 0, duration: 0.45, ease: "power2.inOut", overwrite: true });
  }, [holstered]);

  fireRef.current = fire;
  useEffect(() => {
    const onKey = (e) => {
      if (e.repeat || e.metaKey || e.ctrlKey || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target?.tagName ?? "")) return;
      if (e.code === HOLSTER_KEY) useGame.getState().toggleHolster();
      else if (e.code === DROP_KEY) drop();
      else if (FIRE_KEYS.includes(e.code)) {
        trigger.current = true;
        fire();
      }
    };
    const onUp = (e) => FIRE_KEYS.includes(e.code) && (trigger.current = false);
    const release = () => (trigger.current = false);
    window.addEventListener("keyup", onUp);
    window.addEventListener("blur", release);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onUp);
      window.removeEventListener("blur", release);
    };
  });

  useFrame((state, dt) => {
    last.current.cool = Math.max(0, last.current.cool - dt);
    if (trigger.current && last.current.cool <= 0) fire();
    tailUniforms.uTime.value = state.clock.elapsedTime;
    if (!root.current) return;
    // ball velocity, in the gear's frame, smoothed
    root.current.getWorldPosition(_p);
    if (last.current.ok && dt > 0) {
      _v.copy(_p).sub(last.current.pos).divideScalar(Math.max(dt, 1 / 120));
      root.current.getWorldQuaternion(_q);
      _v.applyQuaternion(_q.invert());
      tailUniforms.uVel.value.lerp(_v, 1 - Math.exp(-dt * 10));
    }
    last.current.pos.copy(_p);
    last.current.ok = true;

    // the rifle's pose: in hand (h 0) to slung (h 1), swinging round the
    // outside of the ball rather than through it
    if (pose.current) {
      const h = sling.current.h;
      _p.set(W.gunX, W.gunY, W.gunZ).lerp(BACK_POS, h);
      const r = Math.hypot(_p.x, _p.z);
      const minR = 0.62 + Math.sin(h * Math.PI) * 0.08;
      if (r < minR && r > 1e-4) {
        _p.x *= minR / r;
        _p.z *= minR / r;
      }
      pose.current.position.copy(_p);
      _q.setFromAxisAngle(_up, W.gunYaw).slerp(BACK_QUAT, h);
      pose.current.quaternion.copy(_q);
      // rolling forward: lean left, barrel up, bob (in hand only)
      const fwdSpeed = Math.max(0, -tailUniforms.uVel.value.z);
      move.current += (Math.min(1, fwdSpeed / 2.5) - move.current) * (1 - Math.exp(-dt * 6));
      const k = move.current * (1 - h);
      const t = state.clock.elapsedTime;
      tiltRef.current.rotation.set(W.tiltPitch * k, 0, W.tiltRoll * k);
      tiltRef.current.position.set(-W.tiltShift * k, Math.abs(Math.sin(t * 9)) * W.bob * k, 0);
      strap.current.scale.setScalar(Math.max(0.001, h));
      strap.current.visible = h > 0.02;
    }
  });

  if (!gun) return null;
  return (
    <group ref={root}>
      <group ref={appear}>
        {/* Blender's front is -Y (three +Z): turn the gear to face the ball's forward (-Z) */}
        <group rotation={[0, Math.PI, 0]}>
          <primitive object={parts.band} />
          {parts.tails.map((t, i) => (
            <primitive key={i} object={t} />
          ))}
        </group>
        {/* sling strap round the ball, shown while the rifle is on the back */}
        <mesh ref={strap} quaternion={STRAP_QUAT} visible={false} castShadow>
          <torusGeometry args={[0.515, 0.016, 8, 64]} />
          <meshStandardMaterial color="#3d3a26" roughness={0.95} />
        </mesh>
        {/* the AK: on the right side, barrel forward, clear of the ball; or slung */}
        <group ref={pose} position={[W.gunX, W.gunY, W.gunZ]}>
          <group ref={tiltRef}>
          <group ref={kickRef}>
          <group ref={gunRef}>
            <group rotation={[0, Math.PI, 0]} scale={W.gunScale}>
              <primitive object={parts.ak} position={[0, 0, 0]} />
            </group>
            <group ref={port} position={[0.03 * W.gunScale, 0.04 * W.gunScale, -0.02 * W.gunScale]} />
            <group ref={muzzle} position={[0, 0.05 * W.gunScale, -0.45 * W.gunScale]}>
              <mesh ref={flash} visible={false}>
                <planeGeometry args={[0.35, 0.35]} />
                <primitive object={flashMaterial} attach="material" />
              </mesh>
            </group>
          </group>
          </group>
          </group>
        </group>
      </group>
    </group>
  );
}

// --------------------------------------------------------------- dropped rifle
// Lies on its side on the block where it was dropped. It can be picked up
// once the ball has rolled off and comes back onto it.
export function DroppedGun() {
  const dropped = useGame((s) => s.droppedGun);
  const gltf = useGLTF(URL);
  const ak = useMemo(() => prepare(gltf.scene.getObjectByName("ak47")), [gltf]);
  const armed = useRef(false);
  const glint = useRef();
  useEffect(() => {
    armed.current = false;
  }, [dropped]);
  useFrame(({ clock }) => {
    if (!dropped) return;
    const [x, y, z] = dropped.position;
    const d = Math.hypot(playerTracker.x - x, playerTracker.y - y, playerTracker.z - z);
    if (!armed.current && d > 0.8) armed.current = true;
    else if (armed.current && d < 0.45) useGame.getState().pickUpGun();
    if (glint.current) glint.current.material.opacity = 0.25 + Math.sin(clock.elapsedTime * 3) * 0.15;
  });
  if (!dropped) return null;
  return (
    <group position={dropped.position} quaternion={dropped.quaternion}>
      <group position={[0.05, -0.5 + 0.035 * W.gunScale, 0]} rotation={[0, 0.5, Math.PI / 2]}>
        <group rotation={[0, Math.PI, 0]} scale={W.gunScale}>
          <primitive object={ak} />
        </group>
      </group>
      {/* a soft ring on the block so it reads as something to pick up */}
      <mesh ref={glint} position={[0, -0.49, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.36, 0.46, 48]} />
        <meshBasicMaterial color="#ffd27a" transparent opacity={0.3} depthWrite={false} toneMapped={false} />
      </mesh>
    </group>
  );
}

// --------------------------------------------------------------- world FX
const chunkGeometry = new THREE.BoxGeometry(0.16, 0.1, 0.12);
const sparkGeometry = new THREE.OctahedronGeometry(0.035);
const sparkMaterial = new THREE.MeshBasicMaterial({ color: "#ffcf6b", toneMapped: false });
const tracerGeometry = new THREE.CylinderGeometry(1, 1, 1, 6, 1, true).rotateX(Math.PI / 2); // unit, along +Z
const tracerMaterial = new THREE.MeshBasicMaterial({ color: "#ffe2a0", transparent: true, opacity: 0.9, toneMapped: false, blending: THREE.AdditiveBlending, depthWrite: false });
const casingGeometry = new THREE.CylinderGeometry(0.012, 0.012, 0.05, 8).rotateZ(Math.PI / 2);
const casingMaterial = new THREE.MeshStandardMaterial({ color: "#c9a043", metalness: 0.9, roughness: 0.3 });

export const WeaponFX = forwardRef(function WeaponFX(_, ref) {
  const group = useRef();
  const light = useRef();
  const make = (obj, life) => {
    group.current.add(obj);
    gsap.delayedCall(life, () => {
      group.current?.remove(obj);
      obj.traverse?.((o) => o.geometry && ![chunkGeometry, sparkGeometry, tracerGeometry, casingGeometry].includes(o.geometry) && o.geometry.dispose());
    });
  };
  useImperativeHandle(ref, () => ({
    shot(from, to) {
      const line = new THREE.Mesh(tracerGeometry, tracerMaterial.clone());
      line.material.color.set(FX.tracerColor);
      line.position.copy(from).lerp(to, 0.5);
      line.lookAt(to);
      line.scale.set(FX.tracerWidth, FX.tracerWidth, from.distanceTo(to));
      make(line, FX.tracerTime + 0.01);
      gsap.to(line.material, { opacity: 0, duration: FX.tracerTime });
      light.current.position.copy(from);
      light.current.intensity = FX.light;
      gsap.to(light.current, { intensity: 0, duration: 0.12, overwrite: true });
    },
    // a spent brass casing flips out of the ejection port and falls away
    casing(at, dir) {
      const m = new THREE.Mesh(casingGeometry, casingMaterial);
      m.castShadow = true;
      m.position.copy(at);
      make(m, 0.9);
      const p0 = at.clone();
      const v = dir.clone().multiplyScalar(1.4 + Math.random() * 0.5);
      const t = { k: 0 };
      gsap.to(t, {
        k: 0.8,
        duration: 0.8,
        ease: "none",
        onUpdate: () => {
          m.position.set(p0.x + v.x * t.k, p0.y + v.y * t.k - 4.9 * t.k * t.k, p0.z + v.z * t.k);
          m.rotation.x += 0.5;
          m.rotation.z += 0.3;
        },
      });
      gsap.to(m.scale, { x: 0, y: 0, z: 0, duration: 0.2, delay: 0.65 });
    },
    dryFire() {},
    sparks(at, normal) {
      for (let i = 0; i < FX.sparks; i++) {
        const m = new THREE.Mesh(sparkGeometry, sparkMaterial);
        m.position.copy(at);
        make(m, 0.35);
        const d = normal.clone().multiplyScalar(0.5).add(new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.6, Math.random() - 0.5)).multiplyScalar(FX.sparkSpread);
        gsap.to(m.position, { x: at.x + d.x, y: at.y + d.y, z: at.z + d.z, duration: 0.3, ease: "power2.out" });
        gsap.to(m.scale, { x: 0, y: 0, z: 0, duration: 0.3 });
      }
    },
    // a broken block bursts into chunks that tumble and fall
    shatter(cell, color, glassy) {
      const mat = new THREE.MeshStandardMaterial({ color, roughness: glassy ? 0.15 : 0.9, transparent: glassy, opacity: glassy ? 0.75 : 1 });
      for (let i = 0; i < 18; i++) {
        const m = new THREE.Mesh(chunkGeometry, mat);
        m.castShadow = true;
        m.position.set(cell.x + (Math.random() - 0.5) * 0.8, cell.y + (Math.random() - 0.5) * 0.8, cell.z + (Math.random() - 0.5) * 0.8);
        m.scale.setScalar(0.6 + Math.random() * 0.9);
        m.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
        make(m, 1.3);
        const out = m.position.clone().sub(cell).multiplyScalar(1.6);
        const t = { k: 0 };
        const p0 = m.position.clone();
        const vy = 1.2 + Math.random() * 1.6;
        gsap.to(t, {
          k: 1.2,
          duration: 1.2,
          ease: "none",
          onUpdate: () => {
            m.position.set(p0.x + out.x * t.k, p0.y + vy * t.k - 4.9 * t.k * t.k, p0.z + out.z * t.k);
            m.rotation.x += 0.15;
            m.rotation.y += 0.1;
          },
        });
        gsap.to(m.scale, { x: 0, y: 0, z: 0, duration: 0.3, delay: 0.9 });
      }
    },
  }));
  return (
    <group ref={group}>
      <pointLight ref={light} color="#ffcf80" intensity={0} distance={5} />
    </group>
  );
});

// --------------------------------------------------------------- breakable blocks
// Clay brick (y), red brick (j) and thin ice (a): one shot breaks them.
const BREAK_URL = "./breakables.glb";
useGLTF.preload(BREAK_URL);
const BREAK_NODE = { y: "brick_clay", j: "brick_red", a: "ice_thin" };

export function BreakableBlock({ material }) {
  const { scene } = useGLTF(BREAK_URL);
  const obj = useMemo(() => {
    const c = scene.getObjectByName(BREAK_NODE[material]).clone(true);
    c.position.set(0, 0, 0);
    c.traverse((n) => {
      if (!n.isMesh) return;
      n.castShadow = n.receiveShadow = true;
    });
    return c;
  }, [scene, material]);
  return <primitive object={obj} />;
}
