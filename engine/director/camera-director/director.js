// Camera director: context-sensitive shot planning for vertical 9:16 framing.
// Rules: establishing → movement tracking → dialogue (two-shot / over-the-shoulder shot-reverse-shot) →
// reactions/close-ups → suspense push-ins → slow reveals → prop inserts. Continuity: cameras stay on the
// stage-front side of the line between speakers (180-degree rule); establishing/dialogue distances are derived
// from the vertical FOV and the 9:16 aspect so subjects stay inside safe margins.
import { sampleTransform, clipAtTrack } from '../core/tracks.js';
import { stageFront, stageCenter, standAt } from '../core/anchors.js';
import { clamp, lerp, smooth, round3, norm2 } from '../core/math.js';

const _p = { x: 0, z: 0, y: 0, yaw: 0 };
// Root drop (metres, before scale) of a lower-body pose clip: a seated / kneeling / crouching actor's head is
// this much lower than the standing head height the framing helpers assume.
const POSE_DROP = { sit: 0.435, kneel: 0.4, crouch: 0.4 };
const poseDropAt = (track, t) => { const seg = clipAtTrack(track?.clips, t); return seg ? (POSE_DROP[seg.clip] || 0) : 0; };
const posAt = (track, t) => { if (!track) return { x: 0, z: 0, yaw: 0 }; sampleTransform(track.transform, t, _p); return { x: _p.x, z: _p.z, y: 0, yaw: _p.yaw }; };
const fwd = (yaw) => { const r = (yaw * Math.PI) / 180; return { x: Math.sin(r), z: Math.cos(r) }; };
const rot = (v, a) => ({ x: v.x * Math.cos(a) + v.z * Math.sin(a), z: -v.x * Math.sin(a) + v.z * Math.cos(a) });
const R = (v) => [round3(v[0]), round3(v[1]), round3(v[2])];

export function directCameras(plan, tracks) {
  const diagnostics = [];
  const shots = [];

  for (const scene of plan.scenes) {
    const env = plan.environments.find((e) => e.id === scene.environmentId) || plan.environments[0];
    const Fd = stageFront(env);
    const center = stageCenter(env);
    const est = env.camera?.establish || { posFrom: [-2, 2.4, 8], posTo: [-1, 2.0, 6.5], look: [0, 1.8, -2], lookTo: [0, 1.8, -2.5], fov: [42, 38] };
    const beats = scene.beats;
    let seq = 0;
    const push = (s) => { const shot = { id: `${scene.id}_s${String(++seq).padStart(2, '0')}`, sceneId: scene.id, ...s, t0: round3(s.t0), t1: round3(s.t1) }; shots.push(shot); return shot; };
    const scaleOf = (id) => tracks[id]?.scale || 1;
    const headH = (id) => 1.58 * scaleOf(id);
    const chestH = (id) => 1.15 * scaleOf(id);

    // ---------- shot builders (return {type, targetId, actorId, from, to, ease, shake, ...}) ----------
    function establishing(t0, t1, slow = 0) {
      const k = 1 + slow * 0.4;
      return { type: 'establishing', targetId: null, ease: 'smooth', shake: 0.01,
        from: { pos: [...est.posFrom], look: [...est.look], fov: est.fov[0] },
        to: { pos: [lerp(est.posFrom[0], est.posTo[0], 1), est.posTo[1], est.posTo[2]], look: [...est.lookTo], fov: est.fov[1] }, k };
    }

    function actorShot(type, id, t0, t1, o = {}) {
      const tr = tracks[id];
      const p0 = posAt(tr, t0), p1 = posAt(tr, t1);
      const sc = scaleOf(id);
      const kf = o.kf ?? 0.45, kfront = o.kfront ?? 0.9, side = o.side ?? 0.36;
      const dirFor = (yaw) => {
        const F = fwd(yaw);
        const dot = F.x * Fd.x + F.z * Fd.z;
        // Face-aware framing: when the actor is looking away from the stage-front axis (e.g. turned toward a
        // sound, a prop or a revealed figure), put the camera on the side they are facing instead of behind them.
        const base = o.preferFace && dot < 0.1
          ? norm2(F.x * 1.0 + Fd.x * 0.18, F.z * 1.0 + Fd.z * 0.18)
          : norm2(F.x * kf + Fd.x * kfront, F.z * kf + Fd.z * kfront);
        return rot(base, side);
      };
      // One camera direction for the whole shot, chosen from the actor's settled facing (end yaw) so a TURN
      // into frame doesn't make the camera orbit around the actor.
      const d0 = o.preferFace ? dirFor(p1.yaw) : dirFor(p0.yaw);
      const d1 = o.preferFace ? d0 : dirFor(p1.yaw);
      const dist0 = (o.dist ?? 2.0) * sc, dist1 = (o.dist ?? 2.0) * sc * (1 - (o.push ?? 0.1));
      const lookY = (o.lookH ?? 1.5) * sc, camY0 = (o.camH ?? 1.46) * sc + (o.camY0 ?? 0), camY1 = camY0 + (o.camRise ?? 0);
      return { type, targetId: id, actorId: id, ease: o.ease || 'smooth', shake: o.shake ?? 0.014,
        from: { pos: [p0.x + d0.x * dist0, camY0, p0.z + d0.z * dist0], look: [p0.x, lookY, p0.z], fov: o.fov ?? 28 },
        to: { pos: [p1.x + d1.x * dist1, camY1, p1.z + d1.z * dist1], look: [p1.x, lookY, p1.z], fov: (o.fov ?? 28) - (o.fovPush ?? 1.0) } };
    }

    function tracking(id, t0, t1, p, o = {}) {
      const tr = tracks[id];
      const a0 = posAt(tr, t0), a1 = posAt(tr, t1);
      const sc = scaleOf(id);
      const md = norm2(a1.x - a0.x, a1.z - a0.z);
      const toward = md.x * Fd.x + md.z * Fd.z;
      const run = p.clip === 'run';
      const lateral = (o.side ?? 1) * 0.5;
      const lat = { x: Fd.z, z: -Fd.x };
      let off;
      if (toward > 0.3) off = { x: Fd.x * (run ? 4.0 : 3.5) + lat.x * lateral, z: Fd.z * (run ? 4.0 : 3.5) + lat.z * lateral };
      else {
        const s = norm2(Fd.x - md.x * toward, Fd.z - md.z * toward);
        off = { x: s.x * 2.6 + Fd.x * 1.25, z: s.z * 2.6 + Fd.z * 1.25 };
      }
      const lookY = 1.18 * sc, camY = 1.38 * sc;
      return { type: 'tracking', targetId: id, actorId: id, ease: 'linear', shake: run ? 0.022 : 0.012,
        from: { pos: [a0.x + off.x, camY, a0.z + off.z], look: [a0.x, lookY, a0.z], fov: run ? 35 : 33 },
        to: { pos: [a1.x + off.x, camY, a1.z + off.z], look: [a1.x, lookY, a1.z], fov: run ? 35 : 33 } };
    }

    function twoShot(aId, bId, t0, t1) {
      const pa = posAt(tracks[aId], (t0 + t1) / 2), pb = posAt(tracks[bId], (t0 + t1) / 2);
      const sep = Math.max(0.8, Math.hypot(pa.x - pb.x, pa.z - pb.z));
      const mid = { x: (pa.x + pb.x) / 2, z: (pa.z + pb.z) / 2 };
      const fov = 46;
      const hf = Math.tan((fov * Math.PI) / 360) * (9 / 16);
      const d = clamp((sep + 1.55) / 2 / hf, 3.6, 7.6);
      const lat = { x: Fd.z, z: -Fd.x };
      const lookY = 1.3 * Math.min(1.25, Math.max(scaleOf(aId), scaleOf(bId)));
      const hfovPush = 0.5;
      return { type: 'twoShot', targetId: aId, actorId: aId, listenerId: bId, ease: 'smooth', shake: 0.01,
        from: { pos: [mid.x + Fd.x * d + lat.x * 0.35, 1.62, mid.z + Fd.z * d + lat.z * 0.35], look: [mid.x, lookY, mid.z], fov },
        to: { pos: [mid.x + Fd.x * (d - hfovPush) + lat.x * 0.35, 1.58, mid.z + Fd.z * (d - hfovPush) + lat.z * 0.35], look: [mid.x, lookY, mid.z], fov: fov - 1.5 } };
    }

    function ots(speakerId, listenerId, t0, t1, sideSign = 1, o = {}) {
      const tm = (t0 + t1) / 2;
      const ps = posAt(tracks[speakerId], t0), ps1 = posAt(tracks[speakerId], t1);
      const pl = posAt(tracks[listenerId], tm);
      const D = norm2(ps.x - pl.x, ps.z - pl.z);
      // perpendicular oriented toward the stage-front side of the line (180-degree rule)
      let S = { x: -D.z, z: D.x };
      if (S.x * Fd.x + S.z * Fd.z < 0) S = { x: -S.x, z: -S.z };
      // 180-degree rule: the perpendicular offset must ALWAYS stay on the stage-front side of the actor axis.
      // sideSign only varies how far off the axis the camera sits (tight vs. wide OTS); it never flips sides.
      // A seated / kneeling speaker is framed at their actual head height, and the camera behind the listener
      // drops with them so the shot lands on the face instead of on the empty air above a seated king.
      // The sightline to a lower head crosses the listener's upper back, so the camera also steps further
      // to the side (>= 0.56) to stay clear of the listener's shoulder.
      const dropS = poseDropAt(tracks[speakerId], tm) * scaleOf(speakerId);
      const back = 1.0, sideBase = sideSign >= 0 ? 0.56 : 0.32;
      const side = dropS > 0.05 ? Math.max(sideBase, 0.56) : sideBase;
      const camS = { x: pl.x - D.x * back + S.x * side, z: pl.z - D.z * back + S.z * side };
      const push = o.push ?? 0.14;
      const ls = scaleOf(listenerId);
      const lookY = Math.max(0.9 * scaleOf(speakerId), headH(speakerId) - 0.03 - dropS);
      const camY = 1.58 * ls - dropS * 0.35;
      return { type: 'ots', targetId: speakerId, actorId: speakerId, listenerId, side: sideSign, ease: 'smooth', shake: 0.012,
        from: { pos: [camS.x, camY, camS.z], look: [ps.x, lookY, ps.z], fov: o.fov ?? 31 },
        to: { pos: [camS.x + D.x * push, camY - 0.01, camS.z + D.z * push], look: [ps1.x, lookY, ps1.z], fov: (o.fov ?? 31) - 1.2 } };
    }

    function reveal(id, t0, t1, o = {}) {
      const tr = tracks[id];
      const p0 = posAt(tr, t0), p1 = posAt(tr, t1);
      const sc = scaleOf(id);
      const kf = o.kf ?? 0.12, kfront = o.kfront ?? 1.0, side = o.side ?? 0.22;
      const dirFor = (yaw) => rot(norm2(fwd(yaw).x * kf + Fd.x * kfront, fwd(yaw).z * kf + Fd.z * kfront), side);
      const d0 = (o.dist ?? (2.6 + 1.9 * Math.max(1, sc * 0.94))) * Math.max(0.92, sc * 0.98);
      const d1 = d0 * (o.pushRatio ?? 0.66);
      const d0v = dirFor(p0.yaw), d1v = dirFor(p1.yaw);
      return { type: 'reveal', targetId: id, actorId: id, ease: 'smooth', shake: o.shake ?? 0.012,
        from: { pos: [p0.x + d0v.x * d0, 1.5 * Math.max(1, sc * 0.9), p0.z + d0v.z * d0], look: [p0.x, 1.42 * sc, p0.z], fov: o.fov ?? 35 },
        to: { pos: [p1.x + d1v.x * d1, 1.62 * Math.max(1, sc * 0.9), p1.z + d1v.z * d1], look: [p1.x, 1.5 * sc, p1.z], fov: (o.fov ?? 35) - 4 } };
    }

    function propFocus(propKind, anchorKey, t0, t1, slow = false) {
      const a = env.anchors?.[anchorKey] || env.anchors?.table || center;
      const P = { x: a.x, y: a.y ?? 0.95, z: a.z };
      const pc = env.camera?.propCams?.[propKind];
      // prefer explicit environment prop camera composition, shifted if the anchor differs from the default
      const defA = env.anchors?.[propKind] || env.anchors?.table || { x: 0, z: 0 };
      const dx = P.x - (defA.x ?? P.x), dz = P.z - (defA.z ?? P.z);
      if (pc) return { type: 'propFocus', targetId: null, propKind, anchorKey, ease: 'smooth', shake: 0.008,
        from: { pos: [pc.posFrom[0] + dx, pc.posFrom[1], pc.posFrom[2] + dz], look: [P.x, P.y, P.z], fov: pc.fov[0] },
        to: { pos: [pc.posTo[0] + dx, pc.posTo[1], pc.posTo[2] + dz], look: [P.x, P.y, P.z], fov: pc.fov[1] } };
      const lat = { x: Fd.z, z: -Fd.x };
      const dir = { x: Fd.x + lat.x * 0.28, z: Fd.z + lat.z * 0.28 };
      const push = slow ? 0.22 : 0.12;
      return { type: 'propFocus', targetId: null, propKind, anchorKey, ease: 'smooth', shake: 0.008,
        from: { pos: [P.x + dir.x * 1.45, P.y + 0.5, P.z + dir.z * 1.45], look: [P.x, P.y, P.z], fov: 29 },
        to: { pos: [P.x + dir.x * (1.45 - push), P.y + 0.44, P.z + dir.z * (1.45 - push)], look: [P.x, P.y, P.z], fov: 27 } };
    }

    function anchorLook(anchorKey, t0, t1) {
      const a = env.anchors?.[anchorKey] || center;
      return { type: 'look', targetId: null, anchorKey, ease: 'smooth', shake: 0.012,
        from: { pos: [a.x + Fd.x * 4.4 + 0.6, 1.75, a.z + Fd.z * 4.4], look: [a.x, 1.3, a.z], fov: 38 },
        to: { pos: [a.x + Fd.x * 3.9 + 0.5, 1.7, a.z + Fd.z * 3.9], look: [a.x, 1.3, a.z], fov: 36 } };
    }

    // ---------- selection loop ----------
    const typeWindow = [];
    const vary = (type) => typeWindow.length >= 2 && typeWindow[typeWindow.length - 1] === type && typeWindow[typeWindow.length - 2] === type;
    const note = (type) => { typeWindow.push(type); if (typeWindow.length > 4) typeWindow.shift(); };
    let sideFlip = 1;
    let dialogueRun = -1;
    let prevWasDialogue = false;
    let i = 0;

    const first = beats[0];
    if (first && first.type === 'move' && !first.params?.cameraOverride) {
      // Establishing shot covers the opening continuous movement as long as it stays short (≤ 3.4 s) or is a single beat.
      let j = i;
      while (j + 1 < beats.length && beats[j + 1].type === 'move' && beats[j + 1].end - scene.start <= 3.4) j++;
      const t1 = Math.min(beats[j].end, scene.start + 3.4);
      push({ ...establishing(scene.start, t1), t0: scene.start, t1, beatIds: beats.slice(i, j + 1).map((b) => b.id) });
      note('establishing');
      // any remaining part of beat j (if truncated) continues as a tracking shot
      if (t1 < beats[j].end - 0.05) { const b = beats[j]; push({ ...tracking(b.actorId, t1, b.end, b.params), t0: t1, t1: b.end, beatIds: [b.id] }); note('tracking'); }
      i = j + 1;
    }

    for (; i < beats.length; i++) {
      const b = beats[i];
      const p = b.params || {};
      const t0 = b.start, t1 = b.end;
      let shot = null;

      // explicit override on the beat (reveal-entrance, REVEAL action)
      if (p.cameraOverride && p.cameraOverride.directive === 'reveal' && b.actorId) {
        shot = reveal(b.actorId, t0, t1, { dist: 2.7 + 1.9 * Math.max(1, scaleOf(b.actorId) * 0.94), pushRatio: 0.7, fov: 35 });
        dialogueRun = -1; prevWasDialogue = false;
      } else if (b.type === 'camera') {
        const d = p.directive || 'reveal';
        if (d === 'reveal') {
          if (p.subjectId) shot = reveal(p.subjectId, t0, t1, { fov: 35, pushRatio: 0.64 });
          else if (p.anchorKey) shot = anchorLook(p.anchorKey, t0, t1);
          else shot = establishing(t0, t1, 1);
        } else if (d === 'propFocus') {
          shot = propFocus(p.propKind, p.anchorKey || p.propKind, t0, t1, p.slow);
        } else if (d === 'closeup' && p.subjectId) {
          shot = actorShot('closeup', p.subjectId, t0, t1, { dist: 1.8, fov: 27, push: 0.14, preferFace: true });
        } else if (d === 'look' && p.anchorKey) {
          shot = anchorLook(p.anchorKey, t0, t1);
        } else if (p.subjectId) {
          shot = actorShot('medium', p.subjectId, t0, t1, { dist: 3.1, fov: 33, side: 0.3 * sideFlip, preferFace: true });
        } else if (p.anchorKey) {
          shot = anchorLook(p.anchorKey, t0, t1);
        } else {
          shot = establishing(t0, t1, 1);
        }
        dialogueRun = -1; prevWasDialogue = false;
      } else if (b.type === 'dialogue') {
        const run = prevWasDialogue ? dialogueRun + 1 : 0;
        dialogueRun = run;
        prevWasDialogue = true;
        const pattern = run % 6; // 0 twoShot, 1 ots side A, 2 ots side B(same sign), 3 twoShot, 4 ots, 5 ots
        const useTwo = pattern === 0 || pattern === 3 || !p.listenerId;
        if (useTwo && p.listenerId) shot = twoShot(b.actorId, p.listenerId, t0, t1);
        else if (p.listenerId) shot = ots(b.actorId, p.listenerId, t0, t1, pattern === 1 || pattern === 4 ? 1 : -1, { fov: 31 });
        else shot = actorShot('medium', b.actorId, t0, t1, { dist: 2.7, fov: 31, push: 0.1 });
        // revert the run counter after the loop body (handled below)
      } else if (b.type === 'move') {
        shot = tracking(b.actorId, t0, t1, p, { side: sideFlip });
        dialogueRun = -1; prevWasDialogue = false;
      } else if (b.type === 'reaction') {
        sideFlip = -sideFlip;
        const target = p.targetId || null;
        shot = actorShot('reaction', b.actorId, t0, t1, { dist: vary('reaction') ? 2.45 : 2.05, fov: vary('reaction') ? 31 : 29, push: 0.16, side: 0.4 * sideFlip, kf: target ? 0.55 : 0.2, kfront: 0.9, preferFace: true });
        dialogueRun = -1; prevWasDialogue = false;
      } else if (b.type === 'emotion') {
        sideFlip = -sideFlip;
        shot = actorShot('reaction', b.actorId, t0, t1, { dist: 2.15, fov: 29, push: 0.14, side: 0.38 * sideFlip, kf: 0.25, preferFace: true });
        dialogueRun = -1; prevWasDialogue = false;
      } else if (b.type === 'sound') {
        if (p.listenerId && tracks[p.listenerId]) shot = actorShot('tension', p.listenerId, t0, t1, { dist: 2.6, fov: 30, push: 0.18, side: 0.34, kf: 0.15, shake: 0.02, preferFace: true });
        else shot = establishing(t0, t1, 1.5);
        dialogueRun = -1; prevWasDialogue = false;
      } else if (b.type === 'gesture') {
        sideFlip = -sideFlip;
        const clip = p.clip || 'idle';
        const dist = clip === 'sit' || clip === 'kneel' || clip === 'crouch' ? 3.0 : clip === 'wave' || clip === 'raiseHand' || clip === 'jump' ? 3.5 : 3.05;
        shot = actorShot('medium', b.actorId, t0, t1, { dist, fov: 33, push: 0.08, side: 0.32 * sideFlip, kf: 0.2, preferFace: true, camH: clip === 'sit' || clip === 'kneel' || clip === 'crouch' ? 1.25 : 1.42, lookH: clip === 'sit' || clip === 'kneel' || clip === 'crouch' ? 1.05 : 1.32 });
        dialogueRun = -1; prevWasDialogue = false;
      } else if (b.type === 'state') {
        const act = b.action;
        if (act === 'DRAMATIC_ENTRANCE' || act === 'REVEAL') {
          shot = reveal(b.actorId, t0, t1, { fov: 35, pushRatio: 0.68 });
        } else if (act === 'OPEN_EYES') {
          shot = actorShot('eyes', b.actorId, t0, t1, { dist: 1.18, fov: 23, push: 0.1, kf: 0.0, kfront: 1.0, side: 0.12, camH: 1.56, lookH: 1.6, shake: 0.008, fovPush: 1.5, preferFace: true });
        } else if (act === 'FREEZE_IN_PLACE' || act === 'STOP') {
          sideFlip = -sideFlip;
          shot = actorShot('medium', b.actorId, t0, t1, { dist: 2.9, fov: 32, push: 0.1, side: 0.34 * sideFlip, kf: 0.3, preferFace: true });
        } else {
          // TURN / SLOW_TURN / LOOK_AT / LOOK_AWAY / LOOK_BEHIND
          sideFlip = -sideFlip;
          shot = actorShot('medium', b.actorId, t0, t1, { dist: 2.85, fov: 32, push: 0.07, side: 0.3 * sideFlip, kf: 0.3, ease: 'smooth', preferFace: true });
        }
        dialogueRun = -1; prevWasDialogue = false;
      } else if (b.type === 'voiceover') {
        shot = establishing(t0, t1, 1.2);
        dialogueRun = -1; prevWasDialogue = false;
      } else {
        shot = establishing(t0, t1, 0.6);
      }
      if (!shot) shot = establishing(t0, t1, 0.5);
      push({ ...shot, t0, t1, beatIds: [b.id] });
      note(shot.type);
    }

    if (!beats.length) push({ ...establishing(scene.start, scene.end), t0: scene.start, t1: scene.end, beatIds: [] });
  }

  // sort + validate continuity
  shots.sort((a, b) => a.t0 - b.t0);
  const problems = [];
  for (const s of shots) {
    if (!(s.t1 > s.t0)) problems.push(`Shot ${s.id} has non-positive duration`);
    for (const k of ['from', 'to']) for (const v of [...s[k].pos, ...s[k].look, s[k].fov]) if (!Number.isFinite(v)) problems.push(`Shot ${s.id}.${k} has a non-finite number`);
  }
  for (const pr of problems) diagnostics.push({ level: 'error', code: 'CAMERA_SHOT_INVALID', message: pr, stage: 'camera-director' });
  return { shots, diagnostics };
}

/** Samples a planned shot at time t → { pos:[x,y,z], look:[x,y,z], fov, shake }. Pure function of t. */
export function sampleShot(shot, t) {
  const k = shot.ease === 'linear' ? clamp((t - shot.t0) / Math.max(1e-6, shot.t1 - shot.t0), 0, 1) : smooth(clamp((t - shot.t0) / Math.max(1e-6, shot.t1 - shot.t0), 0, 1));
  const a = shot.from, b = shot.to;
  return {
    pos: [a.pos[0] + (b.pos[0] - a.pos[0]) * k, a.pos[1] + (b.pos[1] - a.pos[1]) * k, a.pos[2] + (b.pos[2] - a.pos[2]) * k],
    look: [a.look[0] + (b.look[0] - a.look[0]) * k, a.look[1] + (b.look[1] - a.look[1]) * k, a.look[2] + (b.look[2] - a.look[2]) * k],
    fov: a.fov + (b.fov - a.fov) * k,
    shake: shot.shake ?? 0.012,
  };
}
export { R, standAt };
