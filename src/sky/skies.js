// Skyboxes (issue #46): one sky per level theme, drawn by Skybox.jsx. A sky is
// plain data, layered back to front:
//   gradient  zenith (overhead), horizon and ground (below the horizon)
//             colours; sharpness = how quickly the horizon colour gives way
//   sun       direction (need not be normalised), colour, disc size and glow
//   stars     0 = none .. 1 = a clear night (they fade toward the horizon)
//   aurora    0 = none .. 1 = bright curtains, in two colours (low, high)
//   clouds    cover 0 = none .. 1 = overcast, scale, speed, lit / shaded colours
//   horizon   distant silhouettes all the way round: style none | mountains |
//             dunes | hills | city; a far and a near layer (height in radians
//             of sky, colour), haze = how much the far layer fades into the
//             horizon colour, lights = lit windows in a city
// Edit live in Leva's "skybox" panel, then "copy JSON" and paste it here.
export const SKIES = {
  // The original test level: a plain clear day
  test: {
    zenith: "#3a78c9", horizon: "#cfe3f7", ground: "#8c9aab", sharpness: 0.55,
    sun: { dir: [0.5, 0.55, -0.6], color: "#fff4d6", size: 0.025, glow: 0.35 },
    stars: 0, aurora: 0, auroraLow: "#3dffa0", auroraHigh: "#8a5cff",
    clouds: { cover: 0.3, scale: 1, speed: 0.4, lit: "#ffffff", shade: "#b4c2d6" },
    horizon: { style: "none", far: 0.06, near: 0.03, farColor: "#9fb0c4", nearColor: "#6f8299", haze: 0.6, lights: 0 },
  },
  // Hot late afternoon over a sea of dunes
  sand: {
    zenith: "#3d78bd", horizon: "#f4d7a2", ground: "#c99a62", sharpness: 0.4,
    sun: { dir: [1, 0.22, -0.4], color: "#ffe2a6", size: 0.035, glow: 0.8 },
    stars: 0, aurora: 0, auroraLow: "#3dffa0", auroraHigh: "#8a5cff",
    clouds: { cover: 0.12, scale: 0.6, speed: 0.25, lit: "#fff1dc", shade: "#d9b892" },
    horizon: { style: "dunes", far: 0.05, near: 0.035, farColor: "#e2b57c", nearColor: "#c98f55", haze: 0.55, lights: 0 },
  },
  // Dusk over a city: the sun just down, lights coming on
  tarmac: {
    zenith: "#1b2150", horizon: "#ff9566", ground: "#2a2235", sharpness: 0.35,
    sun: { dir: [1, 0.02, 0.6], color: "#ff7a4a", size: 0.04, glow: 1 },
    stars: 0.35, aurora: 0, auroraLow: "#3dffa0", auroraHigh: "#8a5cff",
    clouds: { cover: 0.25, scale: 0.8, speed: 0.3, lit: "#ff9f7a", shade: "#3a3058" },
    horizon: { style: "city", far: 0.07, near: 0.045, farColor: "#4a3a5c", nearColor: "#1c1a2c", haze: 0.35, lights: 0.8 },
  },
  // Bright summer midday, big clouds over rolling hills
  longGrass: {
    zenith: "#2a73d6", horizon: "#d6ecff", ground: "#6f9a5c", sharpness: 0.5,
    sun: { dir: [0.3, 1, 0.2], color: "#fffbe8", size: 0.03, glow: 0.4 },
    stars: 0, aurora: 0, auroraLow: "#3dffa0", auroraHigh: "#8a5cff",
    clouds: { cover: 0.45, scale: 1.2, speed: 0.5, lit: "#ffffff", shade: "#a9bcd6" },
    horizon: { style: "hills", far: 0.05, near: 0.03, farColor: "#9cc48e", nearColor: "#6e9f5c", haze: 0.6, lights: 0 },
  },
  // Damp, misty and overcast, dark peaks in the murk
  moss: {
    zenith: "#5e7166", horizon: "#b8c6b2", ground: "#4d5c48", sharpness: 0.7,
    sun: { dir: [0, 0.6, 1], color: "#e6f0d8", size: 0.05, glow: 0.25 },
    stars: 0, aurora: 0, auroraLow: "#3dffa0", auroraHigh: "#8a5cff",
    clouds: { cover: 0.8, scale: 0.7, speed: 0.15, lit: "#c9d4c4", shade: "#76857a" },
    horizon: { style: "mountains", far: 0.09, near: 0.05, farColor: "#8d9c8b", nearColor: "#56664f", haze: 0.8, lights: 0 },
  },
  // Soft morning in an overgrown garden
  garden: {
    zenith: "#78acdf", horizon: "#ffe4c2", ground: "#7d9a64", sharpness: 0.45,
    sun: { dir: [-1, 0.4, 0.3], color: "#fff0c8", size: 0.03, glow: 0.6 },
    stars: 0, aurora: 0, auroraLow: "#3dffa0", auroraHigh: "#8a5cff",
    clouds: { cover: 0.3, scale: 1, speed: 0.35, lit: "#fff6ea", shade: "#c2c6d6" },
    horizon: { style: "hills", far: 0.06, near: 0.035, farColor: "#b2c49a", nearColor: "#7f9d66", haze: 0.65, lights: 0 },
  },
  // Polar night: aurora over icy peaks
  ice: {
    zenith: "#040a1c", horizon: "#1d3a5c", ground: "#0c1626", sharpness: 0.5,
    sun: { dir: [0.2, 0.3, -1], color: "#cfe6ff", size: 0.02, glow: 0.12 },
    stars: 1, aurora: 0.9, auroraLow: "#3dffa0", auroraHigh: "#8a5cff",
    clouds: { cover: 0.08, scale: 0.7, speed: 0.2, lit: "#9fb8d8", shade: "#16243a" },
    horizon: { style: "mountains", far: 0.08, near: 0.05, farColor: "#5d7a9c", nearColor: "#22344d", haze: 0.3, lights: 0 },
  },
  // Volcanic ancient ocean (#54): violet overhead, pink and peach low, banded mesas
  volcanic: {
    zenith: "#2a2a6a", horizon: "#f0c8b8", ground: "#8c5a5a", sharpness: 0.45,
    sun: { dir: [-0.85, 0.3, 0.16], color: "#ffe0c8", size: 0.03, glow: 0.7 },
    stars: 0, aurora: 0, auroraLow: "#3dffa0", auroraHigh: "#8a5cff",
    clouds: { cover: 0.2, scale: 0.9, speed: 0.25, lit: "#f6d8dc", shade: "#8a7aa8" },
    horizon: { style: "mountains", far: 0.06, near: 0.035, farColor: "#c58e86", nearColor: "#8c5a5a", haze: 0.6, lights: 0 },
  },
};

export const HORIZON_STYLES = ["none", "mountains", "dunes", "hills", "city"];
