// Hazard blocks (issue #20): traps built into a block that kill the ball.
// Hazard components watch the ball through playerTracker and call killBall();
// Player.jsx sets hazardBus.kill to play the death and restart.
import { playerTracker } from "./stores/useGame.jsx";

export const hazardBus = { kill: null };
if (import.meta.env?.DEV) window.__hazardBus = hazardBus; // poke deaths from the console / tests

export const killBall = (kind, data) => hazardBus.kill?.(kind, data);

// Is the ball resting on top of the block at `pos` (floor blocks, up = +y),
// with its centre within `reach` of the block's centre on x and z?
export const ballOn = ([x, y, z], reach) =>
  Math.abs(playerTracker.y - (y + 1)) < 0.3 &&
  Math.abs(playerTracker.x - x) < reach &&
  Math.abs(playerTracker.z - z) < reach;

// Stable 0..1 per cell, so neighbouring hazards don't move in step
export const cellPhase = ([x, y, z]) => {
  let h = Math.imul(Math.round(x), 73856093) ^ Math.imul(Math.round(y), 19349663) ^ Math.imul(Math.round(z), 83492791);
  h = Math.imul(h ^ (h >>> 15), 2246822507);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
};
