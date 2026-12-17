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

// The levels (issue #21): 3D monument mazes, one per theme and difficulty,
// generated (generate.js) and baked into baked.js by scripts/bake.mjs with
// their difficulty. They run easiest to hardest: that's the picker order and
// the "next level" order, so a run ramps up from difficulty 1 to 7.
const BAKED = Object.fromEntries(BAKED_LEVELS.map((l) => [l.id, { name: l.name, theme: THEMES[l.theme], blocks: l.blocks, difficulty: l.difficulty }]));
const ramp = Object.keys(BAKED).sort((a, b) => BAKED[a].difficulty.score - BAKED[b].difficulty.score);

// Fall away (issue #49): runs of blocks that drop out a moment after the ball
// touches them. A straight run, a zigzag of corners (each turn costs time),
// then a run round the outside of a cube - over its edge, down its side and
// along underneath - to a solid ledge, and the end.
const fallAway = level({
  blocks: [
    box([-1, 1], [-1, -1], [1, -1], "t"), // start
    path([[0, -1, -2], [0, -1, -6]], "z"), // straight run
    box([-1, 1], [-1, -1], [-7, -8], "t"), // rest
    path([[0, -1, -9], [0, -1, -10], [2, -1, -10], [2, -1, -12], [-1, -1, -12], [-1, -1, -14], [0, -1, -14]], "z"), // zigzag
    box([-1, 1], [-1, -1], [-15, -16], "t"), // rest
    path([[0, -1, -17], [0, -1, -19]], "z"), // round the cube: along the top,
    path([[0, -2, -19], [0, -3, -19]], "z"), // down its far side,
    path([[0, -4, -19], [0, -4, -16]], "z"), // and back along underneath
    box([-1, 1], [-4, -4], [-15, -13], "t"), // the ledge underneath
  ],
  coins: [[0, -1, -4], [2, -1, -11], [0, -1, -18], [0, -4, -17]],
  end: [0, -4, -13],
});

export const LEVELS = {
  ...Object.fromEntries(ramp.map((id) => [id, BAKED[id]])),
  // a test level for the traps, outside the run
  traps: { name: "Test: Traps", theme: THEMES.tarmac, blocks: traps, difficulty: measureLevel(traps) },
  fallAway: { name: "Test: Fall away", theme: THEMES.sand, blocks: fallAway, difficulty: measureLevel(fallAway) },
};
export const RAMP = ramp;
