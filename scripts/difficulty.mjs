// Print the difficulty of every level: node scripts/difficulty.mjs [levelId]
import { LEVELS } from "../src/levels/index.js";
import { measureLevel } from "../src/levels/difficulty.js";

const only = process.argv[2];
const rows = Object.entries(LEVELS)
  .filter(([id]) => !only || id === only)
  .map(([id, l]) => {
    const r = measureLevel(l.blocks);
    if (!r.solvable) return { id, score: "-", tier: r.reason };
    const m = r.metrics;
    return {
      id, tier: r.tier, score: r.score, par: r.par, blocks: l.blocks.length,
      jumps: `${m.jumps} (${m.runJumps} run)`, slides: `${m.slides}/${m.slideTiles}t`,
      faces: m.faceChanges, hazards: `${m.hazards}+${m.nearHazards}`, falls: m.easyFalls, deadEnds: m.deadEnds,
      states: m.reachable,
      parts: Object.entries(r.parts).map(([k, v]) => `${k} ${v.toFixed(1)}`).join(" "),
    };
  });
console.table(rows);
