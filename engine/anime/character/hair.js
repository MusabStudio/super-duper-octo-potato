// HairBuilder — curved, tapered procedural hair clumps (ribbon tubes) grouped into sway bones.
import * as THREE from 'three';
import { animeMaterial, addOutline } from '../toon.js';
import { bez, sampleCurve, tubeGeometry, mergeGeos } from './geom.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);

/** One hair clump: curved tapered ribbon along a cubic bezier. w = width, t = thickness. */
function clumpGeometry(start, c1, c2, end, { w = 0.03, t = 0.010, seg = 9, radial = 6, lift = 0 } = {}) {
  const fn = bez(V(...start), V(...c1), V(...c2), V(...end));
  const pts = sampleCurve((u) => { const p = fn(u); if (lift) p.y += Math.sin(Math.PI * u) * lift; return p; }, seg);
  const rfn = (u) => {
    const taper = Math.pow(1 - u, 0.62);
    return (w * 0.5) * (0.22 + 0.86 * taper) * (1 - 0.12 * u) + 0.0012;
  };
  return tubeGeometry(pts, rfn, { radial, flatN: 1, flatB: Math.max(0.22, t / w) });
}

/** Returns clump descriptors for a hairstyle. All coordinates are head-local (origin = head centre). */
export function hairClumps(style = 'messy', { length = 'short', streakSide = -1 } = {}) {
  // main messy bangs + side sweep (Veyr)
  const L = [];
  const add = (g, col, s, c1, c2, e, w, t) => L.push({ group: g, color: col, start: s, c1, c2, end: e, w, t });

  // bangs (short fringe falling over the brow)
  const bangLen = style === 'spiked' ? 0.55 : 1.0;
  const bp = (e) => [e[0], e[1], e[2]];
  add('bangs', 'main', [-0.021, 0.094, 0.046], [-0.028, 0.086, 0.086], [-0.030, 0.064, 0.096], bp([-0.036, 0.030 + (1 - bangLen) * 0.03, 0.093]), 0.032, 0.011);
  add('bangs', 'main', [0.006, 0.096, 0.048], [0.012, 0.092, 0.090], [0.018, 0.066, 0.098], bp([0.028, 0.034 + (1 - bangLen) * 0.03, 0.093]), 0.034, 0.011);
  add('bangs', 'main', [-0.042, 0.088, 0.040], [-0.052, 0.078, 0.080], [-0.064, 0.052, 0.088], bp([-0.070, 0.018 + (1 - bangLen) * 0.035, 0.080]), 0.030, 0.010);
  add('bangs', 'main', [0.024, 0.092, 0.044], [0.036, 0.082, 0.082], [0.050, 0.056, 0.086], bp([0.060, 0.026 + (1 - bangLen) * 0.035, 0.078]), 0.032, 0.011);
  add('bangs', 'main', [-0.006, 0.082, 0.058], [-0.004, 0.072, 0.090], [0.002, 0.050, 0.096], bp([0.006, 0.034 + (1 - bangLen) * 0.02, 0.092]), 0.024, 0.009);
  add('bangs', 'main', [0.034, 0.084, 0.036], [0.050, 0.074, 0.066], [0.066, 0.050, 0.070], bp([0.078, 0.022 + (1 - bangLen) * 0.03, 0.060]), 0.028, 0.010);
  add('bangs', 'main', [-0.052, 0.080, 0.028], [-0.070, 0.062, 0.058], [-0.082, 0.034, 0.054], bp([-0.086, 0.000, 0.042]), 0.028, 0.010);
  add('bangs', 'main', [0.042, 0.076, 0.022], [0.062, 0.060, 0.050], [0.080, 0.036, 0.042], bp([0.090, -0.004, 0.024]), 0.028, 0.010);

  // white streak clumps (front bang + a side bang on the chosen side)
  const ss = streakSide; // -1 => viewer-left / character's right
  add('bangs', 'streak', [ss * 0.030, 0.096, 0.046], [ss * 0.036, 0.090, 0.086], [ss * 0.040, 0.066, 0.096], bp([ss * 0.045, 0.034 + (1 - bangLen) * 0.03, 0.091]), 0.020, 0.010);
  add('bangs', 'streak', [ss * 0.047, 0.084, 0.034], [ss * 0.060, 0.072, 0.064], [ss * 0.072, 0.048, 0.060], bp([ss * 0.080, 0.014, 0.050]), 0.017, 0.009);

  // side locks (in front of ears, falling along the cheek)
  for (const s of [-1, 1]) {
    add(s < 0 ? 'sideR' : 'sideL', 'main', [s * 0.068, 0.040, 0.012], [s * 0.086, 0.020, 0.030], [s * 0.090, -0.006, 0.032], [s * 0.082, -0.040, 0.034], 0.022, 0.010);
    add(s < 0 ? 'sideR' : 'sideL', 'main', [s * 0.074, 0.034, -0.018], [s * 0.088, 0.012, -0.006], [s * 0.086, -0.012, 0.002], [s * 0.078, -0.036, 0.012], 0.022, 0.010);
  }

  // crown / top volume (swept back & up, spiky silhouette)
  const sp = style === 'spiked' ? 1.35 : 1.0;
  add('back', 'main', [-0.020, 0.104, 0.010], [-0.028, 0.132, 0.010], [-0.040, 0.128, -0.040], [-0.050, 0.086, -0.070], 0.040, 0.013);
  add('back', 'main', [0.010, 0.106, 0.006], [0.006, 0.140, 0.004], [0.012, 0.136, -0.046], [0.024, 0.092, -0.076], 0.044, 0.014);
  add('back', 'main', [0.040, 0.100, 0.000], [0.058, 0.126, -0.008], [0.076, 0.112, -0.044], [0.078, 0.070, -0.066], 0.038, 0.013);
  add('back', 'main', [-0.050, 0.096, -0.002], [-0.068, 0.118, -0.014], [-0.086, 0.100, -0.044], [-0.086, 0.060, -0.060], 0.036, 0.012);
  add('back', 'main', [-0.004, 0.106, -0.014], [-0.006, 0.140, -0.030], [-0.014, 0.128, -0.072], [-0.010, 0.080, -0.096], 0.046, 0.015);
  add('back', 'main', [0.030, 0.100, -0.020], [0.042, 0.128, -0.044], [0.046, 0.108, -0.082], [0.036, 0.062, -0.098], 0.040, 0.014);
  add('back', 'main', [-0.040, 0.096, -0.018], [-0.056, 0.120, -0.044], [-0.062, 0.096, -0.080], [-0.050, 0.052, -0.094], 0.040, 0.014);
  // nape / back of the skull
  for (const x of [-0.054, -0.020, 0.018, 0.052]) {
    add('back', 'main', [x, 0.064, -0.052], [x * 1.12, 0.024, -0.092], [x * 1.1, -0.012, -0.094], [x * 0.95, -0.060, -0.078], 0.040, 0.013);
  }
  // extra length for the 'long' style (locks falling past the shoulders, on the back bone)
  if (length === 'long') {
    for (const x of [-0.05, 0.0, 0.05]) {
      add('back', 'main', [x, 0.02, -0.080], [x * 1.1, -0.10, -0.10], [x * 1.15, -0.24, -0.105], [x * 1.05, -0.36, -0.085], 0.050, 0.014);
    }
  }
  return L.map((c) => ({ ...c, end: V(...c.end).add(V(0, 0, 0)), spiky: sp }));
}

/**
 * Builds the hair. Returns { bones:{bangs, sideL, sideR, back}, cap, mats, groups } — bones are Groups
 * positioned at their pivots (head-local) that the rig attaches under the head bone.
 */
export function buildHair({ style = 'messy', color = '#0d0e14', streak = '#eef0f6', streakSide = -1, length = 'short' } = {}) {
  const mainMat = animeMaterial({ color, ramp: 'hair', rim: 0x6b86e0, rimStrength: 0.38, rimPower: 2.6, spec: 0x9fb8ff, specStrength: 0.5, specPower: 30, specCut: 0.5 });
  const streakMat = animeMaterial({ color: streak, ramp: 'hair', rim: 0x9fb0e8, rimStrength: 0.32, rimPower: 2.6, spec: 0xffffff, specStrength: 0.45, specPower: 28, specCut: 0.5 });
  const capMat = animeMaterial({ color, ramp: 'hair', rim: 0x6078cc, rimStrength: 0.22, rimPower: 3.0 });

  const clumps = hairClumps(style, { length, streakSide });
  const pivots = { bangs: V(0, 0.092, 0.030), sideL: V(0.072, 0.040, 0.0), sideR: V(-0.072, 0.040, 0.0), back: V(0, 0.070, -0.040) };
  const buckets = {};
  for (const c of clumps) {
    const key = `${c.group}|${c.color}`;
    (buckets[key] = buckets[key] || []).push(clumpGeometry(c.start, c.c1, c.c2, c.end, { w: c.w * 1.34, t: c.t * 1.2 }));
  }
  const bones = {};
  for (const name of ['bangs', 'sideL', 'sideR', 'back']) {
    const g = new THREE.Group();
    g.name = `hair_${name}`;
    g.position.copy(pivots[name]);
    for (const col of ['main', 'streak']) {
      const list = buckets[`${name}|${col}`];
      if (!list || !list.length) continue;
      const geo = mergeGeos(list);
      geo.translate(-pivots[name].x, -pivots[name].y, -pivots[name].z);
      const mesh = new THREE.Mesh(geo, col === 'streak' ? streakMat : mainMat);
      mesh.name = `hair_${name}_${col}`;
      mesh.castShadow = true;
      addOutline(mesh, { thickness: 0.0026, color: '#05060c' });
      g.add(mesh);
    }
    bones[name] = g;
  }
  // scalp cap (static under the head bone)
  const capGeo = new THREE.SphereGeometry(1, 20, 14);
  capGeo.scale(0.084, 0.108, 0.088);
  const cap = new THREE.Mesh(capGeo, capMat);
  cap.position.set(0, 0.020, -0.024);
  cap.castShadow = true;

  return { bones, cap, mats: { mainMat, streakMat, capMat }, style, length };
}
