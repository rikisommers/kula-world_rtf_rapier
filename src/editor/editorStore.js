// In-game level editor state (issue #22).
//
// blocks: the level being edited, in the src/levels format:
//   [x, y, z, type, material, hasCoin, options?]
// Every change goes through edit(), which keeps undo / redo history and
// autosaves to localStorage, so a reload doesn't lose work.
import { create } from "zustand";

const STORAGE = "kula-editor-level";
const HISTORY = 200;
const key = (x, y, z) => `${x},${y},${z}`;
export const cellKey = (b) => key(b[0], b[1], b[2]);
export const START = [0, -1, 0]; // the ball starts on top of this block

// A fresh level: a 3x3 pad round the start
export const blankLevel = () => {
  const out = [];
  for (let x = -1; x <= 1; x++) for (let z = -1; z <= 1; z++) out.push([x, -1, z, "cube", "c", false]);
  return out;
};

const load = () => {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE));
    if (saved?.blocks?.length) return saved;
  } catch {
    /* nothing saved */
  }
  return null;
};
const saved = load();

const useEditor = create((set, get) => ({
  editing: false,
  // what's being built (#42): a level, or a special stage (stageStore.js)
  mode: saved?.mode === "stage" ? "stage" : "level",
  stageTest: false, // playing the stage from the builder: come back after
  blocks: saved?.blocks ?? blankLevel(),
  themeId: saved?.themeId ?? "sand",
  source: saved?.source ?? null, // level id the work started from
  past: [],
  future: [],
  selected: null, // [x, y, z] of the selected block
  linking: null, // first warp block picked when linking a pair
  // Artist tools (PR #33): the active tool, the block brush, the aspect
  // brush, and the height of the build grid for starting blocks in open space
  tool: "draw", // select | draw | erase | paint | aspect
  material: saved?.material ?? "s",
  aspect: "coin",
  layer: -1, // y of the build grid's cells
  stroke: false, // inside a drag stroke: edits merge into one undo step
  // Switches brush (#48): which switch the Switches aspects put on a block,
  // and how a slide / turn moves it (the toolbar's Switch panel)
  sw: { name: "A", move: [0, 0, -1], axis: "y", quarters: 1, pivot: null },

  setEditing: (editing) => set({ editing, linking: null }),
  setMode: (mode) => {
    set({ mode, selected: null, linking: null });
    get().save();
  },
  setTheme: (themeId) => {
    set({ themeId });
    get().save();
  },
  select: (selected) => set({ selected }),
  setTool: (tool) => set({ tool, linking: null }),
  setMaterial: (material) => {
    set({ material });
    get().save();
  },
  setAspect: (aspect) => set({ aspect, tool: "aspect" }),
  setSw: (patch) => set((s) => ({ sw: { ...s.sw, ...patch }, notice: null })),
  notice: null, // a one-line message for the status bar
  setLayer: (layer) => set({ layer: Math.max(-30, Math.min(30, layer)) }),
  // A drag stroke: the first change pushes one undo step, the rest join it
  beginStroke: () => set({ stroke: "new" }),
  endStroke: () => set({ stroke: false }),

  // Replace the level (load / start from a level): undoable
  replace: (blocks, extra = {}) => get().edit(() => blocks.map((b) => [...b]), extra),

  // Apply fn(blocks copy) -> new blocks, with history
  edit: (fn, extra = {}) => {
    const { blocks, past } = get();
    const next = fn(blocks.map((b) => [...b]));
    if (!next) return;
    const { stroke } = get();
    if (stroke === "open") set({ blocks: next, future: [], ...extra }); // same undo step as the stroke's first change
    else set({ blocks: next, past: [...past.slice(-HISTORY + 1), blocks], future: [], ...extra, ...(stroke ? { stroke: "open" } : {}) });
    get().save();
  },
  undo: () => {
    const { past, blocks, future } = get();
    if (!past.length) return;
    set({ blocks: past.at(-1), past: past.slice(0, -1), future: [blocks, ...future] });
    get().save();
  },
  redo: () => {
    const { past, blocks, future } = get();
    if (!future.length) return;
    set({ blocks: future[0], past: [...past, blocks], future: future.slice(1) });
    get().save();
  },
  save: () => {
    const { blocks, themeId, source, material, mode } = get();
    try {
      localStorage.setItem(STORAGE, JSON.stringify({ blocks, themeId, source, material, mode }));
    } catch {
      /* storage full or off: the editor still works */
    }
  },

  // ---------------------------------------------------------------- edits
  add: (cell, material) =>
    get().edit((bs) => {
      if (bs.some((b) => cellKey(b) === key(...cell))) return null;
      return [...bs, [...cell, "cube", material, false]];
    }),
  remove: (cell) =>
    get().edit((bs) => {
      if (key(...cell) === key(...START)) return null; // the ball needs its start block
      const next = bs.filter((b) => cellKey(b) !== key(...cell));
      return next.length === bs.length ? null : next;
    }, { selected: null }),
  paint: (cell, material) =>
    get().edit((bs) => {
      const b = bs.find((b) => cellKey(b) === key(...cell));
      if (!b || b[4] === material) return null;
      b[4] = material;
      return bs;
    }),
  // Toggles on the selected block
  // Per-block option (the 7th field): set `name` to `value`, or clear it if it
  // already has that value. Used for supply drops (#30), rations (#31).
  toggleOption: (cell, name, value) =>
    get().edit((bs) => {
      const b = bs.find((b) => cellKey(b) === key(...cell));
      if (!b) return null;
      while (b.length < 6) b.push(false);
      const opts = { ...(b[6] ?? {}) };
      if (opts[name] === value) delete opts[name];
      else opts[name] = value;
      if (Object.keys(opts).length) b[6] = opts;
      else b.length = 6;
      return bs;
    }),
  // Set several options at once; an undefined value clears that option
  setOptions: (cell, patch) =>
    get().edit((bs) => {
      const b = bs.find((b) => cellKey(b) === key(...cell));
      if (!b) return null;
      while (b.length < 6) b.push(false);
      const opts = { ...(b[6] ?? {}) };
      for (const [k, v] of Object.entries(patch)) {
        if (v === undefined) delete opts[k];
        else opts[k] = v;
      }
      if (Object.keys(opts).length) b[6] = opts;
      else b.length = 6;
      return bs;
    }),
  toggleCoin: (cell) =>
    get().edit((bs) => {
      const b = bs.find((b) => cellKey(b) === key(...cell));
      if (!b || b[3] !== "cube") return null;
      b[5] = !b[5];
      return bs;
    }),
  toggleType: (cell, type) =>
    get().edit((bs) => {
      const b = bs.find((b) => cellKey(b) === key(...cell));
      if (!b) return null;
      const on = b[3] !== type;
      if (on && type === "end") bs.forEach((o) => o[3] === "end" && (o[3] = "cube")); // one end per level
      b[3] = on ? type : "cube";
      if (on) b[5] = false; // keys and the end carry no coin
      return bs;
    }),
  // Make `cell` the start: shift the whole level so it sits at START
  setStart: (cell) => {
    const [dx, dy, dz] = [START[0] - cell[0], START[1] - cell[1], START[2] - cell[2]];
    if (!dx && !dy && !dz) return;
    get().edit((bs) => bs.map((b) => {
      let o = b[6]?.warpTo ? { ...b[6], warpTo: [b[6].warpTo[0] + dx, b[6].warpTo[1] + dy, b[6].warpTo[2] + dz] } : b[6];
      if (o?.turn) o = { ...o, turn: { ...o.turn, pivot: [o.turn.pivot[0] + dx, o.turn.pivot[1] + dy, o.turn.pivot[2] + dz] } }; // #48
      const moved = [b[0] + dx, b[1] + dy, b[2] + dz, ...b.slice(3, 6)];
      return o ? [...moved, o] : moved;
    }), { selected: [...START] });
  },
  // Warp pairs: link a to b both ways (the game otherwise cycles through
  // every warp block in level order)
  link: (a, b) =>
    get().edit((bs) => {
      const A = bs.find((x) => cellKey(x) === key(...a));
      const B = bs.find((x) => cellKey(x) === key(...b));
      if (!A || !B || A === B) return null;
      const setTo = (blk, to) => {
        while (blk.length < 6) blk.push(false);
        blk[6] = { ...(blk[6] ?? {}), warpTo: [...to] };
      };
      setTo(A, b);
      setTo(B, a);
      return bs;
    }, { linking: null }),
}));

if (import.meta.env?.DEV) window.__editor = useEditor; // poke at it from the console

export default useEditor;

// Level JSON as written to a file or the clipboard: the block list, plus
// the theme it was made for. load accepts this or a bare block array.
export const toJSON = (blocks, themeId) =>
  JSON.stringify({ theme: themeId, blocks }, null, 0).replace(/\],\[/g, "],\n  [");

export const fromJSON = (text) => {
  const data = JSON.parse(text);
  const blocks = Array.isArray(data) ? data : data.blocks;
  if (!Array.isArray(blocks) || !blocks.every((b) => Array.isArray(b) && b.length >= 5 && b.slice(0, 3).every(Number.isInteger)))
    throw new Error("not a level: expected [[x, y, z, type, material, ...], ...]");
  return { blocks, themeId: Array.isArray(data) ? null : data.theme };
};
