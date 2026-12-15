// Health and rations (issue #31). The ball starts each level on 100 health.
// Hazards hurt instead of killing outright (the mine still kills); rations
// heal and add time, and two of them change how the ball handles for a while.
// Tuning lives in H and is edited live from the "health" Leva folder
// (HealthControls in Level.jsx).
import useGame from "./stores/useGame.jsx";

export const H = {
  max: 100,
  damage: { spikes: 35, pit: 60 }, // the mine and falling out of the world still kill
  grace: 1.2, // seconds after a hit when hazards can't hurt again
  // low health handling
  weak: 50, // below this: slower rolling and a wobble
  critical: 25, // below this: slower again, camera sway, red vignette
  slowWeak: 1.2, // roll time multipliers
  slowCritical: 1.45,
  wobble: 0.06, // radians of side-to-side wobble below `weak`
  sway: 0.05, // camera sway below `critical`
};

// What each ration does: health, seconds on the clock, and an effect
export const RATIONS = {
  can: { label: "TINNED MEAT", heal: 40, time: 10 },
  pouch: { label: "FIELD RATION", heal: 25, time: 20 },
  cigs: { label: "GAMELS", heal: 15, time: 0, effect: "steady", seconds: 20 },
  joint: { label: "JOINT", heal: 30, time: 0, effect: "high", seconds: 15 },
};

const now = () => performance.now() / 1000;
export const effectOn = (name) => (useGame.getState().effects[name] ?? 0) > now();

// Roll / turn time multiplier for the current health (1 = normal)
export const healthPace = () => {
  const h = useGame.getState().health;
  if (h < H.critical) return H.slowCritical;
  if (h < H.weak) return H.slowWeak;
  return 1;
};

// Side-to-side wobble amount (radians); cigarettes steady it
export const healthWobble = () => {
  if (effectOn("steady")) return 0;
  const h = useGame.getState().health;
  if (h >= H.weak) return 0;
  return H.wobble * (h < H.critical ? 1.6 : 1);
};

// Camera sway amount; cigarettes steady it, the joint adds its own drift
export const healthSway = () => {
  const h = useGame.getState().health;
  const low = h < H.critical && !effectOn("steady") ? H.sway : 0;
  return low;
};
