// Tunable death / explosion effects (issue #20). Player.jsx copies its Leva
// controls ("explosion", "blood", "shatter") in here every render; the effects
// read these when they fire, so changes apply to the next blast.
export const fxSettings = {
  explosion: {
    radius: 1, // cone width
    height: 1, // how hard the plumes shoot up
    density: 0.8, // share of the puff pool used (0..1)
    puffSize: 1,
    life: 1, // how long the clouds hang
    sideCones: 11, // number of jets
    opacity: 0.9, // smoke and grit see-through-ness (1 = solid)
    grit: 0.6,
    gritSize: 1, // fine specks along the jets (0..1)
    baseSize: 1, // puff size at the core
    taper: 0.9, // how fast jets thin out away from the core
    fire: 0.7, // amount of hot core (0..1)
    flash: 1,
    debris: 30,
    shake: 0.4,
    smokeColor: "#a8835c", // the cloud just after the fire
    sootColor: "#8c8884", // what it fades to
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
