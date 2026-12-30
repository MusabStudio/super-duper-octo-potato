// Project Zero 4.0 — Story runtime. Consumes the compiled story timeline (timeline.json, kind
// "story-timeline") and plays it as a pure function of time: window.__seek(t) has no state carried
// between frames (only cached lookups/visibility flags keyed by the requested time).
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CharacterBuilder } from './anime/character/builder.js';
import { setAnimeKeyLight } from './anime/toon.js';
import { makeSkyTexture, makeGlowTexture } from './scene/textures.js';
import { createCaptions } from './scene/captions.js';
import { createEnvironmentRuntime, LIGHT_RIGS } from './director/runtime/environments.js';
import { createVfxRuntime } from './director/runtime/vfx.js';
import { TIME_PRESETS } from './director/environments/registry.js';
import { sampleTransform, clipAtTrack, expressionAt, valueAt, inWindows } from './director/core/tracks.js';
import { sampleShot } from './director/camera-director/director.js';

const q = new URLSearchParams(location.search);
const EP = (q.get('ep') || '').replace(/^\/+|\/+$/g, '');
const PLAY = q.get('play') === '1';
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
    fetch(`/${EP}/timeline.json`).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`timeline.json missing — run: npm run story:compile -- ${EP}`)))),
  ]);
  episode = a; timeline = b;
} catch (e) {
  fail(String(e && e.message ? e.message : e));
}
if (timeline.kind !== 'story-timeline') fail(`timeline.json is not a compiled story timeline (kind=${timeline.kind || '?'}). Run: npm run story:compile -- ${EP}`);

const W = timeline.width || episode.size?.[0] || 1080;
const H = timeline.height || episode.size?.[1] || 1920;
const FPS = timeline.fps || episode.fps || 24;
const DUR = timeline.duration;
const cssH = q.get('h') ? +q.get('h') : H;
document.documentElement.style.setProperty('--u', String(cssH / 1920));

// ---------- renderer / post ----------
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

// ---------- DOM ----------
const captionsEl = document.getElementById('captions');
const captions = createCaptions(captionsEl, timeline.lines || [], { height: H });
const tagEl = document.getElementById('tag');
const fadeEl = document.getElementById('fade');
const flashEl = document.getElementById('flash');
const endEl = document.getElementById('endcard');
const endBig = document.getElementById('endBig');
const endSmall = document.getElementById('endSmall');
const TAG = episode.tag || timeline.tag || '';
if (TAG) { tagEl.textContent = TAG; tagEl.style.display = 'block'; }
endBig.textContent = timeline.cues?.endCardText || timeline.title || '';
endSmall.textContent = timeline.cues?.endCardSub || 'PROJECT ZERO 4.0';

// ---------- lighting rig (single global rig, re-configured per active environment) ----------
const hemi = new THREE.HemisphereLight('#6378c8', '#0c101c', 0.5);
scene.add(hemi);
const ambient = new THREE.AmbientLight('#3a4a78', 0.16);
scene.add(ambient);
const keyLight = new THREE.DirectionalLight('#fff0e2', 1.55);
keyLight.castShadow = renderer.shadowMap.enabled;
keyLight.shadow.mapSize.set(1024, 1024);
keyLight.shadow.bias = -0.0006; keyLight.shadow.normalBias = 0.03;
if ('radius' in keyLight.shadow) keyLight.shadow.radius = 4;
if ('blurSamples' in keyLight.shadow) keyLight.shadow.blurSamples = 8;
scene.add(keyLight); scene.add(keyLight.target);
const rimLight = new THREE.DirectionalLight('#8fb6ff', 1.3);
scene.add(rimLight); scene.add(rimLight.target);
const _kd = new THREE.Vector3();
let curRigKey = '';
function configureRig(rig) {
  const span = rig.span || 5;
  const c = keyLight.shadow.camera;
  c.left = -span; c.right = span; c.top = span * 0.95; c.bottom = -span * 0.85; c.near = 0.5; c.far = 34;
  c.updateProjectionMatrix();
}

const skyCache = new Map();
function skyFor(time) {
  if (!skyCache.has(time)) skyCache.set(time, makeSkyTexture((TIME_PRESETS[time] || TIME_PRESETS.night).sky));
  return skyCache.get(time);
}

function applyLighting(env) {
  const tp = TIME_PRESETS[env.time] || TIME_PRESETS.night;
  const rig = LIGHT_RIGS[env.type] || LIGHT_RIGS.city_street;
  scene.background = skyFor(env.time);
  if (!scene.fog) scene.fog = new THREE.Fog(tp.fogColor, tp.fogNear, tp.fogFar);
  else { scene.fog.color.set(tp.fogColor); scene.fog.near = tp.fogNear; scene.fog.far = tp.fogFar; }
  hemi.color.set(tp.hemiSky); hemi.groundColor.set(tp.hemiGround); hemi.intensity = tp.hemi;
  ambient.color.set(tp.ambient); ambient.intensity = tp.ambientIntensity;
  keyLight.color.set(tp.key); keyLight.intensity = tp.keyIntensity;
  keyLight.position.set(rig.key[0], rig.key[1], rig.key[2]);
  keyLight.target.position.set(rig.keyTarget[0], rig.keyTarget[1], rig.keyTarget[2]);
  keyLight.target.updateMatrixWorld();
  _kd.set(rig.key[0] - rig.keyTarget[0], rig.key[1] - rig.keyTarget[1], rig.key[2] - rig.keyTarget[2]);
  setAnimeKeyLight(_kd.x, _kd.y, _kd.z);
  rimLight.color.set(tp.rim); rimLight.intensity = tp.rimIntensity * (rig.rimMul ?? 1);
  rimLight.position.set(rig.rim[0], rig.rim[1], rig.rim[2]);
  rimLight.target.position.set(rig.rimTarget[0], rig.rimTarget[1], rig.rimTarget[2]);
  rimLight.target.updateMatrixWorld();
  if (curRigKey !== env.type) { configureRig(rig); curRigKey = env.type; }
  return tp;
}

// ---------- environments (built once, switched by the env track) ----------
const glowTex = makeGlowTexture('#ffffff');
const envRuntimes = new Map();
for (const env of timeline.environments || []) {
  const rt = createEnvironmentRuntime(env, { mergeGeometries });
  rt.group.visible = false;
  scene.add(rt.group);
  envRuntimes.set(env.id, rt);
}
const envTrack = (timeline.envTrack || []).filter((e) => e.env && envRuntimes.has(e.environmentId));
if (!envTrack.length) fail('Story timeline has no environments to render.');

// ---------- cast (existing CharacterBuilder only) ----------
const hashStr = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0) % 997; };
const actors = new Map();
for (const c of timeline.cast || []) {
  const ch = CharacterBuilder.create(c.def || { name: c.id });
  const scale = c.scale || 1;
  if (Math.abs(scale - 1) > 1e-4) ch.rig.root.scale.setScalar(scale);
  ch.group.visible = false;
  scene.add(ch.group);
  const tr = timeline.tracks.characters?.[c.id] || null;
  actors.set(c.id, { id: c.id, c, ch, scale, seed: hashStr(c.id), tr });
}
const dialogueLines = (timeline.dialogue || []).filter((l) => l.characterId && actors.has(l.characterId));
const shots = (timeline.tracks.camera || []).slice().sort((a, b) => a.t0 - b.t0);

// ---------- VFX track ----------
const _vfxP = { x: 0, z: 0, y: 0, yaw: 0 };
const _vfxV = new THREE.Vector3();
const vfx = createVfxRuntime({
  scene, entries: timeline.tracks.vfx || [], glowTex,
  resolvePos(entry, t, out) {
    const p = { x: 0, z: 0, y: 0, yaw: 0 };
    if (entry.targetId && actors.has(entry.targetId)) sampleTransform(actors.get(entry.targetId).tr.transform, t, p);
    out.set(p.x, entry.params?.height ?? (entry.type === 'glow' ? 0 : 0), p.z);
    return out;
  },
});

// ---------- pure sampling helpers ----------
const clamp01 = (x) => Math.max(0, Math.min(1, x));
const smooth = (x) => { x = clamp01(x); return x * x * (3 - 2 * x); };
const lerp = (a, b, k) => a + (b - a) * k;
const wrapDeg = (d) => { d = ((d + 180) % 360 + 360) % 360 - 180; return d; };
const r6 = (v) => Math.round(v * 1e6) / 1e6;

function blinkAt(t, seed) {
  const cyc = 3.3 + (seed % 7) * 0.19;
  const p = (((t / cyc + seed * 0.317) % 1) + 1) % 1;
  const a = Math.abs(p - 0.5), b = Math.abs(p - 0.94);
  return clamp01(1 - Math.min(a, b) / 0.021);
}

/** Lip-sync mouth openness from the compiled word timings (0 after speech). */
function mouthFor(line, t) {
  if (t < line.start - 0.05 || t > line.speechEnd + 0.12) return 0;
  let amp = 0.1;
  for (const w of line.words || []) {
    if (t >= w.start - 0.03 && t <= w.end + 0.035) {
      amp = Math.max(amp, clamp01((t - (w.start - 0.03)) / 0.06) * clamp01(((w.end + 0.035) - t) / 0.06));
    }
  }
  const env = Math.min(1, (t - line.start + 0.05) / 0.05) * Math.min(1, Math.max(0, (line.speechEnd + 0.12 - t) / 0.09));
  const flut = 0.52 + 0.48 * Math.sin(t * 26.5 + line.start * 3.1) * Math.sin(t * 11.7 + 1.2);
  return clamp01(env * amp * (0.3 + 0.7 * flut));
}

function activeDialogueAt(t) {
  for (const l of dialogueLines) if (t >= l.start - 0.05 && t <= l.end + 0.1) return l;
  return null;
}

function gazeFor(actor, t, p) {
  const looks = actor.tr.looks || [];
  // Windows can overlap (a long gaze closed later by a newer segment); the most recently started window wins.
  let seg = null;
  for (const l of looks) if (t >= l.t0 && (l.t1 == null || t < l.t1) && (!seg || l.t0 >= seg.t0)) seg = l;
  if (!seg) return [0, 0];
  let tx, tz, ty;
  if (seg.targetId && actors.has(seg.targetId)) {
    const o = actors.get(seg.targetId);
    const tp = sampleTransform(o.tr.transform, t, { x: 0, z: 0, y: 0, yaw: 0 });
    tx = tp.x; tz = tp.z; ty = 1.52 * o.scale;
  } else if (seg.point) { tx = seg.point[0]; tz = seg.point[1]; ty = 1.3; }
  else return [0, 0];
  const dx = tx - p.x, dz = tz - p.z;
  const phi = Math.atan2(dx, dz) * 180 / Math.PI;
  const delta = wrapDeg(phi - p.yaw);
  const dist = Math.max(0.5, Math.hypot(dx, dz));
  const pitch = Math.atan2(ty - 1.55 * actor.scale, dist) * 180 / Math.PI;
  const k = Math.min(1, Math.max(0, (t - seg.t0) / 0.22));
  const gx = Math.max(-0.72, Math.min(0.72, delta / 62));
  const gy = Math.max(-0.42, Math.min(0.55, pitch / 30));
  return [gx * k, gy * k];
}

const leftPos = (env, t, anchorKey) => {
  const a = env.anchors?.[anchorKey] || env.anchors?.center || { x: 0, y: 1.3, z: -1 };
  return [a.x, a.y ?? 1.3, a.z];
};

function activeShotAt(t) {
  if (!shots.length) return { shot: null, index: 0 };
  let idx = 0;
  for (let i = 0; i < shots.length; i++) { if (shots[i].t0 <= t + 1e-6) idx = i; else break; }
  return { shot: shots[idx], index: idx };
}

function bloomAt(t) {
  const L = timeline.lighting || [];
  if (!L.length) return { strength: 0.5, radius: 0.55, threshold: 0.9 };
  let idx = 0;
  for (let i = 0; i < L.length; i++) { if (L[i].t0 <= t) idx = i; else break; }
  let cur = { ...L[idx].bloom };
  const mood = L[idx].mood || '';
  const bonus = /mysterious|suspense|ominous|eerie|noir/.test(mood) ? 0.05 : /intimate|warm|calm/.test(mood) ? -0.04 : 0;
  cur.strength = Math.max(0.1, cur.strength + bonus);
  if (idx > 0 && t < L[idx].t0 + 0.5) {
    const k = smooth((t - L[idx].t0) / 0.5);
    const prev = L[idx - 1].bloom;
    cur = { strength: lerp(prev.strength + bonus, cur.strength, k), radius: lerp(prev.radius, cur.radius, k), threshold: lerp(prev.threshold, cur.threshold, k) };
  }
  return cur;
}

// ---------- per-frame state ----------
let lastEnvId = null;
const _p = { x: 0, z: 0, y: 0, yaw: 0 };
const _tp = { x: 0, z: 0, y: 0, yaw: 0 };
const _camPos = new THREE.Vector3();
const _camLook = new THREE.Vector3();

function apply(tRaw) {
  const t = Math.max(0, Math.min(DUR, tRaw));
  // ----- active environment -----
  let envEntry = envTrack[0];
  for (const e of envTrack) if (e.t <= t + 1e-6) envEntry = e;
  const env = envEntry.env;
  if (env.id !== lastEnvId) {
    for (const [id, rt] of envRuntimes) rt.group.visible = id === env.id;
    applyLighting(env);
    lastEnvId = env.id;
  }
  const tpBase = TIME_PRESETS[env.time] || TIME_PRESETS.night;
  const tpEff = { ...tpBase, glyphGlow: Math.max(0.35, Math.min(1.15, tpBase.glyphGlow / 2.2)), lampGlow: Math.max(0.35, Math.min(1.15, tpBase.lampGlow / 2.2)) };
  const rt = envRuntimes.get(env.id);
  if (rt) rt.update(t, tpEff);

  // ----- characters -----
  const dlg = activeDialogueAt(t);
  for (const a of actors.values()) {
    const ch = a.ch;
    if (!a.tr) { ch.group.visible = false; continue; }
    const visible = inWindows(a.tr.visible, t);
    ch.group.visible = visible;
    // NOTE: hidden actors are still fully sampled below (root, bones, face) — only the group is hidden.
    // Skipping the update would leave stale transforms from whichever timestamp was probed last, which
    // breaks the "identical state for identical t in any order" guarantee of window.__probe / __seek.
    sampleTransform(a.tr.transform, t, _p);
    const seg = clipAtTrack(a.tr.clips, t);
    const clip = seg?.clip || 'idle';
    const ex = expressionAt(a.tr.expressions, t);
    const eyeKey = valueAt(a.tr.eyes, t, 0);
    const closed = clamp01(eyeKey.from + (eyeKey.value - eyeKey.from) * eyeKey.blend);
    const frozen = inWindows(a.tr.freezes, t);

    // speech: lip-sync + subtle talking brow
    let mouthOpen = 0;
    let speaking = false;
    if (dlg && dlg.characterId === a.id) {
      mouthOpen = mouthFor(dlg, t);
      speaking = mouthOpen > 0.01 || (t >= dlg.start && t <= dlg.speechEnd);
    }
    const naturalBlink = blinkAt(t, a.seed);
    const blink = clamp01(Math.max(closed, naturalBlink * (1 - closed)));
    if (closed > 0.5) mouthOpen = 0;
    const gaze = closed > 0.5 ? [0, 0] : gazeFor(a, t, _p);
    const moving = clip === 'walk' || clip === 'run';
    const state = {
      clip,
      blendFrom: seg?.blendFrom,
      blend: seg?.blend ?? 1,
      timeScale: seg?.timeScale ?? 1,
      sway: frozen ? 0.08 : moving ? 1.2 : 1.0,
      rootX: _p.x, rootY: 0, rootZ: _p.z, rootYaw: _p.yaw,
      expression: ex.expression || 'calm',
      exprFrom: ex.exprFrom || ex.expression || 'calm',
      exprBlend: ex.exprBlend,
      blink,
      gaze,
      mouthOpen,
      browRaise: speaking ? 0.0012 + 0.001 * mouthOpen : 0,
    };
    ch.update(t, state);
    // responsive listeners + talking head motion (post-update additive head rotation; purely a function of t)
    let nod = 0;
    if (speaking) nod += 1.3 * Math.sin(t * 5.4) * mouthOpen;
    else if (dlg && dlg.characterId !== a.id) {
      const resp = 0.55 + 0.45 * Math.sin(t * 1.7 + a.seed);
      nod += Math.sin(t * 2.5 + a.seed * 0.13) * 1.5 * resp + Math.sin(t * 0.8 + a.seed) * 0.6;
    }
    if (Math.abs(nod) > 1e-4) ch.bones.head.rotateX(nod * D2R);
  }

  // ----- camera -----
  const { shot, index: shotIdx } = activeShotAt(t);
  let shotId = null;
  if (shot) {
    shotId = shot.id;
    const c = sampleShot(shot, t);
    const sd = shotIdx * 1.618 + 0.37;
    const sh = q.get('shake') === '0' ? 0 : (c.shake ?? 0.012);
    const nx = (Math.sin(t * 2.3 + sd) * 0.5 + Math.sin(t * 5.1 + sd * 2.1) * 0.3) * sh;
    const ny = (Math.sin(t * 2.9 + sd + 1.3) * 0.5 + Math.sin(t * 6.1 + sd) * 0.3) * sh;
    _camPos.set(c.pos[0] + nx, c.pos[1] + ny, c.pos[2] + nx * 0.4);
    _camLook.set(c.look[0] + nx * 0.4, c.look[1] + ny * 0.4, c.look[2]);
    camera.position.copy(_camPos);
    camera.lookAt(_camLook);
    if (Math.abs(camera.fov - c.fov) > 1e-4) { camera.fov = c.fov; camera.updateProjectionMatrix(); }
  }

  // ----- VFX (meshes + DOM flash) -----
  const fx = vfx.update(t);

  // ----- bloom -----
  const bl = bloomAt(t);
  if (bloomPass) { bloomPass.strength = bl.strength; bloomPass.radius = bl.radius; bloomPass.threshold = bl.threshold; }

  // ----- DOM overlays -----
  captions.update(t);
  const ov = timeline.overlays || {};
  let fade = 0;
  const trs = ov.transitions || [];
  for (const tr of trs) {
    const p = (t - tr.at) / Math.max(1e-3, tr.duration);
    if (tr.type === 'fadeIn') { if (p > 0 && p < 1) fade = Math.max(fade, 1 - p); }
    else if (tr.type === 'fadeOut' && p > 0) {
      // A scene fade-out stays fully black until the next scene's fade-in has finished (multi-scene stories).
      const next = trs.find((n) => n.type === 'fadeIn' && n.sceneId !== tr.sceneId && n.at >= tr.at);
      if (t < (next ? next.at + next.duration : Infinity)) fade = Math.max(fade, Math.min(1, p));
    }
  }
  if (ov.fadeOut) { const p = (t - ov.fadeOut.start) / Math.max(1e-3, ov.fadeOut.duration); if (p > 0) fade = Math.max(fade, Math.min(1, p)); }
  fadeEl.style.opacity = fade.toFixed(4);
  const ecfg = ov.endCard;
  let ec = 0;
  if (ecfg) ec = smooth((t - ecfg.at) / 0.5) * (1 - smooth((t - (ecfg.at + ecfg.hold)) / Math.max(0.01, ecfg.out)));
  endEl.style.opacity = ec.toFixed(4);
  const captionsFade = Math.max(fade, ec);
  captionsEl.style.opacity = String(1 - captionsFade);
  if (TAG) tagEl.style.opacity = String(1 - smooth((t - ((ov.fadeOut?.start ?? DUR) - 0.15)) / 0.3));
  flashEl.style.opacity = fx.flash.toFixed(4);
  if (fx.flash > 0.001) flashEl.style.background = fx.flashColor;

  composer.render();

  // ----- state fingerprint (used by determinism tests via window.__probe) -----
  // FNV-1a hash of the caption DOM (karaoke spans + highlight classes) so caption state is fingerprinted too.
  let capHash = 2166136261;
  const capSrc = captionsEl.innerHTML + '|' + captionsEl.style.opacity;
  for (let i = 0; i < capSrc.length; i++) { capHash ^= capSrc.charCodeAt(i); capHash = Math.imul(capHash, 16777619); }
  const snap = {
    t: Math.round(t * 1000) / 1000, env: env.id, shot: shotId,
    camera: { pos: camera.position.toArray().map(r6), quat: camera.quaternion.toArray().map(r6), fov: r6(camera.fov) },
    bloom: bloomPass ? [r6(bloomPass.strength), r6(bloomPass.radius), r6(bloomPass.threshold)] : null,
    dom: { fade: fadeEl.style.opacity, end: endEl.style.opacity, flash: flashEl.style.opacity, tag: tagEl.style.opacity, captions: (capHash >>> 0).toString(16) },
    vfx: vfx.instances.map((it) => (it.fx ? { visible: it.fx.group.visible, pos: it.fx.group.position.toArray().map(r6) } : null)),
    chars: {},
  };
  for (const a of actors.values()) {
    const ch = a.ch;
    snap.chars[a.id] = {
      visible: ch.group.visible,
      root: [r6(ch.rig.root.position.x), r6(ch.rig.root.position.y), r6(ch.rig.root.position.z), r6(ch.rig.root.rotation.y)],
      head: ch.bones.head.quaternion.toArray().map(r6),
      spine: ch.bones.spine.quaternion.toArray().map(r6),
      armR: ch.bones.armR_upper.quaternion.toArray().map(r6),
      armL: ch.bones.armL_upper.quaternion.toArray().map(r6),
      thighL: ch.bones.thighL.quaternion.toArray().map(r6),
    };
  }
  return snap;
}

apply(0);
window.__seek = (t) => { apply(t); return true; };
window.__probe = (t) => apply(t);
// Main-scene render statistics (one color pass; shadow maps are not re-rendered) — used by `story:report`.
// Renderer.info.autoReset counts each EffectComposer pass separately, so reading it after composer.render()
// would only report the final full-screen OutputPass quad. This measures the actual scene pass and then
// re-renders the composed frame so the visible canvas is left untouched.
window.__sceneStats = (t) => {
  apply(t);
  const info = renderer.info;
  const prevAuto = info.autoReset, prevShadow = renderer.shadowMap.autoUpdate;
  renderer.setRenderTarget(null);
  info.autoReset = false; info.reset(); renderer.shadowMap.autoUpdate = false;
  renderer.render(scene, camera);
  const st = { calls: info.render.calls, triangles: info.render.triangles, lines: info.render.lines, points: info.render.points };
  renderer.shadowMap.autoUpdate = prevShadow; info.autoReset = prevAuto;
  composer.render();
  return st;
};
window.__cam = camera;
window.__scene = scene;
window.__renderer = renderer;
window.__duration = DUR;
window.__fps = FPS;
window.__size = [W, H];
window.__info = { film: 'story', title: timeline.title, duration: DUR, stats: timeline.stats, cues: timeline.cues, environments: timeline.environments.map((e) => `${e.id}:${e.type}:${e.time}`) };
window.__ready = true;

if (PLAY) {
  const audio = new Audio(`/${EP}/audio/mix.wav`);
  audio.preload = 'auto';
  audio.volume = 0.95;
  const playEl = document.getElementById('play');
  playEl.style.display = 'flex';
  let started = false;
  const loop = () => { if (!audio.paused && !audio.ended) apply(audio.currentTime); requestAnimationFrame(loop); };
  const start = () => {
    if (started) return;
    started = true;
    playEl.style.display = 'none';
    audio.play().then(() => requestAnimationFrame(loop)).catch(() => { started = false; playEl.style.display = 'flex'; });
  };
  playEl.addEventListener('click', start);
  audio.addEventListener('ended', () => {
    apply(DUR);
    playEl.textContent = 'REPLAY';
    playEl.style.display = 'flex';
    started = false;
    playEl.onclick = () => { audio.currentTime = 0; started = false; start(); };
  });
}
