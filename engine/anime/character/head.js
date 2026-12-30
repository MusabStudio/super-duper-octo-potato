// HeadBuilder — parametric anime head, ears, nose, brows, layered eyes, mouth decal, neck-free (neck in BodyBuilder).
import * as THREE from 'three';
import { animeMaterial, addOutline } from '../toon.js';
import { ellipsoid, tubeGeometry, sampleCurve } from './geom.js';
import { createEyePair, EYE_PRESETS } from './eyes.js';

/** Parametric anime head surface (smooth, coherent from every angle). */
export function animeHeadGeometry({ RX = 0.080, RY = 0.104, RZ = 0.090, jawTaper = 0.52, jawDepth = 0.38, chinPush = 0.012, cheek = 0.004 } = {}) {
  const WS = 30, HS = 22;
  const pos = [], uv = [], idx = [];
  for (let j = 0; j <= HS; j++) {
    const v = 1 - (j / HS) * 2; // +1 crown → -1 chin
    const lat = Math.acos(THREE.MathUtils.clamp(v, -1, 1));
    const sinT = Math.sin(lat), cosT = Math.cos(lat);
    for (let i = 0; i <= WS; i++) {
      const lon = (i / WS - 0.5) * Math.PI * 2; // 0 = front (+z)
      const x = Math.sin(lon) * sinT, z = Math.cos(lon) * sinT, y = cosT;
      let px = x * RX, py = y * RY, pz = z * RZ;
      // lower-face taper toward the chin (anime V-jaw)
      const lower = THREE.MathUtils.clamp((-y - 0.02) / 0.98, 0, 1);
      const jaw = Math.pow(lower, 1.45);
      px *= 1 - jawTaper * jaw;
      pz *= 1 - jawDepth * jaw;
      const front = Math.max(0, Math.cos(lon));
      pz += chinPush * Math.pow(jaw, 1.8) * front;
      // crown slight taper
      const top = THREE.MathUtils.clamp((y - 0.55) / 0.45, 0, 1);
      px *= 1 - 0.1 * top * top;
      pz *= 1 - 0.07 * top * top;
      // cheeks (subtle fullness, front-side, below eye line)
      if (z > 0.15) {
        const ck = Math.exp(-Math.pow((y + 0.26) / 0.26, 2)) * Math.exp(-Math.pow((Math.abs(x) - 0.6) / 0.24, 2));
        px += Math.sign(x) * cheek * ck;
        pz += cheek * ck;
      }
      // flatten the front face plane a little (less bulbous, more anime)
      if (z > 0.55) pz -= 0.009 * Math.pow((z - 0.55) / 0.45, 1.35);
      // forehead slightly back-sloped
      if (y > 0.35 && z > 0.2) pz -= 0.004 * Math.pow((y - 0.35) / 0.65, 1.5) * front;
      pos.push(px, py, pz);
      uv.push(i / WS, 1 - j / HS);
    }
  }
  const P = (j, i) => j * (WS + 1) + i;
  for (let j = 0; j < HS; j++) {
    for (let i = 0; i < WS; i++) {
      // outward winding (front faces +z)
      idx.push(P(j, i), P(j + 1, i), P(j, i + 1), P(j, i + 1), P(j + 1, i), P(j + 1, i + 1));
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Mouth decal drawing (transparent canvas): closed line / smile / frown / open talking / smirk. */
export function drawMouth(canvas, { open = 0, curve = 0, smirk = 0, width = 1 } = {}) {
  const g = canvas.getContext('2d');
  const W = canvas.width, H = canvas.height;
  g.clearRect(0, 0, W, H);
  g.lineCap = 'round';
  g.lineJoin = 'round';
  const cx = W / 2, cy = H * 0.46;
  const halfW = W * 0.3 * width;
  const ink = '#2a181b';
  const o = Math.max(0, Math.min(1, open));
  if (o < 0.1) {
    // closed mouth line (curve: + smile, - frown; smirk shifts one corner)
    g.strokeStyle = ink;
    g.lineWidth = H * 0.075;
    const yl = cy + (-curve * H * 0.16) - smirk * H * 0.10;
    const yr = cy + (-curve * H * 0.16) + smirk * H * 0.06;
    const ctrlY = cy + curve * H * 0.30 + Math.abs(smirk) * H * 0.02;
    g.beginPath();
    g.moveTo(cx - halfW, yl);
    g.quadraticCurveTo(cx, ctrlY, cx + halfW, yr);
    g.stroke();
  } else {
    // open mouth: dark interior with upper/lower lip strokes
    const ry = H * (0.075 + 0.24 * o);
    const rx = halfW * (0.82 + 0.1 * curve);
    const cyo = cy + ry * 0.25 + curve * H * 0.06;
    g.fillStyle = '#35161b';
    g.beginPath();
    g.ellipse(cx, cyo, rx, ry, 0, 0, Math.PI * 2);
    g.fill();
    // hint of tongue
    if (o > 0.35) {
      g.fillStyle = '#7c2b34';
      g.beginPath();
      g.ellipse(cx, cyo + ry * 0.5, rx * 0.55, ry * 0.4, 0, 0, Math.PI * 2);
      g.fill();
    }
    g.strokeStyle = ink;
    g.lineWidth = H * 0.065;
    g.beginPath();
    g.ellipse(cx, cyo, rx, ry, 0, 0, Math.PI * 2);
    g.stroke();
  }
}

/**
 * HeadBuilder.build({ skin, hairColor, eye: {preset,color,glow}, browColor, jaw, eyesOverride, browThickness })
 * Returns { group, headMesh, eyes:{L,R}, brows:{L,R}, mouth:{mesh,draw,canvas}, setBlink, ... }.
 * Local origin = head centre; face looks toward +z.
 */
export function buildHead({
  skin = '#e7c9ad', hairColor = '#0d0e14', browColor = null, eye = { preset: 'narrow', color: '#e2a72e', glow: 0.35 },
  jaw = {}, browThickness = 0.0034,
} = {}) {
  const group = new THREE.Group();
  group.name = 'head';

  const skinMat = animeMaterial({ color: skin, ramp: 'skin', rim: 0xffc4a8, rimStrength: 0.2, rimPower: 3.4 });
  const headGeo = animeHeadGeometry(jaw);
  const headMesh = new THREE.Mesh(headGeo, skinMat);
  headMesh.name = 'head_skin';
  headMesh.castShadow = true; headMesh.receiveShadow = true;
  addOutline(headMesh, { thickness: 0.0036, color: '#140d14' });
  group.add(headMesh);

  // ears
  for (const s of [-1, 1]) {
    const ear = new THREE.Mesh(ellipsoid(0.013, 0.030, 0.021, 12, 9), skinMat);
    ear.position.set(s * 0.077, -0.012, -0.006);
    ear.rotation.y = s * 0.38; ear.rotation.z = s * -0.08;
    ear.castShadow = true;
    addOutline(ear, { thickness: 0.0032, color: '#140d14' });
    group.add(ear);
    const inner = new THREE.Mesh(ellipsoid(0.007, 0.018, 0.011, 8, 6), animeMaterial({ color: '#c99a84', ramp: 'skin', rimStrength: 0 }));
    inner.position.set(s * 0.081, -0.012, -0.001);
    inner.rotation.y = s * 0.38;
    group.add(inner);
  }

  // nose (small anime wedge, barely protruding)
  const nose = new THREE.Mesh(ellipsoid(0.0042, 0.0095, 0.006, 10, 8), animeMaterial({ color: '#e2c4a9', ramp: 'skin', rimStrength: 0.05 }));
  nose.position.set(0, -0.0065, 0.0788);
  nose.rotation.x = 0.36;
  group.add(nose);

  // ---- eyes ----
  const eyeOpts = { preset: eye.preset || 'narrow', color: eye.color || '#e2a72e', glow: eye.glow ?? 0.35, overrides: eye.overrides || eye };
  const eyes = createEyePair(eyeOpts);
  const EYE_X = 0.0338, EYE_Y = 0.006, EYE_Z = 0.0762, EYE_YAW = 0.36;
  for (const [name, e, s] of [['L', eyes.L, 1], ['R', eyes.R, -1]]) {
    e.group.position.set(s * EYE_X, EYE_Y, EYE_Z);
    e.group.rotation.set(-0.045, s * EYE_YAW, s * 0.04);
    group.add(e.group);
  }

  // ---- eyebrows (3D tapered curved strips in pivot groups) ----
  const browMat = animeMaterial({ color: browColor || hairColor, ramp: 'hair', rimStrength: 0.05 });
  const brows = {};
  for (const s of [1, -1]) {
    const g = new THREE.Group();
    g.position.set(s * 0.0345, 0.0415, 0.0722);
    g.rotation.set(-0.05, s * EYE_YAW, s * 0.11);
    // curve from inner (-x for s=+1) to outer (+x)
    const pts = sampleCurve((t) => {
      const x = -0.023 + 0.05 * t;
      const y = -0.002 + Math.sin(Math.PI * Math.min(1, t * 1.15)) * 0.0055 - t * 0.0035;
      return new THREE.Vector3(x, y, 0.004 - Math.abs(x) * 0.10);
    }, 10);
    const geo = tubeGeometry(pts, (u) => browThickness * (0.35 + 0.75 * Math.pow(Math.sin(Math.PI * Math.min(1, u * 1.1)), 0.6)) * (1 - 0.35 * u), { radial: 5, flatN: 0.62, flatB: 0.95 });
    const mesh = new THREE.Mesh(geo, browMat);
    mesh.castShadow = false;
    g.add(mesh);
    group.add(g);
    brows[s > 0 ? 'L' : 'R'] = g;
  }

  // ---- mouth decal ----
  const mCanvas = document.createElement('canvas');
  mCanvas.width = 128; mCanvas.height = 64;
  drawMouth(mCanvas, { open: 0, curve: 0 });
  const mTex = new THREE.CanvasTexture(mCanvas);
  mTex.colorSpace = THREE.SRGBColorSpace;
  const mouthMat = new THREE.MeshBasicMaterial({ map: mTex, transparent: true, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const mouthMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.062, 0.031), mouthMat);
  mouthMesh.position.set(0, -0.047, 0.0715);
  mouthMesh.rotation.x = -0.11;
  mouthMesh.renderOrder = 2;
  group.add(mouthMesh);
  const mouthState = { key: '' };
  function drawMouthState(st) {
    const open = Math.round(Math.max(0, Math.min(1, st.open ?? 0)) * 24) / 24;
    const curve = Math.round((st.curve ?? 0) * 10) / 10;
    const smirk = Math.round((st.smirk ?? 0) * 10) / 10;
    const key = `${open}|${curve}|${smirk}`;
    if (key === mouthState.key) return;
    mouthState.key = key;
    drawMouth(mCanvas, { open, curve, smirk });
    mTex.needsUpdate = true;
  }

  return {
    group, headMesh, eyes, brows, mouth: { mesh: mouthMesh, draw: drawMouthState, canvas: mCanvas },
    mats: { skinMat, browMat },
  };
}
