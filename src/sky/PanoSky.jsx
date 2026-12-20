// A sky from a 360 image (issue #46): an equirectangular panorama rendered in
// Blender (design/blender/sky_bryce.py), painted on a sphere round the camera
// at the far plane, like Skybox.jsx. `turn` spins it round (degrees).
// Blender's pano faces +Y, which is -Z here, so the image's middle is ahead.
import * as THREE from "three";
import { useMemo } from "react";
import { useTexture } from "@react-three/drei";

// "high": from 15 km up, in the stratosphere (4096 x 2048); "low": 40 m
// above the water (round 1, 2048 x 1024)
export const PANOS = {
  "classic high": "/sky/bryce-classic-high.jpg",
  "sunset high": "/sky/bryce-sunset-high.jpg",
  "alien high": "/sky/bryce-alien-high.jpg",
  "canyon high": "/sky/bryce-canyon-high.jpg",
  "classic low": "/sky/bryce-classic.jpg",
  "sunset low": "/sky/bryce-sunset.jpg",
  "alien low": "/sky/bryce-alien.jpg",
  "canyon low": "/sky/bryce-canyon.jpg",
};

// The Bryce sky each level theme gets (keys of THEMES); others: DEFAULT_PANO
export const THEME_PANOS = {
  moss: "alien high",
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

const fragmentShader = /* glsl */ `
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

export default function PanoSky({ id, turn = 0 }) {
  const map = useTexture(PANOS[id] ?? PANOS["classic high"]);
  useMemo(() => {
    map.colorSpace = THREE.SRGBColorSpace;
    // no mipmaps: the wrap seam (u 1 -> 0) would pick a tiny mip there
    map.generateMipmaps = false;
    map.minFilter = THREE.LinearFilter;
    map.wrapS = THREE.RepeatWrapping;
    map.needsUpdate = true;
  }, [map]);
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
