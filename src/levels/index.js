// Themed levels (issue #18). One starter level per theme, written with the
// helpers in build.js. The ball starts on the block at (0, -1, 0) facing -z.
// They're first drafts to play and tune. The bigger, harder levels are
// generated (generate.js) and baked into hard.js.
import { THEMES } from "./themes.js";
import { box, path, cube, level, cellNoise } from "./build.js";
import { measureLevel } from "./difficulty.js";
import HARD from "./hard.js";

// Sand: a plaza, a path north with a gap to jump, down a step to a dune
// platform; a dirt track loops back round the side.
const sand = level({
  blocks: [
    box([-2, 2], [-1, -1], [-2, 2], "s"), // start plaza
    path([[0, -1, -3], [0, -1, -9]], "s"), // path north
    box([-3, 3], [-2, -2], [-10, -14], "s"), // dune platform, one step down
    box([3, 3], [-1, 0], [-14, -14], "s"), // a little dune to roll over
    path([[-3, -2, -10], [-3, -2, -6], [-2, -1, -6]], "d"), // dirt track back (step up at the end)
    path([[-2, -1, -6], [-2, -1, -3]], "d"),
  ],
  remove: [[0, -1, -6]], // jump this
  coins: [[0, -1, -3], [0, -1, -4], [0, -1, -8], [0, -2, -12], [2, -2, -13], [-3, -2, -8], [-2, -1, -4]],
  keys: [[-3, -2, -14]],
  end: [3, -2, -10],
  drops: [[2, -1, -1, "gun"], [-3, -2, -12, "ammo"]],
});

// Tarmac: a ring road with dirt corners and a cross road through the middle
// that has a gap in it.
const tarmac = level({
  blocks: [
    box([-1, 8], [-1, -1], [1, 0], "t"), // south side (start on it)
    box([-1, 8], [-1, -1], [-8, -9], "t"), // north side
    box([-1, 0], [-1, -1], [-1, -7], "t"), // west side
    box([7, 8], [-1, -1], [-1, -7], "t"), // east side
    box([-1, 0], [-1, -1], [-8, -9], "d"), // dirt corners (dust)
    box([7, 8], [-1, -1], [-8, -9], "d"),
    box([7, 8], [-1, -1], [0, 1], "d"),
    path([[1, -1, -4], [6, -1, -4]], "t"), // cross road
  ],
  remove: [[4, -1, -4]],
  coins: [[0, -1, -2], [0, -1, -5], [3, -1, -8], [6, -1, -9], [7, -1, -3], [5, -1, 0], [2, -1, -4], [6, -1, -4]],
  keys: [[8, -1, -4]],
  end: [4, -1, 1],
  drops: [[0, -1, -6, "gun"], [7, -1, -6, "ammo"]],
});

// Long grass: a grass meadow with long-grass patches hiding coins, joined by a
// long-grass lane to a second, higher meadow.
const longGrass = level({
  blocks: [
    box([-3, 3], [-1, -1], [2, -4], "m"),
    box([-2, 0], [-1, -1], [-1, -3], "h"), // patch
    box([2, 3], [-1, -1], [1, 2], "h"),
    path([[0, -1, -5], [0, -1, -9]], "h"), // lane
    box([-3, 3], [0, 0], [-10, -15], "m"), // upper meadow, a step up
    box([0, 3], [0, 0], [-12, -14], "h"),
  ],
  coins: [[-1, -1, -2], [-2, -1, -3], [3, -1, 2], [0, -1, -7], [-3, 0, -10], [1, 0, -13], [3, 0, -14], [-2, 0, -15]],
  keys: [[2, 0, -13]],
  end: [-3, 0, -15],
});

// Moss: stepping stones over gaps between mossy ruins, and a mud strip that
// slides you to the far wall.
const moss = level({
  blocks: [
    box([-1, 1], [-1, -1], [1, -1], "o"),
    cube(0, -1, -3, "o"), // stepping stones (1-tile gaps)
    cube(0, -1, -5, "o"),
    cube(0, -1, -7, "o"),
    box([-2, 2], [-1, -1], [-9, -12], "o"), // ruin floor
    box([-2, -2], [0, 1], [-12, -12], "o"), // ruin wall to roll over
    path([[2, -1, -13], [2, -1, -17]], "u"), // mud slide
    box([1, 3], [-1, 0], [-18, -18], "o"), // stops the slide
    box([-2, 2], [-3, -3], [-9, -12], "o"), // lower ruin under the floor (roll round the edge)
  ],
  coins: [[0, -1, -3], [0, -1, -5], [0, -1, -7], [-1, -1, -10], [1, -1, -11], [2, -1, -15], [0, -3, -11]],
  keys: [[3, 0, -18]], // on top of the slide stopper (at y -1 it was buried under it)
  end: [-2, -3, -9],
});

// Overgrown: one big island patched with moss, grass and long grass, with a
// few holes to jump.
const gardenBlocks = [];
for (let x = -4; x <= 4; x++)
  for (let z = 3; z >= -9; z--) {
    const n = cellNoise(x, -1, z, 7);
    gardenBlocks.push(cube(x, -1, z, n < 0.33 ? "o" : n < 0.66 ? "m" : "h"));
  }
const garden = level({
  blocks: [gardenBlocks, box([-1, 1], [0, 0], [-4, -6], "o")], // a mossy mound in the middle
  remove: [[2, -1, -2], [-2, -1, -3], [1, -1, -8], [-3, -1, 1], [3, -1, 2]],
  coins: [[0, -1, -2], [-4, -1, -1], [4, -1, -5], [-3, -1, -8], [3, -1, -9], [0, 0, -5], [2, -1, 3]],
  keys: [[-1, 0, -6]],
  end: [0, -1, -9],
});

// Ice: banks of cracked ice round a slippery lake with islands to stop on.
const ice = level({
  blocks: [
    box([-1, 1], [-1, -1], [1, -1], "i"), // start bank
    box([-4, 4], [-1, -1], [-2, -10], "k"), // the lake: slides until it hits something
    box([-4, 4], [-1, -1], [-11, -12], "i"), // far bank
    cube(0, -1, -6, "i"), // islands
    cube(-3, -1, -4, "i"),
    cube(3, -1, -8, "i"),
    box([-5, -5], [-1, 0], [-2, -12], "w"), // water edges
    box([5, 5], [-1, 0], [-2, -12], "w"),
  ],
  coins: [[0, -1, -6], [-3, -1, -4], [3, -1, -8], [-4, -1, -12], [4, -1, -11], [1, -1, 0]],
  keys: [[0, -1, -12]],
  end: [4, -1, -12],
});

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

const HANDMADE = {
  traps: { name: "Test: Traps", theme: THEMES.tarmac, blocks: traps },
  sand: { name: "Sand: Dune Steps", theme: THEMES.sand, blocks: sand },
  tarmac: { name: "Tarmac: Ring Road", theme: THEMES.tarmac, blocks: tarmac },
  longGrass: { name: "Long Grass: Meadow", theme: THEMES.longGrass, blocks: longGrass },
  moss: { name: "Moss: Mossy Ruins", theme: THEMES.moss, blocks: moss },
  garden: { name: "Overgrown: Garden", theme: THEMES.garden, blocks: garden },
  ice: { name: "Ice: Frozen Lake", theme: THEMES.ice, blocks: ice },
};

// The hard levels (issue #21): generated 3D mazes at difficulty 5, 6 and 7,
// baked into hard.js by scripts/bake.mjs with their difficulty (measuring big
// mazes takes a while, so it isn't done on load).
const GENERATED = Object.fromEntries(HARD.map((l) => [l.id, { name: l.name, theme: THEMES[l.theme], blocks: l.blocks, difficulty: l.difficulty }]));

// Every hand-made level is measured once on load (difficulty.js); the list runs
// easiest to hardest: that's the picker order and the "next level" order, so
// a run ramps up from difficulty 1 to 7.
const all = Object.entries({ ...HANDMADE, ...GENERATED }).map(([id, l]) => [id, { ...l, difficulty: l.difficulty ?? measureLevel(l.blocks) }]);
const score = ([, l]) => (l.difficulty.solvable ? l.difficulty.score : Infinity);
all.sort((a, b) => score(a) - score(b));

export const LEVELS = Object.fromEntries(all);
export const RAMP = all.map(([id]) => id);
