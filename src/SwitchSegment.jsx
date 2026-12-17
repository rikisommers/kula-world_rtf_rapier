// A segment of blocks driven by a switch (issue #48, switches.js): it slides,
// turns, or appears / vanishes as its switch changes. The blocks are drawn at
// their own places inside a group that animates; the ball's grid already
// holds the new places (Level.jsx).
import { useRef } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import useGame from "./stores/useGame.jsx";
import { AXES } from "./switches.js";

const SPEED = 3.2; // 1 / seconds for a full move

export default function SwitchSegment({ options, children }) {
  const outer = useRef(); // at the pivot (turns), or the offset (moves)
  const inner = useRef(); // back from the pivot
  const t = useRef(null); // 0 = off .. 1 = on

  useFrame((_, dt) => {
    const on = !!useGame.getState().switches[options.switch] ? 1 : 0;
    if (t.current === null) t.current = on; // start where it is, no animation
    const d = on - t.current;
    t.current += Math.sign(d) * Math.min(Math.abs(d), dt * SPEED);
    const e = t.current * t.current * (3 - 2 * t.current); // ease in-out
    const o = outer.current, i = inner.current;
    if (options.move) {
      o.position.set(...options.move).multiplyScalar(e);
    } else if (options.turn) {
      const { pivot, axis = "y", quarters = 1 } = options.turn;
      o.position.set(...pivot);
      i.position.set(-pivot[0], -pivot[1], -pivot[2]);
      o.quaternion.setFromAxisAngle(AXES[axis], (Math.PI / 2) * quarters * e);
    } else if (options.solid !== undefined) {
      // each block grows from / shrinks to its own centre
      const s = options.solid ? e : 1 - e;
      i.children.forEach((c) => {
        c.scale.setScalar(Math.max(s, 0.0001));
        c.visible = s > 0.001;
      });
    }
  });

  return (
    <group ref={outer}>
      <group ref={inner}>{children}</group>
    </group>
  );
}

// Wraps one block so a solid segment can scale it about its own centre
export function SegmentBlock({ position, children }) {
  return (
    <group position={position}>
      <group position={new THREE.Vector3(...position).negate()}>{children}</group>
    </group>
  );
}
