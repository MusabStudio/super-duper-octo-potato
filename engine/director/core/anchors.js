// Anchor/role resolution helpers shared by the planner, choreographer and camera director.
// Everything works on the environment metadata from environments/registry.js (pure data).
import { norm2 } from './math.js';

// Logical role aliases → ordered list of candidate anchor keys. First key that exists in the environment wins.
export const ANCHOR_ALIASES = [
  ['far end of the platform', ['far']], ['far end of the hall', ['far']], ['far end', ['far']], ['end of the platform', ['far']],
  ['end of the hall', ['far']], ['end of the room', ['far']], ['back of the hall', ['far']], ['back of the room', ['far']],
  ['shadows', ['far']], ['darkness', ['far']], ['dark end', ['far']],
  ['railway tracks', ['rail']], ['train tracks', ['rail']], ['tracks', ['rail']], ['railway', ['rail']], ['rails', ['rail']], ['train line', ['rail']], ['train', ['rail']],
  ['platform', ['slot0', 'platform']], ['room', ['inside', 'slot0']], ['temple', ['inside', 'slot0']], ['hall', ['slot0', 'inside']],
  ['station', ['inside', 'slot0']], ['chamber', ['inside', 'slot0']], ['clearing', ['inside', 'slot0']], ['street', ['inside', 'slot0']],
  ['inside', ['inside', 'slot0']], ['entrance', ['entrance', 'door']], ['doorway', ['entrance', 'door']], ['gateway', ['entrance', 'door']],
  ['front door', ['door', 'entrance']], ['door', ['door', 'entrance']], ['window', ['window']], ['table', ['table']], ['desk', ['table']],
  ['letter', ['letter', 'table']], ['card', ['letter', 'table']], ['note', ['letter', 'table']], ['altar', ['altar']], ['chair', ['chair', 'table']],
  ['sign', ['sign']], ['bench', ['bench']], ['outside', ['spawn', 'entrance']], ['exit', ['spawn']], ['behind', ['spawn']],
  ['center', ['center']], ['middle', ['center', 'slot0']], ['ahead', ['inside', 'slot0']], ['forward', ['inside', 'slot0']],
];
const CONTAINER_KEYS = new Set(['slot0', 'slot1', 'inside', 'far', 'center']);

export function normRef(ref) {
  return String(ref || '').toLowerCase().replace(/[.,;:!?'"“”()]/g, ' ').replace(/\s+/g, ' ').replace(/^\s*(the|a|an)\s+/, '').trim();
}

/**
 * Resolves a free-text place reference to an environment anchor key.
 * @returns {string|null} anchor key
 */
export function resolveAnchor(ref, env, { approach = false, allowRoles = true } = {}) {
  if (!ref) return null;
  const anchors = env?.anchors || {};
  const t = normRef(ref);
  if (!t) return null;
  let key = null;
  if (anchors[t]) key = t;
  if (!key) {
    // longest anchor key mentioned as a whole word
    const keys = Object.keys(anchors).sort((a, b) => b.length - a.length);
    for (const k of keys) {
      const phrase = k.replace(/_/g, ' ');
      if (new RegExp(`\\b${phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(t)) { key = k; break; }
    }
  }
  if (!key && allowRoles) {
    for (const [alias, targets] of ANCHOR_ALIASES) {
      if (t === alias || new RegExp(`\\b${alias}\\b`).test(t)) {
        for (const tk of targets) if (anchors[tk]) { key = tk; break; }
        if (key) break;
      }
    }
  }
  if (!key) return null;
  if (approach && CONTAINER_KEYS.has(key)) {
    if (anchors.approach) return 'approach';
    if (anchors.entrance) return 'entrance';
  }
  return key;
}

/** Standing spot for an anchor (wall-ish anchors push the character slightly toward the stage). */
export function standAt(anchorKey, env) {
  const a = env?.anchors?.[anchorKey] || { x: 0, z: 0 };
  const p = { x: a.x, z: a.z, y: a.y };
  switch (anchorKey) {
    case 'window': p.z += 0.55; p.x -= 0.2; break;
    case 'door': p.x -= 0.6; p.z += 0.1; break;
    case 'table': p.x += 0.72; p.z += 0.42; break;
    case 'chair': p.z += 0.05; break;
    case 'altar': p.z += 1.05; break;
    case 'throne': p.z += 0.62; break;
    case 'rail': p.x += 1.05; break;
    case 'sign': p.x -= 0.6; break;
    case 'bench': p.z += 0.4; break;
    default: break;
  }
  return p;
}

/** Unit XZ direction pointing from the stage toward the main (establishing) camera. */
export function stageFront(env) {
  const est = env?.camera?.establish;
  if (est?.posTo && est?.lookTo) return norm2(est.posTo[0] - est.lookTo[0], est.posTo[2] - est.lookTo[2]);
  return { x: 0, z: 1 };
}

/** Stage centre point on XZ (where the establishing camera looks). */
export function stageCenter(env) {
  if (env?.anchors?.center) return { x: env.anchors.center.x, z: env.anchors.center.z };
  const est = env?.camera?.establish;
  if (est?.lookTo) return { x: est.lookTo[0], z: est.lookTo[2] };
  return { x: 0, z: 0 };
}

/** Environment tag for debug/report labelling. */
export function envTypeOf(env) { return env?.type || 'unknown'; }
