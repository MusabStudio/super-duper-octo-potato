// Project Zero 4.0 — VFX runtime. Every preset from director/vfx/registry.js is realised as a small
// deterministic Three.js effect whose state is a pure function of the local effect time u = t - at.
import * as THREE from 'three';
import { VFX_PRESETS, normalizeVfxName } from '../vfx/registry.js';

const rngOf = (seed) => { let a = (seed >>> 0) || 1; return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const clamp01 = (x) => Math.max(0, Math.min(1, x));
const envInOut = (p, a = 0.15, b = 0.25) => Math.min(1, p / a) * Math.min(1, (1 - p) / b);

function magicCircleTexture() {
  const S = 256, c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d');
  g.clearRect(0, 0, S, S); g.strokeStyle = '#ffffff'; g.lineWidth = 5;
  g.beginPath(); g.arc(S / 2, S / 2, 118, 0, 6.283); g.stroke();
  g.lineWidth = 2.5; g.beginPath(); g.arc(S / 2, S / 2, 100, 0, 6.283); g.stroke();
  g.beginPath(); g.arc(S / 2, S / 2, 62, 0, 6.283); g.stroke();
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    g.beginPath(); g.moveTo(S / 2 + Math.cos(a) * 100, S / 2 + Math.sin(a) * 100); g.lineTo(S / 2 + Math.cos(a + 1.05) * 100, S / 2 + Math.sin(a + 1.05) * 100); g.stroke();
  }
  g.lineWidth = 4;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2, r = 109;
    g.save(); g.translate(S / 2 + Math.cos(a) * r, S / 2 + Math.sin(a) * r); g.rotate(a + Math.PI / 2);
    g.beginPath(); g.moveTo(-5, 6); g.lineTo(0, -7); g.lineTo(5, 6); g.stroke(); g.restore();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

function makeEffect(type, params, { glowTex, seed = 1 }) {
  const color = params.color || VFX_PRESETS[type]?.params?.color || '#ffffff';
  const radius = params.radius ?? VFX_PRESETS[type]?.params?.radius ?? 1;
  const group = new THREE.Group(); group.visible = false;
  const rotors = []; const sprites = []; const rnd = rngOf(seed * 7919 + 13);
  const additive = (o = {}) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false, toneMapped: false, ...o });
  const fx = { type, group, update: null };

  if (type === 'glow') {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    group.add(s); sprites.push(s);
    fx.update = (u, p, dur) => { const e = envInOut(p, 0.12, 0.35); s.scale.setScalar(radius * (2.4 + 0.4 * Math.sin(u * 3.2)) * (0.6 + 0.4 * e)); s.material.opacity = 0.45 * e; s.position.y = params.offsetY ?? 0; };
  } else if (type === 'lightBurst') {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    group.add(s); sprites.push(s);
    fx.update = (u, p) => { const k = 1 - Math.pow(1 - p, 3); s.scale.setScalar(radius * (0.4 + 2.4 * k)); s.material.opacity = 0.95 * Math.pow(1 - p, 1.6); };
  } else if (type === 'mist') {
    const n = Math.max(2, Math.min(12, params.density ?? 6));
    for (let i = 0; i < n; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color, transparent: true, opacity: 0.1, depthWrite: false, fog: false }));
      const a = rnd() * 6.283, r = 0.4 + rnd() * 1.6;
      s.userData.base = { x: Math.cos(a) * r, z: Math.sin(a) * r, y: 0.25 + rnd() * 0.7, sc: 2.2 + rnd() * 1.8, ph: rnd() * 6.283 };
      group.add(s); sprites.push(s);
    }
    fx.update = (u, p) => { const e = envInOut(p, 0.18, 0.3); for (const s of sprites) { const b = s.userData.base; s.position.set(b.x + Math.sin(u * 0.35 + b.ph) * 0.35, b.y + Math.sin(u * 0.5 + b.ph) * 0.08, b.z + Math.cos(u * 0.3 + b.ph) * 0.3); s.scale.setScalar(b.sc * (0.75 + 0.25 * e)); s.material.opacity = 0.16 * e; } };
  } else if (type === 'dust') {
    const n = params.count ?? 48; const pos = new Float32Array(n * 3); const baseDirs = [];
    for (let i = 0; i < n; i++) { baseDirs.push({ x: (rnd() - 0.5) * 3.2, y: 0.3 + rnd() * 2.6, z: (rnd() - 0.5) * 3.2, ph: rnd() * 6.283, sp: 0.3 + rnd() * 0.7 }); }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const pts = new THREE.Points(geo, new THREE.PointsMaterial({ map: glowTex, color, size: 0.09, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false, sizeAttenuation: true, fog: false }));
    pts.frustumCulled = false; group.add(pts);
    fx.update = (u, p) => { const e = envInOut(p, 0.2, 0.3); for (let i = 0; i < n; i++) { const b = baseDirs[i]; pos[i * 3] = b.x + Math.sin(u * b.sp + b.ph) * 0.25; pos[i * 3 + 1] = b.y + Math.sin(u * b.sp * 0.7 + b.ph * 1.7) * 0.2 + u * 0.06; pos[i * 3 + 2] = b.z + Math.cos(u * b.sp * 0.8 + b.ph) * 0.25; } geo.attributes.position.needsUpdate = true; pts.material.opacity = 0.7 * e; };
  } else if (type === 'rain') {
    const n = Math.floor(140 * Math.min(2, Math.max(0.4, params.intensity ?? 0.8)));
    const base = new Float32Array(n * 2 * 3);
    for (let i = 0; i < n; i++) { const x = (rnd() - 0.5) * 4.5, y = rnd() * 6, z = (rnd() - 0.5) * 4.5, ln = 0.3 + rnd() * 0.25; for (let k = 0; k < 2; k++) { base[(i * 2 + k) * 3] = x - k * 0.03; base[(i * 2 + k) * 3 + 1] = y - k * ln; base[(i * 2 + k) * 3 + 2] = z; } }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(base.slice(), 3));
    const lines = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.3, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    lines.frustumCulled = false; group.add(lines);
    fx.update = (u, p) => { const drop = (u * 9.5) % 6; const e = envInOut(p, 0.15, 0.2); for (let i = 0; i < base.length; i += 3) { geo.attributes.position.array[i + 1] = ((base[i + 1] - drop) % 6 + 6) % 6 + 0.02; } geo.attributes.position.needsUpdate = true; lines.material.opacity = 0.32 * e; };
  } else if (type === 'sparks') {
    const n = params.count ?? 26; const dirs = []; const pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { const a = rnd() * 6.283, el = 0.25 + rnd() * 1.15, sp = 1.4 + rnd() * 2.6; dirs.push({ x: Math.cos(a) * Math.cos(el) * sp, y: Math.sin(el) * sp, z: Math.sin(a) * Math.cos(el) * sp }); }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const pts = new THREE.Points(geo, new THREE.PointsMaterial({ map: glowTex, color, size: 0.11, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, sizeAttenuation: true, fog: false }));
    pts.frustumCulled = false; group.add(pts);
    fx.update = (u, p) => { for (let i = 0; i < n; i++) { const d = dirs[i]; pos[i * 3] = d.x * u; pos[i * 3 + 1] = Math.max(0.02, 0.15 + d.y * u - 2.6 * u * u); pos[i * 3 + 2] = d.z * u; } geo.attributes.position.needsUpdate = true; pts.material.opacity = 0.95 * Math.pow(1 - p, 1.3); };
  } else if (type === 'energyAura') {
    for (let i = 0; i < 3; i++) { const m = additive({ opacity: 0.6 }); const ring = new THREE.Mesh(new THREE.TorusGeometry(radius * (0.8 + i * 0.14), 0.025, 6, 40), m); ring.rotation.x = Math.PI / 2; ring.position.y = 0.25 + i * 0.45; group.add(ring); rotors.push({ mesh: ring, m, i }); }
    fx.update = (u, p) => { const e = envInOut(p, 0.15, 0.25); rotors.forEach(({ mesh, m, i }) => { mesh.rotation.z = u * (1.4 + i * 0.5) * (i % 2 ? -1 : 1); const s = 1 + 0.08 * Math.sin(u * 5 + i); mesh.scale.set(s, s, 1); m.opacity = 0.6 * e * (0.65 + 0.35 * Math.sin(u * 4 + i * 1.7)); }); };
  } else if (type === 'groundRipple') {
    const m = additive({ opacity: 0.7 }); const ring = new THREE.Mesh(new THREE.RingGeometry(0.82, 1.0, 48), m); ring.rotation.x = -Math.PI / 2; ring.position.y = 0.03; group.add(ring);
    fx.update = (u, p) => { const k = 1 - Math.pow(1 - p, 2); ring.scale.setScalar(0.15 + radius * k); m.opacity = 0.75 * (1 - p); };
  } else if (type === 'magicCircle') {
    const m = additive({ map: magicCircleTexture(), opacity: 0.8 }); const disc = new THREE.Mesh(new THREE.PlaneGeometry(radius * 2, radius * 2), m); disc.rotation.x = -Math.PI / 2; disc.position.y = 0.035; group.add(disc);
    const gm = additive({ opacity: 0.35 }); const halo = new THREE.Mesh(new THREE.RingGeometry(radius * 0.97, radius * 1.05, 48), gm); halo.rotation.x = -Math.PI / 2; halo.position.y = 0.04; group.add(halo);
    fx.update = (u, p) => { const e = envInOut(p, 0.18, 0.25); disc.rotation.z = u * 0.7; const s = 0.86 + 0.14 * Math.min(1, p * 5); disc.scale.setScalar(s); m.opacity = 0.8 * e; gm.opacity = 0.35 * e * (0.7 + 0.3 * Math.sin(u * 3.4)); halo.scale.setScalar(s); };
  } else if (type === 'crack') {
    const segs = 9; const pts = [];
    for (let i = 0; i < segs; i++) {
      let a = (i / segs) * 6.283 + (rnd() - 0.5) * 0.5, x = 0, z = 0; const steps = 5;
      for (let k = 0; k < steps; k++) { const nx = x + Math.cos(a + (rnd() - 0.5) * 1.1) * (radius / steps), nz = z + Math.sin(a + (rnd() - 0.5) * 1.1) * (radius / steps); pts.push(x, 0.03, z, nx, 0.03, nz); x = nx; z = nz; }
    }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pts), 3));
    const lines = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    lines.frustumCulled = false; group.add(lines); const total = pts.length / 3;
    fx.update = (u, p) => { const e = envInOut(p, 0.2, 0.3); geo.setDrawRange(0, Math.max(2, Math.floor(total * clamp01(p * 1.6)))); lines.material.opacity = 0.9 * e; };
  } else if (type === 'shockwave') {
    const m = additive({ opacity: 0.55 }); const ring = new THREE.Mesh(new THREE.RingGeometry(0.8, 1.0, 48), m); ring.rotation.x = -Math.PI / 2; ring.position.y = 0.28; group.add(ring);
    const sm = additive({ opacity: 0.22, wireframe: true }); const shell = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 10), sm); shell.position.y = 0.6; group.add(shell);
    fx.update = (u, p) => { const k = 1 - Math.pow(1 - p, 2.2); ring.scale.setScalar(0.2 + radius * k); m.opacity = 0.6 * Math.pow(1 - p, 1.4); shell.scale.setScalar(0.2 + radius * 0.5 * k); sm.opacity = 0.24 * Math.pow(1 - p, 1.8); };
  } else {
    // Unknown preset: visible nothing (should have been rejected by the registry) — keep an empty group.
    fx.update = () => {};
  }
  return fx;
}

/**
 * @param {object} o
 * @param {THREE.Scene} o.scene
 * @param {Array} o.entries timeline.tracks.vfx
 * @param {THREE.Texture} o.glowTex
 * @param {(entry:object, t:number)=>THREE.Vector3} o.resolvePos world position for a single entry at time t
 */
export function createVfxRuntime({ scene, entries = [], glowTex, resolvePos }) {
  const instances = [];
  entries.forEach((e, i) => {
    const type = normalizeVfxName(e.type);
    if (!type || type === 'screenFlash') { instances.push({ e, fx: null, type }); return; }
    const params = { ...(VFX_PRESETS[type]?.params || {}), ...(e.params || {}) };
    const fx = makeEffect(type, params, { glowTex, seed: i + 1 });
    scene.add(fx.group);
    instances.push({ e, fx, type, dur: e.duration || VFX_PRESETS[type]?.duration || 1.5 });
  });
  const _v = new THREE.Vector3();
  return {
    instances,
    /** Updates every effect for absolute time t. Returns { flash: {amount, color} } for DOM flashes. */
    update(t) {
      let flash = 0, flashColor = '#ffffff';
      for (const it of instances) {
        if (it.type === 'screenFlash') {
          const p = clamp01((t - it.e.at) / (it.e.duration || 0.6));
          if (p > 0 && p < 1) { flash = Math.max(flash, Math.sin(Math.PI * p) * (it.e.params?.strength ?? 0.85)); flashColor = it.e.params?.color || '#ffffff'; }
          continue;
        }
        const fx = it.fx; if (!fx) continue;
        const u = t - it.e.at;
        const active = u >= 0 && u <= it.dur;
        // Position is resolved for EVERY timestamp (even while inactive) so an inactive effect never keeps a
        // stale transform from a previously probed time — state stays a pure function of t.
        if (resolvePos) { resolvePos(it.e, t, _v); fx.group.position.copy(_v); }
        if (fx.group.visible !== active) fx.group.visible = active;
        if (!active) continue;
        fx.update(u, clamp01(u / it.dur), it.dur);
      }
      return { flash, flashColor };
    },
  };
}
