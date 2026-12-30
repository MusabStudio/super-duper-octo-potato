// Project Zero — cinematic film runtime (scripted set + director, same deterministic __seek(t) contract).
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { createThirteenthMinute } from './scene/cityfilm.js';
import { createAnimeVeyrDemo } from './scene/anime_demo.js';

const q = new URLSearchParams(location.search);
const EP = (q.get('ep') || '').replace(/^\/+|\/+$/g, '');
const PLAY = q.get('play') === '1';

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
    fetch(`/${EP}/timeline.json`).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`timeline.json missing — run: node tools/film_voice.mjs ${EP}`)))),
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

const canvas = document.getElementById('stage');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(1);
renderer.setSize(W, H, false);
renderer.shadowMap.enabled = q.get('shadows') !== '0';
renderer.shadowMap.type = q.get('shadowtype') === 'pcfs' ? THREE.PCFSoftShadowMap : THREE.VSMShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(34, W / H, 0.05, 420);

const msaa = q.get('msaa') !== null ? Number(q.get('msaa')) : (episode.msaa ?? 4);
const composerTarget = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, samples: msaa });
const composer = new EffectComposer(renderer, composerTarget);
composer.setSize(W, H);
composer.addPass(new RenderPass(scene, camera));
const bloomPass = new UnrealBloomPass(new THREE.Vector2(W, H), 0.8, 0.6, 0.8);
if (q.get('bloom') !== '0') composer.addPass(bloomPass);
composer.addPass(new OutputPass());

const film = episode.film === 'anime_veyr_demo'
  ? createAnimeVeyrDemo({ episode, timeline, scene, camera, bloomPass, height: H })
  : createThirteenthMinute({ episode, timeline, scene, camera, bloomPass, height: H });

function apply(t) {
  t = Math.max(0, Math.min(timeline.duration, t));
  film.update(t);
  composer.render();
}

apply(0);
window.__seek = (t) => { apply(t); return true; };
window.__cam = camera;
window.__scene = scene;
window.__duration = timeline.duration;
window.__fps = FPS;
window.__size = [W, H];
window.__info = { film: film.name, duration: timeline.duration, cues: timeline.cues };
window.__ready = true;

if (PLAY) {
  const audio = new Audio(`/${EP}/audio/mix.wav`);
  audio.preload = 'auto';
  audio.volume = 0.95;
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
  audio.addEventListener('ended', () => {
    apply(timeline.duration);
    playEl.textContent = 'REPLAY';
    playEl.style.display = 'flex';
    started = false;
    playEl.onclick = () => { audio.currentTime = 0; started = false; start(); };
  });
}
