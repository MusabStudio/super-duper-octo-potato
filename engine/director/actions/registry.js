// Action vocabulary registry for Project Zero 4.0.
// Pure data + pure resolution helpers (no Three.js, safe in Node tests and the browser).
//
// support levels:
//   "supported"   — fully executed by the planner/choreographer/runtime
//   "unsupported" — NOT executed; the planner drops it and emits an honest warning + suggestion
//
// kind:
//   move      — root-motion path (walk/run/dash…) ending at a target position
//   gesture   — body pose clip (point / wave / sit / crouch …)
//   reaction  — facial expression change (+ optional short flinch clip)
//   state     — instantaneous state change (stop, freeze, turn in place, eyes open)
//   camera    — behaviour handled by the camera director (REVEAL, APPROACH_CAMERA, …)
//   interaction — needs object / hand IK (reported honestly when unsupported)

const S = (o) => ({ support: 'supported', ...o });
const U = (o) => ({ support: 'unsupported', ...o });

export const ACTIONS = {
  // ---------------- movement ----------------
  ENTER: S({ category: 'movement', kind: 'move', clip: 'walk', walkToTarget: true, label: 'Enter', desc: 'Walk in from off-stage spawn to the scene slot (or the referenced target).' }),
  EXIT: S({ category: 'movement', kind: 'move', clip: 'walk', exitToSpawn: true, label: 'Exit', desc: 'Walk from the current position off-stage to the spawn point.' }),
  WALK: S({ category: 'movement', kind: 'move', clip: 'walk', label: 'Walk', desc: 'Walk toward a target position/character/anchor at stride-matched walk speed.' }),
  RUN: S({ category: 'movement', kind: 'move', clip: 'run', label: 'Run', desc: 'Run toward a target at stride-matched run speed.' }),
  APPROACH: S({ category: 'movement', kind: 'move', clip: 'walk', stopDistance: 1.05, label: 'Approach', desc: 'Walk to a comfortable conversation distance from a character or anchor.' }),
  RETREAT: S({ category: 'movement', kind: 'move', clip: 'walk', retreat: true, label: 'Retreat', desc: 'Step back away from the target/direction.' }),
  STOP: S({ category: 'movement', kind: 'state', label: 'Stop', desc: 'Decelerate to a stop at the current position (no extra movement).' }),
  TURN: S({ category: 'movement', kind: 'state', label: 'Turn', desc: 'Turn in place toward a character, anchor or direction.' }),
  FOLLOW: S({ category: 'movement', kind: 'move', clip: 'walk', follow: true, stopDistance: 1.15, label: 'Follow', desc: 'Walk toward a moving target, keeping a trailing distance.' }),
  MOVE_TO: S({ category: 'movement', kind: 'move', clip: 'walk', label: 'Move To', desc: 'Same as WALK: move to an anchor/target position.' }),
  LOOK_AT: S({ category: 'movement', kind: 'state', look: 'at', label: 'Look At', desc: 'Turn head/gaze (and body if behind) toward a character, prop or anchor.' }),
  LOOK_AWAY: S({ category: 'movement', kind: 'state', look: 'away', label: 'Look Away', desc: 'Turn gaze away from a target.' }),

  // ---------------- body ----------------
  STAND: S({ category: 'body', kind: 'gesture', clip: 'idle', duration: 0.5, label: 'Stand', desc: 'Return to a standing idle pose.' }),
  SIT: S({ category: 'body', kind: 'gesture', clip: 'sit', duration: 1.1, persistent: true, label: 'Sit', desc: 'Sit down (root lowers, legs bend). Stays seated until another stance action.' }),
  CROUCH: S({ category: 'body', kind: 'gesture', clip: 'crouch', duration: 0.6, persistent: true, label: 'Crouch', desc: 'Lower into a crouch.' }),
  KNEEL: S({ category: 'body', kind: 'gesture', clip: 'kneel', duration: 0.8, persistent: true, label: 'Kneel', desc: 'Kneel on one knee.' }),
  JUMP: S({ category: 'body', kind: 'gesture', clip: 'jump', duration: 0.62, jump: true, label: 'Jump', desc: 'Jump with a short vertical arc.' }),
  LAND: S({ category: 'body', kind: 'gesture', clip: 'idle', duration: 0.45, label: 'Land', desc: 'Absorb a landing (crouch dip).' }),
  LEAN: S({ category: 'body', kind: 'gesture', clip: 'lean', duration: 0.9, label: 'Lean', desc: 'Lean forward to inspect something.' }),
  POINT: S({ category: 'body', kind: 'gesture', clip: 'point', duration: 1.4, label: 'Point', desc: 'Point with the right arm toward a target.' }),
  REACH: S({ category: 'body', kind: 'gesture', clip: 'reach', duration: 1.3, label: 'Reach', desc: 'Reach forward with the right hand (no hand IK — body-level gesture).' }),
  WAVE: S({ category: 'body', kind: 'gesture', clip: 'wave', duration: 1.5, label: 'Wave', desc: 'Raise the left arm and wave.' }),
  RAISE_HAND: S({ category: 'body', kind: 'gesture', clip: 'raiseHand', duration: 1.2, persistent: true, label: 'Raise Hand', desc: 'Raise the right hand high.' }),
  LOWER_HAND: S({ category: 'body', kind: 'gesture', clip: 'idle', duration: 0.5, label: 'Lower Hand', desc: 'Lower the raised hand.' }),
  OPEN_EYES: S({ category: 'body', kind: 'state', eyes: 'open', duration: 0.6, label: 'Open Eyes', desc: 'Eyes open (used for creature/reveal beats). Pair with an expression.' }),

  // ---------------- interaction ----------------
  PICK_UP: U({ category: 'interaction', kind: 'interaction', label: 'Pick Up', reason: 'No hand-target IK / grasp solver in the segmented rig.', suggestion: 'Use REACH, then describe the item state in the story ("the letter lies open on the table").' }),
  DROP: U({ category: 'interaction', kind: 'interaction', label: 'Drop', reason: 'No object attachment / physics solver.', suggestion: 'Use LOWER_HAND and stage the prop as a static environment prop.' }),
  HOLD: U({ category: 'interaction', kind: 'interaction', label: 'Hold', reason: 'No object attachment to hand bones.', suggestion: 'Use RAISE_HAND / REACH as a body-language approximation and state the object in the environment.' }),
  PLACE: U({ category: 'interaction', kind: 'interaction', label: 'Place', reason: 'No object attachment / placement solver.', suggestion: 'Stage the prop statically on its anchor; use LEAN or REACH for the gesture.' }),
  OPEN: U({ category: 'interaction', kind: 'interaction', label: 'Open', reason: 'Doors/windows/books have no rigged open/close animation or hand IK.', suggestion: 'Use TURN + WALK (ENTER) to imply passage through an entrance, or a camera/prop reveal.' }),
  CLOSE: U({ category: 'interaction', kind: 'interaction', label: 'Close', reason: 'Doors/windows/books have no rigged open/close animation or hand IK.', suggestion: 'Cut away or use EXIT / camera focus instead.' }),
  TOUCH: U({ category: 'interaction', kind: 'interaction', label: 'Touch', reason: 'No hand-target IK to contact surfaces.', suggestion: 'Use REACH or LEAN as a body-language approximation.' }),
  APPROACH_OBJECT: S({ category: 'interaction', kind: 'move', clip: 'walk', approachObject: true, stopDistance: 0.95, label: 'Approach Object', desc: 'Walk to a prop/anchor and lean toward it at the end of the path.' }),
  INTERACT_WITH: U({ category: 'interaction', kind: 'interaction', label: 'Interact With', reason: 'Generic object interaction is not implemented (no hand IK or object state machine).', suggestion: 'Decompose into supported actions (APPROACH_OBJECT, REACH, LEAN, LOOK_AT) or a camera/prop reveal.' }),

  // ---------------- reactions ----------------
  SURPRISE: S({ category: 'reaction', kind: 'reaction', expression: 'shock', duration: 1.2, flinch: 0.55, label: 'Surprise', desc: 'Wide-eyed jolt and a quick recoil.' }),
  FEAR: S({ category: 'reaction', kind: 'reaction', expression: 'fear', duration: 1.6, flinch: 0.7, label: 'Fear', desc: 'Fearful expression with a shrinking recoil.' }),
  ANGER: S({ category: 'reaction', kind: 'reaction', expression: 'angry', duration: 1.5, flinch: 0, label: 'Anger', desc: 'Angry brows, tense mouth, squared posture.' }),
  CONFUSION: S({ category: 'reaction', kind: 'reaction', expression: 'confused', duration: 1.3, flinch: 0, label: 'Confusion', desc: 'Raised brow, head tilt, puzzled gaze.' }),
  SADNESS: S({ category: 'reaction', kind: 'reaction', expression: 'sad', duration: 1.8, flinch: 0, label: 'Sadness', desc: 'Dropped brows, lowered gaze.' }),
  RELIEF: S({ category: 'reaction', kind: 'reaction', expression: 'calm', duration: 1.3, flinch: 0, label: 'Relief', desc: 'Tension releases; calm expression and soft nod.' }),
  DETERMINATION: S({ category: 'reaction', kind: 'reaction', expression: 'determined', duration: 1.3, flinch: 0, label: 'Determination', desc: 'Firm brows, set jaw, forward posture.' }),
  CURIOSITY: S({ category: 'reaction', kind: 'reaction', expression: 'alert', duration: 1.2, flinch: 0, label: 'Curiosity', desc: 'Attentive look, slight lean toward the target.' }),
  SUSPICION: S({ category: 'reaction', kind: 'reaction', expression: 'alert', duration: 1.2, flinch: 0, label: 'Suspicion', desc: 'Narrowed, wary focus toward the target.' }),

  // ---------------- cinematic ----------------
  DRAMATIC_ENTRANCE: S({ category: 'cinematic', kind: 'state', clip: 'walk', reveal: 'entrance', label: 'Dramatic Entrance', desc: 'Spawns an off-stage actor at the far anchor and brings them into view with a dedicated reveal shot.' }),
  SLOW_TURN: S({ category: 'cinematic', kind: 'state', slow: true, label: 'Slow Turn', desc: 'Slow TURN toward the target (longer rotation, camera holds).' }),
  SLOW_WALK: S({ category: 'cinematic', kind: 'move', clip: 'walk', speedScale: 0.62, label: 'Slow Walk', desc: 'Walk at ~60% speed with matching slow stride.' }),
  FREEZE_IN_PLACE: S({ category: 'cinematic', kind: 'state', freeze: true, label: 'Freeze In Place', desc: 'Stop completely and hold the pose (no idle sway).' }),
  LOOK_UP: S({ category: 'cinematic', kind: 'gesture', clip: 'lookup', duration: 2.2, persistent: true, label: 'Look Up', desc: 'Tilt the head and gaze upward (uses the exact lookup clip).' }),
  LOOK_BEHIND: S({ category: 'cinematic', kind: 'state', look: 'behind', label: 'Look Behind', desc: 'Turn the body around (slow) and look back.' }),
  REVEAL: S({ category: 'cinematic', kind: 'camera', label: 'Reveal', desc: 'Marks the following beats as a reveal; the camera director assigns a reveal shot (push-in / slow tilt).' }),
  APPROACH_CAMERA: S({ category: 'cinematic', kind: 'move', clip: 'walk', toCamera: true, label: 'Approach Camera', desc: 'Walk toward the active camera position.' }),

  // ---------------- optional combat / energy ----------------
  EVADE: U({ category: 'optional', kind: 'interaction', label: 'Evade', reason: 'No combat/evasion system.', suggestion: 'Use DODGE (quick lateral step) instead.' }),
  BLOCK: S({ category: 'optional', kind: 'gesture', clip: 'guard', duration: 1.4, persistent: true, label: 'Block', desc: 'Raise both arms into a guarding stance.' }),
  DASH: S({ category: 'optional', kind: 'move', clip: 'run', speedScale: 1.45, label: 'Dash', desc: 'Fast run over a short distance.' }),
  DODGE: S({ category: 'optional', kind: 'move', clip: 'run', dodge: true, speedScale: 1.1, label: 'Dodge', desc: 'Quick lateral side-step away from the threat.' }),
  ENERGY_CHARGE: U({ category: 'optional', kind: 'interaction', label: 'Energy Charge', reason: 'No energy/combat VFX state machine attached to characters.', suggestion: 'Use the "energyAura" VFX timeline event as an environment effect instead.' }),
  ENERGY_RELEASE: U({ category: 'optional', kind: 'interaction', label: 'Energy Release', reason: 'No energy/combat VFX state machine attached to characters.', suggestion: 'Use the "lightBurst" / "shockwave" VFX timeline events.' }),
  IMPACT_REACTION: U({ category: 'optional', kind: 'interaction', label: 'Impact Reaction', reason: 'No ragdoll/impulse physics; only stylised reaction poses exist.', suggestion: 'Use SURPRISE or FEAR (flinch reaction).' }),
  FALL: U({ category: 'optional', kind: 'interaction', label: 'Fall', reason: 'No prone/ragdoll pose.', suggestion: 'Use CROUCH or KNEEL, or keep the fall off-screen.' }),
  RECOVERY: U({ category: 'optional', kind: 'interaction', label: 'Recovery', reason: 'No prone get-up animation.', suggestion: 'Use STAND from CROUCH/KNEEL.' }),
};

export const ACTION_NAMES = Object.keys(ACTIONS);
export const SUPPORTED_ACTIONS = ACTION_NAMES.filter((n) => ACTIONS[n].support === 'supported');
export const UNSUPPORTED_ACTIONS = ACTION_NAMES.filter((n) => ACTIONS[n].support !== 'supported');

/** Normalises free-form action text ("slow_turn", "Slow Turn", "slow-turn") to a registry key or null. */
export function normalizeActionName(raw) {
  if (!raw) return null;
  const key = String(raw).trim().toUpperCase().replace(/[\s-]+/g, '_');
  if (ACTIONS[key]) return key;
  return null;
}

export function actionCapability(name) {
  const key = normalizeActionName(name);
  if (!key) {
    return { name: String(name || ''), known: false, support: 'unsupported', reason: `"${name}" is not in the action vocabulary.`, suggestion: `Supported actions: ${SUPPORTED_ACTIONS.join(', ')}.` };
  }
  const a = ACTIONS[key];
  return { name: key, known: true, support: a.support, category: a.category, kind: a.kind, reason: a.reason || null, suggestion: a.suggestion || null };
}

export function listActionCapabilities() {
  return ACTION_NAMES.map((n) => ({ name: n, ...(() => { const a = ACTIONS[n]; return { category: a.category, kind: a.kind, support: a.support, reason: a.reason || null, suggestion: a.suggestion || null }; })() }));
}

/** Action definitions grouped by category for the capability report. */
export function actionCatalogue() {
  const out = {};
  for (const n of ACTION_NAMES) {
    const a = ACTIONS[n];
    (out[a.category] = out[a.category] || []).push({ name: n, support: a.support, kind: a.kind, desc: a.desc });
  }
  return out;
}
