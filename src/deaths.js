// Deaths (#31, #27). Every way to die ends the same way: the ball explodes
// (shatters, sprays blood, and a blast goes off), then the after-death scene
// plays: the camera pulls back and rises to look down on the spot while the
// ball's ghost rises with wings and a halo, and the level restarts.
//
// Each kind has its own health damage and its own take on the explosion,
// edited live in the Leva "death: <kind>" folders. The blast settings are
// multipliers on the shared "explosion", "blood" and "shatter" folders, so
// those set the overall look and these set how much of it each death gets.
import { fxSettings } from "./fxSettings.js";

export const DEATHS = {
  spikes: {
    label: "Impaled on the spikes",
    damage: 35, // health lost per hit (100 = always fatal)
    blast: 0.5, // explosion size (0 = no blast cloud, just the shatter)
    fire: 0.25, // hot core, 0..1
    flash: 0.5,
    smoke: 0.6,
    debris: 0.3,
    blood: 1.3,
    shatter: 0.9, // shard speed
    shake: 0.6,
  },
  pit: { label: "Fell onto the stakes", damage: 60, blast: 0.45, fire: 0.2, flash: 0.4, smoke: 0.7, debris: 0.5, blood: 1.1, shatter: 0.8, shake: 0.6 },
  mine: { label: "Stepped on a mine", damage: 100, blast: 1, fire: 0.7, flash: 1, smoke: 1, debris: 1, blood: 1.4, shatter: 1, shake: 1 },
  mud: { label: "Scalded by hot mud", damage: 45, blast: 0.35, fire: 0.6, flash: 0.5, smoke: 0.9, debris: 0.6, blood: 0.9, shatter: 0.7, shake: 0.5 },
  fall: { label: "Fell into the void", damage: 100, blast: 0.6, fire: 0.4, flash: 0.8, smoke: 0.6, debris: 0.4, blood: 0.8, shatter: 1.2, shake: 0.3 },
};
export const deathOf = (kind) => DEATHS[kind === "blast" || kind === "mine-click" ? "mine" : kind] ?? DEATHS.spikes;

// Run fn with the explosion / blood / shatter settings scaled for this kind
// of death, then put them back (the effects read them when they fire)
export const withDeathFx = (kind, fn) => {
  const D = deathOf(kind);
  const E = fxSettings.explosion, B = fxSettings.blood, X = fxSettings.shatter;
  const saved = { E: { ...E }, B: { ...B }, X: { ...X } };
  E.puffSize *= Math.max(0.05, D.blast);
  E.height *= Math.max(0.05, D.blast);
  E.radius *= Math.max(0.2, Math.sqrt(D.blast));
  E.fire = D.fire;
  E.flash *= D.flash;
  E.density = Math.min(1, E.density * D.smoke);
  E.debris = Math.round(E.debris * D.debris);
  E.shake *= D.shake;
  B.amount = Math.round(B.amount * D.blood);
  X.speed *= D.shatter;
  try {
    return fn(E);
  } finally {
    Object.assign(E, saved.E);
    Object.assign(B, saved.B);
    Object.assign(X, saved.X);
  }
};

// The after-death scene, edited in the Leva "after death" folder
export const AFTER = {
  duration: 4.2, // seconds from the explosion to the restart
  camHeight: 4.5, // the camera rises this far above the spot...
  camBack: 6, // ...and pulls back this far
  camOrbit: 0.18, // slow turn round the spot (radians a second)
  rise: 2.2, // seconds for the camera to get there
  follow: 0.6, // how far the camera's gaze follows the ghost up (0..1)
  ghost: true, // the ball's ghost rises with wings and a halo
  ghostRise: 5, // how high it goes
  ghostDelay: 0.6, // after the explosion
  flap: 7, // wing beats (per second, times 2π)
  overlay: true, // R.I.P. card and the white-out into the restart
};
