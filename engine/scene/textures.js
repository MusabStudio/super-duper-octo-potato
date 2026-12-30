// Procedural canvas textures (faces, gradients). Everything is drawn in code; no image assets.
import * as THREE from 'three';

const INK = '#15151b';

/** Draws a blocky-Roblox-style face onto a canvas. */
export function drawFace(canvas, { emotion = 'neutral', mouth = 0, blink = false } = {}) {
  const g = canvas.getContext('2d');
  const S = canvas.width;
  g.clearRect(0, 0, S, S);
  g.save();
  g.scale(S / 128, S / 128);
  g.fillStyle = INK;
  g.strokeStyle = INK;
  g.lineCap = 'round';
  g.lineJoin = 'round';

  const eyeY = 46;
  const eyeLX = 43;
  const eyeRX = 85;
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
    // classic Roblox-ish oval eye
    g.beginPath();
    g.ellipse(x, eyeY, 6.5, 10.5, 0, 0, Math.PI * 2);
    g.fill();
  };

  drawEye(eyeLX);
  drawEye(eyeRX);

  // Eyebrows for expressive emotions (classic neutral keeps the clean Roblox look)
  if (!blink && (emotion === 'shocked' || emotion === 'scared')) {
    g.lineWidth = 4;
    g.beginPath(); g.moveTo(eyeLX - 10, eyeY - 22); g.quadraticCurveTo(eyeLX, eyeY - 29, eyeLX + 10, eyeY - 22); g.stroke();
    g.beginPath(); g.moveTo(eyeRX - 10, eyeY - 22); g.quadraticCurveTo(eyeRX, eyeY - 29, eyeRX + 10, eyeY - 22); g.stroke();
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
