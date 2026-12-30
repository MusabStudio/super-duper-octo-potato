// BodyBuilder — anatomical anime body segments in world rest coordinates (attached to bones by CharacterBuilder).
// Segments: neck, pelvis, torso, arms (sleeved by ClothingBuilder), gloved hands with fingers, legs, boots.
import * as THREE from 'three';
import { loftRings, limbGeometry, ellipsoid, tubeGeometry } from './geom.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);

export function buildBody(mats) {
  const parts = {};
  const add = (bone, geo, mat, outline = 0, name = '') => { (parts[bone] = parts[bone] || []).push({ geo, mat, outline, name }); };

  // ---------------- neck (skin) ----------------
  add('neck', loftRings([
    { y: 1.655, rx: 0.032, rz: 0.034 },
    { y: 1.60, rx: 0.034, rz: 0.036 },
    { y: 1.545, rx: 0.037, rz: 0.039 },
    { y: 1.50, rx: 0.043, rz: 0.044 },
    { y: 1.465, rx: 0.062, rz: 0.056 },
  ], { radial: 14 }), mats.skin, 0.0026, 'neck');

  // ---------------- pelvis (trousers) ----------------
  add('pelvis', loftRings([
    { y: 1.10, rx: 0.140, rz: 0.100, exp: 2.4 },
    { y: 1.03, rx: 0.147, rz: 0.104, exp: 2.4 },
    { y: 0.955, rx: 0.152, rz: 0.104, exp: 2.45 },
    { y: 0.885, rx: 0.140, rz: 0.098, exp: 2.45 },
    { y: 0.855, rx: 0.11, rz: 0.085, exp: 2.3 },
  ], { radial: 18 }), mats.trousers, 0.0028, 'pelvis');

  // ---------------- torso inner (shirt; mostly under coat) ----------------
  add('chest', loftRings([
    { y: 1.535, rx: 0.09, rz: 0.072, exp: 2.3 },
    { y: 1.50, rx: 0.150, rz: 0.090, exp: 2.4 },
    { y: 1.44, rx: 0.175, rz: 0.102, exp: 2.5 },
    { y: 1.33, rx: 0.166, rz: 0.108, exp: 2.5 },
    { y: 1.20, rx: 0.145, rz: 0.098, exp: 2.45 },
    { y: 1.07, rx: 0.132, rz: 0.093, exp: 2.4 },
  ], { radial: 18 }), mats.shirt, 0.0026, 'torso_inner');

  // ---------------- arms + hands ----------------
  for (const s of [-1, 1]) {
    const side = s < 0 ? 'R' : 'L';
    const x = s * 0.172;
    // upper arm (covered later by sleeve; inner arm dark shirt)
    add(`arm${side}_upper`, limbGeometry(0.27 - 0.044 - 0.038, 0.044, 0.038, { flat: 0.93, seg: 10 }).translate(x, 1.45, 0), mats.shirt, 0, 'upperarm');
    // elbow ball
    add(`arm${side}_fore`, ellipsoid(0.039, 0.039, 0.040, 10, 8).translate(x, 1.18, 0), mats.coat, 0, 'elbow');
    // forearm
    add(`arm${side}_fore`, limbGeometry(0.255 - 0.039 - 0.030, 0.039, 0.030, { flat: 0.93, seg: 10 }).translate(x, 1.18, 0), mats.shirt, 0, 'forearm');
    // wrist + gloved hand
    add(`hand${side}`, ellipsoid(0.027, 0.028, 0.032, 10, 8).translate(x, 0.925, 0), mats.gloves, 0, 'wrist');
    add(`hand${side}`, loftRings([
      { y: 0.925, rx: 0.021, rz: 0.032, exp: 2.5, cx: x, cz: 0.004 },
      { y: 0.902, rx: 0.023, rz: 0.037, exp: 2.5, cx: x, cz: 0.004 },
      { y: 0.870, rx: 0.024, rz: 0.038, exp: 2.5, cx: x, cz: 0.004 },
      { y: 0.848, rx: 0.020, rz: 0.034, exp: 2.4, cx: x, cz: 0.004 },
    ], { radial: 12 }), mats.gloves, 0.0030, 'palm');
    // fingers (4) — slightly curled
    const fz = [-0.028, -0.0095, 0.0095, 0.028];
    const flen = [0.060, 0.070, 0.066, 0.054];
    for (let i = 0; i < 4; i++) {
      const p0 = V(x, 0.852, 0.004 + fz[i]);
      const p1 = V(x, 0.852 - flen[i] * 0.5, 0.006 + fz[i] * 1.02);
      const p2 = V(x - s * 0.004, 0.852 - flen[i], 0.016 + fz[i] * 0.96);
      const pts = [p0, p1, p2];
      add(`hand${side}`, tubeGeometry(pts, (u) => 0.0078 * (1 - u * 0.28) + 0.0014, { radial: 6, flatN: 0.9, flatB: 1.05 }), mats.gloves, 0, `finger${i}`);
    }
    // thumb
    add(`hand${side}`, tubeGeometry(
      [V(x - s * 0.012, 0.906, 0.028), V(x - s * 0.026, 0.884, 0.046), V(x - s * 0.034, 0.862, 0.058)],
      (u) => 0.0094 * (1 - u * 0.3) + 0.0014, { radial: 6, flatN: 0.95, flatB: 1.0 }), mats.gloves, 0, 'thumb');
  }
  // silver ring on the right hand (ring finger)
  {
    const ring = new THREE.TorusGeometry(0.0102, 0.0031, 8, 16);
    ring.rotateX(Math.PI / 2);
    ring.translate(-0.172, 0.842, 0.004 - 0.0095);
    add('handR', ring, mats.silver, 0, 'ring');
  }

  // ---------------- legs + boots ----------------
  for (const s of [-1, 1]) {
    const side = s < 0 ? 'R' : 'L';
    const x = s * 0.095;
    // hip ball
    add(`thigh${side}`, ellipsoid(0.080, 0.078, 0.083, 12, 9).translate(x, 0.93, 0), mats.trousers, 0, 'hip');
    // thigh
    add(`thigh${side}`, limbGeometry(0.43 - 0.080 - 0.063, 0.080, 0.063, { flat: 0.94, seg: 12 }).translate(x, 0.93, 0), mats.trousers, 0.0030, 'thigh');
    // knee ball + shin
    add(`shin${side}`, ellipsoid(0.061, 0.060, 0.064, 12, 9).translate(x, 0.50, 0.004), mats.trousers, 0, 'knee');
    add(`shin${side}`, limbGeometry(0.415 - 0.061 - 0.040, 0.061, 0.040, { flat: 0.93, seg: 12 }).translate(x, 0.50, 0), mats.trousers, 0, 'shin');
    // boot shaft + cuff
    add(`shin${side}`, loftRings([
      { y: 0.40, rx: 0.060, rz: 0.064, cx: x, cz: 0.004, exp: 2.3 },
      { y: 0.37, rx: 0.061, rz: 0.065, cx: x, cz: 0.004, exp: 2.3 },
      { y: 0.30, rx: 0.055, rz: 0.060, cx: x, cz: 0.006, exp: 2.3 },
      { y: 0.22, rx: 0.050, rz: 0.057, cx: x, cz: 0.008, exp: 2.3 },
      { y: 0.15, rx: 0.049, rz: 0.057, cx: x, cz: 0.010, exp: 2.3 },
      { y: 0.115, rx: 0.052, rz: 0.062, cx: x, cz: 0.010, exp: 2.4 },
    ], { radial: 14 }), mats.boots, 0.0030, 'boot_shaft');
    add(`shin${side}`, loftRings([
      { y: 0.425, rx: 0.0645, rz: 0.0685, cx: x, cz: 0.004, exp: 2.3 },
      { y: 0.385, rx: 0.064, rz: 0.068, cx: x, cz: 0.004, exp: 2.3 },
    ], { radial: 14 }), mats.lapel, 0.0028, 'boot_cuff');
    // ankle ball + boot foot + sole + heel (foot bone)
    add(`foot${side}`, ellipsoid(0.040, 0.040, 0.046, 10, 8).translate(x, 0.095, 0.008), mats.boots, 0, 'ankle');
    add(`foot${side}`, loftRings([
      { y: 0.155, rx: 0.049, rz: 0.058, cx: x, cz: 0.004, exp: 2.5 },
      { y: 0.115, rx: 0.054, rz: 0.074, cx: x, cz: 0.016, exp: 2.6 },
      { y: 0.075, rx: 0.057, rz: 0.098, cx: x, cz: 0.032, exp: 2.7 },
      { y: 0.042, rx: 0.058, rz: 0.114, cx: x, cz: 0.040, exp: 2.8 },
    ], { radial: 16 }), mats.boots, 0.0030, 'boot_foot');
    add(`foot${side}`, loftRings([
      { y: 0.042, rx: 0.059, rz: 0.119, cx: x, cz: 0.041, exp: 2.8 },
      { y: 0.004, rx: 0.057, rz: 0.114, cx: x, cz: 0.041, exp: 2.8 },
    ], { radial: 16 }), mats.sole, 0, 'sole');
    add(`foot${side}`, loftRings([
      { y: 0.070, rx: 0.050, rz: 0.034, cx: x, cz: -0.040, exp: 2.6 },
      { y: 0.004, rx: 0.048, rz: 0.032, cx: x, cz: -0.040, exp: 2.6 },
    ], { radial: 12 }), mats.sole, 0, 'heel');
  }
  return { parts };
}
