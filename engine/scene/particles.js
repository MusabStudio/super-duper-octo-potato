// Lightweight GPU particle systems (fireflies, dust motes, mist/spray).
// Motion is a pure function of uTime so every frame renders deterministically.
import * as THREE from 'three';
import { mulberry32 } from './foliage.js';

export function makeParticles({
  kind = 'fireflies',
  count = 64,
  box = { min: [-9, 0.3, -4], max: [9, 5.5, 7] },
  color = [1.9, 2.0, 0.85],
  size = 0.6,
  opacity = 1,
  speed = 1,
  seed = 1,
} = {}) {
  const rnd = mulberry32(seed);
  const pos = new Float32Array(count * 3);
  const aSeed = new Float32Array(count);
  const aSize = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    pos[i * 3] = box.min[0] + rnd() * (box.max[0] - box.min[0]);
    pos[i * 3 + 1] = box.min[1] + rnd() * (box.max[1] - box.min[1]);
    pos[i * 3 + 2] = box.min[2] + rnd() * (box.max[2] - box.min[2]);
    aSeed[i] = rnd();
    aSize[i] = 0.55 + rnd() * 0.9;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(aSeed, 1));
  geo.setAttribute('aSize', new THREE.BufferAttribute(aSize, 1));

  const drifting = kind === 'fireflies' || kind === 'mist';
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uSize: { value: size },
      uColor: { value: new THREE.Color(color[0], color[1], color[2]) },
      uOpacity: { value: opacity },
      uSpeed: { value: speed },
    },
    defines: { KIND: drifting ? 0 : 1 },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uSize;
      uniform float uSpeed;
      attribute float aSeed;
      attribute float aSize;
      varying float vPulse;
      void main() {
        vec3 p = position;
        float s = aSeed * 6.28318;
        float t = uTime * uSpeed;
      #if KIND == 0
        p.x += sin(t * 0.31 + s * 3.0) * 0.9 + sin(t * 0.57 + s) * 0.25;
        p.y += sin(t * 0.47 + s * 2.0) * 0.45;
        p.z += cos(t * 0.27 + s * 1.5) * 0.7;
        vPulse = 0.22 + 0.78 * pow(0.5 + 0.5 * sin(t * 2.1 + s * 5.0), 2.0);
      #else
        p.x += sin(t * 0.12 + s) * 0.9;
        p.y += sin(t * 0.19 + s * 1.7) * 0.55 + t * 0.015;
        p.z += cos(t * 0.15 + s * 2.3) * 0.7;
        vPulse = 0.55 + 0.45 * sin(t * 0.7 + s * 4.0);
      #endif
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = uSize * aSize * 320.0 / max(1.0, -mv.z);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uOpacity;
      varying float vPulse;
      void main() {
        vec2 c = gl_PointCoord - 0.5;
        float a = smoothstep(0.5, 0.02, length(c));
        a *= a;
        gl_FragColor = vec4(uColor * (0.55 + 0.75 * vPulse), a * uOpacity * vPulse);
      }
    `,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  return { points, material: mat };
}
