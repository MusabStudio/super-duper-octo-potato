// Procedural canvas textures (faces, gradients). Everything is drawn in code; no image assets.
import * as THREE from 'three';

const INK = '#15151b';

/** Draws a blocky-Roblox-style face onto a canvas. */
export function drawFace(canvas, { emotion = 'neutral', mouth = 0, blink = false, eyeColor = null, lookUp = false } = {}) {
  const g = canvas.getContext('2d');
  const S = canvas.width;
  g.clearRect(0, 0, S, S);
  g.save();
  g.scale(S / 128, S / 128);
  g.fillStyle = INK;
  g.strokeStyle = INK;
  g.lineCap = 'round';
  g.lineJoin = 'round';

  const eyeY = 46 + (lookUp ? -2.5 : 0);
  const eyeLX = 43;
  const eyeRX = 85;
  const alert = emotion === 'alert';
  const calm = emotion === 'calm';
  const alertEyes = alert && lookUp;
  const eyeMode =
    emotion === 'shocked' || emotion === 'scared' ? 'wide' :
    emotion === 'angry' ? 'angry' :
    emotion === 'sad' ? 'sad' : 'classic';

  const drawEye = (x) => {
    if (blink) {
      g.lineWidth = 5;
      g.beginPath();
      g.moveTo(x - 9, eyeY + 2);
      g.lineTo(x + 9, eyeY + 2);
      g.stroke();
      return;
    }
    if (eyeMode === 'wide') {
      g.fillStyle = '#ffffff';
      g.beginPath();
      g.ellipse(x, eyeY, 12, 15, 0, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = INK;
      g.lineWidth = 3;
      g.stroke();
      g.beginPath();
      g.arc(x, eyeY + 2, 5, 0, Math.PI * 2);
      g.fill();
      return;
    }
    if (eyeMode === 'angry') {
      g.beginPath();
      g.ellipse(x, eyeY + 3, 9, 9.5, 0, 0, Math.PI * 2);
      g.fill();
      if (eyeColor) {
        g.fillStyle = eyeColor;
        g.beginPath(); g.arc(x, eyeY + 4, 3.4, 0, Math.PI * 2); g.fill();
        g.fillStyle = INK;
        g.beginPath(); g.arc(x, eyeY + 4, 1.5, 0, Math.PI * 2); g.fill();
      }
      g.lineWidth = 5;
      g.beginPath();
      if (x < 64) { g.moveTo(x - 12, eyeY - 13); g.lineTo(x + 8, eyeY - 6); }
      else { g.moveTo(x + 12, eyeY - 13); g.lineTo(x - 8, eyeY - 6); }
      g.stroke();
      return;
    }
    if (eyeMode === 'sad') {
      g.beginPath();
      g.ellipse(x, eyeY + 3, 8, 10, 0, 0, Math.PI * 2);
      g.fill();
      g.lineWidth = 4.5;
      g.beginPath();
      if (x < 64) { g.moveTo(x - 11, eyeY - 5); g.lineTo(x + 9, eyeY - 12); }
      else { g.moveTo(x + 11, eyeY - 5); g.lineTo(x - 9, eyeY - 12); }
      g.stroke();
      return;
    }
    // classic Roblox-ish oval eye (optionally with a coloured iris; larger 'alert' + 'lookUp' variants)
    const sx = alertEyes ? 7.6 : 6.5;
    const sy = alertEyes ? 12.2 : (eyeColor ? 11.0 : 10.5);
    g.fillStyle = INK;
    g.beginPath();
    g.ellipse(x, eyeY, sx, sy, 0, 0, Math.PI * 2);
    g.fill();
    if (eyeColor && !alertEyes) {
      const iy = eyeY + (lookUp ? -2.2 : 0.8);
      g.fillStyle = eyeColor;
      g.beginPath(); g.ellipse(x, iy, 3.5, 4.2, 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = INK;
      g.beginPath(); g.ellipse(x, iy, 1.5, 2.1, 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = 'rgba(255,255,255,0.85)';
      g.beginPath(); g.arc(x - 1.2, iy - 1.6, 0.85, 0, Math.PI * 2); g.fill();
      g.fillStyle = INK;
    }
    if (eyeColor && alertEyes) {
      // narrowed, focused iris (a subtle change of expression, not a cartoon shock)
      g.fillStyle = eyeColor;
      g.beginPath(); g.ellipse(x, eyeY - 1.2, 3.4, 3.2, 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = INK;
      g.beginPath(); g.ellipse(x, eyeY - 1.2, 1.4, 1.5, 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = 'rgba(255,255,255,0.85)';
      g.beginPath(); g.arc(x - 1.1, eyeY - 2.2, 0.8, 0, Math.PI * 2); g.fill();
      g.fillStyle = INK;
    }
  };

  drawEye(eyeLX);
  drawEye(eyeRX);

  // Eyebrows for expressive emotions (classic neutral keeps the clean Roblox look)
  if (!blink && (emotion === 'shocked' || emotion === 'scared')) {
    g.lineWidth = 4;
    g.beginPath(); g.moveTo(eyeLX - 10, eyeY - 22); g.quadraticCurveTo(eyeLX, eyeY - 29, eyeLX + 10, eyeY - 22); g.stroke();
    g.beginPath(); g.moveTo(eyeRX - 10, eyeY - 22); g.quadraticCurveTo(eyeRX, eyeY - 29, eyeRX + 10, eyeY - 22); g.stroke();
  }
  if (!blink && calm) {
    // subtle, lowered brows: quiet and calculating
    g.lineWidth = 3.4;
    g.beginPath(); g.moveTo(eyeLX - 10, eyeY - 19); g.lineTo(eyeLX + 10, eyeY - 15.5); g.stroke();
    g.beginPath(); g.moveTo(eyeRX + 10, eyeY - 19); g.lineTo(eyeRX - 10, eyeY - 15.5); g.stroke();
  }
  if (!blink && alertEyes) {
    g.lineWidth = 3.2;
    g.beginPath(); g.moveTo(eyeLX - 10, eyeY - 20); g.quadraticCurveTo(eyeLX, eyeY - 25, eyeLX + 10, eyeY - 21); g.stroke();
    g.beginPath(); g.moveTo(eyeRX - 10, eyeY - 21); g.quadraticCurveTo(eyeRX, eyeY - 25, eyeRX + 10, eyeY - 20); g.stroke();
  }

  // Mouth
  const mx = 64;
  const my = 82;
  const m = Math.max(0, Math.min(1, mouth));
  if (m > 0.08) {
    g.beginPath();
    g.ellipse(mx, my + 2, 8 + m * 7, 2.5 + m * 11, 0, 0, Math.PI * 2);
    g.fill();
  } else if (emotion === 'shocked' || emotion === 'scared') {
    g.beginPath();
    g.ellipse(mx, my + 3, 7, 9, 0, 0, Math.PI * 2);
    g.fill();
  } else if (emotion === 'alert') {
    g.lineWidth = 5;
    g.beginPath(); g.moveTo(mx - 8, my + 4); g.lineTo(mx + 8, my + 4); g.stroke();
  } else if (emotion === 'calm') {
    g.lineWidth = 5;
    g.beginPath(); g.moveTo(mx - 8, my + 5); g.lineTo(mx + 8, my + 5); g.stroke();
  } else if (emotion === 'sad') {
    g.lineWidth = 5;
    g.beginPath(); g.arc(mx, my + 14, 15, Math.PI * 1.18, Math.PI * 1.82); g.stroke();
  } else if (emotion === 'angry') {
    g.lineWidth = 5;
    g.beginPath(); g.moveTo(mx - 11, my + 5); g.lineTo(mx + 11, my + 5); g.stroke();
  } else if (emotion === 'happy') {
    g.lineWidth = 5.5;
    g.beginPath(); g.arc(mx, my - 8, 17, Math.PI * 0.18, Math.PI * 0.82); g.stroke();
  } else if (emotion === 'determined') {
    g.lineWidth = 5;
    g.beginPath(); g.moveTo(mx - 9, my + 4); g.lineTo(mx + 9, my + 4); g.stroke();
  } else {
    g.lineWidth = 5.5;
    g.beginPath(); g.arc(mx, my - 6, 15, Math.PI * 0.22, Math.PI * 0.78); g.stroke();
  }
  g.restore();
}

export function makeFaceCanvas() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  drawFace(canvas, { emotion: 'neutral' });
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return { canvas, texture };
}

/** Vertical sky gradient used as a screen-space background. */
export function makeSkyTexture(stops) {
  const c = document.createElement('canvas');
  c.width = 16;
  c.height = 256;
  const g = c.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 0, 256);
  stops.forEach(([pos, col]) => grad.addColorStop(pos, col));
  g.fillStyle = grad;
  g.fillRect(0, 0, 16, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Soft radial "glow" sprite texture (for sun / lamps). */
export function makeGlowTexture(color = '#ffffff') {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, color);
  grad.addColorStop(0.35, color);
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// ---------- Tileable value-noise helpers (used for procedural pattern textures) ----------
function hash2(ix, iy, seed) {
  let h = Math.imul(ix | 0, 374761393) + Math.imul(iy | 0, 668265263) + Math.imul(seed | 0, 144665);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}
const smoothT = (t) => t * t * (3 - 2 * t);
function tileNoise(x, y, period, seed) {
  const x0 = Math.floor(x), y0 = Math.floor(y);
  const fx = smoothT(x - x0), fy = smoothT(y - y0);
  const w = (v) => ((v % period) + period) % period;
  const a = hash2(w(x0), w(y0), seed), b = hash2(w(x0 + 1), w(y0), seed);
  const c = hash2(w(x0), w(y0 + 1), seed), d = hash2(w(x0 + 1), w(y0 + 1), seed);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}
function fbmTile(u, v, freq, octaves, seed) {
  let amp = 0.5, sum = 0, norm = 0, f = freq;
  for (let o = 0; o < octaves; o++) {
    sum += amp * tileNoise(u * f, v * f, f, seed + o * 31);
    norm += amp; amp *= 0.5; f *= 2;
  }
  return sum / norm;
}

const PATTERN_CACHE = new Map();

/**
 * Grayscale-ish procedural pattern textures (tinted by material.color).
 * kinds: plaster | brick | roof | wood | bark | grass | pavement | asphalt
 */
export function makePatternTexture(kind, size = 256) {
  if (PATTERN_CACHE.has(kind)) return PATTERN_CACHE.get(kind);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d');
  const img = g.createImageData(size, size);
  const d = img.data;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size, v = y / size;
      let L = 0.9, r = 1, gg = 1, b = 1;
      if (kind === 'plaster') {
        const n = fbmTile(u, v, 4, 4, 7);
        const f = hash2(x, y, 3) - 0.5;
        L = 0.88 + (n - 0.5) * 0.16 + f * 0.035;
        // a few subtle vertical weather streaks
        const s = fbmTile(u, v * 0.25, 10, 2, 19);
        L -= Math.max(0, s - 0.62) * 0.35;
      } else if (kind === 'brick') {
        const rows = 8, cols = 4;
        const ry = v * rows, row = Math.floor(ry), fy = ry - row;
        const rx = u * cols + (row % 2 ? 0.5 : 0), col = Math.floor(rx), fx = rx - col;
        const edge = Math.min(fx, 1 - fx) * (size / cols), edgeY = Math.min(fy, 1 - fy) * (size / rows);
        const n = fbmTile(u, v, 8, 3, 13 + (col % 3));
        const mortar = edge < 2.4 || edgeY < 2.6;
        L = mortar ? 0.56 + n * 0.08 : 0.82 + (n - 0.5) * 0.22 + (hash2(col, row, 5) - 0.5) * 0.06;
      } else if (kind === 'roof') {
        const rows = 7, cols = 6;
        const ry = v * rows, row = Math.floor(ry), fy = ry - row;
        const rx = u * cols + (row % 2 ? 0.5 : 0), col = Math.floor(rx), fx = rx - col;
        const n = fbmTile(u, v, 10, 2, 23);
        const gap = fy < 0.12 || Math.min(fx, 1 - fx) < 0.06;
        // each shingle is lighter at the top, darker at the lip
        L = gap ? 0.52 : 0.66 + fy * 0.26 + (n - 0.5) * 0.14 + (hash2(col, row, 9) - 0.5) * 0.08;
      } else if (kind === 'wood') {
        const planks = 4, px = u * planks, plank = Math.floor(px), fx = px - plank;
        const grain = fbmTile(u * 0.9, v * 0.35, 9, 3, 31) - 0.5;
        const seam = Math.min(fx, 1 - fx) < 0.035;
        L = seam ? 0.5 : 0.8 + grain * 0.2 + Math.sin((u * 26 + grain * 6) * Math.PI) * 0.025;
      } else if (kind === 'bark') {
        const n1 = fbmTile(u, v * 0.5, 12, 3, 41);
        const ridge = 1 - Math.abs(n1 - 0.5) * 3.2;
        L = 0.58 + Math.max(0, ridge) * 0.34 + (hash2(x, y, 2) - 0.5) * 0.06;
      } else if (kind === 'grass') {
        const n = fbmTile(u, v, 6, 4, 53);
        const blade = fbmTile(u * 3, v * 3, 16, 2, 59);
        L = 0.74 + (n - 0.5) * 0.34 + (blade - 0.5) * 0.22;
        r = 0.96; b = 0.92;
      } else if (kind === 'pavement') {
        const cells = 4, cx = u * cells, cy = v * cells;
        const gx = Math.min(cx - Math.floor(cx), 1 - (cx - Math.floor(cx)));
        const gy = Math.min(cy - Math.floor(cy), 1 - (cy - Math.floor(cy)));
        const seam = gx < 0.025 || gy < 0.025;
        const n = fbmTile(u, v, 12, 3, 61);
        L = seam ? 0.62 : 0.86 + (n - 0.5) * 0.14 + (hash2(x, y, 4) - 0.5) * 0.04;
      } else { // asphalt
        const n = fbmTile(u, v, 10, 3, 71);
        const sp = hash2(x, y, 8);
        L = 0.78 + (n - 0.5) * 0.2 + (sp - 0.5) * 0.18;
      }
      L = Math.max(0.2, Math.min(1.12, L));
      const i = (y * size + x) * 4;
      d[i] = Math.max(0, Math.min(255, L * r * 255));
      d[i + 1] = Math.max(0, Math.min(255, L * gg * 255));
      d[i + 2] = Math.max(0, Math.min(255, L * b * 255));
      d[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  PATTERN_CACHE.set(kind, tex);
  return tex;
}

// ---------- Alpha-masked foliage card textures ----------
function leafShape(g, len, wid) {
  g.beginPath();
  g.moveTo(0, 0);
  g.bezierCurveTo(wid, -len * 0.22, wid * 0.85, -len * 0.72, 0, -len);
  g.bezierCurveTo(-wid * 0.85, -len * 0.72, -wid, -len * 0.22, 0, 0);
  g.closePath();
}

const LEAF_TEX = new Map();

/** kinds: cluster | bush | fern  — white-ish leaf shapes with transparent background. */
export function makeLeafTexture(kind = 'cluster', size = 256) {
  if (LEAF_TEX.has(kind)) return LEAF_TEX.get(kind);
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const S = size / 256;
  g.scale(S, S);
  const greens = ['#3f9a4e', '#4fae5a', '#63bd68', '#368a46', '#74c777'];
  const dark = '#2b6e3a';
  const rnd = (() => { let s = kind === 'fern' ? 17 : kind === 'bush' ? 29 : 11; return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; })();

  const leaf = (x, y, ang, len, wid, col) => {
    g.save();
    g.translate(x, y);
    g.rotate(ang);
    leafShape(g, len, wid);
    g.fillStyle = col;
    g.fill();
    g.strokeStyle = dark;
    g.globalAlpha = 0.55;
    g.lineWidth = 3;
    g.beginPath(); g.moveTo(0, -len * 0.05); g.lineTo(0, -len * 0.9); g.stroke();
    g.globalAlpha = 0.35;
    for (let k = 0.25; k < 0.85; k += 0.18) {
      g.beginPath(); g.moveTo(0, -len * k); g.lineTo(wid * 0.55, -len * (k + 0.1)); g.stroke();
      g.beginPath(); g.moveTo(0, -len * k); g.lineTo(-wid * 0.55, -len * (k + 0.1)); g.stroke();
    }
    g.restore();
  };

  if (kind === 'fern') {
    // Arching fronds made of small paired leaflets along a curved stem.
    const fronds = 5;
    for (let f = 0; f < fronds; f++) {
      const baseAng = (-0.75 + f * 0.375) + (rnd() - 0.5) * 0.1;
      const len = 200 - Math.abs(f - 2) * 18;
      const steps = 16;
      let px = 128, py = 250, ang = -Math.PI / 2 + baseAng * 0.35;
      g.strokeStyle = dark; g.lineWidth = 4; g.beginPath(); g.moveTo(px, py);
      const pts = [];
      for (let s = 1; s <= steps; s++) {
        const t = s / steps;
        // curve outward progressively
        ang = -Math.PI / 2 + baseAng * (0.25 + t * 1.15);
        px += Math.cos(ang) * (len / steps);
        py += Math.sin(ang) * (len / steps);
        pts.push([px, py, ang, t]);
        g.lineTo(px, py);
      }
      g.stroke();
      for (const [x, y, a, t] of pts) {
        const leafletLen = (1 - t * 0.75) * 34 + 8;
        const leafletWid = leafletLen * 0.3;
        const col = greens[Math.floor(rnd() * greens.length)];
        for (const side of [-1, 1]) {
          g.save();
          g.translate(x, y);
          g.rotate(a + side * 1.12);
          leafShape(g, leafletLen, leafletWid);
          g.fillStyle = col; g.fill();
          g.restore();
        }
      }
    }
  } else {
    // Leaf rosette: several large pointed leaves fanning out from the bottom centre.
    const n = kind === 'bush' ? 12 : 9;
    const maxLen = kind === 'bush' ? 120 : 190;
    for (let i = 0; i < n; i++) {
      const t = (i / (n - 1)) * 2 - 1;               // -1..1
      const ang = t * (kind === 'bush' ? 1.2 : 0.95) + (rnd() - 0.5) * 0.18;
      const len = maxLen * (0.72 + 0.28 * (1 - Math.abs(t))) * (0.82 + rnd() * 0.3);
      const wid = len * (kind === 'bush' ? 0.42 : 0.32);
      const shift = t * (kind === 'bush' ? 44 : 34);
      leaf(128 + shift, 252, ang, len, wid, greens[(i + Math.floor(rnd() * 3)) % greens.length]);
    }
    // a few darker front leaves for depth
    for (let i = 0; i < 3; i++) {
      const ang = (rnd() - 0.5) * 0.9;
      leaf(128 + (rnd() - 0.5) * 30, 254, ang, maxLen * (0.42 + rnd() * 0.2), maxLen * 0.17, '#2f8442');
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  LEAF_TEX.set(kind, tex);
  return tex;
}

/** Window texture: lit or dark, drawn as a 4-pane window. */
export function makeWindowTexture(lit, tint = '#ffe28a') {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = lit ? tint : '#22304a';
  g.fillRect(0, 0, 64, 64);
  g.fillStyle = lit ? 'rgba(255,255,255,0.35)' : 'rgba(130,170,220,0.35)';
  g.beginPath(); g.moveTo(0, 40); g.lineTo(28, 0); g.lineTo(48, 0); g.lineTo(0, 64); g.closePath(); g.fill();
  g.strokeStyle = lit ? '#6b4f1e' : '#16202f';
  g.lineWidth = 5;
  g.strokeRect(2, 2, 60, 60);
  g.beginPath(); g.moveTo(32, 0); g.lineTo(32, 64); g.moveTo(0, 32); g.lineTo(64, 32); g.stroke();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
