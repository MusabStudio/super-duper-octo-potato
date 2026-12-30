// Pure track samplers shared by the camera director (Node) and the story runtime (browser).
// No Three.js imports: everything here is deterministic math on plain track objects.
import { clamp01, smooth, lerpYaw } from './math.js';

/**
 * Samples a transform track ({t, x, z, yaw, y?}[]) at time t.
 * Linear in x/z/y, shortest-path in yaw. Before the first key → first key; after the last → last key.
 */
export function sampleTransform(keys, t, out = {}) {
  if (!keys || !keys.length) { out.x = 0; out.z = 0; out.yaw = 0; out.y = 0; return out; }
  if (t <= keys[0].t) { out.x = keys[0].x; out.z = keys[0].z; out.yaw = keys[0].yaw ?? 0; out.y = keys[0].y ?? 0; return out; }
  const last = keys[keys.length - 1];
  if (t >= last.t) { out.x = last.x; out.z = last.z; out.yaw = last.yaw ?? 0; out.y = last.y ?? 0; return out; }
  // binary search for the segment
  let lo = 0, hi = keys.length - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (keys[mid].t <= t) lo = mid; else hi = mid; }
  const a = keys[lo], b = keys[hi];
  const span = b.t - a.t;
  const k = span <= 1e-9 ? 1 : clamp01((t - a.t) / span);
  out.x = a.x + (b.x - a.x) * k;
  out.z = a.z + (b.z - a.z) * k;
  out.y = (a.y ?? 0) + ((b.y ?? 0) - (a.y ?? 0)) * k;
  out.yaw = lerpYaw(a.yaw ?? 0, b.yaw ?? 0, k);
  return out;
}

/**
 * Samples a clip track. Segments are contiguous: {t0, t1, clip, fade, timeScale, hold?, ...}.
 * Returns null when t is outside every segment (caller falls back to idle).
 */
export function clipAtTrack(segments, t) {
  if (!segments || !segments.length) return null;
  for (let i = 0; i < segments.length; i++) {
    const s = segments[i];
    const end = s.t1 ?? Infinity;
    if (t >= s.t0 && t < end) {
      const local = t - s.t0;
      const fade = s.fade ?? 0;
      const blend = fade > 0 ? smooth(local / fade) : 1;
      const prev = i > 0 ? segments[i - 1] : null;
      const blendFrom = prev && fade > 0 ? prev.clip : undefined;
      return {
        clip: s.clip, blendFrom, blend: blendFrom ? blend : 1,
        timeScale: s.timeScale ?? 1, local, segment: s,
        // When blending in, the incoming clip is evaluated at local time only once blend > 0 so the pose is defined from the first frame.
      };
    }
  }
  return null;
}

/** Expression keys: [{t, expression, fade}] sorted by t. Returns { expression, exprFrom, exprBlend }. */
export function expressionAt(keys, t) {
  if (!keys || !keys.length) return { expression: null, exprFrom: null, exprBlend: 1 };
  let cur = null, prev = null;
  for (const k of keys) {
    if (k.t <= t) { prev = cur; cur = k; } else break;
  }
  if (!cur) return { expression: keys[0].expression, exprFrom: keys[0].expression, exprBlend: 1 };
  if (!prev) return { expression: cur.expression, exprFrom: cur.expression, exprBlend: 1 };
  const fade = Math.max(1e-3, cur.fade ?? 0.35);
  return { expression: cur.expression, exprFrom: prev.expression, exprBlend: smooth(clamp01((t - cur.t) / fade)) };
}

/** Generic numeric/boolean state keys [{t, value, fade}] → { value, from, blend }. */
export function valueAt(keys, t, defaultFrom = 0) {
  if (!keys || !keys.length) return { value: defaultFrom, from: defaultFrom, blend: 1 };
  let cur = null, prev = null;
  for (const k of keys) { if (k.t <= t) { prev = cur; cur = k; } else break; }
  if (!cur) return { value: keys[0].value, from: keys[0].value, blend: 1 };
  if (!prev) return { value: cur.value, from: cur.value, blend: 1 };
  const fade = Math.max(1e-3, cur.fade ?? 0.35);
  return { value: cur.value, from: prev.value, blend: smooth(clamp01((t - cur.t) / fade)) };
}

/** True when t lies inside one of the [{t0,t1}] windows. */
export function inWindows(windows, t) {
  if (!windows) return false;
  for (const w of windows) if (t >= w.t0 && t < w.t1) return true;
  return false;
}
