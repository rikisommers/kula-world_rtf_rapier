// Level editor actions shared by the 3D editor and its toolbar (PR #33):
// the block list for the brush, loading / saving, and play-testing.
import useEditor, { cellKey, START, blankLevel, toJSON, fromJSON } from "./editorStore.js";
import useGame from "../stores/useGame.jsx";
import { LEVELS } from "../levels/index.js";
import { THEMES } from "../levels/themes.js";

const ed = useEditor.getState;

// Every block material by name (the codes in Level.jsx / BlockCube.jsx), with
// a swatch colour for the toolbar
export const MATERIALS = {
  original: ["c", "#9aa4ad"],
  sand: ["s", "#d9b77e"],
  dirt: ["d", "#8a6a48"],
  tarmac: ["t", "#4a4d52"],
  grass: ["m", "#5f9b3c"],
  "long grass": ["h", "#7fb24a"],
  moss: ["o", "#4f7a3a"],
  mud: ["u", "#5b4630"],
  "cracked ice": ["i", "#bfe3f2"],
  "slippery ice": ["k", "#9fd4ef"],
  water: ["w", "#3d8fd0"],
  lava: ["l", "#5a1d10"],
  "lava flow": ["f", "#f06a1d"],
  glass: ["q", "#7fbf9a"],
  wood: ["n", "#9b6b3d"],
  random: ["r", "#b9b9c9"],
  warp: ["v", "#5b3fd1"],
  "spike strip": ["x", "#6b6f75"],
  "pit trap": ["p", "#7a8a4a"],
  "buried mine": ["b", "#c9a46a"],
  // breakable: the rifle (#29) shoots them out
  "clay brick": ["y", "#b5653a"],
  "red brick": ["j", "#9c2f25"],
  "thin ice": ["a", "#d6f1fb"],
};
export const NAME = Object.fromEntries(Object.entries(MATERIALS).map(([n, [c]]) => [c, n]));
export const SWATCH = Object.fromEntries(Object.values(MATERIALS));
export const HAZARD = new Set(["x", "p", "b"]);
export const BREAKABLE = new Set(["y", "j", "a"]);

// Brush list: the theme's blocks first, then the rest
export const paletteFor = (themeId) => {
  const own = Object.values(THEMES[themeId]?.blocks ?? {});
  const all = Object.entries(MATERIALS).map(([name, [code]]) => ({ name, code, theme: own.includes(code) }));
  return [...all.filter((m) => m.theme), ...all.filter((m) => !m.theme)];
};

// Translate a level so `cell` sits on the start block (the ball always starts there)
export const startFrom = (blocks, cell) => {
  const d = [START[0] - cell[0], START[1] - cell[1], START[2] - cell[2]];
  return blocks.map((b) => {
    const moved = [b[0] + d[0], b[1] + d[1], b[2] + d[2], ...b.slice(3, 6)];
    if (b[6]?.warpTo) moved[6] = { ...b[6], warpTo: b[6].warpTo.map((v, i) => v + d[i]) };
    else if (b[6]) moved[6] = b[6];
    if (moved[6]?.turn) moved[6] = { ...moved[6], turn: { ...moved[6].turn, pivot: moved[6].turn.pivot.map((v, i) => v + d[i]) } }; // #48
    return moved;
  });
};

export const startFromLevel = (id) => {
  const lv = LEVELS[id];
  const themeKey = Object.keys(THEMES).find((k) => THEMES[k] === lv?.theme) ?? ed().themeId;
  ed().replace(lv?.blocks ?? blankLevel(), { source: id, themeId: themeKey, selected: null });
};

export const newLevel = () => ed().replace(blankLevel(), { source: "blank", selected: null });

export const loadText = (text) => {
  try {
    const { blocks: bs, themeId: t } = fromJSON(text);
    ed().replace(bs, { source: "file", selected: null, ...(t && THEMES[t] ? { themeId: t } : {}) });
  } catch (err) {
    window.alert(`Couldn't load that level: ${err.message}`);
  }
};

export const openFile = () => {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = ".json,application/json";
  input.onchange = () => input.files[0]?.text().then(loadText);
  input.click();
};

export const pasteJSON = () => {
  const text = window.prompt("Paste level JSON");
  if (text) loadText(text);
};

export const download = () => {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([toJSON(ed().blocks, ed().themeId)], { type: "application/json" }));
  a.download = "level.json";
  a.click();
  URL.revokeObjectURL(a.href);
};

export const copyJSON = () => navigator.clipboard?.writeText(toJSON(ed().blocks, ed().themeId));

// Play the level from `cell` (default: the start block)
export const playTest = (cell = START) => {
  const bs = ed().blocks;
  if (!bs.some((b) => cellKey(b) === cell.join(","))) return;
  LEVELS.edited = { name: "Edited", theme: THEMES[ed().themeId], blocks: startFrom(bs, cell) };
  ed().setEditing(false);
  useGame.getState().loadLevel("edited");
};

// Leave the editor for a fresh play of the current level
export const exitEditor = () => {
  ed().setEditing(false);
  useGame.getState().loadLevel(useGame.getState().levelId);
};
