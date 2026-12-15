// Try the generator: node scripts/generate.mjs [themeKey] [seed]
// Prints the score it reached for each difficulty tier (1..7).
import { THEMES } from "../src/levels/themes.js";
import { generateLevel } from "../src/levels/generate.js";
import { MAX_TIER } from "../src/levels/difficulty.js";

const themes = process.argv[2] && process.argv[2] !== "all" ? [process.argv[2]] : Object.keys(THEMES);
const seed = Number(process.argv[3] ?? 1);
const rows = [];
for (const t of themes)
  for (let tier = 1; tier <= MAX_TIER; tier++) {
    const t0 = performance.now();
    const g = generateLevel({ theme: THEMES[t], tier, seed });
    const m = g?.measure;
    rows.push({
      theme: t, tier, got: m?.tier ?? "failed", score: m?.score ?? "-", par: m?.par, blocks: g?.blocks.length,
      keys: g?.blocks.filter((b) => b[3] === "key").length, jumps: m?.metrics.jumps, warps: m?.metrics.warps, faces: m?.metrics.faceChanges,
      tries: g?.tries, h: g?.hardness.toFixed(2), ms: Math.round(performance.now() - t0),
    });
  }
console.table(rows);
