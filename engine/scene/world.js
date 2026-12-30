// Procedural "blocky town" set — built only from code, now with procedural textures,
// fractal trees + alpha-masked foliage, VSM soft shadows, bloom-ready emissives and particles.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { makeSkyTexture, makeGlowTexture, makeWindowTexture, makePatternTexture, makeLeafTexture } from './textures.js';
import { makeTreeParts, makeBushCards, makeLeafMaterial } from './foliage.js';
import { makeParticles } from './particles.js';

// ---------- shared material factories ----------
const PAT = new Map();
function patternTex(kind, rx, ry) {
  const key = `${kind}|${rx}|${ry}`;
  if (!PAT.has(key)) {
    const t = makePatternTexture(kind).clone();
    t.needsUpdate = true;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(rx, ry);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    PAT.set(key, t);
  }
  return PAT.get(key);
}
const MATS = new Map();
/** Textured Lambert material: procedural pattern (kind) tinted by color, tiled rx×ry. */
function M(kind, color, rx = 1, ry = 1) {
  const key = `${kind}|${color}|${rx}|${ry}`;
  if (!MATS.has(key)) {
    MATS.set(key, new THREE.MeshLambertMaterial({ color, map: kind === 'flat' ? null : patternTex(kind, rx, ry) }));
  }
  return MATS.get(key);
}

function box(parent, w, h, d, mat, x, y, z, o = {}) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  if (o.ry) m.rotation.y = o.ry;
  if (o.rx) m.rotation.x = o.rx;
  if (o.rz) m.rotation.z = o.rz;
  m.castShadow = o.cast !== false;
  m.receiveShadow = o.receive !== false;
  parent.add(m);
  return m;
}

const TOWN = {
  day: {
    sky: [[0, '#2c78dd'], [0.45, '#77bfff'], [1, '#e9f6ff']],
    fog: ['#cfe9ff', 42, 115],
    hemi: ['#e6f3ff', '#70805c', 1.1],
    sun: ['#fff2d4', 2.55, [-11, 19, 13]],
    lit: false,
    lamp: 0.15,
    glow: 0.0,
    cloud: '#ffffff',
    ground: '#7fb85c',
    particles: 'dust-day',
    bloom: { strength: 0.22, radius: 0.45, threshold: 1.0 },
    skySprite: { pos: [-9, 17, -72], scale: 34, color: '#fff4cf', opacity: 0.55 },
  },
  dusk: {
    sky: [[0, '#241f5c'], [0.4, '#7d3f8c'], [0.7, '#ff8757'], [1, '#ffd28f']],
    fog: ['#e58a66', 34, 100],
    hemi: ['#ffb27a', '#3b2c4a', 0.74],
    sun: ['#ff9a5c', 2.15, [-14, 7.5, 8]],
    lit: true,
    lamp: 0.85,
    glow: 0.5,
    cloud: '#ffc2a1',
    ground: '#638f4c',
    particles: 'fireflies-dusk',
    bloom: { strength: 0.5, radius: 0.55, threshold: 0.92 },
    skySprite: { pos: [-6, 7.5, -74], scale: 46, color: '#ff9a55', opacity: 0.8 },
  },
  night: {
    sky: [[0, '#030614'], [0.55, '#0c1946'], [1, '#2a3f80']],
    fog: ['#14204a', 36, 100],
    hemi: ['#a3baff', '#252c48', 0.86],
    sun: ['#aac2ff', 1.75, [-8, 15, 8]],
    lit: true,
    lamp: 1.0,
    glow: 0.78,
    cloud: '#5c6da9',
    ground: '#41644b',
    particles: 'fireflies-night',
    bloom: { strength: 0.55, radius: 0.5, threshold: 0.9 },
    skySprite: { pos: [7, 21, -74], scale: 16, color: '#cfe0ff', opacity: 0.6 },
  },
};

export const TOWN_TIMES = Object.keys(TOWN);

// ---------- static-geometry merge (draw-call reduction) ----------
function mergeStatic(root) {
  root.updateMatrixWorld(true);
  const buckets = new Map();
  root.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh || o.userData.noMerge) return;
    const m = o.material;
    if (Array.isArray(m) || m.transparent) return;
    const key = `${m.uuid}|${o.castShadow ? 1 : 0}|${o.receiveShadow ? 1 : 0}`;
    if (!buckets.has(key)) buckets.set(key, { material: m, cast: o.castShadow, receive: o.receiveShadow, geos: [], meshes: [] });
    const b = buckets.get(key);
    const g = (o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone()).applyMatrix4(o.matrixWorld);
    b.geos.push(g);
    b.meshes.push(o);
  });
  let before = 0, after = 0;
  for (const b of buckets.values()) {
    before += b.meshes.length;
    for (const o of b.meshes) o.parent.remove(o);
    const geo = b.geos.length === 1 ? b.geos[0] : mergeGeometries(b.geos, false);
    if (!geo) continue;
    const mesh = new THREE.Mesh(geo, b.material);
    mesh.castShadow = b.cast;
    mesh.receiveShadow = b.receive;
    mesh.userData.merged = true;
    root.add(mesh);
    after += 1;
  }
  return { before, after };
}

export function createTown({ time = 'day' } = {}) {
  const T = TOWN[time] || TOWN.day;
  const group = new THREE.Group();
  group.name = `town_${time}`;
  const glowTex = makeGlowTexture('#ffffff');

  // ---------- Lights ----------
  const hemi = new THREE.HemisphereLight(T.hemi[0], T.hemi[1], T.hemi[2]);
  group.add(hemi);
  const sun = new THREE.DirectionalLight(T.sun[0], T.sun[1]);
  sun.position.set(...T.sun[2]);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -19; sun.shadow.camera.right = 19;
  sun.shadow.camera.top = 17; sun.shadow.camera.bottom = -11;
  sun.shadow.camera.near = 1; sun.shadow.camera.far = 62;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.025;
  sun.shadow.radius = 5;
  sun.shadow.blurSamples = 12;
  group.add(sun);
  group.add(sun.target);
  sun.target.position.set(0, 1.5, -3);

  // ---------- Ground ----------
  const plane = (w, d, mat, x, y, z) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat);
    m.rotation.x = -Math.PI / 2;
    m.position.set(x, y, z);
    m.receiveShadow = true;
    m.userData.noMerge = false;
    group.add(m);
    return m;
  };
  plane(220, 220, M('grass', T.ground, 46, 46), 0, -0.02, -20);
  plane(90, 24, M('pavement', '#cbc7ba', 22, 6), 0, 0.0, 9.5);
  plane(90, 2.6, M('pavement', '#d8d4c7', 22, 1), 0, 0.004, -7.4);
  plane(90, 5.2, M('asphalt', '#464a54', 20, 1.4), 0, 0.008, -3.6);
  const curb = M('flat', '#e8e4d8');
  box(group, 90, 0.16, 0.18, curb, 0, 0.08, -1.0, { cast: false });
  box(group, 90, 0.16, 0.18, curb, 0, 0.08, -6.2, { cast: false });
  const dash = M('flat', '#ecc94b');
  for (let x = -42; x <= 42; x += 4) box(group, 2.0, 0.02, 0.18, dash, x, 0.03, -3.6, { cast: false, receive: false });

  // ---------- Windows ----------
  const litTint = time === 'dusk' ? '#ffd27a' : '#ffe9a8';
  const winLitTex = makeWindowTexture(T.lit, litTint);
  const winDarkTex = makeWindowTexture(false);
  const makeWinMat = (tex, hdr) => {
    const m = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false });
    if (hdr) m.color.setRGB(hdr[0], hdr[1], hdr[2]);
    return m;
  };
  const winMats = [makeWinMat(winLitTex, T.lit ? [1.38, 1.22, 0.95] : null), makeWinMat(winDarkTex, null)];
  const trim = M('flat', '#f6f1e3');

  // ---------- Buildings ----------
  const buildings = [
    { x: -19.0, w: 5.6, h: 5.6, wall: '#e9c46a', roof: '#b5543b', roofH: 2.3, kind: 'house', pattern: 'plaster' },
    { x: -12.4, w: 5.2, h: 6.8, wall: '#8ecae6', roof: '#3d5a80', roofH: 2.5, kind: 'house', pattern: 'plaster' },
    { x: -6.1, w: 5.4, h: 5.0, wall: '#f4a261', roof: '#6d4c41', roofH: 1.7, kind: 'shop', pattern: 'plaster' },
    { x: 0.0, w: 7.2, h: 7.4, wall: '#ecd9b0', roof: '#5a3e36', roofH: 2.6, kind: 'hall', pattern: 'brick' },
    { x: 6.3, w: 5.2, h: 6.2, wall: '#cdb4db', roof: '#4a4e69', roofH: 2.4, kind: 'house', pattern: 'plaster' },
    { x: 12.6, w: 5.4, h: 5.6, wall: '#90be6d', roof: '#2d6a4f', roofH: 1.8, kind: 'shop', pattern: 'plaster' },
    { x: 19.0, w: 5.6, h: 6.6, wall: '#ffb4a2', roof: '#7f5539', roofH: 2.5, kind: 'house', pattern: 'plaster' },
  ];
  const FRONT_Z = -8.7;
  const doorWood = M('wood', '#9a6a3a', 1, 1.4);
  const doorDark = M('wood', '#5a3c28', 1, 1.4);

  for (const b of buildings) {
    const depth = 4.6;
    const zc = FRONT_Z - depth / 2;
    const wallMat = b.pattern === 'brick' ? M('brick', b.wall, 3, 3) : M('plaster', b.wall, 2, 2);
    box(group, b.w, b.h, depth, wallMat, b.x, b.h / 2, zc);
    // foundation strip
    box(group, b.w + 0.12, 0.5, depth + 0.12, M('brick', '#b8b0a0', 3, 1), b.x, 0.25, zc, { cast: false });
    // roof
    const roof = new THREE.Mesh(new THREE.ConeGeometry(b.w * 0.74, b.roofH, 4), M('roof', b.roof, 3, 2));
    roof.position.set(b.x, b.h + b.roofH / 2, zc);
    roof.rotation.y = Math.PI / 4;
    roof.castShadow = true; roof.receiveShadow = true;
    group.add(roof);
    // eaves
    box(group, b.w + 0.5, 0.16, depth + 0.5, M('flat', '#efe8d8'), b.x, b.h + 0.02, zc, { cast: false });

    const fz = FRONT_Z + 0.03;
    const doorMat = b.kind === 'shop' ? doorDark : doorWood;
    box(group, 0.98, 1.95, 0.1, doorMat, b.x, 0.98, fz, { cast: false });
    box(group, 0.1, 0.24, 0.08, M('flat', '#f1c453'), b.x + 0.3, 1.05, fz + 0.06, { cast: false, receive: false });
    // step
    box(group, 1.5, 0.16, 0.5, M('pavement', '#c2beb2', 2, 1), b.x, 0.08, fz + 0.2, { cast: false });

    // Windows
    const rows = b.h >= 6.4 ? 2 : 1;
    for (let r = 0; r < rows; r++) {
      const wy = rows === 1 ? 3.3 : 3.1 + r * 2.2;
      for (const side of [-1, 1]) {
        const wx = b.x + side * (b.w * 0.3);
        const mat = winMats[(r + (side > 0 ? 1 : 0)) % 2];
        const win = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 1.05), mat);
        win.position.set(wx, wy, fz + 0.02);
        group.add(win);
        box(group, 1.14, 0.1, 0.14, trim, wx, wy + 0.6, fz, { cast: false });
        box(group, 1.14, 0.1, 0.14, trim, wx, wy - 0.6, fz, { cast: false });
        box(group, 0.1, 1.2, 0.14, trim, wx - 0.52, wy, fz, { cast: false });
        box(group, 0.1, 1.2, 0.14, trim, wx + 0.52, wy, fz, { cast: false });
        if (b.kind === 'shop') {
          box(group, 1.34, 0.14, 0.62, M('flat', r === 0 ? '#d1495b' : '#2a9d8f'), wx, wy + 0.74, fz + 0.26, { cast: false });
          box(group, 1.34, 0.22, 0.06, M('flat', r === 0 ? '#f6f1e3' : '#f6f1e3'), wx, wy + 0.62, fz + 0.56, { cast: false });
        }
      }
    }

    if (b.kind === 'hall') {
      const tw = 2.0, th = 3.0;
      box(group, tw, th, tw, M('brick', b.wall, 1.2, 1.6), b.x, b.h + b.roofH * 0.5 + th / 2 - 0.9, zc);
      const tr = new THREE.Mesh(new THREE.ConeGeometry(tw * 0.78, 1.9, 4), M('roof', b.roof, 1.2, 1));
      tr.position.set(b.x, b.h + b.roofH * 0.5 + th - 0.9 + 0.95, zc);
      tr.rotation.y = Math.PI / 4; tr.castShadow = true;
      group.add(tr);
      const clockY = b.h + b.roofH * 0.5 + 0.6;
      const face = new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.58, 0.1, 20), new THREE.MeshLambertMaterial({ color: '#fff8e6', emissive: T.lit ? '#ffe9a8' : '#000000', emissiveIntensity: T.lit ? 0.5 : 0 }));
      face.rotation.x = Math.PI / 2;
      face.position.set(b.x, clockY, FRONT_Z + depth * 0.5 + 0.02);
      group.add(face);
      box(group, 0.07, 0.44, 0.05, M('flat', '#22242b'), b.x, clockY + 0.16, FRONT_Z + depth * 0.5 + 0.08, { cast: false, receive: false });
      box(group, 0.32, 0.07, 0.05, M('flat', '#22242b'), b.x + 0.12, clockY, FRONT_Z + depth * 0.5 + 0.08, { cast: false, receive: false });
      // flag pole + flag
      const poleTop = clockY + 2.95;
      box(group, 0.07, 2.3, 0.07, M('flat', '#d9d9d9'), b.x, clockY + 1.45, zc, { cast: false });
      box(group, 1.05, 0.64, 0.05, M('flat', '#d1495b'), b.x + 0.55, poleTop, zc, { cast: false });
    }
  }

  // ---------- Fence along the far sidewalk (adds foreground detail on the far side) ----------
  const fenceMat = M('wood', '#e9e2d0', 1, 1);
  for (let x = -22; x <= 22; x += 1.1) {
    if (Math.abs(x - -6.1) < 1.2 || Math.abs(x - 6.3) < 1.2 || Math.abs(x) < 5.2) continue; // leave gaps at shops & hall
    box(group, 0.12, 0.85, 0.12, fenceMat, x, 0.42, -6.34, { cast: false });
  }
  for (const seg of [[-22, -8.0], [8.0, 22]]) {
    const len = seg[1] - seg[0];
    const cx = (seg[0] + seg[1]) / 2;
    box(group, len, 0.09, 0.06, fenceMat, cx, 0.62, -6.34, { cast: false });
    box(group, len, 0.09, 0.06, fenceMat, cx, 0.34, -6.34, { cast: false });
  }

  // ---------- Fractal trees + alpha-masked foliage ----------
  const leafCluster = makeLeafTexture('cluster');
  const leafBush = makeLeafTexture('bush');
  const leafFern = makeLeafTexture('fern');
  const leafMatA = makeLeafMaterial(leafCluster, { tint: '#ffffff', wind: 1.0 });
  const leafMatB = makeLeafMaterial(leafCluster, { tint: '#e8f6c4', wind: 0.82 });
  const leafMatC = makeLeafMaterial(leafCluster, { tint: '#d2ecd8', wind: 0.9 });
  const bushMat = makeLeafMaterial(leafBush, { tint: '#ffffff', wind: 0.5 });
  const fernMat = makeLeafMaterial(leafFern, { tint: '#ffffff', wind: 0.45 });
  const leafMats = [leafMatA, leafMatB, leafMatC, bushMat, fernMat];
  const barkMat = M('bark', '#8a6844', 1.3, 2.4);

  const treeVariants = [
    makeTreeParts(11, { height: 5.6, levels: 4 }),
    makeTreeParts(29, { height: 6.2, levels: 4 }),
    makeTreeParts(47, { height: 5.2, levels: 3 }),
  ].map((tv) => {
    const wood = new THREE.Mesh(tv.wood, barkMat);
    wood.castShadow = true; wood.receiveShadow = true;
    // split leaf cards into two material groups for colour variety
    return { leaves: tv.leaves, woodMesh: wood, matA: leafMatA, matB: leafMatB };
  });

  const addTree = (x, z, s, rot, variantIdx, matIdx = 0) => {
    const v = treeVariants[variantIdx % treeVariants.length];
    const wood = v.woodMesh.clone();
    wood.position.set(x, 0, z); wood.rotation.y = rot; wood.scale.setScalar(s);
    group.add(wood);
    const leaves = new THREE.Mesh(v.leaves, matIdx === 0 ? leafMatA : matIdx === 1 ? leafMatB : leafMatC);
    leaves.position.set(x, 0, z); leaves.rotation.y = rot; leaves.scale.setScalar(s);
    leaves.castShadow = true; leaves.receiveShadow = true;
    group.add(leaves);
  };
  const farTrees = [-16.0, -9.3, -3.1, 3.1, 9.4, 16.0];
  farTrees.forEach((x, i) => addTree(x, -7.35, 0.86 + (i % 3) * 0.05, i * 1.3, i, i % 3));
  // A couple of trees between/behind buildings for skyline depth
  addTree(-22.5, -11.5, 1.15, 0.6, 1, 1);
  addTree(22.6, -10.8, 1.1, 2.2, 2, 2);

  const addClump = (geo, mat, x, z, s, rot = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, 0, z); m.rotation.y = rot; m.scale.setScalar(s);
    m.castShadow = true; m.receiveShadow = true;
    group.add(m);
  };
  const bushGeos = [makeBushCards(5, { count: 5, width: 1.45, height: 1.05 }), makeBushCards(13, { count: 6, width: 1.7, height: 1.2 })];
  const fernGeos = [makeBushCards(7, { count: 5, width: 1.6, height: 1.0 }), makeBushCards(19, { count: 6, width: 1.8, height: 1.1 })];
  addClump(bushGeos[0], bushMat, -2.95, -0.55, 0.9, 0.4);
  addClump(bushGeos[1], bushMat, 2.95, -0.55, 0.85, 1.7);
  addClump(fernGeos[0], fernMat, -5.4, -6.55, 0.95, 0.3);
  addClump(fernGeos[1], fernMat, 5.2, -6.6, 0.9, 2.1);
  addClump(fernGeos[0], fernMat, -10.8, -6.6, 1.0, 1.2);
  addClump(fernGeos[1], fernMat, 10.9, -6.55, 0.95, 0.2);
  addClump(fernGeos[1], fernMat, -13.8, -0.7, 0.8, 0.9);
  addClump(fernGeos[0], fernMat, 13.6, -0.7, 0.8, 2.4);

  // ---------- Mailbox ----------
  box(group, 0.1, 1.1, 0.1, M('wood', '#6b4a2f', 1, 1), 3.8, 0.55, -0.35);
  box(group, 0.55, 0.42, 0.8, M('flat', '#d1495b'), 3.8, 1.25, -0.35);
  box(group, 0.6, 0.06, 0.2, M('flat', '#f1c453'), 3.8, 1.5, -0.05, { cast: false });

  // ---------- Street lamps + glow sprites ----------
  const poleMat = M('flat', '#2b2f36');
  const lampBulbMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffe9b0').multiplyScalar(0.45 + T.lamp * 1.9), toneMapped: false });
  for (const x of [-17, -8.5, 0, 8.5, 17]) {
    box(group, 0.12, 4.3, 0.12, poleMat, x, 2.15, -0.72);
    box(group, 0.9, 0.1, 0.1, poleMat, x + 0.38, 4.3, -0.72, { cast: false });
    box(group, 0.46, 0.3, 0.46, lampBulbMat, x + 0.8, 4.2, -0.72, { cast: false, receive: false });
    // lamp cap
    box(group, 0.6, 0.08, 0.6, poleMat, x + 0.8, 4.39, -0.72, { cast: false });
    if (T.glow > 0.01) {
      const sm = new THREE.SpriteMaterial({ map: glowTex, color: '#ffc878', transparent: true, opacity: T.glow * 0.5, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
      const sp = new THREE.Sprite(sm);
      sp.position.set(x + 0.8, 4.18, -0.72);
      sp.scale.setScalar(1.15);
      group.add(sp);
    }
    if (time !== 'day') {
      const pl = new THREE.PointLight('#ffd98a', time === 'night' ? 18 : 8, 14, 1.8);
      pl.position.set(x + 0.8, 4.0, -0.6);
      group.add(pl);
    }
  }

  // ---------- Hills ----------
  for (let i = 0; i < 7; i++) {
    const h = 9 + (i % 3) * 4;
    const hill = new THREE.Mesh(new THREE.ConeGeometry(18 + (i % 2) * 6, h, 7), M('flat', time === 'night' ? '#15233f' : time === 'dusk' ? '#5a4470' : '#6fa57a'));
    hill.position.set(-75 + i * 25, h / 2 - 1, -72 - (i % 2) * 6);
    hill.rotation.y = i;
    group.add(hill);
  }

  // ---------- Static merge: collapse hundreds of meshes into a handful of draw calls ----------
  const mergeStats = mergeStatic(group);

  // ---------- Sky sprite (sun / moon) ----------
  if (T.skySprite) {
    const ss = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: T.skySprite.color, transparent: true, opacity: T.skySprite.opacity, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    ss.position.set(...T.skySprite.pos);
    ss.scale.setScalar(T.skySprite.scale);
    group.add(ss);
  }

  // ---------- Clouds (drift; not merged) ----------
  const clouds = [];
  const cloudMat = new THREE.MeshLambertMaterial({ color: T.cloud, emissive: T.cloud, emissiveIntensity: time === 'night' ? 0.14 : 0.36 });
  for (let i = 0; i < 8; i++) {
    const c = new THREE.Group();
    const n = 3 + (i % 3);
    for (let k = 0; k < n; k++) {
      const m = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 0), cloudMat);
      m.scale.set(2.4 - k * 0.35, 1.0, 1.5);
      m.position.set(k * 1.9 - n * 0.8, (k % 2) * 0.35, (k % 2) * 0.6);
      c.add(m);
    }
    const baseX = -55 + i * 16 + (i % 2) * 5;
    const y = 17 + (i % 3) * 3.5;
    const z = -34 - (i % 4) * 8;
    const speed = 0.35 + (i % 3) * 0.12;
    c.position.set(baseX, y, z);
    c.userData = { baseX, speed };
    group.add(c);
    clouds.push(c);
  }

  // ---------- Particles (fireflies / dust motes) ----------
  const particles = [];
  const addP = (opts) => { const p = makeParticles(opts); group.add(p.points); particles.push(p); };
  if (T.particles === 'fireflies-night') {
    addP({ kind: 'fireflies', count: 85, box: { min: [-10, 0.3, -4], max: [10, 5.2, 7] }, size: 0.72, opacity: 0.95, color: [1.85, 2.05, 0.8], seed: 5 });
    addP({ kind: 'dust', count: 26, box: { min: [-9, 0.6, -3], max: [9, 5.6, 7] }, size: 0.3, opacity: 0.35, color: [0.55, 0.68, 1.0], seed: 9 });
  } else if (T.particles === 'fireflies-dusk') {
    addP({ kind: 'fireflies', count: 48, box: { min: [-10, 0.3, -4], max: [10, 4.8, 7] }, size: 0.68, opacity: 0.85, color: [1.9, 1.8, 0.75], seed: 3 });
    addP({ kind: 'dust', count: 42, box: { min: [-9, 0.5, -3], max: [9, 5.6, 7] }, size: 0.3, opacity: 0.42, color: [1.5, 1.1, 0.75], seed: 8 });
  } else {
    addP({ kind: 'dust', count: 74, box: { min: [-9, 0.4, -3], max: [9, 5.8, 7] }, size: 0.28, opacity: 0.5, color: [1.35, 1.25, 1.05], seed: 2 });
  }

  return {
    name: `town_${time}`,
    time,
    group,
    background: makeSkyTexture(T.sky),
    fog: T.fog,
    bloom: T.bloom,
    stats: mergeStats,
    update(t) {
      for (const c of clouds) {
        const { baseX, speed } = c.userData;
        c.position.x = ((baseX + t * speed + 70) % 140 + 140) % 140 - 70;
      }
      for (const p of particles) p.material.uniforms.uTime.value = t;
      for (const m of leafMats) if (m.userData.uTime) m.userData.uTime.value = t;
    },
  };
}
