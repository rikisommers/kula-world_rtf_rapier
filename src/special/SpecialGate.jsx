// The gate to a special stage (issue #42): a spinning hoop standing on the
// block, the ball's size, so it rolls into it. A block gets one with the
// level entry option { special: "tube" | "downhill" }. Once used it goes
// dark until the level restarts.
import * as THREE from "three";
import { useRef } from "react";
import { useFrame } from "@react-three/fiber";
import useGame from "../stores/useGame.jsx";
import { SPECIALS } from "./tracks.js";

const COLORS = { tube: "#3fe0ff", downhill: "#8dff5a" };
const hoop = new THREE.TorusGeometry(0.5, 0.06, 12, 48);
const inner = new THREE.TorusGeometry(0.36, 0.025, 8, 40);
const disc = new THREE.CircleGeometry(0.46, 32).rotateX(-Math.PI / 2);
const usedMaterial = new THREE.MeshStandardMaterial({ color: "#555a60", roughness: 0.6, metalness: 0.4 });
const materials = {};
const materialOf = (kind) =>
  (materials[kind] ??= {
    hoop: new THREE.MeshStandardMaterial({ color: COLORS[kind] ?? "#fff", emissive: COLORS[kind] ?? "#fff", emissiveIntensity: 1.4, toneMapped: false }),
    disc: new THREE.MeshBasicMaterial({ color: COLORS[kind] ?? "#fff", transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }),
  });

export default function SpecialGate({ kind, position }) {
  const spin = useRef();
  const cell = position.map(Math.round).join(",");
  const used = useGame((s) => s.specialsDone.includes(cell));
  const m = materialOf(SPECIALS[kind]?.kind ?? kind); // coloured by the kind of stage (an edited one too)
  useFrame((_, dt) => {
    if (!used && spin.current) spin.current.rotation.y += dt * 1.6;
  });
  return (
    <group position={[0, 1.02, 0]}>
      <group ref={spin}>
        <mesh geometry={hoop} material={used ? usedMaterial : m.hoop} />
        <mesh geometry={inner} material={used ? usedMaterial : m.hoop} rotation={[0, Math.PI / 2, 0]} />
      </group>
      {!used && <mesh geometry={disc} material={m.disc} position={[0, -0.5, 0]} />}
    </group>
  );
}
