// Project Zero 4.0 — optional CharacterBuilder accessories (cape, scarf, pauldrons, horns).
// Kept in the anime character layer so every preset and every generated character reuses the same builder.
import * as THREE from 'three';
import { animeMaterial } from '../toon.js';
import { loftRings, tubeGeometry, solidifyGrid, mergeGeos } from './geom.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const lerp = (a, b, k) => a + (b - a) * k;

function grid(rows, cols, fn, thickness) {
  const g = [];
  for (let r = 0; r < rows; r++) {
    const row = [];
    for (let c = 0; c < cols; c++) row.push(fn(r / (rows - 1), c / (cols - 1)));
    g.push(row);
  }
  return solidifyGrid(g, thickness);
}

function ringMaterial(color, rim = 0x7c98ff, strength = 0.36) {
  return animeMaterial({ color, ramp: 'cloth', rim, rimStrength: strength, rimPower: 2.7, side: THREE.DoubleSide });
}

/** Returns { parts } compatible with CharacterBuilder.attachParts (world rest coordinates). */
export function buildExtras(mats, def = {}) {
  const parts = {};
  const outfit = def.outfit || {};
  const add = (bone, geo, mat, outline = 0) => { (parts[bone] = parts[bone] || []).push({ geo, mat, outline }); };

  // ---- cape (hangs from the shoulders behind the coat) ----
  if (outfit.cape) {
    const capeMat = ringMaterial(outfit.cape, 0x6f88e0, 0.3);
    const geo = grid(12, 9, (t, k) => {
      const y = lerp(1.47, 0.34, t);
      const w = lerp(0.34, 0.58, Math.pow(t, 0.8));
      const fold = Math.sin(k * Math.PI * 3.0) * 0.024 * t;
      const z = lerp(-0.105, -0.19, t) - 0.075 * Math.pow(t, 1.4) + fold - 0.05 * Math.pow(k * 2 - 1, 2) * (0.3 + 0.7 * t);
      return V((k - 0.5) * w, y, z);
    }, 0.012);
    add('chest', geo, capeMat, 0.0034);
  }

  // ---- scarf (neck wrap + hanging tail) ----
  if (outfit.scarf) {
    const scarfMat = ringMaterial(outfit.scarf, 0xffb49a, 0.34);
    const wrap = loftRings([
      { y: 1.49, rx: 0.078, rz: 0.072, exp: 2.1 },
      { y: 1.535, rx: 0.086, rz: 0.078, exp: 2.1 },
      { y: 1.565, rx: 0.080, rz: 0.073, exp: 2.1 },
    ], { radial: 18 });
    add('chest', wrap, scarfMat, 0.0028);
    const tail = grid(7, 5, (t, k) => {
      const y = lerp(1.52, 1.14, t);
      const w = lerp(0.105, 0.085, t);
      const z = 0.088 + 0.025 * Math.sin(Math.PI * t * 0.9) + 0.016 * Math.pow(k * 2 - 1, 2);
      return V(0.066 + (k - 0.5) * w + 0.02 * t, y, z);
    }, 0.010);
    add('chest', tail, scarfMat, 0.0026);
  }

  // ---- pauldrons (rounded shoulder plates, gold/trim colour) ----
  if (outfit.pauldrons) {
    const plateMat = animeMaterial({ color: outfit.palette?.lapel || '#b58a4c', ramp: 'metal', rim: 0xffffff, rimStrength: 0.5, spec: 0xffffff, specStrength: 0.55, specPower: 20, specCut: 0.34 });
    for (const s of [-1, 1]) {
      const side = s < 0 ? 'R' : 'L';
      const plate = new THREE.SphereGeometry(0.105, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.58)
        .scale(1.12, 0.82, 1.0)
        .translate(s * 0.178, 1.472, 0.0);
      const spike = new THREE.ConeGeometry(0.032, 0.11, 8).rotateZ(s * -0.4).translate(s * 0.235, 1.54, 0.0);
      add(`arm${side}_upper`, mergeGeos([plate, spike]), plateMat, 0.0030);
    }
  }

  // ---- horns (two swept-back tapered horns on the head bone) ----
  if (outfit.hornColor) {
    const hornMat = animeMaterial({ color: outfit.hornColor, ramp: 'hard', rim: 0x9fd8cc, rimStrength: 0.38, spec: 0xbfffe8, specStrength: 0.25, specPower: 22, specCut: 0.45 });
    const geos = [];
    for (const s of [-1, 1]) {
      const pts = [
        V(s * 0.062, 1.742, 0.010), V(s * 0.082, 1.795, -0.010), V(s * 0.105, 1.848, -0.050),
        V(s * 0.122, 1.892, -0.105), V(s * 0.132, 1.925, -0.160),
      ];
      geos.push(tubeGeometry(pts, (u) => 0.031 * Math.pow(1 - u, 0.72) + 0.0025, { radial: 7 }));
      const sidePts = [V(s * 0.070, 1.752, -0.004), V(s * 0.112, 1.790, -0.026), V(s * 0.150, 1.828, -0.066), V(s * 0.168, 1.862, -0.112)];
      geos.push(tubeGeometry(sidePts, (u) => 0.020 * Math.pow(1 - u, 0.72) + 0.002, { radial: 6 }));
    }
    add('head', mergeGeos(geos), hornMat, 0.0032);
  }

  // ---- crown (open gold band + ring of spikes + front gem, sits on the hair cap) ----
  if (outfit.crown) {
    const gold = animeMaterial({ color: outfit.crownColor || outfit.crown, ramp: 'metal', rim: 0xfff0c0, rimStrength: 0.5, spec: 0xffffff, specStrength: 0.6, specPower: 20, specCut: 0.34, emissive: '#3a2a08', emissiveIntensity: 0.6 });
    const geos = [];
    const band = new THREE.CylinderGeometry(0.086, 0.094, 0.068, 20, 1, true).translate(0, 1.802, -0.006);
    geos.push(band);
    const rim = new THREE.TorusGeometry(0.091, 0.011, 6, 22).rotateX(Math.PI / 2).translate(0, 1.836, -0.006);
    geos.push(rim);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const x = Math.sin(a) * 0.088, z = Math.cos(a) * 0.088 - 0.006;
      const spike = new THREE.ConeGeometry(0.026, i % 2 === 0 ? 0.105 : 0.07, 6).translate(x, 1.838 + (i % 2 === 0 ? 0.05 : 0.033), z);
      geos.push(spike);
    }
    add('head', mergeGeos(geos), gold, 0.0028);
    const gemMat = animeMaterial({ color: outfit.crownGem || '#c23a3a', ramp: 'hard', rim: 0xffd0d0, rimStrength: 0.5, spec: 0xffffff, specStrength: 0.7, specPower: 24, specCut: 0.3, emissive: '#5a1010', emissiveIntensity: 0.8 });
    add('head', new THREE.SphereGeometry(0.016, 10, 8).scale(1, 1.15, 0.6).translate(0, 1.806, 0.09), gemMat, 0.0024);
  }

  // ---- blindfold (cloth band wrapped across the eyes, open cylinder segment facing +z) ----
  if (outfit.blindfold) {
    const bandMat = ringMaterial(outfit.blindfold, 0xfff2d8, 0.22);
    const geo = new THREE.CylinderGeometry(0.0905, 0.0905, 0.052, 22, 1, true, -1.32, 2.64).translate(0, 1.689, -0.006);
    add('head', geo, bandMat, 0.0026);
    // tucked knot tails behind the head
    const tail = grid(5, 3, (t, k) => V(0.02 + (k - 0.5) * 0.05, lerp(1.695, 1.60, t), -0.086 - 0.03 * t + 0.01 * Math.sin(t * 3.2)), 0.008);
    add('head', tail, bandMat, 0.0022);
  }

  // ---- beard (long tapered sheet hanging from the jaw, parented to the head) ----
  if (outfit.beard) {
    const beardMat = ringMaterial(outfit.beard, 0xdfe8ff, 0.26);
    const len = outfit.beardLength || 0.27;
    const geo = grid(10, 7, (t, k) => {
      const y = lerp(1.632, 1.632 - len, t);
      const w = lerp(0.132, 0.030, Math.pow(t, 0.72));
      const z = 0.080 + 0.034 * t + 0.014 * Math.pow(k * 2 - 1, 2) * (1 - 0.5 * t);
      return V((k - 0.5) * w, y, z);
    }, 0.012);
    add('head', geo, beardMat, 0.0026);
    // moustache bar
    const mo = new THREE.BoxGeometry(0.092, 0.018, 0.02).translate(0, 1.652, 0.083);
    add('head', mo, beardMat, 0.0022);
  }

  return { parts };
}
