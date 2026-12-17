// A button block (issue #48): an industrial push-button in the start / end
// pad style, kept plain so how it works is left for the player to work out.
// Buttons work in pairs (switches.js): rolling onto the raised one presses it
// down and sets the switch; its partner pops up.
// Model: public/button.glb (button_base, baked from the Buttons scene in
// design/blender/kula_assets.blend, and button_cap), built by
// design/blender/kula_buttons.py.
import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { useGLTF } from "@react-three/drei";
import useGame from "./stores/useGame.jsx";
import { ballOn } from "./hazards.js";

const URL = "./button.glb";
useGLTF.preload(URL);

const DOWN = -0.05; // how far the cap sinks when pressed

export default function ButtonPad({ position, name, sets = true }) {
  const gltf = useGLTF(URL);
  const parts = useMemo(() => {
    const get = (n) => {
      const o = gltf.scene.getObjectByName(n).clone();
      o.castShadow = o.receiveShadow = true;
      return o;
    };
    const base = get("button_base"), cap = get("button_cap");
    cap.userData.up = cap.position.y;
    return { base, cap };
  }, [gltf]);
  const wasOn = useRef(false);

  useFrame((_, dt) => {
    const down = !!useGame.getState().switches[name] === sets;
    const onIt = ballOn(position, 0.38);
    // rolling onto the raised button presses it: the switch takes its value
    if (onIt && !wasOn.current && !down) useGame.getState().setSwitch(name, sets);
    wasOn.current = onIt;
    const { cap } = parts;
    cap.position.y += (cap.userData.up + (down ? DOWN : 0) - cap.position.y) * Math.min(1, dt * 16);
  });

  return (
    <group>
      <primitive object={parts.base} />
      <primitive object={parts.cap} />
    </group>
  );
}
