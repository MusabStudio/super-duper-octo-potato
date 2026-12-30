// Character capability registry — independent of appearance. Anything built by CharacterBuilder shares
// the same 30-bone rig, analytic clip library and face controller, so it inherits these capabilities.
export const RIG_CAPABILITIES = [
  'idle', 'walk', 'run', 'watch', 'lookup', 'alert',
  'rootMovement', 'orientation', 'look', 'expression', 'blink', 'gaze', 'lipsync', 'secondaryMotion', 'eyeGlow',
  'groundPlacement', 'positionTarget', 'facingTarget',
];

// Deliberately NOT advertised by the current rig (no hand IK, no finger bones, no object interaction solver).
export const MISSING_RIG_CAPABILITIES = ['handTarget', 'objectInteraction', 'fingerBones', 'skinnedMesh', 'footIK'];

export function capabilitiesForCharacter(def, presetMeta = {}) {
  const caps = new Set([...RIG_CAPABILITIES, ...(presetMeta.capabilities || [])]);
  return [...caps];
}

export function effectiveEngineCapabilities(castCaps = []) {
  const caps = new Set(castCaps);
  // A scene only has a capability if at least one cast member provides it, plus these engine-wide ones.
  for (const c of ['camera', 'environment', 'prop', 'sound', 'fx', 'staging', 'animationBlending', 'clipSelection']) caps.add(c);
  return caps;
}
