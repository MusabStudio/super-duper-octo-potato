// EyeBuilder — layered anime eyes: almond sclera, gradient iris with highlights, lash lines, lids (blink), gaze.
import * as THREE from 'three';
import { animeMaterial } from '../toon.js';
import { tubeGeometry, sampleCurve } from './geom.js';

export const EYE_PRESETS = {
  narrow:     { w: 0.044, top: 0.70, bot: 0.40, tilt: 0.10, lash: 0.0034, iris: 0.44, outerLift: 0.22, flick: 0.008 },
  sharp:      { w: 0.046, top: 0.72, bot: 0.40, tilt: 0.14, lash: 0.0038, iris: 0.43, outerLift: 0.28, flick: 0.011 },
  soft:       { w: 0.046, top: 0.80, bot: 0.64, tilt: 0.04, lash: 0.0036, iris: 0.50, outerLift: 0.12, flick: 0.004 },
  round:      { w: 0.048, top: 0.84, bot: 0.70, tilt: 0.02, lash: 0.0034, iris: 0.52, outerLift: 0.08, flick: 0.003 },
  mysterious: { w: 0.044, top: 0.60, bot: 0.38, tilt: 0.12, lash: 0.0040, iris: 0.42, outerLift: 0.24, flick: 0.012 },
  aggressive: { w: 0.046, top: 0.64, bot: 0.34, tilt: 0.18, lash: 0.0042, iris: 0.40, outerLift: 0.34, flick: 0.013 },
  // character-specific overrides can be merged on top of a preset: { preset:'narrow', w:..., top:..., bot:... }
};

const irisTexCache = new Map();
/** Radial anime iris texture: limbal ring, vertical gradient, inner ring, pupil, two highlights. */
export function makeIrisTexture(colorHex = '#e2a72e', glow = 0.3) {
  const key = `${colorHex}|${glow}`;
  if (irisTexCache.has(key)) return irisTexCache.get(key);
  const S = 128;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  const cx = S / 2, cy = S / 2, R = S / 2 - 2;
  const base = new THREE.Color(colorHex);
  const toCss = (col, mul = 1, add = 0) => {
    const r = Math.min(255, Math.round((col.r * mul + add) * 255));
    const gg = Math.min(255, Math.round((col.g * mul + add) * 255));
    const b = Math.min(255, Math.round((col.b * mul + add) * 255));
    return `rgb(${r},${gg},${b})`;
  };
  // outer limbal ring
  g.fillStyle = toCss(base, 0.22);
  g.beginPath(); g.arc(cx, cy, R, 0, Math.PI * 2); g.fill();
  // main iris body (vertical gradient: dark top → saturated mid → luminous bottom)
  const grad = g.createLinearGradient(0, cy - R, 0, cy + R);
  grad.addColorStop(0.0, toCss(base, 0.42));
  grad.addColorStop(0.38, toCss(base, 0.95));
  grad.addColorStop(0.72, toCss(base, 1.12, 0.03));
  grad.addColorStop(1.0, toCss(base, 1.28, 0.14));
  g.fillStyle = grad;
  g.beginPath(); g.arc(cx, cy, R * 0.86, 0, Math.PI * 2); g.fill();
  // radial fibres
  g.save();
  g.beginPath(); g.arc(cx, cy, R * 0.86, 0, Math.PI * 2); g.clip();
  for (let i = 0; i < 26; i++) {
    const a = (i / 26) * Math.PI * 2;
    g.strokeStyle = `rgba(255,255,255,${0.05 + (i % 3) * 0.03})`;
    g.lineWidth = 1.2;
    g.beginPath();
    g.moveTo(cx + Math.cos(a) * R * 0.4, cy + Math.sin(a) * R * 0.4);
    g.lineTo(cx + Math.cos(a) * R * 0.84, cy + Math.sin(a) * R * 0.84);
    g.stroke();
    g.strokeStyle = 'rgba(40,24,4,0.14)';
    g.beginPath();
    g.moveTo(cx + Math.cos(a + 0.12) * R * 0.45, cy + Math.sin(a + 0.12) * R * 0.45);
    g.lineTo(cx + Math.cos(a + 0.12) * R * 0.82, cy + Math.sin(a + 0.12) * R * 0.82);
    g.stroke();
  }
  g.restore();
  // luminous lower crescent
  g.strokeStyle = toCss(base, 1.5, 0.28);
  g.lineWidth = 5;
  g.lineCap = 'round';
  g.beginPath(); g.arc(cx, cy, R * 0.62, Math.PI * 0.18, Math.PI * 0.82); g.stroke();
  // pupil (soft vertical oval)
  g.fillStyle = '#0b0708';
  g.beginPath(); g.ellipse(cx, cy, R * 0.27, R * 0.33, 0, 0, Math.PI * 2); g.fill();
  // subtle inner glow ring around the pupil
  g.strokeStyle = toCss(base, 0.55);
  g.lineWidth = 3;
  g.beginPath(); g.ellipse(cx, cy, R * 0.34, R * 0.4, 0, 0, Math.PI * 2); g.stroke();
  // highlights: large upper-left + small lower-right
  g.fillStyle = 'rgba(255,255,255,0.96)';
  g.beginPath(); g.ellipse(cx - R * 0.34, cy - R * 0.36, R * 0.22, R * 0.18, -0.5, 0, Math.PI * 2); g.fill();
  g.fillStyle = 'rgba(255,255,255,0.82)';
  g.beginPath(); g.arc(cx + R * 0.3, cy + R * 0.32, R * 0.085, 0, Math.PI * 2); g.fill();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  irisTexCache.set(key, tex);
  return tex;
}

function cubic(p0, p1, p2, p3, t) {
  const u = 1 - t;
  return {
    x: u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0],
    y: u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1],
  };
}

/**
 * Creates one eye group. side = +1 is the character's left eye (world +x side before mirroring).
 * Returns { group, setGaze(x,y), setOpen(v), iris, content, setIrisScale(s), setHighlightGlow(v) }.
 */
export function createEye({ preset = 'narrow', color = '#e2a72e', glow = 0.35, side = 1, overrides = {} } = {}) {
  const P = { ...(EYE_PRESETS[preset] || EYE_PRESETS.narrow), ...overrides };
  const hw = P.w / 2;
  const topY = P.w * P.top * 0.5;
  const botY = -P.w * P.bot * 0.5;
  const outerLift = topY * 2 * (P.outerLift ?? 0.2);

  // ---- eye outline (almond) in local coords; +x = outer corner ----
  const outer = [hw, outerLift * 0.5];
  const inner = [-hw, -outerLift * 0.12];
  // cubic beziers for upper and lower lids
  const topC = { c1: [-hw * 0.55, outerLift * 0.55 + topY * 1.05], c2: [hw * 0.45, outerLift * 0.5 + topY * 1.08] };
  const botC = { c1: [hw * 0.55, botY * 1.12], c2: [-hw * 0.5, botY * 1.08] };

  const shape = new THREE.Shape();
  shape.moveTo(inner[0], inner[1]);
  shape.bezierCurveTo(topC.c1[0], topC.c1[1], topC.c2[0], topC.c2[1], outer[0], outer[1]);
  shape.bezierCurveTo(botC.c1[0], botC.c1[1], botC.c2[0], botC.c2[1], inner[0], inner[1]);

  const group = new THREE.Group();
  group.name = `eye_${side > 0 ? 'L' : 'R'}`;
  const content = new THREE.Group();
  group.add(content);
  const topEdge = outerLift + topY; // approximate highest lid y (for blink pivot)

  const scleraMat = animeMaterial({ color: '#f2f3fa', ramp: 'hard', rimStrength: 0.0 });
  const sclera = new THREE.Mesh(new THREE.ShapeGeometry(shape, 18), scleraMat);
  sclera.position.set(0, 0, -0.0005);
  content.add(sclera);

  // slight top shadow inside the eye (gives depth under the lid)
  const shadeMat = new THREE.MeshBasicMaterial({ color: '#b9bed4', transparent: true, opacity: 0.55, depthWrite: false });
  const shade = new THREE.Mesh(new THREE.PlaneGeometry(P.w * 0.92, topY * 0.42), shadeMat);
  shade.position.set(0, topY * 0.72, 0.0001);
  content.add(shade);

  // ---- iris group (moves for gaze) ----
  const irisGroup = new THREE.Group();
  const irisR = P.w * P.iris * 0.5;
  const irisTex = makeIrisTexture(color, glow);
  const irisMat = new THREE.MeshBasicMaterial({ map: irisTex, transparent: true, toneMapped: false, depthWrite: false });
  irisMat.color.setScalar(1 + Math.max(0, glow) * 0.85);
  const iris = new THREE.Mesh(new THREE.CircleGeometry(irisR, 24), irisMat);
  irisGroup.add(iris);
  // soft dark backing so the iris reads over the white sclera at glancing angles
  irisGroup.position.set(-P.w * 0.02, (topY + botY) * 0.5 + irisR * 0.06, 0.0009);
  content.add(irisGroup);

  // ---- lash lines (upper thick with outer flick, lower thin outer half) ----
  const lashMat = animeMaterial({ color: '#0a0a12', ramp: 'hard', rimStrength: 0.0 });
  const mkCurvePts = (fn, n) => sampleCurve((t) => { const p = fn(t); return new THREE.Vector3(p.x, p.y, p.z ?? 0.0); }, n);
  const upperFn = (t) => cubic(inner, topC.c1, topC.c2, outer, t);
  const upperPts = mkCurvePts((t) => { const p = upperFn(t); return { x: p.x, y: p.y + P.lash * 0.35, z: 0.0008 }; }, 14);
  const upperLash = new THREE.Mesh(tubeGeometry(upperPts, (u) => P.lash * (0.42 + 0.72 * Math.pow(u, 0.8)) * (u > 0.92 ? (1 - (u - 0.92) / 0.08 * 0.7) : 1), { radial: 6, flatN: 0.85, flatB: 0.7 }), lashMat);
  content.add(upperLash);
  // outer flick
  const flickEnd = { x: outer[0] + P.flick, y: outer[1] + P.flick * 0.55 };
  const flickPts = mkCurvePts((t) => {
    const x = outer[0] + (flickEnd.x - outer[0]) * t;
    const y = outer[1] + (flickEnd.y - outer[1]) * Math.pow(t, 0.8) - P.lash * 0.2 * t;
    return { x, y, z: 0.0008 };
  }, 7);
  const flick = new THREE.Mesh(tubeGeometry(flickPts, (u) => P.lash * 0.75 * (1 - u * 0.92), { radial: 6, flatN: 0.8, flatB: 0.65 }), lashMat);
  content.add(flick);
  // lower lash (thin, outer 55%)
  const lowerFn = (t) => cubic(outer, botC.c1, botC.c2, inner, 1 - t);
  const lowerPts = mkCurvePts((t) => { const p = lowerFn(t); return { x: p.x * 0.9 + 0.06 * hw, y: p.y - P.lash * 0.15, z: 0.0006 }; }, 9);
  const lowerLash = new THREE.Mesh(tubeGeometry(lowerPts, (u) => P.lash * 0.34 * Math.sin(Math.PI * Math.min(1, u * 1.25)) + 0.0003, { radial: 5, flatN: 0.7, flatB: 0.65 }), animeMaterial({ color: '#26232e', ramp: 'hard', rimStrength: 0.0 }));
  content.add(lowerLash);

  // eyelid crease line (thin skin-shadow arc above the upper lash)
  const creasePts = mkCurvePts((t) => { const p = upperFn(t); return { x: p.x * 0.94, y: p.y + topY * 0.42 + P.lash * 1.1, z: -0.0005 }; }, 9);
  const crease = new THREE.Mesh(tubeGeometry(creasePts, (u) => 0.00085 * Math.sin(Math.PI * u), { radial: 4, flatN: 0.7, flatB: 0.7 }), new THREE.MeshBasicMaterial({ color: '#6f5a55', transparent: true, opacity: 0.5, depthWrite: false }));
  group.add(crease);

  // outer mirrored copies handled by caller via group.scale.x = side

  const state = { open: 1, gazeX: 0, gazeY: 0, irisScale: 1 };
  function apply() {
    const o = Math.max(0.04, Math.min(1, state.open));
    content.scale.y = o;
    content.position.y = topEdge * (1 - o);
    irisGroup.position.x = -P.w * 0.02 + state.gazeX;
    irisGroup.position.y = (topY + botY) * 0.5 + irisR * 0.06 + state.gazeY - (1 - o) * 0; // gaze only
    irisGroup.scale.setScalar(state.irisScale);
    irisGroup.visible = o > 0.12;
    // crease stays attached to eyes; lower it as the lid closes
    crease.position.y = -(1 - o) * topY * 0.2;
    sclera.visible = o > 0.06;
  }
  apply();

  return {
    group, content, irisGroup, preset: P, metrics: { hw, topY, botY, topEdge, irisR },
    setOpen(v) { state.open = v; apply(); },
    setGaze(x, y) {
      state.gazeX = THREE.MathUtils.clamp(x, -1, 1) * (hw - irisR) * 0.82;
      state.gazeY = THREE.MathUtils.clamp(y, -1, 1) * Math.max(0.001, topY - irisR * 0.5 - 0.001) * 0.55;
      apply();
    },
    setIrisScale(s) { state.irisScale = s; apply(); },
    setColor(hex, glowV = glow) {
      const t = makeIrisTexture(hex, glowV);
      irisMat.map = t; irisMat.color.setScalar(1 + Math.max(0, glowV) * 0.85); irisMat.needsUpdate = true;
    },
    setVisible(v) { group.visible = v; },
  };
}

/** Convenience: both eyes as a pair (L at +x, R at -x, mirrored). */
export function createEyePair(opts = {}) {
  const L = createEye({ ...opts, side: 1 });
  const R = createEye({ ...opts, side: -1 });
  R.group.scale.x = -1;
  return { L, R };
}
