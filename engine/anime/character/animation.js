// Animation system — timestamp-driven clips (pure functions of time), pose blending, secondary motion
// (coat chain, hair sway) and the facial expression controller. No state is carried between frames.
import * as THREE from 'three';

const clamp01 = (x) => Math.max(0, Math.min(1, x));
const smooth = (x) => { x = clamp01(x); return x * x * (3 - 2 * x); };
const lerp = (a, b, k) => a + (b - a) * k;
const add = (p, name, x = 0, y = 0, z = 0) => {
  if (!p[name]) p[name] = [0, 0, 0];
  p[name][0] += x; p[name][1] += y; p[name][2] += z;
};

/** Stride-matched speeds (metres / second) used by clips for root motion without foot sliding. */
export const CLIP_SPEEDS = { walk: 1.16, run: 3.36 };

export const CLIPS = {
  idle(t, o = {}) {
    const w = 1.9, s1 = Math.sin(t * w), s2 = Math.sin(t * w + 1.1);
    const p = {};
    add(p, 'spine', 1.0 + 0.5 * s1, 0, 0.5 * Math.sin(t * 0.6));
    add(p, 'chest', -1.0 + 0.7 * s1, 0, -0.5 * Math.sin(t * 0.6));
    add(p, 'neck', 0.5 + 0.3 * s2);
    add(p, 'head', 1.2 + 0.5 * s2, 2.2 * Math.sin(t * 0.37), 1.2 * Math.sin(t * 0.5 + 0.6));
    add(p, 'armR_upper', -1.5 + 1.0 * s1, 0, -5.5 - 0.6 * s1);
    add(p, 'armL_upper', -1.5 + 1.0 * s1, 0, 5.5 + 0.6 * s1);
    add(p, 'armR_fore', -9 - 1.2 * s2, 0, 0);
    add(p, 'armL_fore', -9 - 1.2 * s2, 0, 0);
    add(p, 'handR', -4, 0, -3); add(p, 'handL', -4, 0, 3);
    add(p, 'thighR', 1.0, 0, -1.2); add(p, 'thighL', 1.0, 0, 1.2);
    add(p, 'shinR', 1.5); add(p, 'shinL', 1.5);
    return { bones: p, rootBob: 0.003 * Math.sin(t * w * 2), watch: false };
  },

  walk(t, o = {}) {
    const CYCLE = 1.0;
    const ph = (t / CYCLE) * Math.PI * 2;
    const SW = 20; // thigh swing degrees
    const p = {};
    const sw = Math.sin(ph);
    // legs: R forward on +sin(ph), L opposite; knees bend while swinging forward
    add(p, 'thighR', -(SW * sw + 2), 0, -1.5);
    add(p, 'thighL', -(-SW * sw + 2), 0, 1.5);
    add(p, 'shinR', 6 + 36 * Math.pow(Math.max(0, Math.sin(ph - 0.85)), 1.3));
    add(p, 'shinL', 6 + 36 * Math.pow(Math.max(0, Math.sin(ph - 0.85 + Math.PI)), 1.3));
    add(p, 'footR', -6 + 10 * Math.max(0, Math.sin(ph - 0.5)));
    add(p, 'footL', -6 + 10 * Math.max(0, Math.sin(ph - 0.5 + Math.PI)));
    // pelvis / torso counter-rotation
    add(p, 'pelvis', 1.5, -4.5 * sw, 1.8 * Math.sin(ph));
    add(p, 'spine', 1.5, 3.0 * sw, -1.0 * Math.sin(ph));
    add(p, 'chest', 1.5, 5.0 * sw, 0.5 * Math.sin(ph));
    add(p, 'head', 0.5, -4.0 * sw, -1.0 * Math.sin(ph + 0.4));
    // arms counter-swing with elbow bend
    add(p, 'clavR', 0, -3.0 * sw, 0); add(p, 'clavL', 0, 3.0 * sw, 0);
    add(p, 'armR_upper', SW * 0.95 * sw, 0, -4);
    add(p, 'armL_upper', -SW * 0.95 * sw, 0, 4);
    add(p, 'armR_fore', -10 - 14 * Math.max(0, -sw), 0, 0);
    add(p, 'armL_fore', -10 - 14 * Math.max(0, sw), 0, 0);
    add(p, 'handR', -6, 0, -2); add(p, 'handL', -6, 0, 2);
    // vertical bob: highest at passing (ph = 0, π)
    const bob = -0.016 + 0.016 * Math.cos(2 * ph);
    return { bones: p, rootBob: bob, watch: false, moving: 1, cycle: CYCLE, phase: ph };
  },

  run(t, o = {}) {
    const CYCLE = 0.62;
    const ph = (t / CYCLE) * Math.PI * 2;
    const SW = 38;
    const p = {};
    const sw = Math.sin(ph);
    add(p, 'pelvis', 4, -7 * sw, 2.5 * Math.sin(ph));
    add(p, 'spine', 5, 5 * sw, -1.5 * Math.sin(ph));
    add(p, 'chest', 6, 8 * sw, 1.0 * Math.sin(ph));
    add(p, 'neck', -4); add(p, 'head', -5, -6 * sw, -1.5 * Math.sin(ph + 0.4));
    add(p, 'thighR', -(SW * sw + 8), 0, -2);
    add(p, 'thighL', -(-SW * sw + 8), 0, 2);
    add(p, 'shinR', 10 + 78 * Math.pow(Math.max(0, Math.sin(ph - 1.0)), 1.2));
    add(p, 'shinL', 10 + 78 * Math.pow(Math.max(0, Math.sin(ph - 1.0 + Math.PI)), 1.2));
    add(p, 'footR', -8 + 16 * Math.max(0, Math.sin(ph - 0.4)));
    add(p, 'footL', -8 + 16 * Math.max(0, Math.sin(ph - 0.4 + Math.PI)));
    add(p, 'clavR', 0, -4 * sw, 0); add(p, 'clavL', 0, 4 * sw, 0);
    add(p, 'armR_upper', 30 * sw, 0, -7);
    add(p, 'armL_upper', -30 * sw, 0, 7);
    add(p, 'armR_fore', -70 - 18 * Math.max(0, -sw), 0, 0);
    add(p, 'armL_fore', -70 - 18 * Math.max(0, sw), 0, 0);
    add(p, 'handR', -8, 0, -4); add(p, 'handL', -8, 0, 4);
    const bob = -0.03 + 0.03 * Math.cos(2 * ph);
    return { bones: p, rootBob: bob, watch: false, moving: 1.6, cycle: CYCLE, phase: ph };
  },

  watch(t, o = {}) {
    const base = CLIPS.idle(t, o);
    const p = base.bones;
    // raise left arm, hold the pocket watch in front of the chest, look down at it
    add(p, 'clavL', 0, 6, 6);
    add(p, 'armL_upper', -26, 0, 16);
    add(p, 'armL_fore', -86, 0, -14);
    add(p, 'handL', -6, -12, 8);
    add(p, 'chest', 4, 4, 0);
    add(p, 'neck', 4);
    add(p, 'head', 15, 9, 1);
    add(p, 'armR_upper', 3, 0, -7);
    add(p, 'armR_fore', -14, 0, 0);
    return { bones: p, rootBob: base.rootBob, watch: true };
  },

  lookup(t, o = {}) {
    const base = CLIPS.idle(t, o);
    const p = base.bones;
    add(p, 'spine', -2, 0, 0);
    add(p, 'chest', -3, 0, 0);
    add(p, 'neck', -6);
    add(p, 'head', -17, -3, 0);
    add(p, 'armR_upper', 2, 0, -1.5);
    add(p, 'armL_upper', 2, 0, 1.5);
    return { bones: p, rootBob: base.rootBob, watch: false };
  },

  alert(t, o = {}) {
    const base = CLIPS.idle(t, o);
    const p = base.bones;
    add(p, 'spine', -2.5, 0, 0);
    add(p, 'chest', -4, 0, 0);
    add(p, 'neck', -7);
    add(p, 'head', -20, -4, 0);
    add(p, 'armR_upper', 3, 0, -3);
    add(p, 'armL_upper', 3, 0, 3);
    add(p, 'armR_fore', -6);
    add(p, 'armL_fore', -6);
    add(p, 'handR', -6, 0, 0); add(p, 'handL', -6, 0, 0);
    return { bones: p, rootBob: base.rootBob * 0.5, watch: false };
  },
};

// ---------------------------------------------------------------------------
// Project Zero 4.0 — body-action clips added for the story director.
// Each returns a rootDrop (metres below the standing root) so poses that lower the body
// (sit / crouch / kneel / guard) keep the feet on the ground. Blendable like every other clip.
// ---------------------------------------------------------------------------
function fromIdle(t, o, fn) {
  const base = CLIPS.idle(t, o);
  const p = base.bones;
  const drop = fn(p, t) || 0;
  return { bones: p, rootBob: base.rootBob * 0.5, rootDrop: drop, watch: false };
}

Object.assign(CLIPS, {
  sit(t, o) {
    return fromIdle(t, o, (p) => {
      add(p, 'thighR', -84, 0, -5); add(p, 'thighL', -84, 0, 5);
      add(p, 'shinR', 86); add(p, 'shinL', 86);
      add(p, 'footR', 0); add(p, 'footL', 0);
      add(p, 'spine', 5, 0, 0); add(p, 'chest', 2, 0, 0); add(p, 'head', -3, 2.5 * Math.sin(t * 0.5), 0);
      add(p, 'armR_upper', -16, 0, 3); add(p, 'armL_upper', -16, 0, -3);
      add(p, 'armR_fore', -34); add(p, 'armL_fore', -34);
      add(p, 'handR', -10); add(p, 'handL', -10);
      return -0.435;
    });
  },
  crouch(t, o) {
    return fromIdle(t, o, (p) => {
      add(p, 'thighR', -72, 0, -6); add(p, 'thighL', -72, 0, 6);
      add(p, 'shinR', 104); add(p, 'shinL', 104);
      add(p, 'footR', -26); add(p, 'footL', -26);
      add(p, 'pelvis', 8); add(p, 'spine', 16, 0, 0); add(p, 'chest', 8, 0, 0);
      add(p, 'neck', -8); add(p, 'head', -16, 3 * Math.sin(t * 0.6), 0);
      add(p, 'armR_upper', -24, 0, -2); add(p, 'armL_upper', -24, 0, 2);
      add(p, 'armR_fore', -48); add(p, 'armL_fore', -48);
      return -0.40;
    });
  },
  kneel(t, o) {
    return fromIdle(t, o, (p) => {
      add(p, 'thighR', -86, 0, -4); add(p, 'shinR', 88);
      add(p, 'thighL', -6, 0, 4); add(p, 'shinL', 96); add(p, 'footL', 30);
      add(p, 'spine', 6, 0, 0); add(p, 'chest', 3); add(p, 'head', -6, 2 * Math.sin(t * 0.5), 0);
      add(p, 'armR_upper', -10, 0, -3); add(p, 'armL_upper', -10, 0, 3);
      add(p, 'armR_fore', -18); add(p, 'armL_fore', -18);
      return -0.435;
    });
  },
  lean(t, o) {
    return fromIdle(t, o, (p) => {
      add(p, 'spine', 12, 0, 0); add(p, 'chest', 8, 0, 0); add(p, 'neck', -6); add(p, 'head', -10, 0, 0);
      add(p, 'thighR', -10); add(p, 'thighL', -10); add(p, 'shinR', 14); add(p, 'shinL', 14);
      add(p, 'armR_upper', 8, 0, -3); add(p, 'armL_upper', 8, 0, 3);
      return -0.03;
    });
  },
  point(t, o) {
    return fromIdle(t, o, (p) => {
      add(p, 'clavR', 0, -6, 0);
      add(p, 'armR_upper', -80, -8, 6); add(p, 'armR_fore', -6); add(p, 'handR', -4, 0, 0);
      add(p, 'chest', 0, -6, 0); add(p, 'head', -2, -4, 0);
      const lift = Math.min(1, Math.max(0, (o.clipT ?? 0.4) / 0.28));
      return 0;
    });
  },
  reach(t, o) {
    return fromIdle(t, o, (p) => {
      add(p, 'spine', 9, 0, 0); add(p, 'chest', 6, 0, 0); add(p, 'neck', 4); add(p, 'head', 12, 0, 0);
      add(p, 'armR_upper', -58, -4, 4); add(p, 'armR_fore', -22); add(p, 'handR', -8);
      add(p, 'armL_upper', -30, 0, 2); add(p, 'armL_fore', -30);
      add(p, 'thighR', -12); add(p, 'thighL', -8); add(p, 'shinR', 18); add(p, 'shinL', 12);
      return -0.06;
    });
  },
  wave(t, o) {
    return fromIdle(t, o, (p) => {
      const w = Math.sin(t * 7.5);
      add(p, 'clavL', 0, 0, 8);
      add(p, 'armL_upper', -12, 0, 122 + 4 * w); add(p, 'armL_fore', -8, 0, 34 + 22 * w); add(p, 'handL', 0, 0, 12 * w);
      add(p, 'chest', 0, 5, -2); add(p, 'head', -1, 6, 4);
      add(p, 'armR_upper', 2, 0, -5);
      return 0;
    });
  },
  raiseHand(t, o) {
    return fromIdle(t, o, (p) => {
      add(p, 'clavR', 0, 0, -8);
      add(p, 'armR_upper', -152, 0, -10); add(p, 'armR_fore', -12); add(p, 'handR', -6);
      add(p, 'chest', -2, -3, 0); add(p, 'head', -6, -3, 0);
      return 0;
    });
  },
  guard(t, o) {
    return fromIdle(t, o, (p) => {
      add(p, 'spine', 12); add(p, 'chest', 6); add(p, 'neck', 2); add(p, 'head', 8);
      add(p, 'clavR', 0, 0, 6); add(p, 'clavL', 0, 0, -6);
      add(p, 'armR_upper', -92, 0, 26); add(p, 'armR_fore', -104, 0, -18); add(p, 'handR', -10);
      add(p, 'armL_upper', -92, 0, -26); add(p, 'armL_fore', -104, 0, 18); add(p, 'handL', -10);
      add(p, 'thighR', -20, 0, -6); add(p, 'thighL', -16, 0, 6); add(p, 'shinR', 34); add(p, 'shinL', 28);
      return -0.10;
    });
  },
  jump(t, o) {
    return fromIdle(t, o, (p) => {
      add(p, 'thighR', -42, 0, -4); add(p, 'thighL', -26, 0, 4);
      add(p, 'shinR', 72); add(p, 'shinL', 56);
      add(p, 'footR', 18); add(p, 'footL', 14);
      add(p, 'spine', 8); add(p, 'chest', 4); add(p, 'head', -8);
      add(p, 'armR_upper', -36, 0, -22); add(p, 'armL_upper', -36, 0, 22);
      add(p, 'armR_fore', -36); add(p, 'armL_fore', -36);
      return 0;
    });
  },
  flinch(t, o) {
    return fromIdle(t, o, (p) => {
      add(p, 'spine', -12); add(p, 'chest', -8); add(p, 'neck', 5); add(p, 'head', 7, 0, 0);
      add(p, 'armR_upper', 10, 0, -16); add(p, 'armL_upper', 10, 0, 16);
      add(p, 'armR_fore', -44); add(p, 'armL_fore', -44);
      add(p, 'thighR', -14, 0, -5); add(p, 'thighL', -10, 0, 5); add(p, 'shinR', 24); add(p, 'shinL', 18);
      return -0.05;
    });
  },
});

export const POSE_CLIPS = ['sit', 'crouch', 'kneel', 'lean', 'point', 'reach', 'wave', 'raiseHand', 'guard', 'jump', 'flinch'];

// Facial expression presets (blendable): browTilt = radians added to the confident rest angle,
// browY = metres, eyeOpen = lid aperture 0..1, iris = iris scale, mouth* = decal params.
export const EXPRESSIONS = {
  calm:       { browTilt: 0.00, browY: 0.000, eyeOpen: 0.86, iris: 1.00, mouthCurve: 0.00, mouthSmirk: 0.00, mouthOpen: 0.00, gaze: [0, 0] },
  serious:    { browTilt: 0.09, browY: -0.002, eyeOpen: 0.80, iris: 0.98, mouthCurve: -0.12, mouthSmirk: 0.00, mouthOpen: 0.00, gaze: [0, 0] },
  determined: { browTilt: 0.15, browY: -0.003, eyeOpen: 0.86, iris: 0.94, mouthCurve: 0.12, mouthSmirk: 0.05, mouthOpen: 0.00, gaze: [0, 0] },
  alert:      { browTilt: -0.05, browY: 0.004, eyeOpen: 1.00, iris: 0.90, mouthCurve: 0.00, mouthSmirk: 0.00, mouthOpen: 0.05, gaze: [0, 0.3] },
  happy:      { browTilt: -0.05, browY: 0.004, eyeOpen: 0.82, iris: 1.00, mouthCurve: 0.75, mouthSmirk: 0.00, mouthOpen: 0.10, gaze: [0, 0] },
  smirk:      { browTilt: 0.06, browY: 0.001, eyeOpen: 0.80, iris: 1.00, mouthCurve: 0.18, mouthSmirk: 0.85, mouthOpen: 0.00, gaze: [0, 0] },
  angry:      { browTilt: 0.28, browY: -0.005, eyeOpen: 0.78, iris: 0.90, mouthCurve: -0.55, mouthSmirk: 0.00, mouthOpen: 0.05, gaze: [0, 0] },
  sad:        { browTilt: -0.24, browY: 0.002, eyeOpen: 0.72, iris: 1.05, mouthCurve: -0.50, mouthSmirk: 0.00, mouthOpen: 0.00, gaze: [0, -0.6] },
  shock:      { browTilt: -0.06, browY: 0.008, eyeOpen: 1.00, iris: 0.76, mouthCurve: 0.00, mouthSmirk: 0.00, mouthOpen: 0.42, gaze: [0, 0] },
  fear:       { browTilt: -0.15, browY: 0.006, eyeOpen: 1.00, iris: 0.80, mouthCurve: -0.30, mouthSmirk: 0.00, mouthOpen: 0.18, gaze: [0, 0] },
  confused:   { browTilt: 0.02, browY: 0.003, browAsym: 1, eyeOpen: 0.90, iris: 1.00, mouthCurve: -0.10, mouthSmirk: 0.22, mouthOpen: 0.00, gaze: [0.3, 0] },
};

function blendPose(a, b, k) {
  const out = {};
  const names = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const n of names) {
    const A = a[n] || [0, 0, 0], B = b[n] || [0, 0, 0];
    out[n] = [lerp(A[0], B[0], k), lerp(A[1], B[1], k), lerp(A[2], B[2], k)];
  }
  return out;
}

/** Applies the facial expression, blink, gaze and mouth (lipsync) state. */
export function applyFace(ch, s = {}) {
  const ef = EXPRESSIONS[s.exprFrom || s.expression || 'calm'] || EXPRESSIONS.calm;
  const et = EXPRESSIONS[s.expression || 'calm'] || EXPRESSIONS.calm;
  const k = smooth(clamp01(s.exprBlend ?? 1));
  const mix = (key, dflt = 0) => lerp(ef[key] ?? dflt, et[key] ?? dflt, k);
  const gaze = ef.gaze || [0, 0], gaze2 = et.gaze || [0, 0];
  const gx = lerp(gaze[0], gaze2[0], k) + (s.gaze?.[0] ?? 0);
  const gy = lerp(gaze[1], gaze2[1], k) + (s.gaze?.[1] ?? 0);
  const blink = clamp01(s.blink ?? 0);
  const eyeOpen = Math.max(0.04, Math.min(1, mix('eyeOpen', 0.86) * (1 - blink * 0.94)));
  for (const e of [ch.head.eyes.L, ch.head.eyes.R]) {
    e.setOpen(eyeOpen);
    e.setGaze(gx, gy);
    e.setIrisScale(mix('iris', 1.0) * (1 - blink * 0.15));
  }
  const browY = mix('browY', 0) + (s.browRaise ?? 0);
  const browTilt = mix('browTilt', 0) + (s.browTilt ?? 0);
  const asym = mix('browAsym', 0);
  const L = ch.head.brows.L, R = ch.head.brows.R;
  const browBase = 0.0415;
  L.position.y = browBase + browY + asym * 0.004;
  R.position.y = browBase + browY;
  L.rotation.z = 0.11 + browTilt - asym * 0.10;
  R.rotation.z = -0.11 - browTilt;
  const mouthOpen = clamp01(mix('mouthOpen', 0) + (s.mouthOpen ?? 0));
  ch.head.mouth.draw({ open: mouthOpen, curve: mix('mouthCurve', 0) + (s.mouthCurve ?? 0), smirk: mix('mouthSmirk', 0) });
}

const _e = new THREE.Euler();
const D2R = Math.PI / 180;

/**
 * Evaluates the full character state at time t (pure function).
 * s: { clip, blendFrom, blend (0..1), timeScale, sway, rootYaw (deg), rootX, rootZ, rootY,
 *      expression, exprFrom, exprBlend, blink (0..1), gaze:[x,y], mouthOpen, talking, watch, ... }
 *        } plus optional per-clip face overrides from `s.face` for blendFrom.
 */
export function updateCharacter(ch, t, s = {}) {
  const clipName = s.clip || 'idle';
  const mk = (name) => (CLIPS[name] || CLIPS.idle)(t * (s.timeScale ?? 1), s);
  const A = mk(clipName);
  let pose = A.bones;
  let rootBob = A.rootBob || 0;
  let rootDrop = A.rootDrop || 0;
  let watch = !!A.watch;
  let faceState = s;
  let moving = A.moving ?? 0;
  let phase = A.phase ?? 0;
  if (s.blendFrom && s.blendFrom !== clipName && (s.blend ?? 0) < 0.999) {
    const B = mk(s.blendFrom);
    const k = smooth(clamp01(s.blend ?? 0));
    pose = blendPose(B.bones, A.bones, k);
    rootBob = lerp(B.rootBob || 0, rootBob, k);
    rootDrop = lerp(B.rootDrop || 0, rootDrop, k);
    watch = (s.watch ?? (k > 0.5 ? A.watch : B.watch)) ?? false;
    if (s.face) faceState = { ...s, ...(k > 0.5 ? (s.face.to || {}) : (s.face.from || {})) };
  }
  if (s.watch !== undefined) watch = !!s.watch;

  // ----- secondary motion (deterministic, time-based) -----
  const sway = s.sway ?? 1;
  const tS = t;
  const w1 = Math.sin(tS * 1.8 + 0.3), w2 = Math.sin(tS * 2.6 + 1.1), w3 = Math.sin(tS * 3.3 + 2.2), w4 = Math.sin(tS * 2.2 - 0.7);
  const mv = moving; // 0 idle, 1 walk, 1.6 run
  // coat skirt (panels flare backward when moving + gentle wind sway)
  add(pose, 'coatBack1', 1.5 + 7.0 * mv + 2.2 * sway * w1 + 1.5 * mv * Math.sin(phase * 2), 0, 1.5 * sway * w3);
  add(pose, 'coatBack2', 1.0 + 9.0 * mv + 3.2 * sway * Math.sin(tS * 2.15 - 0.6) + 2.0 * mv * Math.sin(phase * 2 - 0.7), 0, 2.0 * sway * Math.sin(tS * 2.8 + 0.4));
  add(pose, 'coatL', 2.5 * mv + 2.0 * sway * w2, 0, 1.5 + 3.0 * mv + 1.6 * sway * w4);
  add(pose, 'coatR', 2.5 * mv + 2.0 * sway * Math.sin(tS * 2.35 + 0.9), 0, -(1.5 + 3.0 * mv + 1.6 * sway * Math.sin(tS * 2.05 + 0.2)));
  add(pose, 'coatFL', 2.0 + 3.5 * mv + 1.8 * sway * Math.sin(tS * 2.5 + 0.5), 0, 1.5 * sway * w1);
  add(pose, 'coatFR', 2.0 + 3.5 * mv + 1.8 * sway * Math.sin(tS * 2.45 + 1.4), 0, -1.5 * sway * Math.sin(tS * 2.3 + 1.0));
  // hair
  add(pose, 'hairBangs', 1.8 * sway * Math.sin(tS * 2.7) + 1.2 * mv + 1.2 * mv * Math.sin(phase * 2), 0, 0.8 * sway * Math.sin(tS * 1.9 + 0.4));
  add(pose, 'hairSideL', 1.2 * sway * Math.sin(tS * 2.3 + 0.6) + 0.8 * mv, 0, 1.4 * sway * Math.sin(tS * 2.1 + 0.2) + 1.2 * mv);
  add(pose, 'hairSideR', 1.2 * sway * Math.sin(tS * 2.25 + 1.3) + 0.8 * mv, 0, -(1.4 * sway * Math.sin(tS * 2.15 + 0.9) + 1.2 * mv));
  add(pose, 'hairBack', 2.2 * sway * Math.sin(tS * 2.1 - 0.4) + 2.5 * mv + 1.5 * mv * Math.sin(phase * 2 - 0.5), 0, 1.2 * sway * Math.sin(tS * 2.6 + 0.8));

  // ----- apply bone rotations -----
  for (const name of Object.keys(ch.rig.bones)) {
    const b = ch.rig.bones[name];
    if (name === 'root') continue;
    const r = pose[name];
    if (r) {
      _e.set(r[0] * D2R, r[1] * D2R, r[2] * D2R, 'XYZ');
      b.quaternion.setFromEuler(_e);
    } else {
      b.quaternion.identity();
    }
  }
  // root transform
  ch.rig.root.position.set(s.rootX ?? 0, (s.rootY ?? 0) + rootBob + rootDrop, s.rootZ ?? 0);
  ch.rig.root.rotation.set(0, (s.rootYaw ?? 0) * D2R, 0);

  // face
  applyFace(ch, faceState);

  // watch prop visibility
  if (ch.watch) ch.watch.visible = !!watch;
  ch.state = { clip: clipName, watch, moving };
  return ch;
}
