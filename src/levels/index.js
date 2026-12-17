// Levels. The game's levels are generated 3D mazes baked into baked.js
// (issue #21); the trap test level is written by hand with the helpers in
// build.js. The ball starts on the block at (0, -1, 0) facing -z.
import { THEMES } from "./themes.js";
import { box, path, cube, level } from "./build.js";
import { measureLevel } from "./difficulty.js";
import BAKED_LEVELS from "./baked.js";

// Trap test (issue #20): a tarmac road with two spike strips (time them or
// jump them), then a grass field with tilting-floor pits to roll round or
// jump. Pits tip from whichever edge the ball rolls in over. Then sand with
// buried mines: spot the disturbed patches and go round or jump.
const traps = level({
  blocks: [
    box([-1, 1], [-1, -1], [1, -1], "t"), // start
    path([[0, -1, -2], [0, -1, -8]], "t"), // the road
    cube(0, -1, -3, "x"), // spike strips
    cube(0, -1, -6, "x"),
    box([-1, 1], [-1, -1], [-5, -5], "t"), // a bay to wait in before the second strip
    box([-3, 3], [-1, -1], [-9, -16], "m"), // grass field
    cube(0, -1, -11, "p"), // pits
    cube(-1, -1, -13, "p"),
    cube(1, -1, -13, "p"),
    cube(0, -1, -15, "p"),
    cube(-3, -1, -10, "p"),
    cube(3, -1, -12, "p"),
    box([-2, 2], [-1, -1], [-17, -21], "s"), // sand: buried mines (look for the tells)
    cube(0, -1, -18, "b"),
    cube(1, -1, -18, "b"),
    cube(-1, -1, -20, "b"),
    cube(0, -1, -20, "b"),
    cube(2, -1, -20, "b"),
  ],
  coins: [[0, -1, -4], [0, -1, -7], [0, -1, -13], [-3, -1, -14], [3, -1, -15], [1, -1, -19]],
  end: [0, -1, -22],
});

// Special stages test (issue #42): a short road with a gate either side,
// the tube run on the left and the downhill race on the right
const specials = level({
  blocks: [
    box([-1, 1], [-1, -1], [1, -1], "t"),
    path([[0, -1, -2], [0, -1, -8]], "t"),
    path([[-1, -1, -4], [-3, -1, -4]], "s"),
    path([[1, -1, -4], [3, -1, -4]], "m"),
    cube(-3, -1, -4, "s", false, { special: "tube" }),
    cube(3, -1, -4, "m", false, { special: "downhill" }),
  ],
  coins: [[0, -1, -3], [0, -1, -6]],
  end: [0, -1, -9],
});

// One gate per generated level (#42), on the coin block furthest from the
// start (coins are only placed where the ball can get to). The stages take
// turns: tube run, then downhill race.
const withGate = (blocks, kind) => {
  const coins = blocks.filter((b) => b[3] === "cube" && b[5] === true);
  if (!coins.length) return blocks;
  const far = coins.reduce((a, b) => (Math.hypot(b[0], b[1] + 1, b[2]) > Math.hypot(a[0], a[1] + 1, a[2]) ? b : a));
  return blocks.map((b) => (b === far ? [b[0], b[1], b[2], b[3], b[4], b[5], { ...(b[6] || {}), special: kind }] : b));
};

// The levels (issue #21): 3D monument mazes, one per theme and difficulty,
// generated (generate.js) and baked into baked.js by scripts/bake.mjs with
// their difficulty. They run easiest to hardest: that's the picker order and
// the "next level" order, so a run ramps up from difficulty 1 to 7.
const BAKED = Object.fromEntries(BAKED_LEVELS.map((l, i) => [l.id, { name: l.name, theme: THEMES[l.theme], blocks: withGate(l.blocks, i % 2 ? "downhill" : "tube"), difficulty: l.difficulty }]));
const ramp = Object.keys(BAKED).sort((a, b) => BAKED[a].difficulty.score - BAKED[b].difficulty.score);

// Buttons (issue #48): three button pairs, each with an "on" and an "off"
// button side by side. Red makes a bridge appear over a gap, blue slides a
// section in from the side to fill the next gap, green swings an arm round
// a quarter turn to make the last stretch. Press a pair's other button to
// put it back.
const btn = (x, y, z, name, sets) => cube(x, y, z, "t", false, { button: name, sets });
const sw = (x, y, z, opts) => cube(x, y, z, "t", false, opts);
const buttons = level({
  blocks: [
    box([-1, 1], [-1, -1], [1, -3], "t"), // start, and the red pair's bay
    btn(1, -1, -3, "red", true),
    btn(-1, -1, -3, "red", false),
    path([[0, -1, -4], [0, -1, -6]], "m").map((b) => [...b.slice(0, 6), { switch: "red", solid: true }]), // the bridge
    box([-1, 1], [-1, -1], [-7, -8], "t"), // the blue pair's bay
    btn(1, -1, -8, "blue", true),
    btn(-1, -1, -8, "blue", false),
    path([[3, -1, -9], [3, -1, -11]], "n").map((b) => [...b.slice(0, 6), { switch: "blue", move: [-3, 0, 0] }]), // slides in
    box([-1, 1], [-1, -1], [-12, -13], "t"), // the green pair's bay
    btn(1, -1, -13, "green", true),
    btn(-1, -1, -13, "green", false),
    cube(0, -1, -14, "t"), // the arm's pivot
    path([[1, -1, -14], [3, -1, -14]], "o").map((b) => [...b.slice(0, 6), { switch: "green", turn: { pivot: [0, -1, -14], axis: "y", quarters: 1 } }]), // swings round
    box([-1, 1], [-1, -1], [-18, -19], "t"),
  ],
  coins: [[0, -1, -5], [3, -1, -10], [2, -1, -14]], // on the switched blocks (their own places)
  end: [0, -1, -19],
});

export const LEVELS = {
  ...Object.fromEntries(ramp.map((id) => [id, BAKED[id]])),
  // a test level for the traps, outside the run
  traps: { name: "Test: Traps", theme: THEMES.tarmac, blocks: traps, difficulty: measureLevel(traps) },
  buttons: { name: "Test: Buttons", theme: THEMES.tarmac, blocks: buttons, difficulty: measureLevel(buttons) },
  specials: { name: "Test: Special stages", theme: THEMES.garden, blocks: specials, difficulty: measureLevel(specials) },
};
export const RAMP = ramp;
