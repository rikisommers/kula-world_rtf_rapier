// A special stage (issue #42), shown in place of the level while
// useGame.special is set. The ball always rolls forward: A / D (or the
// arrows) steer, Space jumps. Collect coins, dodge spikes and boulders, and
// don't fall out. At the end, or after a fall, the ball goes back to the gate.
import * as THREE from "three";
import { useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { Sky, useGLTF } from "@react-three/drei";
import { create } from "zustand";
import useGame from "../stores/useGame.jsx";
import { SPECIALS, newFrame } from "./tracks.js";
import { BALL_MODELS } from "../Player.jsx";

const GRAVITY = 24;
const JUMP_SPEED = 8.5; // about 1.5 m high
const JUMP_BUFFER = 0.15; // a jump pressed this long before landing still jumps
const COUNTDOWN = 1.2; // seconds before the ball sets off
const OUTRO = 2.6; // seconds from the end (or a fall) back to the level
const HIT_COINS = 5; // coins lost to a spike or boulder
const INVULNERABLE = 1.4; // seconds after a hit

// What the HUD shows (Interface.jsx: SpecialHud)
export const useSpecialHud = create(() => ({ coins: 0, target: 0, progress: 0, speed: 0, message: "", hit: 0 }));

// ------------------------------------------------------------------ meshes
export const coinGeometry = new THREE.TorusGeometry(0.26, 0.07, 10, 24);
export const coinMaterial = new THREE.MeshStandardMaterial({ color: "#ffc93c", emissive: "#a86a00", emissiveIntensity: 0.6, metalness: 0.7, roughness: 0.3 });
const spikeGeometry = new THREE.ConeGeometry(0.22, 0.8, 8).translate(0, 0.4, 0);
const spikeMaterial = new THREE.MeshStandardMaterial({ color: "#8a9096", emissive: "#c41d0a", emissiveIntensity: 0.35, metalness: 0.9, roughness: 0.3 });
const boulderGeometry = new THREE.IcosahedronGeometry(0.9, 1);
const boulderMaterial = new THREE.MeshStandardMaterial({ color: "#8d7f6c", roughness: 0.95, flatShading: true });
const shadowMaterial = new THREE.MeshBasicMaterial({ color: "#000", transparent: true, opacity: 0.3, depthWrite: false });
const shadowGeometry = new THREE.CircleGeometry(0.42, 20);
const finishMaterial = new THREE.MeshStandardMaterial({ color: "#fff6d8", emissive: "#ffd36b", emissiveIntensity: 1.2 });

// Builds a non-indexed mesh one quad at a time, each quad its own colour
function quadBuilder() {
  const pos = [], col = [];
  const c = new THREE.Color();
  return {
    quad(a, b, cc, d, color) {
      c.set(color);
      [a, b, cc, a, cc, d].forEach((v) => { pos.push(v.x, v.y, v.z); col.push(c.r, c.g, c.b); });
    },
    build() {
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
      g.computeVertexNormals();
      return g;
    },
  };
}

export const at = (track, s, x, y) => {
  const out = { pos: new THREE.Vector3(), up: new THREE.Vector3(), fwd: new THREE.Vector3() };
  return track.place(s, x, y, newFrame(), out).pos.clone();
};

// The tube: a chequered wall with holes cut out, a warning stripe round each
// hole and a chequered finish band. The ball's centre is 0.5 in from the wall,
// so the wall sits at y = -0.5.
function tubeGeometry(track) {
  const q = quadBuilder();
  const AROUND = 48;
  const STEP = 1;
  const n = Math.floor(track.length / STEP);
  const { floorA, floorB } = track.look;
  const ring = (i) => Array.from({ length: AROUND + 1 }, (_, j) => at(track, i * STEP, -Math.PI + (j / AROUND) * Math.PI * 2, -0.5));
  let prev = ring(0);
  for (let i = 0; i < n; i++) {
    const next = ring(i + 1);
    for (let j = 0; j < AROUND; j++) {
      const s = (i + 0.5) * STEP;
      const x = -Math.PI + ((j + 0.5) / AROUND) * Math.PI * 2;
      if (track.floor(s, x) === -Infinity) continue;
      const nearHole = [[-1.2, 0], [1.2, 0], [0, -0.2], [0, 0.2]].some(([ds, dx]) => track.floor(s + ds, x + dx) === -Infinity);
      const finish = s > track.length - 6 && s < track.length - 3;
      const check = (Math.floor(i / 2) + Math.floor(j / 2)) % 2;
      const color = finish ? (check ? "#1b1b1b" : "#ffffff") : nearHole ? (check ? "#ffd400" : "#262626") : check ? floorA : floorB;
      // seen from inside: wound so the faces point in at the axis
      q.quad(prev[j], prev[j + 1], next[j + 1], next[j], color);
    }
    prev = next;
  }
  return q.build();
}

// The terraced hillside: grass tops mown in stripes, dry-stone risers and
// sides, crevasses cut through. Stones get a tone each, like a fitted wall.
function hillGeometry(track) {
  const q = quadBuilder();
  const W = track.width;
  const LANES = 6;
  const P = (s, x, y) => at(track, s, x, y - 0.5);
  const stone = (a, b) => {
    const h = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453;
    const k = h - Math.floor(h);
    return new THREE.Color("#9a8c78").multiplyScalar(0.75 + k * 0.4).getHex();
  };
  track.terraces.forEach((t, ti) => {
    const last = ti === track.terraces.length - 1;
    // top
    for (let s = t.a; s < t.b; s += 1) {
      const s1 = Math.min(t.b, s + 1);
      for (let l = 0; l < LANES; l++) {
        const x0 = -W / 2 + (l * W) / LANES, x1 = x0 + W / LANES;
        const mid = (s + s1) / 2, xm = (x0 + x1) / 2;
        if (track.floor(mid, xm) === -Infinity) continue;
        const finish = mid > track.length - 6 && mid < track.length - 3;
        // the last metre before a drop is a stone kerb, so the edge shows
        const kerb = !last && mid > t.b - 1;
        const color = finish ? ((Math.floor(s) + l) % 2 ? "#1b1b1b" : "#ffffff") : kerb ? stone(s + l, ti) : (l + Math.floor(s / 4)) % 2 ? "#79b347" : "#6aa33d";
        q.quad(P(s, x0, track.surface(s)), P(s, x1, track.surface(s)), P(s1, x1, track.surface(s1 - 1e-4)), P(s1, x0, track.surface(s1 - 1e-4)), color);
      }
      // sides: a stone wall down to well below the terrace
      const y0 = track.surface(s), y1 = track.surface(s1 - 1e-4);
      for (let k = 0; k < 6; k++) {
        const d0 = k * 0.7, d1 = d0 + 0.7;
        [-W / 2, W / 2].forEach((x, side) => {
          const a = [P(s, x, y0 - d0), P(s1, x, y1 - d0), P(s1, x, y1 - d1), P(s, x, y0 - d1)];
          if (side) q.quad(a[0], a[1], a[2], a[3], stone(s + k * 0.37, side));
          else q.quad(a[3], a[2], a[1], a[0], stone(s + k * 0.37, side));
        });
      }
    }
    // riser: the drop at the terrace's end, laid in courses of stones
    if (!last) {
      const yTop = track.surface(t.b - 1e-4);
      const courses = Math.max(2, Math.round(t.drop / 0.55));
      for (let c = 0; c < courses; c++) {
        const ya = yTop - (c * t.drop) / courses, yb = yTop - ((c + 1) * t.drop) / courses;
        const off = (c % 2) * 0.6;
        for (let x = -W / 2 - off; x < W / 2; x += 1.2) {
          const xa = Math.max(-W / 2, x), xb = Math.min(W / 2, x + 1.2);
          q.quad(P(t.b, xa, ya), P(t.b, xa, yb), P(t.b, xb, yb), P(t.b, xb, ya), stone(c * 3.1 + x, ti));
        }
      }
    }
  });
  // crevasse walls: dark earth going down
  track.pits.forEach(([s0, s1, x0, x1]) => {
    const y = track.surface(s0), d = 3;
    const earth = "#3d2c1e";
    q.quad(P(s0, x0, y), P(s0, x1, y), P(s0, x1, y - d), P(s0, x0, y - d), earth);
    q.quad(P(s1, x1, y), P(s1, x0, y), P(s1, x0, y - d), P(s1, x1, y - d), earth);
    if (x0 > -track.width / 2) q.quad(P(s1, x0, y), P(s0, x0, y), P(s0, x0, y - d), P(s1, x0, y - d), earth);
    if (x1 < track.width / 2) q.quad(P(s0, x1, y), P(s1, x1, y), P(s1, x1, y - d), P(s0, x1, y - d), earth);
  });
  return q.build();
}

export function Track({ track }) {
  const geometry = useMemo(() => (track.kind === "tube" ? tubeGeometry(track) : hillGeometry(track)), [track]);
  const material = useMemo(
    () => new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.85, flatShading: track.kind !== "tube" }),
    [track]
  );
  useEffect(() => () => { geometry.dispose(); material.dispose(); }, [geometry, material]);
  return <mesh geometry={geometry} material={material} receiveShadow />;
}

// Distant hills round the downhill run, so it isn't floating in the sky
export function Mountains({ track }) {
  const peaks = useMemo(() => {
    const list = [];
    for (let s = 0; s < track.length + 80; s += 45) {
      [-1, 1].forEach((side, k) => {
        const h = Math.abs(Math.sin(s * 0.37 + k * 2.1));
        const p = at(track, Math.min(s, track.length), side * (110 + h * 60), 0);
        p.y = track.surface(Math.min(s, track.length)) - 50;
        list.push({ p, r: 40 + h * 30, hgt: 50 + h * 60 });
      });
    }
    return list;
  }, [track]);
  return peaks.map(({ p, r, hgt }, i) => (
    <mesh key={i} position={[p.x, p.y + hgt / 2, p.z]}>
      <coneGeometry args={[r, hgt, 7]} />
      <meshStandardMaterial color={i % 3 ? "#6f8a5a" : "#7d8f6a"} flatShading roughness={1} />
    </mesh>
  ));
}

// The finish: a glowing hoop round the tube, or an arch over the hill
export function Finish({ track }) {
  const frame = useMemo(() => {
    const f = newFrame();
    const out = { pos: new THREE.Vector3(), up: new THREE.Vector3(), fwd: new THREE.Vector3() };
    const s = track.length - 4;
    track.place(s, 0, track.kind === "tube" ? 0 : track.surface(s), f, out);
    const m = new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(out.fwd, out.up), out.up, out.fwd.clone().negate());
    return { p: track.kind === "tube" ? f.p.clone() : out.pos.clone(), q: new THREE.Quaternion().setFromRotationMatrix(m) };
  }, [track]);
  if (track.kind === "tube") {
    return (
      <mesh position={frame.p} quaternion={frame.q} material={finishMaterial}>
        <torusGeometry args={[track.radius - 0.15, 0.12, 8, 64]} />
      </mesh>
    );
  }
  const W = track.width;
  return (
    <group position={frame.p} quaternion={frame.q}>
      {[-W / 2, W / 2].map((x) => (
        <mesh key={x} position={[x, 1.5, 0]} material={finishMaterial}>
          <boxGeometry args={[0.3, 4, 0.3]} />
        </mesh>
      ))}
      <mesh position={[0, 3.4, 0]} material={finishMaterial}>
        <boxGeometry args={[W + 0.3, 0.6, 0.2]} />
      </mesh>
    </group>
  );
}

// Spikes (tube) or boulders (hill), one instanced mesh
export function Obstacles({ track }) {
  const ref = useRef();
  const list = track.kind === "tube" ? track.spikes : track.boulders;
  const perItem = track.kind === "tube" ? 3 : 1;
  useEffect(() => {
    const f = newFrame();
    const out = { pos: new THREE.Vector3(), up: new THREE.Vector3(), fwd: new THREE.Vector3() };
    const m = new THREE.Matrix4(), r = new THREE.Vector3(), q = new THREE.Quaternion(), sc = new THREE.Vector3();
    list.forEach(([s, x, y], i) => {
      for (let k = 0; k < perItem; k++) {
        const ds = perItem > 1 ? (k - 1) * 0.3 : 0;
        const dx = perItem > 1 ? (k === 1 ? 0.25 : -0.12) / track.latScale : 0;
        track.place(s + ds, x + dx, track.kind === "tube" ? -0.5 : y + 0.4, f, out);
        r.crossVectors(out.fwd, out.up);
        m.makeBasis(r, out.up, out.fwd.clone().negate());
        q.setFromRotationMatrix(m);
        if (perItem === 1) q.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(s, x * 3, s * 0.7)));
        sc.setScalar(perItem > 1 ? 0.9 + k * 0.15 : 0.9 + ((s * 7) % 1) * 0.4);
        m.compose(out.pos, q, sc);
        ref.current.setMatrixAt(i * perItem + k, m);
      }
    });
    ref.current.instanceMatrix.needsUpdate = true;
  }, [track, list, perItem]);
  return (
    <instancedMesh
      ref={ref}
      args={[track.kind === "tube" ? spikeGeometry : boulderGeometry, track.kind === "tube" ? spikeMaterial : boulderMaterial, list.length * perItem]}
      castShadow
    />
  );
}

// ------------------------------------------------------------------ the stage
// The scenery round a stage: sky, light, track, finish, obstacles (the level
// builder's stage mode shows it too)
export function StageScenery({ track }) {
  return (
    <>
      <Sky {...track.look.sky} />
      <hemisphereLight args={["#fff4e0", "#5a4a3a", 0.5]} />
      <directionalLight position={[20, 40, 10]} intensity={0.8} />
      <Track track={track} />
      {track.kind === "downhill" && <Mountains track={track} />}
      <Finish track={track} />
      <Obstacles track={track} />
    </>
  );
}

export default function SpecialStage({ id }) {
  const track = SPECIALS[id];
  const ballChoice = useGame((s) => s.ball);
  const { scene: skin } = useGLTF(BALL_MODELS[ballChoice] ?? BALL_MODELS.sky);
  // Own copy of the ball: the level's ball is still beamed out (its
  // materials faded by the transporter)
  const ballModel = useMemo(() => {
    const c = skin.clone(true);
    c.traverse((o) => {
      o.visible = true;
      if (!o.isMesh) return;
      o.castShadow = true;
      o.material = [].concat(o.material).map((m) => {
        const n = m.clone();
        n.opacity = 1;
        n.transparent = false;
        n.depthWrite = true;
        return n;
      });
      if (o.material.length === 1) o.material = o.material[0];
    });
    return c;
  }, [skin]);

  const ballGroup = useRef();
  const spin = useRef();
  const shadow = useRef();
  const coinsRef = useRef();

  // runner state
  const st = useRef(null);
  if (!st.current) {
    st.current = {
      s: 8, x: 0, y: track.kind === "tube" ? 0 : track.surface(8), vy: 0, vx: 0,
      v: 0, grounded: true, lastGround: 0, t: 0, phase: "count", outro: 0, cleared: false,
      coins: 0, got: new Set(), invuln: 0, jumpAt: -1, shake: 0, hudAt: 0,
      cam: null, camUp: new THREE.Vector3(0, 1, 0),
    };
    st.current.lastGround = st.current.y;
    if (import.meta.env.DEV) window.__special = { state: st.current, track }; // for automated play-tests
    useSpecialHud.setState({ coins: 0, target: track.target, progress: 0, speed: 0, message: track.name, hit: 0 });
  }

  // keys: held left / right, Space presses
  const held = useRef(new Set());
  useEffect(() => {
    const down = (e) => {
      if (/^(INPUT|SELECT|TEXTAREA)$/.test(e.target?.tagName ?? "")) return;
      held.current.add(e.code);
      if (e.code === "Space" && !e.repeat) st.current.jumpAt = st.current.t;
    };
    const up = (e) => held.current.delete(e.code);
    const clear = () => held.current.clear();
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", clear);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", clear);
    };
  }, []);

  const tmp = useMemo(() => ({
    f: newFrame(), out: { pos: new THREE.Vector3(), up: new THREE.Vector3(), fwd: new THREE.Vector3() },
    cf: newFrame(), cout: { pos: new THREE.Vector3(), up: new THREE.Vector3(), fwd: new THREE.Vector3() },
    m: new THREE.Matrix4(), r: new THREE.Vector3(), q: new THREE.Quaternion(), sc: new THREE.Vector3(), look: new THREE.Vector3(),
    spinQ: new THREE.Quaternion(),
  }), []);

  const message = (text) => useSpecialHud.setState({ message: text });

  const end = (cleared, text) => {
    const S = st.current;
    if (S.phase === "done") return;
    S.phase = "done";
    S.cleared = cleared;
    S.outro = 0;
    message(text);
  };

  useFrame((state, delta) => {
    const S = st.current;
    const dt = Math.min(delta, 1 / 30);
    S.t += dt;
    const k = held.current;
    const steer = (k.has("KeyD") || k.has("ArrowRight") ? 1 : 0) - (k.has("KeyA") || k.has("ArrowLeft") ? 1 : 0);

    if (S.phase === "count" && S.t >= COUNTDOWN) {
      S.phase = "run";
      S.v = track.start.speed;
      message("GO!");
    }
    if (S.phase === "run" && S.t > COUNTDOWN + 0.8 && useSpecialHud.getState().message === "GO!") message("");

    // ---- moving (it keeps rolling through the outro too, unless it fell)
    const moving = S.phase === "run" || (S.phase === "done" && S.cleared !== null);
    if (moving) {
      // sideways: ease toward the steer speed
      const want = S.phase === "run" ? steer * track.steer : 0;
      S.vx += (want - S.vx) * (1 - Math.exp(-12 * dt));
      S.x += (S.vx / track.latScale) * dt;
      // forward: downhill speeds you up, a little drag, never stops
      track.frame(S.s, tmp.f);
      const slope = track.kind === "tube" ? -tmp.f.t.y : track.tilt;
      if (S.grounded) S.v += (slope * GRAVITY * 0.6 + track.start.accel) * dt;
      S.v -= S.v * 0.01 * dt;
      S.v = THREE.MathUtils.clamp(S.v, track.start.min, track.start.max);
      S.s = Math.min(track.length, S.s + S.v * dt);
    }

    // ---- up and down
    const g = track.floor(S.s, S.x);
    if (S.grounded) {
      if (g !== -Infinity && g >= S.y - 0.25) {
        S.y = g;
        S.lastGround = g;
      } else S.grounded = false; // rolled off an edge or into a hole
    }
    // jump (buffered a moment, so an early press still counts)
    if (S.grounded && S.phase === "run" && S.t - S.jumpAt < JUMP_BUFFER) {
      S.vy = JUMP_SPEED;
      S.grounded = false;
      S.jumpAt = -1;
    }
    if (!S.grounded) {
      const prev = S.y;
      S.vy -= GRAVITY * dt;
      S.y += S.vy * dt;
      if (g !== -Infinity && S.y <= g && prev >= g - 0.3) {
        S.y = g;
        S.vy = 0;
        S.grounded = true;
        S.lastGround = g;
      }
    }

    // ---- coins
    const lat = (a, b) => {
      let d = a - b;
      if (track.kind === "tube") d = THREE.MathUtils.euclideanModulo(d + Math.PI, Math.PI * 2) - Math.PI;
      return Math.abs(d) * track.latScale;
    };
    if (S.phase === "run") {
      track.coins.forEach(([cs, cx, cy], i) => {
        if (S.got.has(i) || Math.abs(cs - S.s) > 0.9) return;
        if (lat(cx, S.x) < 0.85 && Math.abs(cy - S.y) < 0.9) {
          S.got.add(i);
          S.coins += 1;
          useSpecialHud.setState({ coins: S.coins });
        }
      });
      // ---- spikes / boulders
      S.invuln = Math.max(0, S.invuln - dt);
      const hit =
        S.invuln <= 0 &&
        (track.kind === "tube"
          ? track.spikes.some(([os, ox]) => Math.abs(os - S.s) < 0.7 && lat(ox, S.x) < 0.6 && S.y < 0.7)
          : track.boulders.some(([os, ox, oy]) => Math.abs(os - S.s) < 1.3 && lat(ox, S.x) < 1.2 && S.y - oy < 1.3));
      if (hit) {
        const lost = Math.min(S.coins, HIT_COINS);
        S.coins -= lost;
        S.v = Math.max(track.start.min, S.v * 0.55);
        S.invuln = INVULNERABLE;
        S.shake = 0.35;
        if (S.grounded) { S.vy = 5; S.grounded = false; }
        useSpecialHud.setState({ coins: S.coins, hit: performance.now(), message: lost ? `-${lost}` : "" });
        setTimeout(() => useSpecialHud.getState().message === `-${lost}` && message(""), 700);
      }
      // ---- the end, or a fall
      if (S.s >= track.length - 4) {
        const ok = S.coins >= track.target;
        end(ok, ok ? "STAGE CLEAR" : "NOT ENOUGH COINS");
      } else if (S.y < S.lastGround + track.fallOut) {
        S.cleared = null; // stop rolling forward: watch it fall
        end(null, track.kind === "tube" ? "FELL OUT" : "OVER THE EDGE");
      }
    }
    if (S.phase === "done") {
      S.outro += dt;
      if (S.outro >= OUTRO && !S.left) {
        S.left = true;
        useGame.getState().leaveSpecial({ coins: S.coins, cleared: !!S.cleared });
      }
    }
    if (S.t - S.hudAt > 0.1) {
      S.hudAt = S.t;
      useSpecialHud.setState({ progress: S.s / track.length, speed: S.v });
    }

    // ---- place the ball
    const o = track.place(S.s, S.x, S.y, tmp.f, tmp.out);
    const bg = ballGroup.current;
    if (bg) {
      tmp.r.crossVectors(o.fwd, o.up).normalize();
      tmp.m.makeBasis(tmp.r, o.up, tmp.look.copy(o.fwd).negate());
      bg.position.copy(o.pos);
      bg.quaternion.setFromRotationMatrix(tmp.m);
      if (moving) spin.current.rotation.x -= (S.v * dt) / 0.5;
      spin.current.visible = S.invuln <= 0 || Math.floor(S.t * 16) % 2 === 0;
    }
    // shadow on the floor under it
    if (shadow.current) {
      const fl = track.floor(S.s, S.x);
      shadow.current.visible = fl !== -Infinity;
      if (fl !== -Infinity) {
        const so = track.place(S.s, S.x, fl, tmp.cf, tmp.cout);
        shadow.current.position.copy(so.pos).addScaledVector(so.up, -0.48);
        shadow.current.lookAt(tmp.look.copy(shadow.current.position).add(so.up));
        const k2 = THREE.MathUtils.clamp(1 - (S.y - fl) / 3, 0.2, 1);
        shadow.current.scale.setScalar(k2);
      }
    }

    // ---- coins spin; collected ones vanish
    const cm = coinsRef.current;
    if (cm) {
      track.coins.forEach(([cs, cx, cy], i) => {
        if (S.got.has(i) || Math.abs(cs - S.s) > 120) {
          tmp.sc.setScalar(0);
        } else tmp.sc.setScalar(1);
        const co = track.place(cs, cx, cy, tmp.cf, tmp.cout);
        tmp.r.crossVectors(co.fwd, co.up).normalize();
        tmp.m.makeBasis(tmp.r, co.up, tmp.look.copy(co.fwd).negate());
        tmp.q.setFromRotationMatrix(tmp.m).multiply(tmp.spinQ.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, S.t * 3 + i));
        tmp.m.compose(co.pos, tmp.q, tmp.sc);
        cm.setMatrixAt(i, tmp.m);
      });
      cm.instanceMatrix.needsUpdate = true;
    }

    // ---- camera: rides the track a few metres behind, up = the ball's up
    const cam = state.camera;
    const back = 6;
    const cs = Math.max(0, S.s - back);
    const fell = S.cleared === null;
    let cy;
    if (track.kind === "tube") cy = THREE.MathUtils.clamp(S.y, 0, 1.2) + 1.3;
    else cy = Math.max(fell ? S.lastGround : S.y, track.surface(cs)) + 2.4;
    const c = track.place(cs, track.kind === "tube" ? S.x : S.x * 0.8, cy, tmp.cf, tmp.cout);
    if (!S.cam) {
      S.cam = c.pos.clone();
      S.camUp.copy(c.up);
    }
    const kpos = 1 - Math.exp(-(fell ? 2 : 10) * dt);
    S.cam.lerp(c.pos, kpos);
    S.camUp.lerp(o.up, 1 - Math.exp(-6 * dt)).normalize();
    cam.position.copy(S.cam);
    S.shake = Math.max(0, S.shake - dt);
    if (S.shake > 0) cam.position.addScaledVector(tmp.r.randomDirection(), S.shake * 0.4);
    cam.up.copy(S.camUp);
    cam.lookAt(tmp.look.copy(o.pos).addScaledVector(o.fwd, fell ? 0 : 3).addScaledVector(o.up, 0.4));
    const fov = 72 + (S.v - track.start.min) * 0.9;
    if (Math.abs(cam.fov - fov) > 0.05) {
      cam.fov += (fov - cam.fov) * (1 - Math.exp(-4 * dt));
      cam.updateProjectionMatrix();
    }
  });

  // haze on the hillside (the scene's own fog is put back after)
  const scene = useThree((s) => s.scene);
  useEffect(() => {
    const before = scene.fog;
    if (track.kind === "downhill") scene.fog = new THREE.Fog("#d6e0e8", 110, 420);
    return () => {
      scene.fog = before;
      useSpecialHud.setState({ message: "" });
    };
  }, [scene, track]);

  return (
    <group>
      <StageScenery track={track} />
      <instancedMesh ref={coinsRef} args={[coinGeometry, coinMaterial, track.coins.length]} frustumCulled={false} />
      <mesh ref={shadow} geometry={shadowGeometry} material={shadowMaterial} renderOrder={1} />
      <group ref={ballGroup}>
        <group ref={spin}>
          <group rotation={[0, 0, Math.PI / 2]}>
            <primitive object={ballModel} />
          </group>
        </group>
      </group>
    </group>
  );
}
