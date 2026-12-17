import * as THREE from "three";
import { SPECIALS } from "./special/tracks.js";
import { RigidBody, BallCollider } from "@react-three/rapier";
import { useFrame } from "@react-three/fiber";
import { useKeyboardControls, useGLTF } from "@react-three/drei";
import { useEffect, useMemo, useRef } from "react";
import { gsap } from "gsap";
import useGame, { playerTracker } from "./stores/useGame.jsx";
import { hazardBus } from "./hazards.js";
import { useAudioControls } from "./Audio.jsx";
import { useControls, button } from "leva";
import Dust from "./Dust.jsx";
import { WeaponGear, WeaponFX, DroppedGun, WCAM } from "./Weapon.jsx";
import { H, healthPace, healthWobble, healthSway, effectOn } from "./health.js";
import WarpTunnel from "./WarpTunnel.jsx";
import DeathFX from "./DeathFX.jsx";
import Explosion from "./Explosion.jsx";
import Transporter from "./Transporter.jsx";
import { exitOpen } from "./StartEnd.jsx";
import { fxSettings } from "./fxSettings.js";
import { DEATHS, deathOf, withDeathFx, AFTER } from "./deaths.js";
import Ghost from "./Ghost.jsx";

// Kula-style movement: the ball lives on an integer grid. Its centre sits one
// unit "above" the block it stands on, where "above" is the ball's own up axis,
// not world Y. All motion is tweened; gravity is simply "-up" of the group.

const BALL_RADIUS = 0.5;
const STEP_TIME = 0.22; // roll one tile
const EDGE_TIME = 0.4; // half step + 90° swing round the edge + half step
const TURN_TIME = 0.2;
const CLIMB_TIME = 0.18; // tip up onto a wall ahead (short: the ball doesn't travel)
const RUN_SPEED = 1.8; // forward rolling/climbing is this much faster while running

// Jump picked from the keys held when jump is pressed:
//   jump alone            -> stand: straight up, lands where it started
//   jump + forward        -> walk:  fixed leap
//   jump + forward + run  -> run:   longer, slightly higher leap
const JUMPS = {
  stand: { tiles: 0, time: 0.45, height: 1 },
  walk: { tiles: 2, time: 0.5, height: 1 },
  run: { tiles: 3, time: 0.6, height: 1.25 },
};
const MAX_FALL_TILES = 12;

// Per-ball handling. Multipliers on the base values above; bounces are the
// little hops after a landing, each one lower than the last.
const BALL_PHYSICS = {
  basketball: { jumpHeight: 2, jumpTiles: 1, runSpeed: 1, bounces: [] }, // e.g. [0.45, 0.18]
  tennis: { jumpHeight: 1, jumpTiles: 2, runSpeed: 2, bounces: [] }, // e.g. [0.3]
  sky: { jumpHeight: 1, jumpTiles: 1, runSpeed: 1, bounces: [] },
  flower: { jumpHeight: 1, jumpTiles: 1, runSpeed: 1, bounces: [] },
};
const physicsOf = () => BALL_PHYSICS[useGame.getState().ball] ?? BALL_PHYSICS.sky;

const IDLE_SQUASH = 0.95; // idle breathing: height scale at the bottom of the squash
const LAND_SQUASH = 0.86; // height scale at the moment of landing
// Slippery blocks, by material code. Each has its own settings so they can
// be tuned separately: tileTime = seconds per tile (higher = slower),
// throwHeight = arc when thrown off the end of a path.
const SLIPPERY = {
  u: { name: "mud", tileTime: 0.22, throwHeight: 0.2 },
  k: { name: "slippery ice", tileTime: 0.18, throwHeight: 0.3 },
};
const JUMP_GRACE_MS = 70; // jump waits this long for forward, so jump+forward pressed together leaps

// Camera: the point it follows trails the ball on a spring (critically damped
// is 2*sqrt(K); a bit less overshoots slightly), and its orientation eases
// toward the ball's, so turns, edges and walls swing round the ball.
const CAM_STIFFNESS = 160;
const CAM_DAMPING = 2 * Math.sqrt(CAM_STIFFNESS) * 0.85;
const CAM_TURN_RATE = 9; // higher = orientation catches up faster
const CAM_SNAP_DISTANCE = 2; // ball moved this far in one frame = teleport, snap
// Dirt kicks up dust by default; any block can turn it on or off with the
// level entry's options: [x, y, z, type, material, hasCoin, { dust: 0..2 }]
const DUST_DEFAULT = { d: 1, s: 1 }; // dirt, sand
// Warp blocks send the ball to another warp block: the options' warpTo
// [x, y, z] if given, otherwise the next warp block in the level (wrapping)
const WARP = "v";

// Warp look on the ball, done in its vertex shader so the mesh stays simple:
// the bottom tapers to a point and corkscrews (more twist lower down), and it
// fades out as it nears the block's surface. uWarp 0 = normal ball.
const warpUniforms = {
  uWarp: { value: 0 },
  uStretch: { value: 0 }, // 0..1 spaghettified into the hole ("stretch" warp)
  uCenter: { value: new THREE.Vector3() },
  uUp: { value: new THREE.Vector3(0, 1, 0) },
  uSurface: { value: new THREE.Vector3() }, // a point on the warp block's face
};
const addWarpShader = (material) => {
  if (material.userData.warpShader) return;
  material.userData.warpShader = true;
  material.transparent = true; // for the fade; alpha stays 1 the rest of the time
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, warpUniforms);
    shader.vertexShader = `
      uniform float uWarp;
      uniform float uStretch;
      uniform vec3 uCenter;
      uniform vec3 uUp;
      uniform vec3 uSurface;
      varying float vWarpH;
      ${shader.vertexShader}
    `.replace(
      "#include <project_vertex>",
      /* glsl */ `
      vec4 wpos = modelMatrix * vec4(transformed, 1.0);
      if (uStretch > 0.0) {
        // spaghettified by the wormhole: long and thin along up, the bottom
        // (nearest the hole) pulled furthest and thinnest
        vec3 rel = wpos.xyz - uCenter;
        float along = dot(rel, uUp);
        vec3 radial = rel - uUp * along;
        float b = clamp(0.5 - along / ${(2 * BALL_RADIUS).toFixed(2)}, 0.0, 1.0); // 0 top .. 1 bottom
        along = along * (1.0 + 1.8 * uStretch) - uStretch * b * b * ${(2 * BALL_RADIUS).toFixed(2)};
        radial *= (1.0 - 0.6 * uStretch) * (1.0 - 0.7 * uStretch * b);
        wpos.xyz = uCenter + uUp * along + radial;
      }
      if (uWarp > 0.0) {
        vec3 rel = wpos.xyz - uCenter;
        float along = dot(rel, uUp);
        vec3 radial = rel - uUp * along;
        float below = clamp(-along / ${BALL_RADIUS.toFixed(2)}, 0.0, 1.0); // 0 centre .. 1 bottom
        float taper = 1.0 - uWarp * (0.2 + 0.75 * below);   // the bottom pinches most
        float ang = uWarp * (1.0 + below * 6.0);             // twists more lower down
        radial = radial * cos(ang) + cross(uUp, radial) * sin(ang);
        along -= uWarp * below * 0.45;                        // drawn down into a point
        wpos.xyz = uCenter + uUp * along + radial * taper;
      }
      vWarpH = dot(wpos.xyz - uSurface, uUp);
      vec4 mvPosition = viewMatrix * wpos;
      gl_Position = projectionMatrix * mvPosition;
      `
    );
    shader.fragmentShader = `
      uniform float uWarp;
      varying float vWarpH;
      ${shader.fragmentShader}
    `.replace(
      "#include <dithering_fragment>",
      /* glsl */ `
      #include <dithering_fragment>
      if (uWarp > 0.0) {
        if (vWarpH < 0.0) discard;
        gl_FragColor.a *= mix(1.0, smoothstep(0.0, 0.45, vWarpH), uWarp);
      }
      `
    );
  };
  material.needsUpdate = true;
};

const START_POSITION = new THREE.Vector3(0, 0, 0);
const CAMERA_OFFSET = new THREE.Vector3(0, 1.5, 4); // in the ball's local frame (Leva "camera")
const _lookAt = new THREE.Vector3();

const gridKey = (v) =>
  `${Math.round(v.x)},${Math.round(v.y)},${Math.round(v.z)}`;

// The ball's local axes in world space, snapped to whole numbers
const axesOf = (q) => ({
  fwd: new THREE.Vector3(0, 0, -1).applyQuaternion(q).round(),
  up: new THREE.Vector3(0, 1, 0).applyQuaternion(q).round(),
  right: new THREE.Vector3(1, 0, 0).applyQuaternion(q).round(),
});

// Remove float drift after every move: exact grid position, exact 90° rotation
const snapToGrid = (obj) => {
  const { fwd, up, right } = axesOf(obj.quaternion);
  obj.quaternion.setFromRotationMatrix(
    new THREE.Matrix4().makeBasis(right, up, fwd.negate())
  );
  obj.position.round();
};

const _worldPos = new THREE.Vector3();
const _worldQuat = new THREE.Quaternion();
const _camUp = new THREE.Vector3();
const _toBall = new THREE.Vector3();
const _sample = new THREE.Vector3();
const _meshPos = new THREE.Vector3();
const _camTarget = new THREE.Vector3();
const _acc = new THREE.Vector3();
const _tmp = new THREE.Vector3();
const _tmp2 = new THREE.Vector3();
const _shadowPos = new THREE.Vector3();

// Blob shadow: a soft radial falloff on a quad, cheaper than shadow maps.
// Worked out from the UVs in a tiny shader, so there's no texture to load.
const shadowMaterial = new THREE.ShaderMaterial({
  transparent: true,
  depthWrite: false,
  polygonOffset: true,
  polygonOffsetFactor: -2,
  uniforms: { uOpacity: { value: 1 } },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
  fragmentShader: `
    uniform float uOpacity;
    varying vec2 vUv;
    void main() {
      float r = length(vUv - 0.5) * 2.0;
      float a = 1.0 - smoothstep(0.15, 1.0, r);
      gl_FragColor = vec4(0.0, 0.0, 0.0, a * 0.8 * uOpacity);
    }`,
});
const shadowGeometry = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);

// TEMP: ball skins baked in Blender (design/blender/kula_assets.blend).
// Picked with the HUD player select (Q / E or 1-4).
export const BALL_MODELS = {
  basketball: "./ball-basketball.glb",
  tennis: "./ball-tennis.glb",
  sky: "./ball-sky.glb",
  flower: "./ball-flower.glb",
};
Object.values(BALL_MODELS).forEach((url) => useGLTF.preload(url));

const OCCLUSION_STEP = 0.05; // sample spacing along the camera->ball line

export default function Player({ positions }) {
  const { playJump, playLand, playFall, playPop } = useAudioControls();
  const start = useGame((state) => state.start);
  const restart = useGame((state) => state.restart);
  const floorMeshes = useGame((state) => state.objectPositions); // "floor" meshes from SceneInspector

  const ballModel = useGLTF("./ball2.glb");
  // Hooks must run unconditionally; drei caches each GLB.
  const ballSkins = {
    basketball: useGLTF(BALL_MODELS.basketball),
    tennis: useGLTF(BALL_MODELS.tennis),
    sky: useGLTF(BALL_MODELS.sky),
    flower: useGLTF(BALL_MODELS.flower),
  };
  const ballChoice = useGame((state) => state.ball); // picked in the HUD player select
  const ballSkin = useMemo(() => {
    const gltf = ballSkins[ballChoice];
    if (!gltf) return null;
    gltf.scene.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = true;
      [].concat(o.material).forEach(addWarpShader);
    });
    return gltf.scene;
  }, [ballChoice]); // eslint-disable-line react-hooks/exhaustive-deps
  const [subscribeKeys] = useKeyboardControls();
  // Held keys, tracked here rather than read from drei's KeyboardControls:
  // drei only clears a key on its keyup, and a keyup that never arrives
  // (window loses focus, Cmd held on a Mac, a native <select> menu opening)
  // left "forward" stuck on, rolling the ball for ever. These clear on blur,
  // tab switch and Cmd release, and ignore keys typed into form fields.
  const held = useRef(new Set());
  useEffect(() => {
    const inField = (e) => /^(INPUT|SELECT|TEXTAREA)$/.test(e.target?.tagName ?? "") || e.target?.isContentEditable;
    const down = (e) => {
      if (inField(e) || e.metaKey || e.ctrlKey) return;
      held.current.add(e.code);
    };
    const up = (e) => {
      held.current.delete(e.code);
      if (e.key === "Meta" || e.key === "Control") held.current.clear();
    };
    const clear = () => held.current.clear();
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", clear);
    document.addEventListener("visibilitychange", clear);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", clear);
      document.removeEventListener("visibilitychange", clear);
    };
  }, []);
  const getKeys = () => {
    const h = held.current;
    return {
      forward: h.has("KeyW") || h.has("ArrowUp"),
      run: h.has("ShiftLeft") || h.has("ShiftRight"),
    };
  };

  const group = useRef();
  const body = useRef();
  const ball = useRef();
  const squash = useRef(); // scales from the ball's base so it never floats
  const shadow = useRef();
  const sq = useRef({ s: 1 }).current; // current squash amount, 1 = round
  const camFollow = useRef(null); // point the camera trails (springs toward the ball)
  const camFollowVel = useRef(new THREE.Vector3());
  const camQuat = useRef(new THREE.Quaternion()); // eased camera orientation
  const lastForwardDown = useRef(-Infinity);
  const pendingJump = useRef(null); // grace timer while jump waits for forward
  const rollTo = useRef(null); // destination of the plain one-tile roll in progress
  const sliding = useRef(false); // sliding over mud: the ball doesn't spin
  const dying = useRef(false); // a hazard got the ball: input is ignored until respawn
  const shake = useRef(0); // camera shake amplitude, decays each frame

  const busy = useRef(false); // a move is playing; input is queued
  const queued = useRef(null); // one buffered action (turn / jump)
  const timeline = useRef(null);
  const idleTween = useRef(null);
  const lastPosition = useRef(START_POSITION.clone());
  const dust = useRef();
  const fx = useRef(); // death effects: shatter, blood (DeathFX.jsx)
  const previewBlast = useRef(); // Leva "fx preview" explosion

  // Camera placement, in the ball's frame: height above, distance behind,
  // sideways offset, and how far above / ahead of the ball it looks
  const cam = useRef({});
  cam.current = useControls("camera", {
    height: { value: 1.5, min: 0, max: 8, step: 0.05 },
    distance: { value: 4, min: 1, max: 12, step: 0.05 },
    side: { value: 0, min: -4, max: 4, step: 0.05, label: "side offset" },
    lookHeight: { value: 0, min: -1, max: 3, step: 0.05, label: "look height" },
    lookAhead: { value: 0, min: -2, max: 6, step: 0.05, label: "look ahead" },
    fov: { value: 75, min: 25, max: 110, step: 1 },
  });

  // Tune the hazard death effects (read by Explosion.jsx / DeathFX.jsx when they fire)
  const E = fxSettings.explosion, B = fxSettings.blood, X = fxSettings.shatter;
  Object.assign(E, useControls("explosion", {
    radius: { value: E.radius, min: 0.1, max: 1.5, step: 0.05, label: "spread (up ↔ flat)" },
    height: { value: E.height, min: 0.3, max: 3, step: 0.05, label: "blast reach" },
    density: { value: E.density, min: 0.05, max: 1, step: 0.05, label: "cloud density" },
    puffSize: { value: E.puffSize, min: 0.3, max: 3, step: 0.05, label: "puff size" },
    life: { value: E.life, min: 0.3, max: 3, step: 0.05, label: "cloud life" },
    sideCones: { value: E.sideCones, min: 1, max: 24, step: 1, label: "jets" },
    opacity: { value: E.opacity, min: 0.05, max: 1, step: 0.05, label: "smoke opacity" },
    grit: { value: E.grit, min: 0, max: 1, step: 0.05, label: "grit" },
    gritSize: { value: E.gritSize, min: 0.2, max: 5, step: 0.05, label: "grit size" },
    baseSize: { value: E.baseSize, min: 0.05, max: 1.5, step: 0.05, label: "core size" },
    taper: { value: E.taper, min: 0, max: 3, step: 0.05, label: "jet thinning" },
    fire: { value: E.fire, min: 0, max: 1, step: 0.05, label: "fire" },
    flash: { value: E.flash, min: 0, max: 3, step: 0.05, label: "flash" },
    debris: { value: E.debris, min: 0, max: 60, step: 1, label: "debris" },
    shake: { value: E.shake, min: 0, max: 1.5, step: 0.05, label: "camera shake" },
    smokeColor: { value: E.smokeColor, label: "smoke colour (tan)" },
    sootColor: { value: E.sootColor, label: "soot colour (grey)" },
  }));
  Object.assign(B, useControls("blood", {
    color: { value: B.color, label: "blood colour" },
    amount: { value: B.amount, min: 0, max: 400, step: 5, label: "droplets" },
    size: { value: B.size, min: 0.2, max: 3, step: 0.05, label: "droplet size" },
    speed: { value: B.speed, min: 0.2, max: 3, step: 0.05, label: "spray speed" },
    splatSize: { value: B.splatSize, min: 0.2, max: 3, step: 0.05, label: "splat size" },
    mist: { value: B.mist, min: 0, max: 80, step: 1, label: "mist puffs" },
    mistSize: { value: B.mistSize, min: 0.2, max: 3, step: 0.05, label: "mist size" },
  }));
  Object.assign(X, useControls("shatter", {
    speed: { value: X.speed, min: 0.2, max: 3, step: 0.05, label: "fly speed" },
    spin: { value: X.spin, min: 0, max: 3, step: 0.05, label: "spin" },
    life: { value: X.life, min: 0.4, max: 4, step: 0.05, label: "life (s)" },
  }));
  // Deaths (#31): one folder per kind, health damage and its take on the
  // explosion (multipliers on the explosion / blood / shatter folders)
  for (const [kind, D] of Object.entries(DEATHS)) {
    // eslint-disable-next-line react-hooks/rules-of-hooks
    Object.assign(D, useControls(`death: ${kind}`, {
      damage: { value: D.damage, min: 0, max: 100, step: 1, label: "health damage" },
      blast: { value: D.blast, min: 0, max: 2.5, step: 0.05, label: "blast size" },
      fire: { value: D.fire, min: 0, max: 1, step: 0.05 },
      flash: { value: D.flash, min: 0, max: 3, step: 0.05 },
      smoke: { value: D.smoke, min: 0, max: 2, step: 0.05 },
      debris: { value: D.debris, min: 0, max: 3, step: 0.05 },
      blood: { value: D.blood, min: 0, max: 3, step: 0.05 },
      shatter: { value: D.shatter, min: 0.2, max: 3, step: 0.05, label: "shard speed" },
      shake: { value: D.shake, min: 0, max: 3, step: 0.05, label: "camera shake" },
      // plays the full death whatever the health (health is set to 1 first)
      [`play ${kind} death`]: button(() => {
        useGame.setState({ health: 1 });
        graceUntil.current = 0;
        if (kind === "mine") {
          withDeathFx("mine", () => blastAtBall());
          hazardBus.kill?.("blast");
        } else hazardBus.kill?.(kind === "fall" ? "fall-test" : kind);
      }),
    }, { collapsed: true }));
  }
  Object.assign(AFTER, useControls("after death", {
    duration: { value: AFTER.duration, min: 1, max: 10, step: 0.1, label: "length (s)" },
    rise: { value: AFTER.rise, min: 0.3, max: 6, step: 0.1, label: "camera move (s)" },
    camHeight: { value: AFTER.camHeight, min: 0, max: 20, step: 0.25, label: "camera rises" },
    camBack: { value: AFTER.camBack, min: 0, max: 15, step: 0.25, label: "camera pulls back" },
    camOrbit: { value: AFTER.camOrbit, min: -1, max: 1, step: 0.01, label: "camera orbit" },
    follow: { value: AFTER.follow, min: 0, max: 1, step: 0.05, label: "camera follows ghost" },
    ghost: { value: AFTER.ghost, label: "ghost rises" },
    ghostRise: { value: AFTER.ghostRise, min: 1, max: 20, step: 0.25, label: "ghost height" },
    ghostDelay: { value: AFTER.ghostDelay, min: 0, max: 3, step: 0.05, label: "ghost delay (s)" },
    flap: { value: AFTER.flap, min: 0, max: 20, step: 0.5, label: "wing beats" },
    overlay: { value: AFTER.overlay, label: "R.I.P. card" },
  }, { collapsed: true }));

  // Fire the effects on the spot: the blast alone (ball unharmed), or the full mine death
  const blastAtBall = () => {
    const g = group.current;
    if (!g) return;
    const { up } = axesOf(g.quaternion);
    previewBlast.current?.fire(g.position.clone().round().sub(up));
  };
  useControls("fx preview", {
    "explosion at ball": button(() => blastAtBall()),
    "mine death": button(() => {
      blastAtBall();
      hazardBus.kill?.("blast");
    }),
    "blood only": button(() => {
      const g = group.current;
      if (g) fx.current?.blood(g.position.clone(), axesOf(g.quaternion).up, 1);
    }),
  });
  const tunnel = useRef();
  const transporter = useRef(); // beam-out on the end pad (#23)
  const gear = useRef(); // headband + rifle: beam out with the ball
  const dustTravel = useRef(0); // distance rolled on dusty ground since the last puff
  // Level controls, one folder per dusty block: density = particles per
  // puff, size = particle size, frequency = puffs per tile rolled
  const dustControls = (d) => ({
    density: { value: d.density, min: 0, max: 3, step: 0.05 },
    size: { value: d.size, min: 0.3, max: 3, step: 0.05 },
    frequency: { value: d.frequency, min: 0.25, max: 4, step: 0.05 },
    color: d.color,
  });
  // Warp animation: "stretch" = spaghettified into the hole and out of the
  // other one instantly; "tube ride" = rides a glowing tube between them
  const { animation: warpAnimation } = useControls("warp", {
    animation: { options: ["stretch", "tube ride"] },
  });
  const warpAnim = useRef(warpAnimation);
  warpAnim.current = warpAnimation;
  const dustLooks = {
    d: useControls("dust: dirt", dustControls({ density: 1, size: 1, frequency: 1, color: "#c9ad84" })),
    // sand: finer, paler grains
    s: useControls("dust: sand", dustControls({ density: 1.2, size: 0.7, frequency: 1.5, color: "#ecd9a8" })),
  };
  const dustLookAt = (v) => dustLooks[materials.current.get(gridKey(v))] ?? dustLooks.d;
  const warpedTo = useRef(""); // warp cell just arrived on (don't warp straight back)
  const meshesByCell = useRef(null); // "x,y,z" -> floor meshes in that grid cell
  const hiddenMeshes = useRef(new Set());

  // Rebuild the cell lookup whenever the level's floor meshes change
  useEffect(() => {
    hiddenMeshes.current.forEach((m) => (m.visible = true));
    hiddenMeshes.current = new Set();
    meshesByCell.current = null;
  }, [floorMeshes]);

  // Hide every block between the camera and the ball. Walks the line from the
  // camera to the ball's near surface in small steps and looks up each grid
  // cell it passes through, so it also catches the camera sitting inside a
  // block (a raycast starting inside a box misses its faces).
  const updateOcclusion = (cameraPos, ballPos) => {
    if (!meshesByCell.current) {
      if (!floorMeshes.length) return;
      const map = new Map();
      floorMeshes.forEach((mesh) => {
        const key = gridKey(mesh.getWorldPosition(_meshPos));
        if (!map.has(key)) map.set(key, []);
        map.get(key).push(mesh);
      });
      meshesByCell.current = map;
    }

    _toBall.subVectors(ballPos, cameraPos);
    const length = _toBall.length() - BALL_RADIUS;
    _toBall.normalize();

    const blocking = new Set();
    let lastKey = null;
    for (let d = 0; d <= length; d += OCCLUSION_STEP) {
      const key = gridKey(_sample.copy(cameraPos).addScaledVector(_toBall, d));
      if (key === lastKey) continue;
      lastKey = key;
      meshesByCell.current.get(key)?.forEach((mesh) => blocking.add(mesh));
    }

    hiddenMeshes.current.forEach((mesh) => {
      if (!blocking.has(mesh)) mesh.visible = true;
    });
    blocking.forEach((mesh) => (mesh.visible = false));
    hiddenMeshes.current = blocking;
  };

  // ---------------------------------------------------------------- level grid
  // "x,y,z" -> block type / material code. Exact lookups instead of raycasts.
  const blocks = useRef(new Map());
  const materials = useRef(new Map());
  const options = useRef(new Map()); // per-block options (7th level entry field)
  const warpBlocks = useRef([]);
  useEffect(() => {
    const map = new Map();
    const mats = new Map();
    const opts = new Map();
    const warps = [];
    positions.forEach(([x, y, z, type, material, , options]) => {
      const key = gridKey({ x, y, z });
      map.set(key, type);
      mats.set(key, material);
      if (options) opts.set(key, options);
      if (material === WARP) warps.push(new THREE.Vector3(x, y, z));
    });
    blocks.current = map;
    materials.current = mats;
    options.current = opts;
    warpBlocks.current = warps;
  }, [positions]);

  const hasBlock = (v) => blocks.current.has(gridKey(v));
  const materialAt = (v) => materials.current.get(gridKey(v));
  const weaponFx = useRef();
  const blockType = (v) => blocks.current.get(gridKey(v));
  const slipperyAt = (v) => SLIPPERY[materials.current.get(gridKey(v))]; // settings or undefined
  const dustAt = (v) => {
    const key = gridKey(v);
    return options.current.get(key)?.dust ?? DUST_DEFAULT[materials.current.get(key)] ?? 0;
  };
  // Puff of dust kicked up behind the ball if the block under it is dusty
  // (behind, so the ball doesn't hide it from the camera)
  const puffAt = (ballPos, up, scale = 1) => {
    const amount = dustAt(ballPos.clone().round().sub(up)) * scale;
    const { fwd } = axesOf(group.current.quaternion);
    const at = ballPos.clone().addScaledVector(up, -BALL_RADIUS + 0.15).addScaledVector(fwd, -0.45);
    if (amount > 0) dust.current?.puff(at, up, amount, fwd.clone().negate(), dustLookAt(ballPos.clone().round().sub(up)));
  };

  // ---------------------------------------------------------------- idle squash
  // Squash about the contact point: shorter and slightly wider, base fixed
  const applySquash = () => {
    const k = squash.current;
    if (!k) return;
    const wide = 1 + (1 - sq.s) * 0.5;
    k.scale.set(wide, sq.s, wide);
    k.position.y = (sq.s - 1) * BALL_RADIUS;
  };

  const startIdle = () => {
    idleTween.current?.kill();
    idleTween.current = gsap.to(sq, {
      s: IDLE_SQUASH,
      duration: 0.7,
      ease: "sine.inOut",
      repeat: -1,
      yoyo: true,
      onUpdate: applySquash,
    });
  };

  const stopIdle = () => {
    idleTween.current?.kill();
    idleTween.current = gsap.to(sq, { s: 1, duration: 0.12, onUpdate: applySquash });
  };

  // Landing squash added to a timeline: squash down, then spring back
  const addLandSquash = (tl, amount = LAND_SQUASH) =>
    tl
      .to(sq, { s: amount, duration: 0.06, ease: "power2.out", onUpdate: applySquash })
      .to(sq, { s: 1, duration: 0.18, ease: "back.out(3)", onUpdate: applySquash });

  // ---------------------------------------------------------------- action lifecycle
  const finish = () => {
    const g = group.current;
    snapToGrid(g);
    busy.current = false;
    rollTo.current = null;
    sliding.current = false;
    timeline.current = null;

    const { up } = axesOf(g.quaternion);
    const under = g.position.clone().sub(up);
    lastSafe.current.copy(g.position);
    // Special stage gate (#42): beam out to the stage; the ball comes back
    // here when it's over (see the "special" subscription below). Each gate
    // works once per attempt.
    const gate = options.current.get(gridKey(under))?.special;
    if (gate && SPECIALS[gate] && !useGame.getState().specialsDone.includes(gridKey(under))) { // (no edited stage made yet: no gate)
      busy.current = true;
      const cell = gridKey(under);
      transporter.current?.play([ball.current, gear.current], () => useGame.getState().enterSpecial(gate, cell));
      return;
    }
    // End pad (#23): with every key found, beam out to the review screen.
    // Locked, the pad flashes red and the ball carries on (StartEnd.jsx).
    if (blockType(under) === "end" && exitOpen()) {
      busy.current = true; // no more input: the ball is leaving
      transporter.current?.play([ball.current, gear.current], () => useGame.getState().finishLevel());
      return;
    }
    if (gridKey(under) !== warpedTo.current) warpedTo.current = "";
    if (warp(under, up)) return;

    const next = queued.current;
    queued.current = null;
    if (next) next();
    else if (slide()) return; // resting on mud: slide on
    else if (!getKeys().forward) startIdle();
  };

  const begin = () => {
    busy.current = true;
    rollTo.current = null;
    stopIdle();
    timeline.current = gsap.timeline({ onComplete: finish });
    return timeline.current;
  };

  const reset = () => {
    sliding.current = false;
    warpUniforms.uWarp.value = 0;
    warpUniforms.uStretch.value = 0;
    tunnel.current?.hide();
    transporter.current?.clear();
    ghost.current?.clear();
    deathCam.current = null;
    if (useGame.getState().afterlife) useGame.setState({ afterlife: null });
    dying.current = false;
    fx.current?.clear();
    if (squash.current) {
      squash.current.rotation.set(0, 0, 0);
      squash.current.visible = true;
    }
    clearTimeout(pendingJump.current);
    pendingJump.current = null;
    timeline.current?.kill();
    timeline.current = null;
    queued.current = null;
    busy.current = false;
    const g = group.current;
    if (!g) return;
    g.position.copy(START_POSITION);
    g.quaternion.identity();
    g.scale.set(1, 1, 1);
    sq.s = 1;
    applySquash();
    camFollow.current = null; // snap the camera on respawn
    lastPosition.current.copy(START_POSITION);
    startIdle();
  };

  // ---------------------------------------------------------------- hazard deaths
  // Called by hazard blocks (hazards.js). The move in progress is cut off,
  // the ball is held, popped and deflated, then the level restarts.
  //   spikes: the teeth punch in, a jolt, then it sags flat on them hissing
  //   pit:    it drops through the lid onto the stakes, then sags
  //   mine-click: frozen on the plate (the mine then calls "blast")
  //   blast:  thrown up and shredded in the fireball
  const graceUntil = useRef(0);
  const ghost = useRef(); // the ball's ghost, after death (#27)
  const deathCam = useRef(null); // { t, at, up, from } while the after-death camera runs
  const lastSafe = useRef(new THREE.Vector3()); // last block the ball rested on (fall survival)

  // Freeze the ball: no input, nothing queued
  const hold = () => {
    timeline.current?.kill();
    clearTimeout(pendingJump.current);
    pendingJump.current = null;
    queued.current = null;
    rollTo.current = null;
    busy.current = true;
    idleTween.current?.kill();
  };

  // Every death ends here (#31): the ball explodes with this kind's blast,
  // then the after-death scene plays (#27) and the level restarts
  const explode = (kind) => {
    dying.current = true;
    hold();
    const g = group.current;
    const { up } = axesOf(g.quaternion);
    const D = deathOf(kind);
    playPop();
    withDeathFx(kind, (E) => {
      // the mine fires its own blast (HazardMine.jsx); others blow here
      if (kind !== "blast" && D.blast > 0) previewBlast.current?.fire(g.position.clone().addScaledVector(up, -0.5));
      shake.current = E.shake;
      if (ball.current) fx.current?.shatter(ball.current, g.position.clone(), up);
      fx.current?.blood(g.position.clone(), up, 1);
    });
    if (squash.current) squash.current.visible = false; // ball, headband and rifle
    afterlife(kind, g.position.clone(), up);
  };

  // After death: the camera pulls back and rises to look down on the spot,
  // the ghost rises, an R.I.P. card fades in and whites out into the restart.
  // Any key or click after a moment skips to the restart.
  const afterlife = (kind, at, up) => {
    useGame.setState({ afterlife: { kind: kind === "blast" ? "mine" : kind, label: deathOf(kind).label, at: performance.now(), duration: AFTER.duration } });
    deathCam.current = { t: 0, at, up, from: null };
    ghost.current?.play(at, up);
    const tl = gsap.timeline();
    timeline.current = tl;
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      window.removeEventListener("keydown", skip);
      window.removeEventListener("pointerdown", skip);
      restart();
      reset();
    };
    const skip = () => deathCam.current && deathCam.current.t > 1 && finish();
    window.addEventListener("keydown", skip);
    window.addEventListener("pointerdown", skip);
    tl.to({}, { duration: AFTER.duration });
    tl.call(finish);
  };

  const die = (kind) => {
    if (kind === "blast") return blastDeath();
    if (deathCam.current) return;
    if (kind === "fall-test") return dying.current ? null : fallDeath();
    if (dying.current) return;
    if (kind === "mine-click") {
      // pressed onto the plate: a little squash, and hold still for the blast
      dying.current = true;
      hold();
      const tl = gsap.timeline();
      timeline.current = tl;
      tl.to(sq, { s: 0.9, duration: 0.06, ease: "power2.out", onUpdate: applySquash });
      return;
    }
    // Health (#31): every kind hurts by its own amount; the ball dies only
    // when it runs out
    const D = DEATHS[kind];
    if (D) {
      const t = performance.now() / 1000;
      if (t < graceUntil.current) return;
      graceUntil.current = t + H.grace;
      if (useGame.getState().hurt(D.damage) > 0) return survive(kind);
    }
    dying.current = true;
    hold();
    const g = group.current;
    const { up } = axesOf(g.quaternion);
    const tl = gsap.timeline();
    timeline.current = tl;
    shake.current = 0.08;
    if (kind === "pit") {
      // drop through the lid onto the stakes, then blow
      const down = g.position.clone().round().addScaledVector(up, -0.45);
      tl.to(g.position, { x: down.x, y: down.y, z: down.z, duration: 0.34, ease: "power2.in" });
    } else {
      // the teeth punch in: a jolt up, then blow
      const p0 = g.position.clone();
      const hit = p0.clone().addScaledVector(up, 0.1);
      tl.to(g.position, { x: hit.x, y: hit.y, z: hit.z, duration: 0.05, ease: "power2.out" })
        .to(g.position, { x: p0.x, y: p0.y, z: p0.z, duration: 0.12, ease: "power2.in" });
    }
    tl.call(() => explode(kind));
  };
  // Hurt but alive: spikes jab and the ball rolls on; a pit drops it onto the
  // stakes and it scrambles back out to the tile it came from
  const survive = (kind) => {
    const g = group.current;
    const { up, fwd } = axesOf(g.quaternion);
    shake.current = 0.06;
    fx.current?.blood(g.position.clone(), up, 0.25);
    if (kind !== "pit") {
      const k = squash.current;
      if (k) gsap.fromTo(k.rotation, { z: 0.12 }, { z: 0, duration: 0.3, ease: "elastic.out(1, 0.3)" });
      return;
    }
    // where to climb out to: back the way it came, else any open neighbour
    const cell = g.position.clone().round();
    const right = new THREE.Vector3().crossVectors(fwd, up);
    const exits = [fwd.clone().negate(), right, right.clone().negate(), fwd.clone()]
      .map((d) => cell.clone().add(d))
      .filter((c) => hasBlock(c.clone().sub(up)) && !hasBlock(c));
    if (!exits.length) {
      useGame.setState({ health: 0 });
      graceUntil.current = 0;
      return die(kind);
    }
    dying.current = true; // no input while it's in the pit
    hold();
    const out = exits[0];
    const down = cell.clone().addScaledVector(up, -0.45);
    const tl = gsap.timeline();
    timeline.current = tl;
    tl.to(g.position, { x: down.x, y: down.y, z: down.z, duration: 0.34, ease: "power2.in" });
    tl.call(playPop);
    tl.to(sq, { s: 0.75, duration: 0.12, ease: "power2.out", onUpdate: applySquash });
    tl.to(sq, { s: 1, duration: 0.3, ease: "elastic.out(1, 0.4)", onUpdate: applySquash });
    // hop up and out
    const arc = { t: 0 };
    const from = down.clone();
    tl.to(arc, {
      t: 1,
      duration: 0.45,
      ease: "power1.inOut",
      onUpdate: () => {
        g.position.lerpVectors(from, out, arc.t).addScaledVector(up, Math.sin(arc.t * Math.PI) * 0.9);
      },
    }, "+=0.35");
    tl.call(() => {
      snapToGrid(g);
      dying.current = false;
      busy.current = false;
      timeline.current = null;
    });
  };
  // The mine went off under the ball (HazardMine fires the blast itself)
  const blastDeath = () => {
    if (deathCam.current) return; // already dead: the after-death scene is playing
    if (!dying.current) die("mine-click"); // freeze first if the click was missed
    const g = group.current;
    const t = performance.now() / 1000;
    graceUntil.current = t + H.grace;
    if (useGame.getState().hurt(DEATHS.mine.damage) > 0) {
      // survived: blown up into the air and down again, bloodied
      timeline.current?.kill();
      const { up } = axesOf(g.quaternion);
      const p0 = g.position.clone().round();
      shake.current = fxSettings.explosion.shake * DEATHS.mine.shake;
      fx.current?.blood(g.position.clone(), up, 0.5);
      const arc = { t: 0 };
      const tl = gsap.timeline();
      timeline.current = tl;
      tl.to(sq, { s: 1, duration: 0.1, onUpdate: applySquash });
      tl.to(arc, { t: 1, duration: 0.8, ease: "none", onUpdate: () => g.position.copy(p0).addScaledVector(up, Math.sin(arc.t * Math.PI) * 2.2) }, 0);
      tl.call(() => {
        snapToGrid(g);
        dying.current = false;
        busy.current = false;
        timeline.current = null;
        startIdle();
      });
      return;
    }
    explode("blast");
  };
  // Off the edge: drop a little way, then blow (or, with fall damage under
  // the health left, land back on the last block it rested on)
  const fallDeath = () => {
    const g = group.current;
    if (useGame.getState().hurt(DEATHS.fall.damage) > 0) {
      hold();
      g.position.copy(lastSafe.current);
      sq.s = 0.2;
      applySquash();
      const tl = gsap.timeline();
      timeline.current = tl;
      tl.to(sq, { s: 1, duration: 0.4, ease: "back.out(2)", onUpdate: applySquash });
      tl.call(() => {
        busy.current = false;
        timeline.current = null;
        camFollow.current = null;
        startIdle();
      });
      return;
    }
    explode("fall");
  };
  useEffect(() => {
    hazardBus.kill = die;
    return () => {
      if (hazardBus.kill === die) hazardBus.kill = null;
    };
  });

  // ---------------------------------------------------------------- turning
  // Rotate about the ball's own up axis (works on floors, walls and ceilings)
  const turn = (angle) => {
    if (busy.current) {
      queued.current = () => turn(angle);
      return;
    }
    const g = group.current;
    const q0 = g.quaternion.clone();
    const q1 = new THREE.Quaternion()
      .setFromAxisAngle(axesOf(q0).up, angle)
      .multiply(q0);
    const s = { t: 0 };
    const high = effectOn("high"); // the joint: loose, overshooting turns (#31)
    begin().to(s, {
      t: 1,
      duration: TURN_TIME * healthPace() * (high ? 1.8 : 1),
      ease: high ? "back.out(3.5)" : "power1.inOut",
      onUpdate: () => g.quaternion.slerpQuaternions(q0, q1, s.t),
    });
  };

  // ---------------------------------------------------------------- rolling
  const stepForward = () => {
    if (busy.current) return;
    const g = group.current;
    const { fwd, up, right } = axesOf(g.quaternion);
    const pos = g.position.clone().round();
    const below = pos.clone().sub(up); // the block we stand on
    // On mud / slippery ice the ball can't roll: it slides, and never climbs
    // or rounds an edge
    if (slipperyAt(below)) {
      slide();
      return;
    }
    const { forward, run } = getKeys();
    // shorter tweens while running; longer when hurt (#31)
    const pace = (run ? 1 / (RUN_SPEED * physicsOf().runSpeed) : 1) * healthPace();
    const ease = forward ? "none" : "power1.inOut"; // no slow-down between held steps

    const tl = begin();

    if (hasBlock(pos.clone().add(fwd))) {
      // Wall ahead: climb it. The ball already touches the wall's face, so it
      // stays put and tips back 90° about its right axis: the wall becomes the
      // new floor (new up = old back) and the old up becomes the new forward.
      const q0 = g.quaternion.clone();
      const q1 = new THREE.Quaternion()
        .setFromAxisAngle(right, Math.PI / 2)
        .multiply(q0);
      // Keep the ball spinning while it tips, so it reads as rolling up the wall
      const s = { t: 0, last: 0 };
      tl.to(s, {
        t: 1,
        duration: CLIMB_TIME * pace,
        ease,
        onUpdate: () => {
          g.quaternion.slerpQuaternions(q0, q1, s.t);
          ball.current.rotation.x -= (s.t - s.last) * (Math.PI / 2);
          s.last = s.t;
        },
      });
      return;
    }

    if (hasBlock(below.clone().add(fwd))) {
      // Floor continues: roll exactly one tile
      const to = pos.clone().add(fwd);
      tl.to(g.position, { x: to.x, y: to.y, z: to.z, duration: STEP_TIME * pace, ease: "none" });
      rollTo.current = to; // a jump may cut into this roll
      return;
    }

    // Edge: half step to the lip, swing 90° round the edge, half step down the
    // side face. Afterwards the old forward is the new up, so gravity now
    // pulls into the side of the block.
    const pivot = below.clone().addScaledVector(fwd, 0.5).addScaledVector(up, 0.5);
    const atEdge = pivot.clone().addScaledVector(up, BALL_RADIUS);
    const landing = below.clone().add(fwd);
    const q0 = g.quaternion.clone();
    const q1 = new THREE.Quaternion()
      .setFromAxisAngle(right, -Math.PI / 2)
      .multiply(q0);
    const arm = up.clone().multiplyScalar(BALL_RADIUS);
    const swing = new THREE.Quaternion();
    const s = { t: 0 };

    tl.to(g.position, {
      x: atEdge.x, y: atEdge.y, z: atEdge.z,
      duration: EDGE_TIME * 0.25 * pace,
      ease: "none",
    })
      .to(s, {
        t: 1,
        duration: EDGE_TIME * 0.5 * pace,
        ease: "none",
        onUpdate: () => {
          swing.setFromAxisAngle(right, (-Math.PI / 2) * s.t);
          g.position.copy(pivot).add(arm.clone().applyQuaternion(swing));
          g.quaternion.slerpQuaternions(q0, q1, s.t);
        },
      })
      .to(g.position, {
        x: landing.x, y: landing.y, z: landing.z,
        duration: EDGE_TIME * 0.25 * pace,
        ease: "none",
      });
  };

  // ---------------------------------------------------------------- jumping / falling
  // How many tiles the ball drops along -up from `from` before landing,
  // or null if there is nothing below (fell out of the level).
  const dropDistance = (from, up) => {
    for (let k = 0; k <= MAX_FALL_TILES; k++) {
      if (hasBlock(from.clone().addScaledVector(up, -(k + 1)))) return k;
    }
    return null;
  };

  // Jump press: read forward/run now, or after a short grace period so
  // pressing jump a moment before forward still gives a forward leap.
  const requestJump = () => {
    if (pendingJump.current) return;
    if (getKeys().forward) return jumpNow({ forward: true, run: getKeys().run });
    pendingJump.current = setTimeout(() => {
      pendingJump.current = null;
      const k = getKeys();
      const forward = k.forward || performance.now() - lastForwardDown.current < 150;
      jumpNow({ forward, run: k.run });
    }, JUMP_GRACE_MS);
  };

  // Forward arriving while a jump waits for it: leap now
  const onForwardDown = () => {
    lastForwardDown.current = performance.now();
    if (!pendingJump.current) return;
    clearTimeout(pendingJump.current);
    pendingJump.current = null;
    jumpNow({ forward: true, run: getKeys().run });
  };

  // Jump right away. A plain roll in progress is cut short: the jump takes
  // off from where the ball is, measured from the tile it was rolling to.
  const jumpNow = (intent) => {
    if (busy.current && rollTo.current && intent.forward) {
      const base = rollTo.current;
      timeline.current?.kill();
      timeline.current = null;
      busy.current = false;
      rollTo.current = null;
      return jump(intent, { base, start: group.current.position.clone() });
    }
    jump(intent);
  };

  // After a jump or a mud throw: drop along -up onto whatever is below `to`,
  // or fall out of the world and respawn. Returns the landing cell, or null.
  const landOrFall = (tl, to, up) => {
    const g = group.current;
    const drop = dropDistance(to, up);
    if (drop === null) {
      const gone = to.clone().addScaledVector(up, -Math.min(MAX_FALL_TILES, 3));
      tl.call(playFall).to(g.position, {
        x: gone.x, y: gone.y, z: gone.z,
        duration: 0.7,
        ease: "power2.in",
      });
      tl.call(fallDeath);
      return null;
    }
    const land = to.clone().addScaledVector(up, -drop);
    if (drop > 0) {
      tl.to(g.position, {
        x: land.x, y: land.y, z: land.z,
        duration: 0.15 * Math.sqrt(drop),
        ease: "power2.in",
      });
    }
    tl.call(playLand);
    tl.call(() => puffAt(land, up, 1.6)); // landing on dirt kicks up more dust
    // Forward held at touchdown: keep rolling. Squash without holding the ball
    // (and skip any ball bounces), so the next step starts straight away.
    tl.call(() => {
      if (!getKeys().forward) return;
      tl.progress(1);
      addLandSquash(gsap.timeline());
    });
    addLandSquash(tl);
    return land;
  };

  // ---------------------------------------------------------------- mud / slippery ice
  // Resting on a slippery block pulls the ball forward, tile by tile, without
  // spinning, until it reaches a normal block. It can't roll round an edge or
  // up a wall from one: at the end of the path it is thrown out one space and
  // drops onto whatever is below (or falls out of the world). A wall ahead
  // just stops it. Each tile takes the tileTime of the block it slides over.
  // Returns false if there was nowhere to slide.
  const slide = () => {
    if (busy.current) return false;
    const g = group.current;
    const { fwd, up } = axesOf(g.quaternion);
    const start = g.position.clone().round();
    let surface = slipperyAt(start.clone().sub(up));
    if (!surface) return false;

    const tl = begin();
    let cur = start.clone();
    let thrown = false;
    let tiles = 0;
    for (let i = 0; i < 64; i++) {
      if (hasBlock(cur.clone().add(fwd))) break; // wall: stop
      if (!hasBlock(cur.clone().sub(up).add(fwd))) {
        thrown = true; // path ends: thrown out
        break;
      }
      const next = cur.clone().add(fwd);
      tl.to(g.position, { x: next.x, y: next.y, z: next.z, duration: surface.tileTime, ease: "none" });
      cur = next;
      tiles++;
      const under = slipperyAt(cur.clone().sub(up));
      if (!under) break; // reached solid ground
      surface = under;
    }
    if (!tiles && !thrown) {
      tl.kill();
      busy.current = false;
      timeline.current = null;
      startIdle(); // begin() stopped it
      return false;
    }

    sliding.current = true;
    if (thrown) {
      const from = cur.clone();
      const out = cur.clone().add(fwd);
      const s = { t: 0 };
      tl.to(s, {
        t: 1,
        duration: surface.tileTime * 1.8,
        ease: "none",
        onUpdate: () =>
          g.position.lerpVectors(from, out, s.t).addScaledVector(up, Math.sin(Math.PI * s.t * 0.5) * surface.throwHeight),
      });
      landOrFall(tl, out, up); // still no spin while it drops (finish/reset clear it)
    } else {
      addLandSquash(tl, 1 - (1 - LAND_SQUASH) * 0.4); // small bump as it stops
    }
    return true;
  };

  // ---------------------------------------------------------------- warp
  // Resting on a warp block: the ball stretches tall and thin and twists as
  // it's sucked down into the wormhole, then comes out of the target warp
  // block the same way in reverse. Returns false if this isn't a warp.
  const warp = (under, up) => {
    if (materials.current.get(gridKey(under)) !== WARP) return false;
    if (gridKey(under) === warpedTo.current) return false; // just came out here
    const warps = warpBlocks.current;
    const custom = options.current.get(gridKey(under))?.warpTo;
    let target = custom ? new THREE.Vector3(...custom) : null;
    if (!target) {
      const i = warps.findIndex((w) => w.equals(under));
      if (warps.length < 2 || i < 0) return false;
      target = warps[(i + 1) % warps.length];
    }
    const g = group.current;
    const k = squash.current;
    const from = g.position.clone();
    // warpUp (issue #21): come out on that face of the target block, turned
    // the shortest way to match; otherwise keep the same up (difficulty.js
    // turnFwd mirrors this)
    const warpUp = custom && options.current.get(gridKey(under))?.warpUp;
    const outUp = warpUp ? new THREE.Vector3(...warpUp) : up.clone();
    const turn = new THREE.Quaternion();
    if (outUp.dot(up) < -0.5) turn.setFromAxisAngle(axesOf(g.quaternion).right, Math.PI);
    else turn.setFromUnitVectors(up, outUp);
    const turnOut = () => {
      g.quaternion.premultiply(turn);
      snapToGrid(g);
    };
    const to = target.clone().add(outUp);

    if (warpAnim.current !== "tube ride") {
      // Stretch: pulled long and thin down into the hole, then out of the
      // target's hole at once, stretched, snapping back round.
      const depth = 2.0; // centre this far below its rest: all of it is inside
      const tl = begin();
      idleTween.current?.kill();
      sq.s = 1;
      applySquash();
      sliding.current = true; // no rolling spin while it moves
      const fx = warpUniforms;
      fx.uUp.value.copy(up);
      fx.uSurface.value.copy(under).addScaledVector(up, 0.5);
      const w = { t: 0 };
      const shape = (base) => {
        const t = w.t;
        const st = Math.min(1, t * 1.6); // stretches before it sinks
        fx.uStretch.value = st;
        fx.uWarp.value = st * 0.6; // a little twist; hides what's below the face
        k.rotation.y = t * Math.PI * 3;
        // sink the ball inside its group, so the camera stays at the surface
        g.position.copy(base);
        k.position.y = -depth * Math.pow(t, 2.2);
        fx.uCenter.value.copy(base).addScaledVector(fx.uUp.value, k.position.y);
      };
      tl.to(w, { t: 1, duration: 0.7, ease: "none", onUpdate: () => shape(from) });
      tl.call(() => {
        g.position.copy(to); // instant (camera snaps); the ball is still sunk in its group
        turnOut();
        fx.uUp.value.copy(outUp);
        fx.uSurface.value.copy(target).addScaledVector(outUp, 0.5);
        warpedTo.current = gridKey(target);
      });
      tl.to(w, { t: 0, duration: 0.55, ease: "power2.out", onUpdate: () => shape(to) });
      tl.call(() => {
        g.position.copy(to);
        k.rotation.y = 0;
        fx.uWarp.value = 0;
        fx.uStretch.value = 0;
        sq.s = 1;
        applySquash();
      });
      addLandSquash(tl);
      return true;
    }

    // The ride: corkscrew down into the entry block, along a glowing tube
    // that dips under the level, and up out of the target block.
    const dip = 1.6 + 0.15 * from.distanceTo(to);
    const curve = new THREE.CatmullRomCurve3([
      from,
      under.clone(),
      under.clone().addScaledVector(up, -dip),
      target.clone().addScaledVector(outUp, -dip),
      target.clone(),
      to,
    ], false, "centripetal");
    const length = curve.getLength();
    const at = (p) => { // arc-length fraction of the curve point nearest p
      let best = 0, bestD = Infinity;
      for (let i = 0; i <= 400; i++) {
        const d = curve.getPointAt(i / 400, _tmp).distanceToSquared(p);
        if (d < bestD) { bestD = d; best = i / 400; }
      }
      return best;
    };
    const uIn = at(under), uOut = at(target);
    tunnel.current.show(curve);

    const tl = begin();
    idleTween.current?.kill();
    sq.s = 1;
    applySquash();
    sliding.current = true; // no rolling spin while it moves
    const fx = warpUniforms;
    fx.uUp.value.copy(up);
    fx.uSurface.value.copy(under).addScaledVector(up, 0.5);
    const w = { u: 0, warp: 0, glow: 0 };
    const place = () => {
      curve.getPointAt(w.u, g.position);
      fx.uCenter.value.copy(g.position);
      fx.uWarp.value = w.warp;
      k.rotation.y = w.u * Math.PI * 10; // keeps spinning the whole ride
      tunnel.current.set(w.u, w.glow);
    };
    // into the mouth: taper, corkscrew and fade below the face
    tl.to(w, { u: uIn, warp: 1, glow: 1, duration: 0.55, ease: "power2.in", onUpdate: place });
    tl.call(() => { w.warp = 0; }); // whole ball is inside the block now
    // the ride
    tl.to(w, {
      u: uOut,
      duration: Math.max(0.8, ((uOut - uIn) * length) / 10),
      ease: "sine.inOut",
      onUpdate: place,
    });
    tl.call(() => {
      w.warp = 1;
      fx.uUp.value.copy(outUp);
      fx.uSurface.value.copy(target).addScaledVector(outUp, 0.5);
      warpedTo.current = gridKey(target);
    });
    // out of the exit block: the same in reverse
    tl.to(w, { u: 1, warp: 0, glow: 0, duration: 0.5, ease: "power2.out", onUpdate: place });
    tl.call(() => {
      g.position.copy(to);
      turnOut();
      tunnel.current.hide();
      k.rotation.y = 0;
      fx.uWarp.value = 0;
      sq.s = 1;
      applySquash();
    });
    addLandSquash(tl);
    return true;
  };

  const jump = (intent, cut = null) => {
    if (busy.current) {
      queued.current = () => jump(intent); // keep the keys held at press time
      return;
    }
    const g = group.current;
    const { fwd, up } = axesOf(g.quaternion);
    const from = cut ? cut.base.clone() : g.position.clone().round();
    const start = cut ? cut.start : from; // where the arc begins
    const phys = physicsOf();

    // Pick the jump from the keys held at press time (see JUMPS)
    const base = !intent.forward ? JUMPS.stand : intent.run ? JUMPS.run : JUMPS.walk;
    const type = {
      tiles: base.tiles * phys.jumpTiles,
      time: base.time * Math.sqrt(phys.jumpHeight) * (phys.jumpTiles > 1 && base.tiles ? 1.3 : 1),
      height: base.height * phys.jumpHeight,
    };

    // Leap type.tiles forward; if anything is in the arc, hop on the spot
    let to = from.clone().addScaledVector(fwd, type.tiles);
    const clearance = Math.ceil(type.height);
    for (let i = 1; i <= type.tiles && !to.equals(from); i++) {
      const cell = from.clone().addScaledVector(fwd, i);
      for (let h = 0; h <= clearance; h++) {
        if (hasBlock(cell.clone().addScaledVector(up, h))) {
          to = from.clone();
          break;
        }
      }
    }

    const tl = begin();
    playJump();

    const s = { t: 0 };
    tl.to(s, {
      t: 1,
      duration: type.time,
      ease: "none",
      onUpdate: () => {
        g.position
          .lerpVectors(start, to, s.t)
          .addScaledVector(up, Math.sin(Math.PI * s.t) * type.height);
      },
    });

    const land = landOrFall(tl, to, up);
    if (!land) return;

    // Ball-specific bounces, each a smaller hop with its own landing squash
    phys.bounces.forEach((h) => {
      const b = { t: 0 };
      tl.to(b, {
        t: 1,
        duration: 0.16 + h * 0.45,
        ease: "none",
        onUpdate: () => g.position.copy(land).addScaledVector(up, Math.sin(Math.PI * b.t) * h),
      });
      addLandSquash(tl, 1 - (1 - LAND_SQUASH) * Math.min(1, h * 1.6));
    });
  };

  // ---------------------------------------------------------------- input
  useEffect(() => {
    reset();

    const unsubscribePhase = useGame.subscribe(
      (state) => state.phase,
      (phase) => {
        if (phase === "ready") reset();
      }
    );

    // Back from a special stage (#42): the ball reappears on the gate
    const unsubscribeSpecial = useGame.subscribe(
      (state) => state.special,
      (special, was) => {
        if (special || !was || !group.current) return;
        transporter.current?.clear();
        timeline.current?.kill();
        timeline.current = null;
        queued.current = null;
        busy.current = false;
        camFollow.current = null; // snap the camera back behind the ball
        lastPosition.current.copy(group.current.position);
        startIdle();
      }
    );

    const unsubscribeAny = subscribeKeys(() => start());

    const onPress = (selector, action) =>
      subscribeKeys(selector, (pressed) => {
        if (pressed) action();
      });

    const unsubscribers = [
      onPress((s) => s.leftward, () => turn(Math.PI / 2)),
      onPress((s) => s.rightward, () => turn(-Math.PI / 2)),
      onPress((s) => s.backward, () => turn(Math.PI)),
      onPress((s) => s.jump, requestJump),
      onPress((s) => s.forward, onForwardDown),
    ];

    return () => {
      unsubscribePhase();
      unsubscribeSpecial();
      unsubscribeAny();
      unsubscribers.forEach((u) => u());
      timeline.current?.kill();
      idleTween.current?.kill();
    };
  }, []);

  // ---------------------------------------------------------------- per frame
  useFrame((state, delta) => {
    const g = group.current;
    if (!g) return;
    // In a special stage (#42) the stage moves the camera; the ball waits
    if (useGame.getState().special) return;
    const dt = Math.min(delta, 1 / 30);

    // The block under a resting ball went (a segment switched away #48, or one
    // shot out #29): drop onto whatever is below, or out of the level
    if (!busy.current && !dying.current && blocks.current.size && useGame.getState().phase === "playing") {
      const { up } = axesOf(g.quaternion);
      const at = g.position.clone().round();
      if (!hasBlock(at.clone().sub(up))) landOrFall(begin(), at, up);
    }

    // Holding forward keeps rolling tile after tile
    // (not while a jump is waiting to see if forward is part of it)
    if (getKeys().forward && !busy.current && !pendingJump.current) stepForward();

    g.getWorldPosition(_worldPos);
    g.getWorldQuaternion(_worldQuat);

    // Share position and facing with the HUD map
    _camUp.set(0, 0, -1).applyQuaternion(_worldQuat);
    playerTracker.x = _worldPos.x; playerTracker.y = _worldPos.y; playerTracker.z = _worldPos.z;
    playerTracker.fx = _camUp.x; playerTracker.fz = _camUp.z;

    // Spin the ball by the distance travelled (skip teleports such as respawn)
    const moved = _worldPos.distanceTo(lastPosition.current);
    lastPosition.current.copy(_worldPos);
    if (moved < 1 && !sliding.current) ball.current.rotation.x -= moved / BALL_RADIUS;

    // Dust: rolling on dusty ground puffs every 1/frequency tiles (not while
    // sliding, or in the air: landings puff from the jump code)
    {
      const { up } = axesOf(g.quaternion);
      const onGround = Math.abs(_tmp.copy(g.position).sub(_tmp2.copy(g.position).round()).dot(up)) < 0.08;
      const dusty = onGround && !sliding.current && moved < 1 && dustAt(_tmp.copy(g.position).round().sub(up)) > 0;
      if (!dusty) dustTravel.current = 0;
      else {
        dustTravel.current += moved;
        const every = 1 / dustLookAt(_tmp.copy(g.position).round().sub(up)).frequency;
        if (dustTravel.current >= every) {
          dustTravel.current -= every;
          puffAt(g.position, up, 0.8);
        }
      }
    }

    // Keep the Rapier collider on the ball
    body.current?.setNextKinematicTranslation(_worldPos);
    body.current?.setNextKinematicRotation(_worldQuat);

    // Camera: behind and above in the ball's frame, up = -gravity. The
    // followed point springs after the ball; the orientation eases toward the
    // ball's, so the offset swings round it on turns instead of cutting across.
    // Only a real teleport (respawn) snaps.
    if (!camFollow.current || moved > CAM_SNAP_DISTANCE) {
      camFollow.current = _worldPos.clone();
      camFollowVel.current.set(0, 0, 0);
      camQuat.current.copy(_worldQuat);
    }
    _acc
      .subVectors(_worldPos, camFollow.current)
      .multiplyScalar(CAM_STIFFNESS)
      .addScaledVector(camFollowVel.current, -CAM_DAMPING);
    camFollowVel.current.addScaledVector(_acc, dt);
    camFollow.current.addScaledVector(camFollowVel.current, dt);
    camQuat.current.slerp(_worldQuat, 1 - Math.exp(-CAM_TURN_RATE * dt));

    // With the rifle drawn (#29) the camera eases in close behind the ball
    const g0 = useGame.getState();
    WCAM.aim += ((g0.gun && !g0.holstered ? 1 : 0) - WCAM.aim) * (1 - Math.exp(-dt * 4));
    const C0 = cam.current;
    const C = WCAM.aim < 0.001 ? C0 : Object.fromEntries(["side", "height", "distance", "lookHeight", "lookAhead", "fov"].map((k) => [k, C0[k] + (WCAM[k] - C0[k]) * WCAM.aim]));
    if (WCAM.aim >= 0.001) C.fov = Math.round(C.fov * 10) / 10; // fewer projection updates
    CAMERA_OFFSET.set(C.side, C.height, C.distance);
    _camTarget.copy(CAMERA_OFFSET).applyQuaternion(camQuat.current).add(camFollow.current);
    state.camera.position.copy(_camTarget);
    state.camera.up.set(0, 1, 0).applyQuaternion(camQuat.current);
    _lookAt.set(0, C.lookHeight, -C.lookAhead).applyQuaternion(camQuat.current).add(_worldPos);
    state.camera.lookAt(_lookAt);
    if (state.camera.fov !== C.fov) {
      state.camera.fov = C.fov;
      state.camera.updateProjectionMatrix();
    }
    // After death (#27): pull back and rise to look down on the spot,
    // easing over toward the ghost as it rises
    const dc = deathCam.current;
    if (dc) {
      if (!dc.from) {
        dc.from = state.camera.position.clone();
        dc.back = dc.from.clone().sub(dc.at).projectOnPlane(dc.up);
        if (dc.back.lengthSq() < 1e-4) dc.back.set(0, 0, 1);
        dc.back.normalize();
        dc.look = _lookAt.clone();
      }
      dc.t += dt;
      const k = THREE.MathUtils.smootherstep(Math.min(1, dc.t / AFTER.rise), 0, 1);
      const back = dc.back.clone().applyAxisAngle(dc.up, dc.t * AFTER.camOrbit);
      const to = dc.at.clone().addScaledVector(dc.up, AFTER.camHeight).addScaledVector(back, AFTER.camBack);
      state.camera.position.lerpVectors(dc.from, to, k);
      const gp = ghost.current?.position(new THREE.Vector3()) ?? dc.at;
      const look = dc.at.clone().lerp(gp, AFTER.follow * k);
      state.camera.up.copy(dc.up);
      state.camera.lookAt(dc.look.clone().lerp(look, k));
    }
    if (shake.current > 0.002) {
      state.camera.position.x += (Math.random() - 0.5) * shake.current;
      state.camera.position.y += (Math.random() - 0.5) * shake.current;
      state.camera.position.z += (Math.random() - 0.5) * shake.current;
      shake.current *= Math.exp(-dt * 7);
    }

    // Health (#31): a wobble when weak, camera sway when critical, and a
    // wavy, drifting camera while high
    const t = state.clock.elapsedTime;
    const wob = healthWobble();
    if (squash.current && !dying.current && wob > 0) squash.current.rotation.z = Math.sin(t * 5.3) * wob;
    else if (squash.current && !dying.current && squash.current.rotation.z !== 0 && wob === 0 && !gsap.isTweening(squash.current.rotation)) squash.current.rotation.z *= 0.9;
    const sway = healthSway() + (effectOn("high") ? 0.09 : 0);
    if (sway > 0) {
      state.camera.position.x += Math.sin(t * 0.9) * sway * 2.5;
      state.camera.position.y += Math.sin(t * 1.3 + 1) * sway * 1.5;
      state.camera.rotateZ(Math.sin(t * 0.7) * sway * 1.6);
    }
    const fovWave = effectOn("high") ? Math.sin(t * 1.7) * 6 : 0;
    if (Math.abs(state.camera.fov - (C.fov + fovWave)) > 0.01) {
      state.camera.fov = C.fov + fovWave;
      state.camera.updateProjectionMatrix();
    }

    // Blob shadow on the floor below, along the ball's own gravity
    const { up } = axesOf(_worldQuat);
    const drop = dropDistance(_shadowPos.copy(_worldPos).round(), up);
    const sh = shadow.current;
    if (sh) {
      sh.visible = drop !== null;
      if (drop !== null) {
        // surface point: top face of the block under the ball
        const surface = _shadowPos.addScaledVector(up, -(drop + 0.5));
        const height = Math.max(0, _worldPos.clone().sub(surface).dot(up) - BALL_RADIUS);
        sh.position.copy(_worldPos).addScaledVector(up, -(height + BALL_RADIUS - 0.01));
        sh.quaternion.copy(_worldQuat);
        const size = 1.15 + height * 0.25;
        sh.scale.set(size, size, size);
        shadowMaterial.uniforms.uOpacity.value = Math.max(0.35, 1 - height * 0.2);
      }
    }

    updateOcclusion(state.camera.position, _worldPos);
  });

  return (
    <>
      <group ref={group}>
        <group ref={squash}>
          <group ref={ball} rotation={[0, 0, Math.PI / 2]}>
            {ballSkin ? (
              <primitive object={ballSkin} />
            ) : (
              <mesh castShadow material={ballModel.scene.children[0].material}>
                <sphereGeometry args={[BALL_RADIUS, 120, 64]} />
              </mesh>
            )}
          </group>
          {/* headband + rifle ride with the ball and squash with it, but
              don't roll with it (issue #29) */}
          <group ref={gear}>
            <WeaponGear fx={weaponFx} hasBlock={hasBlock} materialAt={materialAt} />
          </group>
        </group>
        <Transporter ref={transporter} />
      </group>
      <WeaponFX ref={weaponFx} />
      <DroppedGun />
      <Ghost ref={ghost} />

      <Dust ref={dust} />
      <DeathFX ref={fx} hasBlock={hasBlock} />
      <Explosion ref={previewBlast} />
      <WarpTunnel ref={tunnel} />

      {/* Blob shadow: a flat quad in the ball's floor plane */}
      <mesh ref={shadow} geometry={shadowGeometry} material={shadowMaterial} renderOrder={1} />

      {/* Collider lives outside the group and is driven each frame, so Rapier
          and the visual ball never fight over the transform. */}
      <RigidBody ref={body} type="kinematicPosition" colliders={false}>
        <BallCollider args={[BALL_RADIUS]} />
      </RigidBody>
    </>
  );
}
