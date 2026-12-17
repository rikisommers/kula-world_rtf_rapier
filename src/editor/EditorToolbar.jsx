// Level editor toolbar (PR #33): replaces the game HUD while editing.
// Tools down the left like an image editor, the block brushes and aspect
// brushes beside them, file and level actions along the top, and the level's
// difficulty and the hovered / selected block along the bottom.
import { useMemo } from "react";
import useEditor, { cellKey } from "./editorStore.js";
import { ASPECTS } from "./aspects.js";
import { paletteFor, NAME, SWATCH, HAZARD, BREAKABLE, playTest, startFromLevel, newLevel, openFile, pasteJSON, download, copyJSON, exitEditor } from "./actions.js";
import { measureLevel, difficultyLabel } from "../levels/difficulty.js";
import { LEVELS } from "../levels/index.js";
import { THEMES } from "../levels/themes.js";
import useGame from "../stores/useGame.jsx";
import { startFromStage } from "./StageToolbar.jsx";

const TOOLS = [
  { id: "select", label: "Select", key: "V", icon: "➚" },
  { id: "draw", label: "Draw", key: "B", icon: "✎" },
  { id: "erase", label: "Erase", key: "E", icon: "⌫" },
  { id: "paint", label: "Paint", key: "G", icon: "◧" },
  { id: "aspect", label: "Aspect", key: "A", icon: "✦" },
];

const HINT = {
  select: "Click a block to select it · drag to orbit · Delete removes it",
  draw: "Click or drag to lay blocks on a face, or on the grid in open space · [ ] move the grid",
  erase: "Click or drag across blocks to remove them",
  paint: "Click or drag across blocks to change them to the brush",
  aspect: "Click a block to toggle the aspect · drag to give it along a row",
};

export default function EditorToolbar() {
  const tool = useEditor((s) => s.tool);
  const material = useEditor((s) => s.material);
  const aspect = useEditor((s) => s.aspect);
  const layer = useEditor((s) => s.layer);
  const themeId = useEditor((s) => s.themeId);
  const blocks = useEditor((s) => s.blocks);
  const selected = useEditor((s) => s.selected);
  const linking = useEditor((s) => s.linking);
  const sw = useEditor((s) => s.sw);
  const notice = useEditor((s) => s.notice);
  const canUndo = useEditor((s) => s.past.length > 0);
  const canRedo = useEditor((s) => s.future.length > 0);
  const levelId = useGame((s) => s.levelId);
  const ed = useEditor.getState;

  const palette = useMemo(() => paletteFor(themeId), [themeId]);
  const difficulty = useMemo(() => measureLevel(blocks), [blocks]);
  const groups = useMemo(() => [...new Set(ASPECTS.map((a) => a.group))], []);
  const sel = selected && blocks.find((b) => cellKey(b) === selected.join(","));
  const selText = sel
    ? [
        sel.slice(0, 3).join(", "),
        NAME[sel[4]] ?? sel[4],
        ...ASPECTS.filter((a) => a.has(sel)).map((a) => a.label.toLowerCase()),
      ].join(" · ")
    : "nothing selected";

  return (
    <div className="ed-ui">
      {/* ------------------------------------------------ top bar */}
      <div className="ed-top">
        <span className="ed-title">LEVEL EDITOR</span>
        <button disabled={!canUndo} onClick={() => ed().undo()} title="Undo (⌘Z)">↶ Undo</button>
        <button disabled={!canRedo} onClick={() => ed().redo()} title="Redo (⇧⌘Z)">↷ Redo</button>
        <span className="ed-sep" />
        <span className="ed-label">Grid</span>
        <button onClick={() => ed().setLayer(layer - 1)} title="Grid down ([)">▼</button>
        <span className="ed-num">{layer}</span>
        <button onClick={() => ed().setLayer(layer + 1)} title="Grid up (])">▲</button>
        <span className="ed-sep" />
        <span className="ed-label">Theme</span>
        <select value={themeId} onChange={(e) => ed().setTheme(e.target.value)}>
          {Object.keys(THEMES).map((t) => (
            <option key={t} value={t}>{t}</option>
          ))}
        </select>
        <span className="ed-sep" />
        <button className="ed-play" onClick={() => playTest()} title="Play from the start (T plays from the block under the cursor)">▶ Play</button>
        <span className="ed-grow" />
        <select value="" onChange={(e) => {
          const v = e.target.value;
          e.target.value = "";
          if (v.startsWith("stage:")) startFromStage(v.slice(6));
          else if (v === "new") newLevel();
          else startFromLevel(v);
        }} title="Start from a level, or make a special stage (#42)">
          <option value="" disabled>Start from…</option>
          <optgroup label="Levels">
            <option value="new">New blank level</option>
            {Object.entries(LEVELS).filter(([id]) => id !== "edited").map(([id, l]) => (
              <option key={id} value={id}>{l.name ?? id}</option>
            ))}
          </optgroup>
          <optgroup label="Special stages">
            <option value="stage:tube">Tube Run</option>
            <option value="stage:downhill">Downhill Race</option>
            <option value="stage:new:tube">New tube run</option>
            <option value="stage:new:downhill">New downhill</option>
          </optgroup>
        </select>
        <button onClick={() => useEditor.getState().setMode("stage")} title="Back to the special stage you were making">Stage ↪</button>
        <button onClick={openFile}>Open…</button>
        <button onClick={pasteJSON}>Paste</button>
        <button onClick={download}>Save</button>
        <button onClick={copyJSON}>Copy JSON</button>
        <button className="ed-exit" onClick={exitEditor} title="Back to the game (`)">✕ Exit</button>
      </div>

      {/* ------------------------------------------------ tools */}
      <div className="ed-tools">
        {TOOLS.map((t) => (
          <button key={t.id} className={tool === t.id ? "on" : ""} onClick={() => ed().setTool(t.id)} title={`${t.label} (${t.key})`}>
            <span className="ed-icon">{t.icon}</span>
            <span className="ed-key">{t.key}</span>
          </button>
        ))}
      </div>

      {/* ------------------------------------------------ brushes */}
      <div className="ed-panel">
        <div className="ed-head">Blocks</div>
        <div className="ed-swatches">
          {palette.map((m) => (
            <button
              key={m.code}
              className={`ed-swatch ${material === m.code ? "on" : ""} ${m.theme ? "theme" : ""}`}
              onClick={() => {
                ed().setMaterial(m.code);
                if (tool === "select" || tool === "erase" || tool === "aspect") ed().setTool("draw");
              }}
              title={m.name}
            >
              <span className="chip" style={{ background: SWATCH[m.code] }}>{HAZARD.has(m.code) ? "!" : BREAKABLE.has(m.code) ? "✕" : ""}</span>
              <span className="name">{m.name}</span>
            </button>
          ))}
        </div>
        <div className="ed-head">Aspects</div>
        {groups.map((g) => (
          <div key={g} className="ed-group">
            <div className="ed-sub">{g}</div>
            <div className="ed-aspects">
              {ASPECTS.filter((a) => a.group === g).map((a) => (
                <button key={a.id} className={tool === "aspect" && aspect === a.id ? "on" : ""} onClick={() => ed().setAspect(a.id)} title={a.hint ?? a.label}>
                  <span className="ed-aicon">{a.icon}</span>
                  {a.label}
                </button>
              ))}
            </div>
            {/* the Switch panel sits under the Switches brushes while one is in use (#48) */}
            {g === "Switches" && tool === "aspect" && ASPECTS.find((x) => x.id === aspect)?.group === "Switches" && <SwitchPanel sw={sw} />}
          </div>
        ))}
      </div>

      {/* ------------------------------------------------ status */}
      <div className="ed-status">
        <span className="ed-tool-name">{TOOLS.find((t) => t.id === tool)?.label}</span>
        <span>{notice ?? (linking ? "Linking: click the partner warp block" : HINT[tool])}</span>
        <span className="ed-grow" />
        <span>{selText}</span>
        <span className="ed-sep" />
        <span className={difficulty.solvable ? "" : "ed-bad"}>
          {difficulty.solvable ? `${difficultyLabel(difficulty)} · par ${difficulty.par}s` : `unsolvable: ${difficulty.reason}`}
        </span>
        <span className="ed-sep" />
        <span>{blocks.length} blocks · from {ed().source ?? levelId}</span>
      </div>
    </div>
  );
}

// Switches (#48): which switch the brush uses, and how slides and turns move
// their blocks. Buttons come in pairs: put a "Button on" and a "Button off"
// on the same switch.
export const SWITCH_NAMES = ["A", "B", "C", "D", "E", "F"];
export const SWITCH_COLOURS = { A: "#ff4a2e", B: "#2ea8ff", C: "#3ccf6e", D: "#c45cff", E: "#ff8a1e", F: "#ff5cc8" };

function SwitchPanel({ sw }) {
  const set = useEditor.getState().setSw;
  const num = (i) => (
    <input
      type="number"
      step={1}
      value={sw.move[i]}
      style={{ width: 42 }}
      onChange={(e) => set({ move: sw.move.map((v, k) => (k === i ? Math.round(+e.target.value || 0) : v)) })}
    />
  );
  return (
    <div className="ed-group">
      <div className="ed-head">Switch</div>
      <div className="ed-aspects">
        {SWITCH_NAMES.map((n) => (
          <button key={n} className={sw.name === n ? "on" : ""} onClick={() => set({ name: n })} style={{ borderLeft: `4px solid ${SWITCH_COLOURS[n]}` }}>
            {n}
          </button>
        ))}
      </div>
      <div className="ed-sub">Slides by (x y z)</div>
      <div style={{ display: "flex", gap: 4 }}>{num(0)}{num(1)}{num(2)}</div>
      <div className="ed-sub">Turns</div>
      <div className="ed-aspects">
        <select value={sw.axis} onChange={(e) => set({ axis: e.target.value })} title="axis">
          <option value="y">about y (flat)</option>
          <option value="x">about x</option>
          <option value="z">about z</option>
        </select>
        <select value={sw.quarters} onChange={(e) => set({ quarters: +e.target.value })} title="how far">
          <option value={1}>¼ turn</option>
          <option value={-1}>¼ turn back</option>
          <option value={2}>½ turn</option>
        </select>
      </div>
      <div className="ed-sub">Pivot: {sw.pivot ? sw.pivot.join(", ") : "none (Switches › Pivot, then click a block)"}</div>
    </div>
  );
}
