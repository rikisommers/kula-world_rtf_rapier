// Try the generator: node scripts/generate.mjs [themeKey] [seed]
// Prints the score it reached for each target difficulty.
import { THEMES } from "../src/levels/themes.js";
import { generateLevel } from "../src/levels/generate.js";

const themes = process.argv[2] ? [process.argv[2]] : Object.keys(THEMES);
const seed = Number(process.argv[3] ?? 1);
const rows = [];
for (const t of themes)
  for (const target of [1, 2, 3, 4, 5, 6, 7, 8]) {
    const g = generateLevel({ theme: THEMES[t], target, seed });
    rows.push({ theme: t, target, score: g?.measure.score ?? "-", band: g?.measure.band ?? "failed", par: g?.measure.par, blocks: g?.blocks.length, tries: g?.tries, h: g?.hardness.toFixed(2) });
  }
console.table(rows);
