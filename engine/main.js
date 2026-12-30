// Project Zero — runtime. Loads an episode + generated timeline, builds the world,
// and exposes window.__seek(t) so a headless browser can render deterministic frames.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { createTown } from './scene/world.js';
import { buildCast } from './scene/characters.js';
import { autoShot, cameraForShot } from './scene/camera.js';
import { createCaptions } from './scene/captions.js';

const q = new URLSearchParams(location.search);
const EP = (q.get('ep') || '').replace(/^\/+|\/+$/g, '');
const PLAY = q.get('play') === '1';
const clamp01 = (x) => Math.max(0, Math.min(1, x));
const lerp = (a, b, k) => a + (b - a) * k;
const D2R = Math.PI / 180;

function fail(msg) {
  const el = document.getElementById('err');
  el.style.display = 'block';
  el.textContent = msg;
  throw new Error(msg);
}

let episode, timeline;
try {
  const [a, b] = await Promise.all([
    fetch(`/${EP}/episode.json`).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`episode.json (${r.status})`)))),
    fetch(`/${EP}/timeline.json`).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`timeline.json missing — run: npm run voice -- ${EP}`)))),
  ]);
  episode = a; timeline = b;
} catch (e) {
  fail(String(e && e.message ? e.message : e));
}

const W = timeline.width || episode.size?.[0] || 1080;
const H = timeline.height || episode.size?.[1] || 1920;
const FPS = timeline.fps || episode.fps || 24;
const cssH = q.get('h') ? +q.get('h') : H;
document.documentElement.style.setProperty('--u', String(cssH / 1920));

// ---------- Renderer / scene ----------
const canvas = document.getElementById('stage');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(1);
renderer.setSize(W, H, false);
renderer.shadowMap.enabled = episode.shadows !== false && q.get('shadows') !== '0';
renderer.shadowMap.type = q.get('shadowtype') === 'pcfs' ? THREE.PCFSoftShadowMap : THREE.VSMShadowMap; // soft (blurred variance) shadows
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(34, W / H, 0.1, 320);
scene.add(camera);

// Post-processing chain: MSAA HDR render → bloom → sRGB output.
const useBloom = q.get('bloom') !== '0';
const msaa = q.get('msaa') !== null ? Number(q.get('msaa')) : (episode.msaa ?? 4);
const composerTarget = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, samples: msaa });
const composer = new EffectComposer(renderer, composerTarget);
composer.setSize(W, H);
composer.addPass(new RenderPass(scene, camera));
const bloomPass = new UnrealBloomPass(new THREE.Vector2(W, H), 0.5, 0.6, 0.8);
if (useBloom) composer.addPass(bloomPass);
composer.addPass(new OutputPass());

// ---------- Worlds ----------
const worldDefs = [];
for (const sc of timeline.scenes) {
  const key = `${sc.set || 'town'}|${sc.time || 'day'}`;
  if (!worldDefs.find((w) => w.key === key)) worldDefs.push({ key, set: sc.set || 'town', time: sc.time || 'day' });
}
if (!worldDefs.length) worldDefs.push({ key: 'town|day', set: 'town', time: 'day' });

const worlds = worldDefs.map((def) => {
  if (def.set !== 'town') fail(`Unknown set "${def.set}". Available: town`);
  const w = createTown({ time: def.time });
  w.key = def.key;
  const [fg, fn, ff] = w.fog;
  w.fogObj = new THREE.Fog(fg, fn, ff);
  scene.add(w.group);
  w.cast = buildCast(episode.cast || {}, w.group, 1);
  w.group.visible = false;
  return w;
});

// ---------- Cast layout ----------
const castNames = Object.keys(episode.cast || {});
const SLOTS =
  castNames.length <= 1 ? [[0, 0]] :
  castNames.length === 2 ? [[-1.25, 0], [1.25, 0]] :
  [[-1.55, 0], [1.55, 0], [0, -1.9], [-2.7, 0], [2.7, 0], [0, 1.4]];
const slotOf = (name) => SLOTS[castNames.indexOf(name)] || [0, 0];
const baseRotOf = (i) => (castNames.length > 1 && i === 0 ? 0.09 : castNames.length > 1 && i === 1 ? -0.09 : 0);

// ---------- Timeline helpers ----------
const lines = timeline.lines || [];
lines.forEach((L, i) => {
  L.index = i;
  L.who = L.who && L.who in (episode.cast || {}) ? L.who : 'narrator';
  L.shot = L.shot || 'auto';
  L.pose = L.pose || '';
  L.emotion = L.emotion || 'neutral';
  L.action = L.action || '';
});

function stageIndexAt(t) {
  if (!lines.length) return -1;
  if (t <= lines[0].start) return 0;
  if (t >= lines[lines.length - 1].start) return lines.length - 1;
  let lo = 0, hi = lines.length - 1, ans = 0;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lines[mid].start <= t) { ans = mid; lo = mid + 1; } else hi = mid - 1;
  }
  return ans;
}

function poseBefore(name, line) {
  for (let k = line.index - 1; k >= Math.max(0, line.index - 4); k--) {
    const p = lines[k];
    if (p.who === name) return line.start - p.end < 0.5 ? (p.pose || 'talk') : 'idle';
  }
  return 'idle';
}

function talkMouth(t, seed, L) {
  const env = Math.min(1, Math.max(0, (t - L.start) / 0.06)) * Math.min(1, Math.max(0, (L.end - t) / 0.09));
  const a = 0.5 + 0.5 * Math.sin(t * 25 + seed * 2.1) * Math.sin(t * 10.7 + 1.3 + seed);
  return clamp01(env * (0.2 + 0.8 * a));
}

/** State for one character at time t. Pure function of t. */
function charState(name, i, t, stage, stageIdx) {
  const [slotX, slotZ] = slotOf(name);
  const baseRot = baseRotOf(i);
  let x = slotX, z = slotZ, rotY = baseRot;
  let pose = 'idle', prevPose = 'idle', blend = 1;
  let emotion = 'neutral', mouth = 0, talking = false, action = '', moveAmt = 0;

  // Is this character speaking (or just finished speaking)?
  let own = null;
  for (let k = Math.max(0, stageIdx - 1); k <= Math.min(lines.length - 1, stageIdx + 2); k++) {
    const c = lines[k];
    if (c.who === name && t >= c.start && t < c.end + 0.4) { own = c; break; }
  }

  if (own) {
    if (t < own.end) {
      pose = own.pose || 'talk';
      prevPose = poseBefore(name, own);
      blend = clamp01((t - own.start) / 0.22);
      talking = true;
      emotion = own.emotion || 'neutral';
      mouth = talkMouth(t, i, own);

      const m = /^(walk|run|enter|exit):(left|right)$/.exec(own.action);
      if (m) {
        const kind = m[1], dir = m[2];
        const p = clamp01((t - own.start) / (own.end - own.start));
        const offX = dir === 'left' ? -8.5 : 8.5;
        const arrive = 0.7;
        const faceMove = dir === 'right' ? Math.PI / 2 : -Math.PI / 2;
        if (p < arrive) {
          const k = p / arrive;
          const e = k * k * (3 - 2 * k) * 0.55 + k * 0.45;
          x = slotX + offX * (1 - e);
          z = slotZ + 0.3;
          rotY = faceMove;
          moveAmt = 1;
          action = `${kind === 'run' ? 'run' : 'walk'}:${dir}`;
        } else {
          x = slotX;
          rotY = lerp(faceMove, baseRot, clamp01((p - arrive) / 0.16));
          z = slotZ + 0.3 * (1 - clamp01((p - arrive) / 0.12));
        }
      }
    } else {
      pose = 'idle';
      prevPose = own.pose || 'talk';
      blend = clamp01((t - own.end) / 0.26);
    }
  } else if (stage && stage.who !== name && t >= stage.start && t < stage.end + 0.05) {
    const e = stage.emotion || 'neutral';
    if (e === 'shocked' || e === 'angry' || e === 'scared') emotion = e;
  }

  const blink = ((t + i * 1.37 + 0.8) % 3.9) < 0.11;
  return { t, x, z, rotY, pose, prevPose, blend, emotion, mouth, blink, talking, action, moveAmt };
}

// ---------- Captions + tag ----------
const captions = createCaptions(document.getElementById('captions'), lines, { height: H });
const tagEl = document.getElementById('tag');
if (episode.tag) { tagEl.textContent = episode.tag; tagEl.style.display = 'block'; }

// ---------- Frame application ----------
const camLook = new THREE.Vector3();
const _v = new THREE.Vector3();

function apply(t) {
  t = Math.max(0, Math.min(timeline.duration, t));

  // Active scene → world
  let scIdx = 0;
  for (let s = 0; s < timeline.scenes.length; s++) {
    if (t >= timeline.scenes[s].start && t < timeline.scenes[s].end) { scIdx = s; break; }
    if (t >= timeline.scenes[timeline.scenes.length - 1].end) scIdx = timeline.scenes.length - 1;
  }
  const sc = timeline.scenes[scIdx] || { set: 'town', time: 'day' };
  const wkey = `${sc.set || 'town'}|${sc.time || 'day'}`;
  const world = worlds.find((w) => w.key === wkey) || worlds[0];
  for (const w of worlds) w.group.visible = w === world;
  scene.background = world.background;
  scene.fog = world.fogObj;
  if (world.bloom) {
    bloomPass.strength = world.bloom.strength;
    bloomPass.radius = world.bloom.radius;
    bloomPass.threshold = world.bloom.threshold;
  }

  const stageIdx = stageIndexAt(t);
  const stage = stageIdx >= 0 ? lines[stageIdx] : null;

  // Characters
  const states = {};
  for (let i = 0; i < castNames.length; i++) {
    const name = castNames[i];
    const st = charState(name, i, t, stage, stageIdx);
    states[name] = st;
    const ch = world.cast[name];
    if (ch) ch.update(st);
  }

  // Camera
  let shot = 'wide', p = 0, tx = 0, seed = 1;
  if (stage) {
    const speakerIsChar = stage.who !== 'narrator';
    shot = stage.shot && stage.shot !== 'auto' ? stage.shot : autoShot(stage.index, { speakerIsChar, castCount: castNames.length, action: stage.action });
    p = clamp01((t - stage.start) / Math.max(0.05, stage.end - stage.start));
    const frameAll = shot === 'wide' || shot === 'two' || shot === 'high';
    if (!frameAll) {
      if (speakerIsChar) tx = states[stage.who] ? states[stage.who].x : 0;
      else tx = SLOTS[0][0];
    }
    seed = stage.index * 3.7 + 1;
  }
  const cam = cameraForShot(shot, { p, tx, t, seed });
  camera.position.set(cam.pos[0], cam.pos[1], cam.pos[2]);
  camLook.set(cam.look[0], cam.look[1], cam.look[2]);
  camera.lookAt(camLook);
  if (Math.abs(camera.fov - cam.fov) > 1e-4) {
    camera.fov = cam.fov;
    camera.updateProjectionMatrix();
  }

  world.update(t);
  captions.update(t);
  composer.render();
}

// ---------- Init ----------
apply(0);
window.__seek = (t) => { apply(t); return true; };
window.__duration = timeline.duration;
window.__fps = FPS;
window.__size = [W, H];
window.__info = { lines: lines.length, worlds: worlds.map((w) => w.key), cast: castNames, merge: worlds.map((w) => w.stats) };
window.__ready = true;

// ---------- Realtime preview (only with ?play=1) ----------
if (PLAY) {
  const audio = new Audio(`/${EP}/audio/mix.wav`);
  audio.preload = 'auto';
  audio.volume = 0.9;
  const playEl = document.getElementById('play');
  playEl.style.display = 'flex';
  let started = false;
  const loop = () => {
    if (!audio.paused && !audio.ended) apply(audio.currentTime);
    requestAnimationFrame(loop);
  };
  const start = () => {
    if (started) return;
    started = true;
    playEl.style.display = 'none';
    audio.play().then(() => requestAnimationFrame(loop)).catch(() => { started = false; playEl.style.display = 'flex'; });
  };
  playEl.addEventListener('click', start);
  audio.addEventListener('ended', () => { apply(timeline.duration); playEl.textContent = 'REPLAY'; playEl.style.display = 'flex'; started = false; playEl.onclick = () => { audio.currentTime = 0; started = false; start(); }; });
}
