import * as THREE from "three";
import { forwardRef, useImperativeHandle, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";

// The tunnel the ball rides between two warp blocks: a tube along a curve,
// drawn from the inside (BackSide) and see-through so the ball shows through
// it. Normal blending: additive washes out against the bright sky. Rings
// scroll along it, a spiral twists around it and the part near the ball is
// brightest. Player drives it with show / set / hide.
const RADIUS = 0.72;

const material = new THREE.ShaderMaterial({
  side: THREE.BackSide,
  transparent: true,
  depthWrite: false,
  uniforms: {
    uTime: { value: 0 },
    uOpacity: { value: 0 },
    uBall: { value: 0 }, // where the ball is along the tube, 0..1
    uLength: { value: 1 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform float uTime, uOpacity, uBall, uLength;
    varying vec2 vUv;
    void main() {
      float along = vUv.x * uLength;           // world units along the tube
      float around = vUv.y;
      float rings = pow(1.0 - abs(fract(along * 1.4 - uTime * 2.5) - 0.5) * 2.0, 10.0);
      float spiral = pow(1.0 - abs(fract(around * 6.0 + along * 0.35 - uTime * 0.8) - 0.5) * 2.0, 6.0);
      float near = exp(-abs(vUv.x - uBall) * uLength * 0.7);
      float ends = smoothstep(0.0, 0.06, vUv.x) * smoothstep(1.0, 0.94, vUv.x);
      vec3 deep = mix(vec3(0.03, 0.02, 0.18), vec3(0.16, 0.03, 0.3), 0.5 + 0.5 * sin(along * 0.6 - uTime));
      vec3 col = deep;
      col = mix(col, vec3(0.35, 0.3, 1.0), spiral * 0.7);
      col = mix(col, vec3(0.4, 0.95, 1.0), rings);
      col += vec3(0.5, 0.8, 1.0) * near * 0.35;
      float alpha = clamp(0.45 + rings * 0.5 + spiral * 0.25, 0.0, 1.0) * ends * uOpacity;
      gl_FragColor = vec4(col, alpha);
    }
  `,
});

const WarpTunnel = forwardRef(function WarpTunnel(_, ref) {
  const mesh = useRef();
  const empty = useMemo(() => new THREE.BufferGeometry(), []);

  useImperativeHandle(ref, () => ({
    // a new tube along the curve; returns it so the caller can sample points
    show(curve) {
      const m = mesh.current;
      if (m.geometry !== empty) m.geometry.dispose();
      const length = curve.getLength();
      m.geometry = new THREE.TubeGeometry(curve, Math.ceil(length * 12), RADIUS, 24, false);
      material.uniforms.uLength.value = length;
      material.uniforms.uBall.value = 0;
      m.visible = true;
    },
    set(ball, opacity) {
      material.uniforms.uBall.value = ball;
      material.uniforms.uOpacity.value = opacity;
    },
    hide() {
      material.uniforms.uOpacity.value = 0;
      mesh.current.visible = false;
    },
  }));

  useFrame((_, dt) => {
    if (mesh.current?.visible) material.uniforms.uTime.value += dt;
  });

  return <mesh ref={mesh} geometry={empty} material={material} visible={false} frustumCulled={false} renderOrder={2} />;
});

export default WarpTunnel;
