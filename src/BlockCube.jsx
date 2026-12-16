import { useGLTF } from "@react-three/drei";
import * as THREE from "three";
import { useEffect, useRef, useState } from "react";
import { gsap } from "gsap";
import WarpPortal from "./WarpPortal.jsx";
import { incaGeometry, incaMaterial } from "./incaStone.js";
import useGame from "./stores/useGame.jsx";
import Pickup from "./Pickup.jsx";
import HazardSpikes from "./HazardSpikes.jsx";
import HazardPit from "./HazardPit.jsx";
import HazardMine from "./HazardMine.jsx";
import SupplyDrop from "./SupplyDrop.jsx";
import Ration from "./Ration.jsx";
import { BreakableBlock } from "./Weapon.jsx";

import { useTexture } from "@react-three/drei";
import { useLoader } from '@react-three/fiber';

// Floor blocks baked in Blender (design/blender/kula_assets.blend).
// Each GLB is a 1x1x1 bevelled cube centred on the origin, so it renders at scale 1.
const FLOOR_MODELS = {
  s: "./block-sand.glb",
  i: "./block-ice-cracked.glb",
  l: "./block-lava.glb",
  f: "./block-lava-flow.glb",
  w: "./block-water.glb",
  q: "./block-glass.glb",
  m: "./block-grass.glb",
  o: "./block-moss.glb",
  u: "./block-mud.glb",
  k: "./block-ice2.glb",
  d: "./block-dirt.glb",
  t: "./block-tarmac.glb",
  v: "./block-warp.glb",
  r: "./block-random.glb",
  n: "./block-wood.glb",
  h: "./block-grass.glb", // long grass sits on the grass block (blades: LongGrass.jsx)
  // Hieroglyph blocks (issue #40): plain cubes, a different carved relief photo on
  // each face (design/textures/hieroglyphs). G = bold glyphs, T = small text.
  G: "./block-hiero-bold.glb",
  T: "./block-hiero-text.glb",
};
Object.values(FLOOR_MODELS).forEach((url) => useGLTF.preload(url));

// --- Variation, so neighbouring blocks don't repeat ---------------------------
// Every face of a baked block is different, so turning the cube shows a different
// face on top. The 24 cube orientations = 6 faces up x 4 spins about Y.
// Blocks whose top face is special keep it on top and only spin about the
// vertical axis (the first 4 orientations): warp's portal
const TOP_UP = { v: true };

const ORIENTATIONS = (() => {
  const faceUp = [
    [0, 0, 0], [Math.PI / 2, 0, 0], [-Math.PI / 2, 0, 0],
    [Math.PI, 0, 0], [0, 0, Math.PI / 2], [0, 0, -Math.PI / 2],
  ].map((e) => new THREE.Quaternion().setFromEuler(new THREE.Euler(...e)));
  const list = [];
  for (const f of faceUp) {
    for (let k = 0; k < 4; k++) {
      const spin = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), (k * Math.PI) / 2);
      list.push(spin.multiply(f));
    }
  }
  return list;
})();

// Subtle per-block tints. Each variant clones the materials once; textures are shared.
const TINTS = [
  { color: 1.0, emissive: 1.0 },
  { color: 0.9, emissive: 0.8 },
  { color: 1.07, emissive: 1.2 },
];

// Stable hash of the grid position, so a block always gets the same variant.
function blockHash([x, y, z]) {
  let h = Math.imul(Math.round(x), 73856093) ^ Math.imul(Math.round(y), 19349663) ^ Math.imul(Math.round(z), 83492791);
  h = Math.imul(h ^ (h >>> 15), 2246822507);
  return (h ^ (h >>> 13)) >>> 0;
}

const variantScenes = new Map();
function tintedScene(code, gltf, tintIndex) {
  const key = `${code}-${tintIndex}`;
  if (!variantScenes.has(key)) {
    const t = TINTS[tintIndex];
    const scene = gltf.scene.clone();
    scene.traverse((node) => {
      if (!node.isMesh) return;
      node.receiveShadow = true;
      node.material = node.material.clone();
      node.material.color.multiplyScalar(t.color);
      node.material.emissiveIntensity *= t.emissive;
    });
    variantScenes.set(key, scene);
  }
  return variantScenes.get(key);
}

// Inca stone (#43): its own mesh, rebuilt when the Leva "inca stone" settings change
function IncaBlock({ position }) {
  useGame((s) => s.incaVersion); // re-render (rebuild) when the settings change
  const blocks = useGame((s) => s.levelBlocks);
  if (!blocks.length) return null; // the level's blocks arrive a frame later
  return <mesh geometry={incaGeometry(position, blocks)} material={incaMaterial} castShadow receiveShadow />;
}

export default function BlockCube({ 
  position = [0, 0, 0],
  geometry,
  material,
  hasCoin,
  options
 }) {

  const coin = useGLTF("./coin.glb");
  const coinRef = useRef();

  const cube = useGLTF("./cube/cube-flat.glb");
  cube.scene.traverse(function (node) {
    if (node.isMesh) {
      node.receiveShadow = true;
    }
  });

  // Hooks must run unconditionally; drei caches each GLB so this loads once.
  const floorModels = {
    s: useGLTF(FLOOR_MODELS.s),
    i: useGLTF(FLOOR_MODELS.i),
    l: useGLTF(FLOOR_MODELS.l),
    f: useGLTF(FLOOR_MODELS.f),
    w: useGLTF(FLOOR_MODELS.w),
    q: useGLTF(FLOOR_MODELS.q),
    m: useGLTF(FLOOR_MODELS.m),
    o: useGLTF(FLOOR_MODELS.o),
    u: useGLTF(FLOOR_MODELS.u),
    k: useGLTF(FLOOR_MODELS.k),
    d: useGLTF(FLOOR_MODELS.d),
    t: useGLTF(FLOOR_MODELS.t),
    v: useGLTF(FLOOR_MODELS.v),
    r: useGLTF(FLOOR_MODELS.r),
    n: useGLTF(FLOOR_MODELS.n),
    h: useGLTF(FLOOR_MODELS.h),
    G: useGLTF(FLOOR_MODELS.G),
    T: useGLTF(FLOOR_MODELS.T),
  };


  // useEffect(() => {
  //   if(coinRef.current){
  //   // GSAP animation for rotation
  //   gsap.to(coinRef.current.rotation, {
  //     z: "+=6.28319", // Rotate 360 degrees (2 * Math.PI in radians)
  //     repeat: -1, // Infinite repeat
  //     ease: "none", // Linear easing
  //     duration: 5, // Duration in seconds for one complete rotation
  //   });

  // }
  // }, []);


  console.log(material)

const floor1Material = new THREE.MeshStandardMaterial({ color: 'limegreen' })
const floor2Material = new THREE.MeshStandardMaterial({ color: 'greenyellow' })
const obstacleMaterial = new THREE.MeshStandardMaterial({ color: 'orangered' })
const wallMaterial = new THREE.MeshStandardMaterial({ color: 'slategrey' })
const portalMaterial = new THREE.MeshStandardMaterial({ color: 'slategrey' })
const coinMaterial = new THREE.MeshStandardMaterial({ color: '#000' })




  // const [colorMap, displacementMap, normalMap, roughnessMap, aoMap] = useTexture([
  //   './Concrete_018_BaseColor.jpg',
  //   './Concrete_018_Height.png',
  //   './Concrete_018_Normal.jpg',
  //   './Concrete_018_Roughness.jpg',
  //   './Concrete_018_AmbientOcclusion.jpg'
  // ]);

  const map = new THREE.TextureLoader().load( './cube/tile2.jpg' );
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  // /map.repeat.set(0.2, 1);  // 
    
  const normalMap = new THREE.TextureLoader().load( './cube/tile2-normal.jpg' );
  map.wrapS = map.wrapT = THREE.RepeatWrapping
  map.colorSpace = THREE.SRGBColorSpace;
  map.repeat.set(0.25, 0.25);  // 


  const roughnessMap = new THREE.TextureLoader().load( './cube/tile1-bump.jpg' );
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.repeat.set(0.25, 0.25);  // 
 // Adjust texture properties
 const myMaterial = new THREE.MeshPhongMaterial( { map: normalMap, side: THREE.DoubleSide } );

 const transparentMaterial = new THREE.MeshBasicMaterial({
  color: 'blue',
  transparent: true,
  opacity: 0,
});

  // const material = new THREE.MeshPhysicalMaterial({  
  //   displacementMap: displacementMap,
  //   normalMap: normalMap,
  //   roughnessMap: roughnessMap,
  //   aoMap: aoMap,

  //   roughness: 0.7,   
  //   transmission: 1,  
  //   thickness: 1,
  //   normalMap:normalMap,

  // });

  const boxGeometry = new THREE.BoxGeometry(1, 1, 1)

  let coinElement = null;

  if (hasCoin) {
    coinElement = (
      <Pickup kind="coin" object={coin.scene} rotation={[1.5, 0, 0]} scale={0.3} offset={[0, 1.2, 0]} />
    );
  }


  let childElement = null;

  switch (material) {
    case 'e':
      childElement = (
        <primitive
          object={cube.scene.clone()} // Clone the scene for each instance
          scale={0.5}
        />
      );
      break;
    case 'c':
      childElement = (
        <primitive
          object={cube.scene.clone()} // Clone the scene for each instance
          scale={0.5}
        />
      );
      break;
    case 'g':
      childElement = (
        <primitive
          object={cube.scene.clone()} // Clone the scene for each instance
          scale={0.5}
        />
      );
      break;
    case 's': // sand
    case 'i': // cracked ice
    case 'l': // lava (glowing cracks)
    case 'f': // lava flow (molten)
    case 'w': // pool water
    case 'q': // frosted green glass
    case 'm': // grass meadow with flowers
    case 'o': // moss
    case 'u': // mud (slides the player; see SLIPPERY in Player.jsx)
    case 'k': // slippery ice (slides the player)
    case 'd': // dirt road (dust puffs; see DUST_DEFAULT in Player.jsx)
    case 't': // tarmac (worn road, tar-sealed cracks)
    case 'r': // random (glitch barcode)
    case 'n': // wood (engraved panel)
    case 'G': // hieroglyphs, bold (any of the 24 turns, so every face shows up)
    case 'T': // hieroglyphs, text
    case 'h': { // long grass (base block; blades are instanced in LongGrass.jsx)
      const h = blockHash(position);
      childElement = (
        <primitive
          object={tintedScene(material, floorModels[material], (h >>> 5) % TINTS.length).clone()}
          quaternion={ORIENTATIONS[h % (TOP_UP[material] ? 4 : ORIENTATIONS.length)]}
          scale={1}
        />
      );
      break;
    }
    case 'I': // Inca stone: reshaped to interlock with its neighbours (incaStone.js, #43)
      childElement = <IncaBlock position={position} />;
      break;
    case 'v': // warp: swirling portal shader (see WarpPortal.jsx, warp() in Player.jsx)
      childElement = <WarpPortal model={floorModels.v} />;
      break;
    case 'x': { // spike strip on a tarmac block (HazardSpikes.jsx)
      const h = blockHash(position);
      childElement = (
        <>
          <primitive
            object={tintedScene('t', floorModels.t, (h >>> 5) % TINTS.length).clone()}
            quaternion={ORIENTATIONS[h % ORIENTATIONS.length]}
          />
          <HazardSpikes position={position} />
        </>
      );
      break;
    }
    case 'b': { // buried mine on a sand block (HazardMine.jsx); sand top kept up
      const h = blockHash(position);
      childElement = (
        <>
          <primitive
            object={tintedScene('s', floorModels.s, (h >>> 5) % TINTS.length).clone()}
            quaternion={ORIENTATIONS[h % 4]}
          />
          <HazardMine position={position} />
        </>
      );
      break;
    }
    case 'y': // clay brick wall  } one shot breaks them (Weapon.jsx, issue #29)
    case 'j': // red brick wall   }
    case 'a': // thin ice         }
      childElement = <BreakableBlock material={material} />;
      break;
    case 'p': // tilting-floor pit trap; the block itself has the pit cut (HazardPit.jsx)
      childElement = <HazardPit position={position} />;
      break;
    default:
      // Handle default case or invalid material type
      console.warn(`Invalid material type: ${material}`);
      break;
  }


  return (
    <group position={position}>




{coinElement}
{options?.drop && <SupplyDrop kind={options.drop} position={position} />}
{options?.ration && <Ration kind={options.ration} position={position} />}
  

      <mesh geometry={boxGeometry} material={transparentMaterial}   name="floor">
      {childElement}
     
      </mesh> 
    
    </group>
  );
}
