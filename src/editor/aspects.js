// Aspects: things the editor's Aspect brush puts on a block (PR #33).
// Each one says whether a block has it and sets or clears it. Click a block
// to toggle; drag across blocks to give (or take) the same aspect along the
// stroke. Feature branches add their own entries to ASPECTS.
import useEditor, { cellKey, START } from "./editorStore.js";

const ed = useEditor.getState;
const find = (cell) => ed().blocks.find((b) => cellKey(b) === cell.join(","));

// an aspect stored as an option on the block (7th field): { [name]: value }
export const optionAspect = (id, label, icon, group, name, value) => ({
  id,
  label,
  icon,
  group,
  has: (b) => b?.[6]?.[name] === value,
  set: (cell, on) => {
    const b = find(cell);
    if (b && (b[6]?.[name] === value) !== on) ed().toggleOption(cell, name, value);
  },
});

export const ASPECTS = [
  {
    id: "coin",
    label: "Coin",
    icon: "●",
    group: "Pickups",
    has: (b) => !!b?.[5],
    set: (cell, on) => {
      const b = find(cell);
      if (b && !!b[5] !== on) ed().toggleCoin(cell);
    },
  },
  {
    id: "key",
    label: "Key",
    icon: "⚷",
    group: "Pickups",
    has: (b) => b?.[3] === "key",
    set: (cell, on) => {
      const b = find(cell);
      if (b && (b[3] === "key") !== on) ed().toggleType(cell, "key");
    },
  },
  {
    id: "end",
    label: "End",
    icon: "⚑",
    group: "Level",
    has: (b) => b?.[3] === "end",
    set: (cell, on) => {
      const b = find(cell);
      if (b && (b[3] === "end") !== on) ed().toggleType(cell, "end");
    },
  },
  {
    id: "start",
    label: "Start",
    icon: "▶",
    group: "Level",
    single: true, // a click moves it; no strokes
    has: (b) => !!b && cellKey(b) === START.join(","),
    set: (cell, on) => on && ed().setStart(cell),
  },
  {
    id: "warp",
    label: "Warp link",
    icon: "⇄",
    group: "Level",
    single: true,
    hint: "click a warp block, then its partner",
    has: (b) => !!b?.[6]?.warpTo,
    set: (cell) => {
      const b = find(cell);
      if (b?.[4] !== "v") return;
      const { linking } = ed();
      if (linking && linking.join() !== cell.join()) ed().link(linking, cell);
      else useEditor.setState({ linking: cell, selected: cell });
    },
  },
  // supply drops (#30): a drone flies a crate in when the ball comes near
  optionAspect("gunDrop", "Gun drop", "⌖", "Drops", "drop", "gun"),
  optionAspect("ammoDrop", "Ammo drop", "▤", "Drops", "drop", "ammo"),
  // rations (#31): health, time and effects, floating over the block
  optionAspect("can", "Can", "◍", "Rations", "ration", "can"),
  optionAspect("pouch", "Pouch", "▭", "Rations", "ration", "pouch"),
  optionAspect("cigs", "Cigs", "≡", "Rations", "ration", "cigs"),
  optionAspect("joint", "Joint", "⁄", "Rations", "ration", "joint"),
  // special stage gates (#42): roll onto the block to play the stage
  optionAspect("tubeGate", "Tube run", "◎", "Special", "special", "tube"),
  optionAspect("downhillGate", "Downhill", "⛰", "Special", "special", "downhill"),
  optionAspect("editedGate", "Edited stage", "✎", "Special", "special", "edited"), // made in stage mode
];

// Switches (#48): button pairs and the segments they drive. The switch name
// and the slide / turn come from the Switch panel (ed().sw).
const SWITCHED = { switch: undefined, solid: undefined, move: undefined, turn: undefined };
const switchAspect = (id, label, icon, has, opts) => ({
  id,
  label,
  icon,
  group: "Switches",
  hint: `${label}: uses the switch and settings in the Switch panel`,
  has,
  set: (cell, on) => {
    const b = find(cell);
    if (!b) return;
    if (!on) return ed().setOptions(cell, { button: undefined, sets: undefined, ...SWITCHED });
    const o = opts();
    if (o) ed().setOptions(cell, o);
  },
});
ASPECTS.push(
  switchAspect("buttonOn", "Button on", "⏻", (b) => !!b?.[6]?.button && b[6].sets !== false, () => ({ ...SWITCHED, button: ed().sw.name, sets: true })),
  switchAspect("buttonOff", "Button off", "⭘", (b) => !!b?.[6]?.button && b[6].sets === false, () => ({ ...SWITCHED, button: ed().sw.name, sets: false })),
  switchAspect("appears", "Appears", "◫", (b) => !!b?.[6]?.switch && b[6].solid === true, () => ({ button: undefined, sets: undefined, ...SWITCHED, switch: ed().sw.name, solid: true })),
  switchAspect("vanishes", "Vanishes", "⬚", (b) => !!b?.[6]?.switch && b[6].solid === false, () => ({ button: undefined, sets: undefined, ...SWITCHED, switch: ed().sw.name, solid: false })),
  switchAspect("slides", "Slides", "⇥", (b) => !!b?.[6]?.switch && !!b[6].move, () => ({ button: undefined, sets: undefined, ...SWITCHED, switch: ed().sw.name, move: [...ed().sw.move] })),
  switchAspect("turns", "Turns", "⟳", (b) => !!b?.[6]?.switch && !!b[6].turn, () => {
    const { name, pivot, axis, quarters } = ed().sw;
    if (!pivot) {
      alertOnce();
      return null;
    }
    return { button: undefined, sets: undefined, ...SWITCHED, switch: name, turn: { pivot: [...pivot], axis, quarters } };
  }),
  {
    id: "pivot",
    label: "Pivot",
    icon: "✛",
    group: "Switches",
    single: true,
    hint: "click the block a turning segment turns about",
    has: (b) => !!b && ed().sw.pivot?.join(",") === cellKey(b),
    set: (cell) => ed().setSw({ pivot: [...cell] }),
  }
);
// Turns need a pivot first: say so in the status bar (no browser dialogs)
const alertOnce = () => useEditor.setState({ notice: "Pick a pivot first: Switches > Pivot, then click the block to turn about" });

export const aspectById = (id) => ASPECTS.find((a) => a.id === id);
