// Pure math helpers shared by the director compiler (planner, choreography, camera, timeline).
export const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
export const clamp01 = (x) => Math.max(0, Math.min(1, x));
export const lerp = (a, b, k) => a + (b - a) * k;
export const smooth = (x) => { x = clamp01(x); return x * x * (3 - 2 * x); };
export const easeInOut = (x) => { x = clamp01(x); return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2; };
export const TAU = Math.PI * 2;
export const DEG = 180 / Math.PI;

export const dist2 = (a, b) => Math.hypot((a.x ?? 0) - (b.x ?? 0), (a.z ?? 0) - (b.z ?? 0));
export const norm2 = (x, z) => { const l = Math.hypot(x, z) || 1; return { x: x / l, z: z / l }; };
export const add2 = (a, x, z) => ({ x: a.x + x, z: a.z + z });

/** Yaw (degrees) whose forward (+z rotated about Y) points along (dx, dz). yaw 0 faces +z. */
export const yawForDir = (dx, dz) => Math.atan2(dx, dz) * DEG;
/** Yaw (degrees) for an actor at `from` facing point `to`. */
export const yawToward = (from, to) => yawForDir((to.x ?? 0) - (from.x ?? 0), (to.z ?? 0) - (from.z ?? 0));

/** Shortest-path interpolation between two yaw angles in degrees. */
export function lerpYaw(a, b, k) {
  let d = ((b - a + 540) % 360) - 180;
  return a + d * k;
}

/** Small deterministic hash-based pseudo random generator (mulberry32) — pure, seedable. */
export function seededRng(seed = 1) {
  let a = (seed >>> 0) || 1;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const round3 = (x) => Math.round(x * 1000) / 1000;
