import * as THREE from "three";
import { useMemo, useState, useRef, useEffect, Suspense } from "react";
import Block from "./Block";
import Player from "./Player";
import { DropControls } from "./SupplyDrop.jsx";
import { HealthControls } from "./Ration.jsx";
import LongGrass from "./LongGrass.jsx";
import useGame from "./stores/useGame.jsx";
import { Physics } from "@react-three/rapier";
import SceneInspector from "./sceneInspector.jsx";
import Background from "./Background.jsx";
import { Environment } from '@react-three/drei'
import { Cloud, OrbitControls, Sky , StatsGl } from "@react-three/drei";
import { useControls } from "leva";
import { LEVELS } from "./levels/index.js";
import SwitchSegment, { SegmentBlock } from "./SwitchSegment.jsx";
import { switchedCell, segmentKey } from "./switches.js";


// The ball starts on the block at (0, -1, 0): a plain block there shows as
// the start pad (#23)
const asStart = (b) => (b[0] === 0 && b[1] === -1 && b[2] === 0 && b[3] === "cube" && !b[5] && !b[6] ? "start" : b[3]);

export default function Level({
  levelId = "test",
  count,
  seed = 0,
  types = [Block],
}) {

const level = useRef();
const meshObjectsRef = useRef([]);


const o = [[0,1,0],[0,0,1],[1,0,0]]


  const blocks = useMemo(() => {
    const blocks = [];

    for (let i = 0; i < count; i++) {
      const type = types[Math.floor(Math.random() * types.length)];
      blocks.push(type);
    }

    return blocks;
  }, [count, types, seed]);

     const gravityDirection = useGame((state) => state.gravityDirection);


  const testPositions = [

    [0, -1, -4, "cube",'e', true], 
    // mud strip on the main path: slide from -5 to the solid tile at -8
    [0, -1, -5, "cube",'u'],
    [0, -1, -6, "cube",'u'],
    [0, -1, -7, "cube",'u'],
    [0, -1, -8, "cube",'e',true],
    // dirt road after the mud: dust puffs as the ball rolls over it
    [0, -1, -9, "cube",'d'],
    [0, -1, -10, "cube",'d'],
    [0, -1, -11, "cube",'d'],
    [0, 0, -12, "cube",'c'],
    [0, 1, -12, "cube",'c'],
    [0, 2, -12, "cube",'c'],
    [0, 3, -12, "cube",'c'],
    [0, 4, -12, "cube",'c'],
    [0, 5, -12, "cube",'c'],


    [0, -1, -12, "key",'c'],
    [0, -1, -13, "cube",'c'],
    [2, -1, -13, "cube",'c'],
    [3, -1, -13, "cube",'c'],
    [4, -1, -13, "cube",'c'],
    [5, -1, -13, "cube",'c'],
    [6, -1, -13, "key",'c'],
    [6, -2, -13, "cube",'c'],
    [6, -3, -13, "cube",'c'],
    [6, -4, -13, "cube",'c'],


    [1, -6, -8, "cube",'c'],
    [2, -6, -8, "cube",'c'],
    [4, -6, -8, "cube",'c'],
    [5, -6, -8, "cube",'c'],


    [1, -6, -9, "cube",'e'],
    [2, -6, -9, "cube",'e'],
    [3, -6, -9, "cube",'e'],
    [4, -6, -9, "key",'g'],
    [5, -6, -9, "cube",'e'],

    [1, -6, -10, "cube",'e'],
    [2, -6, -10, "cube",'e'],
    [3, -6, -10, "cube",'e'],
    [4, -6, -10, "cube",'e'],
    [5, -6, -10, "cube",'e'],


    /// Top face (y = -1)

    // [0, -1, 0, "start",'c'], 
    // [0, -1, -1, "cube",'c'],
    // [0, -1, -2, "cube",'c'],
    
    [0, -1, 0, "start",'c'], 
    [0, -1, -1, "cube",'c'],
    [0, -1, -2, "cube",'c'],
    [0, -1, -3, "cube",'c'], 
    // New baked floor blocks beside the start: x=1 ice, x=2 lava, x=-1 sand, x=-2 lava flow, x=3 water, x=-3 grass, x=4 glass, x=-4 moss
    [1, -1, 0, "cube",'i'],
    [1, -1, -1, "cube",'i'],
    [1, -1, -2, "cube",'i'],
    [1, -1, -3, "cube",'i'],
    [2, -1, 0, "cube",'l'],
    [2, -1, -1, "cube",'l'],
    [2, -1, -2, "cube",'l'],
    [2, -1, -3, "cube",'l'],
    [-1, -1, 0, "cube",'s'],
    [-1, -1, -1, "cube",'s'],
    [-1, -1, -2, "cube",'s'],
    [-1, -1, -3, "cube",'s'],
    // x=3 water, x=-3 grass + flowers, x=4 frosted glass
    [3, -1, 0, "cube",'w'],
    [3, -1, -1, "cube",'w'],
    [3, -1, -2, "cube",'w'],
    [3, -1, -3, "cube",'w'],
    [-3, -1, 0, "cube",'m'],
    [-3, -1, -1, "cube",'m'],
    [-3, -1, -2, "cube",'m'],
    [-3, -1, -3, "cube",'m'],
    [4, -1, 0, "cube",'q'],
    [4, -1, -1, "cube",'q'],
    [4, -1, -2, "cube",'q'],
    [4, -1, -3, "cube",'q'],
    // x=5 mud: roll on from the side and it slides off the end (thrown out)
    [5, -1, 0, "cube",'u'],
    [5, -1, -1, "cube",'u'],
    [5, -1, -2, "cube",'u'],
    [5, -1, -3, "cube",'u'],
    // x=-4 moss
    [-4, -1, 0, "cube",'o'],
    [-4, -1, -1, "cube",'o'],
    [-4, -1, -2, "cube",'o'],
    [-4, -1, -3, "cube",'o'],
    // x=-5 slippery ice: roll on from the side and it slides off the end
    [-5, -1, 0, "cube",'k'],
    [-5, -1, -1, "cube",'k'],
    [-5, -1, -2, "cube",'k'],
    [-5, -1, -3, "cube",'k'],
    // x=6 tarmac court, x=-6 wood, x=7 random, x=-7 dirt (last tile with dust turned off)
    [6, -1, 0, "cube",'t'],
    [6, -1, -1, "cube",'t'],
    [6, -1, -2, "cube",'t'],
    [6, -1, -3, "cube",'t'],
    [-6, -1, 0, "cube",'n'],
    [-6, -1, -1, "cube",'n'],
    [-6, -1, -2, "cube",'n'],
    [-6, -1, -3, "cube",'n'],
    [7, -1, 0, "cube",'r'],
    [7, -1, -1, "cube",'r'],
    [7, -1, -2, "cube",'r'],
    // warp: end of the x=7 column -> the lower platform, and back
    [7, -1, -3, "cube",'v', false, { warpTo: [3, -6, -8] }],
    [3, -6, -8, "cube",'v', false, { warpTo: [7, -1, -3] }],
    [-7, -1, 0, "cube",'d'],
    [-7, -1, -1, "cube",'d'],
    [-7, -1, -2, "cube",'d'],
    [-7, -1, -3, "cube",'d', false, { dust: 0 }],
    // long grass + flowers patch behind the start (turn round with S)
    ...[-2, -1, 0, 1, 2].flatMap((x) => [1, 2, 3].map((z) => [x, -1, z, "cube", 'h'])),

    // end
    [-2, -1, 0, "cube",'f'],
    [0, -1, 0, "cube",'c'],

    //

    [-2, -1, -1, "cube",'f'],
    [-2, -1, -2, "cube",'f'],
    [-2, -1, -3, "cube",'f'],

    /// Bottom face (y = -3)
    [0, -5, 0, "cube",'c'], 
    [0, -5, -1, "cube",'c'],
    [0, -5, -2, "cube",'c'],
    [0, -5, -3, "cube",'c'],  
    [1, -5, 0, "cube",'c'],
    [1, -5, -1, "cube",'c'],
    [1, -5, -2, "cube",'c'],
    [1, -5, -3, "cube",'c'],
    [2, -5, 0, "cube",'c'],
    [2, -5, -1, "cube",'c'],
    [2, -5, -2, "cube",'c'],
    [2, -5, -3, "cube",'c'],
    [-1, -5, 0, "cube",'c'],
    [-1, -5, -1, "cube",'c'],
    [-1, -5, -2, "cube",'c'],
    [-1, -5, -3, "cube",'c'], 
    [-2, -5, 0, "cube",'c'],
    [-2, -5, -1, "cube",'c'],
    [-2, -5, -2, "cube",'c'],
    [-2, -5, -3, "cube",'c'],

    /// Front face (z = 0)
    // [0, -2, 0, "cube"], 
    // [1, -2, 0, "cube"],
    // [2, -2, 0, "cube"],
    // [-1, -2, 0, "cube"],
    // [-2, -2, 0, "cube"],
    // [0, -3, 0, "cube"], 
    // [1, -3, 0, "cube"],
    // [2, -3, 0, "cube"],
    // [-1, -3, 0, "cube"],
    // [-2, -3, 0, "cube"],

    /// Back face (z = -3)
    // [0, -2, -3, "cube"], 
    // [1, -2, -3, "cube"],
    // [2, -2, -3, "cube"],
    // [-1, -2, -3, "cube"],
    // [-2, -2, -3, "cube"],
    // [0, -3, -3, "cube"], 
    // [1, -3, -3, "cube"],
    // [2, -3, -3, "cube"],
    // [-1, -3, -3, "cube"],
    // [-2, -3, -3, "cube"],

    /// Left face (x = -2)
    // [-2, -2, 0, "cube"], 
    // [-2, -2, -1, "cube"],
    // [-2, -2, -2, "cube"],
    // [-2, -3, 0, "cube"], 
    // [-2, -3, -1, "cube"],
    // [-2, -3, -2, "cube"],

    /// Right face (x = 2)
    // [2, -2, 0, "cube"], 
    // [2, -2, -1, "cube"],
    // [2, -2, -2, "cube"],
    // [2, -3, 0, "cube"], 
    // [2, -3, -1, "cube"],
    // [2, -3, -2, "cube"],
];

// const CheckerboardMaterial = ({ backgroundColor }) => {
//   const materialRef = useRef();
  
//   const vertexShader = `
//     varying vec2 vUv;
//     void main() {
//       vUv = uv;
//       gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
//     }
//   `;

//   const fragmentShader = `
//     uniform float iTime;
//     uniform vec2 iResolution;
//     varying vec2 vUv;
    
//     float checkerboard(in vec2 uv, in vec2 subdivisions) {
//       vec2 c = mod(floor(uv * subdivisions), 2.0);
//       return float(c.x == c.y);
//     }
    
//     void main() {
//       vec2 uv = vUv;

//       // Time varying pixel color
//       vec3 col = 0.5 + 0.5 * cos(iTime + uv.xyx + vec3(0.0, 2.0, 4.0));
      
//       col *= 0.5 + 0.5 * checkerboard(uv, vec2(8.0 * iResolution.x / iResolution.y, 8.0));

//       // Output to screen
//       gl_FragColor = vec4(col, 1.0);
//     }
//   `;

//   useEffect(() => {
//     if (materialRef.current) {
//       materialRef.current.uniforms.iResolution.value = new THREE.Vector2(window.innerWidth, window.innerHeight);
//     }
//   }, []);

//   // useFrame(({ clock }) => {
//   //   if (materialRef.current) {
//   //     materialRef.current.uniforms.iTime.value = clock.getElapsedTime();
//   //   }
//   // });

//   return (
//     <shaderMaterial
//       ref={materialRef}
//       side={THREE.BackSide}
//       transparent={true}
//       opacity={0.8}
//       depthWrite={false}
//       uniforms={{
//         iTime: { value: 0 },
//         iResolution: { value: new THREE.Vector2(window.innerWidth, window.innerHeight) },
//       }}
//       vertexShader={vertexShader}
//       fragmentShader={fragmentShader}
//     />
//   );
// };
// Collider wireframes (were always on): off by default, see Leva "debug"
const { colliders } = useControls("debug", { colliders: { value: false, label: "physics colliders" } });
const { backgroundColor } = useControls({
  backgroundColor: { value: '#f9beff', label: 'World Background Color' },
});

// TEMP: swap the default block ('c') for one of the baked blocks.
// The example columns beside the start keep their own blocks.
const { defaultBlock } = useControls("blocks", {
  defaultBlock: {
    label: "default block",
    value: "c",
    options: {
      original: "c",
      lava: "l",
      "lava flow": "f",
      "cracked ice": "i",
      sand: "s",
      water: "w",
      glass: "q",
      grass: "m",
      moss: "o",
      mud: "u",
      "slippery ice": "k",
      dirt: "d",
      tarmac: "t",
      wood: "n",
      random: "r",
      warp: "v",
      "long grass": "h",
    },
  },
});

// The chosen level's blocks (src/levels), or the original test level
const positions = LEVELS[levelId]?.blocks ?? testPositions;

// Level with the default block applied, so physics (mud) and visuals agree.
const levelPositions = useMemo(
  () => positions.map((p) => (p[4] === "c" ? [...p.slice(0, 4), defaultBlock, ...p.slice(5)] : p)),
  [defaultBlock, levelId] // eslint-disable-line react-hooks/exhaustive-deps
);





// function TransparentEnvironment() {
//   const materialRef = useRef()
//   return (
//       <mesh>
//           <sphereGeometry args={[100, 64, 64]} />
//           {/* <meshStandardMaterial
//               ref={materialRef}
//               side={THREE.BackSide}
//               transparent={true}
//               opacity={0.8}
//               depthWrite={false}
//               color={new THREE.Color([backgroundColor])}
//           /> */}
//                   <CheckerboardMaterial />

//       </mesh>
//   )
// }

  


  // blocks shot to pieces (issue #29) drop out of the level until a restart
  const broken = useGame((state) => state.broken);
  const livePositions = useMemo(() => {
    if (!broken.length) return levelPositions;
    const gone = new Set(broken);
    return levelPositions.filter((p) => !gone.has(`${p[0]},${p[1]},${p[2]}`));
  }, [levelPositions, broken]);

  // Stable React keys by cell, so breaking a block doesn't remount the rest
  // (some levels stack two entries in one cell: those get a #n suffix)
  const blockKeys = useMemo(() => {
    const seen = new Map();
    const keys = new Map();
    levelPositions.forEach((p) => {
      const k = `${p[0]},${p[1]},${p[2]}`;
      const n = seen.get(k) ?? 0;
      seen.set(k, n + 1);
      keys.set(p, n ? `${k}#${n}` : k);
    });
    return keys;
  }, [levelPositions]);

  // Button pairs (issue #48): switched blocks take their switched places in
  // the ball's grid; they're drawn at their own places in an animated segment
  const switches = useGame((state) => state.switches);
  const gridPositions = useMemo(
    () =>
      livePositions.flatMap((p) => {
        if (!p[6]?.switch) return [p];
        const c = switchedCell(p, p[6], switches);
        return c ? [[...c, ...p.slice(3)]] : [];
      }),
    [livePositions, switches]
  );
  const { fixed, segments } = useMemo(() => {
    const fixed = [];
    const segments = new Map();
    livePositions.forEach((p) => {
      if (!p[6]?.switch) return fixed.push(p);
      const k = segmentKey(p[6]);
      if (!segments.has(k)) segments.set(k, { options: p[6], blocks: [] });
      segments.get(k).blocks.push(p);
    });
    return { fixed, segments: [...segments.entries()] };
  }, [livePositions]);
  const drawBlock = (position, index) => (
    <Block
      key={blockKeys.get(position) ?? index}
      position={position.slice(0, 3)}
      blockType={asStart(position)}
      material={position[4]}
      hasCoin={position[5]}
      hasKey={position[6]}
      options={position[6]}
    />
  );

  const setLevelBlocks = useGame((state) => state.setLevelBlocks);
  useEffect(() => setLevelBlocks(levelPositions), [levelPositions]);

  return (
    <Physics debug={colliders} gravity={gravityDirection} shadows>

      <SceneInspector levelRef={level} />
      <DropControls />
      <HealthControls />

      <Player
        objects={meshObjectsRef.current}
        blocks={blocks}
        positions={gridPositions}
      />
      <LongGrass positions={levelPositions} />
      <StatsGl />


      {/* <Sky /> */}

       
{/* <TransparentEnvironment /> */}
{/* <Environment preset="forest" background blur={0.1}  /> */}

      <Background />
      <group ref={level}>
        {fixed.map(drawBlock)}
        {segments.map(([k, seg]) => (
          <SwitchSegment key={k} options={seg.options}>
            {seg.blocks.map((p, i) => (
              <SegmentBlock key={blockKeys.get(p) ?? i} position={p.slice(0, 3)}>
                {drawBlock(p, i)}
              </SegmentBlock>
            ))}
          </SwitchSegment>
        ))}
      </group>
      </Physics>
  );
}
