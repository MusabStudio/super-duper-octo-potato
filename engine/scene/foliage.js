// Fractal trees (recursive branching) + alpha-masked leaf cards + wind sway material.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function mergeAll(arr) {
  if (!arr.length) return null;
  return mergeGeometries(arr.map((g) => (g.index ? g.toNonIndexed() : g)), false);
}

/** Recursive tree: cylinder branches + leaf cards at the tips. Returns local-space geometries. */
export function makeTreeParts(seed, { height = 5.6, levels = 4 } = {}) {
  const rnd = mulberry32(seed);
  const wood = [];
  const leaves = [];
  const up = new THREE.Vector3(0, 1, 0);

  const addLeafCard = (p, scale = 1) => {
    const w = (0.95 + rnd() * 0.55) * scale;
    const h = w * (1.0 + rnd() * 0.22);
    const geo = new THREE.PlaneGeometry(w, h);
    geo.translate(0, h * 0.42, 0);
    const e = new THREE.Euler(-0.32 + (rnd() - 0.5) * 0.7, rnd() * Math.PI * 2, (rnd() - 0.5) * 0.7);
    const m = new THREE.Matrix4().compose(p, new THREE.Quaternion().setFromEuler(e), new THREE.Vector3(1, 1, 1));
    geo.applyMatrix4(m);
    leaves.push(geo);
  };

  const branch = (start, dir, len, rad, depth) => {
    const g = new THREE.CylinderGeometry(rad * 0.7, rad, len, 6, 1);
    g.translate(0, len / 2, 0);
    const q = new THREE.Quaternion().setFromUnitVectors(up, dir);
    g.applyMatrix4(new THREE.Matrix4().compose(start, q, new THREE.Vector3(1, 1, 1)));
    wood.push(g);
    const tip = start.clone().addScaledVector(dir, len);
    if (depth <= 0 || len < 0.6) {
      const n = 2 + Math.floor(rnd() * 2);
      for (let i = 0; i < n; i++) {
        const p = tip.clone().add(new THREE.Vector3((rnd() - 0.5) * 0.6, (rnd() - 0.35) * 0.5, (rnd() - 0.5) * 0.6));
        addLeafCard(p, 0.92 + rnd() * 0.3);
      }
      return;
    }
    const kids = depth >= 3 ? 2 + (rnd() > 0.35 ? 1 : 0) : 2;
    for (let i = 0; i < kids; i++) {
      const spread = (0.42 + rnd() * 0.34) * (i === 2 ? (rnd() - 0.5) * 0.8 : i === 0 ? 1 : -1);
      const axis = new THREE.Vector3(rnd() - 0.5, (rnd() - 0.5) * 0.2, rnd() - 0.5).cross(dir);
      if (axis.lengthSq() < 1e-4) axis.set(1, 0, 0);
      axis.normalize();
      const nd = dir.clone().applyAxisAngle(axis, spread).normalize();
      nd.y = Math.max(nd.y, 0.16);
      nd.normalize();
      branch(tip, nd, len * (0.64 + rnd() * 0.12), rad * 0.62, depth - 1);
    }
  };

  branch(new THREE.Vector3(0, 0, 0), up.clone(), height * 0.34, height * 0.052, levels);
  return { wood: mergeAll(wood), leaves: mergeAll(leaves) };
}

/** Bush / fern clump: a few crossed alpha cards around a point. */
export function makeBushCards(seed, { count = 5, width = 1.5, height = 1.2 } = {}) {
  const rnd = mulberry32(seed);
  const geos = [];
  for (let i = 0; i < count; i++) {
    const w = width * (0.72 + rnd() * 0.45);
    const h = height * (0.82 + rnd() * 0.35);
    const g = new THREE.PlaneGeometry(w, h);
    g.translate(0, h * 0.46, 0);
    const ang = (i / count) * Math.PI * 2 + rnd() * 0.6;
    const r = 0.18 + rnd() * 0.28;
    const p = new THREE.Vector3(Math.cos(ang) * r, 0, Math.sin(ang) * r);
    const e = new THREE.Euler((rnd() - 0.5) * 0.22, ang + Math.PI / 2, (rnd() - 0.5) * 0.2);
    g.applyMatrix4(new THREE.Matrix4().compose(p, new THREE.Quaternion().setFromEuler(e), new THREE.Vector3(1, 1, 1)));
    geos.push(g);
  }
  return mergeAll(geos);
}

/**
 * Alpha-masked foliage material with vertex-shader wind sway (pure function of uTime).
 * alphaTest keeps it in the opaque pass (no sorting issues, cheap on Intel UHD).
 */
export function makeLeafMaterial(map, { tint = '#ffffff', wind = 1 } = {}) {
  const mat = new THREE.MeshLambertMaterial({ map, alphaTest: 0.5, side: THREE.DoubleSide, color: tint });
  const uTime = { value: 0 };
  mat.userData.uTime = uTime;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uTime;
    shader.uniforms.uWind = { value: wind };
    shader.vertexShader = 'uniform float uTime;\nuniform float uWind;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      float leafSway = uv.y * uv.y * uWind;
      transformed.x += sin(uTime * 1.6 + position.y * 0.85 + position.x * 0.35) * 0.06 * leafSway;
      transformed.z += cos(uTime * 1.25 + position.y * 0.7 + position.z * 0.4) * 0.05 * leafSway;`
    );
  };
  mat.customProgramCacheKey = () => `leafwind-${wind}`;
  return mat;
}
