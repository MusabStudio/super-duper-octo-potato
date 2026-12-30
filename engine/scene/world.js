// Procedural "blocky town" set, built only from code (boxes, cylinders, low-poly cones).
import * as THREE from 'three';
import { makeSkyTexture, makeGlowTexture, makeWindowTexture } from './textures.js';

const LAM = new Map();
function lambert(color, opts = {}) {
  const key = color + JSON.stringify(opts);
  if (!LAM.has(key)) LAM.set(key, new THREE.MeshLambertMaterial({ color, ...opts }));
  return LAM.get(key);
}

function box(parent, w, h, d, color, x, y, z, opts = {}) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), opts.material || lambert(color));
  m.position.set(x, y, z);
  m.castShadow = opts.cast !== false;
  m.receiveShadow = opts.receive !== false;
  if (opts.rotY) m.rotation.y = opts.rotY;
  parent.add(m);
  return m;
}

const TIMES = {
  day: {
    sky: [[0, '#2f7fe0'], [0.45, '#79c0ff'], [1, '#e9f6ff']],
    fog: ['#cfe9ff', 38, 105],
    hemi: ['#e3f2ff', '#6d7c58', 1.15],
    sun: ['#fff3d8', 2.5, [-11, 19, 13]],
    lit: false,
    lamp: 0.15,
    cloud: '#ffffff',
    ground: '#7bb35a',
  },
  dusk: {
    sky: [[0, '#26285f'], [0.42, '#8e4f8f'], [0.72, '#ff8f5a'], [1, '#ffd08a']],
    fog: ['#ff9d6c', 32, 92],
    hemi: ['#ffb27a', '#3b2c4a', 0.72],
    sun: ['#ff9a5c', 2.1, [-14, 7.5, 8]],
    lit: true,
    lamp: 0.85,
    cloud: '#ffc2a1',
    ground: '#5e8a4a',
  },
  night: {
    sky: [[0, '#040716'], [0.55, '#0d1a46'], [1, '#2a3f80']],
    fog: ['#14204a', 34, 95],
    hemi: ['#9fb6ff', '#232a44', 0.85],
    sun: ['#a9c0ff', 1.7, [-8, 15, 8]],
    lit: true,
    lamp: 1.0,
    cloud: '#5f70ad',
    ground: '#3c5c45',
  },
};

export const TOWN_TIMES = Object.keys(TIMES);

export function createTown({ time = 'day' } = {}) {
  const T = TIMES[time] || TIMES.day;
  const group = new THREE.Group();
  group.name = `town_${time}`;

  // --- Lights ---
  const hemi = new THREE.HemisphereLight(T.hemi[0], T.hemi[1], T.hemi[2]);
  group.add(hemi);
  const sun = new THREE.DirectionalLight(T.sun[0], T.sun[1]);
  sun.position.set(...T.sun[2]);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -18; sun.shadow.camera.right = 18;
  sun.shadow.camera.top = 16; sun.shadow.camera.bottom = -10;
  sun.shadow.camera.near = 1; sun.shadow.camera.far = 60;
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.03;
  group.add(sun);
  group.add(sun.target);
  sun.target.position.set(0, 1.5, -3);

  // --- Ground planes ---
  const plane = (w, d, color, x, y, z) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), lambert(color));
    m.rotation.x = -Math.PI / 2;
    m.position.set(x, y, z);
    m.receiveShadow = true;
    group.add(m);
    return m;
  };
  plane(220, 220, T.ground, 0, -0.02, -20);        // grass base
  plane(90, 22, '#c9c5b8', 0, 0.0, 9.0);            // near plaza / sidewalk (camera side)
  plane(90, 2.6, '#d5d1c4', 0, 0.004, -7.4);        // far sidewalk
  plane(90, 5.2, '#3b3e46', 0, 0.008, -3.6);        // road
  // curb lines
  box(group, 90, 0.16, 0.18, '#e6e2d6', 0, 0.08, -1.0, { cast: false });
  box(group, 90, 0.16, 0.18, '#e6e2d6', 0, 0.08, -6.2, { cast: false });
  // lane dashes
  for (let x = -42; x <= 42; x += 4) {
    box(group, 2.0, 0.02, 0.18, '#e9c84a', x, 0.03, -3.6, { cast: false, receive: false });
  }

  // --- Buildings ---
  const windowLit = makeWindowTexture(T.lit, time === 'dusk' ? '#ffd27a' : '#ffe9a8');
  const windowDark = makeWindowTexture(false);
  const buildingSpecs = [
    { x: -19.0, w: 5.6, h: 5.6, wall: '#e9c46a', roof: '#b5543b', roofH: 2.3, kind: 'house' },
    { x: -12.4, w: 5.2, h: 6.8, wall: '#8ecae6', roof: '#3d5a80', roofH: 2.5, kind: 'house' },
    { x: -6.1, w: 5.4, h: 5.0, wall: '#f4a261', roof: '#6d4c41', roofH: 1.7, kind: 'shop' },
    { x: 0.0, w: 7.2, h: 7.4, wall: '#f1e3c8', roof: '#5a3e36', roofH: 2.6, kind: 'hall' },
    { x: 6.3, w: 5.2, h: 6.2, wall: '#cdb4db', roof: '#4a4e69', roofH: 2.4, kind: 'house' },
    { x: 12.6, w: 5.4, h: 5.6, wall: '#90be6d', roof: '#2d6a4f', roofH: 1.8, kind: 'shop' },
    { x: 19.0, w: 5.6, h: 6.6, wall: '#ffb4a2', roof: '#7f5539', roofH: 2.5, kind: 'house' },
  ];
  const FRONT_Z = -8.7;

  for (const b of buildingSpecs) {
    const depth = 4.6;
    const zc = FRONT_Z - depth / 2;
    box(group, b.w, b.h, depth, b.wall, b.x, b.h / 2, zc);
    // pyramid roof
    const roof = new THREE.Mesh(new THREE.ConeGeometry(b.w * 0.74, b.roofH, 4), lambert(b.roof));
    roof.position.set(b.x, b.h + b.roofH / 2, zc);
    roof.rotation.y = Math.PI / 4;
    roof.castShadow = true; roof.receiveShadow = true;
    group.add(roof);

    const fz = FRONT_Z + 0.03;
    // Door
    box(group, 0.95, 1.95, 0.1, b.kind === 'shop' ? '#3c2a21' : '#5b3a29', b.x, 0.98, fz, { cast: false });
    box(group, 0.22, 0.22, 0.08, '#f1c453', b.x + 0.28, 1.05, fz + 0.06, { cast: false, receive: false });
    // Step
    box(group, 1.5, 0.16, 0.5, '#b8b3a6', b.x, 0.08, fz + 0.2, { cast: false });

    // Windows (2 columns x 2 rows where space allows)
    const rows = b.h >= 6.4 ? 2 : 1;
    for (let r = 0; r < rows; r++) {
      const wy = rows === 1 ? 3.3 : 3.1 + r * 2.2;
      for (const side of [-1, 1]) {
        const wx = b.x + side * (b.w * 0.3);
        const mat = new THREE.MeshBasicMaterial({ map: (r + (side > 0 ? 1 : 0)) % 2 === 0 ? windowLit : windowDark, toneMapped: false });
        const win = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 1.05), mat);
        win.position.set(wx, wy, fz + 0.02);
        group.add(win);
        // frame
        box(group, 1.12, 0.1, 0.12, '#f6f1e3', wx, wy + 0.58, fz, { cast: false });
        box(group, 1.12, 0.1, 0.12, '#f6f1e3', wx, wy - 0.58, fz, { cast: false });
        if (b.kind === 'shop') {
          box(group, 1.25, 0.16, 0.6, r === 0 ? '#d1495b' : '#2a9d8f', wx, wy + 0.72, fz + 0.25, { cast: false });
        }
      }
    }

    if (b.kind === 'hall') {
      // Clock tower
      const tw = 2.0, th = 3.0;
      box(group, tw, th, tw, b.wall, b.x, b.h + b.roofH * 0.5 + th / 2 - 0.9, zc);
      const tr = new THREE.Mesh(new THREE.ConeGeometry(tw * 0.78, 1.9, 4), lambert(b.roof));
      tr.position.set(b.x, b.h + b.roofH * 0.5 + th - 0.9 + 0.95, zc);
      tr.rotation.y = Math.PI / 4; tr.castShadow = true;
      group.add(tr);
      const clockY = b.h + b.roofH * 0.5 + 0.6;
      const face = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.56, 0.08, 20), lambert('#fff8e6', { emissive: T.lit ? '#ffe9a8' : '#000000', emissiveIntensity: T.lit ? 0.5 : 0 }));
      face.rotation.x = Math.PI / 2;
      face.position.set(b.x, clockY, FRONT_Z + depth * 0.5 + 0.02);
      group.add(face);
      box(group, 0.06, 0.42, 0.04, '#22242b', b.x, clockY + 0.16, FRONT_Z + depth * 0.5 + 0.07, { cast: false, receive: false });
      box(group, 0.3, 0.06, 0.04, '#22242b', b.x + 0.12, clockY, FRONT_Z + depth * 0.5 + 0.07, { cast: false, receive: false });
      // Flag pole + flag on tower
      const poleTop = clockY + 2.9;
      box(group, 0.07, 2.2, 0.07, '#d9d9d9', b.x, clockY + 1.4, zc, { cast: false });
      box(group, 1.0, 0.62, 0.05, '#d1495b', b.x + 0.53, poleTop, zc, { cast: false });
    }
  }

  // --- Trees ---
  const makeTree = (x, z, s = 1) => {
    const t = new THREE.Group();
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.2 * s, 0.28 * s, 2.2 * s, 6), lambert('#6b4a2f'));
    trunk.position.y = 1.1 * s; trunk.castShadow = true; t.add(trunk);
    const c1 = new THREE.Mesh(new THREE.IcosahedronGeometry(1.25 * s, 0), lambert('#3f8f4a'));
    c1.position.y = 2.9 * s; c1.castShadow = true; t.add(c1);
    const c2 = new THREE.Mesh(new THREE.IcosahedronGeometry(0.85 * s, 0), lambert('#57a85f'));
    c2.position.set(0.45 * s, 3.55 * s, 0.1 * s); c2.castShadow = true; t.add(c2);
    t.position.set(x, 0, z);
    group.add(t);
  };
  for (const x of [-16.0, -9.3, -3.1, 3.1, 9.4, 16.0]) makeTree(x, -7.35, 0.95);
  for (const x of [-8.6, 8.6, -15.5, 15.5]) makeTree(x, 5.2, 1.15);

  // --- Bushes + mailbox + bench for near-camera life ---
  const bush = (x, z, s = 1, col = '#3f8f4a') => {
    const b = new THREE.Mesh(new THREE.IcosahedronGeometry(0.6 * s, 0), lambert(col));
    b.position.set(x, 0.42 * s, z); b.castShadow = true; group.add(b);
  };
  bush(-2.9, -0.55, 0.9); bush(2.9, -0.55, 0.9, '#4d9a58'); bush(-10.5, 3.2, 1.1); bush(10.5, 3.4, 1.0);
  // mailbox
  box(group, 0.1, 1.1, 0.1, '#5b3a29', 3.8, 0.55, -0.35);
  box(group, 0.55, 0.42, 0.8, '#d1495b', 3.8, 1.25, -0.35);

  // --- Street lamps ---
  const lampPositions = [-17, -8.5, 0, 8.5, 17];
  const lampBulbs = [];
  for (const x of lampPositions) {
    box(group, 0.12, 4.3, 0.12, '#2b2f36', x, 2.15, -0.72);
    box(group, 0.9, 0.1, 0.1, '#2b2f36', x + 0.38, 4.3, -0.72, { cast: false });
    const bulbMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#fff3c4').multiplyScalar(0.55 + T.lamp * 0.9), toneMapped: false });
    const bulb = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.28, 0.42), bulbMat);
    bulb.position.set(x + 0.8, 4.2, -0.72);
    group.add(bulb);
    lampBulbs.push(bulb);
    if (time !== 'day' && (x === -17 || x === -8.5 || x === 0 || x === 8.5 || x === 17)) {
      const pl = new THREE.PointLight('#ffd98a', time === 'night' ? 32 : 14, 15, 1.8);
      pl.position.set(x + 0.8, 4.0, -0.6);
      group.add(pl);
    }
  }

  // --- Clouds (drift with time) ---
  const clouds = [];
  const cloudMat = lambert(T.cloud, { emissive: T.cloud, emissiveIntensity: time === 'night' ? 0.12 : 0.35 });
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

  // --- Distant hills ---
  for (let i = 0; i < 7; i++) {
    const h = 9 + (i % 3) * 4;
    const hill = new THREE.Mesh(new THREE.ConeGeometry(18 + (i % 2) * 6, h, 7), lambert(time === 'night' ? '#15233f' : time === 'dusk' ? '#5a4470' : '#6fa57a'));
    hill.position.set(-75 + i * 25, h / 2 - 1, -72 - (i % 2) * 6);
    hill.rotation.y = i;
    group.add(hill);
  }

  group.traverse((o) => { if (o.isMesh && o.material && o.material.isMeshLambertMaterial) { /* keep */ } });

  return {
    name: `town_${time}`,
    time,
    group,
    background: makeSkyTexture(T.sky),
    fog: T.fog,
    update(t) {
      for (const c of clouds) {
        const { baseX, speed } = c.userData;
        let x = baseX + t * speed;
        // wrap into [-70, 70]
        x = ((x + 70) % 140 + 140) % 140 - 70;
        c.position.x = x;
      }
    },
  };
}
