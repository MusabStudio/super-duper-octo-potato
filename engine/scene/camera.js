// Camera director: each shot is a pure function of line progress p (0..1) and target x (tx).
// All camera motion is continuous ("never stops moving") plus a little handheld noise.

export const SHOTS = ['wide', 'mid', 'closeup', 'two', 'low', 'high', 'orbit', 'pushin', 'pullout'];

const HANDHELD = { wide: 0.07, mid: 0.075, closeup: 0.035, two: 0.075, low: 0.06, high: 0.05, orbit: 0.045, pushin: 0.035, pullout: 0.035 };

const clamp01 = (x) => Math.max(0, Math.min(1, x));
const easeInOut = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const easeOut = (x) => 1 - Math.pow(1 - x, 3);

// smooth deterministic noise in [-1, 1]
function noise(t, seed) {
  return (
    Math.sin(t * 3.13 + seed * 1.7) * 0.5 +
    Math.sin(t * 5.71 + seed * 2.3 + 1.1) * 0.3 +
    Math.sin(t * 9.37 + seed * 0.7 + 2.7) * 0.2
  );
}

/** Picks a shot type when the line does not override it. */
export function autoShot(lineIndex, { speakerIsChar, castCount, action }) {
  if (action) return lineIndex % 2 === 0 ? 'wide' : 'mid';
  if (!speakerIsChar) {
    // narrator lines: establishing / two-shots / slow moves
    const narr = ['wide', 'two', 'mid', 'pushin', 'wide', 'orbit', 'two', 'pullout'];
    const s = narr[lineIndex % narr.length];
    return s === 'two' && castCount < 2 ? 'mid' : s;
  }
  const char = ['mid', 'closeup', 'low', 'closeup', 'orbit', 'mid', 'pushin'];
  return char[lineIndex % char.length];
}

/**
 * @param {string} shot
 * @param {{p:number, tx:number, t:number, seed?:number}} o
 * @returns {{pos:[number,number,number], look:[number,number,number], fov:number}}
 */
export function cameraForShot(shot, o) {
  const p = clamp01(o.p);
  const e = easeInOut(p);
  const tx = o.tx ?? 0;
  const t = o.t ?? 0;
  const seed = o.seed ?? 1;
  let pos, look, fov = 34;

  switch (shot) {
    case 'wide':
      pos = [tx * 0.2, 2.95 + 0.12 * e, 15.6 - 1.1 * e];
      look = [0, 2.95 - 0.1 * e, -2.0];
      fov = 34;
      break;
    case 'mid':
      pos = [tx * 0.55, 2.95 - 0.08 * e, 8.8 - 0.6 * e];
      look = [tx * 0.85, 2.32, 0];
      fov = 34;
      break;
    case 'closeup':
      pos = [tx * 0.92, 2.47 + 0.04 * e, 3.75 - 0.32 * e];
      look = [tx * 0.96, 2.34, 0];
      fov = 30;
      break;
    case 'two':
      pos = [0, 2.85 - 0.05 * e, 13.4 - 0.7 * e];
      look = [0, 2.5, 0];
      fov = 34;
      break;
    case 'low':
      pos = [tx * 0.75, 0.8 + 0.2 * e, 6.9 - 0.5 * e];
      look = [tx, 2.55, 0];
      fov = 36;
      break;
    case 'high':
      pos = [tx * 0.55, 6.9 - 0.4 * e, 8.6 - 0.5 * e];
      look = [tx, 1.85, 0];
      fov = 36;
      break;
    case 'orbit': {
      const a = -0.4 + 0.8 * e;
      const r = 7.2 - 0.4 * e;
      pos = [tx + Math.sin(a) * r, 2.55 + 0.3 * e, Math.cos(a) * r];
      look = [tx, 2.3, 0];
      fov = 34;
      break;
    }
    case 'pushin':
      pos = [tx * 0.8, 2.4 + 0.05 * e, 10.8 - 4.3 * e];
      look = [tx * 0.92, 2.3, 0];
      fov = 33;
      break;
    case 'pullout':
      pos = [tx * 0.8, 2.5, 5.2 + 4.2 * easeOut(p)];
      look = [tx * 0.9, 2.3, 0];
      fov = 34;
      break;
    default:
      pos = [tx * 0.5, 2.9, 8.8];
      look = [tx * 0.8, 2.3, 0];
      fov = 34;
  }

  const amp = HANDHELD[shot] ?? 0.05;
  const nx = noise(t, seed) * amp;
  const ny = noise(t, seed + 7.3) * amp * 0.8;
  const nz = noise(t, seed + 13.1) * amp * 0.5;
  pos = [pos[0] + nx, pos[1] + ny, pos[2] + nz];
  // Micro drift of the look-at point keeps the frame alive.
  look = [look[0] + noise(t, seed + 21.7) * amp * 0.35, look[1] + noise(t, seed + 29.1) * amp * 0.25, look[2]];
  return { pos, look, fov };
}
