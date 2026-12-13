// Buried mine (sand hazard, code "b"): a patch of smoothed-over sand with a
// sliver of rusty plate and a frayed wire showing. That's the tell. Roll onto
// it and it clicks, then blows: flash, fireball, smoke and flying sand. Jump
// it or go round. One shot: it's a scorch mark until the level restarts.
// Model: public/hazard-mine.glb, baked from design/blender/kula_assets.blend.
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import { useGLTF } from "@react-three/drei";
import useGame from "./stores/useGame.jsx";
import { ballOn, killBall } from "./hazards.js";

const URL = "./hazard-mine.glb";
useGLTF.preload(URL);

const TRIGGER = 0.4; // ball centre this close to the tile centre sets it off
const FUSE = 0.18; // click ... boom
const TOP = 0.5;

// Shared blast pieces: soft round sprites for flash, fire and smoke
const softTexture = (() => {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d");
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, "rgba(255,255,255,1)");
  grad.addColorStop(0.35, "rgba(255,255,255,0.75)");
  grad.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
})();
const shard = new THREE.TetrahedronGeometry(1);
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

const FIRE = 7;
const SMOKE = 9;
const DEBRIS = 28;
const rand = (a, b) => a + Math.random() * (b - a);

export default function HazardMine({ position }) {
  const gltf = useGLTF(URL);
  const mine = useMemo(() => {
    const m = gltf.scene.getObjectByName("mine_static").clone();
    m.traverse((n) => {
      if (n.isMesh) n.receiveShadow = true;
    });
    return m;
  }, [gltf]);

  // per-blast materials (they fade independently of other mines)
  const mats = useMemo(
    () => ({
      flash: new THREE.SpriteMaterial({ map: softTexture, color: "#fff1c2", transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
      fire: new THREE.SpriteMaterial({ map: softTexture, color: "#ff7a1a", transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
      smoke: new THREE.SpriteMaterial({ map: softTexture, color: "#3d3833", transparent: true, depthWrite: false }),
      debris: new THREE.MeshStandardMaterial({ color: "#a07a4e", roughness: 1 }),
      scorch: new THREE.MeshBasicMaterial({ map: scorchTexture, transparent: true, depthWrite: false }),
    }),
    []
  );

  const state = useRef({ armed: true, fuse: -1, t: -1 }); // t = seconds since the blast
  const mineRef = useRef();
  const blast = useRef();
  const light = useRef();
  const flash = useRef();
  const scorch = useRef();
  const fire = useRef([]);
  const smoke = useRef([]);
  const debris = useRef([]);
  const parts = useMemo(
    () => ({
      fire: Array.from({ length: FIRE }, () => ({ dir: new THREE.Vector3(rand(-1, 1), rand(0.3, 1.2), rand(-1, 1)).normalize(), size: rand(0.25, 0.45) })),
      smoke: Array.from({ length: SMOKE }, () => ({ dir: new THREE.Vector3(rand(-1, 1), rand(0.6, 1.6), rand(-1, 1)).normalize(), size: rand(0.35, 0.6), rise: rand(0.6, 1.2) })),
      debris: Array.from({ length: DEBRIS }, () => ({ v: new THREE.Vector3(), p: new THREE.Vector3(), spin: new THREE.Vector3(), size: rand(0.02, 0.06) })),
    }),
    []
  );

  const reset = () => {
    state.current = { armed: true, fuse: -1, t: -1 };
    if (mineRef.current) mineRef.current.visible = true;
    if (blast.current) blast.current.visible = false;
    if (scorch.current) scorch.current.visible = false;
    if (light.current) light.current.intensity = 0;
  };
  const blocksSeed = useGame((s) => s.blocksSeed);
  useEffect(reset, [blocksSeed]); // eslint-disable-line react-hooks/exhaustive-deps

  const detonate = () => {
    state.current.t = 0;
    mineRef.current.visible = false;
    blast.current.visible = true;
    scorch.current.visible = true;
    parts.debris.forEach((d) => {
      d.p.set(rand(-0.15, 0.15), TOP + 0.05, rand(-0.15, 0.15));
      d.v.set(rand(-1, 1), 0, rand(-1, 1)).normalize().multiplyScalar(rand(1.2, 3.2));
      d.v.y = rand(3, 6.5);
      d.spin.set(rand(-12, 12), rand(-12, 12), rand(-12, 12));
    });
    killBall("blast");
  };

  useFrame((_, delta) => {
    const s = state.current;
    const dt = Math.min(delta, 1 / 30);
    if (s.armed && ballOn(position, TRIGGER)) {
      s.armed = false;
      s.fuse = FUSE;
      killBall("mine-click"); // the ball freezes on the plate
    }
    if (s.fuse > 0) {
      s.fuse -= dt;
      if (s.fuse <= 0) detonate();
    }
    if (s.t < 0) return;
    s.t += dt;
    const t = s.t;

    // flash: a white-hot ball that pops out and fades in a blink
    const f = Math.min(1, t / 0.09);
    flash.current.scale.setScalar(0.6 + 3.2 * f);
    mats.flash.opacity = Math.max(0, 1 - t / 0.22);
    light.current.intensity = Math.max(0, 60 * (1 - t / 0.35));

    // fireball: orange lobes that swell, rise and burn out to soot
    fire.current.forEach((m, i) => {
      if (!m) return;
      const p = parts.fire[i];
      const g = 1 - Math.exp(-t * 9);
      m.position.copy(p.dir).multiplyScalar(0.45 * g).setY(TOP + 0.25 + p.dir.y * 0.4 * g + t * 0.5);
      m.scale.setScalar(p.size * 2.4 * (0.4 + 1.1 * g));
    });
    mats.fire.opacity = Math.max(0, 1 - t / 0.55);
    mats.fire.color.setRGB(1, Math.max(0.15, 0.48 - t * 0.6), Math.max(0.02, 0.1 - t * 0.2));

    // smoke: grey billows that keep rising and thin out
    smoke.current.forEach((m, i) => {
      if (!m) return;
      const p = parts.smoke[i];
      const g = 1 - Math.exp(-t * 3);
      m.position.copy(p.dir).multiplyScalar(0.6 * g).setY(TOP + 0.3 + p.dir.y * 0.5 * g + t * p.rise);
      m.scale.setScalar(p.size * 2.6 * (0.5 + 1.4 * g));
    });
    mats.smoke.opacity = t < 0.15 ? t / 0.15 * 0.85 : Math.max(0, 0.85 * (1 - (t - 0.15) / 2.2));

    // debris: sand clods and grit thrown out and falling back
    debris.current.forEach((m, i) => {
      if (!m) return;
      const d = parts.debris[i];
      if (d.p.y > -2) {
        d.v.y -= 14 * dt;
        d.p.addScaledVector(d.v, dt);
      }
      m.position.copy(d.p);
      m.rotation.x += d.spin.x * dt;
      m.rotation.y += d.spin.y * dt;
      m.scale.setScalar(d.size);
    });

    if (t > 3) {
      blast.current.visible = false;
      s.t = -1;
    }
  });

  return (
    <group>
      <primitive ref={mineRef} object={mine} />
      <mesh ref={scorch} visible={false} material={mats.scorch} rotation={[-Math.PI / 2, 0, 0]} position={[0, TOP + 0.004, 0]}>
        <planeGeometry args={[1.05, 1.05]} />
      </mesh>
      <group ref={blast} visible={false}>
        <pointLight ref={light} color="#ffb060" intensity={0} distance={6} decay={2} position={[0, TOP + 0.5, 0]} />
        {parts.smoke.map((_, i) => (
          <sprite key={`s${i}`} ref={(m) => (smoke.current[i] = m)} material={mats.smoke} renderOrder={1} />
        ))}
        {parts.fire.map((_, i) => (
          <sprite key={`f${i}`} ref={(m) => (fire.current[i] = m)} material={mats.fire} renderOrder={2} />
        ))}
        <sprite ref={flash} material={mats.flash} position={[0, TOP + 0.3, 0]} renderOrder={3} />
        {parts.debris.map((_, i) => (
          <mesh key={`d${i}`} ref={(m) => (debris.current[i] = m)} geometry={shard} material={mats.debris} castShadow />
        ))}
      </group>
    </group>
  );
}
