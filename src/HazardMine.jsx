// Buried mine (sand hazard, code "b"): a patch of smoothed-over sand with a
// sliver of rusty plate and a frayed wire showing. That's the tell. Roll onto
// it and it clicks, then blows (Explosion.jsx: flash, cone-shaped clouds,
// thrown clods). Jump it or go round. One shot: it's a scorch mark until the
// level restarts. The ball's own death (shatter, blood) is in DeathFX.jsx.
// Model: public/hazard-mine.glb, baked from design/blender/kula_assets.blend.
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import { useGLTF } from "@react-three/drei";
import useGame from "./stores/useGame.jsx";
import { ballOn, killBall } from "./hazards.js";
import { withDeathFx } from "./deaths.js";
import Explosion from "./Explosion.jsx";

const URL = "./hazard-mine.glb";
useGLTF.preload(URL);

const TRIGGER = 0.4; // ball centre this close to the tile centre sets it off
const FUSE = 0.18; // click ... boom
const TOP = 0.5;

const scorchTexture = (() => {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d");
  const grad = g.createRadialGradient(64, 64, 4, 64, 64, 64);
  grad.addColorStop(0, "rgba(8,6,4,0.95)");
  grad.addColorStop(0.55, "rgba(20,14,8,0.75)");
  grad.addColorStop(1, "rgba(30,20,10,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
})();
const scorchMaterial = new THREE.MeshBasicMaterial({ map: scorchTexture, transparent: true, depthWrite: false });

export default function HazardMine({ position }) {
  const gltf = useGLTF(URL);
  const mine = useMemo(() => {
    const m = gltf.scene.getObjectByName("mine_static").clone();
    m.traverse((n) => {
      if (n.isMesh) n.receiveShadow = true;
    });
    return m;
  }, [gltf]);

  const state = useRef({ armed: true, fuse: -1 });
  const mineRef = useRef();
  const scorch = useRef();
  const blast = useRef();

  const blocksSeed = useGame((s) => s.blocksSeed);
  useEffect(() => {
    state.current = { armed: true, fuse: -1 };
    if (mineRef.current) mineRef.current.visible = true;
    if (scorch.current) scorch.current.visible = false;
  }, [blocksSeed]);

  useFrame((_, delta) => {
    const s = state.current;
    if (s.armed && ballOn(position, TRIGGER)) {
      s.armed = false;
      s.fuse = FUSE;
      killBall("mine-click"); // the ball freezes on the plate
    }
    if (s.fuse > 0) {
      s.fuse -= Math.min(delta, 1 / 30);
      if (s.fuse <= 0) {
        mineRef.current.visible = false;
        scorch.current.visible = true;
        withDeathFx("mine", () => blast.current?.fire()); // the mine's own blast size (Leva "death: mine")
        killBall("blast");
      }
    }
  });

  return (
    <group>
      <primitive ref={mineRef} object={mine} />
      <mesh ref={scorch} visible={false} material={scorchMaterial} rotation={[-Math.PI / 2, 0, 0]} position={[0, TOP + 0.004, 0]}>
        <planeGeometry args={[1.05, 1.05]} />
      </mesh>
      <Explosion ref={blast} />
    </group>
  );
}
