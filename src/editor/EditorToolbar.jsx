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
  draw: "Click or drag to lay blocks · drag from a top keeps that height · Shift: straight line · [ ] raise or lower the grid to draw above the level",
  erase: "Click or drag across blocks to remove them",
  paint: "Click or drag across blocks to change them to the brush · Shift: straight line",
  aspect: "Click a block to toggle the aspect · drag to give it along a row",
};

export default function EditorToolbar() {
  const tool = useEditor((s) => s.tool);
  const material = useEditor((s) => s.material);
  const aspect = useEditor((s) => s.aspect);
  const layer = useEditor((s) => s.layer);
  const lock = useEditor((s) => s.lock);
  const sliceAt = useEditor((s) => (s.lock && s.lock !== "y" ? s.slice[s.lock] : s.layer));
  const themeId = useEditor((s) => s.themeId);
  const blocks = useEditor((s) => s.blocks);
  const selected = useEditor((s) => s.selected);
  const linking = useEditor((s) => s.linking);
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
        <span className="ed-label">{lock && lock !== "y" ? `Slice ${lock}` : "Grid"}</span>
        <button onClick={() => ed().nudge(-1)} title="Down / back ([)">▼</button>
        <span className="ed-num">{sliceAt}</span>
        <button onClick={() => ed().nudge(1)} title="Up / forward (])">▲</button>
        <span className="ed-label">Lock</span>
        {[null, "x", "y", "z"].map((a) => (
          <button key={a ?? "off"} className={lock === a ? "on" : ""} onClick={() => ed().setLock(a, ed().selected)} title={a ? `Edit only the ${a} = n slice (L cycles)` : "Edit anywhere"}>
            {a ? a.toUpperCase() : "Off"}
          </button>
        ))}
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
          </div>
        ))}
      </div>

      {/* ------------------------------------------------ status */}
      <div className="ed-status">
        <span className="ed-tool-name">{TOOLS.find((t) => t.id === tool)?.label}</span>
        <span>{linking ? "Linking: click the partner warp block" : lock ? `Locked to ${lock} = ${sliceAt} · [ ] move the slice · L next lock` : HINT[tool]}</span>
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
