// Project Zero 4.0 — procedural environment runtime builders (Three.js).
// One builder per environment family in environments/registry.js. All geometry is deterministic,
// static meshes are merged per material, animated bits (glows, fog sprites, particles, foliage) are pure
// functions of time so `window.__seek(t)` stays a pure function of t.
import * as THREE from 'three';
import { makeGlowTexture, makePatternTexture, makeLeafTexture } from '../../scene/textures.js';
import { makeParticles } from '../../scene/particles.js';
import { TIME_PRESETS } from '../environments/registry.js';

// Character lighting rigs per environment type (world metres). `key` casts the character shadows,
// `rim` is the cool/warm back light. Values tuned like the PZ 3.0 anime demo (key ≈ 1.5–2.2).
export const LIGHT_RIGS = {
  temple: { key: [3.2, 4.6, 6.4], keyTarget: [0, 1.25, 0.4], rim: [-1.6, 3.6, -6.2], rimTarget: [0, 1.3, 0.6], span: 5.5, shadowMap: 1024, rimMul: 1.0 },
  interior_room: { key: [-2.2, 2.6, 2.9], keyTarget: [0.1, 1.15, -0.4], rim: [1.5, 2.2, -3.1], rimTarget: [0.3, 1.3, 0.1], span: 3.4, shadowMap: 1024, rimMul: 0.9 },
  train_station: { key: [1.6, 4.2, 4.6], keyTarget: [0, 1.3, 0.2], rim: [-2.4, 3.2, -6.5], rimTarget: [0, 1.4, -1.0], span: 5.0, shadowMap: 1024, rimMul: 1.0 },
  city_street: { key: [2.2, 4.0, 5.4], keyTarget: [0.2, 1.25, 0.5], rim: [-1.8, 3.4, -4.6], rimTarget: [0.3, 1.3, 0.2], span: 4.6, shadowMap: 1024, rimMul: 1.0 },
  forest_clearing: { key: [2.6, 5.0, 5.8], keyTarget: [0, 1.2, 0.2], rim: [-1.6, 3.2, -5.4], rimTarget: [0, 1.3, 0.0], span: 5.0, shadowMap: 1024, rimMul: 1.0 },
  underground_chamber: { key: [1.8, 4.4, 4.8], keyTarget: [0, 1.2, 0.4], rim: [-0.6, 4.0, -4.2], rimTarget: [0, 1.4, -0.8], span: 5.0, shadowMap: 1024, rimMul: 1.0 },
  sunless_kingdom: { key: [-1.6, 5.2, 6.2], keyTarget: [0.2, 1.25, 0.4], rim: [1.6, 4.2, -7.2], rimTarget: [0, 1.6, -2.4], span: 5.0, shadowMap: 1024, rimMul: 1.0 },
  throne_hall: { key: [-1.4, 5.0, 5.6], keyTarget: [0, 1.3, -2.6], rim: [1.8, 5.0, -5.2], rimTarget: [0, 1.6, -3.2], span: 5.4, shadowMap: 1024, rimMul: 1.0 },
};

const rngOf = (seed) => { let a = (seed >>> 0) || 1; return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };

// ---------- tiny mesh helpers ----------
function M(color, o = {}) { return new THREE.MeshLambertMaterial({ color, ...o }); }
function E(color, mul = 1.6, o = {}) { const c = new THREE.Color(color); return new THREE.MeshBasicMaterial({ color: new THREE.Color(c.r * mul, c.g * mul, c.b * mul), toneMapped: false, ...o }); }
function mesh(parent, geo, material, x = 0, y = 0, z = 0, o = {}) {
  const m = new THREE.Mesh(geo, material);
  m.position.set(x, y, z);
  if (o.rx) m.rotation.x = o.rx; if (o.ry) m.rotation.y = o.ry; if (o.rz) m.rotation.z = o.rz;
  if (o.sx || o.sy || o.sz) m.scale.set(o.sx ?? 1, o.sy ?? 1, o.sz ?? 1);
  m.castShadow = o.cast !== undefined ? o.cast : false;
  m.receiveShadow = o.recv !== undefined ? o.recv : true;
  parent.add(m);
  return m;
}
const box = (p, w, h, d, mat, x, y, z, o) => mesh(p, new THREE.BoxGeometry(w, h, d), mat, x, y, z, o);
const cyl = (p, rt, rb, h, mat, x, y, z, o = {}) => mesh(p, new THREE.CylinderGeometry(rt, rb, h, o.seg || 12), mat, x, y, z, o);
const cone = (p, r, h, mat, x, y, z, o = {}) => mesh(p, new THREE.ConeGeometry(r, h, o.seg || 10), mat, x, y, z, o);
const sphere = (p, r, mat, x, y, z, o = {}) => mesh(p, new THREE.SphereGeometry(r, o.ws || 14, o.hs || 10), mat, x, y, z, o);
const plane = (p, w, h, mat, x, y, z, o = {}) => mesh(p, new THREE.PlaneGeometry(w, h, o.sx || 1, o.sy || 1), mat, x, y, z, o);
const sprite = (p, tex, color, x, y, z, scale, opacity = 1, additive = true) => {
  const m = new THREE.SpriteMaterial({ map: tex, color, transparent: true, opacity, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending, depthWrite: false, fog: !additive });
  const s = new THREE.Sprite(m); s.position.set(x, y, z); s.scale.setScalar(scale); p.add(s); return s;
};
function patternMat(kit, kind, color, rx, ry, o = {}) {
  const t = kit.tex(kind).clone(); t.needsUpdate = true; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rx, ry);
  return new THREE.MeshLambertMaterial({ map: t, color, ...o });
}
function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

// Merge all direct static meshes in a group per material → far fewer draw calls (same trick as anime_demo).
function mergeStatic(group, mergeGeometries) {
  group.updateMatrixWorld(true);
  const buckets = new Map();
  group.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh || o.userData.noMerge) return;
    const key = `${o.material.uuid}|${o.castShadow ? 1 : 0}|${o.receiveShadow ? 1 : 0}`;
    if (!buckets.has(key)) buckets.set(key, { mat: o.material, geos: [], meshes: [], cast: o.castShadow, recv: o.receiveShadow });
    const b = buckets.get(key);
    const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    b.geos.push(g.applyMatrix4(o.matrixWorld));
    b.meshes.push(o);
  });
  for (const b of buckets.values()) {
    for (const o of b.meshes) o.parent.remove(o);
    const geo = b.geos.length === 1 ? b.geos[0] : mergeGeometries(b.geos, false);
    const m = new THREE.Mesh(geo, b.mat); m.castShadow = b.cast; m.receiveShadow = b.recv; m.name = 'merged'; group.add(m);
  }
}

function createKit(env) {
  const group = new THREE.Group(); group.name = `env_${env.type}`;
  const statics = new THREE.Group(); statics.name = 'statics'; group.add(statics);
  const dyn = new THREE.Group(); dyn.name = 'dynamic'; group.add(dyn);
  const texCache = new Map();
  const kit = {
    env, group, statics, dyn, glowTex: makeGlowTexture('#ffffff'),
    tex(kind) { if (!texCache.has(kind)) texCache.set(kind, makePatternTexture(kind, 256)); return texCache.get(kind); },
    pat(kind, color, rx, ry, o) { return patternMat(kit, kind, color, rx, ry, o); },
    glyphMats: [], glows: [], fogSprites: [], particles: [], lights: [], props: {}, updaters: [],
  };
  return kit;
}
function addGlyph(kit, mat) { kit.glyphMats.push(mat); return mat; }
function addParticles(kit, opts) {
  const p = makeParticles(opts); p.points.userData.noMerge = true; kit.dyn.add(p.points); kit.particles.push(p); return p;
}

// Faded burgundy banner with a gold sun ring and a torn hem (shared by the kingdom square and throne hall).
function bannerTexture() {
  return canvasTex(128, 384, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    const zig = [[6, 0], [w - 6, 0], [w - 6, h - 92], [w - 24, h - 52], [w - 44, h - 86], [w - 66, h - 36], [w - 88, h - 74], [w - 108, h - 28], [6, h - 58]];
    g.fillStyle = '#4e1f2c';
    g.beginPath(); zig.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); g.fill();
    g.fillStyle = 'rgba(20,6,12,0.35)'; g.fillRect(6, 0, 14, h); g.fillRect(w - 22, 0, 16, h);
    g.fillStyle = 'rgba(255,190,140,0.08)'; g.fillRect(w * 0.46, 0, 10, h);
    g.fillStyle = '#a8863c'; g.fillRect(6, 0, w - 12, 14);
    g.strokeStyle = '#c9a34c'; g.lineWidth = 7; g.beginPath(); g.arc(w / 2, 132, 34, 0, Math.PI * 2); g.stroke();
    g.lineWidth = 4;
    for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; g.beginPath(); g.moveTo(w / 2 + Math.cos(a) * 44, 132 + Math.sin(a) * 44); g.lineTo(w / 2 + Math.cos(a) * 56, 132 + Math.sin(a) * 56); g.stroke(); }
    g.beginPath(); g.arc(w / 2, 132, 14, 0, Math.PI * 2); g.fillStyle = '#b8934a'; g.fill();
    g.fillStyle = 'rgba(20,6,12,0.4)'; for (let y = 190; y < h - 100; y += 34) g.fillRect(w / 2 - 2, y, 4, 16);
  });
}

// =====================================================================================================
// ANCIENT TEMPLE (night mystery / fantasy)
// =====================================================================================================
function buildTemple(kit) {
  const { statics: S, dyn: D, env } = kit;
  const has = (f) => env.features.includes(f);
  const stone = kit.pat('pavement', '#6b7386', 9, 8);
  const stoneDim = kit.pat('pavement', '#4a5164', 7, 7);
  const brick = kit.pat('brick', '#555b6c', 3, 2);
  const brickDark = kit.pat('brick', '#3f4556', 2, 2);
  const rough = kit.pat('asphalt', '#39404f', 9, 8);
  // ground: hall floor (top y=0) + exterior path
  box(S, 18, 0.4, 15.4, stone, 0, -0.2, 0.5);
  box(S, 20, 0.3, 14, rough, 0, -0.16, -13.0);
  // inlaid floor border strips (darker band along the axis)
  box(S, 3.3, 0.02, 13.5, stoneDim, 0, 0.005, 0.3);
  box(S, 0.14, 0.03, 13.5, kit.pat('plaster', '#7d879c', 1, 14), -1.7, 0.008, 0.3);
  box(S, 0.14, 0.03, 13.5, kit.pat('plaster', '#7d879c', 1, 14), 1.7, 0.008, 0.3);
  // threshold steps at the entrance
  box(S, 4.8, 0.12, 1.5, stoneDim, 0, 0.04, -5.9);
  box(S, 5.6, 0.08, 1.0, stoneDim, 0, 0.02, -6.9);
  // hall side walls
  box(S, 0.7, 6.4, 12.6, brick, -5.6, 3.2, -0.3);
  box(S, 0.7, 6.4, 12.6, brick, 5.6, 3.2, -0.3);
  box(S, 0.9, 0.22, 12.8, stoneDim, -5.55, 6.5, -0.3);
  box(S, 0.9, 0.22, 12.8, stoneDim, 5.55, 6.5, -0.3);
  // rear wall stubs so the hall reads as a ruin open to the night
  box(S, 1.6, 6.4, 0.7, brickDark, -4.6, 3.2, 6.0);
  box(S, 1.6, 6.4, 0.7, brickDark, 4.6, 3.2, 6.0);
  // ---- facade with the large entrance (doorway x -2.2..2.2, y 0..4.5) at z = -5.4
  if (has('large_entrance') || true) {
    box(S, 2.3, 6.9, 1.1, brick, -3.35, 3.45, -5.4);
    box(S, 2.3, 6.9, 1.1, brick, 3.35, 3.45, -5.4);
    box(S, 9.0, 2.1, 1.2, brickDark, 0, 5.55, -5.4);
    box(S, 9.4, 0.34, 1.45, stoneDim, 0, 6.75, -5.4);
    // doorway frame (carved stone)
    box(S, 0.42, 4.7, 1.35, stoneDim, -2.06, 2.35, -5.4);
    box(S, 0.42, 4.7, 1.35, stoneDim, 2.06, 2.35, -5.4);
    box(S, 4.9, 0.46, 1.4, stoneDim, 0, 4.42, -5.4);
    // carved columns on the pier fronts
    for (const sx of [-1, 1]) for (let i = 0; i < 3; i++) {
      const x = sx * (2.45 + i * 0.9);
      cyl(S, 0.25, 0.29, 6.5, stoneDim, x, 3.25, -4.8, { seg: 10 });
      box(S, 0.74, 0.26, 0.74, stoneDim, x, 6.6, -4.8);
      box(S, 0.74, 0.2, 0.74, stoneDim, x, 0.1, -4.8);
    }
    // broken crown blocks
    box(S, 1.2, 0.5, 1.0, brickDark, -2.9, 7.1, -5.5, { rz: 0.08 });
    box(S, 0.9, 0.42, 0.9, brickDark, 2.4, 7.06, -5.45, { rz: -0.12 });
    box(S, 0.6, 0.3, 0.6, brickDark, 3.5, 7.0, -5.6, { rz: 0.2 });
    // lintel glyph band
    const gm = addGlyph(kit, E('#7fd6ff', 2.0));
    for (let i = 0; i < 9; i++) box(D, 0.2, i % 2 ? 0.34 : 0.22, 0.05, gm, -1.6 + i * 0.4, 5.55, -4.79);
  }
  // ---- broken pillars
  if (has('broken_pillars')) {
    const pillars = [[-3.15, -3.8, 3.9], [3.15, -3.8, 2.2], [-3.15, -0.4, 5.4], [3.15, -0.4, 3.3], [-3.15, 3.0, 1.55], [3.15, 3.0, 2.9]];
    const rnd = rngOf(77);
    pillars.forEach(([x, z, h], i) => {
      box(S, 1.1, 0.32, 1.1, stoneDim, x, 0.16, z);
      box(S, 0.86, 0.2, 0.86, stoneDim, x, 0.42, z);
      cyl(S, 0.34, 0.38, h, stoneDim, x, 0.52 + h / 2, z, { seg: 12 });
      // jagged broken crown
      cone(S, 0.34, 0.55 + rnd() * 0.3, stoneDim, x, 0.52 + h + 0.26, z, { seg: 7, rz: (rnd() - 0.5) * 0.5, rx: (rnd() - 0.5) * 0.4 });
      cyl(S, 0.4, 0.4, 0.12, stoneDim, x, 0.52 + h - 0.22, z, { seg: 12 });
      if (i === 1 || i === 2) {
        // carved rune bands (emissive) on intact shafts
        const gm = addGlyph(kit, E('#6fc8ff', 1.9, { transparent: true, opacity: 0.9 }));
        plane(D, 0.34, 0.5, gm, x, 1.75, z + 0.375).userData.glyph = i;
      }
    });
    // fallen drums
    cyl(S, 0.36, 0.36, 0.72, stoneDim, -2.0, 0.36, -2.3, { rz: Math.PI / 2, ry: 0.4, seg: 12 });
    cyl(S, 0.36, 0.36, 0.66, stoneDim, 2.15, 0.36, 1.1, { rz: Math.PI / 2, ry: -0.5, seg: 12 });
    cyl(S, 0.36, 0.36, 0.5, stoneDim, 2.7, 0.36, 1.55, { rz: Math.PI / 2, ry: 0.2, seg: 12 });
  }
  // ---- altar
  if (has('altar')) {
    box(S, 2.7, 0.16, 1.5, stoneDim, 0, 0.08, -3.7);
    box(S, 1.75, 0.82, 0.82, stoneDim, 0, 0.57, -3.78);
    box(S, 2.0, 0.13, 0.98, stone, 0, 1.04, -3.78);
    const gm = addGlyph(kit, E('#7fe0ff', 2.1));
    for (let i = 0; i < 5; i++) box(D, 0.1, i % 2 ? 0.3 : 0.2, 0.04, gm, -0.5 + i * 0.25, 0.6, -3.36);
    // two ancient braziers / glyph stones on the altar top with cool glow
    for (const sx of [-0.72, 0.72]) {
      cyl(S, 0.09, 0.13, 0.3, stoneDim, sx, 1.25, -3.78, { seg: 8 });
      const orb = sphere(D, 0.075, E('#8fe6ff', 2.6), sx, 1.44, -3.78, { ws: 10, hs: 8 });
      orb.userData.noMerge = true;
      sprite(D, kit.glowTex, '#6fcfff', sx, 1.46, -3.78, 0.82, 0.42);
    }
  }
  // ---- glowing floor runes (ring)
  if (has('runes')) {
    const gm = addGlyph(kit, E('#6fd0ff', 1.9, { side: THREE.DoubleSide }));
    const cx = 0, cz = -1.6;
    const ring = new THREE.Group(); D.add(ring);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const r = 2.05;
      mesh(ring, new THREE.PlaneGeometry(0.16, i % 3 === 0 ? 0.42 : 0.28), gm, cx + Math.sin(a) * r, 0.025, cz + Math.cos(a) * r, { rx: -Math.PI / 2, rz: -a, cast: false });
    }
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2 + 0.2;
      const r = 1.72;
      mesh(ring, new THREE.PlaneGeometry(0.09, 0.2), gm, cx + Math.sin(a) * r, 0.025, cz + Math.cos(a) * r, { rx: -Math.PI / 2, rz: -a, cast: false });
    }
    kit.updaters.push((t) => { gm.opacity = 0.75 + 0.25 * Math.sin(t * 1.3); });
  }
  // ---- moon + drifting ground mist + dust
  const moon = sprite(D, kit.glowTex, '#cfe0ff', -5.2, 9.2, -18, 9.5, 0.42);
  sprite(D, kit.glowTex, '#9fc0ff', -5.2, 9.2, -18, 3.4, 0.9);
  for (let i = 0; i < 10; i++) {
    const r = rngOf(300 + i);
    const x = -4.5 + r() * 9, z = -6.4 + r() * 11, y = 0.25 + r() * 0.6;
    const s = sprite(D, kit.glowTex, i % 3 === 0 ? '#7f95c8' : '#8fa6d8', x, y, z, 4.2 + r() * 3.6, 0.085, false);
    s.userData.fog = { x, z, ph: r() * 6.28, sp: 0.08 + r() * 0.07, amp: 0.6 + r() * 0.5 };
    kit.fogSprites.push(s);
  }
  addParticles(kit, { kind: 'dust', count: 80, box: { min: [-4.2, 0.4, -5.2], max: [4.2, 5.2, 4.2] }, color: [0.72, 0.84, 1.1], size: 0.42, opacity: 0.55, speed: 0.45, seed: 11 });
  addParticles(kit, { kind: 'mist', count: 40, box: { min: [-4.2, 0.1, -6.2], max: [4.2, 1.5, 4.2] }, color: [0.42, 0.52, 0.84], size: 1.7, opacity: 0.2, speed: 0.5, seed: 5 });
  // ---- lights: glyph light in the doorway + altar bounce
  // Door glyph light sits above/outside the doorway (not in front of the far-end reveal spot — a point light
  // 1 m from a character's head blows the whole face past the bloom threshold).
  const doorLight = new THREE.PointLight('#6fa8ff', 14, 16, 1.8); doorLight.position.set(0, 5.8, -7.2); kit.group.add(doorLight); kit.lights.push(doorLight);
  const hallLight = new THREE.PointLight('#5d7fd8', 9, 12, 1.7); hallLight.position.set(0, 4.6, 1.6); kit.group.add(hallLight); kit.lights.push(hallLight);
  kit.lightFx = (tp) => { doorLight.intensity = 8.5 * tp.glyphGlow; hallLight.intensity = 3.6 * tp.glyphGlow; };
  kit.updaters.push((t) => { moon.material.opacity = 0.4 + 0.03 * Math.sin(t * 0.4); doorLight.intensity = 9 * (0.9 + 0.1 * Math.sin(t * 1.1)); });
  return { floorY: 0 };
}

// =====================================================================================================
// SMALL INTERIOR ROOM (dusk, emotional drama)
// =====================================================================================================
function buildInteriorRoom(kit) {
  const { statics: S, dyn: D, env } = kit;
  const has = (f) => env.features.includes(f);
  const wood = kit.pat('wood', '#8a5a3c', 6, 6);
  const woodDark = kit.pat('wood', '#4d3222', 3, 2);
  const plaster = kit.pat('plaster', '#c9a98c', 5, 3);
  const plasterWarm = kit.pat('plaster', '#d9b48f', 4, 3);
  const floorMat = kit.pat('wood', '#6e4630', 5, 5);
  // room shell: x -2.8..4.2, z -3.4..2.3, height 3.0 (open toward +z where the camera lives)
  box(S, 7.2, 0.2, 5.9, floorMat, 0.7, -0.1, -0.55);
  box(S, 7.4, 3.2, 0.25, plaster, 0.7, 1.6, -3.5);                 // back wall
  box(S, 0.25, 3.2, 6.0, plasterWarm, -2.92, 1.6, -0.55);          // left wall
  // right wall with doorway gap at z 0.2..1.45
  box(S, 0.25, 3.2, 3.55, plasterWarm, 4.2, 1.6, -1.62);
  box(S, 0.25, 3.2, 0.9, plasterWarm, 4.2, 1.6, 1.9);
  box(S, 0.25, 0.95, 1.25, plasterWarm, 4.2, 2.72, 0.82);          // lintel above the door
  box(S, 0.42, 1.0, 0.14, woodDark, 4.2, 2.22, 0.15); box(S, 0.42, 1.0, 0.14, woodDark, 4.2, 2.22, 1.5);
  box(S, 0.2, 2.3, 0.9, woodDark, 6.6, 1.15, 0.82);                // dark corridor beyond the door
  box(S, 2.6, 0.2, 2.4, woodDark, 5.5, -0.1, 0.82);
  box(S, 7.4, 0.22, 6.1, plaster, 0.7, 3.06, -0.5);                // ceiling
  // skirting boards
  box(S, 7.2, 0.16, 0.08, woodDark, 0.7, 0.08, -3.34);
  box(S, 0.08, 0.16, 5.8, woodDark, -2.76, 0.08, -0.55);
  // rug
  box(S, 2.9, 0.02, 2.1, kit.pat('plaster', '#7a3b3b', 2, 2), -0.2, 0.012, -0.7);
  // ---- window on the back wall (evening light)
  if (has('window') || true) {
    const sky = canvasTex(256, 256, (g, w, h) => {
      const gr = g.createLinearGradient(0, 0, 0, h);
      gr.addColorStop(0, '#2c2a5c'); gr.addColorStop(0.42, '#8a4a72'); gr.addColorStop(0.75, '#ff9a5e'); gr.addColorStop(1, '#ffd08a');
      g.fillStyle = gr; g.fillRect(0, 0, w, h);
      g.fillStyle = '#ffe9b0'; g.beginPath(); g.arc(176, 150, 26, 0, 6.3); g.fill();
      g.fillStyle = 'rgba(40,24,50,0.9)';
      g.fillRect(0, 196, 70, 60); g.fillRect(64, 176, 46, 80); g.fillRect(108, 204, 60, 52); g.fillRect(166, 186, 40, 70); g.fillRect(204, 168, 52, 88);
      g.fillStyle = 'rgba(255,220,150,0.85)';
      for (const [x, y] of [[20, 220], [86, 200], [128, 224], [190, 210], [228, 196]]) g.fillRect(x, y, 6, 8);
    });
    const wm = new THREE.MeshBasicMaterial({ map: sky, toneMapped: false }); wm.color.setRGB(1.25, 1.15, 1.12);
    mesh(S, new THREE.PlaneGeometry(1.7, 1.9), wm, 0.75, 1.72, -3.36);
    // frame + mullions
    const frame = kit.pat('wood', '#3c2416', 1, 1);
    box(S, 0.14, 2.12, 0.2, frame, -0.12, 1.72, -3.34); box(S, 0.14, 2.12, 0.2, frame, 1.62, 1.72, -3.34);
    box(S, 1.9, 0.14, 0.2, frame, 0.75, 2.72, -3.34); box(S, 2.0, 0.16, 0.28, frame, 0.75, 0.68, -3.3);
    box(S, 0.06, 1.9, 0.1, frame, 0.75, 1.72, -3.34); box(S, 1.7, 0.06, 0.1, frame, 0.75, 1.72, -3.34);
    // curtains
    const curtain = M('#7c2f3a'); const curtainB = M('#5f222d');
    plane(S, 0.42, 2.3, curtain, -0.36, 1.72, -3.2, { ry: 0.25 });
    box(S, 0.3, 2.3, 0.1, curtain, -0.36, 1.72, -3.22, { ry: 0.5 });
    box(S, 0.3, 2.3, 0.1, curtainB, 1.86, 1.72, -3.22, { ry: -0.5 });
    // warm evening light spilling from the window
    // (kept dim and high at the glass: the window acting spot is right next to where characters stand,
    //  so a "normal" point-light intensity here blows skin and clothes past the bloom threshold)
    const winLight = new THREE.PointLight('#ff9d5c', 1.4, 6.5, 1.6); winLight.position.set(0.75, 2.4, -3.15); kit.group.add(winLight); kit.lights.push(winLight);
    sprite(D, kit.glowTex, '#ff9a5e', 0.75, 1.72, -3.3, 1.7, 0.13);
  }
  // ---- table, chair, letter, lamp
  const topMat = kit.pat('wood', '#7a4a2c', 2, 1);
  box(S, 1.3, 0.07, 0.76, topMat, -1.05, 0.885, -0.75);
  for (const [dx, dz] of [[-0.56, -0.3], [0.56, -0.3], [-0.56, 0.3], [0.56, 0.3]]) box(S, 0.08, 0.85, 0.08, woodDark, -1.05 + dx, 0.425, -0.75 + dz);
  box(S, 1.1, 0.05, 0.56, woodDark, -1.05, 0.72, -0.75);
  if (has('chair')) {
    const cx = -0.32, cz = -0.3;
    box(S, 0.46, 0.05, 0.46, woodDark, cx, 0.47, cz);
    for (const [dx, dz] of [[-0.19, -0.19], [0.19, -0.19], [-0.19, 0.19], [0.19, 0.19]]) box(S, 0.05, 0.47, 0.05, woodDark, cx + dx, 0.235, cz + dz);
    box(S, 0.46, 0.5, 0.05, woodDark, cx + 0.2, 0.76, cz, { ry: 0.1 });
    box(S, 0.05, 0.52, 0.05, woodDark, cx + 0.19, 0.73, cz - 0.19); box(S, 0.05, 0.52, 0.05, woodDark, cx + 0.19, 0.73, cz + 0.19);
    box(S, 0.44, 0.04, 0.42, M('#8a3a3a'), cx, 0.5, cz);
  }
  // letter / card on the table
  {
    const g = new THREE.Group(); D.add(g);
    const paper = M('#f4e7c8', { emissive: '#6b4a20', emissiveIntensity: 0.35 });
    const card = box(g, 0.34, 0.012, 0.24, paper, 0, 0, 0, { ry: 0.32, cast: false });
    box(g, 0.26, 0.006, 0.012, M('#8a6a48'), 0, 0.01, 0.03, { ry: 0.32 });
    box(g, 0.2, 0.006, 0.01, M('#8a6a48'), 0, 0.01, -0.01, { ry: 0.32 });
    // wax seal
    cyl(g, 0.032, 0.032, 0.018, M('#b0202a', { emissive: '#7a1018', emissiveIntensity: 0.6 }), 0.07, 0.012, -0.045, { seg: 10 });
    g.position.set(-1.02, 0.928, -0.62);
    card.userData.noMerge = true;
    const glow = sprite(g, kit.glowTex, '#ffd58a', 0, 0.05, 0, 0.62, 0.4);
    kit.props.letter = { group: g, glow };
  }
  // lamp on the table
  {
    const bx = -1.42, bz = -0.82;
    const brass = M('#8a6a2e', { emissive: '#3a2a10', emissiveIntensity: 0.4 });
    cyl(S, 0.09, 0.12, 0.05, brass, bx, 0.945, bz, { seg: 12 });
    cyl(S, 0.025, 0.03, 0.3, brass, bx, 1.12, bz, { seg: 8 });
    const shade = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.5, 1.15, 0.62), toneMapped: false, side: THREE.DoubleSide });
    mesh(D, new THREE.CylinderGeometry(0.11, 0.2, 0.24, 14, 1, true), shade, bx, 1.36, bz).userData.noMerge = true;
    sprite(D, kit.glowTex, '#ffc878', bx, 1.34, bz, 0.8, 0.4);
    const lampLight = new THREE.PointLight('#ffbf7a', 0.95, 5.5, 1.5); lampLight.position.set(bx + 0.08, 1.44, bz + 0.08); kit.group.add(lampLight); kit.lights.push(lampLight);
    kit.lampLight = lampLight;
    kit.updaters.push((t) => { lampLight.intensity = 0.95 + 0.05 * Math.sin(t * 7.3) * Math.sin(t * 3.1); });
  }
  // shelves / books on the back wall + picture frame
  box(S, 1.1, 0.06, 0.24, woodDark, -1.75, 1.9, -3.3);
  box(S, 1.1, 0.06, 0.24, woodDark, -1.75, 1.45, -3.3);
  const books = ['#8c3b3b', '#3d5a80', '#c9a24a', '#4d6b4a', '#6a4a7a', '#b5653a'];
  books.forEach((c, i) => box(S, 0.07 + (i % 2) * 0.02, 0.26 + (i % 3) * 0.03, 0.18, M(c), -2.18 + i * 0.11, 2.06, -3.26));
  books.forEach((c, i) => box(S, 0.08, 0.24 + ((i + 1) % 3) * 0.03, 0.18, M(books[(i + 2) % 6]), -2.12 + i * 0.12, 1.6, -3.26));
  box(S, 0.62, 0.5, 0.05, woodDark, 2.85, 1.95, -3.36);
  box(S, 0.5, 0.38, 0.02, M('#c9b28a'), 2.85, 1.95, -3.32);
  // dust motes in the evening light
  addParticles(kit, { kind: 'dust', count: 46, box: { min: [-2.4, 0.5, -3.0], max: [3.6, 2.7, 1.6] }, color: [1.0, 0.82, 0.6], size: 0.34, opacity: 0.5, speed: 0.35, seed: 23 });
  // warm additive haze near the window
  for (let i = 0; i < 4; i++) {
    const r = rngOf(500 + i);
    const s = sprite(D, kit.glowTex, '#ffb070', -0.4 + r() * 2.4, 1.0 + r() * 1.0, -2.2 + r() * 1.6, 2.2 + r() * 1.2, 0.06, false);
    s.userData.fog = { x: s.position.x, z: s.position.z, ph: r() * 6.28, sp: 0.07, amp: 0.25 };
    kit.fogSprites.push(s);
  }
  kit.lightFx = () => { kit.lampLight.intensity = 0.95; };
  return { floorY: 0 };
}

// =====================================================================================================
// DESERTED TRAIN STATION (night suspense)
// =====================================================================================================
function buildTrainStation(kit) {
  const { statics: S, dyn: D, env } = kit;
  const has = (f) => env.features.includes(f);
  const pave = kit.pat('pavement', '#6a6f7d', 4, 24);
  const gravel = kit.pat('asphalt', '#2a2c35', 6, 26);
  const brick = kit.pat('brick', '#5a4a48', 6, 3);
  const plank = kit.pat('wood', '#5a3c28', 2, 1);
  const metal = M('#2b3240', { emissive: '#0b1018', emissiveIntensity: 0.4 });
  // platform: x -1.5..2.35, top y=0, z -26..8.5
  box(S, 3.85, 0.5, 34.5, pave, 0.42, -0.25, -8.75);
  // platform edge + yellow safety line
  box(S, 0.12, 0.06, 34.5, M('#d8b13a', { emissive: '#5a4210', emissiveIntensity: 0.5 }), -1.42, 0.02, -8.75);
  box(S, 0.1, 0.52, 34.5, M('#3a3f4c'), -1.5, -0.26, -8.75);
  // track bed on the left (y = -0.92)
  box(S, 7.5, 0.3, 70, gravel, -5.25, -1.08, -14);
  // rails
  const railMat = new THREE.MeshLambertMaterial({ color: '#9aa6bc', emissive: '#1c2436', emissiveIntensity: 0.6 });
  for (const rx of [-2.85, -4.28]) { box(S, 0.09, 0.14, 70, railMat, rx, -0.84, -14); box(S, 0.16, 0.05, 70, M('#3c2c26'), rx, -0.94, -14); }
  // sleepers via InstancedMesh (deterministic)
  {
    const geo = new THREE.BoxGeometry(2.5, 0.12, 0.24);
    const im = new THREE.InstancedMesh(geo, M('#2e2420'), 108);
    const m4 = new THREE.Matrix4();
    for (let i = 0; i < 108; i++) { m4.makeTranslation(-3.56, -0.99, 14 - i * 0.72); im.setMatrixAt(i, m4); }
    im.instanceMatrix.needsUpdate = true; im.receiveShadow = true; S.add(im);
  }
  // right side: station wall with windows + dark roof behind
  box(S, 0.5, 3.6, 16, brick, 2.55, 1.8, -2.2);
  box(S, 2.4, 0.4, 16.6, kit.pat('roof', '#3b3f52', 6, 1), 3.6, 3.75, -2.2);
  for (let i = 0; i < 5; i++) {
    const z = 4.6 - i * 3.1;
    box(S, 0.08, 1.5, 1.2, M('#131b2c', { emissive: '#1a2a48', emissiveIntensity: 0.9 }), 2.29, 1.75, z);
    box(S, 0.1, 1.62, 0.1, kit.pat('wood', '#3a2a22', 1, 1), 2.27, 1.75, z - 0.62); box(S, 0.1, 1.62, 0.1, kit.pat('wood', '#3a2a22', 1, 1), 2.27, 1.75, z + 0.62);
    box(S, 0.1, 0.1, 1.34, kit.pat('wood', '#3a2a22', 1, 1), 2.27, 2.52, z); box(S, 0.1, 0.1, 1.34, kit.pat('wood', '#3a2a22', 1, 1), 2.27, 0.98, z);
  }
  box(S, 0.12, 2.1, 1.1, M('#2c1f1a'), 2.28, 1.08, 6.2);
  // ---- canopy over the platform
  if (has('canopy') || true) {
    box(S, 3.7, 0.12, 17.5, kit.pat('roof', '#333a4c', 2, 8), 0.4, 4.1, -1.4, { rz: -0.035 });
    box(S, 3.8, 0.16, 0.24, metal, 0.4, 4.04, 7.2); box(S, 3.8, 0.16, 0.24, metal, 0.4, 4.1, -10.1);
    const posts = [[2.12, 6.4], [2.12, 2.0], [2.12, -2.4], [2.12, -6.8], [-1.25, 6.4], [-1.25, 2.0], [-1.25, -2.4], [-1.25, -6.8]];
    for (const [px, pz] of posts) { box(S, 0.12, 4.05, 0.12, metal, px, 2.02, pz); box(S, 0.24, 0.14, 0.24, metal, px, 0.07, pz); }
    // cross braces on the platform-side posts
    for (const pz of [6.4, 2.0, -2.4, -6.8]) box(S, 1.9, 0.08, 0.08, metal, 1.55, 3.86, pz);
    // hanging lamps under the canopy
    const lampPos = [[0.4, 7.0], [0.4, 1.6], [0.4, -3.8], [0.4, -9.2]];
    kit.lampGlows = [];
    for (const [lx, lz] of lampPos) {
      box(D, 0.03, 0.42, 0.03, metal, lx, 3.9, lz).userData.noMerge = true;
      box(D, 0.46, 0.12, 0.2, metal, lx, 3.64, lz).userData.noMerge = true;
      const em = E('#ffd9a0', 2.6); box(D, 0.34, 0.05, 0.14, em, lx, 3.57, lz).userData.noMerge = true;
      const gs = sprite(D, kit.glowTex, '#ffc880', lx, 3.5, lz, 1.55, 0.55); kit.lampGlows.push(gs);
    }
    const l1 = new THREE.PointLight('#ffcf8f', 6.5, 11, 1.9); l1.position.set(0.4, 3.5, 1.6); kit.group.add(l1); kit.lights.push(l1);
    const l2 = new THREE.PointLight('#ffcf8f', 6, 11, 1.9); l2.position.set(0.4, 3.5, -3.8); kit.group.add(l2); kit.lights.push(l2);
    kit.updaters.push((t) => {
      // one lamp flickers subtly, deterministic
      const fl = 0.82 + 0.18 * Math.sin(t * 23.0) * Math.sin(t * 7.7 + 1.0);
      l2.intensity = 6 * (0.9 + 0.1 * Math.sin(t * 31.0) * Math.sin(t * 5.3));
      kit.lampGlows[2].material.opacity = 0.5 * (0.75 + 0.25 * fl);
    });
  }
  // ---- station sign (backlit board with canvas text)
  {
    const signTex = canvasTex(512, 160, (g, w, h) => {
      g.fillStyle = '#101c33'; g.fillRect(0, 0, w, h);
      g.strokeStyle = '#d8e4ff'; g.lineWidth = 8; g.strokeRect(10, 10, w - 20, h - 20);
      g.fillStyle = '#eef4ff'; g.font = '900 64px Arial Black, Arial'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText('PLATFORM 9', w / 2, h * 0.42);
      g.font = '700 30px Arial'; g.fillStyle = '#9fb6e0';
      g.fillText('LAST SERVICE  ·  23:59', w / 2, h * 0.76);
    });
    const sm = new THREE.MeshBasicMaterial({ map: signTex, toneMapped: false }); sm.color.setRGB(1.1, 1.12, 1.25);
    const sx = 1.55, sz = -3.2;
    box(S, 0.1, 3.2, 0.1, metal, sx - 0.72, 1.6, sz); box(S, 0.1, 3.2, 0.1, metal, sx + 0.72, 1.6, sz);
    box(D, 1.74, 0.6, 0.1, metal, sx, 3.05, sz).userData.noMerge = true;
    mesh(D, new THREE.PlaneGeometry(1.62, 0.5), sm, sx, 3.05, sz + 0.06).userData.noMerge = true;
    mesh(D, new THREE.PlaneGeometry(1.62, 0.5), sm, sx, 3.05, sz - 0.06, { ry: Math.PI }).userData.noMerge = true;
    sprite(D, kit.glowTex, '#a9c6ff', sx, 3.05, sz + 0.2, 2.4, 0.22);
  }
  // ---- bench
  if (has('bench')) {
    const bx = 1.45, bz = 1.2;
    for (let i = 0; i < 4; i++) box(S, 0.14, 0.05, 1.9, plank, bx - 0.2 + i * 0.14, 0.52, bz);
    for (let i = 0; i < 3; i++) box(S, 0.05, 0.14, 1.9, plank, bx + 0.3, 0.72 + i * 0.16, bz, { rz: -0.12 });
    for (const dz of [-0.78, 0.78]) { box(S, 0.5, 0.52, 0.08, metal, bx + 0.03, 0.26, bz + dz); box(S, 0.08, 0.62, 0.08, metal, bx + 0.32, 0.8, bz + dz, { rz: -0.12 }); }
  }
  // ---- far end: platform lamps, signal, fog bank
  for (const [lx, lz] of [[1.9, -12.5], [-1.0, -16.5], [1.9, -20.5]]) {
    box(S, 0.12, 4.2, 0.12, metal, lx, 2.1, lz);
    box(S, 0.5, 0.1, 0.1, metal, lx - 0.22, 4.2, lz);
    box(D, 0.28, 0.16, 0.28, E('#ffd9a0', 2.4), lx - 0.42, 4.08, lz).userData.noMerge = true;
    sprite(D, kit.glowTex, '#ffc98a', lx - 0.42, 4.05, lz, 2.1, 0.5);
  }
  // distant signal: red glow at the vanishing point
  box(S, 0.14, 3.2, 0.14, metal, -3.56, 0.7, -24.5);
  const sig = sphere(D, 0.11, E('#ff3a30', 3.2), -3.56, 2.2, -24.4, { ws: 10, hs: 8 }); sig.userData.noMerge = true;
  const sigGlow = sprite(D, kit.glowTex, '#ff4a3a', -3.56, 2.2, -24.2, 2.6, 0.6);
  const sigLight = new THREE.PointLight('#ff4a3a', 8, 9, 1.8); sigLight.position.set(-3.2, 2.2, -23.2); kit.group.add(sigLight); kit.lights.push(sigLight);
  kit.updaters.push((t) => {
    const pulse = 0.55 + 0.45 * Math.pow(0.5 + 0.5 * Math.sin(t * 2.4), 3.0);
    sigGlow.material.opacity = 0.35 + 0.4 * pulse; sigLight.intensity = 5 + 5 * pulse;
  });
  // distant dark wall / tree line silhouettes at the end of the tracks
  box(S, 14, 5.5, 0.5, M('#0a0f1c'), -2, 2.2, -34);
  // fog sprites low along the platform + over the tracks
  for (let i = 0; i < 12; i++) {
    const r = rngOf(700 + i);
    const x = -5.5 + r() * 8.2, z = 6 - i * 2.6 + r() * 1.6, y = 0.3 + r() * 0.7;
    const s = sprite(D, kit.glowTex, '#7f95c8', x, y, z, 4.5 + r() * 3.5, 0.075, false);
    s.userData.fog = { x, z, ph: r() * 6.28, sp: 0.08 + r() * 0.06, amp: 0.5 + r() * 0.4 };
    kit.fogSprites.push(s);
  }
  addParticles(kit, { kind: 'mist', count: 46, box: { min: [-5.5, 0.1, -24], max: [2.4, 1.6, 7] }, color: [0.4, 0.5, 0.82], size: 1.7, opacity: 0.2, speed: 0.55, seed: 31 });
  addParticles(kit, { kind: 'dust', count: 40, box: { min: [-3, 0.6, -8], max: [2.4, 3.8, 6] }, color: [0.75, 0.8, 1.0], size: 0.36, opacity: 0.42, speed: 0.35, seed: 37 });
  kit.lightFx = () => {};
  return { floorY: 0 };
}

// =====================================================================================================
// RAINY CITY STREET (noir)
// =====================================================================================================
function buildCityStreet(kit) {
  const { statics: S, dyn: D, env } = kit;
  const has = (f) => env.features.includes(f);
  const asphalt = kit.pat('asphalt', '#2b334c', 6, 18);
  box(S, 9, 0.2, 60, asphalt, 0, -0.1, -14);
  // sidewalks
  for (const sx of [-3.85, 3.85]) { box(S, 1.6, 0.24, 60, kit.pat('pavement', '#4a5268', 2, 30), sx, -0.02, -14); }
  // building canyon
  const rnd = rngOf(19);
  for (let i = 0; i < 13; i++) {
    const z = 12 - i * 4.4;
    const hL = 9 + Math.floor(rnd() * 8) + (z < -16 ? 4 : 0), hR = 10 + Math.floor(rnd() * 7) + (z < -16 ? 3 : 0);
    const cL = ['#1e2538', '#242c44', '#1b2132'][i % 3], cR = ['#242c44', '#2a3350', '#1e2538'][(i + 1) % 3];
    box(S, 5.2, hL, 3.8, M(cL), -7.6, hL / 2, z);
    box(S, 5.2, hR, 3.8, M(cR), 7.6, hR / 2, z);
    // lit windows (emissive quads) facing the street
    for (let r = 0; r < Math.floor(hL / 2.1) - 1; r++) for (let c = 0; c < 3; c++) {
      if (rnd() < 0.42) {
        const warm = rnd() < 0.6;
        const m = E(warm ? '#ffcf8a' : '#9fc4ff', 1.25 + rnd() * 0.5);
        mesh(D, new THREE.PlaneGeometry(0.7, 1.1), m, -4.99, 2.2 + r * 2.1, z - 1.2 + c * 1.2, { ry: Math.PI / 2 }).userData.noMerge = true;
      }
      if (rnd() < 0.36) {
        const warm = rnd() < 0.5;
        const m = E(warm ? '#ffcf8a' : '#9fc4ff', 1.1 + rnd() * 0.5);
        mesh(D, new THREE.PlaneGeometry(0.7, 1.1), m, 4.99, 2.2 + r * 2.1, z - 1.2 + c * 1.2, { ry: -Math.PI / 2 }).userData.noMerge = true;
      }
    }
  }
  // far clock tower with lit dial
  box(S, 5, 26, 5, M('#2c3350'), 0, 13, -46);
  box(S, 6, 3.2, 4.2, M('#353d5e'), 0, 27.6, -45.8);
  const dialTex = canvasTex(256, 256, (g, s) => {
    const cx = s / 2, R = s / 2 - 6;
    const gr = g.createRadialGradient(cx, cx, 8, cx, cx, R); gr.addColorStop(0, '#fff7e2'); gr.addColorStop(0.7, '#f0cf92'); gr.addColorStop(1, '#b88b4e');
    g.fillStyle = gr; g.beginPath(); g.arc(cx, cx, R, 0, 6.3); g.fill();
    g.strokeStyle = '#2a1d10'; g.lineWidth = 8;
    for (let i = 0; i < 12; i++) { const a = (i / 12) * 6.283; g.beginPath(); g.moveTo(cx + Math.sin(a) * R * 0.86, cx - Math.cos(a) * R * 0.86); g.lineTo(cx + Math.sin(a) * R * 0.72, cx - Math.cos(a) * R * 0.72); g.stroke(); }
    g.fillStyle = '#1d150c'; g.fillRect(cx - 5, cx - R * 0.5, 10, R * 0.5); g.fillRect(cx - 4, cx - R * 0.72, 8, R * 0.72);
  });
  const dialMat = new THREE.MeshBasicMaterial({ map: dialTex, toneMapped: false }); dialMat.color.setRGB(1.15, 1.02, 0.8);
  mesh(D, new THREE.CircleGeometry(2.2, 36), dialMat, 0, 27.6, -43.68).userData.noMerge = true;
  sprite(D, kit.glowTex, '#ffd48a', 0, 27.6, -43.2, 6.0, 0.3);
  const towerLight = new THREE.PointLight('#ffe2ac', 22, 26, 1.7); towerLight.position.set(0, 27, -41.5); kit.group.add(towerLight); kit.lights.push(towerLight);
  // street lamps
  const lampPos = [[-3.2, 4.2], [3.2, -1.0], [-3.2, -6.5], [3.2, -12.5], [-3.2, -19], [3.2, -26]];
  for (const [lx, lz] of lampPos) {
    box(S, 0.14, 4.0, 0.14, M('#1d2236'), lx, 2.0, lz);
    box(S, 0.7, 0.1, 0.1, M('#1d2236'), lx * 0.9, 4.0, lz);
    box(D, 0.34, 0.26, 0.34, E('#ffc47a', 2.7), lx * 0.86, 3.9, lz).userData.noMerge = true;
    sprite(D, kit.glowTex, '#ffc47a', lx * 0.86, 3.88, lz, 1.7, 0.58);
  }
  for (const [lx, lz] of [[-3.0, 4.2], [3.0, -1.2], [-3.0, -12.5]]) { const pl = new THREE.PointLight('#ffcf8f', 8, 11, 1.9); pl.position.set(lx, 3.8, lz); kit.group.add(pl); kit.lights.push(pl); }
  // wet reflections: soft vertical additive streaks under the lamps
  for (const [lx, lz] of lampPos) {
    const m = new THREE.MeshBasicMaterial({ map: kit.glowTex, color: '#ffbf78', transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
    const p = mesh(D, new THREE.PlaneGeometry(0.9, 5.5), m, lx * 0.86, 0.03, lz + 1.2, { rx: -Math.PI / 2 }); p.userData.noMerge = true; p.renderOrder = 2;
  }
  // light rain ("rain" feature)
  if (has('rain')) {
    const N = 900, H = 16; const rndR = rngOf(1234);
    const base = new Float32Array(N * 2 * 3), aEnd = new Float32Array(N * 2), aSpeed = new Float32Array(N * 2), aLen = new Float32Array(N * 2), aSeed = new Float32Array(N * 2);
    for (let i = 0; i < N; i++) {
      const x = -8 + rndR() * 16, y = rndR() * H, z = -26 + rndR() * 36, sp = 12 + rndR() * 8, ln = 0.45 + rndR() * 0.5, sd = rndR();
      for (let k = 0; k < 2; k++) { const j = i * 2 + k; base[j * 3] = x; base[j * 3 + 1] = y; base[j * 3 + 2] = z; aEnd[j] = k; aSpeed[j] = sp; aLen[j] = ln; aSeed[j] = sd; }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(base.slice(), 3));
    geo.setAttribute('aBase', new THREE.BufferAttribute(base, 3));
    geo.setAttribute('aEnd', new THREE.BufferAttribute(aEnd, 1));
    geo.setAttribute('aSpeed', new THREE.BufferAttribute(aSpeed, 1));
    geo.setAttribute('aLen', new THREE.BufferAttribute(aLen, 1));
    const uTime = { value: 0 };
    const mat = new THREE.ShaderMaterial({
      uniforms: { uTime, uOpacity: { value: 0.3 }, uColor: { value: new THREE.Color(0.62, 0.72, 0.96) } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: `uniform float uTime; attribute vec3 aBase; attribute float aEnd; attribute float aSpeed; attribute float aLen; varying float vA;
        void main(){ vec3 p = vec3(aBase.x, mod(aBase.y - uTime * aSpeed, 16.0), aBase.z); p.y -= aEnd * aLen; p.x -= aEnd * 0.07; vA = 0.55 + 0.45 * sin(aBase.x * 3.1 + aBase.z); gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0); }`,
      fragmentShader: `uniform vec3 uColor; uniform float uOpacity; varying float vA; void main(){ gl_FragColor = vec4(uColor, uOpacity * (0.5 + 0.5 * vA)); }`,
    });
    const rain = new THREE.LineSegments(geo, mat); rain.frustumCulled = false; D.add(rain);
    kit.updaters.push((t) => { uTime.value = t; });
  }
  for (let i = 0; i < 8; i++) { const r = rngOf(900 + i); const s = sprite(D, kit.glowTex, '#5f78b8', -3 + r() * 6, 0.5 + r() * 0.5, -14 + r() * 20, 5 + r() * 4, 0.07, false); s.userData.fog = { x: s.position.x, z: s.position.z, ph: r() * 6.28, sp: 0.1, amp: 0.6 }; kit.fogSprites.push(s); }
  kit.lightFx = () => {};
  return { floorY: 0 };
}

// =====================================================================================================
// FOREST CLEARING (eerie dusk)
// =====================================================================================================
function buildForestClearing(kit) {
  const { statics: S, dyn: D, env } = kit;
  const has = (f) => env.features.includes(f);
  const ground = kit.pat('grass', '#3f6a44', 14, 14);
  box(S, 46, 0.3, 46, ground, 0, -0.15, 0);
  // ring of procedural pines + a few broadleaf cards
  const rnd = rngOf(101);
  const trunkMat = kit.pat('bark', '#4a3628', 1, 3);
  for (let i = 0; i < 34; i++) {
    const a = (i / 34) * Math.PI * 2 + rnd() * 0.12;
    const r = 7.4 + rnd() * 9.0;
    const x = Math.sin(a) * r, z = Math.cos(a) * r - 3.0;
    if (Math.abs(x) < 2.6 && z > -16 && z < 6) continue; // keep the central corridor + camera clear
    const h = 5.5 + rnd() * 5.5, tr = 0.22 + rnd() * 0.12;
    cyl(S, tr * 0.7, tr, h * 0.62, trunkMat, x, h * 0.31, z, { seg: 7 });
    const tone = ['#1d4a34', '#215a3c', '#194030', '#265a44'][i % 4];
    for (let l = 0; l < 3; l++) cone(S, (1.9 - l * 0.45) * (h / 8), h * 0.42, M(tone), x, h * 0.5 + l * h * 0.2, z, { seg: 8, ry: rnd() * 3 });
  }
  // rocks
  const rockMat = M('#5a6270', { flatShading: true });
  for (const [rx, rz, rs] of [[-1.6, -0.9, 0.55], [2.4, -2.2, 0.75], [-2.9, 2.2, 0.5], [3.1, 2.6, 0.4], [-0.9, -4.2, 0.65], [1.9, 1.9, 0.32], [-3.6, -2.8, 0.8]]) {
    mesh(S, new THREE.DodecahedronGeometry(rs, 0), rockMat, rx, rs * 0.55, rz, { ry: rx * 1.7, rz: 0.2, cast: true });
    mesh(S, new THREE.DodecahedronGeometry(rs * 0.5, 0), rockMat, rx + rs * 0.8, rs * 0.26, rz + rs * 0.3, { ry: rz, cast: true });
  }
  // bushes
  const bushMat = M('#2c5a3c', { flatShading: true });
  for (const [bx, bz, bs] of [[-3.4, 0.6, 0.7], [3.6, -0.6, 0.8], [-2.2, -3.4, 0.65], [2.7, 3.3, 0.7], [0.9, -5.4, 0.9], [-4.2, 3.8, 0.85]]) {
    mesh(S, new THREE.IcosahedronGeometry(bs, 1), bushMat, bx, bs * 0.6, bz, { sy: 0.8, ry: bx });
  }
  // ground mist + fireflies + moon
  for (let i = 0; i < 10; i++) { const r = rngOf(1100 + i); const s = sprite(D, kit.glowTex, '#7fa0c8', -5 + r() * 10, 0.4 + r() * 0.5, -7 + r() * 12, 4.5 + r() * 3.5, 0.075, false); s.userData.fog = { x: s.position.x, z: s.position.z, ph: r() * 6.28, sp: 0.1, amp: 0.7 }; kit.fogSprites.push(s); }
  sprite(D, kit.glowTex, '#cfe0ff', -6, 11, -22, 10, 0.35);
  addParticles(kit, { kind: 'fireflies', count: 46, box: { min: [-5, 0.3, -6], max: [5, 2.6, 4] }, color: [1.7, 1.9, 0.7], size: 0.42, opacity: 0.9, speed: 0.7, seed: 41 });
  addParticles(kit, { kind: 'mist', count: 36, box: { min: [-5, 0.1, -6], max: [5, 1.3, 4] }, color: [0.45, 0.6, 0.7], size: 1.7, opacity: 0.22, speed: 0.5, seed: 43 });
  const moonL = new THREE.PointLight('#8fb6ff', 10, 14, 1.8); moonL.position.set(0, 5, -4); kit.group.add(moonL); kit.lights.push(moonL);
  kit.lightFx = () => {};
  return { floorY: 0 };
}

// =====================================================================================================
// UNDERGROUND CHAMBER (ominous night)
// =====================================================================================================
function buildUndergroundChamber(kit) {
  const { statics: S, dyn: D, env } = kit;
  const has = (f) => env.features.includes(f);
  const sunOn = has('artificial_sun');
  const rock = kit.pat('asphalt', '#3a3f50', 8, 8);
  const rockDark = kit.pat('asphalt', '#262a38', 6, 6);
  box(S, 16, 0.4, 18, rock, 0, -0.2, -1);
  box(S, 16, 0.5, 10, rockDark, 0, 4.6, -2);                      // ceiling
  box(S, 0.8, 5.2, 10, rockDark, -6.6, 2.4, -2); box(S, 0.8, 5.2, 10, rockDark, 6.6, 2.4, -2);
  box(S, 11, 5.2, 0.8, rockDark, 0, 2.4, -7.0);                    // back wall
  box(S, 2.2, 5.2, 0.8, rockDark, -4.2, 2.4, 3.0); box(S, 2.2, 5.2, 0.8, rockDark, 4.2, 2.4, 3.0);
  // stalactites
  const rnd = rngOf(151);
  for (let i = 0; i < 22; i++) { const x = -5.6 + rnd() * 11.2, z = -6.4 + rnd() * 8.4, h = 0.5 + rnd() * 1.4; cone(S, 0.14 + rnd() * 0.26, h, rockDark, x, 4.35 - h / 2, z, { seg: 6, rx: Math.PI }); }
  // crystals (emissive octahedra + glow)
  const crysCols = ['#58c8ff', '#7f8cff', '#4fe0d0'];
  const crys = [[-3.4, -2.6, 1.5, 0.38], [-3.9, -3.4, 0.9, 0.28], [3.6, -1.4, 1.2, 0.32], [4.1, -2.2, 0.7, 0.24], [-2.6, 1.4, 0.8, 0.22], [2.9, 2.1, 0.9, 0.26], [0.2, -5.8, 1.8, 0.36]];
  crys.forEach(([x, z, h, r], i) => {
    const m = E(crysCols[i % 3], 1.9);
    mesh(D, new THREE.OctahedronGeometry(r, 0), m, x, h * 0.72, z, { sy: h / (r * 1.6), ry: i * 0.7, rz: 0.18 * ((i % 3) - 1) }).userData.noMerge = true;
    sprite(D, kit.glowTex, crysCols[i % 3], x, h * 0.75, z, 1.6 + h, 0.4);
  });
  // glowing rift on the back wall
  const riftMat = E('#6fe0ff', 2.2); mesh(D, new THREE.PlaneGeometry(0.36, 2.8), riftMat, 0, 2.0, -6.56).userData.noMerge = true;
  const riftGlow = sprite(D, kit.glowTex, '#58c8ff', 0, 2.0, -6.2, 5.2, 0.38);
  // puddle (dark glossy disc)
  const puddle = mesh(D, new THREE.CircleGeometry(1.5, 28), new THREE.MeshLambertMaterial({ color: '#14243c', emissive: '#0c2a48', emissiveIntensity: 0.8 }), 0.9, 0.015, -0.4, { rx: -Math.PI / 2 }); puddle.userData.noMerge = true;
  // shaft of blue light from the ceiling (replaced by the artificial sun's golden glow when one is present)
  if (!sunOn) {
    const shaft = new THREE.MeshBasicMaterial({ color: '#3f7fd0', transparent: true, opacity: 0.085, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
    cone(D, 1.7, 4.6, shaft, 0, 2.3, -1.6, { seg: 16, cast: false }).userData.noMerge = true;
  }
  // ---- old stone stair rising at the back-left to a dark doorway in the back wall
  if (has('stone_stairs')) {
    const stepMat = kit.pat('pavement', '#4a5064', 2, 1);
    for (let i = 0; i < 7; i++) box(S, 1.7, 0.32, 0.5, i % 2 ? stepMat : rock, -2.4, 0.16 + i * 0.3, -4.55 - i * 0.34);
    // low stepped stone balustrades on both sides of the stair
    for (let i = 0; i < 7; i += 2) { box(S, 0.16, 0.5, 0.56, rockDark, -3.33, 0.55 + i * 0.3, -4.55 - i * 0.34); box(S, 0.16, 0.5, 0.56, rockDark, -1.47, 0.55 + i * 0.3, -4.55 - i * 0.34); }
    box(S, 1.74, 2.2, 0.3, M('#03050b'), -2.4, 3.5, -6.62);
    sprite(D, kit.glowTex, '#5f9cff', -2.4, 3.3, -6.45, 2.6, 0.18);
  }
  // ---- giant artificial sun on a stone pedestal (golden orb, armillary rings, chains, warm glow)
  let sunOrb = null, sunGlowA = null, sunGlowB = null, sunLight = null;
  const armRings = [];
  if (sunOn) {
    const sx = 0, sy = 3.15, sz = -5.55;
    const goldM = M('#8a6a2c', { emissive: '#6a4a14', emissiveIntensity: 1.0 });
    // pedestal
    cyl(S, 1.05, 1.25, 0.28, rock, sx, 0.14, sz, { seg: 16 });
    cyl(S, 0.72, 0.95, 1.1, rockDark, sx, 0.83, sz, { seg: 12 });
    cyl(S, 0.86, 0.72, 0.22, rock, sx, 1.49, sz, { seg: 12 });
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      box(S, 0.1, 0.5, 0.1, goldM, sx + Math.sin(a) * 0.72, 1.68, sz + Math.cos(a) * 0.72);
    }
    // four chains from the ceiling holding the orb
    const UP = new THREE.Vector3(0, 1, 0);
    for (const [cx, cz] of [[-1.0, -0.7], [1.0, -0.7], [-1.0, 0.7], [1.0, 0.7]]) {
      const from = new THREE.Vector3(sx + cx * 1.1, 4.5, sz + cz * 0.9), to = new THREE.Vector3(sx + cx * 0.36, sy + 0.62, sz + cz * 0.3);
      const dir = to.clone().sub(from); const len = dir.length(); dir.normalize();
      const chain = mesh(S, new THREE.CylinderGeometry(0.024, 0.024, len, 5), M('#0f1220'), (from.x + to.x) / 2, (from.y + to.y) / 2, (from.z + to.z) / 2, { cast: false });
      chain.quaternion.setFromUnitVectors(UP, dir);
    }
    // the orb
    const sunTex = canvasTex(256, 256, (g, w, h) => {
      const gr = g.createRadialGradient(w * 0.42, h * 0.4, 8, w / 2, h / 2, w * 0.62);
      gr.addColorStop(0, '#fff6d8'); gr.addColorStop(0.35, '#ffd67a'); gr.addColorStop(0.72, '#ff9a3a'); gr.addColorStop(1, '#b24a12');
      g.fillStyle = gr; g.fillRect(0, 0, w, h);
      g.strokeStyle = 'rgba(255,244,210,0.32)'; g.lineWidth = 3;
      for (let i = 0; i < 9; i++) { g.beginPath(); g.ellipse(w * (0.25 + (i % 3) * 0.25), h * (0.25 + Math.floor(i / 3) * 0.25), 34 + (i % 4) * 10, 14 + (i % 3) * 6, i * 0.7, 0, 5.4); g.stroke(); }
    });
    const sunMat = new THREE.MeshBasicMaterial({ map: sunTex, toneMapped: false }); sunMat.color.setRGB(1.55, 1.2, 0.72);
    sunOrb = sphere(D, 0.86, sunMat, sx, sy, sz, { ws: 28, hs: 20 }); sunOrb.userData.noMerge = true;
    // armillary rings orbiting the orb
    const armMat = M('#b08a3c', { emissive: '#7a5518', emissiveIntensity: 1.1 });
    for (let i = 0; i < 3; i++) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(1.22 + i * 0.13, 0.045, 6, 40), armMat);
      ring.position.set(sx, sy, sz); ring.rotation.set(0.5 + i * 0.9, i * 0.7, i * 0.5); ring.userData.noMerge = true; ring.castShadow = false; ring.receiveShadow = false;
      D.add(ring); armRings.push({ mesh: ring, rx: 0.5 + i * 0.9, ry: i * 0.7, sp: 0.25 - i * 0.07 });
    }
    // warm glow layers + pool of light on the floor
    sunGlowA = sprite(D, kit.glowTex, '#ffcf6a', sx, sy, sz + 0.1, 5.6, 0.5);
    sunGlowB = sprite(D, kit.glowTex, '#ff9838', sx, sy, sz - 0.1, 9.5, 0.24);
    const pool = new THREE.Mesh(new THREE.CircleGeometry(3.4, 36), new THREE.MeshBasicMaterial({ map: kit.glowTex, color: '#ff9a3c', transparent: true, opacity: 0.3, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    pool.rotation.x = -Math.PI / 2; pool.position.set(sx, 0.035, sz + 1.9); pool.userData.noMerge = true; D.add(pool);
    // golden beam between pedestal and orb
    const beamMat = new THREE.MeshBasicMaterial({ color: '#ffb24a', transparent: true, opacity: 0.12, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide });
    cyl(D, 0.55, 0.8, 1.4, beamMat, sx, 2.2, sz, { seg: 16, cast: false }).userData.noMerge = true;
    // warm point light: high and behind the guardian's spot so it rims the creature without blowing out skin
    sunLight = new THREE.PointLight('#ffb552', 6.5, 20, 1.8); sunLight.position.set(sx, sy + 0.2, sz + 0.7); kit.group.add(sunLight); kit.lights.push(sunLight);
    const spill = new THREE.PointLight('#ff9e4a', 2.4, 9, 1.9); spill.position.set(0, 1.4, -2.0); kit.group.add(spill); kit.lights.push(spill);
  }
  // mist + dust
  for (let i = 0; i < 8; i++) { const r = rngOf(1300 + i); const s = sprite(D, kit.glowTex, '#5f80c0', -4.5 + r() * 9, 0.3 + r() * 0.5, -5.5 + r() * 7, 4 + r() * 3, 0.08, false); s.userData.fog = { x: s.position.x, z: s.position.z, ph: r() * 6.28, sp: 0.09, amp: 0.6 }; kit.fogSprites.push(s); }
  addParticles(kit, { kind: 'mist', count: 40, box: { min: [-4.5, 0.1, -5.5], max: [4.5, 1.5, 2.5] }, color: [0.4, 0.6, 0.95], size: 1.7, opacity: 0.2, speed: 0.5, seed: 51 });
  addParticles(kit, { kind: 'dust', count: 50, box: { min: [-4, 0.5, -5], max: [4, 3.8, 2] }, color: [0.6, 0.85, 1.1], size: 0.4, opacity: 0.5, speed: 0.4, seed: 53 });
  const riftLight = new THREE.PointLight('#5fc8ff', 16, 14, 1.8); riftLight.position.set(0, 2.4, -5.6); kit.group.add(riftLight); kit.lights.push(riftLight);
  kit.updaters.push((t) => {
    riftGlow.material.opacity = sunOn ? 0.1 : 0.32 + 0.08 * Math.sin(t * 1.7);
    riftLight.intensity = sunOn ? 2.2 : 15 + 3 * Math.sin(t * 1.7);
    if (sunOn) {
      sunOrb.rotation.y = t * 0.16;
      for (const r of armRings) { r.mesh.rotation.x = r.rx + t * r.sp; r.mesh.rotation.y = r.ry + t * r.sp * 0.7; }
      sunGlowA.material.opacity = 0.46 + 0.06 * Math.sin(t * 1.9);
      sunGlowB.material.opacity = 0.22 + 0.035 * Math.sin(t * 1.3 + 0.7);
      sunLight.intensity = 6.5 + 0.6 * Math.sin(t * 1.9);
    }
  });
  kit.lightFx = () => {};
  return { floorY: 0 };
}

// =====================================================================================================
// SUNLESS KINGDOM SQUARE (night, melancholic fantasy)
// =====================================================================================================
function buildSunlessKingdom(kit) {
  const { statics: S, dyn: D, env } = kit;
  const has = (f) => env.features.includes(f);
  const rnd = rngOf(4242);
  const cobble = kit.pat('pavement', '#3a4158', 10, 12);
  const cobbleDark = kit.pat('pavement', '#2c3246', 8, 8);
  const wallBrick = kit.pat('brick', '#343b54', 6, 5);
  const wallDark = kit.pat('brick', '#272d42', 8, 4);
  const roofMat = M('#1b2032');
  const iron = M('#161a26');
  const stone = kit.pat('plaster', '#4a5268', 4, 6);
  const wallZ = -9.6;
  // ---- ground + inlaid plaza around the sun monument
  box(S, 22, 0.4, 26, cobble, 0, -0.2, -2);
  box(S, 3.2, 0.03, 15, cobbleDark, 0, 0.006, -2);
  cyl(S, 2.6, 2.6, 0.04, cobbleDark, -2.9, 0.02, -4.8, { seg: 36 });
  cyl(S, 2.0, 2.0, 0.05, kit.pat('plaster', '#4d566e', 3, 3), -2.9, 0.026, -4.8, { seg: 36 });
  // ---- citadel wall + gate
  box(S, 5.8, 9.6, 1.3, wallBrick, -4.9, 4.8, wallZ);
  box(S, 5.8, 9.6, 1.3, wallBrick, 4.9, 4.8, wallZ);
  box(S, 4.0, 4.2, 1.3, wallBrick, 0, 7.5, wallZ);
  for (let i = 0; i < 10; i++) box(S, 0.9, 0.62, 1.3, wallDark, -8.1 + i * 1.8, 9.9, wallZ);
  // gate frame
  box(S, 0.5, 5.7, 1.6, stone, -2.25, 2.85, wallZ + 0.2);
  box(S, 0.5, 5.7, 1.6, stone, 2.25, 2.85, wallZ + 0.2);
  box(S, 5.3, 0.5, 1.6, stone, 0, 5.72, wallZ + 0.2);
  box(S, 5.9, 0.28, 1.75, wallDark, 0, 6.12, wallZ + 0.2);
  // the great closed doors (iron-bound dark timber)
  const doorMat = kit.pat('wood', '#2a2634', 3, 5);
  box(S, 1.98, 5.4, 0.2, doorMat, -1.0, 2.7, wallZ + 0.12);
  box(S, 1.98, 5.4, 0.2, doorMat, 1.0, 2.7, wallZ + 0.12);
  for (const y of [0.9, 2.1, 3.3, 4.5]) box(S, 4.02, 0.14, 0.08, iron, 0, y, wallZ + 0.24);
  box(S, 0.1, 5.4, 0.12, iron, 0, 2.7, wallZ + 0.25);
  // sun emblem on the doors: a hollow gold ring where the sun used to be
  const bronze = M('#8a6a2c', { emissive: '#4a3210', emissiveIntensity: 0.8 });
  mesh(S, new THREE.TorusGeometry(0.86, 0.085, 8, 36), bronze, 0, 3.35, wallZ + 0.3, { cast: false });
  for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2, r = 1.12; box(S, 0.075, 0.34, 0.07, bronze, Math.sin(a) * r, 3.35 + Math.cos(a) * r, wallZ + 0.3, { rz: -a }); }
  mesh(S, new THREE.CircleGeometry(0.78, 28), M('#05060c'), 0, 3.35, wallZ + 0.26, { cast: false });
  box(S, 4.2, 5.5, 0.6, M('#04050a'), 0, 2.75, wallZ - 0.9);
  // flanking towers with dim blue-lit slit windows
  for (const sx of [-1, 1]) {
    const tx = sx * 6.1, tz = -9.0;
    cyl(S, 1.45, 1.7, 12.5, kit.pat('brick', '#3a425c', 4, 8), tx, 6.25, tz, { seg: 14 });
    for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; box(S, 0.5, 0.55, 0.5, wallDark, tx + Math.sin(a) * 1.36, 12.75, tz + Math.cos(a) * 1.36); }
    cone(S, 1.7, 2.5, roofMat, tx, 14.2, tz, { seg: 14 });
    const slit = E('#7fa8ff', 1.2);
    box(D, 0.24, 0.95, 0.06, slit, tx, 7.4, tz + 1.58).userData.noMerge = true;
    box(D, 0.24, 0.95, 0.06, slit, tx, 9.6, tz + 1.52).userData.noMerge = true;
    sprite(D, kit.glowTex, '#7fa8ff', tx, 7.4, tz + 1.72, 1.5, 0.26);
    sprite(D, kit.glowTex, '#7fa8ff', tx, 9.6, tz + 1.68, 1.5, 0.22);
  }
  // ---- old houses along both sides (a few dim windows still lit)
  const houses = [
    [-6.4, 4.6, 3.6, 5.2, '#39425c'], [-6.5, 0.8, 3.5, 6.2, '#333b52'], [-6.4, -2.9, 3.7, 4.6, '#3c4258'],
    [6.4, 3.8, 3.6, 5.6, '#353d56'], [6.5, 0.0, 3.5, 4.8, '#3c435c'], [6.4, -3.7, 3.7, 5.8, '#31384e'],
  ];
  houses.forEach(([hx, hz, hw, hh, col]) => {
    box(S, hw, hh, 3.6, kit.pat('plaster', col, 3, 3), hx, hh / 2, hz);
    box(S, hw + 0.5, 0.42, 4.1, roofMat, hx, hh + 0.21, hz);
    box(S, hw - 0.35, 0.42, 3.3, roofMat, hx, hh + 0.63, hz);
    box(S, hw - 1.2, 0.42, 2.5, roofMat, hx, hh + 1.05, hz);
    box(S, 0.42, 1.3, 0.42, wallDark, hx + (hx < 0 ? -0.9 : 0.9), hh + 1.5, hz - 0.6);
    const wx = hx < 0 ? hx + hw / 2 + 0.014 : hx - hw / 2 - 0.014;
    const ry = hx < 0 ? Math.PI / 2 : -Math.PI / 2;
    const fxo = hx < 0 ? -0.02 : 0.02;
    for (let r = 0; r < 2; r++) for (let c = 0; c < 2; c++) {
      const wy = 1.85 + r * 1.85, wz = hz - 0.78 + c * 1.56;
      const lit = rnd() < 0.34;
      if (lit) {
        const warm = rnd() < 0.72;
        plane(D, 0.52, 0.86, E(warm ? '#ffbe78' : '#86a8ff', warm ? 1.05 : 0.95), wx, wy, wz, { ry }).userData.noMerge = true;
        sprite(D, kit.glowTex, warm ? '#ffb060' : '#7f9cff', wx + fxo * 4, wy, wz, 1.25, 0.22);
      } else {
        plane(S, 0.52, 0.86, M('#0a0d18'), wx, wy, wz, { ry });
      }
      box(S, 0.1, 0.1, 0.66, roofMat, wx + fxo, wy + 0.48, wz);
      box(S, 0.1, 0.1, 0.66, roofMat, wx + fxo, wy - 0.48, wz);
    }
  });
  // ---- broken golden sundial ring (the sun that vanished) on a stone pedestal at the left of the square
  if (has('sun_monument')) {
    const mx = -2.9, mz = -4.8;
    cyl(S, 1.2, 1.3, 0.24, stone, mx, 0.12, mz, { seg: 8 });
    cyl(S, 0.98, 1.08, 0.22, stone, mx, 0.35, mz, { seg: 12 });
    box(S, 0.86, 0.42, 0.86, stone, mx, 0.67, mz);
    box(S, 0.6, 1.05, 0.6, stone, mx, 1.4, mz);
    box(S, 0.86, 0.2, 0.86, stone, mx, 2.02, mz);
    const ring = new THREE.Group(); ring.position.set(mx + 0.2, 2.95, mz + 0.05); ring.rotation.set(0.04, 0.32, 0); S.add(ring);
    const ringMat = M('#7a5f2e', { emissive: '#5a3f16', emissiveIntensity: 0.7 });
    mesh(ring, new THREE.TorusGeometry(0.95, 0.12, 9, 34, Math.PI * 1.55), ringMat, 0, 0, 0, { rz: 1.6 });
    for (let i = 0; i < 9; i++) {
      const a = 1.78 + i * (4.5 / 8), r = 1.24;
      box(ring, 0.07, 0.3, 0.07, ringMat, Math.cos(a) * r, Math.sin(a) * r, 0, { rz: a - Math.PI / 2 });
    }
    sprite(D, kit.glowTex, '#8fa8ff', mx + 0.2, 2.95, mz - 0.3, 3.4, 0.12);
  }
  // ---- tattered banners (two flank the gate, two hang from poles in the square)
  const banMat = new THREE.MeshLambertMaterial({ map: bannerTexture(), transparent: true, alphaTest: 0.35, side: THREE.DoubleSide, emissive: '#3a1420', emissiveIntensity: 0.55 });
  const banners = [];
  for (const [bx, by, bz, bw, bh] of [[-3.5, 5.5, wallZ + 0.82, 0.9, 2.6], [3.5, 5.5, wallZ + 0.82, 0.9, 2.6]]) {
    box(S, 1.1, 0.07, 0.07, iron, bx, by + bh / 2 + 0.05, bz);
    const b = plane(D, bw, bh, banMat, bx, by, bz, { cast: false }); b.userData.noMerge = true; banners.push({ mesh: b, ph: bx * 0.7 });
  }
  for (const [px, pz] of [[-3.9, 2.6], [3.9, 2.6]]) {
    cyl(S, 0.05, 0.07, 4.9, iron, px, 2.45, pz, { seg: 6 });
    box(S, 1.0, 0.06, 0.06, iron, px, 4.86, pz);
    const b = plane(D, 0.72, 2.0, banMat, px, 3.82, pz + 0.01, { cast: false }); b.userData.noMerge = true; banners.push({ mesh: b, ph: pz + px });
  }
  // ---- cold braziers
  const flames = [];
  const braziers = [[-2.3, 1.9], [2.3, 1.9], [-2.1, -6.3], [2.1, -6.3]];
  braziers.forEach(([bx, bz], i) => {
    cyl(S, 0.1, 0.16, 0.95, stone, bx, 0.475, bz, { seg: 8 });
    cyl(S, 0.3, 0.17, 0.24, iron, bx, 1.05, bz, { seg: 10 });
    const g1 = sprite(D, kit.glowTex, '#6f9cff', bx, 1.4, bz, 1.5, 0.5);
    const g2 = sprite(D, kit.glowTex, '#d6e4ff', bx, 1.36, bz, 0.55, 0.85);
    flames.push({ g1, g2, ph: i * 1.9, base: i === 0 || i === 1 ? 1.6 : 1.2 });
  });
  // ---- moon, drifting fog, particles
  const moonA = sprite(D, kit.glowTex, '#bcd0ff', -6.5, 12.6, -30, 11.5, 0.28);
  sprite(D, kit.glowTex, '#e6efff', -6.5, 12.6, -30, 3.0, 0.85);
  for (let i = 0; i < 12; i++) {
    const r = rngOf(700 + i);
    const x = -5.5 + r() * 11, z = -8.6 + r() * 12, y = 0.25 + r() * 0.6;
    const s = sprite(D, kit.glowTex, i % 3 === 0 ? '#6f86c0' : '#7f97cf', x, y, z, 4.4 + r() * 3.8, 0.085, false);
    s.userData.fog = { x, z, ph: r() * 6.28, sp: 0.08 + r() * 0.06, amp: 0.6 + r() * 0.5 };
    kit.fogSprites.push(s);
  }
  addParticles(kit, { kind: 'mist', count: 46, box: { min: [-5, 0.1, -8.6], max: [5, 1.6, 5] }, color: [0.42, 0.52, 0.84], size: 1.8, opacity: 0.2, speed: 0.5, seed: 31 });
  addParticles(kit, { kind: 'dust', count: 40, box: { min: [-4.5, 0.4, -7], max: [4.5, 4.5, 4] }, color: [0.62, 0.72, 1.0], size: 0.4, opacity: 0.4, speed: 0.4, seed: 37 });
  // ---- lights: gate wash (high + behind the far spot), square fill, two brazier lights
  const gateLight = new THREE.PointLight('#6f8cff', 7.5, 18, 1.8); gateLight.position.set(0, 7.0, -8.2); kit.group.add(gateLight); kit.lights.push(gateLight);
  const squareLight = new THREE.PointLight('#5f78c8', 4.2, 13, 1.9); squareLight.position.set(0, 5.2, 0.8); kit.group.add(squareLight); kit.lights.push(squareLight);
  const brazLights = [];
  for (const [bx, bz] of braziers.slice(0, 2)) { const pl = new THREE.PointLight('#6f9cff', 2.3, 8, 1.9); pl.position.set(bx, 1.6, bz); kit.group.add(pl); kit.lights.push(pl); brazLights.push(pl); }
  kit.lightFx = () => {};
  kit.updaters.push((t) => {
    for (const f of flames) {
      const fl = 0.86 + 0.14 * Math.sin(t * 6.1 + f.ph) * Math.sin(t * 2.7 + f.ph * 1.7);
      f.g1.material.opacity = 0.5 * fl; f.g1.scale.setScalar(f.base * (0.92 + 0.1 * fl));
      f.g2.material.opacity = 0.85 * fl;
    }
    for (const b of banners) { b.mesh.rotation.x = 0.055 * Math.sin(t * 0.9 + b.ph); b.mesh.rotation.y = 0.03 * Math.sin(t * 0.6 + b.ph * 1.3); }
    brazLights.forEach((pl, i) => { pl.intensity = 2.3 * (0.85 + 0.15 * Math.sin(t * 6.1 + flames[i].ph) * Math.sin(t * 2.7 + flames[i].ph * 1.7)); });
    moonA.material.opacity = 0.28 + 0.025 * Math.sin(t * 0.35);
  });
  return { floorY: 0 };
}

// =====================================================================================================
// OLD THRONE HALL (night, ominous royal hall)
// =====================================================================================================
function buildThroneHall(kit) {
  const { statics: S, dyn: D, env } = kit;
  const has = (f) => env.features.includes(f);
  const floor = kit.pat('pavement', '#3f465c', 8, 8);
  const wall = kit.pat('brick', '#3a4158', 6, 6);
  const wallDark = kit.pat('brick', '#272c40', 4, 6);
  const stone = kit.pat('plaster', '#56607a', 3, 6);
  const stoneDark = kit.pat('plaster', '#3f4860', 2, 5);
  const gold = M('#b08a3c', { emissive: '#4a3512', emissiveIntensity: 0.7 });
  const iron = M('#141824');
  // shell
  box(S, 15, 0.4, 14.6, floor, 0, -0.2, -0.6);
  box(S, 15, 8.6, 0.8, wall, 0, 4.3, -7.2);
  box(S, 0.8, 8.6, 14.6, wall, -7.0, 4.3, -0.6);
  box(S, 0.8, 8.6, 14.6, wall, 7.0, 4.3, -0.6);
  box(S, 15, 0.5, 14.8, wallDark, 0, 8.75, -0.6);
  for (let i = 0; i < 5; i++) box(S, 14.2, 0.26, 0.36, wallDark, 0, 8.3, 4.6 - i * 2.9);
  // aisle carpet with gold borders
  box(S, 1.9, 0.025, 9.6, kit.pat('plaster', '#4a1d2c', 2, 8), 0, 0.013, -1.4);
  box(S, 0.1, 0.032, 9.6, gold, -0.82, 0.016, -1.4); box(S, 0.1, 0.032, 9.6, gold, 0.82, 0.016, -1.4);
  // colonnade
  for (const sx of [-1, 1]) for (const pz of [3.4, 1.0, -1.4, -3.8]) {
    const px = sx * 3.3;
    box(S, 0.92, 0.34, 0.92, stoneDark, px, 0.17, pz);
    box(S, 0.76, 0.2, 0.76, stoneDark, px, 0.44, pz);
    cyl(S, 0.27, 0.31, 7.0, stone, px, 4.04, pz, { seg: 12 });
    box(S, 0.78, 0.22, 0.78, stoneDark, px, 7.62, pz);
    box(S, 0.98, 0.24, 0.98, stoneDark, px, 7.85, pz);
  }
  // tall moonlit windows flanking the throne (back wall) + shafts of cold light
  const winTex = canvasTex(192, 384, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, '#0c1734'); gr.addColorStop(0.45, '#21407e'); gr.addColorStop(0.8, '#5f8fd8'); gr.addColorStop(1, '#9fc2ff');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(220,235,255,0.75)'; g.beginPath(); g.arc(w * 0.5, h * 0.3, 30, 0, 6.3); g.fill();
    g.fillStyle = 'rgba(8,14,34,0.9)'; g.beginPath(); g.moveTo(0, h); g.lineTo(0, h * 0.82); g.lineTo(w * 0.3, h * 0.76); g.lineTo(w * 0.55, h * 0.84); g.lineTo(w * 0.8, h * 0.78); g.lineTo(w, h * 0.85); g.lineTo(w, h); g.fill();
  });
  const winMat = new THREE.MeshBasicMaterial({ map: winTex, toneMapped: false }); winMat.color.setRGB(0.82, 0.9, 1.05);
  const shaftMat = new THREE.MeshBasicMaterial({ color: '#5f8fd8', transparent: true, opacity: 0.07, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
  for (const wx of [-3.05, 3.05]) {
    plane(S, 1.25, 3.5, winMat, wx, 4.55, -6.79);
    box(S, 0.16, 3.9, 0.22, stoneDark, wx - 0.72, 4.55, -6.76); box(S, 0.16, 3.9, 0.22, stoneDark, wx + 0.72, 4.55, -6.76);
    box(S, 1.62, 0.18, 0.24, stoneDark, wx, 2.72, -6.76); box(S, 1.5, 0.18, 0.24, stoneDark, wx, 6.38, -6.76);
    box(S, 1.0, 0.2, 0.24, stoneDark, wx, 6.66, -6.76); box(S, 0.56, 0.2, 0.24, stoneDark, wx, 6.9, -6.76);
    box(S, 0.05, 3.5, 0.08, iron, wx, 4.55, -6.74); box(S, 1.25, 0.05, 0.08, iron, wx, 4.55, -6.74); box(S, 1.25, 0.05, 0.08, iron, wx, 5.5, -6.74);
    plane(D, 1.3, 5.7, shaftMat, wx, 3.2, -5.4, { rx: -0.52, cast: false }).userData.noMerge = true;
    sprite(D, kit.glowTex, '#7fa8ff', wx, 4.5, -6.6, 3.2, 0.16);
  }
  // banners (back wall beside the windows + side walls)
  const banMat = new THREE.MeshLambertMaterial({ map: bannerTexture(), transparent: true, alphaTest: 0.35, side: THREE.DoubleSide, emissive: '#3a1420', emissiveIntensity: 0.55 });
  const banners = [];
  for (const [bx, by, bz, bw, bh, ry] of [[-5.1, 5.1, -6.76, 0.95, 2.7, 0], [5.1, 5.1, -6.76, 0.95, 2.7, 0], [-6.56, 5.0, 1.2, 0.85, 2.4, Math.PI / 2], [-6.56, 5.0, -2.6, 0.85, 2.4, Math.PI / 2], [6.56, 5.0, 1.2, 0.85, 2.4, -Math.PI / 2], [6.56, 5.0, -2.6, 0.85, 2.4, -Math.PI / 2]]) {
    const b = plane(D, bw, bh, banMat, bx, by, bz, { ry, cast: false }); b.userData.noMerge = true; banners.push({ mesh: b, ph: bx + bz, baseRy: ry });
    if (ry === 0) box(S, bw + 0.22, 0.07, 0.07, iron, bx, by + bh / 2 + 0.05, bz);
  }
  // low step in front of the throne + stone throne (centred on the back wall)
  // The backrest is deliberately LOW and the throne has no tall posts: the over-the-shoulder reverse camera
  // sits ~1 m behind a seated listener at eye height, so a tall slab or pillar there would block that shot.
  // The gold sun ring floats on a slim iron rod behind the seat instead (reads as a halo above the crown).
  if (has('throne') || true) {
    box(S, 1.62, 0.38, 1.12, stoneDark, 0, 0.19, -4.64);
    box(S, 1.32, 0.14, 0.9, stone, 0, 0.43, -4.62);
    box(S, 1.06, 0.06, 0.74, kit.pat('plaster', '#6a2230', 2, 2), 0, 0.53, -4.62);
    box(S, 1.32, 0.56, 0.16, stone, 0, 0.8, -5.04);
    box(S, 1.32, 0.08, 0.2, gold, 0, 1.1, -5.04);
    for (const sx of [-1, 1]) {
      // armrests with gold caps and front finials
      box(S, 0.17, 0.64, 0.94, stone, sx * 0.7, 0.72, -4.6);
      box(S, 0.21, 0.08, 0.98, gold, sx * 0.7, 1.07, -4.6);
      sphere(S, 0.085, gold, sx * 0.7, 1.16, -4.22, { ws: 10, hs: 8 });
      // slim back post at the outer corner of the backrest
      box(S, 0.1, 0.7, 0.1, stoneDark, sx * 0.62, 1.2, -5.04);
      sphere(S, 0.06, gold, sx * 0.62, 1.58, -5.04, { ws: 8, hs: 6 });
    }
    // iron rod + gold sun ring hovering above the seated king (halo behind the crown)
    cyl(S, 0.028, 0.036, 1.55, iron, 0, 1.68, -5.1, { seg: 8 });
    mesh(S, new THREE.TorusGeometry(0.42, 0.05, 8, 28), gold, 0, 2.42, -5.02, { cast: false });
    sphere(S, 0.1, gold, 0, 2.42, -5.02, { ws: 10, hs: 8 });
    for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; box(S, 0.045, 0.17, 0.04, gold, Math.sin(a) * 0.56, 2.42 + Math.cos(a) * 0.56, -5.02, { rz: -a }); }
  }
  // two candle stands beside the throne (small warm glow, low intensity so skin never blows out)
  const candleLights = [];
  for (const sx of [-1, 1]) {
    const cx = sx * 2.35, cz = -4.05;
    cyl(S, 0.18, 0.26, 0.1, iron, cx, 0.05, cz, { seg: 8 });
    cyl(S, 0.035, 0.055, 1.5, iron, cx, 0.8, cz, { seg: 6 });
    box(S, 0.3, 0.05, 0.3, iron, cx, 1.57, cz);
    sphere(D, 0.07, E('#ffd28a', 1.9), cx, 1.71, cz, { ws: 10, hs: 8 }).userData.noMerge = true;
    sprite(D, kit.glowTex, '#ffc878', cx, 1.74, cz, 0.95, 0.42);
    const pl = new THREE.PointLight('#ffbf7a', 0.85, 4.6, 1.6); pl.position.set(cx, 1.8, cz); kit.group.add(pl); kit.lights.push(pl); candleLights.push(pl);
  }
  // drifting dust + faint ground mist
  for (let i = 0; i < 8; i++) {
    const r = rngOf(600 + i);
    const s = sprite(D, kit.glowTex, '#6f84c4', -4.6 + r() * 9.2, 0.3 + r() * 0.5, -6.2 + r() * 9.6, 4.0 + r() * 3.2, 0.06, false);
    s.userData.fog = { x: s.position.x, z: s.position.z, ph: r() * 6.28, sp: 0.07, amp: 0.4 };
    kit.fogSprites.push(s);
  }
  addParticles(kit, { kind: 'dust', count: 74, box: { min: [-4.6, 0.4, -6.2], max: [4.6, 6.2, 3.6] }, color: [0.72, 0.84, 1.1], size: 0.42, opacity: 0.52, speed: 0.4, seed: 61 });
  addParticles(kit, { kind: 'mist', count: 26, box: { min: [-4.6, 0.1, -6.2], max: [4.6, 1.2, 3.4] }, color: [0.42, 0.52, 0.84], size: 1.7, opacity: 0.14, speed: 0.45, seed: 67 });
  // lights: cold window wash high on the back wall + a dim hall fill
  const winLight = new THREE.PointLight('#6f96ff', 7.0, 17, 1.8); winLight.position.set(0, 5.9, -5.6); kit.group.add(winLight); kit.lights.push(winLight);
  const hallLight = new THREE.PointLight('#5570c0', 3.6, 14, 1.9); hallLight.position.set(0, 5.4, 1.6); kit.group.add(hallLight); kit.lights.push(hallLight);
  kit.lightFx = () => {};
  kit.updaters.push((t) => {
    for (const b of banners) { b.mesh.rotation.x = 0.04 * Math.sin(t * 0.8 + b.ph); }
    candleLights.forEach((pl, i) => { pl.intensity = 0.85 * (0.88 + 0.12 * Math.sin(t * 7.1 + i * 2.1) * Math.sin(t * 3.3 + i)); });
  });
  return { floorY: 0 };
}

const BUILDERS = {
  temple: buildTemple, interior_room: buildInteriorRoom, train_station: buildTrainStation,
  city_street: buildCityStreet, forest_clearing: buildForestClearing, underground_chamber: buildUndergroundChamber,
  sunless_kingdom: buildSunlessKingdom, throne_hall: buildThroneHall,
};

/**
 * Builds the runtime scene graph for a resolved environment (from timeline.environments[i]).
 * @returns {{ group: THREE.Group, type: string, update: (t:number, tp:object)=>void, dispose: ()=>void }}
 */
export function createEnvironmentRuntime(env, { mergeGeometries } = {}) {
  const kit = createKit(env);
  const fn = BUILDERS[env.type] || buildCityStreet;
  fn(kit);
  if (mergeGeometries) mergeStatic(kit.statics, mergeGeometries);
  const update = (t, tp) => {
    if (tp) {
      if (kit.lightFx) kit.lightFx(tp);
      for (const gm of kit.glyphMats) gm.opacity = (gm.opacity ?? 1) * 1; // base opacity kept; pulsing handled by updaters
    }
    for (const p of kit.particles) p.material.uniforms.uTime.value = t;
    for (const s of kit.fogSprites) {
      const f = s.userData.fog; if (!f) continue;
      s.position.x = f.x + Math.sin(t * f.sp + f.ph) * f.amp;
    }
    for (const u of kit.updaters) u(t);
    if (kit.props.letter) { const lg = kit.props.letter.glow; lg.material.opacity = 0.34 + 0.14 * Math.sin(t * 1.9); }
  };
  const dispose = () => { kit.group.traverse((o) => { if (o.geometry) o.geometry.dispose(); }); };
  return { group: kit.group, type: env.type, props: kit.props, update, dispose, kit };
}

export { TIME_PRESETS };
