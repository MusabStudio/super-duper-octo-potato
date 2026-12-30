// Timeline compiler: merges the scene plan, choreography tracks and camera shots into one
// deterministic multi-track timeline (timeline.json) consumed by engine/story.html.
// Pure module — no I/O.
import { TIME_PRESETS } from '../environments/registry.js';
import { round3 } from '../core/math.js';

/**
 * @param {object} o
 * @param {object} o.ir Story IR
 * @param {object} o.plan scene-plan.json
 * @param {object} o.tracks choreography output { characters }
 * @param {Array}  o.shots camera director shots
 * @param {object} [o.voice] { lines: [{id, start, end, duration, words:[{w,start,end}]}] } actual TTS timings (absolute seconds)
 * @param {object} [o.diagnostics] diagnostics collected so far
 */
export function compileTimeline({ ir, plan, tracks, shots, voice = null, diagnostics = [] }) {
  const voiceById = new Map((voice?.lines || []).map((l) => [l.id, l]));
  const envById = new Map(plan.environments.map((e) => [e.id, e]));
  const castById = new Map(plan.cast.map((c) => [c.id, c]));

  // ---- environments & scenes ----
  const environments = plan.environments.map((e) => ({
    id: e.id, type: e.type, label: e.label, time: e.time, features: e.features, atmosphere: e.atmosphere, lighting: e.lighting,
    anchors: e.anchors, stage: e.stage, camera: e.camera, props: e.props || [], envIntent: e.envIntent,
  }));
  const sceneList = plan.scenes.map((s) => ({ id: s.id, index: s.index, title: s.title, start: s.start, end: s.end, environmentId: s.environmentId, envType: s.envType, time: s.time, characters: s.characters }));
  const envTrack = plan.scenes.map((s) => ({ t: round3(s.start), sceneId: s.id, environmentId: s.environmentId, env: environments.find((e) => e.id === s.environmentId) }));

  // ---- lighting track ----
  const lighting = plan.scenes.map((s) => {
    const env = envById.get(s.environmentId);
    const tp = TIME_PRESETS[env?.time] || TIME_PRESETS.night;
    return {
      t0: round3(Math.max(0, s.start - 0.4)), t1: round3(s.end + 0.5), sceneId: s.id, time: env?.time || 'night',
      mood: env?.lighting?.mood || 'neutral', primaryColor: env?.lighting?.primaryColor || '#ffffff',
      bloom: tp.bloom, exposure: 1.0,
    };
  });

  // ---- props ----
  const props = [];
  for (const p of plan.props || []) {
    let env = environments[0], envId = env?.id;
    if (p.ownerEnv) { const e = envById.get(p.ownerEnv); if (e) { env = e; envId = e.id; } }
    let anchorKey = null, pos = null;
    if (env) {
      if (p.anchor && env.anchors[p.anchor]) anchorKey = p.anchor;
      else if (env.anchors[p.kind]) anchorKey = p.kind;
      else if ((p.kind === 'letter' || p.kind === 'book') && env.anchors.table) anchorKey = 'table';
      if (anchorKey) { const a = env.anchors[anchorKey]; pos = [a.x, a.y ?? 0.93, a.z]; }
    }
    props.push({ id: p.id || p.kind, kind: p.kind, envId, anchorKey, pos, glow: 0.35 });
  }

  // ---- VFX track (automatic, documented cues) ----
  const vfx = [];
  let vfxN = 0;
  for (const s of plan.scenes) {
    for (const b of s.beats) {
      const p = b.params || {};
      if (b.action === 'OPEN_EYES' && b.actorId) {
        const cast = castById.get(b.actorId);
        vfx.push({ id: `vfx_${String(++vfxN).padStart(2, '0')}`, type: 'glow', at: round3(b.start + 0.12), duration: 2.6, targetId: b.actorId, params: { color: cast?.def?.eyes?.color || '#67ffd6', radius: 0.075 * (cast?.scale || 1), height: 1.62 * (cast?.scale || 1), auto: 'OPEN_EYES' } });
      } else if (b.type === 'camera' && p.directive === 'reveal' && p.subjectId) {
        vfx.push({ id: `vfx_${String(++vfxN).padStart(2, '0')}`, type: 'mist', at: round3(b.start), duration: round3(Math.max(2.6, b.end - b.start + 0.6)), targetId: p.subjectId, params: { density: 5, color: '#9fb4e8', auto: 'REVEAL' } });
      }
    }
  }

  // ---- dialogue / captions ----
  const lines = [];
  const dialogue = [];
  for (const d of plan.dialogue) {
    const v = voiceById.get(d.lineId);
    const start = round3(d.start), end = round3(v && Number.isFinite(v.end) && v.end > start ? Math.min(d.end, Math.max(v.end + 0.1, start + 0.3)) : d.end);
    const words = v && Array.isArray(v.words) ? v.words.map((w) => ({ w: w.w, start: round3(w.start), end: round3(w.end) })) : estimateWords(d.text, d.start, d.duration);
    const line = { id: d.lineId, eventId: d.eventId, who: d.who, characterId: d.actorId, text: d.text, start, end, speechEnd: round3(d.speechEnd), words, voice: d.voice, sceneId: d.sceneId, beatId: d.beatId };
    lines.push({ id: line.id, who: line.who, text: line.text, start: line.start, end: line.end, words: line.words, characterId: line.characterId });
    dialogue.push(line);
  }
  lines.sort((a, b) => a.start - b.start);

  // ---- overlays / transitions ----
  // Scene transitions: the first scene fades in from black; every later scene fades in only after the
  // previous scene's 0.45 s fade-out has finished (the runtime keeps the screen black in between).
  const transitions = [];
  for (const s of plan.scenes) {
    if (s.index === 0) transitions.push({ type: 'fadeIn', at: round3(s.start - 0.25), duration: 0.75, sceneId: s.id });
    else transitions.push({ type: 'fadeIn', at: round3(plan.scenes[s.index - 1].end + 0.45), duration: 0.45, sceneId: s.id });
    if (s.index < plan.scenes.length - 1) transitions.push({ type: 'fadeOut', at: round3(s.end), duration: 0.45, sceneId: s.id });
  }
  const overlays = {
    fadeIn: { duration: 0.75, at: plan.scenes[0].start - 0.25 },
    fadeOut: plan.overlays.fadeOut,
    endCard: plan.overlays.endCard,
    transitions,
  };

  const cast = plan.cast.map((c) => ({ id: c.id, name: c.name, presetId: c.presetId, voice: c.voice, scale: c.scale, personality: c.personality, defaultExpression: c.defaultExpression, def: c.def }));
  const title = plan.title || ir.project?.title || 'Untitled';

  const timeline = {
    version: '4.0', kind: 'story-timeline',
    episode: ir.project?.id || null,
    mode: 'story',
    title,
    project: { title, style: ir.project?.style || 'anime', aspectRatio: ir.project?.aspectRatio || '9:16', fps: plan.fps, width: 1080, height: 1920, duration: plan.duration, tag: ir.project?.tag || title.toUpperCase() },
    fps: plan.fps, width: 1080, height: 1920, duration: plan.duration,
    tag: ir.project?.tag || title.toUpperCase(),
    contentEnd: plan.contentEnd,
    cast, scenes: sceneList, environments, envTrack, lighting,
    tracks: { characters: tracks.characters, camera: shots, props, vfx },
    lines, dialogue,
    sfx: plan.sfx, music: { style: ir.audio?.music?.style || 'drone', gain: ir.audio?.music?.gain ?? 0.24 },
    overlays,
    cues: { endCardAt: plan.overlays.endCard.at, endCardText: title.toUpperCase(), endCardSub: ir.project?.tag || 'PROJECT ZERO 4.0', fadeOutAt: plan.overlays.fadeOut.start },
    diagnostics: diagnostics.map((d) => ({ level: d.level, code: d.code, message: d.message, stage: d.stage || 'compiler', eventId: d.eventId || null })),
    stats: {
      scenes: plan.scenes.length, characters: cast.length, beats: plan.scenes.reduce((a, s) => a + s.beats.length, 0), shots: shots.length,
      dialogueLines: lines.length, sfx: plan.sfx.length, vfx: vfx.length, props: props.length, unsupportedActions: plan.unsupported.length,
    },
  };
  return timeline;
}

/** Deterministic word estimate used for captions when TTS has not been run yet. */
export function estimateWords(text, speechStart, speechDuration) {
  const toks = String(text || '').trim().split(/\s+/).filter(Boolean);
  const weights = toks.map((t) => {
    const c = t.replace(/[^A-Za-z0-9']/g, '').length;
    const pause = /[.!?]$/.test(t) ? 2.8 : /[,;:]$/.test(t) ? 1.3 : 0;
    return Math.max(1.2, c * 0.62 + 1.0 + pause);
  });
  const total = weights.reduce((a, b) => a + b, 0) || 1;
  let acc = 0;
  return toks.map((t, i) => {
    const s = speechStart + (acc / total) * speechDuration; acc += weights[i];
    const e = speechStart + (acc / total) * speechDuration;
    return { w: t.replace(/^[^A-Za-z0-9']+|[^A-Za-z0-9'!?]+$/g, '') || t, start: round3(s), end: round3(e) };
  });
}
