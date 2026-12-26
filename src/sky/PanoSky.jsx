// A sky from Blender renders (issue #46), painted on a sphere round the camera
// at the far plane, like Skybox.jsx. `turn` spins it round (degrees).
// A sky is either a 360 image (equirectangular, design/blender/sky_bryce.py)
// or a cube map: { cube: "<dir>/" } holding px nx py ny pz nz .jpg
// (design/blender/sky_cubemap.py), sharper per pixel.
// Blender's pano faces +Y, which is -Z here, so the image's middle is ahead.
import * as THREE from "three";
import { useMemo } from "react";
import { useTexture, useCubeTexture } from "@react-three/drei";

// From 15 km up, in the stratosphere: 360 images, 4096 x 2048 (alien 8192 x
// 4096). Cube maps were tried (#46) and looked no sharper in game; the loader
// still takes one, as { cube: "/sky/<look>/" }.
export const PANOS = {
  "classic high": "/sky/bryce-classic-high.jpg",
  "sunset high": "/sky/bryce-sunset-high.jpg",
  "alien high": "/sky/bryce-alien-high.jpg",
  "canyon high": "/sky/bryce-canyon-high.jpg",
  "dawn high": "/sky/bryce-dawn-high.jpg",
  "polar high": "/sky/bryce-polar-high.jpg",
  "volcanic high": "/sky/bryce-volcanic-high.jpg", // volcanic ancient ocean (#54)
};

// The Bryce sky each level theme gets (keys of THEMES); others: DEFAULT_PANO
export const THEME_PANOS = {
  sand: "canyon high", // red-rock desert
  tarmac: "sunset high", // dusk
  longGrass: "classic high", // bright midday, big clouds
  moss: "alien high",
  garden: "dawn high", // soft morning
  ice: "polar high", // low polar sun, snowbound peaks
  volcanic: "volcanic high", // banded mesas, turquoise lagoons (#54)
};
export const DEFAULT_PANO = "classic high";

const vertexShader = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = position;
    vec4 p = projectionMatrix * viewMatrix * vec4(position + cameraPosition, 1.0);
    gl_Position = p.xyww;
  }
`;

// 360 image
const equirectShader = /* glsl */ `
  uniform sampler2D uMap;
  uniform float uTurn;
  varying vec3 vDir;
  void main() {
    vec3 d = normalize(vDir);
    float u = atan(d.x, -d.z) / 6.2831853 + 0.5 + uTurn;
    float v = asin(clamp(d.y, -1.0, 1.0)) / 3.1415927 + 0.5;
    gl_FragColor = texture2D(uMap, vec2(fract(u), v));
    #include <encodings_fragment>
  }
`;

// cube map (three's cube textures are mirrored in x, as its own background is)
const cubeShader = /* glsl */ `
  uniform samplerCube uMap;
  uniform float uTurn;
  varying vec3 vDir;
  void main() {
    vec3 d = normalize(vDir);
    float a = uTurn * 6.2831853, c = cos(a), s = sin(a);
    d = vec3(c * d.x - s * d.z, d.y, s * d.x + c * d.z);
    gl_FragColor = textureCube(uMap, vec3(-d.x, d.y, d.z));
    #include <encodings_fragment>
  }
`;

function Sphere({ map, fragmentShader, turn }) {
  const uniforms = useMemo(() => ({ uMap: { value: map }, uTurn: { value: 0 } }), [map]);
  uniforms.uTurn.value = turn / 360;
  return (
    <mesh frustumCulled={false} renderOrder={-1000}>
      <sphereGeometry args={[1, 64, 32]} />
      <shaderMaterial uniforms={uniforms} vertexShader={vertexShader} fragmentShader={fragmentShader}
        side={THREE.BackSide} depthWrite={false} toneMapped={false} />
    </mesh>
  );
}

function Equirect({ url, turn }) {
  const map = useTexture(url);
  useMemo(() => {
    map.colorSpace = THREE.SRGBColorSpace;
    // no mipmaps: the wrap seam (u 1 -> 0) would pick a tiny mip there
    map.generateMipmaps = false;
    map.minFilter = THREE.LinearFilter;
    map.wrapS = THREE.RepeatWrapping;
    map.needsUpdate = true;
  }, [map]);
  return <Sphere map={map} fragmentShader={equirectShader} turn={turn} />;
}

const FACES = ["px.jpg", "nx.jpg", "py.jpg", "ny.jpg", "pz.jpg", "nz.jpg"];
function Cube({ path, turn }) {
  const map = useCubeTexture(FACES, { path });
  useMemo(() => {
    map.colorSpace = THREE.SRGBColorSpace;
    map.needsUpdate = true;
  }, [map]);
  return <Sphere map={map} fragmentShader={cubeShader} turn={turn} />;
}

export default function PanoSky({ id, turn = 0 }) {
  const sky = PANOS[id] ?? PANOS[DEFAULT_PANO];
  return sky.cube ? <Cube path={sky.cube} turn={turn} /> : <Equirect url={sky} turn={turn} />;
}
