import * as THREE from "three";
import { useEffect, useMemo, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import { Html } from "@react-three/drei";
import { gsap } from "gsap";
import useGame, { playerTracker } from "./stores/useGame.jsx";

// A collectible (coin or key) floating over a block. It spins idly; when the
// ball touches it, it pops up spinning fast, swells, and fades out with a
// burst of sparkles and a floating score, then counts on the HUD.
const PICKUPS = {
  // label: floating score, labelY: how far above the risen pickup it starts
  coin: { points: 100, spin: 2.2, rise: 1.0, turns: 3, color: "#ffd84a", sparks: 10, label: "+100", labelY: 0.55 },
  key: { points: 500, spin: 1.2, rise: 1.4, turns: 2, color: "#fff2b0", sparks: 16, label: "+500 secret!", labelY: 0.95 },
};
const REACH = 0.8; // ball centre to pickup centre

// The coin model's metal reads near-black without an environment to
// reflect, so coins get a bright gold of their own.
const coinGold = new THREE.MeshStandardMaterial({
  color: "#ffc93c",
  metalness: 0.35,
  roughness: 0.3,
  emissive: "#7a4d00",
  emissiveIntensity: 0.6,
});

const sparkGeometry = new THREE.OctahedronGeometry(0.07);
const sparkMaterials = {};
const sparkMaterial = (color) =>
  (sparkMaterials[color] ??= new THREE.MeshBasicMaterial({ color, toneMapped: false }));

function Burst({ color, count }) {
  const group = useRef();
  useEffect(() => {
    const tweens = group.current.children.map((m, i) => {
      const a = (i / count) * Math.PI * 2;
      const up = 0.2 + Math.random() * 0.6;
      const r = 0.6 + Math.random() * 0.5;
      return [
        gsap.to(m.position, { x: Math.cos(a) * r, y: up, z: Math.sin(a) * r, duration: 0.6, ease: "power2.out" }),
        gsap.to(m.scale, { x: 0, y: 0, z: 0, duration: 0.6, ease: "power1.in" }),
        gsap.to(m.rotation, { y: Math.PI * 4, duration: 0.6 }),
      ];
    });
    return () => tweens.flat().forEach((t) => t.kill());
  }, [count]);
  return (
    <group ref={group}>
      {Array.from({ length: count }, (_, i) => (
        <mesh key={i} geometry={sparkGeometry} material={sparkMaterial(i % 3 ? color : "#ffffff")} />
      ))}
    </group>
  );
}

export default function Pickup({ kind, object, scale, rotation, offset }) {
  const cfg = PICKUPS[kind];
  const root = useRef();
  const spin = useRef();
  const where = useRef(null); // world position, found once
  const taken = useRef(false); // set at once: state only updates on the next render
  const [stage, setStage] = useState("idle"); // idle -> flourish -> gone
  const seed = useGame((s) => s.blocksSeed);
  const collect = useGame((s) => s.collect);
  const scene = useMemo(() => {
    const c = object.clone();
    if (kind === "coin") c.traverse((o) => { if (o.isMesh) o.material = coinGold; });
    return c;
  }, [object, kind]);

  // a restart puts every pickup back
  useEffect(() => {
    setStage("idle");
    taken.current = false;
    if (spin.current) {
      spin.current.position.set(0, 0, 0);
      spin.current.scale.setScalar(1);
    }
  }, [seed]);

  const pick = () => {
    taken.current = true;
    setStage("flourish");
    collect(kind, cfg.points);
    // own materials so only this one fades
    const mats = [];
    scene.traverse((o) => {
      if (!o.isMesh) return;
      o.material = o.material.clone();
      o.material.transparent = true;
      mats.push(o.material);
    });
    const s = spin.current;
    const tl = gsap.timeline({ onComplete: () => setStage("gone") });
    tl.to(s.position, { y: cfg.rise, duration: 0.35, ease: "power2.out" }, 0);
    tl.to(s.rotation, { y: `+=${Math.PI * 2 * cfg.turns}`, duration: 0.7, ease: "power1.out" }, 0);
    tl.to(s.scale, { x: 1.35, y: 1.35, z: 1.35, duration: 0.3, ease: "back.out(3)" }, 0.05);
    tl.to(s.scale, { x: 0.2, y: 0.2, z: 0.2, duration: 0.3, ease: "power2.in" }, 0.4);
    mats.forEach((m) => tl.to(m, { opacity: 0, duration: 0.3, ease: "power1.in" }, 0.4));
  };

  useFrame((_, dt) => {
    if (taken.current || !root.current) return;
    spin.current.rotation.y += dt * cfg.spin;
    if (!where.current) where.current = root.current.getWorldPosition(new THREE.Vector3());
    const w = where.current;
    const dx = w.x - playerTracker.x, dy = w.y - playerTracker.y, dz = w.z - playerTracker.z;
    if (dx * dx + dy * dy + dz * dz < REACH * REACH) pick();
  });

  if (stage === "gone") return null;
  return (
    <group ref={root} position={offset}>
      <group ref={spin}>
        <primitive object={scene} rotation={rotation} scale={scale} />
      </group>
      {stage === "flourish" && (
        <group position={[0, cfg.rise, 0]}>
          <Burst color={cfg.color} count={cfg.sparks} />
          <Html center position={[0, cfg.labelY, 0]} style={{ pointerEvents: "none" }}>
            <div className={`pickup-score pickup-${kind}`}>{cfg.label}</div>
          </Html>
        </group>
      )}
    </group>
  );
}
