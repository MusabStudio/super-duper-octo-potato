// Choreography compiler: converts planned beats into per-character performance tracks.
// Output tracks are pure keyframe data (transforms, clip segments, expressions, eyes, gaze looks, freezes, visibility).
// No Three.js, no I/O — deterministic.
import { round3, clamp } from '../core/math.js';

const DEFAULT_FADE = 0.28;

function sameYaw(a, b, tol = 2) { return Math.abs(((a - b + 540) % 360) - 180) < tol; }

/**
 * @param {object} plan scene-plan.json (from scene-planner)
 * @returns {{ characters: Record<string, object>, diagnostics: Array }}
 */
export function choreograph(plan) {
  const diagnostics = [];
  const tracks = new Map();

  const ensure = (id) => {
    if (!tracks.has(id)) {
      const c = plan.cast.find((x) => x.id === id);
      tracks.set(id, {
        id, name: c?.name || id, scale: c?.scale || 1, presetId: c?.presetId || null,
        visible: [], transform: [], clips: [], expressions: [], eyes: [], looks: [], freezes: [], scenes: [],
      });
    }
    return tracks.get(id);
  };

  for (const scene of plan.scenes) {
    const env = plan.environments.find((e) => e.id === scene.environmentId) || plan.environments[0];
    const beats = scene.beats;
    const sceneInfo = new Map(); // per-actor working state in this scene

    for (const id of scene.characters) {
      const tr = ensure(id);
      tr.scenes.push(scene.id);
      const st = scene.staging.actors[id] || { initial: { x: 0, z: 0, yaw: 0, visible: true } };
      const cast = plan.cast.find((c) => c.id === id);
      const w = {
        id, tr, cur: { x: st.initial.x, z: st.initial.z, yaw: st.initial.yaw, y: 0 },
        visStart: st.initial.visible ? scene.start : null,
        openClip: null, openFreeze: null, openLook: null, stance: null,
        expression: cast?.defaultExpression || 'calm',
      };
      sceneInfo.set(id, w);
      // initial transform key
      tr.transform.push({ t: round3(scene.start), x: st.initial.x, z: st.initial.z, y: 0, yaw: st.initial.yaw });
      // initial expression key (resets across scenes)
      tr.expressions.push({ t: round3(scene.start), expression: w.expression, fade: 0.01 });
      // eyes: actors with an OPEN_EYES beat start closed in this scene
      const opensEyes = beats.some((b) => b.actorId === id && b.action === 'OPEN_EYES');
      if (opensEyes) tr.eyes.push({ t: round3(scene.start), value: 1, fade: 0.01 });
      // initial idle clip
      pushClip(w, scene.start, null, 'idle', { fade: 0 });
    }

    // helpers operating on working state w
    function pushClip(w, t0, t1, clip, opts = {}) {
      const segs = w.tr.clips;
      const last = segs[segs.length - 1];
      const start = round3(t0);
      if (last) {
        if (last.t1 === null || last.t1 === undefined) {
          if (last.t0 >= start) { // same instant: replace
            segs.pop();
          } else last.t1 = start;
        } else if (last.t1 > start) {
          last.t1 = start;
        }
      }
      const seg = { t0: start, t1: t1 === null || t1 === undefined ? null : round3(t1), clip, fade: opts.fade ?? DEFAULT_FADE };
      if (opts.timeScale !== undefined && Math.abs(opts.timeScale - 1) > 1e-4) seg.timeScale = round3(opts.timeScale);
      if (opts.persistent) seg.persistent = true;
      segs.push(seg);
      w.openClip = seg;
      return seg;
    }
    function closeFreeze(w, t) {
      if (w.openFreeze && w.openFreeze.t1 === null) w.openFreeze.t1 = round3(t);
      w.openFreeze = null;
    }
    function closeLook(w, t) {
      if (w.openLook && w.openLook.t1 === null) w.openLook.t1 = round3(t);
      w.openLook = null;
    }
    function pushLook(w, t0, t1, target, sceneEnd) {
      const seg = target.targetId ? { t0: round3(t0), t1: t1 == null ? null : round3(t1), targetId: target.targetId } : { t0: round3(t0), t1: t1 == null ? null : round3(t1), point: [round3(target.point.x), round3(target.point.z)], anchor: target.anchor || null };
      w.tr.looks.push(seg);
      w.openLook = seg;
    }
    function keyYaw(w, t, yaw) {
      w.tr.transform.push({ t: round3(t), x: round3(w.cur.x), z: round3(w.cur.z), y: round3(w.cur.y), yaw: round3(yaw) });
    }
    function keyPos(w, t, x, z, yaw, y = 0) {
      w.tr.transform.push({ t: round3(t), x: round3(x), z: round3(z), y: round3(y), yaw: round3(yaw ?? w.cur.yaw) });
    }
    function setExpression(w, t, expression, fade = 0.3) {
      w.expression = expression;
      w.tr.expressions.push({ t: round3(t), expression, fade });
    }
    const anchorPoint = (key) => env.anchors?.[key] || null;
    const center = env.anchors?.center || { x: 0, z: 0 };

    for (let bi = 0; bi < beats.length; bi++) {
      const b = beats[bi];
      const p = b.params || {};

      // ---- listener turns planned by the dialogue handler (for any actor) ----
      if (p.face?.listener?.id && sceneInfo.has(p.face.listener.id)) {
        const lw = sceneInfo.get(p.face.listener.id);
        keyYaw(lw, b.start, p.face.listener.fromYaw);
        keyYaw(lw, b.start + p.face.listener.dur, p.face.listener.toYaw);
        lw.cur.yaw = p.face.listener.toYaw;
      }

      // ---- sound cues: listener glances toward the origin ----
      if (b.type === 'sound' && p.listenerId && sceneInfo.has(p.listenerId)) {
        const lw = sceneInfo.get(p.listenerId);
        const ap = p.originAnchor ? anchorPoint(p.originAnchor) : null;
        if (ap) pushLook(lw, b.start, b.end + 0.2, { point: ap, anchor: p.originAnchor }, scene.end);
      }

      if (b.actorId !== p.listenerId) {
        // non-listener beats: nothing for other actors except dialogue gaze below
      }

      // ---- dialogue listener gaze ----
      if (b.type === 'dialogue' && p.listenerId && p.listenerId !== b.actorId && sceneInfo.has(p.listenerId)) {
        const lw = sceneInfo.get(p.listenerId);
        pushLook(lw, b.start, b.end + 0.25, { targetId: b.actorId }, scene.end);
      }

      if (!b.actorId) continue;
      const w = sceneInfo.get(b.actorId);
      if (!w) continue;

      // visibility: revealed by this beat?
      const revealedByThis = p.revealId === b.actorId || p.appearId === b.actorId || (b.type === 'move' && (p.enter || b.action === 'DRAMATIC_ENTRANCE') && p.revealId === b.actorId);
      if (revealedByThis && w.visStart === null) w.visStart = b.start;

      if (b.type === 'dialogue') {
        closeFreeze(w, b.start);
        if (p.face?.actor) {
          keyYaw(w, b.start, p.face.actor.fromYaw);
          keyYaw(w, b.start + p.face.actor.dur, p.face.actor.toYaw);
          w.cur.yaw = p.face.actor.toYaw;
        }
        const stanceClip = ['sit', 'crouch', 'kneel', 'guard', 'raiseHand', 'lookup'].includes(w.stance) ? w.stance : 'idle';
        const prev = w.openClip;
        const clipOpts = { fade: 0.3 };
        if (prev && prev.clip === stanceClip && prev.t1 === null) {
          // already in the right base clip — keep playing, just extend the segment's life
        } else {
          pushClip(w, b.start, null, stanceClip, clipOpts);
        }
        closeLook(w, b.start);
        if (p.listenerId) pushLook(w, b.start, b.end + 0.25, { targetId: p.listenerId }, scene.end);
        continue;
      }

      if (b.type === 'voiceover' || b.type === 'camera' || b.type === 'sound') {
        continue;
      }

      if (b.type === 'emotion') {
        closeFreeze(w, b.start);
        setExpression(w, b.start, p.expression, 0.28);
        const fl = p.flinch || 0;
        if (fl > 0) {
          pushClip(w, b.start, b.start + fl, 'flinch', { fade: 0.16 });
          pushClip(w, b.start + fl, null, w.stance || 'idle', { fade: 0.3 });
        }
        if (p.turn) { /* emotion has no planned turn */ }
        continue;
      }

      if (b.type === 'reaction') {
        closeFreeze(w, b.start);
        setExpression(w, b.start, p.expression, 0.24);
        if (p.turn) {
          keyYaw(w, b.start, p.turn.fromYaw);
          keyYaw(w, b.start + p.turn.dur, p.turn.toYaw);
          w.cur.yaw = p.turn.toYaw;
        }
        closeLook(w, b.start);
        if (p.targetId) pushLook(w, b.start + 0.15, null, { targetId: p.targetId }, scene.end);
        else if (p.lookAnchor && anchorPoint(p.lookAnchor)) pushLook(w, b.start + 0.15, null, { point: anchorPoint(p.lookAnchor), anchor: p.lookAnchor }, scene.end);
        const fl = p.flinch || 0;
        if (fl > 0) {
          pushClip(w, b.start, b.start + fl, 'flinch', { fade: 0.15 });
          pushClip(w, b.start + fl, null, w.stance || 'idle', { fade: 0.32 });
        }
        continue;
      }

      if (b.type === 'gesture') {
        closeFreeze(w, b.start);
        if (p.turn) {
          keyYaw(w, b.start, p.turn.fromYaw);
          keyYaw(w, b.start + p.turn.dur, p.turn.toYaw);
          w.cur.yaw = p.turn.toYaw;
        }
        const clip = p.clip || 'idle';
        if (p.persistent) {
          if (clip === 'idle') { w.stance = null; pushClip(w, b.start, null, 'idle', { fade: 0.3 }); }
          else { w.stance = clip; pushClip(w, b.start, null, clip, { fade: 0.34, persistent: true }); }
        } else {
          pushClip(w, b.start, b.end, clip, { fade: 0.26 });
          pushClip(w, b.end, null, w.stance || 'idle', { fade: 0.32 });
        }
        if (p.jump) {
          const d = b.end - b.start;
          // vertical arc over the jump pose (keys approximate a parabola)
          const x = w.cur.x, z = w.cur.z, yaw = w.cur.yaw;
          keyPos(w, b.start, x, z, yaw, 0);
          keyPos(w, b.start + d * 0.22, x, z, yaw, 0.30);
          keyPos(w, b.start + d * 0.5, x, z, yaw, 0.46);
          keyPos(w, b.start + d * 0.78, x, z, yaw, 0.30);
          keyPos(w, b.end, x, z, yaw, 0);
          w.cur.y = 0;
        }
        if (p.targetId) { closeLook(w, b.start); pushLook(w, b.start + 0.1, null, { targetId: p.targetId }, scene.end); }
        continue;
      }

      if (b.type === 'state') {
        closeFreeze(w, b.start);
        if (p.turn) {
          const d = Math.max(0.2, Math.min(b.end - b.start, p.slow ? 0.95 : 0.4));
          keyYaw(w, b.start, p.turn.fromYaw);
          keyYaw(w, b.start + d, p.turn.toYaw);
          w.cur.yaw = p.turn.toYaw;
          closeLook(w, b.start);
          if (p.lookTarget && p.lookKind === 'character' && p.lookTarget !== w.id) pushLook(w, b.start + d, null, { targetId: p.lookTarget }, scene.end);
          else if (p.lookTarget && anchorPoint(p.lookTarget)) pushLook(w, b.start + d, null, { point: anchorPoint(p.lookTarget), anchor: p.lookTarget }, scene.end);
          else if (p.turn.lookTarget && p.turn.lookKind === 'character') pushLook(w, b.start + d, null, { targetId: p.turn.lookTarget }, scene.end);
        }
        if (p.freeze) {
          w.openFreeze = { t0: round3(b.start), t1: null };
          w.tr.freezes.push(w.openFreeze);
          pushClip(w, b.start, null, 'idle', { fade: 0.3 });
        }
        if (p.eyes === 'open') {
          // hold the closed eyes for ~0.2 s into the close-up, then open over 0.3 s
          w.tr.eyes.push({ t: round3(b.start + 0.22), value: 0, fade: 0.3 });
        }
        if (p.reveal === 'entrance') {
          // instant placement at the entrance anchor (actor was off-stage before)
          const at = p.at || { x: w.cur.x, z: w.cur.z };
          const yaw = Math.atan2(center.x - at.x, center.z - at.z) * 180 / Math.PI;
          w.cur.x = at.x; w.cur.z = at.z; w.cur.yaw = round3(yaw);
          keyPos(w, b.start - 0.01, at.x, at.z, w.cur.yaw, 0);
          keyPos(w, b.start, at.x, at.z, w.cur.yaw, 0);
          closeLook(w, b.start);
          pushLook(w, b.start, null, { point: center }, scene.end);
          pushClip(w, b.start, null, 'idle', { fade: 0.2 });
        }
        continue;
      }

      if (b.type === 'move') {
        closeFreeze(w, b.start);
        closeLook(w, b.start);
        const from = p.from, to = p.to;
        const md = p.moveDuration ?? (b.end - b.start);
        const t0 = b.start;
        const tTurn = t0 + Math.min(0.22, md * 0.25);
        const tArrive = t0 + md;
        const tFace = Math.min(b.end, tArrive + 0.28);
        // start key (always at the actor's current state so previous keys don't cause slides)
        keyPos(w, t0, from.x, from.z, from.yaw, 0);
        if (Math.abs(from.x - w.cur.x) > 1e-3 || Math.abs(from.z - w.cur.z) > 1e-3) {
          // planner state and track agree by construction; keep track authoritative if not
        }
        keyPos(w, tTurn, from.x, from.z, p.moveYaw, 0);
        keyPos(w, tArrive, to.x, to.z, p.moveYaw, 0);
        if (!sameYaw(p.moveYaw, p.arrivalYaw, 1.5) && tFace > tArrive + 0.02) keyPos(w, tFace, to.x, to.z, p.arrivalYaw, 0);
        w.cur.x = to.x; w.cur.z = to.z; w.cur.yaw = p.arrivalYaw; w.cur.y = 0;
        w.stance = null;
        const blendIn = Math.min(0.2, md * 0.3);
        pushClip(w, t0, tArrive, p.clip, { fade: blendIn, timeScale: p.speedScale ?? 1 });
        if (p.dodge) {
          // after the dodge, dip into a brief low guard then back to idle
          pushClip(w, tArrive, b.end, 'crouch', { fade: 0.2 });
          pushClip(w, b.end, null, 'idle', { fade: 0.35 });
        } else if (p.lean) {
          pushClip(w, tArrive, b.end, 'lean', { fade: 0.28 });
          pushClip(w, b.end, null, 'idle', { fade: 0.4 });
        } else {
          pushClip(w, tArrive, null, 'idle', { fade: 0.24 });
        }
        if (p.targetId) pushLook(w, b.end - 0.05, null, { targetId: p.targetId }, scene.end);
        if (p.exit) w.openClip._exitAt = round3(b.end);
        continue;
      }
    }

    // ---- close out the scene ----
    for (const w of sceneInfo.values()) {
      closeFreeze(w, scene.end);
      closeLook(w, scene.end);
      keyPos(w, scene.end, w.cur.x, w.cur.z, w.cur.yaw, 0);
      // visibility windows
      const st = scene.staging.actors[w.id];
      let visStart = st.initial.visible ? scene.start : null;
      for (const b of beats) {
        const p = b.params || {};
        const revealedByThis = p.revealId === w.id || p.appearId === w.id || (b.type === 'move' && (p.enter || b.action === 'DRAMATIC_ENTRANCE') && p.revealId === w.id);
        if (revealedByThis && visStart === null) visStart = b.start;
        if (b.actorId === w.id && b.action === 'EXIT' && visStart !== null) {
          w.tr.visible.push({ t0: round3(visStart), t1: round3(b.end) });
          visStart = null;
        }
      }
      // The very last scene can carry an `endHold` (plan.contentEnd > scene.end): keep its actors on screen
      // through the hold so the final close-up does not turn into an empty set before the fade-out.
      const holdEnd = scene.index === plan.scenes.length - 1 && plan.contentEnd > scene.end ? plan.contentEnd : scene.end;
      if (visStart !== null) w.tr.visible.push({ t0: round3(visStart), t1: round3(holdEnd) });
      const lastClip = w.tr.clips[w.tr.clips.length - 1];
      if (lastClip && lastClip.t1 === null) lastClip.t1 = round3(holdEnd + 0.5);
    }
  }

  return { characters: Object.fromEntries(tracks), diagnostics };
}

/** Returns true when the actor is on screen at time t. */
export function isVisibleAt(track, t) {
  for (const w of track.visible || []) if (t >= w.t0 && t < w.t1) return true;
  return false;
}
export { clamp };
