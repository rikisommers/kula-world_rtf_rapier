// Fall-away blocks (issue #49, code "z"): they hold the ball, but once it
// touches one (on any face) the block shakes for a moment and then drops out
// of the level. Keep rolling: stop or turn slowly on a run of them, or wait to
// go round a corner, and the floor goes from under you.
// The block leaves the level through breakBlock (like a shot-out brick), so
// the ball's grid loses it and it comes back on a restart; the falling copy is a
// loose clone in the scene: the chunks come apart as they go.
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame, useThree } from "@react-three/fiber";
import { useGLTF } from "@react-three/drei";
import { useControls } from "leva";
import { gsap } from "gsap";
import useGame, { playerTracker } from "./stores/useGame.jsx";

// The sand block cut into flush chunks, each pivoting on its own centre, in
// three sizes: fall_away_<n> > fall_<n>_chunk_<i>, n = 2, 3 or 4 pieces per
// side (8, 27, 64 chunks). build_game() in design/blender/kula_fallaway.py,
// from kula_assets.blend.
// Until it goes it is the plain sand block (block-sand.glb, unturned, so its
// texture lines up with the chunks'), swapped for the chunks as it drops.
const URL = "./block-fallaway.glb";
const SAND = "./block-sand.glb";
useGLTF.preload(URL);
useGLTF.preload(SAND);

// Tuning (Leva "fall away")
export const FALL = {
  delay: 0.8, // seconds from the first touch until it drops
  shake: 0.02, // how far it rattles just before it goes (m)
  reach: 0.45, // the ball's centre this close to the face's centre counts as a touch
  pieces: 3, // chunks per side when it breaks: 2 (big), 3, 4 (small)
};

export function FallAwayControls() {
  const v = useControls("fall away", {
    delay: { value: FALL.delay, min: 0.1, max: 3, step: 0.05, label: "delay (s)" },
    shake: { value: FALL.shake, min: 0, max: 0.2, step: 0.01, label: "shake" },
    reach: { value: FALL.reach, min: 0.2, max: 0.7, step: 0.01, label: "touch reach" },
    pieces: { value: FALL.pieces, options: { "big (8)": 2, "medium (27)": 3, "small (64)": 4 }, label: "chunk size" },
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

// Grit that trickles out from under it while it shakes
const gritGeometry = new THREE.BoxGeometry(0.035, 0.035, 0.035);
const gritMaterial = new THREE.MeshStandardMaterial({ color: "#c9a27a", roughness: 1 });

export default function FallAway({ position }) {
  const gltf = useGLTF(URL);
  const sand = useGLTF(SAND);
  const intact = useMemo(() => {
    const c = sand.scene.clone(true);
    c.traverse((n) => {
      if (n.isMesh) n.castShadow = n.receiveShadow = true;
    });
    return c;
  }, [sand]);
  const body = useRef();
  const scene = useThree((s) => s.scene);
  // every chunk size, hidden: only their places are used, to drop them from
  const look = useMemo(() => {
    const g = new THREE.Group();
    g.visible = false;
    for (const n of [2, 3, 4]) {
      const c = gltf.scene.getObjectByName(`fall_away_${n}`).clone(true);
      c.position.set(0, 0, 0);
      c.name = `pieces_${n}`;
      c.traverse((m) => {
        if (m.isMesh) m.castShadow = m.receiveShadow = true;
      });
      g.add(c);
    }
    return g;
  }, [gltf]);
  const touchedAt = useRef(0);
  const lastGrit = useRef(0);
  const up = useRef(new THREE.Vector3(0, 1, 0));
  const gone = useRef(false);

  const settle = () => {
    body.current?.position.set(0, 0, 0);
    intact.visible = true;
  };

  // re-arm on a restart (the block remounts when it was broken; this covers
  // one that was touched and the level restarted before it dropped)
  const blocksSeed = useGame((s) => s.blocksSeed);
  useEffect(() => {
    touchedAt.current = 0;
    gone.current = false;
    settle();
  }, [blocksSeed]); // eslint-disable-line react-hooks/exhaustive-deps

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
      // a rattle, harder as it gets closer to going
      const a = FALL.shake * t * t;
      body.current.position.set((Math.random() - 0.5) * a, (Math.random() - 0.5) * a, (Math.random() - 0.5) * a);
      if (now - lastGrit.current > 0.07 - 0.04 * t) {
        lastGrit.current = now;
        grit();
      }
      return;
    }
    gone.current = true;
    drop();
  });

  // a grain of sand out of a crack, falling away from the face the ball is on
  const grit = () => {
    const m = new THREE.Mesh(gritGeometry, gritMaterial);
    const down = up.current.clone().negate();
    const at = new THREE.Vector3(...position).add(new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(0.9).projectOnPlane(down)).addScaledVector(down, 0.5);
    m.position.copy(at);
    m.rotation.set(Math.random() * 3, Math.random() * 3, 0);
    scene.add(m);
    const s = { t: 0 };
    gsap.to(s, {
      t: 0.7,
      duration: 0.7,
      ease: "none",
      onUpdate: () => m.position.copy(at).addScaledVector(down, 0.5 * 9.8 * s.t * s.t),
      onComplete: () => scene.remove(m),
    });
  };

  // Hand the chunks to the scene to fall away from the face the ball was on,
  // drifting apart and tumbling, then take the block out of the level
  const drop = () => {
    const centre = new THREE.Vector3(...position);
    const down = up.current.clone().negate();
    look.updateWorldMatrix(true, true);
    const chunks = [];
    look.getObjectByName(`pieces_${FALL.pieces}`).traverse((m) => m.isMesh && chunks.push(m));
    chunks.forEach((src) => {
      const m = src.clone();
      src.getWorldPosition(m.position);
      src.getWorldQuaternion(m.quaternion);
      scene.add(m);
      const at = m.position.clone();
      const q0 = m.quaternion.clone();
      const apart = at.clone().sub(centre).projectOnPlane(down).multiplyScalar(1.2 + Math.random());
      const axis = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
      const rate = 2 + Math.random() * 4;
      const late = Math.random() * 0.08 + (at.clone().sub(centre).dot(down) > 0 ? 0 : 0.05); // the far side goes first
      const s = { t: 0 };
      gsap.to(s, {
        t: 1.6,
        duration: 1.6,
        delay: late,
        ease: "none",
        onUpdate: () => {
          m.position.copy(at).addScaledVector(down, 0.5 * 9.8 * s.t * s.t).addScaledVector(apart, s.t);
          m.quaternion.copy(q0).premultiply(new THREE.Quaternion().setFromAxisAngle(axis, rate * s.t));
        },
        onComplete: () => scene.remove(m),
      });
      gsap.to(m.scale, { x: 0, y: 0, z: 0, duration: 0.4, delay: 1.2 + late });
    });
    intact.visible = false;
    const [x, y, z] = position;
    useGame.getState().breakBlock({ x, y, z });
  };

  return (
    <group ref={body}>
      <primitive object={intact} />
      <primitive object={look} />
    </group>
  );
}
