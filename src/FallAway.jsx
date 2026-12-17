// Fall-away blocks (issue #49, code "z"): they hold the ball, but once it
// touches one (on any face) the block shakes for a moment and then drops out
// of the level. Keep rolling: stop or turn slowly on a run of them, or wait to
// go round a corner, and the floor goes from under you.
// The block leaves the level through breakBlock (like a shot-out brick), so
// the ball's grid loses it and it comes back on a restart; the falling copy is
// a loose clone in the scene.
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame, useThree } from "@react-three/fiber";
import { useGLTF } from "@react-three/drei";
import { useControls } from "leva";
import { gsap } from "gsap";
import useGame, { playerTracker } from "./stores/useGame.jsx";

const URL = "./block-sand.glb"; // stand-in look until the block has its own model
useGLTF.preload(URL);

// Tuning (Leva "fall away")
export const FALL = {
  delay: 0.8, // seconds from the first touch until it drops
  shake: 0.06, // how far it rattles just before it goes (m)
  reach: 0.45, // the ball's centre this close to the face's centre counts as a touch
};

export function FallAwayControls() {
  const v = useControls("fall away", {
    delay: { value: FALL.delay, min: 0.1, max: 3, step: 0.05, label: "delay (s)" },
    shake: { value: FALL.shake, min: 0, max: 0.2, step: 0.01, label: "shake" },
    reach: { value: FALL.reach, min: 0.2, max: 0.7, step: 0.01, label: "touch reach" },
  });
  Object.assign(FALL, v);
  return null;
}

// Is the ball resting on any face of the block at `pos`? Returns the face's
// outward direction (the way the ball stands) or null.
const touching = ([x, y, z]) => {
  const d = [playerTracker.x - x, playerTracker.y - y, playerTracker.z - z];
  const a = d.map(Math.abs);
  const k = a.indexOf(Math.max(...a));
  if (a[k] < 0.7 || a[k] > 1.3) return null;
  if (a.some((v, i) => i !== k && v > FALL.reach)) return null;
  const up = new THREE.Vector3();
  up.setComponent(k, Math.sign(d[k]));
  // standing on that face, not dropping past it
  if (up.x * playerTracker.ux + up.y * playerTracker.uy + up.z * playerTracker.uz < 0.7) return null;
  return up;
};

export default function FallAway({ position }) {
  const gltf = useGLTF(URL);
  const scene = useThree((s) => s.scene);
  const look = useMemo(() => {
    const c = gltf.scene.clone(true);
    c.traverse((n) => {
      if (!n.isMesh) return;
      n.castShadow = n.receiveShadow = true;
      n.material = n.material.clone();
      n.material.color.multiplyScalar(0.82); // a duller, dustier sandstone
    });
    c.scale.setScalar(0.96); // a hair smaller: the seams show it's loose
    return c;
  }, [gltf]);
  const body = useRef();
  const touchedAt = useRef(0);
  const up = useRef(new THREE.Vector3(0, 1, 0));
  const gone = useRef(false);

  // re-arm on a restart (the block remounts when it was broken; this covers
  // one that was touched and the level restarted before it dropped)
  const blocksSeed = useGame((s) => s.blocksSeed);
  useEffect(() => {
    touchedAt.current = 0;
    gone.current = false;
    body.current?.position.set(0, 0, 0);
  }, [blocksSeed]);

  useFrame(() => {
    if (gone.current) return;
    const now = performance.now() / 1000;
    if (!touchedAt.current) {
      const u = touching(position);
      if (!u) return;
      touchedAt.current = now;
      up.current.copy(u);
    }
    const t = (now - touchedAt.current) / FALL.delay;
    if (t < 1) {
      // rattle, harder as it gets closer to going
      const a = FALL.shake * t * t;
      body.current.position.set((Math.random() - 0.5) * a, (Math.random() - 0.5) * a, (Math.random() - 0.5) * a);
      return;
    }
    gone.current = true;
    drop();
  });

  // Hand a copy to the scene to fall away from the face the ball was on, then
  // take the block out of the level
  const drop = () => {
    const copy = look.clone(true);
    const at = new THREE.Vector3(...position);
    copy.position.copy(at);
    scene.add(copy);
    const down = up.current.clone().negate();
    const spin = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(2.5);
    const s = { t: 0 };
    gsap.to(s, {
      t: 1.6,
      duration: 1.6,
      ease: "none",
      onUpdate: () => {
        copy.position.copy(at).addScaledVector(down, 0.5 * 9.8 * s.t * s.t);
        copy.rotation.set(spin.x * s.t, spin.y * s.t, spin.z * s.t);
      },
      onComplete: () => scene.remove(copy),
    });
    gsap.to(copy.scale, { x: 0, y: 0, z: 0, duration: 0.4, delay: 1.2 });
    const [x, y, z] = position;
    useGame.getState().breakBlock({ x, y, z });
  };

  return (
    <group ref={body}>
      <primitive object={look} />
    </group>
  );
}
