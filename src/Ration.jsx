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
// Lie each item the way it would sit on the ground
const POSE = {
  can: [0, 0, 0], // stands on its end
  pouch: [-Math.PI / 2, 0, 0.3], // flat on its back
  cigs: [-Math.PI / 2, 0, -0.4], // pack lying face up
  joint: [0, 0.9, 0], // already lying down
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
  const obj = useMemo(() => prepare(scene.getObjectByName(NODE[kind]), kind), [scene, kind]);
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

  useFrame(({ clock }) => {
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
    <group position={[0, TOP, 0]}>
      <group ref={item} rotation={POSE[kind]}>
        <primitive object={obj} />
      </group>
      {label && (
        <Html center position={[0, 0.9, 0]} style={{ pointerEvents: "none" }}>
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
