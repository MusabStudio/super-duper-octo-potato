// Normalises Story IR environment sketches into concrete environment configurations + diagnostics.
import { ENVIRONMENTS, FEATURE_SET, FEATURE_ALIASES, TIME_PRESETS, PROP_KINDS, findEnvironmentByText } from './registry.js';

export { findEnvironmentByText };

function normFeature(raw) {
  const s = String(raw).toLowerCase().trim().replace(/[\s-]+/g, '_');
  if (FEATURE_SET.has(s)) return s;
  const a = FEATURE_ALIASES[String(raw).toLowerCase().trim()];
  return a || null;
}

export function resolveEnvironment(env = {}, index = 0) {
  const diagnostics = [];
  let type = env.type;
  let guessed = false;
  if (!type || !ENVIRONMENTS[type]) {
    const hit = findEnvironmentByText(env.sourceText || '');
    if (hit) { type = hit.type; guessed = true; }
  }
  if (!type || !ENVIRONMENTS[type]) {
    diagnostics.push({ level: 'error', code: 'UNKNOWN_ENVIRONMENT', message: `Environment "${env.type || env.sourceText || 'unknown'}" is not in the registry. Supported: ${Object.keys(ENVIRONMENTS).join(', ')}. Falling back to city_street for preview only.` });
    type = 'city_street';
    guessed = true;
  }
  const def = ENVIRONMENTS[type];
  const time = TIME_PRESETS[env.time] ? env.time : def.defaultTime;
  if (env.time && !TIME_PRESETS[env.time]) diagnostics.push({ level: 'warning', code: 'UNKNOWN_TIME', message: `Time "${env.time}" not recognised; using "${def.defaultTime}".` });
  const features = [];
  const seen = new Set();
  const addF = (f) => { if (f && !seen.has(f)) { seen.add(f); features.push(f); } };
  for (const f of def.defaultFeatures) addF(f);
  for (const raw of env.features || []) {
    const f = normFeature(raw);
    if (f) addF(f); else diagnostics.push({ level: 'warning', code: 'UNKNOWN_FEATURE', message: `Environment feature "${raw}" is not supported by the procedural builders; ignored.` });
  }
  const atmosphere = [];
  for (const raw of [...(env.atmosphere || []), ...features.filter((f) => ['fog', 'dust', 'mist', 'rain', 'fireflies'].includes(f))]) {
    if (['fog', 'dust', 'mist', 'rain', 'fireflies'].includes(raw) && !atmosphere.includes(raw)) atmosphere.push(raw);
  }
  const lighting = {
    mood: env.lighting?.mood || env.mood || def.defaultMood,
    primaryColor: env.lighting?.primaryColor || env.primaryColor || def.primaryColor,
    ...env.lighting,
  };
  if (env.lighting?.primaryColor && !env.lighting?.primaryColor) lighting.primaryColor = env.primaryColor || def.primaryColor;
  if (!lighting.primaryColor) lighting.primaryColor = def.primaryColor;
  // Props attached to anchors (layout metadata; geometry is built by the environment builder / prop generators).
  const props = (env.props || []).map((p, i) => {
    const kind = PROP_KINDS.includes(p.kind) ? p.kind : null;
    if (!kind) diagnostics.push({ level: 'warning', code: 'UNKNOWN_PROP', message: `Prop kind "${p.kind}" has no procedural generator; ignored.` });
    return { id: p.id || `${p.kind}_${i}`, kind: p.kind, anchor: p.anchor || null, at: p.at || null };
  }).filter((p) => PROP_KINDS.includes(p.kind));

  return {
    id: env.id || `env_${index + 1}`,
    type, label: def.label, time, features, atmosphere, lighting,
    anchors: JSON.parse(JSON.stringify(def.anchors)),
    stage: JSON.parse(JSON.stringify(def.stage)),
    camera: JSON.parse(JSON.stringify(def.camera)),
    envIntent: def.envIntent,
    props, guessed, diagnostics,
  };
}
