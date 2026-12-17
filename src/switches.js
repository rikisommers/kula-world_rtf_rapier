// Button blocks and switched segments (issue #48).
//
// Buttons come in pairs that work in unison. A button is a block with
// { button: "<name>", sets: true | false } in its options (the 7th level entry
// field). Rolling onto a raised button presses it down and sets the switch
// called <name> to its `sets` value; its partner (same name, the other value)
// pops up. A button that's already down does nothing: to flip the switch back
// you have to use the other one. Switches start off (so the `sets: false`
// button starts down) and reset on a restart.
//
// A block with { switch: "<name>", ... } in its options belongs to a segment
// that the switch controls. When the switch is on, the block is:
//   solid: true            there (and missing while it's off)
//   solid: false           missing (there while it's off)
//   move: [dx, dy, dz]     moved by that many cells
//   turn: { pivot: [x, y, z], axis: "x" | "y" | "z", quarters: 1 }
//                          turned a quarter (or more) about the pivot cell
// Blocks with the same switch and the same solid / move / turn form one
// segment and move together. The ball's grid takes the new places at once;
// the blocks animate to them (SwitchSegment.jsx).
import * as THREE from "three";

export const AXES = { x: new THREE.Vector3(1, 0, 0), y: new THREE.Vector3(0, 1, 0), z: new THREE.Vector3(0, 0, 1) };

// The block's cell with its switch applied, or null when it's not there
export const switchedCell = ([x, y, z], options, switches) => {
  const on = !!switches[options.switch];
  if (options.solid !== undefined) return on === options.solid ? [x, y, z] : null;
  if (!on) return [x, y, z];
  if (options.move) return [x + options.move[0], y + options.move[1], z + options.move[2]];
  if (options.turn) {
    const { pivot, axis = "y", quarters = 1 } = options.turn;
    const v = new THREE.Vector3(x - pivot[0], y - pivot[1], z - pivot[2]).applyAxisAngle(AXES[axis], (Math.PI / 2) * quarters);
    return [Math.round(v.x + pivot[0]), Math.round(v.y + pivot[1]), Math.round(v.z + pivot[2])];
  }
  return [x, y, z];
};

// The segment a switched block belongs to
export const segmentKey = (options) =>
  `${options.switch}|${options.solid !== undefined ? `solid:${options.solid}` : JSON.stringify(options.move ?? options.turn ?? null)}`;
