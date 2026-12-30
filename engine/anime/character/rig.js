// Skeleton for the anime character — 30 bones (root/pelvis/spine/chest/neck/head, arms w/ hands, legs w/ feet,
// coat chain, hair sway bones). Segmented rigid rig: each bone carries merged meshes for its body segment.
import * as THREE from 'three';

export const REST = {
  root: [0, 0, 0],
  pelvis: [0, 0.955, 0], spine: [0, 1.06, 0], chest: [0, 1.22, 0], neck: [0, 1.50, 0], head: [0, 1.575, 0.004],
  hairBangs: [0, 1.575 + 0.108 + 0.092, 0.004 + 0.030], hairSideL: [0.072, 1.575 + 0.108 + 0.040, 0.004], hairSideR: [-0.072, 1.575 + 0.108 + 0.040, 0.004],
  hairBack: [0, 1.575 + 0.108 + 0.070, 0.004 - 0.040],
  clavR: [-0.050, 1.43, 0], armR_upper: [-0.172, 1.45, 0], armR_fore: [-0.172, 1.18, 0], handR: [-0.172, 0.925, 0],
  clavL: [0.050, 1.43, 0], armL_upper: [0.172, 1.45, 0], armL_fore: [0.172, 1.18, 0], handL: [0.172, 0.925, 0],
  thighR: [-0.095, 0.93, 0], shinR: [-0.095, 0.50, 0], footR: [-0.095, 0.085, 0],
  thighL: [0.095, 0.93, 0], shinL: [0.095, 0.50, 0], footL: [0.095, 0.085, 0],
  coatBack1: [0, 0.99, -0.10], coatBack2: [0, 0.68, -0.125],
  coatL: [0.138, 0.99, -0.02], coatR: [-0.138, 0.99, -0.02],
  coatFL: [0.072, 0.99, 0.105], coatFR: [-0.072, 0.99, 0.105],
};

export const PARENT = {
  pelvis: 'root', spine: 'pelvis', chest: 'spine', neck: 'chest', head: 'neck',
  hairBangs: 'head', hairSideL: 'head', hairSideR: 'head', hairBack: 'head',
  clavR: 'chest', armR_upper: 'clavR', armR_fore: 'armR_upper', handR: 'armR_fore',
  clavL: 'chest', armL_upper: 'clavL', armL_fore: 'armL_upper', handL: 'armL_fore',
  thighR: 'pelvis', shinR: 'thighR', footR: 'shinR',
  thighL: 'pelvis', shinL: 'thighL', footL: 'shinL',
  coatBack1: 'pelvis', coatBack2: 'coatBack1', coatL: 'pelvis', coatR: 'pelvis', coatFL: 'pelvis', coatFR: 'pelvis',
};

export const BONE_ORDER = [
  'root', 'pelvis', 'spine', 'chest', 'neck', 'head', 'hairBangs', 'hairSideL', 'hairSideR', 'hairBack',
  'clavR', 'armR_upper', 'armR_fore', 'handR', 'clavL', 'armL_upper', 'armL_fore', 'handL',
  'thighR', 'shinR', 'footR', 'thighL', 'shinL', 'footL',
  'coatBack1', 'coatBack2', 'coatL', 'coatR', 'coatFL', 'coatFR',
];

/** Builds the bone hierarchy (all bones at rest have identity rotation; local position = world rest − parent rest). */
export function createRig() {
  const bones = {};
  for (const name of BONE_ORDER) {
    const b = new THREE.Bone();
    b.name = name;
    if (name === 'root') {
      b.position.set(...REST.root);
    } else {
      const p = PARENT[name];
      const rp = REST[p], rr = REST[name];
      b.position.set(rr[0] - rp[0], rr[1] - rp[1], rr[2] - rp[2]);
      bones[p].add(b);
    }
    bones[name] = b;
  }
  return { root: bones.root, bones, skeleton: new THREE.Skeleton(Object.values(bones)) };
}

/**
 * Analytic two-bone IK helper (rotations in the bone's parent space, radians).
 * Returns the desired Euler rotations (x, z) for upper & lower bones to reach `targetWorld`
 * given world rest positions of upper joint, mid joint, end joint and a pole hint (+1/-1 for knee/elbow side).
 * NOTE: validated only for planar leg/arm bends in the local XZ/YZ plane; provided as a utility.
 */
export function solveTwoBoneIK({ upperWorld, midWorld, endWorld, targetWorld, pole = 1 }) {
  const L1 = new THREE.Vector3(...midWorld).sub(new THREE.Vector3(...upperWorld)).length();
  const L2 = new THREE.Vector3(...endWorld).sub(new THREE.Vector3(...midWorld)).length();
  const toT = new THREE.Vector3(...targetWorld).sub(new THREE.Vector3(...upperWorld));
  const d = Math.min(L1 + L2 - 0.001, Math.max(0.001, toT.length()));
  // law of cosines: angle at upper joint between target line and upper bone
  const a = Math.acos(THREE.MathUtils.clamp((L1 * L1 + d * d - L2 * L2) / (2 * L1 * d), -1, 1));
  const base = Math.atan2(toT.x, -toT.y); // 0 = straight down (-Y); positive = toward +X
  const upperZ = -(base + pole * a);     // rotation about Z (for a limb hanging along -Y)
  const toMid = new THREE.Vector3(0, -L1, 0).applyAxisAngle(new THREE.Vector3(0, 0, 1), upperZ);
  const want = toT.clone().multiplyScalar(d / Math.max(0.001, toT.length())).sub(toMid);
  const lowerAngle = Math.atan2(want.x, -want.y) - Math.atan2(toMid.x, -toMid.y);
  return { upperZ, lowerZ: lowerZ(lowerAngle) };
  function lowerZ(v) { return v; }
}
