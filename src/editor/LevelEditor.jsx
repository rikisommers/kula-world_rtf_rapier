// In-game level editor (issue #22). Shown instead of the level while editing
// (toggle with the ` key, or "edit level" in Leva's level folder).
//
// Mouse, pointing at a block face (the cursor snaps to it):
//   click             add a block of the palette material on that face
//   shift-click       remove the block
//   alt-click         select the block (for the toggles in the editor panel)
//   drag              orbit; right-drag pans; wheel zooms
// Keys: P paint the pointed-at block, T play-test from it, Delete removes the
// selected block, cmd/ctrl-Z undo, shift-cmd/ctrl-Z (or ctrl-Y) redo.
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { useThree } from "@react-three/fiber";
import { OrbitControls, Line } from "@react-three/drei";
import { Physics } from "@react-three/rapier";
import { useControls, button } from "leva";
import Block from "../Block.jsx";
import useGame, { playerTracker } from "../stores/useGame.jsx";
import { LEVELS } from "../levels/index.js";
import { THEMES } from "../levels/themes.js";
import { measureLevel } from "../levels/difficulty.js";
import useEditor, { cellKey, START, blankLevel, toJSON, fromJSON } from "./editorStore.js";

// Every block material, by name (the codes in Level.jsx / BlockCube.jsx)
export const MATERIALS = {
  original: "c",
  sand: "s",
  dirt: "d",
  tarmac: "t",
  grass: "m",
  "long grass": "h",
  moss: "o",
  mud: "u",
  "cracked ice": "i",
  "slippery ice": "k",
  water: "w",
  lava: "l",
  "lava flow": "f",
  glass: "q",
  wood: "n",
  random: "r",
  warp: "v",
  "spike strip": "x",
  "pit trap": "p",
  "buried mine": "b",
  "clay brick (breakable)": "y",
  "red brick (breakable)": "j",
  "thin ice (breakable)": "a",
};
const NAME = Object.fromEntries(Object.entries(MATERIALS).map(([n, c]) => [c, n]));

// Palette: the theme's blocks first, then the rest
const paletteFor = (themeId) => {
  const own = Object.values(THEMES[themeId]?.blocks ?? {});
  const first = own.map((c) => [`★ ${NAME[c] ?? c}`, c]);
  const rest = Object.entries(MATERIALS).filter(([, c]) => !own.includes(c));
  return Object.fromEntries([...first, ...rest]);
};

// Translate a level so `cell` sits on the start block (the ball always starts there)
const startFrom = (blocks, cell) => {
  const d = [START[0] - cell[0], START[1] - cell[1], START[2] - cell[2]];
  return blocks.map((b) => {
    const moved = [b[0] + d[0], b[1] + d[1], b[2] + d[2], ...b.slice(3, 6)];
    if (b[6]?.warpTo) moved[6] = { ...b[6], warpTo: b[6].warpTo.map((v, i) => v + d[i]) };
    else if (b[6]) moved[6] = b[6];
    return moved;
  });
};

const download = (name, text) => {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
};

const unitBox = new THREE.BoxGeometry(1, 1, 1);
const crateMarker = new THREE.BoxGeometry(0.5, 0.35, 0.42);
const rationMarker = new THREE.CylinderGeometry(0.12, 0.12, 0.12, 16);
const rationMaterial = new THREE.MeshStandardMaterial({ color: "#6b6a3a", roughness: 0.7, metalness: 0.3 });
const crateGunMaterial = new THREE.MeshStandardMaterial({ color: "#a9835a", roughness: 0.9 });
const crateAmmoMaterial = new THREE.MeshStandardMaterial({ color: "#8f7a4e", roughness: 0.9 });
const pickMaterial = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false });
const _m = new THREE.Matrix4();

export default function LevelEditor() {
  const blocks = useEditor((s) => s.blocks);
  const selected = useEditor((s) => s.selected);
  const linking = useEditor((s) => s.linking);
  const themeId = useEditor((s) => s.themeId);
  const ed = useEditor.getState;
  const loadLevel = useGame((s) => s.loadLevel);
  const levelId = useGame((s) => s.levelId);
  const [hover, setHover] = useState(null); // { cell, target }
  const hoverRef = useRef(null);
  hoverRef.current = hover;
  const pick = useRef();
  const { camera } = useThree();

  // Keep pickups and hazards from reacting to a ball that isn't there
  useEffect(() => {
    const saved = { ...playerTracker };
    Object.assign(playerTracker, { x: 1e6, y: 1e6, z: 1e6 });
    return () => Object.assign(playerTracker, saved);
  }, []);

  // Start from the current level the first time the editor opens
  useEffect(() => {
    const s = ed();
    if (s.source === null) startFromLevel(levelId);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const startFromLevel = (id) => {
    const lv = LEVELS[id];
    const themeKey = Object.keys(THEMES).find((k) => THEMES[k] === lv?.theme) ?? ed().themeId;
    ed().replace(lv?.blocks ?? blankLevel(), { source: id, themeId: themeKey, selected: null });
    setPanel({ theme: themeKey });
  };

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

  const difficulty = useMemo(() => measureLevel(blocks), [blocks]);
  const selBlock = selected && blocks.find((b) => cellKey(b) === selected.join(","));

  // ---------------------------------------------------------------- panel
  const values = useRef();
  const [panel, setPanel] = useControls("editor", () => ({
    palette: { value: "s", options: paletteFor(ed().themeId) },
    theme: { value: ed().themeId, options: Object.keys(THEMES) },
    difficulty: { value: "", editable: false },
    selected: { value: "", editable: false },
    coin: button(() => ed().selected && ed().toggleCoin(ed().selected)),
    key: button(() => ed().selected && ed().toggleType(ed().selected, "key")),
    end: button(() => ed().selected && ed().toggleType(ed().selected, "end")),
    "gun drop": button(() => ed().selected && ed().toggleOption(ed().selected, "drop", "gun")),
    "ammo drop": button(() => ed().selected && ed().toggleOption(ed().selected, "drop", "ammo")),
    ration: { value: "can", options: ["can", "pouch", "cigs", "joint"] },
    "toggle ration": button(() => ed().selected && ed().toggleOption(ed().selected, "ration", values.current.ration)),
    "make start": button(() => ed().selected && ed().setStart(ed().selected)),
    "paint selected": button(() => ed().selected && ed().paint(ed().selected, values.current.palette)),
    "link warp…": button(() => {
      const s = ed().selected;
      const b = s && ed().blocks.find((x) => cellKey(x) === s.join(","));
      if (b?.[4] === "v") useEditor.setState({ linking: s });
    }),
    undo: button(() => ed().undo()),
    redo: button(() => ed().redo()),
    "play-test from selected": button(() => playTest(ed().selected ?? START)),
    "save (download)": button(() => download("level.json", toJSON(ed().blocks, ed().themeId))),
    "copy JSON": button(() => navigator.clipboard?.writeText(toJSON(ed().blocks, ed().themeId))),
    "load file…": button(() => openFile()),
    "paste JSON…": button(() => {
      const text = window.prompt("Paste level JSON");
      if (text) loadText(text);
    }),
    "start from current level": button(() => startFromLevel(useGame.getState().levelId === "edited" ? ed().source : useGame.getState().levelId)),
    "new blank level": button(() => ed().replace(blankLevel(), { source: "blank", selected: null })),
  }), [themeId]); // rebuilt when the theme changes, so the palette lists its blocks first
  values.current = panel;

  // theme picked in the panel -> the level's theme (loads set both)
  // (only on a real change: on mount the panel still holds the old theme)
  const lastTheme = useRef(panel.theme);
  useEffect(() => {
    if (panel.theme === lastTheme.current) return;
    lastTheme.current = panel.theme;
    if (panel.theme !== ed().themeId) ed().setTheme(panel.theme);
  }, [panel.theme]); // eslint-disable-line react-hooks/exhaustive-deps

  // palette follows the theme
  useEffect(() => {
    // leva can't swap a select's options in place: re-set the value so it stays valid
    if (values.current.theme !== themeId) {
      lastTheme.current = themeId; // a load changed it: show it, don't echo it back
      setPanel({ theme: themeId });
    }
    const own = Object.values(THEMES[themeId]?.blocks ?? {});
    if (own.length && !own.includes(values.current.palette)) setPanel({ palette: own[0] });
  }, [themeId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const m = difficulty;
    setPanel({ difficulty: m.solvable ? `${m.score} ${m.band} · par ${m.par}s · ${m.metrics.jumps} jumps` : `unsolvable: ${m.reason}` });
  }, [difficulty]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const b = selBlock;
    setPanel({
      selected: linking
        ? "linking: alt-click the other warp"
        : b
        ? `${b.slice(0, 3).join(", ")} ${NAME[b[4]] ?? b[4]}${b[3] !== "cube" ? ` · ${b[3]}` : ""}${b[5] ? " · coin" : ""}${b[6]?.warpTo ? ` → ${b[6].warpTo.join(",")}` : ""}${b[6]?.drop ? ` · ${b[6].drop} drop` : ""}${b[6]?.ration ? ` · ${b[6].ration}` : ""}`
        : "alt-click a block",
    });
  }, [selBlock, linking]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------------------------------------------------------------- load / play
  const loadText = (text) => {
    try {
      const { blocks: bs, themeId: t } = fromJSON(text);
      ed().replace(bs, { source: "file", selected: null, ...(t && THEMES[t] ? { themeId: t } : {}) });
      if (t && THEMES[t]) setPanel({ theme: t });
    } catch (err) {
      window.alert(`Couldn't load that level: ${err.message}`);
    }
  };
  const openFile = () => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".json,application/json";
    input.onchange = () => input.files[0]?.text().then(loadText);
    input.click();
  };
  const playTest = (cell) => {
    const bs = ed().blocks;
    if (!bs.some((b) => cellKey(b) === cell.join(","))) return;
    LEVELS.edited = { name: "Edited", theme: THEMES[ed().themeId], blocks: startFrom(bs, cell) };
    ed().setEditing(false);
    loadLevel("edited");
  };

  // ---------------------------------------------------------------- keys
  useEffect(() => {
    const onKey = (e) => {
      if (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA") return;
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.code === "KeyZ") {
        e.preventDefault();
        e.shiftKey ? ed().redo() : ed().undo();
      } else if (mod && e.code === "KeyY") {
        e.preventDefault();
        ed().redo();
      } else if ((e.code === "Delete" || e.code === "Backspace") && ed().selected) ed().remove(ed().selected);
      else if (e.code === "KeyP" && hoverRef.current) ed().paint(hoverRef.current.cell, values.current.palette);
      else if (e.code === "KeyT" && hoverRef.current) playTest(hoverRef.current.cell);
      else if (e.code === "Escape") useEditor.setState({ linking: null, selected: null });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------------------------------------------------------------- pointer
  const cellOf = (e) => {
    const b = ed().blocks[e.instanceId];
    if (!b || !e.face) return null;
    const n = e.face.normal;
    return { cell: [b[0], b[1], b[2]], target: [b[0] + Math.round(n.x), b[1] + Math.round(n.y), b[2] + Math.round(n.z)] };
  };
  const onMove = (e) => {
    e.stopPropagation();
    const h = cellOf(e);
    if (h && (hover?.target.join() !== h.target.join() || hover?.cell.join() !== h.cell.join())) setHover(h);
  };
  const onClick = (e) => {
    e.stopPropagation();
    if (e.delta > 4) return; // that was an orbit drag
    const h = cellOf(e);
    if (!h) return;
    const s = ed();
    if (e.altKey) {
      if (s.linking) {
        const b = s.blocks.find((x) => cellKey(x) === h.cell.join(","));
        if (b?.[4] === "v") s.link(s.linking, h.cell);
        return;
      }
      s.select(h.cell);
    } else if (e.shiftKey) s.remove(h.cell);
    else s.add(h.target, values.current.palette);
  };

  // Warp links, drawn as lines between linked pairs
  const links = useMemo(
    () => blocks.filter((b) => b[6]?.warpTo).map((b) => [[b[0], b[1] + 0.6, b[2]], [b[6].warpTo[0], b[6].warpTo[1] + 0.6, b[6].warpTo[2]]]),
    [blocks]
  );

  return (
    <>
      <OrbitControls makeDefault target={centre} />
      <gridHelper args={[60, 60, "#888", "#ccc"]} position={[0, -1.5, 0]} />
      <Physics paused>
        {blocks.map((b) => (
          <Block
            key={`${cellKey(b)}:${b[3]}:${b[4]}:${b[5] ? 1 : 0}`}
            position={b.slice(0, 3)}
            blockType={b[3]}
            material={b[4]}
            hasCoin={b[5]}
          />
        ))}
        {/* ration blocks: a small khaki marker (the real item shows in play) */}
        {blocks.filter((b) => b[6]?.ration).map((b) => (
          <mesh key={`ration:${cellKey(b)}`} position={[b[0], b[1] + 0.56, b[2]]} geometry={rationMarker} material={rationMaterial} />
        ))}
        {/* drop blocks: a cardboard crate stands on top (the drone flies it in during play) */}
        {blocks.filter((b) => b[6]?.drop).map((b) => (
          <mesh key={`drop:${cellKey(b)}`} position={[b[0], b[1] + 0.68, b[2]]} geometry={crateMarker} material={b[6].drop === "gun" ? crateGunMaterial : crateAmmoMaterial} />
        ))}
      </Physics>

      <instancedMesh
        ref={pick}
        args={[unitBox, pickMaterial, 4096]}
        onPointerMove={onMove}
        onPointerOut={() => setHover(null)}
        onClick={onClick}
      />

      {/* start marker: the ball starts here, facing -z */}
      <mesh position={[START[0], START[1] + 0.9, START[2]]}>
        <coneGeometry args={[0.25, 0.6, 16]} />
        <meshBasicMaterial color="#2ecc71" />
      </mesh>
      <mesh position={[START[0], START[1] + 0.62, START[2] - 0.45]} rotation={[-Math.PI / 2, 0, 0]}>
        <coneGeometry args={[0.12, 0.3, 12]} />
        <meshBasicMaterial color="#2ecc71" />
      </mesh>

      {hover && (
        <>
          {/* where a click adds a block */}
          <mesh position={hover.target}>
            <boxGeometry args={[1.02, 1.02, 1.02]} />
            <meshBasicMaterial color="#38bdf8" transparent opacity={0.25} depthWrite={false} />
          </mesh>
          <lineSegments position={hover.target}>
            <edgesGeometry args={[new THREE.BoxGeometry(1.02, 1.02, 1.02)]} />
            <lineBasicMaterial color="#0ea5e9" />
          </lineSegments>
          {/* the face pointed at */}
          <lineSegments position={hover.cell}>
            <edgesGeometry args={[new THREE.BoxGeometry(1.04, 1.04, 1.04)]} />
            <lineBasicMaterial color="#ffffff" />
          </lineSegments>
        </>
      )}
      {selected && (
        <lineSegments position={selected}>
          <edgesGeometry args={[new THREE.BoxGeometry(1.08, 1.08, 1.08)]} />
          <lineBasicMaterial color={linking ? "#a855f7" : "#facc15"} />
        </lineSegments>
      )}
      {links.map(([a, b], i) => (
        <Line key={i} points={[a, [(a[0] + b[0]) / 2, Math.max(a[1], b[1]) + 2, (a[2] + b[2]) / 2], b]} color="#a855f7" lineWidth={2} dashed dashSize={0.3} gapSize={0.2} />
      ))}
    </>
  );
}
