// Spike strip (tarmac hazard, code "x"): a hydraulic road blocker whose
// hooked teeth punch up out of slots in the deck on a cycle. Roll or rest on
// it while the teeth are up and the ball is popped. Jump it, or time it.
// Model: public/hazard-spikes.glb, baked from the Hazards collection in
// design/blender/kula_assets.blend (static deck + "spikes_teeth").
import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { useGLTF } from "@react-three/drei";
import { ballOn, cellPhase, killBall } from "./hazards.js";

const URL = "./hazard-spikes.glb";
useGLTF.preload(URL);

// Seconds per phase: teeth down (safe), snapping up, up (deadly), sinking
const CYCLE = { down: 1.8, rise: 0.12, up: 1.2, lower: 0.45 };
const PERIOD = CYCLE.down + CYCLE.rise + CYCLE.up + CYCLE.lower;
const SINK = 0.21; // how far the teeth drop to hide under the deck
const DEADLY = 0.35; // teeth this far up pop the ball
const REACH = 0.62; // ball centre this close to the tile centre touches the teeth

const raise = (t) => {
  if (t < CYCLE.down) return 0;
  t -= CYCLE.down;
  if (t < CYCLE.rise) return 1 - (1 - t / CYCLE.rise) ** 3; // snap up
  t -= CYCLE.rise;
  if (t < CYCLE.up) return 1;
  t -= CYCLE.up;
  return 1 - t / CYCLE.lower;
};

const cloneShadowed = (obj) => {
  const c = obj.clone();
  c.traverse((n) => {
    if (n.isMesh) n.castShadow = n.receiveShadow = true;
  });
  return c;
};

export default function HazardSpikes({ position }) {
  const gltf = useGLTF(URL);
  const { deck, teeth } = useMemo(
    () => ({
      deck: cloneShadowed(gltf.scene.getObjectByName("spikes_static")),
      teeth: cloneShadowed(gltf.scene.getObjectByName("spikes_teeth")),
    }),
    [gltf]
  );
  const offset = useMemo(() => cellPhase(position) * PERIOD, [position]);
  const teethRef = useRef();

  useFrame(({ clock }) => {
    const up = raise((clock.elapsedTime + offset) % PERIOD);
    if (teethRef.current) teethRef.current.position.y = -SINK * (1 - up);
    if (up > DEADLY && ballOn(position, REACH)) killBall("spikes");
  });

  return (
    <group>
      <primitive object={deck} />
      <group ref={teethRef}>
        <primitive object={teeth} />
      </group>
    </group>
  );
}
