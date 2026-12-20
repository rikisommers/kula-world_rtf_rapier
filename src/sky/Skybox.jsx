// The skybox (issue #46): one sphere round the camera with a shader that
// paints the sky from a SKIES preset (skies.js): gradient, sun, stars,
// aurora, clouds and distant silhouettes. It's drawn at the far plane, behind
// everything, and moves with the camera, so it never gets closer.
// Leva "skybox" edits the current sky live; "copy JSON" puts it on the
// clipboard to paste into skies.js.
import * as THREE from "three";
import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { useControls, folder, button, levaStore } from "leva";
import { SKIES, HORIZON_STYLES } from "./skies.js";

const vertexShader = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = position;
    // round the camera, at the far plane
    vec4 p = projectionMatrix * viewMatrix * vec4(position + cameraPosition, 1.0);
    gl_Position = p.xyww;
  }
`;

const fragmentShader = /* glsl */ `
  uniform float uTime;
  uniform vec3 uZenith, uHorizon, uGround;
  uniform float uSharpness;
  uniform vec3 uSunDir, uSunColor;
  uniform float uSunSize, uSunGlow;
  uniform float uStars, uAurora;
  uniform vec3 uAuroraLow, uAuroraHigh;
  uniform float uCloudCover, uCloudScale, uCloudSpeed;
  uniform vec3 uCloudLit, uCloudShade;
  uniform int uStyle;
  uniform float uFar, uNear, uHaze, uLights;
  uniform vec3 uFarColor, uNearColor;
  varying vec3 vDir;

  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float hash3(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  float fbm(vec2 p) {
    float v = 0.0, a = 0.5;
    for (int i = 0; i < 5; i++) { v += a * noise(p); p = p * 2.03 + 17.1; a *= 0.5; }
    return v;
  }
  // Silhouette height at azimuth az (radians), wrapping round seamlessly:
  // noise is sampled on a circle
  float ridge(float az, float freq, float seed) {
    vec2 c = vec2(cos(az), sin(az)) * freq + seed;
    if (uStyle == 1) { // mountains: sharp ridged peaks
      float v = 0.0, a = 0.55; vec2 p = c;
      for (int i = 0; i < 5; i++) { v += a * (1.0 - abs(noise(p) * 2.0 - 1.0)); p = p * 2.1 + 3.7; a *= 0.5; }
      return pow(v, 2.0);
    }
    if (uStyle == 2) { // dunes: long smooth swells with a sharper crest
      float v = noise(c * 0.8) * 0.7 + noise(c * 2.0) * 0.3;
      return pow(v, 1.6) * 1.3;
    }
    if (uStyle == 3) return noise(c * 0.7) * 0.75 + noise(c * 1.7) * 0.25; // hills
    // city: blocks of buildings, stepped
    float n = floor(az * freq * 9.0 / 6.2832 + seed * 13.0);
    float h = hash(vec2(n, seed));
    return 0.25 + h * h * 0.9 + step(0.93, h) * 0.5;
  }

  void main() {
    vec3 d = normalize(vDir);
    float e = d.y; // up / down
    float az = atan(d.z, d.x);

    // gradient
    float up = pow(clamp(e, 0.0, 1.0), uSharpness);
    vec3 col = mix(uHorizon, uZenith, up);
    col = mix(col, uGround, smoothstep(0.0, 0.25, -e));

    // stars: one per cell on a fine grid of directions, fading to the horizon
    if (uStars > 0.0 && e > -0.05) {
      vec3 g = d * 220.0, cell = floor(g);
      float h = hash3(cell);
      if (h > 0.985) {
        vec3 c = cell + 0.5 + (vec3(hash3(cell + 1.3), hash3(cell + 2.1), hash3(cell + 3.7)) - 0.5) * 0.6;
        float s = smoothstep(0.32, 0.0, length(g - c));
        float tw = 0.65 + 0.35 * sin(uTime * (1.5 + h * 3.0) + h * 40.0);
        col += vec3(0.85, 0.9, 1.0) * s * tw * uStars * smoothstep(-0.05, 0.25, e) * (h - 0.985) / 0.015;
      }
    }

    // aurora: curtains in the upper sky, with vertical rays
    if (uAurora > 0.0 && e > 0.0) {
      vec2 p = d.xz / (e + 0.35);
      float w = fbm(p * 0.6 + vec2(uTime * 0.015, 0.0));
      float band = exp(-pow((p.y * 0.9 + w * 2.2 - 0.9) * 2.2, 2.0)) + 0.6 * exp(-pow((p.x * 0.7 - w * 1.8 + 0.6) * 2.6, 2.0));
      float rays = 0.55 + 0.45 * sin(p.x * 26.0 + w * 14.0 + uTime * 0.3);
      vec3 ac = mix(uAuroraLow, uAuroraHigh, smoothstep(0.15, 0.7, e));
      col += ac * band * rays * uAurora * smoothstep(0.02, 0.25, e) * 0.8;
    }

    // sun: disc and glow (the glow also warms the horizon round it)
    float cs = dot(d, normalize(uSunDir));
    float disc = smoothstep(cos(uSunSize), cos(uSunSize * 0.8), cs);
    float glow = pow(max(cs, 0.0), 8.0) * 0.6 + pow(max(cs, 0.0), 64.0) * 0.8;
    col += uSunColor * glow * uSunGlow;

    // clouds: a layer overhead, seen in perspective, lit toward the sun
    if (uCloudCover > 0.0 && e > 0.0) {
      vec2 p = d.xz / (e + 0.12) * uCloudScale + vec2(uTime * 0.01 * uCloudSpeed, uTime * 0.004 * uCloudSpeed);
      float n = fbm(p * 1.3);
      float cov = smoothstep(1.0 - uCloudCover - 0.05, 1.0 - uCloudCover + 0.25, n);
      float shade = fbm(p * 1.3 + normalize(uSunDir).xz * 0.12);
      vec3 cc = mix(uCloudShade, uCloudLit, clamp(0.5 + (n - shade) * 6.0, 0.0, 1.0));
      cc += uSunColor * pow(max(cs, 0.0), 6.0) * 0.35;
      col = mix(col, cc, cov * smoothstep(0.0, 0.12, e) * 0.95);
      col += uSunColor * disc * (1.0 - cov); // the sun behind thick cloud
    } else col += uSunColor * disc;

    // distant silhouettes standing on the horizon: a far layer (hazed into
    // the horizon colour) and a near one. Below their foot (just under the
    // horizon) the hazy ground carries on, since the camera often looks down.
    if (uStyle > 0) {
      float foot = -0.03;
      float hf = ridge(az, 1.6, 2.0) * uFar;
      float hn = ridge(az + 1.3, 1.1, 7.0) * uNear;
      float band = smoothstep(foot - 0.03, foot, e); // fades into the ground below
      vec3 far = mix(uFarColor, uHorizon, uHaze);
      vec3 near = mix(uNearColor, uHorizon, uHaze * 0.25);
      if (uStyle == 4 && uLights > 0.0) {
        vec2 w = vec2(az * 260.0, e * 900.0);
        far += vec3(1.0, 0.82, 0.5) * step(0.72, hash(floor(w))) * step(0.3, fract(w.x)) * step(0.35, fract(w.y)) * uLights * 0.6;
        w = vec2(az * 180.0, e * 600.0);
        near += vec3(1.0, 0.85, 0.55) * step(0.7, hash(floor(w) + 9.0)) * step(0.3, fract(w.x)) * step(0.35, fract(w.y)) * uLights;
      }
      if (e < hf) col = mix(col, far, band);
      if (e < hn) col = mix(col, near, band);
    }

    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <encodings_fragment>
  }
`;

// sky data -> uniform values
const color = (c) => new THREE.Color(c);
function apply(u, s) {
  u.uZenith.value.set(s.zenith);
  u.uHorizon.value.set(s.horizon);
  u.uGround.value.set(s.ground);
  u.uSharpness.value = s.sharpness;
  u.uSunDir.value.set(...s.sun.dir);
  u.uSunColor.value.set(s.sun.color);
  u.uSunSize.value = s.sun.size;
  u.uSunGlow.value = s.sun.glow;
  u.uStars.value = s.stars;
  u.uAurora.value = s.aurora;
  u.uAuroraLow.value.set(s.auroraLow);
  u.uAuroraHigh.value.set(s.auroraHigh);
  u.uCloudCover.value = s.clouds.cover;
  u.uCloudScale.value = s.clouds.scale;
  u.uCloudSpeed.value = s.clouds.speed;
  u.uCloudLit.value.set(s.clouds.lit);
  u.uCloudShade.value.set(s.clouds.shade);
  u.uStyle.value = Math.max(0, HORIZON_STYLES.indexOf(s.horizon.style));
  u.uFar.value = s.horizon.far;
  u.uNear.value = s.horizon.near;
  u.uFarColor.value.set(s.horizon.farColor);
  u.uNearColor.value.set(s.horizon.nearColor);
  u.uHaze.value = s.horizon.haze;
  u.uLights.value = s.horizon.lights;
}

// Leva's flat values <-> sky data
const flatten = (s) => ({
  zenith: s.zenith, horizon: s.horizon, ground: s.ground, sharpness: s.sharpness,
  sunX: s.sun.dir[0], sunY: s.sun.dir[1], sunZ: s.sun.dir[2], sunColor: s.sun.color, sunSize: s.sun.size, sunGlow: s.sun.glow,
  stars: s.stars, aurora: s.aurora, auroraLow: s.auroraLow, auroraHigh: s.auroraHigh,
  cloudCover: s.clouds.cover, cloudScale: s.clouds.scale, cloudSpeed: s.clouds.speed, cloudLit: s.clouds.lit, cloudShade: s.clouds.shade,
  style: s.horizon.style, far: s.horizon.far, near: s.horizon.near, farColor: s.horizon.farColor, nearColor: s.horizon.nearColor, haze: s.horizon.haze, lights: s.horizon.lights,
});
const r3 = (v) => Math.round(v * 1000) / 1000;
const unflatten = (v) => ({
  zenith: v.zenith, horizon: v.horizon, ground: v.ground, sharpness: r3(v.sharpness),
  sun: { dir: [r3(v.sunX), r3(v.sunY), r3(v.sunZ)], color: v.sunColor, size: r3(v.sunSize), glow: r3(v.sunGlow) },
  stars: r3(v.stars), aurora: r3(v.aurora), auroraLow: v.auroraLow, auroraHigh: v.auroraHigh,
  clouds: { cover: r3(v.cloudCover), scale: r3(v.cloudScale), speed: r3(v.cloudSpeed), lit: v.cloudLit, shade: v.cloudShade },
  horizon: { style: v.style, far: r3(v.far), near: r3(v.near), farColor: v.farColor, nearColor: v.nearColor, haze: r3(v.haze), lights: r3(v.lights) },
});

// Where each value sits in the panel, for writing to it by full path
const FOLDER_OF = {
  zenith: "gradient", horizon: "gradient", ground: "gradient", sharpness: "gradient",
  sunX: "sun", sunY: "sun", sunZ: "sun", sunColor: "sun", sunSize: "sun", sunGlow: "sun",
  stars: "night", aurora: "night", auroraLow: "night", auroraHigh: "night",
  cloudCover: "clouds", cloudScale: "clouds", cloudSpeed: "clouds", cloudLit: "clouds", cloudShade: "clouds",
  style: "horizon", far: "horizon", near: "horizon", farColor: "horizon", nearColor: "horizon", haze: "horizon", lights: "horizon",
};
const setPanel = (values) =>
  levaStore.set(Object.fromEntries(Object.entries(values).map(([k, v]) => [FOLDER_OF[k] ? `skybox.${FOLDER_OF[k]}.${k}` : `skybox.${k}`, v])), false);

// skyId: a key of SKIES (the level's theme)
export default function Skybox({ skyId }) {
  const sky = SKIES[skyId] ?? SKIES.test;
  const uniforms = useMemo(() => {
    const u = {
      uTime: { value: 0 },
      uZenith: { value: color(0) }, uHorizon: { value: color(0) }, uGround: { value: color(0) }, uSharpness: { value: 0.5 },
      uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunColor: { value: color(0) }, uSunSize: { value: 0.03 }, uSunGlow: { value: 0.5 },
      uStars: { value: 0 }, uAurora: { value: 0 }, uAuroraLow: { value: color(0) }, uAuroraHigh: { value: color(0) },
      uCloudCover: { value: 0 }, uCloudScale: { value: 1 }, uCloudSpeed: { value: 1 }, uCloudLit: { value: color(0) }, uCloudShade: { value: color(0) },
      uStyle: { value: 0 }, uFar: { value: 0 }, uNear: { value: 0 }, uFarColor: { value: color(0) }, uNearColor: { value: color(0) }, uHaze: { value: 0.5 }, uLights: { value: 0 },
    };
    apply(u, sky);
    return u;
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const values = useRef(flatten(sky));
  if (import.meta.env.DEV) window.__sky = { uniforms, values, skyId }; // for automated checks
  const [v] = useControls("skybox", () => ({
    preview: { value: skyId in SKIES ? skyId : "test", options: Object.keys(SKIES), label: "sky" },
    gradient: folder({
      zenith: sky.zenith, horizon: sky.horizon, ground: sky.ground,
      sharpness: { value: sky.sharpness, min: 0.05, max: 2, step: 0.01 },
    }, { collapsed: true }),
    sun: folder({
      sunX: { value: sky.sun.dir[0], min: -1, max: 1, step: 0.01, label: "x" },
      sunY: { value: sky.sun.dir[1], min: -0.2, max: 1, step: 0.01, label: "height" },
      sunZ: { value: sky.sun.dir[2], min: -1, max: 1, step: 0.01, label: "z" },
      sunColor: { value: sky.sun.color, label: "colour" },
      sunSize: { value: sky.sun.size, min: 0, max: 0.2, step: 0.001, label: "size" },
      sunGlow: { value: sky.sun.glow, min: 0, max: 2, step: 0.01, label: "glow" },
    }, { collapsed: true }),
    night: folder({
      stars: { value: sky.stars, min: 0, max: 1.5, step: 0.01 },
      aurora: { value: sky.aurora, min: 0, max: 2, step: 0.01 },
      auroraLow: { value: sky.auroraLow, label: "aurora low" },
      auroraHigh: { value: sky.auroraHigh, label: "aurora high" },
    }, { collapsed: true }),
    clouds: folder({
      cloudCover: { value: sky.clouds.cover, min: 0, max: 1, step: 0.01, label: "cover" },
      cloudScale: { value: sky.clouds.scale, min: 0.2, max: 3, step: 0.01, label: "scale" },
      cloudSpeed: { value: sky.clouds.speed, min: 0, max: 3, step: 0.01, label: "speed" },
      cloudLit: { value: sky.clouds.lit, label: "lit" },
      cloudShade: { value: sky.clouds.shade, label: "shade" },
    }, { collapsed: true }),
    horizon: folder({
      style: { value: sky.horizon.style, options: HORIZON_STYLES },
      far: { value: sky.horizon.far, min: 0, max: 0.3, step: 0.005, label: "far height" },
      near: { value: sky.horizon.near, min: 0, max: 0.3, step: 0.005, label: "near height" },
      farColor: { value: sky.horizon.farColor, label: "far colour" },
      nearColor: { value: sky.horizon.nearColor, label: "near colour" },
      haze: { value: sky.horizon.haze, min: 0, max: 1, step: 0.01 },
      lights: { value: sky.horizon.lights, min: 0, max: 2, step: 0.01, label: "city lights" },
    }, { collapsed: true }),
    "copy JSON": button(() => {
      const json = JSON.stringify(unflatten(values.current));
      navigator.clipboard?.writeText(json);
      console.log(json);
    }),
  }), { collapsed: true });

  // The level's theme picks the sky. Leva keeps its values when this remounts
  // (a new level), so the theme's preset is pushed into it, a tick after
  // mount (Leva can't be set before its inputs exist); until then the stale
  // panel values are ignored.
  const wanted = skyId in SKIES ? skyId : "test";
  const shown = useRef(wanted); // the preset the panel should be showing
  useEffect(() => {
    shown.current = wanted;
    if (v.preview === wanted && v.zenith === SKIES[wanted].zenith) return;
    const t = setTimeout(() => setPanel({ preview: wanted, ...flatten(SKIES[wanted]) }), 0);
    return () => clearTimeout(t);
  }, [wanted]); // eslint-disable-line react-hooks/exhaustive-deps

  // picking a sky in the panel loads that preset
  const picked = useRef(v.preview);
  useEffect(() => {
    if (v.preview === picked.current) return;
    picked.current = v.preview;
    if (v.preview === shown.current) return; // (the theme's own, set above)
    shown.current = v.preview;
    setPanel(flatten(SKIES[v.preview]));
  }, [v.preview]); // eslint-disable-line react-hooks/exhaustive-deps

  // live edits (once the panel shows the right sky)
  useEffect(() => {
    if (v.preview !== shown.current) return;
    values.current = v;
    apply(uniforms, unflatten(v));
  }, [v, uniforms]);

  useFrame((_, delta) => {
    uniforms.uTime.value += delta;
  });

  return (
    <mesh frustumCulled={false} renderOrder={-1000}>
      <sphereGeometry args={[1, 64, 32]} />
      <shaderMaterial uniforms={uniforms} vertexShader={vertexShader} fragmentShader={fragmentShader} side={THREE.BackSide} depthWrite={false} />
    </mesh>
  );
}
