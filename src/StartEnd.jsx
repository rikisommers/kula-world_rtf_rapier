// Start and end pads (issue #23), baked in Blender (design/blender/kula_assets.blend,
// SE_Start_* / SE_EndOpen_*) into public/startend.glb:
//   se_start, se_end            the steel blocks (baked colour / roughness / normal)
//   se_start_glow, se_end_glow  the status-light rings
//   se_end_lens                 the transporter's 13 emitter lenses
// The start's ring is off (the start is locked). The end's ring is red with
// dark lenses until every key is found, then green with lit lenses: roll onto
// it to beam out (Transporter.jsx). A locked end flashes red when the ball
// is on it.
import { useGLTF } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { useMemo } from "react";
import * as THREE from "three";
import useGame from "./stores/useGame.jsx";
import { ballOn } from "./hazards.js";

const URL = "./startend.glb";
useGLTF.preload(URL);

// The level can be finished: every key block's key collected
export const exitOpen = (s = useGame.getState()) => s.keysFound >= s.levelBlocks.filter((b) => b[3] === "key").length;

const GREEN = new THREE.Color("#3dff7a");
const RED = new THREE.Color("#ff2a1f");
const OFF = new THREE.Color("#0f1a1d");

const usePads = () => {
  const { scene } = useGLTF(URL);
  return useMemo(() => {
    const get = (n) => {
      const o = scene.getObjectByName(n).clone();
      o.castShadow = o.receiveShadow = true;
      return o;
    };
    const steel = (o) => {
      // baked with metallic off (so the colour bakes): put the metal back
      o.material = o.material.clone();
      o.material.metalness = 0.75;
      o.material.envMapIntensity = 1.2;
      return o;
    };
    return { get, steel };
  }, [scene]);
};

const lightMaterial = () => new THREE.MeshStandardMaterial({ color: OFF, emissive: OFF, roughness: 0.15, metalness: 0, toneMapped: false });

export function StartPad({ position }) {
  const { get, steel } = usePads();
  const parts = useMemo(() => {
    const body = steel(get("se_start"));
    const glow = get("se_start_glow");
    glow.material = lightMaterial(); // off: dark glass
    return [body, glow];
  }, [get, steel]);
  return (
    <group position={position}>
      {parts.map((p) => (
        <primitive key={p.name} object={p} />
      ))}
    </group>
  );
}

export function EndPad({ position }) {
  const { get, steel } = usePads();
  const { body, glow, lens } = useMemo(() => {
    const body = steel(get("se_end"));
    const glow = get("se_end_glow");
    glow.material = lightMaterial();
    const lens = get("se_end_lens");
    lens.material = lightMaterial();
    return { body, glow, lens };
  }, [get, steel]);
  const open = useGame((s) => exitOpen(s));

  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    const g = glow.material;
    const l = lens.material;
    if (open) {
      const pulse = 2.2 + Math.sin(t * 3) * 0.5;
      g.color.copy(GREEN);
      g.emissive.copy(GREEN).multiplyScalar(pulse);
      l.color.set("#d9f6ff");
      l.emissive.set("#9fe8ff").multiplyScalar(1.6 + Math.sin(t * 5) * 0.4);
    } else {
      const flash = ballOn(position, 0.6) ? (Math.sin(t * 14) > 0 ? 4 : 0.6) : 1.6;
      g.color.copy(RED);
      g.emissive.copy(RED).multiplyScalar(flash);
      l.color.copy(OFF);
      l.emissive.copy(OFF);
    }
  });

  return (
    <group position={position}>
      <primitive object={body} />
      <primitive object={glow} />
      <primitive object={lens} />
    </group>
  );
}
