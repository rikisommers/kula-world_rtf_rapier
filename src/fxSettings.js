// Tunable death / explosion effects (issue #20). Player.jsx copies its Leva
// controls ("explosion", "blood", "shatter") in here every render; the effects
// read these when they fire, so changes apply to the next blast.
export const fxSettings = {
  explosion: {
    radius: 1, // cone width
    height: 1, // how hard the plumes shoot up
    density: 0.6, // share of the puff pool used (0..1)
    puffSize: 1,
    life: 1, // how long the clouds hang
    sideCones: 5,
    baseSize: 0.3, // puff size at the ground (narrow base of the plume)
    taper: 1, // how much puffs grow per unit of height (the plume fans out)
    fire: 0.7, // amount of hot core (0..1)
    flash: 1,
    debris: 30,
    shake: 0.4,
    smokeColor: "#73614d", // the cloud just after the fire
    sootColor: "#45403b", // what it fades to
  },
  blood: {
    amount: 160, // droplets
    color: "#5e0606",
    size: 1,
    speed: 1,
    splatSize: 1,
    mist: 40,
    mistSize: 1,
  },
  shatter: {
    speed: 1,
    spin: 1,
    life: 1.9,
  },
};
