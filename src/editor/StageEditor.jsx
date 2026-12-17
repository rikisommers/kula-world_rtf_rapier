// Stage mode of the level builder (issue #42), the 3D side: the stage being
// edited, as it looks in the game. "Ride" puts the camera on the track where
// the mouse is on the strip (StageToolbar.jsx); "overview" orbits the lot.
// The selected feature glows.
import * as THREE from "three";
import { useDeferredValue, useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import useStage from "./stageStore.js";
import { buildTrack, newFrame } from "../special/tracks.js";
import { StageScenery, coinGeometry, coinMaterial } from "../special/SpecialStage.jsx";

const markMaterial = new THREE.MeshBasicMaterial({ color: "#2dd4bf", transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthWrite: false });
const pickMaterial = new THREE.MeshBasicMaterial({ color: "#fde047", transparent: true, opacity: 0.55, depthWrite: false });
const pickGeometry = new THREE.SphereGeometry(0.7, 16, 12);

// Coins standing still (the game's spin and pickup live in SpecialStage)
function Coins({ track }) {
  const ref = useRef();
  useEffect(() => {
    const f = newFrame(), out = { pos: new THREE.Vector3(), up: new THREE.Vector3(), fwd: new THREE.Vector3() };
    const m = new THREE.Matrix4(), r = new THREE.Vector3(), back = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), q = new THREE.Quaternion();
    track.coins.forEach(([s, x, y], i) => {
      const o = track.place(s, x, y, f, out);
      r.crossVectors(o.fwd, o.up).normalize();
      m.makeBasis(r, o.up, back.copy(o.fwd).negate());
      q.setFromRotationMatrix(m);
      m.compose(o.pos, q, one);
      ref.current.setMatrixAt(i, m);
    });
    ref.current.instanceMatrix.needsUpdate = true;
  }, [track]);
  return <instancedMesh key={track.coins.length} ref={ref} args={[coinGeometry, coinMaterial, track.coins.length]} frustumCulled={false} />;
}

// Where a feature sits, for the glow round the selected one
function pickPoint(track, sel) {
  const row = sel && track.design[sel.list]?.[sel.i];
  if (!row || sel.list === "legs" || sel.list === "terraces") return null;
  const f = newFrame(), out = { pos: new THREE.Vector3(), up: new THREE.Vector3(), fwd: new THREE.Vector3() };
  const ranged = sel.list === "holes" || sel.list === "pits" || sel.list === "screws";
  const s = ranged ? (row[0] + row[1]) / 2 : row[0];
  const deg = track.kind === "tube" ? Math.PI / 180 : 1;
  const x = sel.list === "screws" ? 0 : ranged ? ((row[2] + row[3]) / 2) * deg : row[1] * deg;
  const ground = track.kind === "tube" ? 0 : track.surface(s);
  const y = sel.list === "coins" ? (track.kind === "tube" ? row[2] ?? 0.15 : ground + (row[2] ?? 0.15)) : ground;
  return track.place(s, x, y, f, out).pos.clone();
}

export default function StageEditor() {
  const design = useStage((s) => s.design);
  const view = useStage((s) => s.view);
  const selected = useStage((s) => s.selected);
  const late = useDeferredValue(design); // rebuild behind the edits, not on every one
  const last = useRef(null);
  const track = useMemo(() => {
    try {
      last.current = buildTrack(late);
    } catch {
      /* keep showing the last stage that built */
    }
    return last.current;
  }, [late]);
  const pick = useMemo(() => track && pickPoint(track, selected), [track, selected]);

  // a ring round the track where the mouse is on the strip
  const mark = useRef();
  const markGeometry = useMemo(
    () => (track?.kind === "tube" ? new THREE.RingGeometry(track.radius - 0.2, track.radius + 0.05, 48) : new THREE.PlaneGeometry((track?.width ?? 9) + 1, 0.25)),
    [track?.kind, track?.radius, track?.width]
  );

  const { camera, scene } = useThree();
  useEffect(() => {
    const before = scene.fog;
    scene.fog = null;
    return () => { scene.fog = before; };
  }, [scene]);
  const centre = useMemo(() => {
    if (!track) return new THREE.Vector3();
    const box = new THREE.Box3();
    const f = newFrame();
    for (let s = 0; s <= track.length; s += 10) box.expandByPoint(track.frame(s, f).p);
    return box.getCenter(new THREE.Vector3());
  }, [track]);
  const size = useMemo(() => {
    if (!track) return 100;
    const box = new THREE.Box3();
    const f = newFrame();
    for (let s = 0; s <= track.length; s += 10) box.expandByPoint(track.frame(s, f).p);
    return box.getSize(new THREE.Vector3()).length();
  }, [track]);
  useEffect(() => {
    if (view !== "overview") return;
    camera.up.set(0, 1, 0);
    camera.position.set(centre.x + size * 0.32, centre.y + size * 0.38, centre.z + size * 0.32);
    camera.lookAt(centre);
    camera.far = Math.max(camera.far, size * 4);
    camera.updateProjectionMatrix();
  }, [view, centre, size, camera]);

  const tmp = useMemo(() => ({ f: newFrame(), o: { pos: new THREE.Vector3(), up: new THREE.Vector3(), fwd: new THREE.Vector3() }, look: new THREE.Vector3(), m: new THREE.Matrix4(), r: new THREE.Vector3(), cam: null }), []);
  useFrame((_, dt) => {
    if (!track) return;
    const s = THREE.MathUtils.clamp(useStage.getState().cursor, 0, track.length);
    // the ring where the mouse is
    const ground = track.kind === "tube" ? 0 : track.surface(s);
    track.frame(s, tmp.f);
    if (mark.current) {
      if (track.kind === "tube") {
        mark.current.position.copy(tmp.f.p);
        mark.current.lookAt(tmp.look.copy(tmp.f.p).add(tmp.f.t));
      } else {
        const o = track.place(s, 0, ground - 0.45, tmp.f, tmp.o);
        mark.current.position.copy(o.pos);
        tmp.r.crossVectors(o.fwd, o.up);
        tmp.m.makeBasis(tmp.r, tmp.look.copy(o.fwd).negate(), o.up);
        mark.current.quaternion.setFromRotationMatrix(tmp.m);
      }
    }
    if (view !== "ride") return;
    // ride: behind and above the cursor, looking along the track
    const back = Math.max(0, s - 9);
    const c = track.place(back, 0, track.kind === "tube" ? 1.4 : track.surface(back) + 4, tmp.f, tmp.o);
    const want = c.pos.clone();
    const up = c.up.clone();
    const ahead = track.place(Math.min(track.length, s + 6), 0, track.kind === "tube" ? 0.2 : track.surface(Math.min(track.length, s + 6)), tmp.f, tmp.o).pos;
    if (!tmp.cam) tmp.cam = want.clone();
    tmp.cam.lerp(want, 1 - Math.exp(-10 * dt));
    camera.position.copy(tmp.cam);
    camera.up.lerp(up, 1 - Math.exp(-8 * dt)).normalize();
    camera.lookAt(ahead);
    if (camera.fov !== 70) { camera.fov = 70; camera.updateProjectionMatrix(); }
  });

  if (!track) return null;
  return (
    <group>
      <StageScenery track={track} />
      <Coins track={track} />
      <mesh ref={mark} geometry={markGeometry} material={markMaterial} renderOrder={2} />
      {pick && <mesh position={pick} geometry={pickGeometry} material={pickMaterial} renderOrder={3} />}
      {view === "overview" && <OrbitControls makeDefault target={centre} />}
    </group>
  );
}
