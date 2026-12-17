// Stage mode of the level builder (issue #42): make and change special stages.
//
// design: the stage being edited, in the stages/*.json format (see tracks.js).
// Every change goes through edit(), which keeps undo / redo history and
// autosaves to localStorage; the saved stage is playable as "edited", so a
// gate in a level can lead to it.
import { create } from "zustand";
import { STAGE_DESIGNS, setEditedStage, validStage } from "../special/tracks.js";

const STORAGE = "kula-stage-editor"; // tracks.js reads it too, for "edited"
const HISTORY = 200;
const copy = (d) => JSON.parse(JSON.stringify(d));

// Fresh stages to start from
export const NEW_STAGES = {
  tube: () => ({
    kind: "tube", name: "New tube run", radius: 3, legLength: 24,
    legs: [{ turn: 0, drop: 0 }, { turn: 0, drop: 0 }, ...Array.from({ length: 10 }, (_, i) => ({ turn: i % 2 ? -25 : 25, drop: 5 }))],
    screws: [], holes: [], spikes: [], coins: [],
    target: 0.5, start: { speed: 12, min: 10, max: 20, accel: 0.12 }, steer: 7,
  }),
  downhill: () => ({
    kind: "downhill", name: "New downhill", width: 9, tilt: 0.07,
    terraces: [{ length: 30, drop: 3 }, ...Array.from({ length: 9 }, () => ({ length: 24, drop: 3 }))],
    pits: [], boulders: [], coins: [],
    target: 0.4, start: { speed: 9, min: 8, max: 20, accel: 0 }, steer: 6,
  }),
};

// What each kind of stage has in it, for the tools and the inspector:
// list name, label, fields (name, unit) in the order they're stored
export const FEATURES = {
  tube: {
    holes: { label: "Hole", fields: [["from", "m"], ["to", "m"], ["angle from", "°"], ["angle to", "°"]] },
    screws: { label: "Corkscrew", fields: [["from", "m"], ["to", "m"], ["turn (1 / -1)", ""]] },
    spikes: { label: "Spikes", fields: [["at", "m"], ["angle", "°"]] },
    coins: { label: "Coin", fields: [["at", "m"], ["angle", "°"], ["height", "m"]] },
  },
  downhill: {
    pits: { label: "Crevasse", fields: [["from", "m"], ["to", "m"], ["side from", "m"], ["side to", "m"]] },
    boulders: { label: "Boulder", fields: [["at", "m"], ["side", "m"]] },
    coins: { label: "Coin", fields: [["at", "m"], ["side", "m"], ["height", "m"]] },
  },
};

const load = () => {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE));
    if (saved?.design) return { design: validStage(saved.design), source: saved.source ?? null };
  } catch {
    /* nothing saved, or not a stage */
  }
  return null;
};
const saved = load();

const useStage = create((set, get) => ({
  design: saved?.design ?? copy(STAGE_DESIGNS.tube),
  source: saved?.source ?? "tube", // the stage the work started from
  past: [],
  future: [],
  selected: null, // { list, i } — a feature, or a leg / terrace (list "legs" / "terraces")
  tool: "select", // select | area | obstacle | coin | screw | erase
  cursor: 20, // s (metres) under the mouse on the strip: the 3D view rides there
  view: "ride", // ride | overview
  stroke: false,

  setTool: (tool) => set({ tool }),
  setCursor: (cursor) => set({ cursor }),
  setView: (view) => set({ view }),
  select: (selected) => set({ selected }),
  beginStroke: () => set({ stroke: "new" }),
  endStroke: () => set({ stroke: false }),

  replace: (design, source) => get().edit(() => copy(design), { source, selected: null, cursor: 20 }),

  // Apply fn(design copy) -> design (or nothing to change it in place), with history
  edit: (fn, extra = {}) => {
    const { design, past, stroke } = get();
    const d = copy(design);
    const out = fn(d);
    if (out === null) return;
    const next = out ?? d;
    if (stroke === "open") set({ design: next, future: [], ...extra });
    else set({ design: next, past: [...past.slice(-HISTORY + 1), design], future: [], ...extra, ...(stroke ? { stroke: "open" } : {}) });
    get().save();
  },
  undo: () => {
    const { past, design, future } = get();
    if (!past.length) return;
    set({ design: past.at(-1), past: past.slice(0, -1), future: [design, ...future], selected: null });
    get().save();
  },
  redo: () => {
    const { past, design, future } = get();
    if (!future.length) return;
    set({ design: future[0], past: [...past, design], future: future.slice(1), selected: null });
    get().save();
  },
  save: () => {
    const { design, source } = get();
    try {
      localStorage.setItem(STORAGE, JSON.stringify({ design, source }));
    } catch {
      /* storage full or off: the editor still works */
    }
    clearTimeout(get().saveTimer);
    set({ saveTimer: setTimeout(() => { try { setEditedStage(get().design); } catch { /* keep the last good one */ } }, 300) });
  },

  // ---------------------------------------------------------------- edits
  add: (list, row) => get().edit((d) => { (d[list] ??= []).push(row); }, { selected: { list, i: (get().design[list] ?? []).length } }),
  removeSelected: () => {
    const { selected, design } = get();
    if (!selected) return;
    const min = selected.list === "legs" || selected.list === "terraces" ? 1 : 0; // a track needs some path
    if ((design[selected.list]?.length ?? 0) <= min) return;
    get().edit((d) => { d[selected.list].splice(selected.i, 1); }, { selected: null });
  },
  setField: (list, i, k, value) => get().edit((d) => {
    const row = d[list]?.[i];
    if (!row) return null;
    row[k] = value;
  }),
  setStage: (k, value) => get().edit((d) => { d[k] = value; }),
  setStart: (k, value) => get().edit((d) => { d.start = { ...d.start, [k]: value }; }),
  // legs / terraces: put a copy of i after it
  duplicate: (list, i) => get().edit((d) => { d[list].splice(i + 1, 0, copy(d[list][i])); }, { selected: { list, i: i + 1 } }),
}));

if (import.meta.env?.DEV) window.__stage = useStage; // poke at it from the console

export default useStage;
