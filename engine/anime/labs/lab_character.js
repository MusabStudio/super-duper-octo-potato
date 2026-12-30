// Character Laboratory — inspect Veyr 3.0 (or other presets): angles, close-ups, expressions, clips.
// URL params: char=veyr|kira|kael|elian|ren|stranger|creature (Story Director presets), view=front|threeq|threeqR|side|back|bust|closeup|eyes|lower, expr=calm|...,
//             clip=idle|walk|run|watch|lookup|alert, t=1.0, blink=0..1, mouth=0..1, gaze=x,y,
//             yaw=..&pitch=..&dist=..&ty=..&tx=.. (override), outline=1|0, shot=1 (single frame), bg=studio|night
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { CharacterBuilder } from '../character/builder.js';
import { VEYR_DEF, PRESET_DEFS } from '../character/presets/characters.js';
import { setAnimeKeyLight } from '../toon.js';
import { CLIP_SPEEDS } from '../character/animation.js';

const q = new URLSearchParams(location.search);
const num = (k, d) => (q.get(k) !== null && q.get(k) !== '' && !Number.isNaN(Number(q.get(k))) ? Number(q.get(k)) : d);
const SHOT = q.get('shot') === '1';
const W = 1080, H = 1920;
const cssH = num('h', 1920);
document.documentElement.style.setProperty('--u', String(cssH / 1920));

const canvas = document.getElementById('stage');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(1);
renderer.setSize(W, H, false);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.VSMShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(30, W / H, 0.03, 80);

// ---- studio backdrop ----
function studioTex() {
  const c = document.createElement('canvas');
  c.width = 64; c.height = 256;
  const g = c.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 0, 256);
  gr.addColorStop(0, '#0a0e1a'); gr.addColorStop(0.55, '#131b2f'); gr.addColorStop(0.8, '#1c2740'); gr.addColorStop(1, '#070910');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 256);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function nightTex() {
  const c = document.createElement('canvas');
  c.width = 64; c.height = 256;
  const g = c.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 0, 256);
  gr.addColorStop(0, '#04060f'); gr.addColorStop(0.6, '#0b1430'); gr.addColorStop(1, '#18264e');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 256);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const bgMode = q.get('bg') || 'studio';
scene.background = bgMode === 'night' ? nightTex() : studioTex();
scene.fog = new THREE.Fog(bgMode === 'night' ? '#0b1430' : '#131b2f', 7.5, 22);

// ---- lights ----
const hemi = new THREE.HemisphereLight('#9db4ff', bgMode === 'night' ? '#0a0c18' : '#1f2436', bgMode === 'night' ? 0.55 : 0.7);
scene.add(hemi);
const key = new THREE.DirectionalLight('#fff0dc', bgMode === 'night' ? 1.9 : 2.6);
key.position.set(1.7, 2.9, 2.6);
key.castShadow = true;
key.shadow.mapSize.set(2048, 2048);
key.shadow.camera.left = -2.2; key.shadow.camera.right = 2.2; key.shadow.camera.top = 3.0; key.shadow.camera.bottom = -0.5;
key.shadow.camera.near = 0.5; key.shadow.camera.far = 12;
key.shadow.bias = -0.0004; key.shadow.normalBias = 0.02; key.shadow.radius = 4; key.shadow.blurSamples = 10;
scene.add(key); scene.add(key.target);
key.target.position.set(0, 1.1, 0);
setAnimeKeyLight(1.7, 2.9, 2.6);
const fill = new THREE.DirectionalLight('#6f8fe0', bgMode === 'night' ? 0.55 : 0.85);
fill.position.set(-2.6, 1.3, 2.2);
scene.add(fill); scene.add(fill.target); fill.target.position.set(0, 1.1, 0);
const rim = new THREE.DirectionalLight('#9cc0ff', bgMode === 'night' ? 2.6 : 2.2);
rim.position.set(-1.6, 2.7, -2.8);
scene.add(rim); scene.add(rim.target); rim.target.position.set(0, 1.3, 0);

// ---- ground disc ----
function groundTex() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(128, 128, 8, 128, 128, 128);
  gr.addColorStop(0, '#3a4664'); gr.addColorStop(0.45, '#222a40'); gr.addColorStop(1, '#0c0f18');
  g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
  // subtle grid rings
  g.strokeStyle = 'rgba(150,170,230,0.16)'; g.lineWidth = 1.5;
  for (const r of [40, 78, 112]) { g.beginPath(); g.arc(128, 128, r, 0, Math.PI * 2); g.stroke(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
const ground = new THREE.Mesh(new THREE.CircleGeometry(4.2, 48), new THREE.MeshLambertMaterial({ map: groundTex() }));
ground.rotation.x = -Math.PI / 2; ground.position.y = 0.001; ground.receiveShadow = true;
scene.add(ground);

// ---- post ----
const msaa = num('msaa', q.get('shot') === '1' ? 4 : 2);
const rt = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, samples: msaa });
const composer = new EffectComposer(renderer, rt);
composer.setSize(W, H);
composer.addPass(new RenderPass(scene, camera));
const useBloom = q.get('bloom') !== '0';
const bloomPass = new UnrealBloomPass(new THREE.Vector2(W, H), bgMode === 'night' ? 0.55 : 0.2, 0.5, bgMode === 'night' ? 0.88 : 0.97);
if (useBloom) composer.addPass(bloomPass);
composer.addPass(new OutputPass());

// ---- character ----
const def = PRESET_DEFS[q.get('char')] || VEYR_DEF;
const ch = CharacterBuilder.create(def);
scene.add(ch.group);
if (q.get('outline') === '0') ch.group.traverse((o) => { if (o.name.endsWith('_outline')) o.visible = false; });

// ---- camera views ----
const VIEWS = {
  front:   { yaw: 0.00, pitch: 0.03, dist: 4.7, ty: 0.96, fov: 30 },
  threeq:  { yaw: 0.62, pitch: 0.06, dist: 4.6, ty: 0.96, fov: 30 },
  threeqR: { yaw: -0.62, pitch: 0.06, dist: 4.6, ty: 0.96, fov: 30 },
  side:    { yaw: 1.50, pitch: 0.04, dist: 4.7, ty: 0.96, fov: 30 },
  back:    { yaw: 3.14, pitch: 0.05, dist: 4.7, ty: 0.96, fov: 30 },
  bust:    { yaw: 0.20, pitch: 0.02, dist: 2.05, ty: 1.42, fov: 28 },
  closeup: { yaw: 0.10, pitch: 0.02, dist: 1.18, ty: 1.66, fov: 27 },
  eyes:    { yaw: 0.10, pitch: 0.0, dist: 0.62, ty: 1.694, fov: 24 },
  lower:   { yaw: 0.22, pitch: -0.08, dist: 2.5, ty: 0.52, fov: 31 },
};
const v = { ...(VIEWS[q.get('view')] || VIEWS.front) };
for (const k of ['yaw', 'pitch', 'dist', 'ty', 'fov']) if (q.get(k) !== null) v[k] = num(k, v[k]);
const tx = num('tx', 0);

function placeCamera() {
  const cp = Math.cos(v.pitch), sp = Math.sin(v.pitch);
  camera.position.set(tx + Math.sin(v.yaw) * cp * v.dist, v.ty + sp * v.dist, Math.cos(v.yaw) * cp * v.dist + (num('tz', 0)));
  camera.lookAt(tx, v.ty, 0);
  camera.fov = v.fov;
  camera.updateProjectionMatrix();
}
placeCamera();

// ---- animation state ----
const state = {
  clip: q.get('clip') || 'idle',
  expression: q.get('expr') || 'calm',
  blink: num('blink', 0),
  mouthOpen: num('mouth', 0),
  gaze: q.get('gaze') ? q.get('gaze').split(',').map(Number) : undefined,
  sway: num('sway', 1),
  rootYaw: num('yawBody', 0),
  blendFrom: q.get('blendFrom') || undefined,
  blend: num('blend', 1),
  exprFrom: q.get('exprFrom') || undefined,
  exprBlend: num('exprBlend', 1),
  watch: q.get('watch') !== null ? q.get('watch') === '1' : undefined,
};
const T0 = num('t', 1.0);
function apply(t) {
  ch.update(t, state);
  composer.render();
}
apply(T0);

const hud = document.getElementById('hud');
if (SHOT) { hud.style.display = 'none'; }
window.__seek = (t) => { apply(t); return true; };
window.__info = { char: def.name, clip: state.clip, expr: state.expression, triangles: 0 };
{
  let tris = 0, meshes = 0;
  ch.group.traverse((o) => { if (o.isMesh && !o.name.endsWith('_outline')) { meshes++; const g = o.geometry; tris += (g.index ? g.index.count : g.attributes.position.count) / 3; } });
  window.__info.triangles = Math.round(tris); window.__info.meshes = meshes;
  window.__info.bones = ch.bonesList.length;
}
window.__ready = true;

if (!SHOT) {
  let t = T0, last = performance.now(), frames = 0, acc = 0, fps = 0;
  const loop = (now) => {
    const dt = Math.min(0.05, (now - last) / 1000); last = now; t += dt;
    frames++; acc += dt;
    if (acc > 0.5) { fps = frames / acc; frames = 0; acc = 0; }
    apply(t);
    hud.textContent = `CHARACTER LAB · ${def.name} · clip=${state.clip} expr=${state.expression}${state.blink ? ' blink' : ''}\n` +
      `tris ${window.__info.triangles} · meshes ${window.__info.meshes} · bones ${window.__info.bones} · ${fps.toFixed(0)} fps (preview)\n` +
      `speed walk ${CLIP_SPEEDS.walk} m/s · run ${CLIP_SPEEDS.run} m/s — deterministic __seek(t)`;
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}
