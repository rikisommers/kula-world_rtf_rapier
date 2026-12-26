// Mud pool (volcanic hazard, code "zp", issue #54): a basin of hot mud sunk
// into a strata block. It bubbles away, then every few seconds it swells and
// glows (the tell), and spits a glob of scalding mud that arcs up and falls
// back in with a splash. Be on the tile from the spit until the splash and the
// ball is scalded. Roll across between spits, or jump it.
// Model: public/hazard-mudpool.glb (pool_base = block with the basin cut,
// pool_mud = the mud surface, pool_blob = the glob), baked from
// design/blender/kula_assets.blend by design/blender/volcanic.py.
// Timing is live in Leva's "mud pool" folder; damage in "death: mud".
import { useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import { useGLTF } from "@react-three/drei";
import { useControls } from "leva";
import { ballOn, cellPhase, killBall } from "./hazards.js";

const URL = "./hazard-mudpool.glb";
useGLTF.preload(URL);

const MUD_Y = 0.44; // mud surface, above the block centre
const REACH = 0.55; // ball centre this close to the tile centre gets scalded
const DROPS = 7; // splash droplets
const BLOB = 1.8; // glob size in flight (the model's glob is small)

// The tell: a hot glow welling up through the mud before it spits
const glowGeometry = new THREE.CircleGeometry(0.33, 32).rotateX(-Math.PI / 2);
const glowMaterial = () =>
  new THREE.MeshBasicMaterial({ color: "#ff6a20", transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });

// Shared by every pool (Leva writes here once, all pools read it)
export const MUD = { every: 3.5, warn: 0.9, height: 2.2, flight: 1.1, glow: 2.5 };

const cloneOwn = (obj) => {
  const c = obj.clone();
  c.traverse((n) => {
    if (!n.isMesh) return;
    n.castShadow = n.receiveShadow = true;
    n.material = n.material.clone(); // own emissive, to pulse per pool
  });
  return c;
};
const materialsOf = (obj) => {
  const list = [];
  obj.traverse((n) => n.isMesh && list.push(n.material));
  return list;
};

export function MudPoolControls() {
  useControls("mud pool", {
    every: { value: MUD.every, min: 1, max: 10, step: 0.1, label: "spits every (s)", onChange: (v) => (MUD.every = v) },
    warn: { value: MUD.warn, min: 0.2, max: 2, step: 0.05, label: "warning (s)", onChange: (v) => (MUD.warn = v) },
    height: { value: MUD.height, min: 0.5, max: 5, step: 0.1, label: "spit height", onChange: (v) => (MUD.height = v) },
    flight: { value: MUD.flight, min: 0.4, max: 2.5, step: 0.05, label: "glob flight (s)", onChange: (v) => (MUD.flight = v) },
    glow: { value: MUD.glow, min: 1, max: 6, step: 0.1, label: "warning glow", onChange: (v) => (MUD.glow = v) },
  });
  return null;
}

export default function HazardMudPool({ position }) {
  const gltf = useGLTF(URL);
  const parts = useMemo(() => {
    const base = gltf.scene.getObjectByName("pool_base").clone();
    base.traverse((n) => n.isMesh && (n.castShadow = n.receiveShadow = true));
    const mud = cloneOwn(gltf.scene.getObjectByName("pool_mud"));
    const blob = cloneOwn(gltf.scene.getObjectByName("pool_blob"));
    mud.position.set(0, 0, 0);
    blob.position.set(0, 0, 0);
    // red hot: the baked crack glow is too faint at this size, so the whole
    // glob glows through its mud texture
    materialsOf(blob).forEach((m) => {
      m.emissiveMap = null;
      m.emissive = new THREE.Color("#ff5a18");
      m.emissiveIntensity = 1.4;
    });
    const drops = Array.from({ length: DROPS }, () => blob.clone());
    return { base, mud, blob, drops, mudMats: materialsOf(mud), glow: glowMaterial() };
  }, [gltf]);
  const glow0 = useMemo(() => parts.mudMats.map((m) => m.emissiveIntensity ?? 1), [parts]);
  const offset = useMemo(() => cellPhase(position) * 7.3, [position]);
  const dropDirs = useMemo(
    () => Array.from({ length: DROPS }, (_, i) => {
      const a = (i / DROPS) * Math.PI * 2 + cellPhase([position[0] + i, position[1], position[2]]) * 0.8;
      return new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
    }),
    [position]
  );
  const mudRef = useRef();
  const blobRef = useRef();
  const dropRefs = useRef([]);

  useFrame(({ clock }) => {
    const { every, warn, height, flight, glow } = MUD;
    const splash = 0.35;
    const period = every + warn + flight + splash;
    const t = (clock.elapsedTime + offset) % period;
    const time = clock.elapsedTime + offset;

    // Mud surface: a slow simmer, then the swell before a spit
    const tWarn = t - every; // 0..warn during the warning
    const swell = tWarn > 0 && tWarn < warn ? tWarn / warn : 0;
    const simmer = 0.5 + 0.5 * Math.sin(time * 2.3) * Math.sin(time * 0.7);
    if (mudRef.current) {
      mudRef.current.position.y = MUD_Y + 0.006 * simmer + 0.025 * swell * swell;
      mudRef.current.scale.set(1, 1 + 0.6 * swell, 1);
    }
    const g = 1 + 0.25 * simmer + (glow - 1) * swell * swell;
    parts.mudMats.forEach((m, i) => (m.emissiveIntensity = glow0[i] * g));
    const tAfter = t - every - warn; // fades as the glob leaves
    parts.glow.opacity = 0.06 * simmer + (swell > 0 ? 0.85 * swell * swell : tAfter >= 0 && tAfter < 0.4 ? 0.85 * (1 - tAfter / 0.4) : 0);

    // The glob: rises out of the mud during the warning, flies, falls back
    const tFly = t - every - warn; // 0..flight in the air
    const blob = blobRef.current;
    if (blob) {
      if (swell > 0) {
        const s = BLOB * 0.5 * swell;
        blob.scale.set(s, s * 0.7, s);
        blob.position.set(0, MUD_Y + 0.02, 0);
      } else if (tFly >= 0 && tFly < flight) {
        const u = tFly / flight;
        blob.position.set(0, MUD_Y + 4 * height * u * (1 - u), 0);
        const stretch = 1 + 0.35 * Math.abs(1 - 2 * u); // stretched fast, round at the top
        blob.scale.set(BLOB / Math.sqrt(stretch), BLOB * stretch, BLOB / Math.sqrt(stretch));
        blob.rotation.y = time * 3;
      } else {
        blob.scale.setScalar(0);
      }
    }

    // Splash: droplets thrown out round the rim as the glob lands
    const tSplash = t - every - warn - flight;
    dropRefs.current.forEach((d, i) => {
      if (!d) return;
      if (tSplash >= 0 && tSplash < splash) {
        const u = tSplash / splash;
        const dir = dropDirs[i];
        d.position.set(dir.x * 0.32 * u, MUD_Y + 0.35 * u * (1 - u) * 4 * (0.6 + 0.4 * (i % 2)), dir.z * 0.32 * u);
        d.scale.setScalar(0.5 * (1 - u));
      } else d.scale.setScalar(0);
    });

    // Scalded: on the tile from the spit until the splash settles
    if (tFly >= 0 && ballOn(position, REACH)) killBall("mud");
  });

  return (
    <group>
      <primitive object={parts.base} />
      <group ref={mudRef} position={[0, MUD_Y, 0]}>
        <primitive object={parts.mud} />
      </group>
      <mesh geometry={glowGeometry} material={parts.glow} position={[0, MUD_Y + 0.03, 0]} renderOrder={2} />
      <group ref={blobRef} scale={0}>
        <primitive object={parts.blob} />
      </group>
      {parts.drops.map((d, i) => (
        <group key={i} ref={(r) => (dropRefs.current[i] = r)}>
          <primitive object={d} />
        </group>
      ))}
    </group>
  );
}
