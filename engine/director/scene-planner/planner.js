// Scene planner: turns Story IR events into a timed, staged, capability-checked scene plan.
// Pure module (no Three.js, no DOM, no I/O) — deterministic output for identical inputs.
//
// Pipeline position:  Story IR → [scene planner] → scene-plan.json → choreography → camera → timeline
import { ACTIONS, normalizeActionName } from '../actions/registry.js';
import { resolveAnchor, standAt, stageCenter } from '../core/anchors.js';
import { yawToward, yawForDir, dist2, norm2, DEG, round3, clamp } from '../core/math.js';

// Stride speeds must match CLIP_SPEEDS in engine/anime/character/animation.js (asserted in tests).
export const MOVE_SPEEDS = { walk: 1.16, run: 3.36 };
const ENTER_ACTIONS = new Set(['ENTER', 'DRAMATIC_ENTRANCE']);
const MIN_SEP = 0.85;
const SOUND_FX = {
  train_horn: { fx: 'horn', dur: 3.0, gain: 0.5, label: 'Distant train horn' },
  bell: { fx: 'bell', dur: 2.4, gain: 0.42, label: 'Bell' },
  footsteps: { fx: 'steps', dur: 1.8, gain: 0.3, label: 'Footsteps' },
  roar: { fx: 'roar', dur: 2.2, gain: 0.55, label: 'Roar' },
  whisper: { fx: 'whisper', dur: 1.8, gain: 0.34, label: 'Whisper' },
  door: { fx: 'door', dur: 2.6, gain: 0.48, label: 'Heavy door/gate' },
  rumble: { fx: 'rumble', dur: 2.8, gain: 0.52, label: 'Low rumble' },
  crack: { fx: 'crack', dur: 1.2, gain: 0.45, label: 'Crack' },
  mysterious: { fx: 'whoosh', dur: 1.9, gain: 0.36, label: 'Mysterious swell' },
};
const CAMERA_BEAT_DURATION = { reveal: 2.5, propFocus: 2.3, closeup: 2.0, wide: 2.0, look: 1.8, default: 2.0 };
const IDLE_BEAT_DURATION = { STOP: 0.45, FREEZE_IN_PLACE: 0.9, TURN: 0.38, SLOW_TURN: 0.95, LOOK_AT: 0.4, LOOK_AWAY: 0.4, LOOK_BEHIND: 0.9, OPEN_EYES: 0.75, DRAMATIC_ENTRANCE: 1.8, REVEAL: 1.4 };

function estimateSpeech(text) {
  const words = String(text || '').trim().split(/\s+/).filter(Boolean).length;
  return Math.max(0.9, words / 2.65 + 0.45);
}
const diag = (level, code, message, extra = {}) => ({ level, code, message, stage: 'planner', ...extra });

function forwardOf(yaw) { const r = yaw / DEG; return { x: Math.sin(r), z: Math.cos(r) }; }
function rightOf(yaw) { const f = forwardOf(yaw); return { x: -f.z, z: f.x }; }

function separate(dest, selfId, actors, stage, env) {
  const p = { x: dest.x, z: dest.z };
  for (let iter = 0; iter < 3; iter++) {
    for (const [id, a] of actors) {
      if (id === selfId || !a.visible) continue;
      const dx = p.x - a.x, dz = p.z - a.z;
      const d = Math.hypot(dx, dz);
      if (d < MIN_SEP) {
        const dir = d < 1e-4 ? { x: 1, z: 0.35 } : { x: dx / d, z: dz / d };
        p.x = a.x + dir.x * MIN_SEP; p.z = a.z + dir.z * MIN_SEP;
      }
    }
  }
  return p;
}

/**
 * @param {object} o
 * @param {object} o.ir Story IR (from story-interpreter)
 * @param {Array} o.resolvedCast output of characters/resolver.resolveCast().cast
 * @param {Array} o.environments output of environments/resolver.resolveEnvironment()[]
 * @param {object} [o.voice] { lines: [{id, start, end, duration}] } actual TTS timings from audio/lines/tts.json (optional)
 * @param {object} [o.options] { fps, tail, leadIn, dialoguePad, sceneGap }
 */
export function planStory({ ir, resolvedCast, environments, voice = null, options = {} }) {
  const opts = { fps: 24, tail: 3.0, leadIn: 0.55, dialoguePad: 0.28, sceneGap: 0.5, ...options };
  const diagnostics = [];
  const castById = new Map(resolvedCast.map((c) => [c.id, c]));
  const envById = new Map(environments.map((e) => [e.id, e]));
  const voiceById = new Map((voice?.lines || []).map((l) => [l.id, l]));
  for (const e of environments) for (const d of e.diagnostics || []) diagnostics.push({ ...d, stage: 'environment' });

  const scenes = [];
  const dialogue = [];
  const sfx = [];
  const unsupported = [];
  let cursor = opts.leadIn;
  let prevLastBeatId = null;

  for (let si = 0; si < ir.scenes.length; si++) {
    const sc = ir.scenes[si];
    const env = envById.get(sc.environmentId) || environments[0];
    const sceneStart = cursor;
    const center = stageCenter(env);
    const beatDiags = [];
    const rawEvents = sc.events || [];
    const sceneCharIds = [];
    const addChar = (id) => { if (id && castById.has(id) && !sceneCharIds.includes(id)) sceneCharIds.push(id); };
    for (const id of sc.characters || []) addChar(id);
    for (const ev of rawEvents) { addChar(ev.actorId); if (ev.targetType === 'character') addChar(ev.targetId); if (ev.subjectId) addChar(ev.subjectId); }

    // ---------- staging: presence hints & first events ----------
    const presence = new Map();
    const firstEvent = new Map();
    const hasRevealOn = new Set();
    for (const ev of rawEvents) {
      if (ev.type === 'presence' && ev.actorId) presence.set(ev.actorId, ev);
      if (ev.type === 'camera' && ev.subjectType === 'character' && ev.subjectId && ['reveal', 'closeup', 'propFocus'].includes(ev.directive)) hasRevealOn.add(ev.subjectId);
      for (const id of [ev.actorId]) {
        if (!id) continue;
        if (['action', 'dialogue', 'emotion', 'voiceover'].includes(ev.type) && !firstEvent.has(id)) {
          if (ev.type === 'emotion' && presence.get(id)?.hidden) continue; // a hidden presence is revealed by camera/action, not a stand-alone emotion line
          firstEvent.set(id, ev);
        }
      }
    }

    const actors = new Map();
    const staging = { actors: {} };
    const usedSlots = new Set();
    const slotNames = env.stage?.slots || ['slot0', 'slot1'];
    const slotPos = (name) => (env.anchors[name] ? { x: env.anchors[name].x, z: env.anchors[name].z } : { x: 0, z: 0 });
    const assignSlot = () => {
      for (const n of slotNames) if (!usedSlots.has(n)) { usedSlots.add(n); return n; }
      return null;
    };
    const slotOf = new Map();
    for (const id of sceneCharIds) {
      const c = castById.get(id);
      const presenceEv = presence.get(id);
      const first = firstEvent.get(id);
      const action = first?.type === 'action' ? normalizeActionName(first.action) : null;
      const firstDef = action ? ACTIONS[action] : null;
      const enters = action === 'ENTER' || action === 'EXIT' || action === 'DRAMATIC_ENTRANCE';
      const startsOutside = !!(firstDef && firstDef.kind === 'move' && ['APPROACH', 'WALK', 'RUN', 'MOVE_TO', 'FOLLOW', 'SLOW_WALK', 'DASH', 'APPROACH_OBJECT'].includes(action));
      let slotName = null, x = 0, z = 0, hidden = false, visible = true, atSpawn = false;
      if (presenceEv) {
        const aKey = resolveAnchor(presenceEv.targetRef, env);
        if (aKey) {
          const base = env.anchors[aKey];
          if (presenceEv.anchorOnly) { x = base.x; z = base.z; } else { const p = standAt(aKey, env); x = p.x; z = p.z; }
        } else {
          slotName = assignSlot(); const p = slotName ? stageSlotPos(env, slotName) : center; x = p.x; z = p.z;
          if (presenceEv.targetRef) beatDiags.push(diag('warning', 'PLACEMENT_ANCHOR_UNKNOWN', `Could not resolve placement "${presenceEv.targetRef}" for ${c.name}; using a default slot.`, { sceneId: sc.id }));
        }
        if (presenceEv.hidden) { hidden = true; visible = false; }
      } else if (enters && action !== 'DRAMATIC_ENTRANCE') {
        slotName = assignSlot();
        const sp = env.anchors.spawn || { x: 0, z: 4 };
        x = sp.x; z = sp.z; visible = false; hidden = true; atSpawn = true;
      } else if (startsOutside) {
        // The actor's first beat is a movement: they begin at the environment spawn point, on screen.
        slotName = assignSlot();
        const sp = env.anchors.spawn || { x: 0, z: 4 };
        x = sp.x; z = sp.z; visible = true; atSpawn = true;
      } else if (action === 'DRAMATIC_ENTRANCE') {
        const aKey = resolveAnchor(first.targetRef, env) || 'far';
        const base = env.anchors[aKey] || env.anchors.far || { x: 0, z: -3 };
        x = base.x; z = base.z; hidden = true; visible = false;
      } else {
        slotName = assignSlot();
        const p = slotName ? stageSlotPos(env, slotName) : center; x = p.x; z = p.z;
      }
      slotOf.set(id, slotName || 'custom');
      const yaw = yawToward({ x, z }, center);
      actors.set(id, {
        id, x, z, yaw: round3(yaw), visible, hidden, stance: null, expression: c?.defaultExpression || 'calm',
        seated: false, lastBeatId: null, revealed: !hidden, name: c?.name || id,
      });
      staging.actors[id] = { slot: slotName || (presenceEv ? 'anchor' : 'custom'), hint: presenceEv?.targetRef || null, initial: { x: round3(x), z: round3(z), yaw: round3(yaw), visible, hidden }, spawn: { x: env.anchors.spawn?.x ?? 0, z: env.anchors.spawn?.z ?? 4 } };
    }

    // ---------- beat scheduling ----------
    const beats = [];
    let beatSeq = 0;
    const newBeatId = () => `${sc.id}_b${String(++beatSeq).padStart(3, '0')}`;
    const px = (b) => round3(b);
    function addBeat(b) {
      const start = round3(b.start), end = round3(Math.max(b.start + 0.05, b.end));
      const id = newBeatId();
      const deps = [b.dependsOn || (beats.length ? beats[beats.length - 1].id : prevLastBeatId)].filter(Boolean);
      if (b.extraDeps) deps.push(...b.extraDeps);
      const beat = { id, eventId: b.eventId || null, type: b.type, action: b.action || null, actorId: b.actorId || null, start, end, duration: round3(end - start), params: b.params || {}, dependsOn: [...new Set(deps)], sourceText: b.sourceText || '' };
      beats.push(beat);
      if (beat.actorId && actors.has(beat.actorId)) actors.get(beat.actorId).lastBeatId = id;
      return beat;
    }
    const gapAfter = (b) => (b.type === 'dialogue' || b.type === 'voiceover' ? opts.dialoguePad : b.type === 'camera' ? 0.12 : 0.1);

    for (const ev of rawEvents) {
      if (ev.type === 'presence' || ev.type === 'prop' || ev.type === 'sceneEnd') continue;
      if (ev.type === 'unknown') continue; // already reported by IR validation

      // ----- camera event → dedicated camera beat -----
      if (ev.type === 'camera') {
        const directive = ev.directive || 'reveal';
        const slow = ev.modifiers?.pace === 'slow' || directive === 'reveal';
        let subjectId = ev.subjectType === 'character' ? ev.subjectId : null;
        if (subjectId && !actors.has(subjectId)) subjectId = null;
        let propKind = ev.propKind || null, anchorKey = null;
        if (!subjectId) {
          if (propKind) anchorKey = env.anchors[propKind] ? propKind : (propKind === 'letter' || propKind === 'book' ? 'table' : null);
          if (!anchorKey && ev.anchorRef) anchorKey = resolveAnchor(ev.anchorRef, env);
          if (!anchorKey && ev.subjectRef) anchorKey = resolveAnchor(ev.subjectRef, env);
        }
        const dur = (CAMERA_BEAT_DURATION[directive] || CAMERA_BEAT_DURATION.default) * (ev.modifiers?.pace === 'slow' ? 1.12 : 1);
        let revealId = null;
        if (subjectId && actors.get(subjectId).hidden) {
          const a = actors.get(subjectId); a.hidden = false; a.visible = true; a.revealed = true; revealId = subjectId;
          const sp = env.anchors.far || { x: a.x, z: a.z };
          a.x = round3(sp.x); a.z = round3(sp.z); a.yaw = round3(yawToward(sp, center));
        }
        addBeat({
          eventId: ev.id, type: 'camera', action: `CAMERA_${directive.toUpperCase()}`, actorId: subjectId,
          start: cursor, end: cursor + dur,
          params: { directive, subjectType: ev.subjectType, subjectId, propKind, anchorKey, subjectRef: ev.subjectRef || null, slow, pace: ev.modifiers?.pace || 'normal', revealId },
          sourceText: ev.sourceText,
        });
        cursor = beats[beats.length - 1].end + 0.12;
        continue;
      }

      // ----- dialogue -----
      if (ev.type === 'dialogue') {
        const a = actors.get(ev.actorId);
        if (!a) { diagnostics.push(diag('error', 'PLANNER_ACTOR_MISSING', `Dialogue event "${ev.id}" references "${ev.actorId}" which is not staged in scene "${sc.id}".`, { eventId: ev.id })); continue; }
        const appear = a.hidden;
        if (a.hidden) { a.hidden = false; a.visible = true; a.revealed = true; }
        const cast = castById.get(a.id);
        const v = voiceById.get(ev.id);
        const est = estimateSpeech(ev.text);
        const speechDur = v && Number.isFinite(v.duration) && v.duration > 0.15 ? v.duration : est;
        // listener: nearest other visible character
        let listenerId = null, best = 1e9;
        for (const [oid, o] of actors) {
          if (oid === a.id || !o.visible) continue;
          const d = dist2(a, o); if (d < best) { best = d; listenerId = oid; }
        }
        // face each other (planned turns)
        const face = {};
        if (listenerId) {
          const l = actors.get(listenerId);
          const spYaw = yawToward(a, l), lsYaw = yawToward(l, a);
          const same = (y1, y2) => Math.abs(((y1 - y2 + 540) % 360) - 180) < 8;
          if (!same(a.yaw, spYaw)) { face.actor = { fromYaw: round3(a.yaw), toYaw: round3(spYaw), dur: 0.3 }; a.yaw = round3(spYaw); }
          if (!same(l.yaw, lsYaw)) { face.listener = { id: listenerId, fromYaw: round3(l.yaw), toYaw: round3(lsYaw), dur: 0.35 }; l.yaw = round3(lsYaw); }
        }
        const beat = addBeat({
          eventId: ev.id, type: 'dialogue', action: 'DIALOGUE', actorId: a.id, start: cursor, end: cursor + speechDur + 0.22,
          params: {
            text: ev.text, lineId: ev.id, voice: cast?.voice || 'am_onyx', speed: opts.voiceSpeed ?? 1.0,
            listenerId, expression: a.expression, stance: a.stance || null, face, appearId: appear ? a.id : null, revealId: appear ? a.id : null,
            voiced: !!(v && Number.isFinite(v.duration) && v.duration > 0.15), estimate: est, speechDuration: round3(speechDur),
          },
          sourceText: ev.sourceText,
        });
        dialogue.push({ eventId: ev.id, lineId: ev.id, sceneId: sc.id, beatId: beat.id, actorId: a.id, who: cast?.name || a.id, voice: cast?.voice || 'am_onyx', text: ev.text, start: beat.start, speechEnd: round3(beat.start + speechDur), end: beat.end, duration: round3(speechDur), estimate: est, voiced: beat.params.voiced });
        cursor = beat.end + gapAfter(beat);
        continue;
      }

      // ----- voiceover (narrator) -----
      if (ev.type === 'voiceover') {
        const v = voiceById.get(ev.id);
        const est = estimateSpeech(ev.text);
        const speechDur = v && Number.isFinite(v.duration) && v.duration > 0.15 ? v.duration : est;
        const beat = addBeat({
          eventId: ev.id, type: 'voiceover', action: 'VOICEOVER', actorId: null, start: cursor, end: cursor + speechDur + 0.25,
          params: { text: ev.text, lineId: ev.id, voice: opts.narratorVoice || 'am_michael', speed: opts.voiceSpeed ?? 1.0, voiced: !!(v && Number.isFinite(v.duration) && v.duration > 0.15), speechDuration: round3(speechDur) },
          sourceText: ev.sourceText,
        });
        dialogue.push({ eventId: ev.id, lineId: ev.id, sceneId: sc.id, beatId: beat.id, actorId: null, who: 'narrator', voice: opts.narratorVoice || 'am_michael', text: ev.text, start: beat.start, speechEnd: round3(beat.start + speechDur), end: beat.end, duration: round3(speechDur), estimate: est, voiced: !!(v && v.duration > 0.15) });
        cursor = beat.end + gapAfter(beat);
        continue;
      }

      // ----- sound cue -----
      if (ev.type === 'sound') {
        const fx = SOUND_FX[ev.soundKind] || SOUND_FX.mysterious;
        const slow = ev.modifiers?.pace === 'slow';
        const dur = fx.dur * (slow ? 1.25 : 1);
        let listenerId = ev.listenerId && actors.has(ev.listenerId) ? ev.listenerId : null;
        const originAnchor = resolveAnchor(ev.origin, env);
        const beat = addBeat({
          eventId: ev.id, type: 'sound', action: `SOUND_${ev.soundKind.toUpperCase()}`, actorId: listenerId, start: cursor, end: cursor + dur,
          params: { soundKind: ev.soundKind, fx: fx.fx, gain: fx.gain, listenerId, origin: ev.origin || null, originAnchor, label: fx.label, slow },
          sourceText: ev.sourceText,
        });
        sfx.push({ type: fx.fx, at: beat.start, gain: fx.gain, dur: round3(dur), beatId: beat.id, kind: ev.soundKind, label: fx.label });
        cursor = beat.end + 0.12;
        continue;
      }

      // ----- emotion -----
      if (ev.type === 'emotion') {
        const a = actors.get(ev.actorId);
        if (!a) { diagnostics.push(diag('error', 'PLANNER_ACTOR_MISSING', `Emotion event "${ev.id}" references "${ev.actorId}" which is not staged in scene "${sc.id}".`, { eventId: ev.id })); continue; }
        const appearEmo = a.hidden;
        if (a.hidden) { a.hidden = false; a.visible = true; a.revealed = true; }
        let expression = ev.expression;
        if (!['calm', 'serious', 'determined', 'alert', 'happy', 'smirk', 'angry', 'sad', 'shock', 'fear', 'confused'].includes(expression)) expression = 'alert';
        const dur = 0.85;
        const beat = addBeat({
          eventId: ev.id, type: 'emotion', action: 'EMOTION', actorId: a.id, start: cursor, end: cursor + dur,
          params: { expression, word: ev.word || null, intensity: ev.intensity ?? 0.7, from: a.expression, flinch: ['shock', 'fear'].includes(expression) ? 0.45 : 0, appearId: appearEmo ? a.id : null, revealId: appearEmo ? a.id : null },
          sourceText: ev.sourceText,
        });
        a.expression = expression;
        cursor = beat.end + 0.08;
        continue;
      }

      // ----- action -----
      if (ev.type === 'action') {
        const name = normalizeActionName(ev.action);
        const def = name ? ACTIONS[name] : null;
        if (!def || def.support !== 'supported') {
          const info = { eventId: ev.id, sceneId: sc.id, action: ev.action, actorRef: ev.actorRef || null, sourceText: ev.sourceText || '', reason: def?.reason || `Action "${ev.action}" is not in the registry.`, suggestion: def?.suggestion || 'Rephrase with a supported action or remove the sentence.' };
          unsupported.push(info);
          diagnostics.push(diag('warning', 'ACTION_UNSUPPORTED', `Action ${info.action}${info.actorRef ? ` (${info.actorRef})` : ''} is not supported and was NOT animated: ${info.reason} Suggestion: ${info.suggestion}`, { eventId: ev.id, sceneId: sc.id, action: info.action, suggestion: info.suggestion }));
          continue;
        }
        const a = actors.get(ev.actorId);
        if (!a) { diagnostics.push(diag('error', 'PLANNER_ACTOR_MISSING', `Action "${name}" (${ev.id}) references "${ev.actorId}" which is not staged in scene "${sc.id}".`, { eventId: ev.id })); continue; }
        const cast = castById.get(a.id);
        const revealHidden = () => { if (a.hidden) { a.hidden = false; a.visible = true; a.revealed = true; return true; } return false; };

        // ===== movement =====
        if (def.kind === 'move') {
          const targetChar = ev.targetType === 'character' && actors.has(ev.targetId) && ev.targetId !== a.id ? actors.get(ev.targetId) : null;
          const tgt = targetChar ? targetChar : null;
          const from = { x: a.x, z: a.z };
          let dest = { x: a.x, z: a.z }, faceTargetId = null, destKind = 'point', arrivedYawFromTarget = null, extraDur = 0, moveDur = null, destPoint = null, anchorKey = null;
          const fwd = forwardOf(a.yaw);
          const toSlot = () => { const sn = slotOf.get(a.id); const p = sn && env.anchors[sn] ? env.anchors[sn] : center; return { x: p.x, z: p.z }; };
          const moveFacing = yawForDir;
          let enteredHidden = false;

          if (name === 'ENTER') {
            const aKey = resolveAnchor(ev.targetRef, env);
            const useKey = aKey && !['approach', 'entrance', 'door', 'spawn', 'outside'].includes(aKey) ? aKey : (env.anchors.inside ? 'inside' : null);
            const containerTarget = !aKey || ['slot0', 'inside', 'slot1', 'approach', 'entrance', 'door', 'entry', 'spawn', 'outside'].includes(aKey);
            const entryKey = containerTarget && env.anchors.entry && env.anchors.entry !== env.anchors.slot0 ? 'entry' : useKey;
            if (entryKey && env.anchors[entryKey]) {
              const base = env.anchors[entryKey];
              dest = { x: base.x, z: base.z }; destKind = 'enter';
            } else { dest = toSlot(); destKind = 'enter'; }
            // An actor who starts hidden "enters" by becoming visible at the start of this walk.
            if (a.hidden) enteredHidden = revealHidden();
            a.visible = true;
          } else if (name === 'EXIT') {
            const ex = env.anchors.exit || env.anchors.spawn || { x: dest.x, z: dest.z + 5 };
            dest = { x: ex.x, z: ex.z }; destKind = 'exit';
          } else if (name === 'APPROACH') {
            if (tgt) {
              const dir = norm2(from.x - tgt.x, from.z - tgt.z);
              const d = Math.max(dist2(from, tgt), 0.01);
              const stop = Math.min(def.stopDistance || 1.05, Math.max(0.4, d - 0.35));
              dest = { x: tgt.x + dir.x * stop, z: tgt.z + dir.z * stop };
              faceTargetId = tgt.id; destKind = 'character';
            } else {
              const aKey = resolveAnchor(ev.targetRef, env, { approach: true });
              if (aKey) {
                if (['approach', 'entrance', 'spawn'].includes(aKey)) dest = { x: env.anchors[aKey].x, z: env.anchors[aKey].z };
                else { const p = standAt(aKey, env); dest = { x: p.x, z: p.z }; destPoint = env.anchors[aKey]; }
                anchorKey = aKey; destKind = 'anchor';
              } else { dest = { x: from.x + fwd.x * 1.9, z: from.z + fwd.z * 1.9 }; destKind = 'direction'; }
            }
          } else if (name === 'RETREAT') {
            let away;
            if (tgt) away = norm2(from.x - tgt.x, from.z - tgt.z);
            else { const aKey = resolveAnchor(ev.targetRef, env); if (aKey) away = norm2(from.x - env.anchors[aKey].x, from.z - env.anchors[aKey].z); else away = { x: -fwd.x, z: -fwd.z }; }
            dest = { x: from.x + away.x * 1.25, z: from.z + away.z * 1.25 }; destKind = 'retreat';
          } else if (name === 'FOLLOW' && tgt) {
            const dir = norm2(from.x - tgt.x, from.z - tgt.z);
            dest = { x: tgt.x + dir.x * (def.stopDistance || 1.15), z: tgt.z + dir.z * (def.stopDistance || 1.15) };
            faceTargetId = tgt.id; destKind = 'character';
          } else if (name === 'DODGE') {
            const R = rightOf(a.yaw);
            let away = null;
            if (tgt) away = norm2(from.x - tgt.x, from.z - tgt.z);
            const lat = away && (R.x * away.x + R.z * away.z) < 0 ? { x: -R.x, z: -R.z } : R;
            dest = { x: from.x + lat.x * 2.0, z: from.z + lat.z * 2.0 }; destKind = 'dodge';
          } else if (name === 'APPROACH_CAMERA') {
            const cp = env.camera?.establish?.posTo || [0, 2, 8];
            const cam = { x: cp[0], z: cp[2] };
            const dir = norm2(from.x - cam.x, from.z - cam.z);
            dest = { x: cam.x + dir.x * 2.1, z: cam.z + dir.z * 2.1 }; destKind = 'camera';
            arrivedYawFromTarget = yawToward(dest, cam);
          } else if (name === 'APPROACH_OBJECT') {
            let aKey = resolveAnchor(ev.targetRef, env);
            if (!aKey && ev.targetProp) aKey = env.anchors[ev.targetProp] ? ev.targetProp : 'table';
            if (aKey) {
              const p = standAt(aKey, env); dest = { x: p.x, z: p.z }; destPoint = env.anchors[aKey]; anchorKey = aKey;
              arrivedYawFromTarget = yawToward(dest, destPoint); destKind = 'prop';
              extraDur = 0.85;
            } else { dest = { x: from.x + fwd.x * 1.6, z: from.z + fwd.z * 1.6 }; destKind = 'direction'; }
          } else {
            // WALK / RUN / MOVE_TO / SLOW_WALK / DASH
            const lowRef = String(ev.targetRef || ev.modifiers?.direction || '').toLowerCase();
            const forwardish = /^(forward|ahead|on|onward|deeper|deeper inside|further in|further|inside|in)$/.test(lowRef) || /\b(forward|ahead|onward|deeper|further inside)\b/.test(lowRef);
            if (tgt) {
              const dir = norm2(from.x - tgt.x, from.z - tgt.z);
              dest = { x: tgt.x + dir.x * 0.95, z: tgt.z + dir.z * 0.95 };
              faceTargetId = tgt.id; destKind = 'character';
            } else if (forwardish) {
              dest = toSlot(); destKind = 'slot';
            } else {
              const aKey = resolveAnchor(ev.targetRef, env);
              if (aKey) {
                if (aKey === 'approach' || aKey === 'entrance') dest = { x: env.anchors[aKey].x, z: env.anchors[aKey].z };
                else { const p = standAt(aKey, env); dest = { x: p.x, z: p.z }; }
                if (env.anchors[aKey]) destPoint = env.anchors[aKey];
                anchorKey = aKey; destKind = 'anchor';
              } else if (/\b(forward|ahead|on|deeper|inside|hall|room|temple|platform|station|chamber|clearing|street)\b/.test(lowRef)) {
                dest = toSlot(); destKind = 'slot';
              } else if (/\bback|away\b/.test(lowRef)) {
                dest = { x: from.x - fwd.x * 1.1, z: from.z - fwd.z * 1.1 }; destKind = 'direction';
              } else {
                dest = { x: from.x + fwd.x * 1.9, z: from.z + fwd.z * 1.9 }; destKind = 'direction';
                if (ev.targetRef) beatDiags.push(diag('info', 'WALK_TARGET_AS_FORWARD', `Could not match "${ev.targetRef}" to an anchor for ${cast?.name || a.id}; walking ${name === 'RUN' ? 'run' : 'walk'} 1.9 m forward along the current facing.`, { eventId: ev.id }));
              }
            }
          }

          const clipName = def.clip || 'walk';
          let speed = MOVE_SPEEDS[clipName] * (def.speedScale || 1);
          if (ev.modifiers?.pace === 'slow' && !def.dodge) speed *= 0.66;
          if (ev.modifiers?.pace === 'fast' && clipName === 'walk') speed *= 1.28;
          if (def.dodge) speed = 3.4;
          dest = separate(dest, a.id, actors, null, env);
          const dx = dest.x - from.x, dz = dest.z - from.z;
          const dist = Math.hypot(dx, dz);
          if (dist < 0.08) {
            // No displacement: convert into a short in-place beat so the story beat is not lost.
            const wasHidden = revealHidden();
            addBeat({ eventId: ev.id, type: 'state', action: name, actorId: a.id, start: cursor, end: cursor + 0.45, params: { noMove: true, reason: 'already at destination', ...(wasHidden ? { revealId: a.id } : {}) }, sourceText: ev.sourceText });
            cursor = beats[beats.length - 1].end + gapAfter(beats[beats.length - 1]);
            continue;
          }
          const wasHidden = enteredHidden || revealHidden();
          const md = round3(dist / speed);
          moveDur = md;
          const total = round3(md + extraDur);
          const moveYaw = round3(moveFacing(dx, dz));
          let arrYaw = moveYaw;
          if (faceTargetId) arrYaw = round3(yawToward(dest, tgt));
          else if (arrivedYawFromTarget != null) arrYaw = round3(arrivedYawFromTarget);
          const extraDeps = [];
          if (name === 'FOLLOW' && tgt && tgt.lastBeatId) extraDeps.push(tgt.lastBeatId);
          const beat = addBeat({
            eventId: ev.id, type: 'move', action: name, actorId: a.id, start: cursor, end: cursor + total, extraDeps,
            params: {
              clip: clipName, speed: round3(speed), speedScale: round3(speed / MOVE_SPEEDS[clipName]),
              from: { x: round3(from.x), z: round3(from.z), yaw: round3(a.yaw) }, to: { x: round3(dest.x), z: round3(dest.z), yaw: arrYaw },
              moveYaw, arrivalYaw: arrYaw, moveDuration: md, distance: round3(dist),
              targetId: faceTargetId, destKind: anchorKey ? `anchor:${anchorKey}` : destKind, pace: ev.modifiers?.pace || 'normal',
              followTarget: name === 'FOLLOW' ? faceTargetId : null, approachCamera: name === 'APPROACH_CAMERA',
              lean: name === 'APPROACH_OBJECT' || !!extraDur, enter: name === 'ENTER', exit: name === 'EXIT', dodge: !!def.dodge,
              reveal: name === 'DRAMATIC_ENTRANCE' ? 'entrance' : wasHidden ? 'reveal' : null, revealId: wasHidden || name === 'DRAMATIC_ENTRANCE' ? a.id : null,
            },
            sourceText: ev.sourceText,
          });
          a.x = round3(dest.x); a.z = round3(dest.z); a.yaw = round3(arrYaw);
          a.visible = name !== 'EXIT'; // EXIT stays on screen until the walk ends; the visibility track hides the actor at beat end
          a.stance = null;
          if (name === 'DRAMATIC_ENTRANCE') { a.hidden = false; a.revealed = true; }
          cursor = beat.end + gapAfter(beat);
          continue;
        }

        // ===== gesture =====
        if (def.kind === 'gesture') {
          const wasHidden = revealHidden();
          const base = def.duration || 1.0;
          const pace = ev.modifiers?.pace;
          const dur = round3(base * (pace === 'slow' ? 1.35 : pace === 'fast' ? 0.75 : 1));
          const p = { clip: def.clip, persistent: !!def.persistent, jump: !!def.jump, revealId: wasHidden ? a.id : null, stanceBefore: a.stance || null };
          // face the target when the gesture refers to one
          const tgt = ev.targetType === 'character' && actors.has(ev.targetId) && ev.targetId !== a.id ? actors.get(ev.targetId) : null;
          if (tgt) {
            const ty = yawToward(a, tgt);
            if (Math.abs(((ty - a.yaw + 540) % 360) - 180) > 12) { p.turn = { fromYaw: round3(a.yaw), toYaw: round3(ty), dur: 0.3 }; a.yaw = round3(ty); }
            p.targetId = tgt.id;
          }
          const beat = addBeat({ eventId: ev.id, type: 'gesture', action: name, actorId: a.id, start: cursor, end: cursor + dur, params: p, sourceText: ev.sourceText });
          if (def.persistent) a.stance = def.clip;
          if (['STAND', 'LOWER_HAND', 'LAND'].includes(name)) a.stance = null;
          cursor = beat.end + gapAfter(beat);
          continue;
        }

        // ===== reaction =====
        if (def.kind === 'reaction') {
          const wasHidden = revealHidden();
          const pace = ev.modifiers?.pace;
          const dur = round3((def.duration || 1.2) * (pace === 'slow' ? 1.25 : pace === 'fast' ? 0.8 : 1));
          const tgt = ev.targetType === 'character' && actors.has(ev.targetId) && ev.targetId !== a.id ? actors.get(ev.targetId) : null;
          const p = { expression: def.expression, flinch: Math.min(def.flinch || 0, dur * 0.55), from: a.expression, revealId: wasHidden ? a.id : null, targetId: tgt?.id || null, lookAnchor: null };
          if (tgt) {
            const ty = yawToward(a, tgt);
            if (Math.abs(((ty - a.yaw + 540) % 360) - 180) > 14) { p.turn = { fromYaw: round3(a.yaw), toYaw: round3(ty), dur: 0.32 }; a.yaw = round3(ty); }
          } else if (ev.targetRef) {
            const aKey = resolveAnchor(ev.targetRef, env);
            if (aKey && env.anchors[aKey]) {
              p.lookAnchor = aKey;
              const ty = yawToward(a, env.anchors[aKey]);
              if (Math.abs(((ty - a.yaw + 540) % 360) - 180) > 14) { p.turn = { fromYaw: round3(a.yaw), toYaw: round3(ty), dur: 0.35 }; a.yaw = round3(ty); }
            }
          }
          const beat = addBeat({ eventId: ev.id, type: 'reaction', action: name, actorId: a.id, start: cursor, end: cursor + dur, params: p, sourceText: ev.sourceText });
          a.expression = def.expression;
          cursor = beat.end + gapAfter(beat);
          continue;
        }

        // ===== state / cinematic =====
        if (def.kind === 'state') {
          const wasHidden = revealHidden();
          const pace = ev.modifiers?.pace;
          const turn = (actionName, slowDefault = false, behind = false) => {
            let toYaw = null, lookTarget = null, lookKind = null;
            const tgt = ev.targetType === 'character' && actors.has(ev.targetId) && ev.targetId !== a.id ? actors.get(ev.targetId) : null;
            const low = String(ev.targetRef || '').toLowerCase();
            if (behind) {
              if (tgt) { toYaw = yawToward(a, tgt); lookTarget = tgt.id; lookKind = 'character'; }
              else { const aKey = resolveAnchor(ev.targetRef, env); if (aKey && !/behind|back/.test(low)) { toYaw = yawToward(a, env.anchors[aKey]); lookTarget = aKey; lookKind = 'anchor'; } else toYaw = a.yaw + 180; }
            } else if (tgt) { toYaw = yawToward(a, tgt); lookTarget = tgt.id; lookKind = 'character'; }
            else {
              const aKey = resolveAnchor(ev.targetRef, env);
              if (aKey) { toYaw = yawToward(a, env.anchors[aKey]); lookTarget = aKey; lookKind = 'anchor'; }
              else if (/around|back|behind/.test(low)) toYaw = a.yaw + 180;
              else if (/away/.test(low)) toYaw = a.yaw + 180;
              else if (low) {
                // unknown target: face the stage far end
                toYaw = yawToward(a, center);
                beatDiags.push(diag('info', 'LOOK_TARGET_GUESSED', `Could not resolve "${ev.targetRef}" for ${cast?.name || a.id}; facing the stage centre instead.`, { eventId: ev.id }));
              } else toYaw = a.yaw;
            }
            let delta = Math.abs(((toYaw - a.yaw + 540) % 360) - 180);
            const slow = slowDefault || pace === 'slow' || delta > 120;
            const fromYaw = round3(a.yaw);
            a.yaw = round3(toYaw);
            return { fromYaw, toYaw: round3(toYaw), delta: round3(delta), deltaDeg: round3(delta), slow, lookTarget, lookKind };
          };
          let p = {}, dur = IDLE_BEAT_DURATION[name] || 0.6, actionName = name;
          if (name === 'TURN' || name === 'SLOW_TURN' || name === 'LOOK_BEHIND') {
            const t = turn(name, name !== 'TURN');
            p = { turn: t, slow: t.slow };
            dur = name === 'LOOK_BEHIND' ? (pace === 'slow' || t.deltaDeg > 120 ? 1.05 : 0.6) : t.slow ? 0.95 : 0.38;
            if (name === 'LOOK_BEHIND' && !t.lookTarget) { /* generic look back */ }
            if (p.turn.lookTarget) { p.lookTarget = t.lookTarget; p.lookKind = t.lookKind; }
          } else if (name === 'LOOK_AT' || name === 'LOOK_AWAY') {
            const t = turn(name, false, false);
            if (name === 'LOOK_AWAY') { /* face away from the referenced target */ const away = a.yaw + 180; const fy = t.fromYaw; a.yaw = round3(away); p = { turn: { fromYaw: fy, toYaw: round3(away), deltaDeg: round3(Math.abs(((away - fy + 540) % 360) - 180)), slow: false }, lookTarget: null, lookKind: null }; }
            else p = { turn: t, lookTarget: t.lookTarget, lookKind: t.lookKind };
            dur = p.turn.slow ? 0.8 : 0.4;
          } else if (name === 'STOP') {
            p = { decelerate: true, slow: pace === 'slow' }; dur = 0.45;
          } else if (name === 'FREEZE_IN_PLACE') {
            p = { freeze: true }; dur = 0.9;
          } else if (name === 'OPEN_EYES') {
            p = { eyes: 'open' }; dur = 0.75;
          } else if (name === 'DRAMATIC_ENTRANCE') {
            // place the actor at the target anchor (or 'far') and reveal them with an entrance shot
            const aKey = resolveAnchor(ev.targetRef, env) || 'far';
            const base = env.anchors[aKey] || env.anchors.far || { x: 0, z: -3 };
            const from = { x: a.x, z: a.z };
            a.x = round3(base.x); a.z = round3(base.z); a.yaw = round3(yawToward(base, center)); a.visible = true; a.hidden = false; a.revealed = true;
            p = { reveal: 'entrance', at: { x: a.x, z: a.z }, anchorKey: aKey, from: { x: round3(from.x), z: round3(from.z) }, revealId: a.id };
            dur = 1.8;
          } else if (name === 'REVEAL') {
            if (wasHidden) { a.hidden = false; a.visible = true; a.revealed = true; }
            p = { reveal: 'reveal', revealId: a.id }; dur = 1.6;
          }
          if (['DRAMATIC_ENTRANCE', 'REVEAL'].includes(name)) { p.cameraOverride = { directive: 'reveal', subjectId: a.id, slow: true, revealId: wasHidden || name === 'DRAMATIC_ENTRANCE' ? a.id : null }; }
          const beat = addBeat({ eventId: ev.id, type: 'state', action: actionName, actorId: a.id, start: cursor, end: cursor + dur, params: { ...p, revealId: wasHidden ? a.id : null, stanceBefore: a.stance || null }, sourceText: ev.sourceText });
          if (name === 'FREEZE_IN_PLACE') a.frozen = true;
          cursor = beat.end + gapAfter(beat);
          continue;
        }

        // ===== camera-kind cinematic actions (REVEAL handled above) =====
        if (def.kind === 'camera') {
          addBeat({ eventId: ev.id, type: 'camera', action: name, actorId: a.id, start: cursor, end: cursor + 1.8, params: { directive: 'reveal', subjectType: 'character', subjectId: a.id, slow: true, revealId: wasHidden ? a.id : null }, sourceText: ev.sourceText });
          cursor = beats[beats.length - 1].end + gapAfter(beats[beats.length - 1]);
          continue;
        }
        diagnostics.push(diag('warning', 'ACTION_HANDLER_MISSING', `No planner handler for supported action ${name}; skipped.`, { eventId: ev.id }));
      }
    }

    if (!beats.length) {
      // An empty scene still needs something on screen: a held wide shot of the staged cast.
      addBeat({ type: 'camera', action: 'CAMERA_WIDE', start: cursor, end: cursor + 2.5, params: { directive: 'wide', subjectType: 'none', subjectId: null, slow: false, revealId: null }, sourceText: '(no timed beats in scene)' });
      beatDiags.push(diag('info', 'SCENE_EMPTY_PAD', `Scene "${sc.id}" had no timed beats; inserted a 2.5 s establishing hold.`));
    }
    const sceneEnd = beats[beats.length - 1].end;
    cursor = sceneEnd + (si < ir.scenes.length - 1 ? opts.sceneGap : 0);
    prevLastBeatId = beats[beats.length - 1].id;

    const transIn = si === 0 ? { type: 'fadeIn', duration: 0.7, at: round3(sceneStart - 0.2) } : { type: 'fade', duration: 0.45, at: round3(sceneStart - 0.25) };
    const transOut = { type: 'fadeOut', duration: 0.5, at: round3(sceneEnd) };
    scenes.push({
      id: sc.id, index: si, title: sc.title || `Scene ${si + 1}`, environmentId: env.id, envType: env.type, time: env.time,
      start: round3(sceneStart), end: round3(sceneEnd), duration: round3(sceneEnd - sceneStart),
      characters: sceneCharIds, cameraCharacters: [...hasRevealOn], staging,
      beats, transitions: { in: transIn, out: transOut },
      environmentRequest: { type: env.type, time: env.time, features: env.features, atmosphere: env.atmosphere, lighting: env.lighting },
    });
    for (const d of beatDiags) diagnostics.push(d);
  }

  // `endHold` freezes the final beat's last frame for a few extra seconds before the fade-out / end card
  // (e.g. a cliffhanger that ends on a close-up). Default 0 keeps the previous behaviour.
  const contentEndBase = scenes.length ? scenes[scenes.length - 1].end : 0;
  const endHold = Math.max(0, Number(opts.endHold || 0));
  const contentEnd = round3(contentEndBase + endHold);
  let duration = round3(contentEnd + opts.tail);
  if (ir.project?.duration && Number(ir.project.duration) >= contentEnd + 1.0) duration = round3(Number(ir.project.duration));
  else if (ir.project?.duration && Number(ir.project.duration) < contentEnd + 1.0) diagnostics.push(diag('warning', 'DURATION_TOO_SHORT', `Requested duration ${ir.project.duration}s is shorter than the planned content (${round3(contentEnd + 1.0)}s needed); extended to fit.`));
  const overlays = { fadeOut: { start: round3(contentEnd + 0.15), duration: 0.6 }, endCard: { at: round3(contentEnd + 0.8), hold: round3(Math.max(0.8, duration - (contentEnd + 0.8) - 0.35)), out: 0.35 } };

  // ---------- cast summary for the plan ----------
  const cast = resolvedCast.map((c) => ({ id: c.id, name: c.name, presetId: c.presetId, generated: c.generated, voice: c.voice, personality: c.personality, defaultExpression: c.defaultExpression, capabilities: c.capabilities, scale: c.scale, def: c.def }));
  for (const c of resolvedCast) for (const d of c.diagnostics || []) diagnostics.push({ ...d, stage: 'cast' });

  const plan = {
    version: '4.0', title: ir.project?.title || 'Untitled', fps: opts.fps, size: [1080, 1920],
    duration, contentEnd: round3(contentEnd), overlays, cast,
    environments: environments.map((e) => ({ ...e, diagnostics: undefined })),
    props: (ir.props || []).map((p) => ({ ...p })),
    scenes, dialogue, sfx, unsupported,
  };
  return { plan, diagnostics };
}

function stageSlotPos(env, slotName) {
  const a = env.anchors?.[slotName];
  if (a) return { x: a.x, z: a.z };
  return { x: 0, z: 0 };
}

/** Small helper used by tests/tools: height of a character's head in metres (scale-aware). */
export function headHeightFor(scale = 1) { return 1.64 * scale; }
export { clamp };
