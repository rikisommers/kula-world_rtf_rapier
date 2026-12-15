// Tilting-floor pit (long grass hazard, code "p"): a camouflaged bamboo lid
// resting loose over a pit of punji stakes. The ball is about a tile wide, so
// the lid hinges on whichever edge the ball rolls in over: the far side drops,
// and the ball goes down onto the stakes. Jump over it.
// Model: public/hazard-pit.glb (pit_base = block with the pit cut, pit_inner =
// walls and stakes, pit_lid), baked from design/blender/kula_assets.blend.
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import { useGLTF } from "@react-three/drei";
import { gsap } from "gsap";
import useGame, { playerTracker } from "./stores/useGame.jsx";
import { ballOn, killBall } from "./hazards.js";

const URL = "./hazard-pit.glb";
useGLTF.preload(URL);

const HALF = { x: 0.39, z: 0.4 }; // lid half size
const LID_Y = -0.019; // underside of the lid, where it rests on the ledges
const TRIGGER = 0.3; // the ball springs it once its centre is this far onto the tile
const DROP = 0.75; // radians the lid swings down before it hits the stakes
const UP = new THREE.Vector3(0, 1, 0);

const cloneShadowed = (obj) => {
  const c = obj.clone();
  c.traverse((n) => {
    if (n.isMesh) n.castShadow = n.receiveShadow = true;
  });
  return c;
};

export default function HazardPit({ position }) {
  const gltf = useGLTF(URL);
  const parts = useMemo(
    () => ({
      base: cloneShadowed(gltf.scene.getObjectByName("pit_base")),
      inner: cloneShadowed(gltf.scene.getObjectByName("pit_inner")),
      lid: cloneShadowed(gltf.scene.getObjectByName("pit_lid")),
    }),
    [gltf]
  );
  const hinge = useRef(); // sits on the entry edge; the lid hangs off it
  const lid = useRef();
  const sprung = useRef(false);
  const sprungAt = useRef(0);
  const tween = useRef(null);
  const last = useRef(new THREE.Vector3(playerTracker.x, playerTracker.y, playerTracker.z));
  const heading = useRef(new THREE.Vector3(0, 0, -1)); // the ball's last horizontal move

  // Re-arm (lid shut) when the level restarts
  const blocksSeed = useGame((s) => s.blocksSeed);
  useEffect(() => {
    tween.current?.kill();
    sprung.current = false;
    hinge.current?.quaternion.identity();
  }, [blocksSeed]);

  useFrame(() => {
    // Track which way the ball is travelling, to know the edge it crosses
    const dx = playerTracker.x - last.current.x;
    const dz = playerTracker.z - last.current.z;
    if (Math.abs(dx) + Math.abs(dz) > 1e-4 && Math.abs(dx) + Math.abs(dz) < 1) {
      heading.current.set(Math.abs(dx) >= Math.abs(dz) ? Math.sign(dx) : 0, 0, Math.abs(dx) >= Math.abs(dz) ? 0 : Math.sign(dz));
    }
    last.current.set(playerTracker.x, playerTracker.y, playerTracker.z);

    // Survived it (health, #31) and climbed out: the lid swings shut again
    if (sprung.current && !ballOn(position, 0.7) && performance.now() - sprungAt.current > 1500) {
      sprung.current = false;
      tween.current?.kill();
      const q0 = hinge.current.quaternion.clone();
      const s = { t: 0 };
      tween.current = gsap.to(s, { t: 1, duration: 0.5, ease: "bounce.out", onUpdate: () => hinge.current?.quaternion.slerpQuaternions(q0, new THREE.Quaternion(), s.t) });
    }
    if (sprung.current || !ballOn(position, TRIGGER)) return;
    sprung.current = true;
    sprungAt.current = performance.now();

    // Hinge on the edge facing where the ball came from; the far side drops
    const back = heading.current.clone().negate();
    const edge = new THREE.Vector3(back.x * HALF.x, LID_Y, back.z * HALF.z);
    hinge.current.position.copy(edge);
    lid.current.position.copy(edge).negate();
    const axis = back.clone().cross(UP).normalize();
    const turn = { a: 0 };
    tween.current?.kill();
    tween.current = gsap.to(turn, {
      a: DROP,
      duration: 0.32,
      ease: "power2.in",
      onUpdate: () => hinge.current?.quaternion.setFromAxisAngle(axis, turn.a),
    });
    killBall("pit");
  });

  return (
    <group>
      <primitive object={parts.base} />
      <primitive object={parts.inner} />
      <group ref={hinge}>
        <group ref={lid}>
          <primitive object={parts.lid} />
        </group>
      </group>
    </group>
  );
}
