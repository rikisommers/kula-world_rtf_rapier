// Level themes (issue #18). Each theme sets the look and sound of a level:
// - sky: drei <Sky> settings (sun direction and haze give the background colour)
// - light: directional and ambient light colours
// - blocks: the block materials the theme is built from (codes as in Level.jsx);
//   stone (optional) = the blocks its columns, arches and obelisks are cut from
// - music / ambience: what the level should sound like. No audio files yet,
//   so `file` is null until they're added (follow-up issue).
// - enemies: enemy block types, to come (issue #20)
export const THEMES = {
  sand: {
    name: "Sand",
    sky: { sunPosition: [1, 0.22, -0.4], turbidity: 10, rayleigh: 1.2, mieCoefficient: 0.01 },
    light: { directional: "#ffd9a0", ambient: "#e8c9a0", ambientIntensity: 0.9 },
    blocks: { floor: ["G", "T"], accent: "d", stone: ["G", "T"] }, // hieroglyph stone floors and monuments (#40)
    music: { mood: "warm, slow hand percussion and plucked strings", file: null },
    ambience: { mood: "dry wind, sand hiss", file: null },
    enemies: [],
  },
  tarmac: {
    name: "Tarmac",
    sky: { sunPosition: [1, 0.04, 0.6], turbidity: 6, rayleigh: 3, mieCoefficient: 0.02 },
    light: { directional: "#ffb37a", ambient: "#7d86b3", ambientIntensity: 0.8 },
    blocks: { floor: "t", accent: "d" },
    music: { mood: "dusky synth bass, steady drive", file: null },
    ambience: { mood: "distant traffic hum, crickets", file: null },
    enemies: [],
  },
  longGrass: {
    name: "Long Grass",
    sky: { sunPosition: [0.3, 1, 0.2], turbidity: 2, rayleigh: 0.6, mieCoefficient: 0.005 },
    light: { directional: "#fffbe0", ambient: "#bcd6ff", ambientIntensity: 1 },
    blocks: { floor: "m", accent: "h" },
    music: { mood: "bright, light woodwinds", file: null },
    ambience: { mood: "breeze through grass, birdsong, insects", file: null },
    enemies: [],
  },
  moss: {
    name: "Moss",
    sky: { sunPosition: [0, 0.6, 1], turbidity: 20, rayleigh: 0.3, mieCoefficient: 0.05 },
    light: { directional: "#dfe8d0", ambient: "#8fa88a", ambientIntensity: 0.9 },
    blocks: { floor: "o", accent: "u" },
    music: { mood: "damp, mysterious, soft mallets", file: null },
    ambience: { mood: "dripping water, frogs, low wind", file: null },
    enemies: [],
  },
  garden: {
    name: "Overgrown (moss + grass + long grass)",
    sky: { sunPosition: [-1, 0.4, 0.3], turbidity: 4, rayleigh: 1, mieCoefficient: 0.01 },
    light: { directional: "#fff0c8", ambient: "#a8c4a0", ambientIntensity: 1 },
    blocks: { floor: "m", accent: "o", extra: "h" },
    music: { mood: "playful morning, pizzicato", file: null },
    ambience: { mood: "birds, bees, rustling leaves", file: null },
    enemies: [],
  },
  ice: {
    name: "Ice",
    sky: { sunPosition: [0.2, 0.3, -1], turbidity: 1, rayleigh: 2, mieCoefficient: 0.005 },
    light: { directional: "#e8f4ff", ambient: "#9fc3ff", ambientIntensity: 1 },
    blocks: { floor: "i", accent: "k", extra: "w" },
    music: { mood: "glassy bells, sparse and cold", file: null },
    ambience: { mood: "icy wind, creaking ice", file: null },
    enemies: [],
  },
  andes: {
    name: "Andes",
    sky: { sunPosition: [-0.6, 0.35, -0.8], turbidity: 3, rayleigh: 0.8, mieCoefficient: 0.006 },
    light: { directional: "#fff1d6", ambient: "#b9c4d6", ambientIntensity: 0.95 },
    blocks: { floor: "I", accent: "m", stone: "I" }, // interlocking Inca stone (#43)
    music: { mood: "panpipes and charango, high and airy", file: null },
    ambience: { mood: "thin mountain wind, distant birds", file: null },
    enemies: [],
  },
};

// The look of the original test level, kept as it was
export const TEST_THEME = {
  name: "Test level",
  sky: {}, // drei's default sky
  light: { directional: "#feffa6", ambient: "#a3b0ff", ambientIntensity: 1 },
  blocks: {},
  music: null,
  ambience: null,
  enemies: [],
};

// Theme of a level id from the store ("test" = the original level)
export const themeOf = (levels, id) => levels[id]?.theme ?? TEST_THEME;
