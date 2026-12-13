// Death effects for hazard kills (issue #20), driven from Player.jsx:
//   shatter(root, center, up) - the ball's skin breaks into its triangles,
//     which fly out, tumble, fall and shrink (GPU: one vertex shader).
//   blood(center, up, power)  - stretched droplets under gravity and drag,
//     a dark mist, and splats where droplets land on a block (until clear()).
//   clear()                   - remove everything (on respawn).
// Everything lives in world space at the scene root.
import { forwardRef, useImperativeHandle, useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import { fxSettings } from "./fxSettings.js";

const DROPS = 400; // pools; Leva picks how many are used
const SPLATS = 400;
const MIST = 80;
const GRAVITY = 14;
const MIST_LIFE = 0.9;
const BLOOD = "#5e0606";
const rand = (a, b) => a + Math.random() * (b - a);

// Irregular splat: a blob with a few satellite drops, white on transparent
const splatTexture = (() => {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d");
  g.fillStyle = "#fff";
  const blob = (x, y, r) => {
    g.beginPath();
    for (let i = 0; i <= 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      const rr = r * (0.75 + 0.35 * Math.sin(a * 3 + r) * Math.cos(a * 5));
      g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    }
    g.fill();
  };
  blob(64, 64, 30);
  for (let i = 0; i < 9; i++) {
    const a = Math.random() * Math.PI * 2;
    const d = 34 + Math.random() * 22;
    blob(64 + Math.cos(a) * d, 64 + Math.sin(a) * d, 3 + Math.random() * 6);
  }
  const t = new THREE.CanvasTexture(c);
  return t;
})();

const softTexture = (() => {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d");
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, "rgba(255,255,255,1)");
  grad.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
})();

// Shatter shader: each triangle moves out from the ball's centre, spins about
// its own centroid, falls along -up and shrinks away near the end.
const SHATTER_VERTEX = /* glsl */ `
  vec3 shRot(vec3 v, vec3 a, float ang) {
    return v * cos(ang) + cross(a, v) * sin(ang) + a * dot(a, v) * (1.0 - cos(ang));
  }
`;
const shatterMaterial = (source, uniforms) => {
  const m = source.clone();
  m.transparent = true;
  m.side = THREE.DoubleSide;
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform float uT; uniform vec3 uOrigin; uniform vec3 uUp;
        uniform float uSpeed; uniform float uSpin; uniform float uLife;
        attribute vec3 aCenter; attribute float aRand;
        ${SHATTER_VERTEX}`
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        {
          float t = uT;
          vec3 dir = normalize(aCenter - uOrigin + uUp * 0.25);
          float speed = (2.5 + aRand * 5.5) * uSpeed;
          vec3 axis = normalize(vec3(aRand - 0.5, 0.7, 0.9 - aRand));
          float shrink = 1.0 - smoothstep(uLife * 0.5, uLife, t);
          vec3 local = shRot(transformed - aCenter, axis, t * (5.0 + aRand * 16.0) * uSpin) * shrink;
          transformed = aCenter + local
            + dir * speed * (1.0 - exp(-2.2 * t)) / 2.2
            + uUp * (3.0 * t - ${(GRAVITY * 0.5).toFixed(1)} * t * t);
        }`
      );
  };
  m.customProgramCacheKey = () => "ball-shatter";
  return m;
};

const DeathFX = forwardRef(function DeathFX({ hasBlock }, ref) {
  const root = useRef();
  const drops = useRef();
  const splats = useRef();
  const mist = useRef();
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const state = useMemo(
    () => ({
      drops: Array.from({ length: DROPS }, () => ({ p: new THREE.Vector3(), v: new THREE.Vector3(), size: 0, live: false, age: 0 })),
      splatNext: 0,
      up: new THREE.Vector3(0, 1, 0),
      floor: 0, // height of the floor plane along `up`
      shatter: null, // { group, uniforms, t }
      mist: Array.from({ length: MIST }, () => ({ p: new THREE.Vector3(), v: new THREE.Vector3(), age: MIST_LIFE, size: 0 })),
    }),
    []
  );
  const dropMaterial = useMemo(() => new THREE.MeshStandardMaterial({ color: BLOOD, roughness: 0.18, metalness: 0.05 }), []);
  const splatMaterial = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: "#4a0404",
        map: splatTexture,
        transparent: true,
        alphaTest: 0.3,
        roughness: 0.15,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      }),
    []
  );
  const mistMaterial = useMemo(
    () =>
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: { uMap: { value: softTexture }, uColor: { value: new THREE.Color("#5a0505") } },
        vertexShader: /* glsl */ `
          attribute float aSize; attribute float aAlpha; varying float vAlpha;
          void main() {
            vAlpha = aAlpha;
            vec4 mv = modelViewMatrix * vec4(position, 1.0);
            gl_PointSize = aSize * (420.0 / -mv.z);
            gl_Position = projectionMatrix * mv;
          }`,
        fragmentShader: /* glsl */ `
          uniform sampler2D uMap; uniform vec3 uColor; varying float vAlpha;
          void main() {
            float a = texture2D(uMap, gl_PointCoord).a * vAlpha;
            if (a < 0.01) discard;
            gl_FragColor = vec4(uColor, a);
          }`,
      }),
    []
  );
  const mistGeometry = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(MIST * 3), 3));
    g.setAttribute("aSize", new THREE.BufferAttribute(new Float32Array(MIST), 1));
    g.setAttribute("aAlpha", new THREE.BufferAttribute(new Float32Array(MIST), 1));
    return g;
  }, []);
  const hide = (mesh, count) => {
    dummy.position.set(0, -9999, 0);
    dummy.scale.setScalar(0);
    dummy.updateMatrix();
    for (let i = 0; i < count; i++) mesh.setMatrixAt(i, dummy.matrix);
    mesh.instanceMatrix.needsUpdate = true;
  };

  const clearShatter = () => {
    const s = state.shatter;
    if (!s) return;
    s.group.traverse((o) => {
      if (o.isMesh) {
        o.geometry.dispose();
        o.material.dispose();
      }
    });
    root.current.remove(s.group);
    state.shatter = null;
  };

  useImperativeHandle(ref, () => ({
    blood(center, up, power = 1) {
      state.up.copy(up);
      state.floor = center.dot(up) - 0.5; // the top of the block the ball was on
      const B = fxSettings.blood;
      // colour: droplets as picked, splats a touch darker (dried), mist the same
      dropMaterial.color.set(B.color);
      splatMaterial.color.set(B.color).multiplyScalar(0.78);
      mistMaterial.uniforms.uColor.value.set(B.color).convertLinearToSRGB();
      const n = Math.min(DROPS, Math.round(B.amount * Math.min(1.5, 0.35 + 0.65 * power)));
      let made = 0;
      for (const d of state.drops) {
        if (made >= n) break;
        if (d.live) continue;
        made++;
        d.live = true;
        d.age = 0;
        d.size = rand(0.006, 0.02) * (0.8 + power * 0.4) * B.size;
        // a random direction biased up and out
        const dir = new THREE.Vector3(rand(-1, 1), rand(-1, 1), rand(-1, 1)).normalize();
        dir.addScaledVector(up, 0.9).normalize();
        d.p.copy(center).addScaledVector(dir, 0.35).addScaledVector(up, -0.25);
        d.v.copy(dir).multiplyScalar(rand(1.5, 4.5) * (0.7 + power * 0.8) * B.speed);
        d.splat = B.splatSize;
      }
      state.mist.forEach((m, i) => {
        m.age = i < B.mist ? rand(-0.05, 0) : MIST_LIFE;
        m.size = rand(0.25, 0.55) * (0.7 + power * 0.6) * B.mistSize;
        m.p.copy(center).addScaledVector(up, -0.1);
        m.v.set(rand(-1, 1), rand(-1, 1), rand(-1, 1)).normalize().addScaledVector(up, 0.6).multiplyScalar(rand(0.6, 1.8) * (0.6 + power * 0.6));
      });
    },
    shatter(skinRoot, center, up) {
      clearShatter();
      skinRoot.updateWorldMatrix(true, true);
      const X = fxSettings.shatter;
      const uniforms = {
        uT: { value: 0 }, uOrigin: { value: center.clone() }, uUp: { value: up.clone() },
        uSpeed: { value: X.speed }, uSpin: { value: X.spin }, uLife: { value: X.life },
      };
      const group = new THREE.Group();
      skinRoot.traverse((o) => {
        if (!o.isMesh) return;
        const g = (o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone()).applyMatrix4(o.matrixWorld);
        const pos = g.attributes.position;
        const cen = new Float32Array(pos.count * 3);
        const rnd = new Float32Array(pos.count);
        for (let i = 0; i + 2 < pos.count; i += 3) {
          const cx = (pos.getX(i) + pos.getX(i + 1) + pos.getX(i + 2)) / 3;
          const cy = (pos.getY(i) + pos.getY(i + 1) + pos.getY(i + 2)) / 3;
          const cz = (pos.getZ(i) + pos.getZ(i + 1) + pos.getZ(i + 2)) / 3;
          const r = Math.random();
          for (let k = 0; k < 3; k++) {
            cen.set([cx, cy, cz], (i + k) * 3);
            rnd[i + k] = r;
          }
        }
        g.setAttribute("aCenter", new THREE.BufferAttribute(cen, 3));
        g.setAttribute("aRand", new THREE.BufferAttribute(rnd, 1));
        const src = Array.isArray(o.material) ? o.material[0] : o.material;
        const mesh = new THREE.Mesh(g, shatterMaterial(src, uniforms));
        mesh.frustumCulled = false;
        mesh.castShadow = true;
        group.add(mesh);
      });
      root.current.add(group);
      state.shatter = { group, uniforms, t: 0, life: X.life };
    },
    clear() {
      clearShatter();
      state.drops.forEach((d) => (d.live = false));
      state.mist.forEach((m) => (m.age = MIST_LIFE));
      if (splats.current) hide(splats.current, SPLATS);
      if (drops.current) hide(drops.current, DROPS);
    },
  }));

  const _cell = useMemo(() => new THREE.Vector3(), []);
  const _q = useMemo(() => new THREE.Quaternion(), []);
  const _z = useMemo(() => new THREE.Vector3(0, 0, 1), []);
  const _flat = useMemo(() => new THREE.Vector3(), []);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 1 / 30);
    const up = state.up;

    // shatter
    const s = state.shatter;
    if (s) {
      s.t += dt;
      s.uniforms.uT.value = s.t;
      if (s.t > s.life) clearShatter();
    }

    // droplets
    const dm = drops.current;
    if (dm) {
      state.drops.forEach((d, i) => {
        if (!d.live) {
          dummy.position.set(0, -9999, 0);
          dummy.scale.setScalar(0);
        } else {
          d.age += dt;
          d.v.addScaledVector(up, -GRAVITY * dt).multiplyScalar(1 - 0.9 * dt);
          d.p.addScaledVector(d.v, dt);
          const h = d.p.dot(up) - state.floor;
          if (h <= 0) {
            // landed: on a block? leave a splat, stretched along the travel
            _cell.copy(d.p).addScaledVector(up, -h - 0.5).round();
            if (hasBlock(_cell)) {
              d.live = false;
              const sm = splats.current;
              const k = state.splatNext++ % SPLATS;
              dummy.position.copy(d.p).addScaledVector(up, -h + 0.004);
              _q.setFromUnitVectors(_z, up);
              dummy.quaternion.copy(_q);
              _flat.copy(d.v).addScaledVector(up, -d.v.dot(up));
              const angle = Math.random() * Math.PI * 2;
              dummy.rotateZ(angle);
              const stretch = 1 + Math.min(2.5, _flat.length() * 0.35);
              const sz = d.size * rand(3.5, 6) * (d.splat ?? 1);
              dummy.scale.set(sz * stretch, sz, 1);
              dummy.updateMatrix();
              sm.setMatrixAt(k, dummy.matrix);
              sm.instanceMatrix.needsUpdate = true;
            }
          }
          if (d.age > 3) d.live = false;
          dummy.position.copy(d.p);
          dummy.lookAt(_flat.copy(d.p).add(d.v));
          const sp = d.v.length();
          dummy.scale.set(d.size, d.size, d.size * (1 + Math.min(3, sp * 0.25)));
        }
        dummy.updateMatrix();
        dm.setMatrixAt(i, dummy.matrix);
      });
      dm.instanceMatrix.needsUpdate = true;
    }

    // mist
    if (mist.current) {
      const pos = mistGeometry.attributes.position;
      const size = mistGeometry.attributes.aSize;
      const alpha = mistGeometry.attributes.aAlpha;
      state.mist.forEach((m, i) => {
        m.age += dt;
        const live = m.age >= 0 && m.age < MIST_LIFE;
        const k = Math.max(0, m.age) / MIST_LIFE;
        if (live) {
          m.v.multiplyScalar(1 - 2.5 * dt).addScaledVector(up, -0.6 * dt);
          m.p.addScaledVector(m.v, dt);
        }
        pos.setXYZ(i, m.p.x, m.p.y, m.p.z);
        size.setX(i, live ? m.size * (0.5 + 1.2 * k) : 0);
        alpha.setX(i, live ? 0.55 * (1 - k) * Math.min(1, m.age * 20) : 0);
      });
      pos.needsUpdate = size.needsUpdate = alpha.needsUpdate = true;
    }
  });

  return (
    <group ref={root}>
      <instancedMesh ref={drops} args={[null, null, DROPS]} material={dropMaterial} frustumCulled={false} castShadow>
        <sphereGeometry args={[1, 8, 6]} />
      </instancedMesh>
      <instancedMesh ref={splats} args={[null, null, SPLATS]} material={splatMaterial} frustumCulled={false} receiveShadow
        onUpdate={(m) => hide(m, SPLATS)}>
        <planeGeometry args={[1, 1]} />
      </instancedMesh>
      <points ref={mist} geometry={mistGeometry} material={mistMaterial} frustumCulled={false} />
    </group>
  );
});

export default DeathFX;
