// THE THIRTEENTH MINUTE — Episode 1 "The City Stopped" (cinematic film set + director).
// Everything is procedural code: rainy midnight city, clock tower, flooded street, Veyr, the hand.
// update(t) is a pure function of time (same deterministic contract as the episode engine).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { makeSkyTexture, makeGlowTexture, makePatternTexture, makeLeafTexture } from './textures.js';
import { BlockyCharacter } from './characters.js';
import { mulberry32 } from './foliage.js';
import { createCaptions } from './captions.js';

const clamp01 = (x) => Math.max(0, Math.min(1, x));
const lerp = (a, b, k) => a + (b - a) * k;
const smooth = (x) => { x = clamp01(x); return x * x * (3 - 2 * x); };
const easeInOut = (x) => { x = clamp01(x); return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; };
const easeOut = (x) => { x = clamp01(x); return 1 - Math.pow(1 - x, 3); };
const D2R = Math.PI / 180;
function noise(t, seed) {
  return Math.sin(t * 2.7 + seed * 1.7) * 0.5 + Math.sin(t * 5.1 + seed * 2.3 + 1.1) * 0.3 + Math.sin(t * 8.3 + seed * 0.7 + 2.7) * 0.2;
}

// ---------------------------------------------------------------------------
// Texture helpers (all procedural)
// ---------------------------------------------------------------------------
const PAT = new Map();
function pat(kind, rx, ry) {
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

function makeFacadeTexture(seed, cols, rows, coolChance) {
  const W = 256, H = 512;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  const rnd = mulberry32(seed);
  g.fillStyle = '#0c1019';
  g.fillRect(0, 0, W, H);
  // wall noise / panel lines
  for (let i = 0; i < 90; i++) {
    g.fillStyle = `rgba(${20 + rnd() * 22},${26 + rnd() * 26},${40 + rnd() * 30},0.22)`;
    g.fillRect(rnd() * W, rnd() * H, 4 + rnd() * 26, 2 + rnd() * 8);
  }
  const cw = W / cols, ch = H / rows;
  for (let r = 0; r < rows; r++) {
    for (let col = 0; col < cols; col++) {
      const x = col * cw + cw * 0.2, y = r * ch + ch * 0.18;
      const ww = cw * 0.6, wh = ch * 0.62;
      const lit = rnd() < 0.44;
      if (lit) {
        const cool = rnd() < coolChance;
        const base = cool ? [176, 204, 255] : [255, 214, 138];
        const dim = 0.55 + rnd() * 0.45;
        const gr = g.createLinearGradient(0, y, 0, y + wh);
        gr.addColorStop(0, `rgb(${base[0] * dim},${base[1] * dim},${base[2] * dim})`);
        gr.addColorStop(1, `rgb(${base[0] * dim * 0.72},${base[1] * dim * 0.72},${base[2] * dim * 0.72})`);
        g.fillStyle = gr;
        g.fillRect(x, y, ww, wh);
        if (rnd() < 0.35) { // blinds / silhouette
          g.fillStyle = 'rgba(10,12,20,0.5)';
          g.fillRect(x, y, ww, wh * (0.3 + rnd() * 0.4));
        }
        g.fillStyle = 'rgba(10,12,20,0.7)';
        g.fillRect(x + ww * 0.48, y, ww * 0.045, wh);
        g.fillRect(x, y + wh * 0.48, ww, wh * 0.05);
      } else {
        g.fillStyle = `rgb(${14 + rnd() * 8},${20 + rnd() * 10},${34 + rnd() * 14})`;
        g.fillRect(x, y, ww, wh);
      }
      g.strokeStyle = 'rgba(8,10,16,0.9)';
      g.lineWidth = 2;
      g.strokeRect(x, y, ww, wh);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

function makeDialTexture() {
  const S = 512;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  const cx = S / 2;
  const grad = g.createRadialGradient(cx, cx, 10, cx, cx, S * 0.5);
  grad.addColorStop(0, '#fff6dc');
  grad.addColorStop(0.55, '#f4d79c');
  grad.addColorStop(0.88, '#dcb271');
  grad.addColorStop(1, '#b98a4e');
  g.fillStyle = grad;
  g.fillRect(0, 0, S, S);
  // subtle concentric rings
  g.strokeStyle = 'rgba(120,84,40,0.30)';
  g.lineWidth = 2;
  for (const rr of [0.16, 0.33, 0.5, 0.68, 0.84]) {
    g.beginPath(); g.arc(cx, cx, S * 0.5 * rr, 0, Math.PI * 2); g.stroke();
  }
  // minute ticks
  for (let i = 0; i < 60; i++) {
    const a = (i / 60) * Math.PI * 2;
    const r0 = S * 0.5 * 0.9, r1 = S * 0.5 * (i % 5 === 0 ? 0.82 : 0.87);
    g.strokeStyle = 'rgba(70,46,20,0.5)';
    g.lineWidth = i % 5 === 0 ? 4 : 2;
    g.beginPath();
    g.moveTo(cx + Math.sin(a) * r0, cx - Math.cos(a) * r0);
    g.lineTo(cx + Math.sin(a) * r1, cx - Math.cos(a) * r1);
    g.stroke();
  }
  // light vignette in glass
  const vg = g.createRadialGradient(cx, cx, S * 0.32, cx, cx, S * 0.52);
  vg.addColorStop(0, 'rgba(0,0,0,0)');
  vg.addColorStop(1, 'rgba(40,22,6,0.38)');
  g.fillStyle = vg;
  g.fillRect(0, 0, S, S);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function makeNewsprintTexture() {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 96;
  const g = c.getContext('2d');
  g.fillStyle = '#e9e5da';
  g.fillRect(0, 0, 128, 96);
  g.fillStyle = '#1b1d24';
  g.fillRect(8, 8, 86, 10);          // headline bar
  g.fillRect(8, 22, 58, 5);
  g.fillStyle = '#6f7480';
  g.fillRect(78, 22, 42, 30);        // photo block
  g.fillStyle = '#2a2d36';
  for (let i = 0; i < 7; i++) g.fillRect(8, 36 + i * 7, i === 6 ? 44 : 62, 3);
  g.strokeStyle = '#9a9da6'; g.lineWidth = 2; g.strokeRect(1, 1, 126, 94);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// ---------------------------------------------------------------------------
// Static-geometry merge
// ---------------------------------------------------------------------------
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
    mesh.castShadow = b.cast; mesh.receiveShadow = b.receive;
    root.add(mesh);
    after += 1;
  }
  return { before, after };
}

// ---------------------------------------------------------------------------
// Film factory
// ---------------------------------------------------------------------------
export function createThirteenthMinute({ episode, timeline, scene, camera, bloomPass, height = 1920 }) {
  const CUES = Object.assign({
    freeze: 11.0,
    tickTimes: [8.3, 9.5, 10.85],
    lightsOut: 10.95,
    crackStart: 30.9,
    crackEnd: 32.3,
    doorStart: 33.9,
    doorEnd: 37.7,
    veyrLookStart: 38.25,
    veyrLookEnd: 41.3,
    handStart: 42.8,
    handEnd: 47.0,
    fadeOut: 48.5,
    endCardAt: 49.05,
    endCardText: 'WHO IS INSIDE THE CLOCK?',
    endCardSub: 'THE THIRTEENTH MINUTE · EPISODE 2',
  }, timeline.cues || {});
  const DUR = timeline.duration;
  const CLOCK = new THREE.Vector3(0, 19.3, -22.35); // dial plane, 0.25 in front of the tower wall
  const VE = { x: 0.4, z: -2.0 };          // Veyr's standing spot
  const WALK0 = { x: 1.75, z: -5.7 };       // where he walks in from
  const WALK_T0 = 12.1, WALK_T1 = 17.15;
  const LAMPS = [[-7.2, -3.0], [7.2, -3.0], [-7.2, -11.0], [7.2, -11.0], [0, -17.5]];

  const root = new THREE.Group();
  root.name = 'thirteenth_minute_ep01';
  scene.add(root);

  // ---------- DOM ----------
  const captionsEl = document.getElementById('captions');
  const captions = createCaptions(captionsEl, timeline.lines || [], { height });
  const tagEl = document.getElementById('tag');
  const fadeEl = document.getElementById('fade');
  const endEl = document.getElementById('endcard');
  const endBig = document.getElementById('endBig');
  const endSmall = document.getElementById('endSmall');
  if (episode.tag || timeline.tag) { tagEl.textContent = episode.tag || timeline.tag; tagEl.style.display = 'block'; }
  endBig.textContent = CUES.endCardText;
  endSmall.textContent = CUES.endCardSub;

  // ---------- Sky / fog / lights ----------
  scene.background = makeSkyTexture([[0, '#03050c'], [0.45, '#081022'], [0.78, '#142246'], [1, '#2a3c6e']]);
  scene.fog = new THREE.Fog('#0a1228', 20, 105);
  const hemi = new THREE.HemisphereLight('#6278c0', '#0b0f1c', 0.46);
  root.add(hemi);
  const moon = new THREE.DirectionalLight('#a7baff', 0.95);
  moon.position.set(14, 34, 20);
  moon.castShadow = true;
  moon.shadow.mapSize.set(2048, 2048);
  moon.shadow.camera.left = -24; moon.shadow.camera.right = 24;
  moon.shadow.camera.top = 30; moon.shadow.camera.bottom = -16;
  moon.shadow.camera.near = 1; moon.shadow.camera.far = 90;
  moon.shadow.bias = -0.0005; moon.shadow.normalBias = 0.03;
  moon.shadow.radius = 5; moon.shadow.blurSamples = 10;
  root.add(moon); root.add(moon.target);
  moon.target.position.set(0, 6, -8);

  const glowTex = makeGlowTexture('#ffffff');

  // ---------- Dynamic material registry ----------
  const facades = [];       // {mat, base:[r,g,b]}
  const facadeCache = new Map();
  const facTexA = makeFacadeTexture(3, 4, 6, 0.18);
  const facTexB = makeFacadeTexture(11, 4, 6, 0.42);
  function facadeMat(tex, rx, ry, base) {
    const key = `${tex.uuid}|${rx}|${ry}|${base.join(',')}`;
    if (!facadeCache.has(key)) {
      const t = tex.clone(); t.needsUpdate = true; t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.repeat.set(rx, ry); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
      const mat = new THREE.MeshBasicMaterial({ map: t, toneMapped: false });
      mat.color.setRGB(base[0], base[1], base[2]);
      facadeCache.set(key, mat);
      facades.push({ mat, base });
    }
    return facadeCache.get(key);
  }
  const facadeBase = [1.12, 1.1, 1.24];
  const lampBulbMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.82, 0.55).multiplyScalar(2.7), toneMapped: false });
  const beaconMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 0.25, 0.2), toneMapped: false });
  const towerWinMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.3, 1.0, 0.62), toneMapped: false });
  const glowMats = [];

  // Shared static materials
  const wallMat = new THREE.MeshLambertMaterial({ color: '#232a3e', map: pat('brick', 3, 4) });
  const wallMatB = new THREE.MeshLambertMaterial({ color: '#1d2436', map: pat('brick', 2, 3) });
  const roofMat = new THREE.MeshLambertMaterial({ color: '#1a2032', map: pat('asphalt', 2, 2) });
  const stoneMat = new THREE.MeshLambertMaterial({ color: '#8b91a8', map: pat('brick', 4, 9) });
  const stoneMat2 = new THREE.MeshLambertMaterial({ color: '#a2a8bf', map: pat('brick', 4, 4) });
  const stoneDark = new THREE.MeshLambertMaterial({ color: '#565c72', map: pat('brick', 4, 1) });
  const steelMat = new THREE.MeshLambertMaterial({ color: '#3a4156' });
  const slateMat = new THREE.MeshLambertMaterial({ color: '#262c42' });
  const waterTankMat = new THREE.MeshLambertMaterial({ color: '#3b3040', map: pat('wood', 2, 1) });
  const groundMat = new THREE.MeshLambertMaterial({ color: '#343b52', map: pat('asphalt', 14, 12) });
  const plazaMat = new THREE.MeshLambertMaterial({ color: '#3d4560', map: pat('pavement', 14, 5) });

  // ---------- Static world ----------
  const st = new THREE.Group();
  root.add(st);
  const addBox = (w, h, d, mat, x, y, z, o = {}) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    if (o.ry) m.rotation.y = o.ry;
    m.castShadow = o.cast !== false; m.receiveShadow = o.receive !== false;
    st.add(m);
    return m;
  };
  const addFacade = (tex, rx, ry, x, y, z, w, h, rotY = 0) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), facadeMat(tex, rx, ry, facadeBase));
    m.position.set(x, y, z); m.rotation.y = rotY;
    st.add(m);
    return m;
  };
  const addBeacon = (x, y, z) => {
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.16, 9, 7), beaconMat);
    m.position.set(x, y, z); m.userData = { x, y, z };
    st.add(m);
  };

  // Ground (street level, plaza, sidewalks)
  const g1 = new THREE.Mesh(new THREE.PlaneGeometry(130, 130), groundMat);
  g1.rotation.x = -Math.PI / 2; g1.position.set(0, -0.02, -12); g1.receiveShadow = true; st.add(g1);
  const g2 = new THREE.Mesh(new THREE.PlaneGeometry(56, 22), plazaMat);
  g2.rotation.x = -Math.PI / 2; g2.position.set(0, 0.03, -27); g2.receiveShadow = true; st.add(g2);
  addBox(1.0, 0.42, 40, stoneDark, -9.1, 0.21, -1.0, { cast: false });   // curb L
  addBox(1.0, 0.42, 40, stoneDark, 9.1, 0.21, -1.0, { cast: false });    // curb R

  // Street canyon buildings
  const rndB = mulberry32(4242);
  const buildRow = (side, arr) => {
    arr.forEach((b, i) => {
      const len = b.z1 - b.z0 - 0.3;
      const cz = (b.z0 + b.z1) / 2;
      const x = side * 13.95;
      addBox(9, b.h, len, i % 2 ? wallMat : wallMatB, x, b.h / 2, cz);
      addFacade(i % 2 ? facTexB : facTexA, 1.15, b.h / 7.2, side * 9.42, b.h / 2, cz, len, b.h, side < 0 ? Math.PI / 2 : -Math.PI / 2);
      // roof details
      addBox(9.25, 0.5, len + 0.25, wallMatB, x, b.h + 0.25, cz, { cast: false });
      addBox(1.8, 1.7, 1.8, waterTankMat, x + side * 1.6, b.h + 0.5 + 0.85, cz + (rndB() - 0.5) * (len - 2.2));
      addBox(0.9, 0.6, 0.8, steelMat, x - side * 1.8, b.h + 0.8, cz - (rndB() - 0.5) * (len - 2));
      if (b.h >= 22) addBeacon(x, b.h + 2.9, cz);
    });
  };
  buildRow(-1, [{ z0: 10.5, z1: 15.0, h: 19 }, { z0: 5.5, z1: 10.0, h: 24 }, { z0: 0.5, z1: 5.0, h: 17 }, { z0: -4.5, z1: 0.0, h: 22 }, { z0: -9.5, z1: -5.0, h: 16 }]);
  buildRow(1, [{ z0: 10.5, z1: 15.0, h: 22 }, { z0: 5.5, z1: 10.0, h: 16 }, { z0: 0.5, z1: 5.0, h: 25 }, { z0: -4.5, z1: 0.0, h: 18 }, { z0: -9.5, z1: -5.0, h: 23 }]);

  // Plaza mid-rise buildings
  const plazaB = [
    [-25, -30, 14, 14, 10], [-17.5, -17.5, 9, 13, 8], [17.5, -17.5, 9, 12, 8], [25, -30, 14, 16, 10],
    [-34, -23, 11, 19, 11], [34, -23, 11, 18, 11], [-12, -38, 12, 21, 9], [12.5, -38, 12, 23, 9], [0, -47, 17, 13, 8],
  ];
  plazaB.forEach((b, i) => {
    const [x, z, w, h, d] = b;
    addBox(w, h, d, i % 2 ? wallMatB : wallMat, x, h / 2, z);
    addFacade(i % 3 === 0 ? facTexB : facTexA, w / 8.5, h / 7.4, x, h / 2, z + d / 2 + 0.04, w - 0.5, h - 0.4, 0);
    addBox(w * 0.35, 1.4, d * 0.3, steelMat, x - w * 0.2, h + 0.7, z);
    if (h >= 18) addBeacon(x + w * 0.3, h + 2.2, z);
  });

  // Far skyscrapers (skyline for the aerial shots)
  const rndS = mulberry32(909);
  for (let i = 0; i < 20; i++) {
    const x = -66 + i * 6.9 + (rndS() - 0.5) * 4;
    const z = -56 - rndS() * 26 - Math.abs(x) * 0.22;
    const w = 7 + rndS() * 5, d = 7 + rndS() * 5;
    const h = 30 + rndS() * 28 + (Math.abs(x) < 16 ? 10 : 0);
    addBox(w, h, d, i % 2 ? wallMat : wallMatB, x, h / 2, z);
    addFacade(i % 2 ? facTexA : facTexB, w / 9, h / 8.5, x, h / 2, z + d / 2 + 0.05, w - 0.8, h - 0.8, 0);
    addBox(0.18, 4.0, 0.18, steelMat, x, h + 2.0, z, { cast: false });
    addBeacon(x, h + 4.2, z);
    addBox(w * 0.4, 1.6, d * 0.35, steelMat, x, h + 0.8, z);
  }

  // ---------- Clock tower ----------
  addBox(7.4, 15, 5, stoneMat, 0, 7.5, -25.1);
  addBox(8.5, 0.62, 6.1, stoneDark, 0, 14.85, -25.0);
  // Clock block = four piers around a round opening, with a pitch-black chamber behind the dial.
  const pierMat = new THREE.MeshLambertMaterial({ color: '#a2a8bf', map: pat('brick', 1.6, 4) });
  addBox(1.15, 8.6, 3.6, pierMat, -3.725, 19.5, -24.4);
  addBox(1.15, 8.6, 3.6, pierMat, 3.725, 19.5, -24.4);
  addBox(6.3, 1.35, 3.6, stoneMat2, 0, 23.125, -24.4);
  addBox(6.3, 0.95, 3.6, stoneMat2, 0, 15.675, -24.4);
  const chamberMat = new THREE.MeshBasicMaterial({ color: '#000000', toneMapped: false });
  addBox(7.4, 8.2, 0.2, chamberMat, 0, 19.3, -25.8, { cast: false, receive: false });
  addBox(7.4, 0.2, 3.6, chamberMat, 0, 23.35, -24.4, { cast: false, receive: false });
  addBox(7.4, 0.2, 3.6, chamberMat, 0, 15.25, -24.4, { cast: false, receive: false });
  addBox(9.5, 0.55, 4.3, stoneDark, 0, 23.95, -24.3);
  addBox(9.0, 0.5, 4.0, stoneDark, 0, 15.3, -24.3, { cast: false });
  // buttresses
  for (const sx of [-1, 1]) {
    addBox(0.75, 15, 0.75, stoneDark, sx * 3.55, 7.5, -22.78);
    addBox(0.75, 5.0, 0.75, stoneDark, sx * 3.9, 17.6, -22.85);
  }
  // spire
  const spire = new THREE.Mesh(new THREE.ConeGeometry(5.9, 8.2, 4), slateMat);
  spire.position.set(0, 28.3, -24.2); spire.rotation.y = Math.PI / 4; spire.castShadow = true; st.add(spire);
  addBox(0.12, 2.2, 0.12, steelMat, 0, 33.2, -24.2, { cast: false });
  addBeacon(0, 34.4, -24.2);
  // tower entrance + lit slit windows (dynamic material)
  addBox(2.8, 4.4, 0.3, new THREE.MeshLambertMaterial({ color: '#0a0d18' }), 0, 2.25, -22.55, { cast: false });
  addBox(3.4, 0.4, 0.5, stoneDark, 0, 4.6, -22.5, { cast: false });
  const tw1 = addBox(0.85, 2.7, 0.14, towerWinMat, -2.0, 8.3, -22.52, { cast: false, receive: false });
  const tw2 = addBox(0.85, 2.7, 0.14, towerWinMat, 2.0, 8.3, -22.52, { cast: false, receive: false });
  const tw3 = addBox(1.5, 1.1, 0.14, towerWinMat, 0, 6.0, -22.52, { cast: false, receive: false });
  // clock frame rings (static)
  const ringMat = new THREE.MeshLambertMaterial({ color: '#7a6748', emissive: '#2a1f10', emissiveIntensity: 0.5 });
  const ring1 = new THREE.Mesh(new THREE.TorusGeometry(3.34, 0.24, 8, 44), ringMat);
  ring1.position.set(CLOCK.x, CLOCK.y, -22.5); st.add(ring1);
  const ring2 = new THREE.Mesh(new THREE.TorusGeometry(3.66, 0.09, 6, 44), stoneDark);
  ring2.position.set(CLOCK.x, CLOCK.y, -22.52); st.add(ring2);

  // ---------- Street lamps ----------
  const lampPoleMat = new THREE.MeshLambertMaterial({ color: '#20253a' });
  LAMPS.forEach(([lx, lz], i) => {
    addBox(0.2, 4.6, 0.2, lampPoleMat, lx, 2.3, lz);
    addBox(0.9, 0.14, 0.14, lampPoleMat, lx * 0.93, 4.6, lz, { cast: false });
    const bulb = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.3, 0.44), lampBulbMat);
    bulb.position.set(lx * 0.86, 4.5, lz); st.add(bulb);
    addBox(0.62, 0.1, 0.62, lampPoleMat, lx * 0.86, 4.7, lz, { cast: false });
    // base
    addBox(0.5, 0.5, 0.5, lampPoleMat, lx, 0.38, lz, { cast: false });
  });

  // ---------- Hanging newspapers (frozen mid-air) ----------
  const newsTex = makeNewsprintTexture();
  const newsMat = new THREE.MeshBasicMaterial({ map: newsTex, toneMapped: false });
  newsMat.color.setRGB(0.62, 0.68, 0.86);
  const mkPaper = (x, y, z, w, ry, rz, rx) => {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(w, w * 0.75), newsMat);
    p.position.set(x, y, z); p.rotation.set(rx, ry, rz); p.material.side = THREE.DoubleSide;
    st.add(p);
  };
  mkPaper(-1.15, 3.35, -4.8, 0.78, 0.45, 0.55, 0.25);
  mkPaper(1.75, 4.3, -9.2, 0.7, -0.5, -0.4, 0.15);
  mkPaper(-2.6, 5.4, -13.4, 0.64, 0.9, 0.2, -0.3);

  // ---------- Merge static geometry ----------
  const mergeStats = mergeStatic(st);

  // ---------- Clock assembly (dynamic) ----------
  const clockGroup = new THREE.Group();
  clockGroup.position.copy(CLOCK);
  root.add(clockGroup);

  const dialTex = makeDialTexture();
  const dialMat = new THREE.MeshBasicMaterial({ map: dialTex, toneMapped: false, side: THREE.DoubleSide });
  dialMat.color.setRGB(0.95, 0.85, 0.66);
  const R = 3.05;
  // doors (dial halves)
  const mkDoor = (hingeX, childX, thetaStart) => {
    const pivot = new THREE.Group();
    pivot.position.set(hingeX, 0, 0);
    const mesh = new THREE.Mesh(new THREE.CircleGeometry(R, 48, thetaStart, Math.PI), dialMat);
    mesh.position.set(childX, 0, 0);
    pivot.add(mesh);
    clockGroup.add(pivot);
    return pivot;
  };
  const doorL = mkDoor(-R, R, Math.PI / 2);
  const doorR = mkDoor(R, -R, -Math.PI / 2);

  // tick markers
  const markers = new THREE.Group();
  const trimMat = new THREE.MeshBasicMaterial({ color: '#241a10', toneMapped: false });
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const major = i % 3 === 0;
    const m = new THREE.Mesh(new THREE.BoxGeometry(major ? 0.17 : 0.1, major ? 0.56 : 0.36, 0.04), trimMat);
    m.position.set(Math.sin(a) * 2.72, Math.cos(a) * 2.72, 0.035);
    m.rotation.z = -a;
    markers.add(m);
  }
  clockGroup.add(markers);

  // hands
  const handMat = new THREE.MeshBasicMaterial({ color: '#1b140c', toneMapped: false });
  const secMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.25, 0.24, 0.2), toneMapped: false });
  const mkHand = (len, wid, mat, z) => {
    const g = new THREE.Group();
    const m = new THREE.Mesh(new THREE.BoxGeometry(wid, len, 0.05), mat);
    m.position.y = len / 2 - 0.18;
    g.add(m);
    g.position.z = z;
    clockGroup.add(g);
    return g;
  };
  const hourHand = mkHand(1.24, 0.34, handMat, 0.07);
  const minHand = mkHand(2.2, 0.2, handMat, 0.08);
  const secHand = mkHand(2.38, 0.075, secMat, 0.09);
  // hub
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.12, 14), handMat);
  hub.rotation.x = Math.PI / 2; hub.position.z = 0.1; clockGroup.add(hub);
  hourHand.rotation.z = -((11 + 59 / 60) / 12) * Math.PI * 2;
  minHand.rotation.z = -(59 / 60) * Math.PI * 2;

  // crack on the left door (moves with the door)
  const crackPts = [
    [-0.30, 2.45], [-0.12, 1.85], [-0.50, 1.48], [-0.18, 1.05], [-0.62, 0.6], [-0.38, 0.12], [-0.82, -0.32],
  ];
  const crackSegs = [];
  const pushSeg = (a, b) => crackSegs.push(a[0], a[1], 0.095, b[0], b[1], 0.095);
  for (let i = 0; i < crackPts.length - 1; i++) pushSeg(crackPts[i], crackPts[i + 1]);
  pushSeg([-0.12, 1.85], [0.42, 1.62]); pushSeg([0.42, 1.62], [0.24, 1.2]);
  pushSeg([-0.50, 1.48], [-1.05, 1.28]); pushSeg([-0.62, 0.6], [-1.15, 0.42]);
  const crackGeo = new THREE.BufferGeometry();
  crackGeo.setAttribute('position', new THREE.Float32BufferAttribute(crackSegs, 3));
  const crackMat = new THREE.LineBasicMaterial({ color: '#101018', transparent: true, opacity: 0.95 });
  const crack = new THREE.LineSegments(crackGeo, crackMat);
  crack.position.set(R, 0, 0); // in left-door local dial coordinates
  crack.userData.total = crackSegs.length / 3;
  crackGeo.setDrawRange(0, 0);
  doorL.add(crack);

  // ---------- Emerging hand (in front of the void) ----------
  const handRoot = new THREE.Group();
  handRoot.position.copy(CLOCK);
  root.add(handRoot);
  const handPivot = new THREE.Group();
  handRoot.add(handPivot);
  const HS = 1.32; // hand scale
  const skinMat = new THREE.MeshLambertMaterial({ color: '#e6d6c4' });
  const sleeveMat = new THREE.MeshLambertMaterial({ color: '#12141c' });
  const cuffMat = new THREE.MeshLambertMaterial({ color: '#20263a' });
  const ringMatH = new THREE.MeshLambertMaterial({ color: '#e6ecfa', emissive: '#9aa8d6', emissiveIntensity: 0.95 });
  {
    const add = (parent, w, h, d, mat, x, y, z, rx = 0, rz = 0) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(x, y, z); m.rotation.x = rx; m.rotation.z = rz; m.castShadow = true; parent.add(m); return m;
    };
    // forearm going back into darkness
    add(handPivot, 0.52, 0.52, 2.8, sleeveMat, 0, -0.02, -1.55);
    add(handPivot, 0.6, 0.6, 0.26, cuffMat, 0, -0.02, -0.12);
    const palm = add(handPivot, 0.66, 0.7, 0.26, skinMat, 0, -0.06, 0.16);
    // fingers (pivot groups at knuckles)
    const fingers = [];
    const fx = [-0.235, -0.08, 0.08, 0.235];
    const flen = [0.44, 0.54, 0.52, 0.42];
    for (let i = 0; i < 4; i++) {
      const g = new THREE.Group();
      g.position.set(fx[i], 0.27, 0.16);
      add(g, 0.125, flen[i], 0.15, skinMat, 0, flen[i] / 2, 0);
      handPivot.add(g);
      fingers.push(g);
    }
    // thumb
    const thumb = new THREE.Group();
    thumb.position.set(-0.36, -0.04, 0.16);
    add(thumb, 0.15, 0.46, 0.16, skinMat, 0, 0.2, 0);
    thumb.rotation.z = -0.85;
    handPivot.add(thumb);
    // silver ring on the ring finger
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.115, 0.045, 8, 18), ringMatH);
    ring.position.set(fx[1], 0.47, 0.16);
    ring.rotation.x = Math.PI / 2;
    handPivot.add(ring);
    handPivot.scale.setScalar(HS);
    handPivot.userData.fingers = fingers;
    handPivot.userData.thumb = thumb;
  }
  handRoot.visible = false;

  // ---------- Flooded street (water shader) ----------
  const waterUniforms = {
    uTime: { value: 0 },
    uLights: { value: 1 },
    uDial: { value: 1 },
    uRipples: { value: [new THREE.Vector4(0, 0, -100, 0), new THREE.Vector4(0, 0, -100, 0), new THREE.Vector4(0, 0, -100, 0), new THREE.Vector4(0, 0, -100, 0)] },
    uFogColor: { value: new THREE.Color('#0a1228') },
    uFogNear: { value: 20 }, uFogFar: { value: 105 },
  };
  const waterMat = new THREE.ShaderMaterial({
    uniforms: waterUniforms,
    vertexShader: /* glsl */ `
      varying vec3 vWorld;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorld = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime; uniform float uLights; uniform float uDial;
      uniform vec4 uRipples[4];
      uniform vec3 uFogColor; uniform float uFogNear; uniform float uFogFar;
      varying vec3 vWorld;
      float wave(vec2 p, float t) {
        return sin(p.x * 1.9 + t * 1.1) * 0.45 + sin(p.y * 2.6 - t * 0.85 + p.x * 0.7) * 0.45 + sin((p.x + p.y) * 3.4 + t * 1.6) * 0.3;
      }
      float fine(vec2 p, float t) {
        float a = sin(p.x * 13.0 + sin(p.y * 2.7 + t * 1.1) * 2.2 + t * 2.1);
        float b = sin(p.y * 16.0 - t * 2.6 + sin(p.x * 2.3 + t * 0.4) * 1.8);
        float c = sin((p.x * 0.8 - p.y) * 22.0 + t * 3.3);
        return a * 0.45 + b * 0.4 + c * 0.25;
      }
      float streak(vec2 p, vec2 lp, float t, float lenK, float widK) {
        float along = p.y - lp.y;
        if (along < -0.3) return 0.0;
        float wob = sin(p.y * 2.3 + t * 1.4 + lp.x) * 0.10 + sin(p.y * 5.1 - t * 2.0 + lp.x) * 0.04;
        float w = abs(p.x - lp.x + wob);
        float core = exp(-w * w * widK);
        float len = exp(-max(along, 0.0) * lenK) * smoothstep(-0.3, 0.5, along + 0.3);
        return core * len;
      }
      void main() {
        vec2 p = vWorld.xz;
        float t = uTime;
        float dcam = length(cameraPosition - vWorld);
        float w = wave(p, t);
        float f = fine(p, t) * (0.3 + 0.7 * smoothstep(42.0, 4.0, dcam));
        // deep night water
        vec3 col = mix(vec3(0.006, 0.011, 0.026), vec3(0.018, 0.030, 0.060), 0.5 + 0.5 * w);
        // thin bright ripple crests (moon / sky glints)
        float crest = max(0.0, f * 0.5 + 0.5 + w * 0.25);
        col += vec3(0.30, 0.42, 0.78) * pow(crest, 7.0) * (0.42 + 0.35 * uLights);
        col += vec3(0.55, 0.65, 0.95) * pow(max(0.0, f), 14.0) * 0.28 * (0.5 + 0.5 * uLights);
        // warm lantern reflections (only while the lights are alive)
        vec3 warm = vec3(1.0, 0.72, 0.40) * uLights;
        float shimmer = 0.75 + 0.25 * sin(p.y * 9.0 + t * 4.0 + p.x * 3.0);
        col += warm * 1.5 * shimmer * streak(p, vec2(-7.2, -3.0), t, 0.15, 6.5);
        col += warm * 1.5 * shimmer * streak(p, vec2(7.2, -3.0), t, 0.15, 6.5);
        col += warm * 1.3 * shimmer * streak(p, vec2(-7.2, -11.0), t, 0.17, 7.5);
        col += warm * 1.3 * shimmer * streak(p, vec2(7.2, -11.0), t, 0.17, 7.5);
        col += warm * 1.2 * shimmer * streak(p, vec2(0.0, -17.5), t, 0.2, 10.0);
        // faint reflection of the glowing dial down the middle of the flooded street
        col += vec3(0.95, 0.78, 0.5) * uDial * shimmer * streak(p, vec2(0.0, -16.5), t, 0.07, 1.8) * 0.34;
        // ripple rings + splash glints from footsteps
        vec3 ringCol = vec3(0.58, 0.72, 1.0);
        for (int i = 0; i < 4; i++) {
          float age = t - uRipples[i].z;
          if (age > 0.0 && age < 2.6 && uRipples[i].w > 0.0) {
            float d = length(p - uRipples[i].xy);
            float r = age * 1.15 + 0.06;
            float band = (d - r) * 3.2;
            float rings = sin((d - r) * 30.0) * exp(-band * band) * exp(-age * 1.25);
            col += ringCol * rings * 1.35 * uRipples[i].w;
            // soft inner swell & splash core right after the step
            col += ringCol * exp(-pow((d - r * 0.6) * 6.0, 2.0)) * exp(-age * 2.2) * 0.28 * uRipples[i].w;
            col += vec3(0.9, 0.95, 1.0) * exp(-d * d * 26.0) * exp(-age * 6.5) * 1.3 * uRipples[i].w;
          }
        }
        col = mix(col, uFogColor, smoothstep(uFogNear, uFogFar, dcam));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const water = new THREE.Mesh(new THREE.PlaneGeometry(18.0, 37.0, 1, 1), waterMat);
  water.rotation.x = -Math.PI / 2;
  water.position.set(0, 0.085, -0.5);
  root.add(water);

  // Ripple events for Veyr's footsteps (deterministic list).
  const veyrPosAt = (t) => {
    const k = clamp01((t - WALK_T0) / (WALK_T1 - WALK_T0));
    const ke = k * k * (3 - 2 * k) * 0.3 + k * 0.7;
    return { x: lerp(WALK0.x, VE.x, ke), z: lerp(WALK0.z, VE.z, ke), k };
  };
  const rippleEvents = [];
  {
    let i = 0;
    for (let ts = 12.55; ts < WALK_T1 - 0.1; ts += 0.43) {
      const p = veyrPosAt(ts);
      rippleEvents.push({ x: p.x + (i % 2 ? 0.16 : -0.16), z: p.z, t0: ts, s: 0.85 });
      i++;
    }
    const pEnd = veyrPosAt(WALK_T1);
    rippleEvents.push({ x: pEnd.x, z: pEnd.z, t0: WALK_T1, s: 1.0 });
    rippleEvents.push({ x: pEnd.x, z: pEnd.z, t0: WALK_T1 + 0.18, s: 0.6 });
  }

  // ---------- Rain (LineSegments, frozen at cue.freeze; dry cylinder around Veyr) ----------
  const RAIN_N = 2400, RAIN_H = 36;
  const rainGeo = new THREE.BufferGeometry();
  {
    const rnd = mulberry32(1717);
    const base = new Float32Array(RAIN_N * 2 * 3);
    const aEnd = new Float32Array(RAIN_N * 2);
    const aSpeed = new Float32Array(RAIN_N * 2);
    const aLen = new Float32Array(RAIN_N * 2);
    const aSeed = new Float32Array(RAIN_N * 2);
    for (let i = 0; i < RAIN_N; i++) {
      const x = -24 + rnd() * 48;
      const y = rnd() * RAIN_H;
      const z = -24 + rnd() * 70;
      const sp = 15 + rnd() * 8;
      const ln = 0.55 + rnd() * 0.45;
      const sd = rnd();
      for (let k = 0; k < 2; k++) {
        const j = i * 2 + k;
        base[j * 3] = x; base[j * 3 + 1] = y; base[j * 3 + 2] = z;
        aEnd[j] = k; aSpeed[j] = sp; aLen[j] = ln; aSeed[j] = sd;
      }
    }
    rainGeo.setAttribute('position', new THREE.BufferAttribute(base.slice(), 3)); // placeholder for draw count
    rainGeo.setAttribute('aBase', new THREE.BufferAttribute(base, 3));
    rainGeo.setAttribute('aEnd', new THREE.BufferAttribute(aEnd, 1));
    rainGeo.setAttribute('aSpeed', new THREE.BufferAttribute(aSpeed, 1));
    rainGeo.setAttribute('aLen', new THREE.BufferAttribute(aLen, 1));
    rainGeo.setAttribute('aSeed', new THREE.BufferAttribute(aSeed, 1));
  }
  const rainUniforms = {
    uTime: { value: 0 },
    uVeyr: { value: new THREE.Vector3(VE.x, 0, VE.z) },
    uPart: { value: 0 },
    uOpacity: { value: 0.27 },
    uColor: { value: new THREE.Color(0.62, 0.72, 0.95) },
  };
  const rainMat = new THREE.ShaderMaterial({
    uniforms: rainUniforms,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      uniform float uTime; uniform vec3 uVeyr; uniform float uPart;
      attribute vec3 aBase; attribute float aEnd; attribute float aSpeed; attribute float aLen; attribute float aSeed;
      varying float vA;
      void main() {
        vec3 p = vec3(aBase.x, mod(aBase.y - uTime * aSpeed, 36.0), aBase.z);
        p.x += sin(uTime * 0.6 + p.z * 0.35 + aSeed * 6.28) * 0.25;
        p.y -= aEnd * aLen;
        p.x -= aEnd * 0.07;
        vA = 0.55 + 0.45 * aSeed;
        if (uPart > 0.001 && p.y < 8.5) {
          vec2 d = p.xz - uVeyr.xz;
          float dist = length(d);
          float Rr = 1.5 * uPart;
          float inside = smoothstep(Rr * 1.18, Rr * 0.82, dist);
          float hfade = smoothstep(8.5, 5.2, p.y);
          float push = inside * hfade;
          p.xz = uVeyr.xz + d / max(dist, 0.0001) * mix(dist, Rr, push);
          vA *= mix(1.0, 0.5, push);
        }
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor; uniform float uOpacity; varying float vA;
      void main() { gl_FragColor = vec4(uColor, uOpacity * vA); }
    `,
  });
  const rain = new THREE.LineSegments(rainGeo, rainMat);
  rain.frustumCulled = false;
  root.add(rain);

  // ---------- Glow sprites & point lights (dynamic) ----------
  const sprites = [];
  LAMPS.forEach(([lx, lz], i) => {
    const sm = new THREE.SpriteMaterial({ map: glowTex, color: '#ffc27a', transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
    const sp = new THREE.Sprite(sm);
    sp.position.set(lx * 0.86, 4.5, lz);
    sp.scale.setScalar(1.7);
    root.add(sp);
    sprites.push(sm);
    glowMats.push(sm);
  });
  const lampLights = [];
  for (const [lx, lz] of [[-7.2, -3.0], [7.2, -3.0], [0, -17.5]]) {
    const pl = new THREE.PointLight('#ffcf8f', 26, 17, 1.8);
    pl.position.set(lx * 0.86, 4.3, lz);
    root.add(pl);
    lampLights.push(pl);
  }
  const clockLight = new THREE.PointLight('#ffe2ac', 34, 22, 1.8);
  clockLight.position.set(0, 18.2, -19.4);
  root.add(clockLight);
  // Cool cinematic key light that follows Veyr (keeps him readable against the blacked-out street).
  const veyrKey = new THREE.PointLight('#d9def5', 11, 10, 1.7);
  veyrKey.position.set(1.4, 2.5, 0.3);
  root.add(veyrKey);

  // ---------- Veyr ----------
  const veyrDef = (episode.cast && episode.cast.veyr) || {
    scale: 1.12, shirt: '#171a24', pants: '#0d0e14', skin: '#e6d6c4', hair: '#0b0b10', hairStreak: '#e9e9f2',
    eyeColor: '#f0c050', coat: true, coatColor: '#12141c', gloves: true, pocketWatch: true, ring: true, longCoat: true,
  };
  const veyr = new BlockyCharacter('veyr', veyrDef, 3.1);
  veyr.root.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  root.add(veyr.root);
  veyr.root.visible = false;

  const veyrPoseWindows = [
    { t0: 19.5, t1: 21.5, pose: 'watch', watch: true },
    { t0: 24.5, t1: 29.1, pose: 'lookup' },
    { t0: CUES.veyrLookStart, t1: CUES.veyrLookEnd, pose: 'lookup', emotion: 'alert' },
  ];
  const veyrLines = (timeline.lines || []).filter((l) => l.who === 'Veyr');
  function talkMouth(t, seed, L) {
    const env = Math.min(1, Math.max(0, (t - L.start) / 0.06)) * Math.min(1, Math.max(0, (L.end - t) / 0.09));
    const a = 0.5 + 0.5 * Math.sin(t * 23 + seed) * Math.sin(t * 10.1 + 1.3 + seed);
    return clamp01(env * (0.22 + 0.78 * a));
  }

  // ---------- Camera director ----------
  const camPos = new THREE.Vector3(), camLook = new THREE.Vector3();
  function setCam(px, py, pz, lx, ly, lz, fov, t, seed, shake = 1) {
    const nx = noise(t, seed) * 0.035 * shake, ny = noise(t, seed + 5.1) * 0.028 * shake, nz = noise(t, seed + 11.3) * 0.02 * shake;
    camPos.set(px + nx, py + ny, pz + nz);
    camLook.set(lx + nx * 0.4, ly + ny * 0.4, lz);
    camera.position.copy(camPos);
    camera.lookAt(camLook);
    if (Math.abs(camera.fov - fov) > 1e-4) { camera.fov = fov; camera.updateProjectionMatrix(); }
  }

  function lightsAt(t) {
    if (t < CUES.lightsOut) return 1;
    const u = t - CUES.lightsOut;
    if (u < 0.34) {
      const seq = [1, 0.12, 0.9, 0.06, 0.72, 0.0, 0.4, 0.0];
      return seq[Math.min(seq.length - 1, Math.floor(u / 0.042))];
    }
    return 0;
  }

  // ---------- Per-frame update (pure function of t) ----------
  function update(t) {
    // ----- global light state -----
    const L = lightsAt(t);
    const frozen = t >= CUES.freeze;

    hemi.intensity = 0.5 + 0.08 * clamp01(L);
    moon.intensity = 1.02 + 0.06 * clamp01(L);

    lampBulbMat.color.setRGB(1.0 * (0.05 + 2.75 * L), 0.82 * (0.05 + 2.75 * L), 0.55 * (0.05 + 2.75 * L));
    beaconMat.color.setRGB(0.16 + 2.3 * L, 0.02 + 0.22 * L, 0.02 + 0.18 * L);
    towerWinMat.color.setRGB(0.03 + 1.32 * L, 0.025 + 1.0 * L, 0.02 + 0.6 * L);
    for (const g of glowMats) g.opacity = 0.62 * L;
    for (const pl of lampLights) pl.intensity = 26 * L;
    clockLight.intensity = 8 + 26 * L;
    const facL = 0.09 + 0.95 * L;
    for (const f of facades) f.mat.color.setRGB(f.base[0] * facL, f.base[1] * facL, f.base[2] * facL);

    // ----- clock -----
    let ticks = 0;
    for (const tt of CUES.tickTimes) ticks += easeOut(clamp01((t - tt) / 0.09));
    secHand.rotation.z = -((300 + 6 * ticks) * D2R);
    const openP = easeInOut(clamp01((t - CUES.doorStart) / Math.max(0.1, CUES.doorEnd - CUES.doorStart)));
    const theta = 1.96 * openP;
    doorL.rotation.y = theta;
    doorR.rotation.y = -theta;
    const dialK = (frozen ? 0.9 : 1.0) - 0.09 * openP;
    dialMat.color.setRGB(0.95 * dialK, 0.85 * dialK, 0.66 * dialK);
    const showFace = openP < 0.02;
    markers.visible = showFace; hourHand.visible = showFace; minHand.visible = showFace; secHand.visible = showFace; hub.visible = showFace;
    // crack reveal
    const crackP = clamp01((t - CUES.crackStart) / Math.max(0.1, CUES.crackEnd - CUES.crackStart));
    const crackVisible = t >= CUES.crackStart && t < CUES.doorEnd + 0.5;
    crack.visible = crackVisible;
    if (crackVisible) crackGeo.setDrawRange(0, Math.max(2, Math.floor(crackP * crack.userData.total / 2) * 2));

    // ----- emerging hand -----
    const handVis = t >= CUES.handStart - 0.05;
    handRoot.visible = handVis;
    if (handVis) {
      const hp = clamp01((t - CUES.handStart) / Math.max(0.1, CUES.handEnd - CUES.handStart));
      const e = easeOut(hp);
      handPivot.position.set(0, -0.12, lerp(-2.6, 0.62, e));
      handPivot.rotation.z = lerp(0.16, 0.05, e);
      const curl = lerp(0.95, 0.22, smooth(hp * 1.15));
      const fingers = handPivot.userData.fingers;
      const spread = [-0.16, -0.05, 0.05, 0.16];
      for (let i = 0; i < fingers.length; i++) {
        fingers[i].rotation.x = curl;
        fingers[i].rotation.z = spread[i];
      }
      handPivot.userData.thumb.rotation.z = -0.85 - 0.2 * (1 - e);
    }

    // ----- rain & water uniforms -----
    rainUniforms.uTime.value = Math.min(t, CUES.freeze);
    const vp = veyrPosAt(Math.min(t, WALK_T1));
    rainUniforms.uVeyr.value.set(vp.x, 0, vp.z);
    rainUniforms.uPart.value = smooth((t - 11.9) / 2.6);
    waterUniforms.uTime.value = t;
    waterUniforms.uLights.value = L;
    waterUniforms.uDial.value = dialK * (1 - 0.3 * openP) + (t >= CUES.doorStart ? 0.04 : 0);
    // select 4 most recent ripples
    const active = [];
    for (const ev of rippleEvents) {
      const age = t - ev.t0;
      if (age > 0 && age < 2.6) active.push({ ...ev, age });
    }
    active.sort((a, b) => a.age - b.age);
    for (let i = 0; i < 4; i++) {
      const u = waterUniforms.uRipples.value[i];
      if (i < active.length) u.set(active[i].x, active[i].z, active[i].t0, active[i].s);
      else u.set(0, 0, -100, 0);
    }

    // ----- Veyr -----
    const veyrVis = t >= WALK_T0 - 0.05;
    veyr.root.visible = veyrVis && t < CUES.fadeOut + 0.3;
    if (veyrVis) {
      const walking = t < WALK_T1;
      const p = veyrPosAt(Math.min(t, WALK_T1));
      let rotY;
      const faceWalk = Math.atan2(VE.x - WALK0.x, VE.z - WALK0.z); // travel direction
      if (walking) rotY = faceWalk;
      else rotY = lerp(faceWalk, 0.04, smooth((t - WALK_T1) / 0.55));
      // pose windows
      let pose = 'idle', prevPose = 'idle', blend = 1, watch = false, emotion = 'calm';
      const win = veyrPoseWindows.find((w) => t >= w.t0 && t < w.t1);
      if (win) {
        pose = win.pose; watch = !!win.watch; emotion = win.emotion || 'calm';
        blend = smooth((t - win.t0) / 0.28);
        const idx = veyrPoseWindows.indexOf(win);
        prevPose = idx > 0 && win.t0 - veyrPoseWindows[idx - 1].t1 < 0.4 ? veyrPoseWindows[idx - 1].pose : 'idle';
      } else {
        const last = veyrPoseWindows.filter((w) => w.t1 <= t).sort((a, b) => b.t1 - a.t1)[0];
        if (last && t - last.t1 < 0.32) { pose = 'idle'; prevPose = last.pose; blend = smooth((t - last.t1) / 0.3); }
      }
      let talking = false, mouth = 0;
      for (const ln of veyrLines) {
        if (t >= ln.start - 0.02 && t <= ln.end + 0.06) { talking = true; mouth = talkMouth(t, 0.9, ln); break; }
      }
      const blink = ((t + 0.8) % 4.3) < 0.11;
      // key light follows Veyr (slightly in front-right of him, camera side)
      veyrKey.position.set(p.x + 1.15, 2.55, p.z + 2.25);
      veyrKey.intensity = 9 + 8 * clamp01(L);
      veyr.update({
        t, x: p.x, z: p.z, rotY, pose, prevPose, blend,
        emotion, mouth, blink, talking, lookUp: pose === 'lookup',
        action: walking ? 'walk:right' : '', moveAmt: walking ? 1 : 0,
        watch, wind: walking ? 1.5 : 1.15,
      });
    }

    // ----- camera -----
    const T = t;
    let fov = 34;
    if (T < 4.6) {
      const p = smooth(T / 4.6);
      setCam(lerp(-7, -2, p), lerp(32.5, 25.5, p), lerp(45, 31, p), lerp(0, 0, p), lerp(21.2, 20.4, p), -24, lerp(40, 36, p), T, 1, 0.7);
    } else if (T < 8.0) {
      const p = smooth((T - 4.6) / 3.4);
      setCam(lerp(5.2, 1.8, p), lerp(23.6, 20.7, p), lerp(7.5, -4.2, p), 0, lerp(19.9, 19.35, p), -23.5, lerp(36, 33, p), T, 2, 0.6);
    } else if (T < 10.9) {
      const p = smooth((T - 8.0) / 2.9);
      setCam(lerp(0.16, 0.04, p), lerp(19.92, 19.88, p), lerp(-16.1, -15.6, p), 0, 19.78, -23.4, 30, T, 3, 0.5);
    } else if (T < 11.5) {
      // lights flicker out and die: hanging newspapers, frozen rain
      const p = smooth((T - 10.9) / 1.3);
      setCam(lerp(2.7, 2.3, p), lerp(1.5, 1.62, p), lerp(3.7, 3.05, p), -0.45, lerp(3.0, 3.2, p), -12.5, 38, T, 4, 0.8);
    } else if (T < 12.2) {
      // the frozen city: the clock tower in the dead silence (rain hangs mid-air)
      const p = smooth((T - 11.5) / 0.7);
      setCam(lerp(2.8, 2.55, p), lerp(1.82, 1.9, p), lerp(1.15, 0.85, p), 0, lerp(16.6, 17.1, p), -23.5, 34, T, 13, 0.7);
    } else if (T < 17.4) {
      // low-angle shot: black boots walking through shallow water
      const p = smooth((T - 12.2) / 5.2);
      setCam(lerp(1.18, 1.0, p), lerp(0.5, 0.58, p), lerp(2.7, 2.3, p), 0.42, lerp(0.68, 0.78, p), -3.6, 30, T, 5, 0.45);
    } else if (T < 22.2) {
      // slowly tilt up to reveal Veyr
      const e = easeInOut((T - 17.4) / 4.8);
      setCam(lerp(1.0, 1.22, e), lerp(0.58, 2.2, e), lerp(2.3, 4.45, e), 0.4, lerp(0.78, 2.42, e), VE.z, lerp(30, 32, e), T, 6, 0.5);
    } else if (T < 24.2) {
      const p = smooth((T - 22.2) / 2.0);
      setCam(lerp(2.95, 2.55, p), lerp(1.8, 1.95, p), lerp(1.25, 0.65, p), 0, 17.2, -23.5, 34, T, 7, 0.7);
    } else if (T < 30.0) {
      const p = smooth((T - 24.2) / 5.8);
      setCam(lerp(0.24, 0.36, p), lerp(2.44, 2.48, p), lerp(1.8, 1.28, p), 0.4, 2.55, -2.0, 30, T, 8, 0.45);
    } else if (T < 33.6) {
      const p = smooth((T - 30.0) / 3.6);
      setCam(lerp(0.12, 0.02, p), lerp(19.92, 19.86, p), lerp(-16.45, -15.85, p), 0, 19.82, -23.4, 30, T, 9, 0.5);
    } else if (T < 38.0) {
      const e = easeInOut((T - 33.6) / 4.4);
      setCam(lerp(0.3, 0.0, e), lerp(19.35, 19.25, e), lerp(-14.9, -11.65, e), 0, 19.25, -23.4, 30, T, 10, 0.55);
    } else if (T < 41.4) {
      const p = smooth((T - 38.0) / 3.4);
      setCam(lerp(0.27, 0.36, p), lerp(2.45, 2.49, p), lerp(1.82, 1.44, p), 0.4, 2.56, -2.0, 30, T, 11, 0.4);
    } else if (T < CUES.fadeOut) {
      const p = smooth((T - 41.4) / (CUES.fadeOut - 41.4));
      setCam(0.0, lerp(19.2, 19.12, p), lerp(-14.7, -12.7, p), 0, 19.1, -23.4, 30, T, 12, 0.5);
    } else {
      setCam(0.0, 19.1, -12.7, 0, 19.1, -23.4, 30, T, 12, 0);
    }

    // ----- bloom -----
    if (bloomPass) {
      bloomPass.strength = lerp(0.5, 0.74, clamp01(L)) + 0.05 * openP;
      bloomPass.radius = 0.55;
      bloomPass.threshold = 0.84;
    }

    // ----- DOM overlays -----
    captions.update(t);
    const fade = smooth((t - CUES.fadeOut) / 0.38);
    fadeEl.style.opacity = String(fade);
    const ec = smooth((t - CUES.endCardAt) / 0.55);
    endEl.style.opacity = String(ec);
    tagEl.style.opacity = String(1 - smooth((t - (CUES.fadeOut - 0.1)) / 0.3));
    captionsEl.style.opacity = String(1 - fade);
  }

  return { name: 'thirteenth_minute_ep01', update, cues: CUES, stats: mergeStats };
}
