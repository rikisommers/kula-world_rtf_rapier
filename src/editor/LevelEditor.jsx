// In-game level editor (issue #22, artist tools from PR #33). Shown instead
// of the level while editing (toggle with the ` key). The game HUD is
// replaced by the editor toolbar (EditorToolbar.jsx).
//
// Tools work like brushes in an image editor:
//   Select (V)  click a block to select it; drag orbits
//   Draw   (B)  click or drag to lay blocks of the brush material, on the
//               face you point at, or on the build grid in open space
//   Erase  (E)  click or drag to remove blocks
//   Paint  (G)  click or drag to change blocks to the brush material
//   Aspect (A)  click to toggle the aspect brush (coin, key, end, drops...)
//               on a block; drag to give it to every block along the stroke
// A stroke stays on the plane of the first face it touched (so a drag that
// starts on a top face keeps building at that height, out over open space),
// and undoes as one step. Hold Shift to keep a stroke to a straight line
// along the first direction it moves (#52). Drawing on a block's top moves
// the build grid up to that height, so the next blocks in open space go in
// there too; a guide line from the cursor to the ground shows the height.
// Raise the grid above the level ([ ]) to draw on it from above: while the
// grid is nearer than the blocks under the cursor, the cursor stays on it. With a brush tool, right-drag orbits, middle-drag pans, the
// wheel zooms, and holding Space lets the left button orbit. [ and ] move
// the build grid down / up a level. T play-tests from the block under the
// cursor, cmd/ctrl-Z undo, shift-cmd/ctrl-Z (or ctrl-Y) redo, Delete removes
// the selected block, Esc clears the selection.
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { useThree, useFrame } from "@react-three/fiber";
import { OrbitControls, Line, Html } from "@react-three/drei";
import { Physics } from "@react-three/rapier";
import Block from "../Block.jsx";
import useGame, { playerTracker } from "../stores/useGame.jsx";
import useEditor, { cellKey, START, sliceOf } from "./editorStore.js";
import { aspectById } from "./aspects.js";
import { startFromLevel, playTest } from "./actions.js";

const unitBox = new THREE.BoxGeometry(1, 1, 1);
const pickMaterial = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false });
const _m = new THREE.Matrix4();
// aspect markers: what a block carries, drawn on top of it
const crateMarker = new THREE.BoxGeometry(0.5, 0.35, 0.42);
const crateGunMaterial = new THREE.MeshStandardMaterial({ color: "#a9835a", roughness: 0.9 });
const crateAmmoMaterial = new THREE.MeshStandardMaterial({ color: "#8f7a4e", roughness: 0.9 });
const rationMarker = new THREE.CylinderGeometry(0.12, 0.12, 0.12, 16);
const rationMaterial = new THREE.MeshStandardMaterial({ color: "#6b6a3a", roughness: 0.7, metalness: 0.3 });
const gateMarker = new THREE.TorusGeometry(0.4, 0.05, 8, 32);
const gateMaterials = { tube: new THREE.MeshBasicMaterial({ color: "#3fe0ff" }), downhill: new THREE.MeshBasicMaterial({ color: "#8dff5a" }) };

const TOOL_COLOR = { draw: "#38bdf8", erase: "#ef4444", paint: "#f59e0b", aspect: "#a855f7", select: "#facc15" };
export const TOOL_KEYS = { KeyV: "select", KeyB: "draw", KeyE: "erase", KeyG: "paint", KeyA: "aspect" };

// Plane of a cell face: the face of `cell` on the side `normal` points to
const facePlane = (cell, normal) => {
  const n = new THREE.Vector3(...normal);
  const p = new THREE.Vector3(...cell).addScaledVector(n, 0.5);
  return new THREE.Plane().setFromNormalAndCoplanarPoint(n, p);
};

export default function LevelEditor() {
  const blocks = useEditor((s) => s.blocks);
  const selected = useEditor((s) => s.selected);
  const linking = useEditor((s) => s.linking);
  const tool = useEditor((s) => s.tool);
  const layer = useEditor((s) => s.layer);
  const ed = useEditor.getState;
  const levelId = useGame((s) => s.levelId);
  const [hover, setHover] = useState(null); // { cell, target, onGrid, normal }
  const hoverRef = useRef(null);
  hoverRef.current = hover;
  const pick = useRef();
  const { camera, gl } = useThree();
  if (import.meta.env?.DEV) window.__editorCam = camera; // tests aim at cells with it
  const [space, setSpace] = useState(false);

  // Keep pickups and hazards from reacting to a ball that isn't there
  useEffect(() => {
    const saved = { ...playerTracker };
    Object.assign(playerTracker, { x: 1e6, y: 1e6, z: 1e6 });
    return () => Object.assign(playerTracker, saved);
  }, []);

  // Start from the current level the first time the editor opens
  useEffect(() => {
    if (ed().source === null) startFromLevel(levelId);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Frame the level from above-behind when the editor opens or a level loads
  const source = useEditor((s) => s.source);
  const centre = useMemo(() => {
    const c = new THREE.Vector3();
    blocks.forEach((b) => c.add(new THREE.Vector3(b[0], b[1], b[2])));
    return c.divideScalar(Math.max(1, blocks.length)).round();
  }, [source]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    camera.position.set(centre.x + 6, centre.y + 9, centre.z + 10);
    camera.up.set(0, 1, 0);
    camera.lookAt(centre);
  }, [centre]); // eslint-disable-line react-hooks/exhaustive-deps

  // Invisible pick boxes, one instance per block
  useEffect(() => {
    const mesh = pick.current;
    blocks.forEach((b, i) => mesh.setMatrixAt(i, _m.makeTranslation(b[0], b[1], b[2])));
    mesh.count = blocks.length;
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [blocks]);

  // ---------------------------------------------------------------- keys
  useEffect(() => {
    const onKey = (e) => {
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
      const mod = e.metaKey || e.ctrlKey;
      const s = ed();
      if (e.code === "Space") {
        e.preventDefault();
        setSpace(true);
      } else if (mod && e.code === "KeyZ") {
        e.preventDefault();
        e.shiftKey ? s.redo() : s.undo();
      } else if (mod && e.code === "KeyY") {
        e.preventDefault();
        s.redo();
      } else if (mod) return;
      else if (TOOL_KEYS[e.code]) s.setTool(TOOL_KEYS[e.code]);
      else if (e.code === "BracketLeft") s.nudge(-1);
      else if (e.code === "BracketRight") s.nudge(1);
      else if (e.code === "KeyL") {
        // cycle the lock: off, y, x, z; a new lock starts at the cell under the cursor
        const next = { null: "y", y: "x", x: "z", z: null }[s.lock];
        const h = hoverRef.current;
        s.setLock(next, h ? (s.tool === "draw" ? h.target : h.cell ?? h.target) : null);
      }
      else if ((e.code === "Delete" || e.code === "Backspace") && s.selected) s.remove(s.selected);
      else if (e.code === "KeyT" && hoverRef.current?.cell) playTest(hoverRef.current.cell);
      else if (e.code === "Escape") useEditor.setState({ linking: null, selected: null });
    };
    const onUp = (e) => e.code === "Space" && setSpace(false);
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onUp);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onUp);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------------------------------------------------------------- pointing
  const ray = useMemo(() => new THREE.Raycaster(), []);
  const ndc = useMemo(() => new THREE.Vector2(), []);
  const aim = (clientX, clientY) => {
    const r = gl.domElement.getBoundingClientRect();
    ndc.set(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
  };
  // What the cursor is on: a block face (the block, and the empty cell in
  // front of that face) or, in open space, a cell of the build grid
  const hitAt = (clientX, clientY) => {
    aim(clientX, clientY);
    // Locked (#52): the cursor is on the slice's centre plane, and only on
    // its cells: a block there, or an empty cell to draw in
    const sl = sliceOf(ed());
    if (sl) {
      const n = [0, 0, 0];
      n[sl.axis] = 1;
      const at = [0, 0, 0];
      at[sl.axis] = sl.value;
      const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(new THREE.Vector3(...n), new THREE.Vector3(...at));
      const p = ray.ray.intersectPlane(plane, new THREE.Vector3());
      if (!p || p.distanceTo(camera.position) > 200) return null;
      const c = [p.x, p.y, p.z].map((v, i) => (i === sl.axis ? sl.value : Math.round(v)));
      const there = ed().blocks.some((b) => cellKey(b) === c.join(","));
      const toward = camera.position.getComponent(sl.axis) >= sl.value ? 1 : -1;
      const normal = n.map((v) => v * toward);
      return { cell: there ? c : null, target: c, onGrid: true, slice: plane, normal };
    }
    let h = ray.intersectObject(pick.current)[0];
    // Looking down with the grid raised above the blocks (#52): the grid is
    // nearer, so it takes the cursor and blocks go in at the grid's height,
    // over whatever is below. A block on or above the grid still wins.
    const lay0 = ed().layer;
    const gridHit = ray.ray.direction.y < 0 && ray.ray.intersectPlane(facePlane([0, lay0, 0], [0, -1, 0]), new THREE.Vector3());
    if (h && gridHit && gridHit.distanceTo(ray.ray.origin) < h.distance - 0.01) h = null;
    if (h?.face) {
      const b = ed().blocks[h.instanceId];
      if (b) {
        const n = h.face.normal;
        const normal = [Math.round(n.x), Math.round(n.y), Math.round(n.z)];
        return { cell: [b[0], b[1], b[2]], target: [b[0] + normal[0], b[1] + normal[1], b[2] + normal[2]], onGrid: false, normal };
      }
    }
    const lay = ed().layer;
    const g = ray.ray.intersectPlane(facePlane([0, lay, 0], [0, -1, 0]), new THREE.Vector3());
    if (!g || g.distanceTo(camera.position) > 200) return null;
    return { cell: null, target: [Math.round(g.x), lay, Math.round(g.z)], onGrid: true, normal: [0, 1, 0] };
  };
  // Inside a stroke: the cell under the cursor on the stroke's face plane.
  // Draw strokes lay blocks on the layer in front of that face; the others
  // work on the blocks whose faces make up that plane.
  const strokeHit = (clientX, clientY, st, shift) => {
    aim(clientX, clientY);
    const p = ray.ray.intersectPlane(st.plane, new THREE.Vector3());
    if (!p) return null;
    const c = [p.x, p.y, p.z].map((v, i) => (i === st.axis ? st.value : Math.round(v)));
    // Shift: a straight line. The first move off the start cell picks the
    // line's direction; the other in-plane coordinate stays at the start's.
    if (shift) {
      if (st.line === undefined) {
        const d = c.map((v, i) => (i === st.axis ? 0 : Math.abs(v - st.start[i])));
        const m = Math.max(...d);
        if (m > 0) st.line = d.indexOf(m);
      }
      c.forEach((_, i) => {
        if (i !== st.axis && i !== st.line) c[i] = st.start[i];
      });
    } else st.line = undefined;
    if (st.locked) return { cell: c, target: c, normal: st.normal }; // a slice: every tool works on its cells
    return st.tool === "draw" ? { cell: null, target: c, normal: st.normal } : { cell: c, target: c, normal: st.normal };
  };

  // Apply the tool at a hit
  const apply = (h, st) => {
    const s = ed();
    const exists = (c) => s.blocks.some((b) => cellKey(b) === c.join(","));
    if (st.tool === "draw") {
      if (!exists(h.target)) s.add(h.target, s.material);
      return;
    }
    if (!h.cell || !exists(h.cell)) return;
    if (st.tool === "erase") s.remove(h.cell);
    else if (st.tool === "paint") s.paint(h.cell, s.material);
    else if (st.tool === "aspect") {
      const a = aspectById(s.aspect);
      if (!a) return;
      const b = s.blocks.find((x) => cellKey(x) === h.cell.join(","));
      if (st.on === undefined) st.on = a.single ? true : !a.has(b); // the first block decides: give or take
      a.set(h.cell, st.on);
    }
  };

  const strokeRef = useRef(null); // { tool, plane, axis, value, normal, done, on }
  const brush = tool !== "select";

  useEffect(() => {
    const el = gl.domElement;
    const down = (e) => {
      if (e.button !== 0 || space) return;
      const s = ed();
      const h = hitAt(e.clientX, e.clientY);
      if (!h) return;
      if (s.tool === "select") {
        if (!h.cell) return;
        if (s.linking) {
          const b = s.blocks.find((x) => cellKey(x) === h.cell.join(","));
          if (b?.[4] === "v") s.link(s.linking, h.cell);
        } else s.select(h.cell);
        return;
      }
      if (s.tool !== "draw" && !h.cell && !h.slice) return; // locked: a stroke may start in an empty cell
      const axis = h.normal.findIndex((v) => v !== 0);
      const st = {
        tool: s.tool,
        // draw: the face pointed at (or the grid); others: the face of the first block
        plane: h.slice ?? (h.onGrid ? facePlane([0, s.layer, 0], [0, -1, 0]) : facePlane(h.cell, h.normal)),
        axis,
        value: h.slice ? h.target[axis] : s.tool === "draw" ? h.target[axis] : h.cell[axis],
        normal: h.normal,
        start: s.tool === "draw" || h.slice ? h.target : h.cell,
        locked: !!h.slice,
        done: new Set(),
      };
      // drawing on top of a block: the build grid moves up to that height
      if (s.tool === "draw" && !h.onGrid && h.normal[1] === 1 && s.layer !== h.target[1]) s.setLayer(h.target[1]);
      s.beginStroke();
      st.done.add((s.tool === "draw" || h.slice ? h.target : h.cell).join(","));
      apply(h, st);
      if (s.tool === "aspect" && aspectById(s.aspect)?.single) {
        s.endStroke(); // start / warp link: one click, no stroke
        return;
      }
      strokeRef.current = st;
      el.setPointerCapture?.(e.pointerId);
    };
    const move = (e) => {
      const st = strokeRef.current;
      if (st) {
        const h = strokeHit(e.clientX, e.clientY, st, e.shiftKey);
        if (!h) return;
        const k = (st.tool === "draw" || st.locked ? h.target : h.cell).join(",");
        setHover(h);
        if (st.done.has(k)) return;
        st.done.add(k);
        apply(h, st);
        return;
      }
      const h = hitAt(e.clientX, e.clientY);
      const prev = hoverRef.current;
      if (!h) prev && setHover(null);
      else if (prev?.target.join() !== h.target.join() || prev?.cell?.join() !== h.cell?.join()) setHover(h);
    };
    const up = () => {
      if (!strokeRef.current) return;
      strokeRef.current = null;
      ed().endStroke();
    };
    const leave = () => !strokeRef.current && setHover(null);
    el.addEventListener("pointerdown", down);
    el.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    el.addEventListener("pointerleave", leave);
    return () => {
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      el.removeEventListener("pointerleave", leave);
    };
  }, [gl, camera, space]); // eslint-disable-line react-hooks/exhaustive-deps

  // Warp links, drawn as lines between linked pairs
  const links = useMemo(
    () => blocks.filter((b) => b[6]?.warpTo).map((b) => [[b[0], b[1] + 0.6, b[2]], [b[6].warpTo[0], b[6].warpTo[1] + 0.6, b[6].warpTo[2]]]),
    [blocks]
  );

  // Mouse buttons: Select orbits with the left button; brushes keep it for
  // painting and orbit with the right button (or Space + left)
  const mouseButtons = brush && !space
    ? { LEFT: -1, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.ROTATE }
    : { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };

  const color = TOOL_COLOR[tool];
  // Locked (#52): blocks between the camera and the slice are cut away
  const lockAxis = useEditor((s) => sliceOf(s)?.axis ?? -1);
  const lockAt = useEditor((s) => sliceOf(s)?.value ?? 0);
  const slice = useMemo(() => (lockAxis < 0 ? null : { axis: lockAxis, value: lockAt }), [lockAxis, lockAt]);
  const [side, setSide] = useState(1);
  useFrame(() => {
    if (!slice) return;
    const s = camera.position.getComponent(slice.axis) >= slice.value ? 1 : -1;
    if (s !== side) setSide(s);
  });
  const shown = useMemo(() => (slice ? blocks.filter((b) => (b[slice.axis] - slice.value) * side <= 0) : blocks), [blocks, slice, side]);
  // the ground for the height guide: the lowest block, or the grid if lower
  const ground = useMemo(() => Math.min(layer, ...blocks.map((b) => b[1])), [blocks, layer]);
  const showAt = hover && (tool === "draw" || hover.slice ? hover.target : hover.cell);

  return (
    <>
      <OrbitControls makeDefault target={centre} mouseButtons={mouseButtons} />
      {/* build grid: lines on cell edges, under the layer new blocks go in open space */}
      {!slice && <gridHelper args={[60, 60, "#7c8794", "#c3cad1"]} position={[0.5, layer - 0.5, 0.5]} />}
      {slice && <SliceView slice={slice} side={side} />}
      <Physics paused>
        {shown.map((b) => (
          <Block
            key={`${cellKey(b)}:${b[3]}:${b[4]}:${b[5] ? 1 : 0}`}
            position={b.slice(0, 3)}
            blockType={cellKey(b) === START.join(",") && b[3] === "cube" && !b[5] && !b[6] ? "start" : b[3]}
            material={b[4]}
            hasCoin={b[5]}
          />
        ))}
      </Physics>

      <instancedMesh ref={pick} args={[unitBox, pickMaterial, 4096]} />

      {/* start marker: the ball starts here, facing -z */}
      <mesh position={[START[0], START[1] + 0.9, START[2]]}>
        <coneGeometry args={[0.25, 0.6, 16]} />
        <meshBasicMaterial color="#2ecc71" />
      </mesh>
      <mesh position={[START[0], START[1] + 0.62, START[2] - 0.45]} rotation={[-Math.PI / 2, 0, 0]}>
        <coneGeometry args={[0.12, 0.3, 12]} />
        <meshBasicMaterial color="#2ecc71" />
      </mesh>

      {showAt && tool === "draw" && <HeightGuide at={showAt} ground={ground} color={color} />}
      {showAt && (
        <>
          <mesh position={showAt}>
            <boxGeometry args={[1.02, 1.02, 1.02]} />
            <meshBasicMaterial color={color} transparent opacity={tool === "erase" ? 0.35 : 0.25} depthWrite={false} />
          </mesh>
          <lineSegments position={showAt}>
            <edgesGeometry args={[new THREE.BoxGeometry(1.03, 1.03, 1.03)]} />
            <lineBasicMaterial color={color} />
          </lineSegments>
        </>
      )}
      {selected && (
        <lineSegments position={selected}>
          <edgesGeometry args={[new THREE.BoxGeometry(1.08, 1.08, 1.08)]} />
          <lineBasicMaterial color={linking ? "#a855f7" : "#facc15"} />
        </lineSegments>
      )}
      {/* drop blocks: a cardboard crate stands on top (the drone flies it in during play) */}
      {blocks.filter((b) => b[6]?.drop).map((b) => (
        <mesh key={`drop:${cellKey(b)}`} position={[b[0], b[1] + 0.68, b[2]]} geometry={crateMarker} material={b[6].drop === "gun" ? crateGunMaterial : crateAmmoMaterial} />
      ))}
      {/* special stage gates (#42): a hoop on the block */}
      {blocks.filter((b) => b[6]?.special).map((b) => (
        <mesh key={`gate:${cellKey(b)}`} position={[b[0], b[1] + 0.95, b[2]]} geometry={gateMarker} material={gateMaterials[b[6].special] ?? gateMaterials.tube} />
      ))}
      {/* ration blocks: a small khaki marker (the real item shows in play) */}
      {blocks.filter((b) => b[6]?.ration).map((b) => (
        <mesh key={`ration:${cellKey(b)}`} position={[b[0], b[1] + 0.7, b[2]]} geometry={rationMarker} material={rationMaterial} />
      ))}
      {links.map(([a, b], i) => (
        <Line key={i} points={[a, [(a[0] + b[0]) / 2, Math.max(a[1], b[1]) + 2, (a[2] + b[2]) / 2], b]} color="#a855f7" lineWidth={2} dashed dashSize={0.3} gapSize={0.2} />
      ))}
    </>
  );
}

// Height guide (#52): a line from the cell the cursor is on down to the
// ground, with a mark where it lands and the height on a tag, so it's clear
// how high a new block goes
function HeightGuide({ at, ground, color }) {
  const drop = at[1] - ground;
  return (
    <>
      {drop > 0 && <Line points={[[at[0], at[1] - 0.5, at[2]], [at[0], ground - 0.5, at[2]]]} color={color} lineWidth={1.5} dashed dashSize={0.2} gapSize={0.12} />}
      {drop > 0 && (
        <mesh position={[at[0], ground - 0.49, at[2]]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[0.18, 0.26, 24]} />
          <meshBasicMaterial color={color} />
        </mesh>
      )}
      <Html position={[at[0] + 0.6, at[1] + 0.6, at[2]]} style={{ pointerEvents: "none" }}>
        <div style={{ background: color, color: "#111", font: "600 11px system-ui", padding: "1px 5px", borderRadius: 4, whiteSpace: "nowrap" }}>y {at[1]}</div>
      </Html>
    </>
  );
}

// The locked slice (#52): a grid on its far face, its outline, and a veil
// just beyond it that fades the blocks behind
const ROT = [[0, 0, Math.PI / 2], [0, 0, 0], [Math.PI / 2, 0, 0]]; // gridHelper (XZ) into the slice's plane
const VEIL = [[0, Math.PI / 2, 0], [-Math.PI / 2, 0, 0], [0, 0, 0]]; // planeGeometry (XY) likewise
function SliceView({ slice, side }) {
  const at = (d) => {
    const p = [0.5, 0.5, 0.5];
    p[slice.axis] = slice.value + d;
    return p;
  };
  return (
    <>
      <gridHelper args={[60, 60, "#7c8794", "#aeb7c0"]} position={at(-0.5 * side)} rotation={ROT[slice.axis]} />
      <mesh position={at(-0.55 * side)} rotation={VEIL[slice.axis]} renderOrder={10}>
        <planeGeometry args={[400, 400]} />
        <meshBasicMaterial color="#f6f4e8" transparent opacity={0.6} depthWrite={false} side={THREE.DoubleSide} />
      </mesh>
    </>
  );
}
