import * as THREE from "three";
import { useEffect, useMemo, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import { Html, useGLTF } from "@react-three/drei";
import { gsap } from "gsap";
import Dust from "./Dust.jsx";
import useGame, { playerTracker } from "./stores/useGame.jsx";
import { ballOn, cellPhase } from "./hazards.js";

// Supply drop (issue #30). A block with `{ drop: "gun" | "ammo" }` in its
// options gets a crate delivered by drone once the ball comes near: the drone
// flies in, hovers, lets the crate go and climbs away; the crate lands on the
// block's top face with a thump of dust. Roll onto it to burst it open.
// Model: public/drops.glb, baked from the Drops collection in
// design/blender/kula_assets.blend (drone body + one rotor + both crates).
const URL = "./drops.glb";
useGLTF.preload(URL);

const TRIGGER = 7; // ball this close (world units) calls the drone in
const HOVER = 1.4; // crate bottom this far above the block top while hovering
const CRATE_DROP_Y = -0.78; // crate bottom below the drone origin (hangs off the hook)
const FLY_IN = 3.2;
const FLY_OUT = 2.6;
const REACH = 0.62; // ball centre this close to the tile centre opens the crate

// Rotor hubs, from the Blender empties (Z up -> Y up)
const PROPS = [
  [-0.181, 0.057, 0.482],
  [0.468, 0.132, 0.179],
  [-0.486, 0.057, -0.171],
  [0.163, 0.132, -0.473],
];

const CONTENTS = {
  gun: { label: "RIFLE + 30", color: "#e8d9a8" },
  ammo: { label: "+30 ROUNDS", color: "#e8d9a8" },
};

const prepare = (obj) => {
  const c = obj.clone(true);
  c.traverse((n) => {
    if (!n.isMesh) return;
    n.castShadow = true;
    n.receiveShadow = true;
    const m = n.material;
    if (m.map && m.transparent) {
      m.alphaTest = 0.4; // printed decals: crisp edges, no sorting trouble
      m.depthWrite = false;
      m.polygonOffset = true;
      m.polygonOffsetFactor = -2;
    }
    if (/lamp/.test(n.name)) m.toneMapped = false;
  });
  return c;
};

const scrapGeometry = new THREE.BoxGeometry(0.09, 0.004, 0.06);
const scrapMaterial = new THREE.MeshStandardMaterial({ color: "#b08a52", roughness: 0.9 });

// Cardboard scraps thrown out when the crate bursts
function Scraps() {
  const group = useRef();
  useEffect(() => {
    const tweens = group.current.children.flatMap((m, i) => {
      const a = (i / 12) * Math.PI * 2 + Math.random() * 0.4;
      const r = 0.5 + Math.random() * 0.5;
      return [
        gsap.to(m.position, { x: Math.cos(a) * r, z: Math.sin(a) * r, duration: 0.7, ease: "power2.out" }),
        gsap.to(m.position, { y: 0.5 + Math.random() * 0.4, duration: 0.3, ease: "power2.out", yoyo: true, repeat: 1 }),
        gsap.to(m.rotation, { x: Math.random() * 8, z: Math.random() * 8, duration: 0.7 }),
        gsap.to(m.scale, { x: 0, y: 0, z: 0, duration: 0.3, delay: 0.5 }),
      ];
    });
    return () => tweens.forEach((t) => t.kill());
  }, []);
  return (
    <group ref={group} position={[0, 0.2, 0]}>
      {Array.from({ length: 12 }, (_, i) => (
        <mesh key={i} geometry={scrapGeometry} material={scrapMaterial} />
      ))}
    </group>
  );
}

export default function SupplyDrop({ kind = "gun", position }) {
  const gltf = useGLTF(URL);
  const parts = useMemo(
    () => ({
      body: prepare(gltf.scene.getObjectByName("drone_body")),
      props: PROPS.map(() => prepare(gltf.scene.getObjectByName("drone_prop"))),
      crate: prepare(gltf.scene.getObjectByName(kind === "ammo" ? "crate_ammo" : "crate_gun")),
    }),
    [gltf, kind]
  );
  const seed = useGame((s) => s.blocksSeed);
  const collectDrop = useGame((s) => s.collectDrop);

  const drone = useRef();
  const crate = useRef();
  const rotors = useRef([]);
  const dust = useRef();
  const stage = useRef("waiting"); // waiting -> flying -> falling -> landed -> opened
  const tl = useRef(null);
  const where = useRef(null);
  const [shown, setShown] = useState({ drone: false, crate: false, opened: false });

  // Where the drone comes from and goes to: a stable direction per block
  const dir = useMemo(() => {
    const a = cellPhase(position) * Math.PI * 2;
    return new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
  }, [position]);

  // a restart puts the drop back to waiting
  useEffect(() => {
    tl.current?.kill();
    stage.current = "waiting";
    where.current = null;
    setShown({ drone: false, crate: false, opened: false });
  }, [seed]);

  const callIn = () => {
    stage.current = "flying";
    setShown({ drone: true, crate: true, opened: false });
    const d = drone.current;
    const c = crate.current;
    const top = 0.5;
    const hover = new THREE.Vector3(0, top + HOVER - CRATE_DROP_Y, 0);
    const from = hover.clone().addScaledVector(dir, 14).add(new THREE.Vector3(0, 7, 0));
    const away = hover.clone().addScaledVector(dir, -16).add(new THREE.Vector3(0, 9, 0));
    d.position.copy(from);
    d.rotation.set(0, Math.atan2(-dir.x, -dir.z), 0);
    c.position.set(from.x, from.y + CRATE_DROP_Y, from.z);
    c.rotation.set(0, d.rotation.y, 0);
    c.scale.setScalar(1);

    const t = gsap.timeline();
    tl.current = t;
    const fly = { k: 0 };
    // fly in, nose down while moving, level out to hover
    t.to(fly, {
      k: 1,
      duration: FLY_IN,
      ease: "power2.out",
      onUpdate: () => {
        d.position.lerpVectors(from, hover, fly.k);
        d.rotation.x = -0.35 * (1 - fly.k) ** 1.5;
        if (stage.current === "flying") c.position.set(d.position.x, d.position.y + CRATE_DROP_Y, d.position.z);
      },
    });
    // release
    t.call(() => (stage.current = "falling"), null, "+=0.5");
    t.to(c.position, { y: top, duration: 0.55, ease: "power2.in" });
    t.call(() => {
      stage.current = "landed";
      // Dust lives in this block's group, so the puff is in local space
      dust.current?.puff(new THREE.Vector3(0, top + 0.02, 0), new THREE.Vector3(0, 1, 0), 1.8);
    });
    t.to(c.scale, { y: 0.88, x: 1.06, z: 1.06, duration: 0.07, ease: "power2.out" });
    t.to(c.scale, { y: 1, x: 1, z: 1, duration: 0.25, ease: "elastic.out(1, 0.4)" });
    // drone climbs away, nose down again
    const out = { k: 0 };
    t.to(
      out,
      {
        k: 1,
        duration: FLY_OUT,
        ease: "power2.in",
        onUpdate: () => {
          d.position.lerpVectors(hover, away, out.k);
          d.rotation.x = -0.3 * Math.min(1, out.k * 3);
        },
        onComplete: () => setShown((s) => ({ ...s, drone: false })),
      },
      "<-0.2"
    );
  };

  const open = () => {
    stage.current = "opened";
    collectDrop(kind);
    const c = crate.current;
    gsap
      .timeline()
      .to(c.scale, { x: 1.25, y: 1.25, z: 1.25, duration: 0.12, ease: "power2.out" })
      .to(c.scale, { x: 0, y: 0, z: 0, duration: 0.18, ease: "power2.in" });
    setShown((s) => ({ ...s, opened: true }));
  };

  useFrame((_, dt) => {
    if (shown.drone) rotors.current.forEach((r) => r && (r.rotation.y += dt * 60));
    if (stage.current === "waiting") {
      if (!where.current) where.current = new THREE.Vector3(...position);
      const w = where.current;
      const dx = w.x - playerTracker.x, dy = w.y - playerTracker.y, dz = w.z - playerTracker.z;
      if (dx * dx + dy * dy + dz * dz < TRIGGER * TRIGGER) callIn();
    } else if (stage.current === "landed" && ballOn(position, REACH)) {
      open();
    }
    if (shown.drone && drone.current) drone.current.position.y += Math.sin(performance.now() / 180) * 0.0015; // hover wobble
  });

  return (
    <group>
      <group ref={drone} visible={shown.drone}>
        <primitive object={parts.body} />
        {parts.props.map((p, i) => (
          <group key={i} position={PROPS[i]} ref={(r) => (rotors.current[i] = r)}>
            <primitive object={p} />
          </group>
        ))}
      </group>
      <group ref={crate} visible={shown.crate && !shown.opened}>
        <primitive object={parts.crate} />
      </group>
      {shown.opened && (
        <group position={[0, 0.5, 0]}>
          <Scraps />
          <Html center position={[0, 0.9, 0]} style={{ pointerEvents: "none" }}>
            <div className="pickup-score pickup-drop">{CONTENTS[kind].label}</div>
          </Html>
        </group>
      )}
      <Dust ref={dust} />
    </group>
  );
}
