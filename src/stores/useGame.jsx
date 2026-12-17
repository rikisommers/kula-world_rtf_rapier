import { create } from 'zustand'
import { subscribeWithSelector } from 'zustand/middleware'
import { LEVELS, RAMP } from '../levels/index.js'

export const movementStateDict = {
  IDLE: "idle",
  FORWARD: "forward",
  BACKWARD: "backward",
  MOVE_LEFT: "move_left",
  MOVE_RIGHT: "move_right",
};




// Player position for the HUD map, written every frame by Player.
// Kept outside zustand so it never triggers React re-renders.
export const playerTracker = { x: 0, y: 0, z: 0, fx: 0, fz: -1 };

export const BALLS = ["basketball", "tennis", "sky", "flower"];

export const ROUND_SECONDS = 120; // time limit per level
export const LEVEL_ORDER = RAMP; // "next level" order: easiest to hardest (issue #21)
const TIME_BONUS = 10; // points per second left

const fresh = { points: 0, keysFound: 0, secretsFound: 0, coinsFound: 0, review: null, gun: false, ammo: 0, holstered: false, droppedGun: null, broken: [], blockHits: {}, health: 100, effects: {}, hitAt: 0, timeAdded: 0, special: null, specialsDone: [], specialResult: null, switches: {} };

// Special stages (issue #42): points per coin, and the bonus for collecting
// the stage's target number of coins
export const SPECIAL_COIN_POINTS = 20;
export const SPECIAL_CLEAR_BONUS = 1000;

// Supply drops (issue #30): what each crate holds
export const DROP_ROUNDS = 30;

const useGame = create(subscribeWithSelector((set, get) =>
{



    return {
        objectPositions: [],
        blocksCount: 10,
        blocksSeed: 0,
        phase: 'ready',
        startTime: 0,
        endTime: 0,
        rotation: [0, 0, 0],

        // ------------------------------ HUD
        ball: BALLS[0],
        points: 0,
        secretsFound: 0,
        keysFound: 0,
        coinsFound: 0,
        review: null, // stats shown on the level review screen (issue #19)
        prizes: [false, false, false, false, false], // level prize slots
        levelBlocks: [],
        levelId: "test", // see src/levels (issue #18); "test" = the original level

        setLevelId: (levelId) => set({ levelId, phase: "ready", ...fresh }),
        // Load a level fresh even if it's the same id (a regenerated level, #21)
        levelVersion: 0,
        loadLevel: (levelId) => set((state) => ({ levelId, levelVersion: state.levelVersion + 1, phase: "ready", ...fresh })),

        // The level is done (the end block will call this, #23): stop the
        // clock, add the time bonus and show the review screen
        finishLevel: () =>
          set((state) => {
            if (state.phase !== "playing" && state.phase !== "ready") return {};
            const used = state.phase === "playing" ? Math.min(ROUND_SECONDS, Math.round((Date.now() - state.startTime) / 1000)) : 0;
            const left = ROUND_SECONDS - used;
            const blocks = state.levelBlocks;
            const coinsTotal = blocks.filter((b) => b[3] === "cube" && b[5] === true).length;
            const keysTotal = blocks.filter((b) => b[3] === "key").length;
            const secretsTotal = blocks.filter((b) => b[3] === "key" || b[3] === "secret").length;
            const bonus = left * TIME_BONUS;
            const stars = 1 + (state.coinsFound >= coinsTotal ? 1 : 0) + (state.keysFound >= keysTotal && left >= 30 ? 1 : 0);
            return {
              phase: "review",
              endTime: Date.now(),
              points: state.points + bonus,
              review: {
                levelId: state.levelId,
                used,
                left,
                bonus,
                coins: [state.coinsFound, coinsTotal],
                keys: [state.keysFound, keysTotal],
                secrets: [state.secretsFound, secretsTotal],
                points: state.points + bonus,
                stars,
              },
            };
          }),
        // From the review screen: the next level in order (wraps round), or again
        nextLevel: () =>
          set((state) => {
            const i = LEVEL_ORDER.indexOf(state.levelId);
            return { levelId: LEVEL_ORDER[(i + 1) % LEVEL_ORDER.length], phase: "ready", blocksSeed: Math.random(), ...fresh };
          }),
        retryLevel: () => set({ phase: "ready", blocksSeed: Math.random(), ...fresh }),

        setBall: (ball) => set({ ball }),
        cycleBall: (step) =>
          set((state) => {
            const i = BALLS.indexOf(state.ball);
            return { ball: BALLS[(i + step + BALLS.length) % BALLS.length] };
          }),
        setLevelBlocks: (levelBlocks) => set({ levelBlocks }),

        // After-death scene (#27): { kind, label, at, duration } while it plays
        afterlife: null,

        // ------------------------------ SPECIAL STAGES (issue #42)
        // A gate block sends the ball to a special stage; when it's over the
        // ball comes back to the gate. The level stays loaded (hidden) and
        // its clock stops while you're away.
        special: null, // { id, cell: "x,y,z" | null, startedAt } while in one
        specialsDone: [], // gate cells used this attempt (each works once)
        specialResult: null, // { id, coins, cleared, points, at } shown back in the level
        enterSpecial: (id, cell = null) =>
          set((state) => (state.special ? {} : { special: { id, cell, startedAt: Date.now() }, specialResult: null })),
        // The stage is over: score it, mark the gate used, restart the clock
        leaveSpecial: ({ coins = 0, cleared = false } = {}) =>
          set((state) => {
            if (!state.special) return {};
            const points = coins * SPECIAL_COIN_POINTS + (cleared ? SPECIAL_CLEAR_BONUS : 0);
            const away = Date.now() - state.special.startedAt;
            return {
              special: null,
              specialsDone: state.special.cell ? [...state.specialsDone, state.special.cell] : state.specialsDone,
              specialResult: { id: state.special.id, coins, cleared, points, at: Date.now() },
              points: state.points + points,
              startTime: state.startTime + away,
            };
          }),

        // ------------------------------ WEAPON (issues #29, #30)
        gun: false,
        ammo: 0,
        dropRounds: DROP_ROUNDS, // rounds in each crate (Leva "supply drop")
        // Spend a round; false when the magazine is empty
        fire: () => {
          if (get().ammo <= 0) return false;
          set((state) => ({ ammo: state.ammo - 1 }));
          return true;
        },
        // ------------------------------ HEALTH (issue #31)
        health: 100,
        effects: {}, // name -> time (performance.now() / 1000) it wears off
        hitAt: 0, // when the ball was last hurt (HUD flash)
        timeAdded: 0, // seconds rations have put on the clock (Timer adds them)
        // Take damage; returns the health left (0 = dead)
        hurt: (amount) => {
          const health = Math.max(0, get().health - amount);
          set({ health, hitAt: performance.now() });
          return health;
        },
        heal: (amount, max = 100) => set((state) => ({ health: Math.min(max, state.health + amount) })),
        addTime: (seconds) =>
          set((state) => ({ timeAdded: state.timeAdded + seconds, startTime: state.startTime + seconds * 1000 })),
        addEffect: (name, seconds) =>
          set((state) => ({ effects: { ...state.effects, [name]: performance.now() / 1000 + seconds } })),

        // Blocks shot to pieces this attempt, as "x,y,z" (Level drops them)
        broken: [],
        // Holster (H): the rifle goes on the ball's back and can't fire
        holstered: false,
        toggleHolster: () => set((state) => (state.gun ? { holstered: !state.holstered } : {})),
        // Drop (G): the rifle lies where the ball was, { position, quaternion }
        // in world space; rolling back over it picks it up (ammo stays with you)
        droppedGun: null,
        dropGun: (pose) => set((state) => (state.gun ? { gun: false, holstered: false, droppedGun: pose } : {})),
        pickUpGun: () => set({ gun: true, holstered: false, droppedGun: null }),
        breakBlock: (cell) => set((state) => ({ broken: [...state.broken, `${cell.x},${cell.y},${cell.z}`] })),
        // Several at once (a column coming down), as "x,y,z" keys
        // button pairs (issue #48, switches.js): switches start off, reset with the level
        switches: {},
        setSwitch: (name, value) => set((state) => ({ switches: { ...state.switches, [name]: value } })),
        breakBlocks: (keys) => set((state) => ({ broken: [...state.broken, ...keys] })),
        // Shots each breakable block has taken this attempt, by "x,y,z"
        blockHits: {},
        hitBlock: (key) => set((state) => ({ blockHits: { ...state.blockHits, [key]: (state.blockHits[key] ?? 0) + 1 } })),
        // A supply crate was opened: the gun crate gives the rifle and a
        // magazine, the ammo crate more rounds (kept even without the gun)
        collectDrop: (kind) =>
          set((state) => ({
            gun: state.gun || kind === "gun",
            ammo: state.ammo + state.dropRounds,
          })),

        // A pickup was collected (see Pickup.jsx): coins score, keys also
        // count as keys and secrets
        collect: (kind, points) =>
          set((state) => ({
            points: state.points + points,
            ...(kind === "coin" && { coinsFound: state.coinsFound + 1 }),
            ...(kind === "key" && {
              keysFound: state.keysFound + 1,
              secretsFound: state.secretsFound + 1,
            }),
          })),
    

       
        setObjectPositions: (newPos) => {
          set({ objectPositions: newPos });
        },

        // Function to set the rotation
        setRotation: (newRotation) => {
          set({ rotation: newRotation });
        },
    
        // Function to get the rotation
        getRotation: () => {
          return this.getState().rotation;
        },
        
        start: () =>
        {
            set((state) =>
            {
              //  console.log('playing')
                if(state.phase === 'ready')
                return { phase: 'playing',startTime: Date.now() }
                return {}
            })
        },
        startParty: () =>
          {
              set((state) =>
              {
                //  console.log('playing')
                  if(state.phase === 'ready')
                  return { phase: 'playing_party',startTime: Date.now() }
                  return {}
              })
          },
        restart: () =>
        {
            set((state) =>
            {
                console.log('ready')
                if(state.phase === 'playing' || state.phase === 'ended')
                return { phase: 'ready', blocksSeed: Math.random(), ...fresh }
                return {}
            })
        },

        end: () =>
        {
            set((state) =>
            {
                console.log('end')
                if(state.phase === 'playing')
                return { phase: 'ended', endTime: Date.now() }
                return {}
            })
        },


        // ------------------------------ GRAVITY


        setGravityDirection: (newGravityDirection) => {
          set({ gravityDirection: newGravityDirection });
        },

       // ------------------------------ CAMERA

       setCameraDirection: (newCameraDirection) => {
        set({ cameraDirection: newCameraDirection });
      },
    }
}))

export default useGame;

// Dev-only handle for automated play-tests (screenshots, input bugs)
if (import.meta.env.DEV) window.__kula = { useGame, playerTracker };
