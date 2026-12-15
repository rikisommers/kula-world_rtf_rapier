import * as THREE from "three";
import { useEffect, useMemo, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import { Html, useGLTF } from "@react-three/drei";
import { useControls, button } from "leva";
import { gsap } from "gsap";
import useGame from "./stores/useGame.jsx";
import { ballOn } from "./hazards.js";
import { H, RATIONS } from "./health.js";

// Rations (issue #31): a block with { ration: "can" | "pouch" | "cigs" | "joint" }
// in its options has one lying on top. Roll over it to eat / smoke it.
// Model: public/rations.glb, baked from the Rations collection in
// design/blender/kula_assets.blend (origins at the bottom of each item).
const URL = "./rations.glb";
useGLTF.preload(URL);
const REACH = 0.55;
const TOP = 0.5; // block top, in the block's local space

const NODE = { can: "ration_can", pouch: "ration_pouch", cigs: "ration_cigs", joint: "ration_joint" };
// Each ration floats over its block like a coin and turns slowly.
// POSE turns the item to face the camera nicely; SIZE scales it.
const POSE = {
  can: [0, 0, 0], // upright tin
  pouch: [0, 0, 0], // pouch stands on its gusset
  cigs: [0, 0, 0], // pack upright, Gamel face out
  joint: [0, 0, Math.PI / 2], // stood on its crutch, ember up
};
const SIZE = { can: 1.25, pouch: 1.15, cigs: 1.3, joint: 1.8 };
const FLOAT = 0.55; // item centre above the block top
const SPIN = 0.7; // radians per second
const BOB = 0.05; // up-and-down drift

// Wrap the item so it is centred on its own middle (it spins about itself)
const centred = (obj, kind) => {
  const inner = new THREE.Group();
  inner.add(obj);
  inner.rotation.set(...POSE[kind]);
  inner.scale.setScalar(SIZE[kind]);
  const outer = new THREE.Group();
  outer.add(inner);
  outer.updateMatrixWorld(true);
  const c = new THREE.Box3().setFromObject(outer).getCenter(new THREE.Vector3());
  inner.position.sub(c);
  return outer;
};

const prepare = (obj, kind) => {
  const c = obj.clone(true);
  c.position.set(0, 0, 0);
  c.traverse((n) => {
    if (!n.isMesh) return;
    n.castShadow = true;
    const m = (n.material = n.material.clone());
    if (kind === "can" && n.name === "ration_can") {
      m.metalness = 0.75; // the bake carries colour only: put the tin back
      m.roughness = Math.min(m.roughness, 0.6);
    }
    if (m.map && m.transparent) {
      m.alphaTest = 0.4;
      m.depthWrite = false;
      m.polygonOffset = true;
      m.polygonOffsetFactor = -2;
    }
    if (/ember/.test(n.name)) m.toneMapped = false;
  });
  return c;
};

const eat = (kind) => {
  const r = RATIONS[kind];
  const s = useGame.getState();
  s.heal(r.heal, H.max);
  if (r.time) s.addTime(r.time);
  if (r.effect) s.addEffect(r.effect, r.seconds);
};

export default function Ration({ kind, position }) {
  const { scene } = useGLTF(URL);
  const obj = useMemo(() => centred(prepare(scene.getObjectByName(NODE[kind]), kind), kind), [scene, kind]);
  const seed = useGame((s) => s.blocksSeed);
  const item = useRef();
  const ember = useRef();
  const taken = useRef(false);
  const [label, setLabel] = useState(null);

  useEffect(() => {
    obj.traverse((n) => /ember/.test(n.name) && (ember.current = n.material));
  }, [obj]);

  useEffect(() => {
    taken.current = false;
    setLabel(null);
    if (item.current) item.current.scale.setScalar(1);
  }, [seed]);

  const phase = useMemo(() => (position[0] * 1.7 + position[2] * 2.3) % (Math.PI * 2), [position]);
  useFrame(({ clock }, dt) => {
    if (item.current && !taken.current) {
      item.current.rotation.y += dt * SPIN;
      item.current.position.y = Math.sin(clock.elapsedTime * 1.6 + phase) * BOB;
    }
    if (ember.current) ember.current.emissiveIntensity = 4 + Math.sin(clock.elapsedTime * 3.1) * 1.5 + Math.sin(clock.elapsedTime * 7.7);
    if (taken.current || !ballOn(position, REACH)) return;
    taken.current = true;
    eat(kind);
    const r = RATIONS[kind];
    setLabel(`+${r.heal} HP${r.time ? ` +${r.time}s` : ""}`);
    gsap.timeline()
      .to(item.current.scale, { x: 1.3, y: 1.3, z: 1.3, duration: 0.1, ease: "power2.out" })
      .to(item.current.scale, { x: 0, y: 0, z: 0, duration: 0.18, ease: "power2.in" });
  });

  return (
    <group position={[0, TOP + FLOAT, 0]}>
      <group ref={item}>
        <primitive object={obj} />
      </group>
      {label && (
        <Html center position={[0, 0.45, 0]} style={{ pointerEvents: "none" }}>
          <div className="pickup-score pickup-ration">
            {RATIONS[kind].label}
            <br />
            {label}
          </div>
        </Html>
      )}
    </group>
  );
}

// One Leva folder for health, damage and rations; render it once (Level.jsx)
export function HealthControls() {
  const v = useControls("health", {
    health: { value: 100, min: 0, max: 100, step: 1, label: "set health", onChange: (h, _, ctx) => !ctx.initial && useGame.setState({ health: h }) },
    spikes: { value: H.damage.spikes, min: 0, max: 100, step: 1, label: "spike damage" },
    pit: { value: H.damage.pit, min: 0, max: 100, step: 1, label: "pit damage" },
    grace: { value: H.grace, min: 0, max: 5, step: 0.1, label: "grace (s)" },
    weak: { value: H.weak, min: 0, max: 100, step: 1, label: "weak below" },
    critical: { value: H.critical, min: 0, max: 100, step: 1, label: "critical below" },
    slowWeak: { value: H.slowWeak, min: 1, max: 3, step: 0.05, label: "weak slowdown" },
    slowCritical: { value: H.slowCritical, min: 1, max: 3, step: 0.05, label: "critical slowdown" },
    wobble: { value: H.wobble, min: 0, max: 0.3, step: 0.01, label: "wobble" },
    sway: { value: H.sway, min: 0, max: 0.3, step: 0.01, label: "camera sway" },
    "hurt 25": button(() => useGame.getState().hurt(25)),
    "heal full": button(() => useGame.setState({ health: H.max })),
    "eat can": button(() => eat("can")),
    "eat pouch": button(() => eat("pouch")),
    "smoke cigs": button(() => eat("cigs")),
    "smoke joint": button(() => eat("joint")),
  });
  H.damage.spikes = v.spikes;
  H.damage.pit = v.pit;
  for (const k of ["grace", "weak", "critical", "slowWeak", "slowCritical", "wobble", "sway"]) H[k] = v[k];
  return null;
}
