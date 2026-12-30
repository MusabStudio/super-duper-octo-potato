#!/usr/bin/env node
// Project Zero 4.0 — Story-to-animation director CLI.
// Usage: node tools/story.mjs <compile|plan|validate|preview|render|report|stills> <storyDir> [flags]
//   compile  [--force] [--no-tts] [--no-mix]   interpret → resolve → plan → TTS/audio → timeline
//   plan                                       offline plan (no TTS / no audio)
//   validate                                   validate story IR + capability audit (no files written)
//   preview                                    compiled story in the browser with audio
//   render   [-- ...render flags]              full MP4 render (delegates to tools/render.mjs)
//   stills   [--times a,b,c] [--scale 0.5]     preview stills + contact sheet (delegates to tools/stills.mjs)
//   report   [--no-probe]                      measured report → out/report.md
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { ROOT, startServer, launchEngine } from './server.mjs';
import { interpretStory } from '../engine/director/story-interpreter/parser.js';
import { validateStoryIR } from '../engine/director/story-ir/validator.js';
import { resolveCast } from '../engine/director/characters/resolver.js';
import { resolveEnvironment } from '../engine/director/environments/resolver.js';
import { ACTIONS } from '../engine/director/actions/registry.js';
import { VFX_PRESETS } from '../engine/director/vfx/registry.js';
import { ENVIRONMENTS, TIME_PRESETS } from '../engine/director/environments/registry.js';
import { RIG_CAPABILITIES, MISSING_RIG_CAPABILITIES } from '../engine/director/characters/capabilities.js';
import { planStory } from '../engine/director/scene-planner/planner.js';
import { choreograph } from '../engine/director/choreography/choreographer.js';
import { directCameras } from '../engine/director/camera-director/director.js';
import { compileTimeline, estimateWords } from '../engine/director/timeline/compiler.js';

const BOOL = new Set(['force', 'no-tts', 'no-mix', 'no-open', 'no-probe', 'help']);

function parseArgs(argv) {
  const pos = []; const flags = {}; const rest = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--') { rest.push(...argv.slice(i + 1)); break; }
    if (a.startsWith('--')) {
      const k = a.slice(2);
      if (BOOL.has(k)) flags[k] = true;
      else { flags[k] = argv[++i]; }
    } else pos.push(a);
  }
  return { pos, flags, rest };
}

const readText = (p) => fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, '');
const readJson = (p) => JSON.parse(readText(p));
const writeJson = (p, obj) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, JSON.stringify(obj, null, 1)); };
const rel = (p) => path.relative(ROOT, p).replace(/\\/g, '/');
const slugOf = (epRel) => epRel.split('/').pop();

// ---------------------------------------------------------------------------------------------------
// Story input loading + config overrides
// ---------------------------------------------------------------------------------------------------
function loadStory(epRel) {
  const dir = path.join(ROOT, epRel);
  if (!fs.existsSync(dir)) throw new Error(`Story folder not found: ${epRel}`);
  const mdPath = path.join(dir, 'story.md');
  const jsonPath = path.join(dir, 'story.json');
  const cfg = fs.existsSync(jsonPath) ? readJson(jsonPath) : {};
  let input, sourceName;
  if (fs.existsSync(mdPath)) {
    input = { text: readText(mdPath) };
    sourceName = cfg.title || slugOf(epRel);
  } else if (cfg.story && typeof cfg.story === 'string') {
    input = { json: cfg };
    sourceName = cfg.title || slugOf(epRel);
  } else if (fs.existsSync(jsonPath)) {
    input = { json: cfg };
    sourceName = cfg.title || slugOf(epRel);
  } else {
    throw new Error(`No story.md or story.json in ${epRel}`);
  }
  return { cfg, input, sourceName, dir };
}

function applyConfig(ir, cfg, epRel) {
  const id = cfg.id || slugOf(epRel);
  const p = ir.project;
  p.id = id;
  if (cfg.title) p.title = cfg.title;
  p.tag = cfg.tag || p.tag || p.title.toUpperCase();
  p.fps = Number(cfg.fps || p.fps || 24);
  p.duration = cfg.duration ?? p.duration ?? null;
  p.aspectRatio = cfg.aspectRatio || p.aspectRatio || '9:16';
  p.tts = cfg.tts || 'kokoro';
  p.voice = cfg.voice || 'am_michael';
  p.voiceSpeed = Number(cfg.voiceSpeed ?? 1.04);
  p.lang = cfg.lang || 'en-us';
  if (cfg.msaa !== undefined) p.msaa = cfg.msaa;
  if (cfg.music) ir.audio.music = { style: cfg.music.style || 'drone', gain: cfg.music.gain ?? 0.24 };
  // cast overrides by id or lowercase name
  const overrides = cfg.cast || {};
  for (const c of ir.cast) {
    const o = overrides[c.id] || overrides[c.name] || overrides[String(c.name).toLowerCase()];
    if (!o || typeof o !== 'object') continue;
    for (const k of ['voice', 'preset', 'archetype', 'personality', 'defaultExpression', 'description', 'appearance']) {
      if (o[k] !== undefined) c[k] = o[k];
    }
  }
  if (cfg.options && typeof cfg.options === 'object') p.options = { ...cfg.options };
  return ir;
}

// ---------------------------------------------------------------------------------------------------
// Capability report
// ---------------------------------------------------------------------------------------------------
function buildCapabilitiesReport({ ir, epRel, rc, envs, plan }) {
  const used = new Map();
  for (const sc of ir.scenes) {
    for (const ev of sc.events || []) {
      if (ev.type !== 'action') continue;
      const name = String(ev.action || '').toUpperCase();
      const def = ACTIONS[name];
      if (!used.has(name)) used.set(name, { action: name, support: def ? def.support : 'unknown', category: def?.category || 'unknown', events: [], kinds: [] });
      const u = used.get(name);
      u.events.push(ev.id);
      if (ev.kind && !u.kinds.includes(ev.kind)) u.kinds.push(ev.kind);
      if (ev.targetType === 'object' || ev.modifiers?.targetKind === 'object') u.objectTarget = true;
      if (ev.rawAction && String(ev.rawAction).toUpperCase() !== name) u.raw = ev.rawAction;
    }
  }
  const actionsUsed = [...used.values()].map((u) => {
    const def = ACTIONS[u.action];
    return {
      action: u.action, support: u.support, category: u.category, events: u.events, kinds: u.kinds,
      supportedByPlanner: u.support === 'supported',
      reason: def?.reason || null, suggestion: def?.suggestion || null,
      desc: def?.desc || null,
    };
  });
  const supported = [], unsupported = [];
  for (const [k, v] of Object.entries(ACTIONS)) (v.support === 'supported' ? supported : unsupported).push(k);
  return {
    version: '4.0', kind: 'capabilities-report', story: ir.project.title, storyDir: epRel,
    generatedBy: 'tools/story.mjs',
    characters: rc.cast.map((c) => ({
      id: c.id, name: c.name, presetId: c.presetId, generated: c.generated, voice: c.voice, personality: c.personality,
      defaultExpression: c.defaultExpression, scale: c.scale, capabilities: c.capabilities, notSupportedByRig: MISSING_RIG_CAPABILITIES,
    })),
    rigCapabilities: RIG_CAPABILITIES,
    environments: envs.map((e) => ({
      id: e.id, type: e.type, label: e.label, time: e.time, guessedType: !!e.guessed, features: e.features, atmosphere: e.atmosphere,
      supportedFeatures: ENVIRONMENTS[e.type]?.supportedFeatures || [], timePresets: Object.keys(TIME_PRESETS),
    })),
    actionsUsed, actionRegistry: { supported, unsupported },
    unsupportedInPlan: plan ? plan.unsupported : [],
    vfxPresets: Object.entries(VFX_PRESETS).map(([name, v]) => ({ name, label: v.label, approximation: !!v.approximation, note: v.note || null })),
    limitations: [
      'Segmented rigid character rig: no hand-target IK, no finger bones, no skinned mesh, no foot IK.',
      'Object interactions (PICK_UP, DROP, HOLD, PLACE, OPEN, CLOSE, TOUCH, INTERACT_WITH, EVADE, ENERGY_CHARGE, ENERGY_RELEASE, IMPACT_REACTION, FALL, RECOVERY) are reported as unsupported and never executed.',
      'Shockwave, magicCircle, energyAura and crack VFX are stylised approximations.',
      'The markdown story interpreter is rule-based (pattern grammar), not a language model; unmatched sentences are reported as unknown events.',
      'Kokoro TTS provides line durations only; word timings inside each line are estimated proportionally unless the edge engine is used.',
      'Videos are 1080x1920 at the project fps; all rendering is local (Three.js in headless Chromium + ffmpeg).',
    ],
  };
}

// ---------------------------------------------------------------------------------------------------
// Pipeline
// ---------------------------------------------------------------------------------------------------
function buildResolvers(ir) {
  const rc = resolveCast(ir.cast);
  const envs = ir.environments.map((e, i) => resolveEnvironment(e, i));
  const envDiags = [];
  for (const e of envs) for (const d of e.diagnostics || []) envDiags.push({ ...d, stage: 'environment' });
  return { rc, envs, envDiags };
}

function runPipeline({ ir, rc, envs, envDiags, validation, voice, cfg }) {
  const fps = ir.project.fps;
  const options = {
    fps, voiceSpeed: ir.project.voiceSpeed, narratorVoice: ir.project.voice,
    ...(cfg.options || {}),
  };
  const { plan, diagnostics } = planStory({ ir, resolvedCast: rc.cast, environments: envs, voice, options });
  const tracks = choreograph(plan);
  const cam = directCameras(plan, tracks.characters);
  for (const d of tracks.diagnostics || []) diagnostics.push(d);
  const allDiags = [...validation.diagnostics, ...rc.diagnostics, ...envDiags, ...diagnostics, ...cam.diagnostics];
  const tl = compileTimeline({ ir, plan, tracks, shots: cam.shots, voice, diagnostics: allDiags });
  return { plan, tracks, cam, tl, diagnostics: allDiags };
}

function voiceFromManifest(lines, manifest) {
  const out = [];
  for (const l of lines) {
    const m = manifest[l.id];
    if (!m || !(m.duration > 0.05)) continue;
    const words = Array.isArray(m.words) && m.words.length
      ? m.words.map((w) => ({ w: w.w, start: l.at + w.start, end: l.at + Math.max(w.start + 0.05, w.end) }))
      : estimateWords(l.text, l.at, m.duration);
    out.push({ id: l.id, start: l.at, end: l.at + m.duration, duration: m.duration, words, wordsEstimated: !(Array.isArray(m.words) && m.words.length) });
  }
  return { lines: out, manifest };
}

function episodeForVoice({ ir, plan, cfg, id }) {
  const p = ir.project;
  return {
    id, mode: 'story', title: p.title, tag: p.tag, fps: p.fps, size: [1080, 1920], duration: plan.duration,
    tts: p.tts, lang: p.lang, voice: p.voice, voiceSpeed: p.voiceSpeed,
    music: cfg.music || ir.audio.music || { style: 'drone', gain: 0.24 },
    lines: plan.dialogue.map((d) => ({ id: d.lineId, who: d.who, text: d.text, at: d.start, voice: d.voice, speed: d.speed ?? p.voiceSpeed })),
    fx: plan.sfx.map((s) => ({ type: s.type, at: s.at, gain: s.gain, dur: s.dur })),
  };
}

function linesChanged(prevEp, lines) {
  if (!prevEp || !Array.isArray(prevEp.lines)) return false;
  const byId = new Map(prevEp.lines.map((l) => [l.id, l]));
  for (const l of lines) {
    const o = byId.get(l.id);
    if (!o) return true;
    if (o.text !== l.text || o.voice !== l.voice || Number(o.speed) !== Number(l.speed)) return true;
  }
  return false;
}

function writeIrDocs(epRel, ir, validation) {
  const dir = path.join(ROOT, epRel);
  ir.diagnostics.validation = validation;
  writeJson(path.join(dir, 'story-ir.json'), ir);
}

function writePlanDocs(epRel, { ir, rc, envs, plan, tl }) {
  const dir = path.join(ROOT, epRel);
  writeJson(path.join(dir, 'scene-plan.json'), plan);
  writeJson(path.join(dir, 'capabilities-report.json'), buildCapabilitiesReport({ ir, epRel, rc, envs, plan }));
  writeJson(path.join(dir, 'characters', 'cast.json'), { cast: rc.cast.map((c) => ({ id: c.id, name: c.name, presetId: c.presetId, generated: c.generated, voice: c.voice, personality: c.personality, defaultExpression: c.defaultExpression, scale: c.scale, capabilities: c.capabilities, def: c.def })) });
  if (tl) {
    writeJson(path.join(dir, 'timeline.json'), tl);
    writeJson(path.join(dir, 'timeline', 'story-timeline.json'), tl);
  }
}

function compileStory(epRel, flags = {}) {
  const { cfg, input, sourceName } = loadStory(epRel);
  const ir = applyConfig(interpretStory({ ...input, sourceName }), cfg, epRel);
  const validation = validateStoryIR(ir);
  const { rc, envs, envDiags } = buildResolvers(ir);
  const id = ir.project.id;
  const dir = path.join(ROOT, epRel);
  writeIrDocs(epRel, ir, validation);

  // pass 0: estimated durations
  let res = runPipeline({ ir, rc, envs, envDiags, validation, voice: null, cfg });
  const manifestPath = path.join(dir, 'audio', 'lines', 'tts.json');
  const doTts = !flags['no-tts'];

  if (!doTts) {
    res.tl.mode = 'story'; res.tl.episode = id;
    res.plan.diagnostics = res.diagnostics;
    writePlanDocs(epRel, { ir, rc, envs, plan: res.plan, tl: res.tl });
    return { ir, validation, rc, envs, res, epJson: null, ttsRun: false };
  }

  // TTS convergence loop: audio placement (episode.json lines[].at) must match the planned line starts.
  const epPath = path.join(dir, 'episode.json');
  const prevEp = fs.existsSync(epPath) ? readJson(epPath) : null;
  let forceFirst = !!flags.force;
  let epJson = null; let manifest = {}; let first = true; let lastVoice = null;
  for (let iter = 0; iter < 5; iter++) {
    epJson = episodeForVoice({ ir, plan: res.plan, cfg, id });
    if (first && linesChanged(prevEp, epJson.lines)) forceFirst = true;
    writeJson(epPath, epJson);
    const args = [path.join(ROOT, 'tools', 'film_voice.mjs'), epRel];
    if (first && forceFirst) args.push('--force');
    if (flags['no-mix']) args.push('--no-mix');
    const r = spawnSync(process.execPath, args, { stdio: 'inherit', cwd: ROOT });
    if (r.status !== 0) throw new Error(`film_voice failed with exit code ${r.status}`);
    manifest = fs.existsSync(manifestPath) ? readJson(manifestPath) : {};
    lastVoice = voiceFromManifest(epJson.lines, manifest);
    const next = runPipeline({ ir, rc, envs, envDiags, validation, voice: lastVoice, cfg });
    const same = next.plan.dialogue.length === epJson.lines.length && next.plan.dialogue.every((d, i) => Math.abs(d.start - epJson.lines[i].at) < 0.02);
    res = next; first = false;
    if (same) break;
    if (iter === 4) console.warn('[story] warning: dialogue line starts did not fully converge; using the last pass.');
  }
  res.tl.mode = 'story'; res.tl.episode = id;
  res.plan.diagnostics = res.diagnostics;
  res.tl.stats.ttsLines = lastVoice ? lastVoice.lines.length : 0;
  res.tl.stats.voiceWordTimingsEstimated = lastVoice ? lastVoice.lines.some((l) => l.wordsEstimated) : false;
  writePlanDocs(epRel, { ir, rc, envs, plan: res.plan, tl: res.tl });
  return { ir, validation, rc, envs, res, epJson, ttsRun: true };
}

// ---------------------------------------------------------------------------------------------------
// Output helpers
// ---------------------------------------------------------------------------------------------------
function printDiags(diags, limit = 40) {
  const order = { error: 0, warning: 1, suggestion: 2, info: 3 };
  const sorted = [...diags].sort((a, b) => (order[a.level] ?? 9) - (order[b.level] ?? 9));
  let n = 0;
  for (const d of sorted) {
    if (n++ >= limit) { console.log(`  … ${sorted.length - limit} more`); break; }
    console.log(`  [${d.level}] ${d.code}: ${d.message}`);
  }
  if (!sorted.length) console.log('  (none)');
}

function printSummary(epRel, { ir, validation, rc, envs, res }) {
  const { plan, tl } = res;
  const counts = {};
  for (const l of validation.errors) counts.error = (counts.error || 0) + 1;
  for (const l of validation.warnings) counts.warning = (counts.warning || 0) + 1;
  console.log(`\n[story] ${ir.project.id || epRel} — ${ir.project.title}`);
  console.log(`  cast: ${rc.cast.map((c) => `${c.name}(${c.presetId}${c.generated ? '*' : ''}, ${c.voice})`).join(', ')}`);
  console.log(`  environments: ${envs.map((e) => `${e.type}@${e.time}[${e.features.join('+')}]`).join(', ')}`);
  console.log(`  scenes: ${plan.scenes.length} | beats: ${plan.scenes.reduce((a, s) => a + s.beats.length, 0)} | shots: ${tl.tracks.camera.length} | dialogue: ${plan.dialogue.length} | sfx: ${plan.sfx.length} | vfx: ${tl.tracks.vfx.length} | props: ${tl.tracks.props.length}`);
  console.log(`  duration: ${plan.duration}s (content ends ${plan.contentEnd}s) | fps ${ir.project.fps} | music ${tl.music.style} gain ${tl.music.gain}`);
  const unsupported = plan.unsupported || [];
  if (unsupported.length) {
    console.log(`  unsupported actions dropped (${unsupported.length}):`);
    for (const u of unsupported) console.log(`    - ${u.action || u.eventId}: ${u.reason || ''}${u.suggestion ? ' | suggestion: ' + u.suggestion : ''}`);
  }
  const unknown = ir.diagnostics?.unknown || [];
  if (unknown.length) console.log(`  unknown/unresolved items: ${unknown.length} (see diagnostics)`);
  console.log(`  diagnostics: ${validation.errors.length} error(s), ${validation.warnings.length} warning(s), ${validation.suggestions.length} suggestion(s)`);
  if (validation.errors.length) { console.log('  ERRORS:'); printDiags(validation.errors, 20); }
  if (validation.warnings.length) { console.log('  WARNINGS:'); printDiags(validation.warnings, 20); }
}

function cmdValidate(epRel) {
  const { cfg, input, sourceName } = loadStory(epRel);
  const ir = applyConfig(interpretStory({ ...input, sourceName }), cfg, epRel);
  const validation = validateStoryIR(ir);
  const { rc, envs } = buildResolvers(ir);
  const caps = buildCapabilitiesReport({ ir, epRel, rc, envs, plan: null });
  console.log(`[validate] ${epRel} — ${ir.project.title} (${ir.project.format})`);
  console.log(`  events: ${ir.scenes.reduce((a, s) => a + s.events.length, 0)} | unknown: ${(ir.diagnostics?.unknown || []).length} | ambiguities: ${(ir.diagnostics?.ambiguities || []).length}`);
  for (const s of ir.scenes) console.log(`  scene ${s.id} "${s.title}": ${s.events.length} events, cast ${s.characters.join(',') || '-'}`);
  printDiags(validation.diagnostics, 60);
  const bad = caps.actionsUsed.filter((a) => a.support !== 'supported');
  if (bad.length) {
    console.log('  capability audit:');
    for (const a of bad) console.log(`    - ${a.action}: ${a.support} (${a.reason || 'no handler'})${a.suggestion ? '\n        suggestion: ' + a.suggestion : ''}`);
  }
  console.log(validation.ok ? '[validate] OK (no structural errors)' : `[validate] FAILED (${validation.errors.length} error(s))`);
  process.exit(validation.ok ? 0 : 1);
}

const HELP = `Project Zero 4.0 — story compiler
Usage: node tools/story.mjs <command> <storyDir> [flags]
  compile   [--force] [--no-tts] [--no-mix]   interpret + plan + TTS/audio + timeline
  plan                                        offline plan only (no TTS, estimated word timings)
  validate                                    structural validation + capability audit
  preview                                     play compiled story in the browser (with audio)
  stills    [--times a,b,c] [--scale 0.5] [--count N]
  render    [-- --profile preview --scale 0.5 ...]   full MP4 render (delegates to tools/render.mjs)
  report    [--no-probe]                      measured report → <storyDir>/out/report.md`;

async function cmdReport(epRel, flags) {
  const dir = path.join(ROOT, epRel);
  const need = ['story-ir.json', 'scene-plan.json', 'capabilities-report.json', 'timeline.json'];
  for (const f of need) if (!fs.existsSync(path.join(dir, f))) throw new Error(`Missing ${epRel}/${f} — run: npm run story:compile -- ${epRel}`);
  const ir = readJson(path.join(dir, 'story-ir.json'));
  const plan = readJson(path.join(dir, 'scene-plan.json'));
  const caps = readJson(path.join(dir, 'capabilities-report.json'));
  const tl = readJson(path.join(dir, 'timeline.json'));
  if (tl.kind !== 'story-timeline') throw new Error(`${epRel}/timeline.json is not a compiled story timeline`);

  // event / action counts
  const evTypes = {}; const actionsUsed = {};
  for (const s of ir.scenes) for (const e of s.events) {
    evTypes[e.type] = (evTypes[e.type] || 0) + 1;
    if (e.type === 'action') actionsUsed[e.action] = (actionsUsed[e.action] || 0) + 1;
  }
  const shotTypes = {}; for (const sh of tl.tracks.camera) shotTypes[sh.type] = (shotTypes[sh.type] || 0) + 1;
  const beatTypes = {}; for (const s of plan.scenes) for (const b of s.beats) beatTypes[b.type] = (beatTypes[b.type] || 0) + 1;

  // out mp4 measured via ffprobe
  const outDir = path.join(dir, 'out');
  const mp4s = fs.existsSync(outDir) ? fs.readdirSync(outDir).filter((f) => f.endsWith('.mp4')) : [];
  const renders = [];
  for (const f of mp4s) {
    const p = path.join(outDir, f);
    let probe = null;
    try {
      const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration,size,bit_rate', '-show_entries', 'stream=codec_name,width,height,r_frame_rate', '-of', 'json', p], { encoding: 'utf8' });
      if (r.status === 0) probe = JSON.parse(r.stdout);
    } catch { /* ignore */ }
    renders.push({ file: `out/${f}`, bytes: fs.statSync(p).size, probe });
  }
  const benchPath = path.join(outDir, 'bench.json');
  const bench = fs.existsSync(benchPath) ? readJson(benchPath) : null;

  // WebGL probe (draw calls, triangles, objects): measured at 3 points across the content (25% / 55% / 80%)
  // unless --at t is given; the busiest of those frames is reported as the peak.
  let gl = null;
  const W = tl.width || 1080, H = tl.height || 1920;
  if (!flags['no-probe'] && fs.existsSync(path.join(dir, 'episode.json'))) {
    const cEnd = tl.contentEnd || tl.duration;
    const probeTimes = flags.at !== undefined ? [Number(flags.at)]
      : [cEnd * 0.25, cEnd * 0.55, cEnd * 0.8].map((t) => Number(t.toFixed(2)));
    try {
      const eng = await launchEngine({ ep: epRel, width: Math.round(W * 0.5), height: Math.round(H * 0.5), extra: 'msaa=0', page: 'engine/story.html' });
      gl = await eng.page.evaluate((times) => {
        const r = window.__renderer; const s = window.__scene;
        const per = [];
        for (const t of times) {
          const st = window.__sceneStats ? window.__sceneStats(t) : (r ? r.info.render : { calls: null, triangles: null, lines: null, points: null });
          per.push({ t, drawCalls: st.calls, triangles: st.triangles, lines: st.lines, pointsDrawn: st.points });
        }
        let meshes = 0, visibleMeshes = 0, sprites = 0, points = 0, lights = 0;
        s.traverse((o) => {
          let vis = o.visible; for (let p = o.parent; vis && p; p = p.parent) vis = p.visible;
          if (o.isMesh) { meshes++; if (vis) visibleMeshes++; }
          if (o.isSprite) sprites++; if (o.isPoints) points++; if (o.isLight) lights++;
        });
        const peak = per.reduce((a, b) => (b.drawCalls > a.drawCalls ? b : a), per[0]);
        const low = per.reduce((a, b) => (b.drawCalls < a.drawCalls ? b : a), per[0]);
        return {
          drawCallsPeak: peak.drawCalls, drawCallsPeakAt: peak.t, drawCallsMin: low.drawCalls,
          trianglesPeak: Math.max(...per.map((x) => x.triangles || 0)), linesPeak: Math.max(...per.map((x) => x.lines || 0)), pointsDrawnPeak: Math.max(...per.map((x) => x.pointsDrawn || 0)),
          geometries: r ? r.info.memory.geometries : null, textures: r ? r.info.memory.textures : null,
          sceneMeshes: meshes, visibleMeshes, sprites, particleSystems: points, lights,
          programs: r && r.info.programs ? r.info.programs.length : null,
          probeTimes: per,
        };
      }, probeTimes);
      if (eng.logs?.length) gl.console = eng.logs.slice(0, 6);
      await eng.close();
    } catch (e) { gl = { error: String(e && e.message ? e.message : e) }; }
  }

  // ---- markdown report ----
  const L = [];
  L.push(`# Story report — ${tl.title}`);
  L.push('');
  L.push(`- Story folder: \`${epRel}\``);
  L.push(`- Source format: ${ir.project.format} | fps ${tl.fps} | ${W}×${H} | duration ${tl.duration}s (content ${tl.contentEnd}s)`);
  L.push(`- Music: ${tl.music.style} (gain ${tl.music.gain}) | TTS engine: ${ir.project.tts || 'kokoro'} | word timings estimated: ${tl.stats.voiceWordTimingsEstimated ? 'yes' : 'no'}${tl.stats.voiceWordTimingsEstimated && tl.stats.ttsLines ? ' (Kokoro has no word-level timestamps: line duration is real, word highlight times are interpolated)' : ''}`);
  L.push('');
  L.push('## Counts');
  L.push('');
  L.push('| Metric | Value |');
  L.push('|---|---|');
  L.push(`| Scenes | ${plan.scenes.length} |`);
  L.push(`| Characters | ${tl.cast.length} (${tl.cast.map((c) => `${c.name}:${c.presetId}`).join(', ')}) |`);
  L.push(`| Environments | ${tl.environments.map((e) => `${e.type}@${e.time}`).join(', ')} |`);
  L.push(`| Props (track) | ${tl.tracks.props.length}${tl.tracks.props.length ? ' (' + tl.tracks.props.map((p) => p.kind).join(', ') + ')' : ''} |`);
  L.push(`| Story events | ${ir.scenes.reduce((a, s) => a + s.events.length, 0)} (${Object.entries(evTypes).map(([k, v]) => `${k}:${v}`).join(', ')}) |`);
  L.push(`| Unknown sentences | ${(ir.diagnostics?.unknown || []).length} |`);
  L.push(`| Planned beats | ${plan.scenes.reduce((a, s) => a + s.beats.length, 0)} (${Object.entries(beatTypes).map(([k, v]) => `${k}:${v}`).join(', ')}) |`);
  L.push(`| Camera shots | ${tl.tracks.camera.length} (${Object.entries(shotTypes).map(([k, v]) => `${k}:${v}`).join(', ')}) |`);
  L.push(`| Dialogue lines | ${tl.dialogue.length} |`);
  L.push(`| SFX cues | ${tl.sfx.length}${tl.sfx.length ? ' (' + tl.sfx.map((s) => s.type).join(', ') + ')' : ''} |`);
  L.push(`| VFX cues | ${tl.tracks.vfx.length}${tl.tracks.vfx.length ? ' (' + tl.tracks.vfx.map((s) => s.type).join(', ') + ')' : ''} |`);
  L.push(`| Unsupported actions dropped | ${plan.unsupported.length} |`);
  L.push('');
  L.push('## Actions used');
  L.push('');
  for (const a of caps.actionsUsed) L.push(`- \`${a.action}\` — ${a.support}${a.support !== 'supported' ? ` — ${a.reason || ''} (suggestion: ${a.suggestion || 'n/a'})` : ''}`);
  if (!caps.actionsUsed.length) L.push('- (none)');
  L.push('');
  L.push('## GPU / WebGL probe');
  L.push('');
  if (gl && !gl.error) {
    L.push(`Measured at ${gl.probeTimes?.length || 1} timestamp(s) across the content (${Math.round(W * 0.5)}×${Math.round(H * 0.5)}, msaa 0, headless Chromium + ANGLE D3D11). drawCalls/triangles/lines/pointsDrawn are for the main scene color pass (shadow maps and post-processing passes excluded); peak = busiest probed frame:`);
    L.push('');
    L.push('| Metric | Value |');
    L.push('|---|---|');
    for (const [k, v] of Object.entries(gl)) if (typeof v !== 'object') L.push(`| ${k} | ${v} |`);
    L.push('');
    if (gl.probeTimes?.length) L.push(`Per-frame probe: ${gl.probeTimes.map((p) => `t=${p.t}s → ${p.drawCalls} calls / ${p.triangles} tris`).join('; ')}`);
  } else L.push(`- probe unavailable: ${gl?.error || 'not run'}`);
  L.push('');
  L.push('## Renders');
  L.push('');
  if (renders.length) {
    for (const r of renders) {
      const st = r.probe?.streams?.[0] || {}; const fm = r.probe?.format || {};
      L.push(`- \`${r.file}\`: ${(r.bytes / 1048576).toFixed(2)} MB, ${st.width}×${st.height}, ${st.r_frame_rate} fps, ${st.codec_name}, duration ${Number(fm.duration || 0).toFixed(2)}s, bitrate ${Math.round(Number(fm.bit_rate || 0) / 1000)} kb/s`);
    }
  } else L.push('- no MP4 rendered yet (`npm run story:render -- ' + epRel + '`)');
  if (bench) L.push(`- bench: ${bench.benchFrames} frames, capture ${bench.msPerFrame} ms/frame, est. full ${bench.estFullRenderMin} min @ ${bench.width}×${bench.height}, ${bench.profile || 'production'}`);
  if (bench?.render) L.push(`- render timing: ${bench.render.frames} frames in ${bench.render.seconds}s (${bench.render.msPerFrameAvg} ms/frame avg) → ${bench.render.file} (${(bench.render.bytes / 1048576).toFixed(2)} MB, ${bench.render.width}×${bench.render.height} @ ${bench.render.fps} fps)`);
  L.push('');
  L.push('## Diagnostics');
  L.push('');
  const ds = tl.diagnostics || [];
  if (!ds.length) L.push('- (none)');
  for (const d of ds) L.push(`- [${d.level}] ${d.code} (${d.stage || 'pipeline'}): ${d.message}`);
  L.push('');
  L.push('## Capability audit');
  L.push('');
  for (const c of caps.characters) L.push(`- ${c.name} → preset \`${c.presetId}\`${c.generated ? ' (generated)' : ''}, voice \`${c.voice}\`, scale ${c.scale}; rig lacks: ${c.notSupportedByRig.join(', ')}`);
  L.push('');
  fs.mkdirSync(outDir, { recursive: true });
  const reportPath = path.join(outDir, 'report.md');
  fs.writeFileSync(reportPath, L.join('\n'));
  console.log(L.join('\n'));
  console.log(`\n[report] written → ${rel(reportPath)}`);
}

// ---------------------------------------------------------------------------------------------------
// main
// ---------------------------------------------------------------------------------------------------
const { pos, flags, rest } = parseArgs(process.argv.slice(2));
const cmd = pos[0];
if (!cmd || flags.help || cmd === 'help') { console.log(HELP); process.exit(0); }
const epRel = String(pos[1] || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
if (!epRel) { console.error('Missing <storyDir>\n' + HELP); process.exit(1); }

try {
  if (cmd === 'compile' || cmd === 'plan') {
    const t0 = Date.now();
    const f = cmd === 'plan' ? { ...flags, 'no-tts': true } : flags;
    const out = compileStory(epRel, f);
    printSummary(epRel, out);
    console.log(`\n[${cmd}] wrote story-ir.json, scene-plan.json, capabilities-report.json, timeline.json, timeline/story-timeline.json, characters/cast.json${out.ttsRun ? ', episode.json, audio/mix.wav' : ''} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
  } else if (cmd === 'validate') {
    cmdValidate(epRel);
  } else if (cmd === 'stills') {
    const args = [path.join(ROOT, 'tools', 'stills.mjs'), epRel];
    if (flags.times) args.push('--times', String(flags.times));
    if (flags.scale) args.push('--scale', String(flags.scale));
    if (flags.count) args.push('--count', String(flags.count));
    if (flags.out) args.push('--out', String(flags.out));
    const r = spawnSync(process.execPath, args, { stdio: 'inherit', cwd: ROOT });
    process.exit(r.status || 0);
  } else if (cmd === 'render') {
    const args = [path.join(ROOT, 'tools', 'render.mjs'), epRel, ...rest];
    const r = spawnSync(process.execPath, args, { stdio: 'inherit', cwd: ROOT });
    process.exit(r.status || 0);
  } else if (cmd === 'preview') {
    const dir = path.join(ROOT, epRel);
    if (!fs.existsSync(path.join(dir, 'episode.json')) || !fs.existsSync(path.join(dir, 'timeline.json'))) {
      console.log('[preview] not compiled yet — running offline plan…');
      compileStory(epRel, { 'no-tts': true });
    } else {
      const tl = readJson(path.join(dir, 'timeline.json'));
      if (tl.kind !== 'story-timeline') compileStory(epRel, { 'no-tts': true });
    }
    const server = await startServer();
    const url = `${server.url}/engine/story.html?ep=${encodeURIComponent(epRel)}&play=1`;
    console.log(`[preview] ${url}`);
    console.log('[preview] the local story director preview: click TAP TO PLAY. Press Ctrl+C to stop the server.');
    if (!flags['no-open']) {
      try {
        if (process.platform === 'win32') spawn('cmd', ['/c', 'start', '', url], { stdio: 'ignore', detached: true }).unref();
        else if (process.platform === 'darwin') spawn('open', [url], { stdio: 'ignore', detached: true }).unref();
        else spawn('xdg-open', [url], { stdio: 'ignore', detached: true }).unref();
      } catch { /* ignore */ }
    }
    process.on('SIGINT', async () => { await server.close(); process.exit(0); });
    setInterval(() => {}, 1 << 30);
  } else if (cmd === 'report') {
    await cmdReport(epRel, flags);
  } else {
    console.error(`Unknown command "${cmd}"\n` + HELP);
    process.exit(1);
  }
} catch (e) {
  console.error(`[story] ERROR: ${e && e.stack ? e.stack : e}`);
  process.exit(1);
}
