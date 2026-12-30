// Blocky R6-style character built purely from primitives + a procedural face texture.
import * as THREE from 'three';
import { makeFaceCanvas, drawFace } from './textures.js';

export const CHAR_SCALE = 0.5;
export const HEAD_WORLD_Y = 4.625 * CHAR_SCALE;

const D2R = Math.PI / 180;

// Pose targets in degrees.
// arm*_f = swing forward (towards camera), arm*_o = lift outward, head_p = pitch down (+),
// torso_p = lean forward (+).
const BASE = {
  armL_f: 2, armL_o: 4, armR_f: 2, armR_o: 4,
  legL_f: 0, legL_o: 0, legR_f: 0, legR_o: 0,
  head_p: 0, head_y: 0, torso_p: 0,
};

export const POSES = {
  idle: { ...BASE },
  talk: { ...BASE, armL_f: 8, armL_o: 8, armR_f: 34, armR_o: 14, head_p: -2, torso_p: -1 },
  point: { ...BASE, armR_f: 78, armR_o: 34, armL_f: 0, armL_o: 4, head_p: -2, torso_p: -2 },
  wave: { ...BASE, armR_f: 24, armR_o: 148, armL_f: 2, armL_o: 7, head_p: -3 },
  cheer: { ...BASE, armL_f: 24, armL_o: 158, armR_f: 24, armR_o: 158, head_p: -6 },
  shocked: { ...BASE, armL_f: 30, armL_o: 42, armR_f: 30, armR_o: 42, head_p: -6 },
  sad: { ...BASE, armL_f: 14, armL_o: -3, armR_f: 14, armR_o: -3, head_p: 24, torso_p: 6 },
  angry: { ...BASE, armL_f: 28, armL_o: 18, armR_f: 28, armR_o: 18, head_p: 2, torso_p: -4 },
  determined: { ...BASE, armL_f: 14, armL_o: 14, armR_f: 54, armR_o: 10, head_p: 1, torso_p: -2 },
  cross: { ...BASE, armL_f: 72, armL_o: -15, armR_f: 72, armR_o: -15, head_p: 0 },
  think: { ...BASE, armL_f: 18, armL_o: 8, armR_f: 96, armR_o: -8, head_p: -4, head_y: 8 },
  look: { ...BASE, head_p: -14, head_y: 20 },
};

const matCache = new Map();
function lambert(color) {
  const key = String(color);
  if (!matCache.has(key)) matCache.set(key, new THREE.MeshLambertMaterial({ color }));
  return matCache.get(key);
}

function addBox(parent, w, h, d, color, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), lambert(color));
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

export class BlockyCharacter {
  constructor(name, def = {}, seed = 0) {
    this.name = name;
    this.def = def;
    this.seed = seed;
    this.faceKey = '';

    this.root = new THREE.Group();
    this.root.name = `char_${name}`;
    this.rig = new THREE.Group();
    const s = def.scale ?? 1;
    this.rig.scale.setScalar(CHAR_SCALE * s);
    this.root.add(this.rig);

    const shirt = def.shirt ?? '#2d6cdf';
    const pants = def.pants ?? '#242833';
    const skin = def.skin ?? '#f2c84b';
    const hair = def.hair ?? '#1d1d24';

    this.legL = new THREE.Group(); this.legL.position.set(-0.5, 2.0, 0);
    this.legR = new THREE.Group(); this.legR.position.set(0.5, 2.0, 0);
    addBox(this.legL, 1, 2, 1, pants, 0, -1, 0);
    addBox(this.legR, 1, 2, 1, pants, 0, -1, 0);
    this.rig.add(this.legL, this.legR);

    this.torso = new THREE.Group();
    this.torso.position.set(0, 2.0, 0);
    this.rig.add(this.torso);
    addBox(this.torso, 2, 2, 1, shirt, 0, 1, 0);

    this.armL = new THREE.Group(); this.armL.position.set(-1.5, 2.0, 0);
    this.armR = new THREE.Group(); this.armR.position.set(1.5, 2.0, 0);
    addBox(this.armL, 1, 2, 1, skin, 0, -1, 0);
    addBox(this.armR, 1, 2, 1, skin, 0, -1, 0);
    // Sleeve caps
    addBox(this.armL, 1.04, 0.55, 1.04, shirt, 0, -0.28, 0);
    addBox(this.armR, 1.04, 0.55, 1.04, shirt, 0, -0.28, 0);
    this.torso.add(this.armL, this.armR);

    this.head = new THREE.Group();
    this.head.position.set(0, 2.0, 0);
    this.torso.add(this.head);
    addBox(this.head, 1.25, 1.25, 1.25, skin, 0, 0.66, 0);
    // Hair cap (flat blocky hair)
    addBox(this.head, 1.34, 0.3, 1.34, hair, 0, 1.22, -0.02);
    addBox(this.head, 1.34, 0.62, 0.22, hair, 0, 0.92, -0.62);
    // Optional hat (mayor, captain...)
    if (def.hat) {
      const hatColor = def.hatColor ?? '#1b1b22';
      const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.92, 0.92, 0.1, 16), lambert(hatColor));
      brim.position.set(0, 1.38, 0); brim.castShadow = true; this.head.add(brim);
      const top = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.66, 0.55, 16), lambert(hatColor));
      top.position.set(0, 1.68, 0); top.castShadow = true; this.head.add(top);
      addBox(this.head, 1.3, 0.12, 1.3, def.hatBand ?? '#e2b33c', 0, 1.45, 0);
    }

    // Face plane
    this.face = makeFaceCanvas();
    const faceMat = new THREE.MeshBasicMaterial({ map: this.face.texture, transparent: true, toneMapped: false });
    this.faceMesh = new THREE.Mesh(new THREE.PlaneGeometry(1.16, 1.16), faceMat);
    this.faceMesh.position.set(0, 0.66, 0.629);
    this.head.add(this.faceMesh);
  }

  setFace({ emotion, mouth, blink }) {
    const m = Math.round(Math.max(0, Math.min(1, mouth)) * 20) / 20;
    const key = `${emotion}|${m}|${blink ? 1 : 0}`;
    if (key === this.faceKey) return;
    this.faceKey = key;
    drawFace(this.face.canvas, { emotion, mouth: m, blink });
    this.face.texture.needsUpdate = true;
  }

  /** s: {t, x, z, y?, rotY?, pose, prevPose, blend, emotion, mouth, blink, talking, action, moveAmt} */
  update(s) {
    const cur = POSES[s.pose] || POSES.idle;
    const prev = POSES[s.prevPose] || POSES.idle;
    const b = s.blend ?? 1;
    const P = {};
    for (const k of Object.keys(BASE)) P[k] = (prev[k] ?? 0) + ((cur[k] ?? 0) - (prev[k] ?? 0)) * b;

    const t = s.t;
    const seed = this.seed * 1.7;
    let rootY = Math.sin(t * 1.7 + seed) * 0.035;
    P.torso_p += Math.sin(t * 1.7 + seed) * 0.8;

    if (s.talking) {
      P.armR_f += Math.sin(t * 7.1 + seed) * 8;
      P.armR_o += Math.sin(t * 5.3 + seed) * 4;
      P.head_p += Math.sin(t * 8.6 + seed) * 1.3;
    }
    if (s.pose === 'wave') P.armR_o += Math.sin(t * 11) * 15;
    if (s.pose === 'cheer') rootY += Math.abs(Math.sin(t * 8)) * 0.14;

    const amt = s.moveAmt ?? 0;
    if (amt > 0 && s.action) {
      const running = s.action.startsWith('run');
      const freq = running ? 11 : 7.5;
      const amp = running ? 46 : 28;
      const ph = t * freq + seed;
      const k = amt * (running ? 3.2 : 2.2);
      P.legL_f += Math.sin(ph) * amp * k;
      P.legR_f += -Math.sin(ph) * amp * k;
      P.armL_f += -Math.sin(ph) * amp * 0.8 * k;
      P.armR_f += Math.sin(ph) * amp * 0.8 * k;
      P.torso_p += (running ? 8 : 3) * amt;
      rootY += Math.abs(Math.sin(ph)) * (running ? 0.16 : 0.07) * amt;
    }

    this.armL.rotation.set(-P.armL_f * D2R, 0, -P.armL_o * D2R);
    this.armR.rotation.set(-P.armR_f * D2R, 0, P.armR_o * D2R);
    this.legL.rotation.set(-P.legL_f * D2R, 0, -P.legL_o * D2R);
    this.legR.rotation.set(-P.legR_f * D2R, 0, P.legR_o * D2R);
    this.head.rotation.set(P.head_p * D2R, P.head_y * D2R, 0);
    this.torso.rotation.set(P.torso_p * D2R, 0, 0);
    this.rig.position.y = rootY;

    this.root.position.set(s.x ?? 0, 0, s.z ?? 0);
    this.root.rotation.y = s.rotY ?? 0;

    this.setFace({
      emotion: s.emotion || 'neutral',
      mouth: s.mouth || 0,
      blink: !!s.blink,
    });
  }
}

export function buildCast(cast, parent, seedBase = 1) {
  const out = {};
  let i = 0;
  for (const [name, def] of Object.entries(cast)) {
    const ch = new BlockyCharacter(name, def, seedBase + i * 1.37);
    parent.add(ch.root);
    out[name] = ch;
    i++;
  }
  return out;
}
