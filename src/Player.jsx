import * as THREE from "three";
import { RigidBody, BallCollider } from "@react-three/rapier";
import { useFrame } from "@react-three/fiber";
import { useKeyboardControls, useGLTF } from "@react-three/drei";
import { useEffect, useRef } from "react";
import { gsap } from "gsap";
import useGame from "./stores/useGame.jsx";
import { useAudioControls } from "./Audio.jsx";

// Kula-style movement: the ball lives on an integer grid. Its centre sits one
// unit "above" the block it stands on, where "above" is the ball's own up axis,
// not world Y. All motion is tweened; gravity is simply "-up" of the group.

const BALL_RADIUS = 0.5;
const STEP_TIME = 0.22; // roll one tile
const EDGE_TIME = 0.4; // half step + 90° swing round the edge + half step
const TURN_TIME = 0.2;
const CLIMB_TIME = 0.25; // tip up onto a wall ahead
const JUMP_TIME = 0.5;
const JUMP_HEIGHT = 1;
const JUMP_TILES = 2;
const MAX_FALL_TILES = 12;
const START_POSITION = new THREE.Vector3(0, 0, 0);
const CAMERA_OFFSET = new THREE.Vector3(0, 1.5, 4); // in the ball's local frame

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

export default function Player({ positions }) {
  const { playJump, playLand, playFall } = useAudioControls();
  const start = useGame((state) => state.start);
  const end = useGame((state) => state.end);
  const restart = useGame((state) => state.restart);

  const ballModel = useGLTF("./ball2.glb");
  const [subscribeKeys, getKeys] = useKeyboardControls();

  const group = useRef();
  const body = useRef();
  const ball = useRef();

  const busy = useRef(false); // a move is playing; input is queued
  const queued = useRef(null); // one buffered action (turn / jump)
  const timeline = useRef(null);
  const idleTween = useRef(null);
  const lastPosition = useRef(START_POSITION.clone());

  // ---------------------------------------------------------------- level grid
  // "x,y,z" -> block type. Exact lookups instead of raycasts.
  const blocks = useRef(new Map());
  useEffect(() => {
    const map = new Map();
    positions.forEach(([x, y, z, type]) => map.set(gridKey({ x, y, z }), type));
    blocks.current = map;
  }, [positions]);

  const hasBlock = (v) => blocks.current.has(gridKey(v));
  const blockType = (v) => blocks.current.get(gridKey(v));

  // ---------------------------------------------------------------- idle squash
  const startIdle = () => {
    idleTween.current?.kill();
    idleTween.current = gsap.to(group.current.scale, {
      y: 0.85,
      duration: 0.7,
      ease: "power1.inOut",
      repeat: -1,
      yoyo: true,
    });
  };

  const stopIdle = () => {
    idleTween.current?.kill();
    idleTween.current = null;
    gsap.to(group.current.scale, { y: 1, duration: 0.15 });
  };

  // ---------------------------------------------------------------- action lifecycle
  const finish = () => {
    const g = group.current;
    snapToGrid(g);
    busy.current = false;
    timeline.current = null;

    const { up } = axesOf(g.quaternion);
    if (blockType(g.position.clone().sub(up)) === "end") end();

    const next = queued.current;
    queued.current = null;
    if (next) next();
    else if (!getKeys().forward) startIdle();
  };

  const begin = () => {
    busy.current = true;
    stopIdle();
    timeline.current = gsap.timeline({ onComplete: finish });
    return timeline.current;
  };

  const reset = () => {
    timeline.current?.kill();
    timeline.current = null;
    queued.current = null;
    busy.current = false;
    const g = group.current;
    if (!g) return;
    g.position.copy(START_POSITION);
    g.quaternion.identity();
    g.scale.set(1, 1, 1);
    lastPosition.current.copy(START_POSITION);
    startIdle();
  };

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
    begin().to(s, {
      t: 1,
      duration: TURN_TIME,
      ease: "power1.inOut",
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

    const tl = begin();

    if (hasBlock(pos.clone().add(fwd))) {
      // Wall ahead: climb it. The ball already touches the wall's face, so it
      // stays put and tips back 90° about its right axis: the wall becomes the
      // new floor (new up = old back) and the old up becomes the new forward.
      const q0 = g.quaternion.clone();
      const q1 = new THREE.Quaternion()
        .setFromAxisAngle(right, Math.PI / 2)
        .multiply(q0);
      const s = { t: 0 };
      tl.to(s, {
        t: 1,
        duration: CLIMB_TIME,
        ease: "power1.inOut",
        onUpdate: () => g.quaternion.slerpQuaternions(q0, q1, s.t),
      });
      return;
    }

    if (hasBlock(below.clone().add(fwd))) {
      // Floor continues: roll exactly one tile
      const to = pos.clone().add(fwd);
      tl.to(g.position, { x: to.x, y: to.y, z: to.z, duration: STEP_TIME, ease: "none" });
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
      duration: EDGE_TIME * 0.25,
      ease: "none",
    })
      .to(s, {
        t: 1,
        duration: EDGE_TIME * 0.5,
        ease: "none",
        onUpdate: () => {
          swing.setFromAxisAngle(right, (-Math.PI / 2) * s.t);
          g.position.copy(pivot).add(arm.clone().applyQuaternion(swing));
          g.quaternion.slerpQuaternions(q0, q1, s.t);
        },
      })
      .to(g.position, {
        x: landing.x, y: landing.y, z: landing.z,
        duration: EDGE_TIME * 0.25,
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

  const jump = () => {
    if (busy.current) {
      queued.current = jump;
      return;
    }
    const g = group.current;
    const { fwd, up } = axesOf(g.quaternion);
    const from = g.position.clone().round();

    // Leap JUMP_TILES forward; if anything is in the arc, hop on the spot
    let to = from.clone().addScaledVector(fwd, JUMP_TILES);
    for (let i = 1; i <= JUMP_TILES; i++) {
      const cell = from.clone().addScaledVector(fwd, i);
      if (hasBlock(cell) || hasBlock(cell.clone().add(up))) {
        to = from.clone();
        break;
      }
    }

    const tl = begin();
    playJump();

    const s = { t: 0 };
    tl.to(s, {
      t: 1,
      duration: JUMP_TIME,
      ease: "none",
      onUpdate: () => {
        g.position
          .lerpVectors(from, to, s.t)
          .addScaledVector(up, Math.sin(Math.PI * s.t) * JUMP_HEIGHT);
      },
    });

    const drop = dropDistance(to, up);
    if (drop === null) {
      // Nothing below: fall out of the world along our own gravity and respawn
      const gone = to.clone().addScaledVector(up, -MAX_FALL_TILES);
      tl.call(playFall).to(g.position, {
        x: gone.x, y: gone.y, z: gone.z,
        duration: 1,
        ease: "power2.in",
      });
      tl.call(() => {
        restart();
        reset();
      });
      return;
    }

    if (drop > 0) {
      const land = to.clone().addScaledVector(up, -drop);
      tl.to(g.position, {
        x: land.x, y: land.y, z: land.z,
        duration: 0.15 * Math.sqrt(drop),
        ease: "power2.in",
      });
    }
    tl.call(playLand);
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

    const unsubscribeAny = subscribeKeys(() => start());

    const onPress = (selector, action) =>
      subscribeKeys(selector, (pressed) => {
        if (pressed) action();
      });

    const unsubscribers = [
      onPress((s) => s.leftward, () => turn(Math.PI / 2)),
      onPress((s) => s.rightward, () => turn(-Math.PI / 2)),
      onPress((s) => s.backward, () => turn(Math.PI)),
      onPress((s) => s.jump, jump),
    ];

    return () => {
      unsubscribePhase();
      unsubscribeAny();
      unsubscribers.forEach((u) => u());
      timeline.current?.kill();
      idleTween.current?.kill();
    };
  }, []);

  // ---------------------------------------------------------------- per frame
  useFrame((state) => {
    const g = group.current;
    if (!g) return;

    // Holding forward keeps rolling tile after tile
    if (getKeys().forward && !busy.current) stepForward();

    g.getWorldPosition(_worldPos);
    g.getWorldQuaternion(_worldQuat);

    // Spin the ball by the distance travelled (skip teleports such as respawn)
    const moved = _worldPos.distanceTo(lastPosition.current);
    lastPosition.current.copy(_worldPos);
    if (moved < 1) ball.current.rotation.x -= moved / BALL_RADIUS;

    // Keep the Rapier collider on the ball
    body.current?.setNextKinematicTranslation(_worldPos);
    body.current?.setNextKinematicRotation(_worldQuat);

    // Camera: behind and above in the ball's frame, up = -gravity
    const offset = CAMERA_OFFSET.clone().applyQuaternion(_worldQuat);
    state.camera.position.copy(_worldPos).add(offset);
    state.camera.up.copy(_camUp.set(0, 1, 0).applyQuaternion(_worldQuat));
    state.camera.lookAt(_worldPos);
  });

  return (
    <>
      <group ref={group}>
        <mesh
          ref={ball}
          castShadow
          material={ballModel.scene.children[0].material}
          rotation={[0, 0, Math.PI / 2]}
        >
          <sphereGeometry args={[BALL_RADIUS, 120, 64]} />
        </mesh>
      </group>

      {/* Collider lives outside the group and is driven each frame, so Rapier
          and the visual ball never fight over the transform. */}
      <RigidBody ref={body} type="kinematicPosition" colliders={false}>
        <BallCollider args={[BALL_RADIUS]} />
      </RigidBody>
    </>
  );
}
