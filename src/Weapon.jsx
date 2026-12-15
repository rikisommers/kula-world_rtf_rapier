import * as THREE from "three";
import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { useGLTF } from "@react-three/drei";
import { useControls, button } from "leva";
import { gsap } from "gsap";
import useGame from "./stores/useGame.jsx";

// Weapon (issue #29): once a supply crate has given the rifle (#30), the ball
// wears a Rambo headband and carries an AK on its right side. F fires one
// round straight ahead along the ball's facing; the first block in the line
// takes the hit. Brick and thin-ice blocks break; anything else sparks.
// Models: public/weapon.glb (headband, its two tails, the AK) and
// public/breakables.glb, baked from the Weapons collection in
// design/blender/kula_assets.blend.
const URL = "./weapon.glb";
useGLTF.preload(URL);

export const BREAKABLE = { y: "#b58a5a", j: "#9c3b2a", a: "#d9eef7" }; // clay brick, red brick, thin ice
const FIRE_KEYS = ["KeyF"];

// Tuning, edited live from the "weapon" Leva folder
const W = {
  range: 10, // tiles
  cooldown: 0.18, // seconds between shots
  gunScale: 1.5, // bigger than life so it reads in the game camera
  gunX: 0.62,
  gunY: -0.06,
  gunZ: -0.12,
  sway: 1, // headband tail sway
  trail: 1, // how far the tails trail behind motion
};

// Knot of the headband relative to the ball centre (from Blender, Z up -> Y up)
const KNOT = new THREE.Vector3(0.001, 0.29, -0.443);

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
    if (sway) {
      n.material = swayMaterial(n.material);
      n.frustumCulled = false;
    }
  });
  return c;
};

export function WeaponGear({ fx, hasBlock, materialAt }) {
  const gun = useGame((s) => s.gun);
  const v = useControls("weapon", {
    gunScale: { value: W.gunScale, min: 0.5, max: 3, step: 0.05, label: "gun size" },
    gunX: { value: W.gunX, min: 0.3, max: 1.2, step: 0.01, label: "gun side" },
    gunY: { value: W.gunY, min: -0.5, max: 0.5, step: 0.01, label: "gun height" },
    gunZ: { value: W.gunZ, min: -0.6, max: 0.6, step: 0.01, label: "gun fore/aft" },
    range: { value: W.range, min: 1, max: 30, step: 1, label: "range (tiles)" },
    cooldown: { value: W.cooldown, min: 0.05, max: 1.5, step: 0.01, label: "fire delay (s)" },
    sway: { value: W.sway, min: 0, max: 3, step: 0.05, label: "headband sway" },
    trail: { value: W.trail, min: 0, max: 3, step: 0.05, label: "headband trail" },
    "give rifle": button(() => useGame.setState((s) => ({ gun: true, ammo: Math.max(s.ammo, s.dropRounds) }))),
    "+30 rounds": button(() => useGame.setState((s) => ({ ammo: s.ammo + 30 }))),
    "take rifle": button(() => useGame.setState({ gun: false, ammo: 0 })),
    "fire (F)": button(() => fireRef.current?.()),
  });
  Object.assign(W, v);
  tailUniforms.uSway.value = W.sway;
  tailUniforms.uTrail.value = W.trail;
  const fireRef = useRef();
  const gltf = useGLTF(URL);
  const parts = useMemo(
    () => ({
      band: prepare(gltf.scene.getObjectByName("headband")),
      tails: [prepare(gltf.scene.getObjectByName("headband_tail0"), true), prepare(gltf.scene.getObjectByName("headband_tail1"), true)],
      ak: prepare(gltf.scene.getObjectByName("ak47")),
    }),
    [gltf]
  );
  const root = useRef();
  const gunRef = useRef();
  const muzzle = useRef();
  const flash = useRef();
  const appear = useRef();
  const last = useRef({ pos: new THREE.Vector3(), ok: false, cool: 0 });
  const _p = useMemo(() => new THREE.Vector3(), []);
  const _q = useMemo(() => new THREE.Quaternion(), []);
  const _v = useMemo(() => new THREE.Vector3(), []);

  // gear pops on when the rifle is picked up
  useEffect(() => {
    if (!gun || !appear.current) return;
    appear.current.scale.setScalar(0.01);
    gsap.to(appear.current.scale, { x: 1, y: 1, z: 1, duration: 0.45, ease: "back.out(2.2)" });
  }, [gun]);

  const fire = () => {
    const state = useGame.getState();
    if (!state.gun || last.current.cool > 0) return;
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
    // recoil + flash
    gsap.fromTo(gunRef.current.position, { z: 0.09 }, { z: 0, duration: 0.16, ease: "power2.out" });
    flash.current.visible = true;
    flash.current.rotation.z = Math.random() * Math.PI;
    gsap.delayedCall(0.05, () => flash.current && (flash.current.visible = false));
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
    fx.current?.shot(from, to);
    if (!hit) return;
    const mat = materialAt(hit);
    if (BREAKABLE[mat]) {
      state.breakBlock(hit);
      fx.current?.shatter(hit, BREAKABLE[mat], mat === "a");
    } else {
      fx.current?.sparks(to, fwd.clone().negate());
    }
  };

  fireRef.current = fire;
  useEffect(() => {
    const onKey = (e) => {
      if (e.repeat || !FIRE_KEYS.includes(e.code)) return;
      fire();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  useFrame((state, dt) => {
    last.current.cool = Math.max(0, last.current.cool - dt);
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
        {/* the AK on the right side, barrel forward, clear of the ball */}
        <group position={[W.gunX, W.gunY, W.gunZ]}>
          <group ref={gunRef}>
            <group rotation={[0, Math.PI, 0]} scale={W.gunScale}>
              <primitive object={parts.ak} position={[0, 0, 0]} />
            </group>
            <group ref={muzzle} position={[0, 0.05 * W.gunScale, -0.45 * W.gunScale]}>
              <mesh ref={flash} visible={false}>
                <planeGeometry args={[0.35, 0.35]} />
                <meshBasicMaterial color="#ffd27a" transparent opacity={0.9} blending={THREE.AdditiveBlending} depthWrite={false} toneMapped={false} side={THREE.DoubleSide} />
              </mesh>
            </group>
          </group>
        </group>
      </group>
    </group>
  );
}

// --------------------------------------------------------------- world FX
const chunkGeometry = new THREE.BoxGeometry(0.16, 0.1, 0.12);
const sparkGeometry = new THREE.OctahedronGeometry(0.035);
const sparkMaterial = new THREE.MeshBasicMaterial({ color: "#ffcf6b", toneMapped: false });
const tracerMaterial = new THREE.LineBasicMaterial({ color: "#ffe2a0", transparent: true, opacity: 0.9, toneMapped: false });

export const WeaponFX = forwardRef(function WeaponFX(_, ref) {
  const group = useRef();
  const light = useRef();
  const make = (obj, life) => {
    group.current.add(obj);
    gsap.delayedCall(life, () => {
      group.current?.remove(obj);
      obj.traverse?.((o) => o.geometry && o.geometry !== chunkGeometry && o.geometry !== sparkGeometry && o.geometry.dispose());
    });
  };
  useImperativeHandle(ref, () => ({
    shot(from, to) {
      const geo = new THREE.BufferGeometry().setFromPoints([from, to]);
      const line = new THREE.Line(geo, tracerMaterial.clone());
      make(line, 0.09);
      gsap.to(line.material, { opacity: 0, duration: 0.09 });
      light.current.position.copy(from);
      light.current.intensity = 6;
      gsap.to(light.current, { intensity: 0, duration: 0.12 });
    },
    dryFire() {},
    sparks(at, normal) {
      for (let i = 0; i < 10; i++) {
        const m = new THREE.Mesh(sparkGeometry, sparkMaterial);
        m.position.copy(at);
        make(m, 0.35);
        const d = normal.clone().multiplyScalar(0.5).add(new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.6, Math.random() - 0.5)).multiplyScalar(0.8);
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
