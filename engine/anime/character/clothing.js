// ClothingBuilder — long black coat (shell, standing collar, lapels, shirt inset, clasp, sleeves, cuffs),
// belt, chain-bone coat skirt panels, pocket-watch prop. All in world rest coordinates (panels local to pivots).
import * as THREE from 'three';
import { loftRings, limbGeometry, ellipsoid, solidifyGrid, tubeGeometry, mergeGeos } from './geom.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const lerp = (a, b, k) => a + (b - a) * k;

// Coat torso profile, top → bottom (superellipse rings).
const COAT = [
  { y: 1.535, rx: 0.094, rz: 0.074, exp: 2.2 },
  { y: 1.505, rx: 0.140, rz: 0.087, exp: 2.3 },
  { y: 1.465, rx: 0.166, rz: 0.103, exp: 2.4 },
  { y: 1.415, rx: 0.170, rz: 0.111, exp: 2.45 },
  { y: 1.33, rx: 0.158, rz: 0.112, exp: 2.5 },
  { y: 1.22, rx: 0.140, rz: 0.104, exp: 2.5 },
  { y: 1.12, rx: 0.130, rz: 0.098, exp: 2.5 },
  { y: 1.05, rx: 0.135, rz: 0.102, exp: 2.5 },
];
export function coatFrontZ(y) {
  for (let i = 0; i < COAT.length - 1; i++) {
    const a = COAT[i], b = COAT[i + 1];
    if (y <= a.y && y >= b.y) {
      const k = (a.y - y) / (a.y - b.y);
      return lerp(a.rz, b.rz, k);
    }
  }
  return y > COAT[0].y ? COAT[0].rz : COAT[COAT.length - 1].rz;
}

function gridGeo(rows, cols, fn, thickness) {
  const grid = [];
  for (let r = 0; r < rows; r++) {
    const row = [];
    for (let c = 0; c < cols; c++) row.push(fn(r / (rows - 1), c / (cols - 1)));
    grid.push(row);
  }
  return solidifyGrid(grid, thickness);
}

export function buildClothing(mats) {
  const parts = {};
  const add = (bone, geo, mat, outline = 0, name = '', local = false) => { (parts[bone] = parts[bone] || []).push({ geo, mat, outline, name, local }); };
  const addLocal = (bone, geo, mat, outline = 0, name = '') => add(bone, geo, mat, outline, name, true);

  // ---------------- coat shell (chest) ----------------
  add('chest', loftRings(COAT, { radial: 24 }), mats.coat, 0.0032, 'coat_shell');

  // shirt inset (proud strip down the centre front)
  {
    const geo = gridGeo(9, 5, (t, k) => {
      const y = lerp(1.522, 1.035, t);
      const hw = lerp(0.042, 0.013, Math.pow(t, 0.85));
      return V((k - 0.5) * 2 * hw, y, coatFrontZ(y) + 0.0045 + 0.003 * Math.sin(Math.PI * t));
    }, 0.004);
    add('chest', geo, mats.shirt, 0, 'shirt_inset');
  }
  // lapels (V-shaped, lighter trim)
  for (const s of [-1, 1]) {
    const geo = gridGeo(9, 4, (t, k) => {
      const y = lerp(1.535, 1.17, t);
      const xin = s * lerp(0.040, 0.014, Math.pow(t, 0.9));
      const xout = s * (lerp(0.074, 0.060, t) + Math.sin(Math.PI * t) * 0.048);
      return V(lerp(xin, xout, k), y, coatFrontZ(y) + 0.011 + 0.005 * Math.sin(Math.PI * t) + 0.003 * k);
    }, 0.005);
    add('chest', geo, mats.lapel, 0.0026, `lapel_${s}`);
  }
  // standing collar (open at the front, wraps around the neck)
  {
    const geo = gridGeo(6, 15, (t, k) => {
      const a = (62 + k * 236) * Math.PI / 180;
      const y = 1.468 + t * 0.10;
      const r = lerp(0.060, 0.066, t) + 0.007 * Math.sin(Math.PI * t);
      return V(Math.sin(a) * r, y + 0.008 * Math.sin(Math.PI * k) * Math.sin(Math.PI * k), Math.cos(a) * r * 0.9 - 0.006);
    }, 0.007);
    add('chest', geo, mats.coatDouble, 0.0028, 'collar');
  }
  // silver clasp (bar + diamond)
  {
    const bar = new THREE.BoxGeometry(0.108, 0.011, 0.011).translate(0, 1.335, coatFrontZ(1.335) + 0.016);
    const dia = new THREE.OctahedronGeometry(0.019, 0).scale(1.5, 1.05, 0.5).translate(0, 1.335, coatFrontZ(1.335) + 0.019);
    add('chest', mergeGeos([bar, dia]), mats.silver, 0, 'clasp');
  }

  // ---------------- belt (pelvis) ----------------
  add('pelvis', loftRings([
    { y: 1.102, rx: 0.143, rz: 0.103, exp: 2.45 },
    { y: 1.058, rx: 0.149, rz: 0.107, exp: 2.45 },
  ], { radial: 20 }), mats.belt, 0, 'belt');
  add('pelvis', new THREE.BoxGeometry(0.026, 0.022, 0.012).translate(0, 1.08, 0.108), mats.lapel, 0, 'buckle');

  // ---------------- sleeves (+ shoulder caps, cuffs) ----------------
  for (const s of [-1, 1]) {
    const side = s < 0 ? 'R' : 'L';
    const x = s * 0.172;
    add(`arm${side}_upper`, limbGeometry(0.27 - 0.050 - 0.042, 0.050, 0.042, { flat: 0.95, seg: 10 }).translate(x, 1.45, 0), mats.coat, 0.0030, 'sleeve_upper');
    add(`arm${side}_fore`, limbGeometry(0.255 - 0.042 - 0.036, 0.042, 0.036, { flat: 0.95, seg: 10 }).translate(x, 1.18, 0), mats.coat, 0.0028, 'sleeve_fore');
    add(`arm${side}_fore`, loftRings([
      { y: 1.00, rx: 0.038, rz: 0.038, cx: x, cz: 0, exp: 2.0 },
      { y: 0.972, rx: 0.042, rz: 0.042, cx: x, cz: 0, exp: 2.0 },
      { y: 0.945, rx: 0.046, rz: 0.046, cx: x, cz: 0, exp: 2.0 },
      { y: 0.932, rx: 0.042, rz: 0.042, cx: x, cz: 0, exp: 2.0 },
    ], { radial: 14 }), mats.lapel, 0.0026, 'cuff');
  }

  // ---------------- coat skirt panels (chain bones; local to their pivots) ----------------
  // back upper (coatBack1 pivot at [0, 0.99, -0.10])
  addLocal('coatBack1', gridGeo(10, 7, (t, k) => {
    const w = lerp(0.30, 0.37, Math.pow(t, 0.9));
    const e = (k * 2 - 1) ** 2;
    return V((k - 0.5) * w, -t * 0.31, -0.03 - 0.02 * t + 0.085 * e * (0.45 + 0.55 * t) + 0.012 * Math.sin(Math.PI * t) * e);
  }, 0.009), mats.coatDouble, 0.0034, 'skirt_back_upper');
  // back lower (coatBack2 local origin = its top centre; parent at [0,-0.31,-0.025])
  addLocal('coatBack2', gridGeo(10, 7, (t, k) => {
    const w = lerp(0.37, 0.43, Math.pow(t, 0.9));
    const e = (k * 2 - 1) ** 2;
    return V((k - 0.5) * w, -t * 0.33, -0.025 - 0.02 * t + 0.10 * e * (0.5 + 0.5 * t) - 0.008 * Math.sin(Math.PI * t) * e);
  }, 0.009), mats.coatDouble, 0.0034, 'skirt_back_lower');
  // side panels
  for (const s of [-1, 1]) {
    const bone = s > 0 ? 'coatL' : 'coatR';
    addLocal(bone, gridGeo(11, 6, (t, k) => {
      const w = lerp(0.15, 0.21, t);
      const e = (k * 2 - 1) ** 2;
      return V(s * (0.004 + 0.03 * Math.pow(t, 1.4) - 0.03 * e * (0.4 + 0.6 * t) + 0.008 * Math.sin(Math.PI * t)),
        -t * 0.53, (k - 0.5) * w - 0.028 + 0.012 * t);
    }, 0.009), mats.coatDouble, 0.0034, `skirt_side_${s}`);
  }
  // front panels
  for (const s of [-1, 1]) {
    const bone = s > 0 ? 'coatFL' : 'coatFR';
    addLocal(bone, gridGeo(10, 6, (t, k) => {
      const w = lerp(0.088, 0.132, t);
      const e = (k * 2 - 1) ** 2;
      return V((k - 0.5) * w + s * 0.02 * Math.pow(t, 1.3), -t * 0.50, 0.004 + 0.024 * Math.pow(t, 1.5) - 0.035 * e * (0.4 + 0.6 * t) + 0.012 * Math.sin(Math.PI * t) * e);
    }, 0.009), mats.coatDouble, 0.0034, `skirt_front_${s}`);
  }

  return { parts };
}

/** Pocket watch prop (local to the left hand bone origin; shown only during the 'watch' clip). */
export function buildWatch(mats) {
  const g = new THREE.Group();
  g.name = 'pocket_watch';
  g.position.set(0.0, -0.062, 0.088);
  g.rotation.set(-1.05, 0.12, 0);
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.010, 20), mats.silver);
  body.rotation.x = Math.PI / 2;
  g.add(body);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.024, 0.0035, 8, 20), mats.silver);
  g.add(rim);
  const dial = new THREE.Mesh(new THREE.CircleGeometry(0.019, 20), mats.watchDial);
  dial.position.z = 0.0068;
  g.add(dial);
  // tiny hands
  const hMat = new THREE.MeshBasicMaterial({ color: '#1d170f' });
  const h1 = new THREE.Mesh(new THREE.BoxGeometry(0.0024, 0.012, 0.0008), hMat); h1.position.set(0.002, 0.004, 0.0074); h1.rotation.z = -0.6; g.add(h1);
  const h2 = new THREE.Mesh(new THREE.BoxGeometry(0.002, 0.016, 0.0008), hMat); h2.position.set(-0.003, 0.006, 0.0074); h2.rotation.z = 0.5; g.add(h2);
  // crown
  const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.012, 10), mats.silver);
  crown.position.set(0, 0.03, 0); g.add(crown);
  // chain arcing back to the wrist cuff
  const chain = new THREE.Mesh(tubeGeometry([V(0, 0.03, -0.003), V(0.008, 0.06, -0.014), V(0.022, 0.085, -0.012), V(0.034, 0.105, 0.0)], 0.0032, { radial: 5 }), mats.silver);
  g.add(chain);
  g.userData.noOutline = true;
  return g;
}
