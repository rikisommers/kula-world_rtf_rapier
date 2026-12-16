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

// Hieroglyph test (issue #40): a sand road through a small temple court.
// Walls of bold and text hieroglyph blocks, each block turned at random.
const temple = level({
  blocks: [
    box([-1, 1], [-1, -1], [1, -1], "s"), // start
    path([[0, -1, -2], [0, -1, -12]], "s"),
    box([-3, -2], [-1, 1], [-3, -11], "G"), // left wall
    box([2, 3], [-1, 1], [-3, -11], "T"), // right wall
    box([-1, 1], [-1, -1], [-5, -9], "G"), // court floor
    box([-1, 1], [-1, -1], [-7, -7], "T"),
    box([-3, 3], [-1, 2], [-13, -13], "T"), // back wall
  ],
  coins: [[0, -1, -6], [0, -1, -10]],
  end: [0, -1, -12],
});

// Inca stone test (issue #43): a terrace of interlocking stone. A floor
// court, walls three high on two sides, a step up and a stair on the far
// wall, so the stone shows on floors, walls, edges and corners.
const inca = level({
  blocks: [
    box([-4, 4], [-1, -1], [1, -9], "I"), // the court
    box([-5, -5], [-1, 2], [1, -10], "I"), // left wall (to the back wall: corners meeting only at an edge would show a slit)
    box([5, 5], [-1, 2], [1, -10], "I"), // right wall
    box([-4, 4], [-1, 2], [-10, -10], "I"), // back wall
    box([-1, 1], [0, 0], [-7, -9], "I"), // a step up
    path([[3, 0, -9], [3, 1, -9]], "I"), // a stair to the wall top
    cube(4, 1, -9, "I"),
  ],
  remove: [[0, 0, -10], [0, 1, -10]], // a doorway in the back wall
  coins: [[0, -1, -3], [-3, -1, -6], [3, -1, -6], [0, 0, -8]],
  end: [0, -1, -11],
});

// The levels (issue #21): 3D monument mazes, one per theme and difficulty,
// generated (generate.js) and baked into baked.js by scripts/bake.mjs with
// their difficulty. They run easiest to hardest: that's the picker order and
// the "next level" order, so a run ramps up from difficulty 1 to 7.
const BAKED = Object.fromEntries(BAKED_LEVELS.map((l) => [l.id, { name: l.name, theme: THEMES[l.theme], blocks: l.blocks, difficulty: l.difficulty }]));
const ramp = Object.keys(BAKED).sort((a, b) => BAKED[a].difficulty.score - BAKED[b].difficulty.score);

export const LEVELS = {
  ...Object.fromEntries(ramp.map((id) => [id, BAKED[id]])),
  // a test level for the traps, outside the run
  traps: { name: "Test: Traps", theme: THEMES.tarmac, blocks: traps, difficulty: measureLevel(traps) },
  temple: { name: "Test: Hieroglyphs", theme: THEMES.sand, blocks: temple, difficulty: measureLevel(temple) },
  inca: { name: "Test: Inca stone", theme: THEMES.andes, blocks: inca, difficulty: measureLevel(inca) },
};
export const RAMP = ramp;
