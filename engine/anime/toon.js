// Project Zero 3.0 — anime cel-shading foundation.
// Toon material factory (MeshToonMaterial + gradient ramp + injected rim/spec via onBeforeCompile),
// inverted-hull outline material, and shared lighting uniforms.
import * as THREE from 'three';

// Shared uniforms: update SHARED.uKeyDir.value when the scene key light moves.
export const SHARED = {
  uKeyDir: { value: new THREE.Vector3(0.45, 0.75, 0.55).normalize() },
};

const rampCache = new Map();
/** Builds a nearest-filtered gradient ramp DataTexture from 0..1 luminance steps. */
export function makeRamp(steps) {
  const key = steps.map((s) => s.toFixed(2)).join(',');
  if (rampCache.has(key)) return rampCache.get(key);
  const n = steps.length;
  const data = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) {
    const v = Math.round(Math.max(0, Math.min(1, steps[i])) * 255);
    data[i * 4] = v; data[i * 4 + 1] = v; data[i * 4 + 2] = v; data[i * 4 + 3] = 255;
  }
  const tex = new THREE.DataTexture(data, n, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  rampCache.set(key, tex);
  return tex;
}

export const RAMPS = {
  skin: () => makeRamp([0.58, 0.82, 1.0, 1.0]),
  hard: () => makeRamp([0.34, 0.68, 1.0, 1.0]),
  soft: () => makeRamp([0.46, 0.74, 0.92, 1.0]),
  hair: () => makeRamp([0.42, 0.7, 0.9, 1.0]),
  cloth: () => makeRamp([0.36, 0.66, 0.94, 1.0]),
  metal: () => makeRamp([0.3, 0.58, 0.86, 1.0]),
};

/**
 * Anime toon material.
 * @param {object} o
 * @param {number|string} o.color
 * @param {THREE.Texture} [o.map]
 * @param {string} [o.ramp] 'skin'|'hard'|'soft'|'hair'|'cloth'|'metal'
 * @param {number} [o.rim] rim colour hex (default tinted)
 * @param {number} [o.rimStrength]
 * @param {number} [o.rimPower]
 * @param {number} [o.spec] spec colour hex
 * @param {number} [o.specStrength] 0 disables the glint
 * @param {number} [o.specPower]
 * @param {number} [o.specCut] 0..1 threshold for hard anime glints
 */
export function animeMaterial(o = {}) {
  const rampFn = RAMPS[o.ramp || 'soft'] || RAMPS.soft;
  const mat = new THREE.MeshToonMaterial({
    color: o.color ?? '#ffffff',
    gradientMap: rampFn(),
    map: o.map || null,
    side: o.side ?? THREE.FrontSide,
    transparent: !!o.transparent,
    opacity: o.opacity ?? 1,
    emissive: o.emissive ?? '#000000',
    emissiveIntensity: o.emissiveIntensity ?? 1,
    alphaTest: o.alphaTest ?? 0,
  });
  const rimColor = new THREE.Color(o.rim ?? 0x7fa2ff);
  const specColor = new THREE.Color(o.spec ?? 0xffffff);
  const rimStrength = o.rimStrength ?? 0.28;
  const rimPower = o.rimPower ?? 3.2;
  const specStrength = o.specStrength ?? 0.0;
  const specPower = o.specPower ?? 36.0;
  const specCut = o.specCut ?? 0.35;
  mat.userData.anime = { rimColor, rimStrength, rimPower, specColor, specStrength, specPower, specCut };
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uKeyDir = SHARED.uKeyDir;
    shader.uniforms.uRimColor = { value: rimColor };
    shader.uniforms.uRimStrength = { value: rimStrength };
    shader.uniforms.uRimPower = { value: rimPower };
    shader.uniforms.uSpecColor = { value: specColor };
    shader.uniforms.uSpecStrength = { value: specStrength };
    shader.uniforms.uSpecPower = { value: specPower };
    shader.uniforms.uSpecCut = { value: specCut };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPzWPos;\nvarying vec3 vPzWNormal;')
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vPzWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vPzWNormal = normalize(mat3(modelMatrix) * objectNormal);`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vPzWPos;
        varying vec3 vPzWNormal;
        uniform vec3 uKeyDir;
        uniform vec3 uRimColor;
        uniform float uRimStrength;
        uniform float uRimPower;
        uniform vec3 uSpecColor;
        uniform float uSpecStrength;
        uniform float uSpecPower;
        uniform float uSpecCut;`
      )
      .replace(
        '#include <opaque_fragment>',
        `{
          vec3 pzV = normalize(cameraPosition - vPzWPos);
          vec3 pzN = normalize(vPzWNormal);
          vec3 pzL = normalize(uKeyDir);
          float pzNdv = clamp(dot(pzN, pzV), 0.0, 1.0);
          float pzFacing = clamp(dot(pzN, pzL) * 0.5 + 0.5, 0.0, 1.0);
          float pzRim = pow(1.0 - pzNdv, uRimPower) * uRimStrength * (0.35 + 0.65 * pzFacing);
          outgoingLight += uRimColor * pzRim;
          if (uSpecStrength > 0.0001) {
            float pzS = pow(max(dot(reflect(-pzL, pzN), pzV), 0.0), uSpecPower);
            pzS = smoothstep(uSpecCut, uSpecCut + 0.05, pzS) * uSpecStrength;
            outgoingLight += uSpecColor * pzS;
          }
        }
        #include <opaque_fragment>`
      );
  };
  mat.customProgramCacheKey = () => `pz-anime-${o.ramp || 'soft'}`;
  return mat;
}

// ---------------------------------------------------------------------------
// Inverted-hull outlines
// ---------------------------------------------------------------------------
const outlineCache = new Map();
/** Outline material: back-face expanded shell, thickness in view-fraction units (~screen-height %). */
export function outlineMaterial({ color = '#06070d', thickness = 0.004 } = {}) {
  const key = `${color}|${thickness}`;
  if (outlineCache.has(key)) return outlineCache.get(key);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: true,
    uniforms: { uColor: { value: new THREE.Color(color) }, uThickness: { value: thickness } },
    vertexShader: /* glsl */ `
      uniform float uThickness;
      void main() {
        vec3 n = normalize(normalMatrix * normal);
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        float dist = max(0.05, -mv.z);
        mv.xyz += n * uThickness * dist;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      void main() { gl_FragColor = vec4(uColor, 1.0); }
    `,
  });
  outlineCache.set(key, mat);
  return mat;
}

/** Adds an inverted-hull outline as a child of `mesh` (shares geometry, follows every transform). */
export function addOutline(mesh, { thickness = 0.0038, color = '#06070d' } = {}) {
  const o = new THREE.Mesh(mesh.geometry, outlineMaterial({ color, thickness }));
  o.castShadow = false;
  o.receiveShadow = false;
  o.frustumCulled = mesh.frustumCulled;
  o.name = `${mesh.name || 'mesh'}_outline`;
  mesh.add(o);
  return o;
}

/** Update the shared anime key light direction (world space, pointing TOWARDS the light). */
export function setAnimeKeyLight(x, y, z) {
  SHARED.uKeyDir.value.set(x, y, z).normalize();
}
