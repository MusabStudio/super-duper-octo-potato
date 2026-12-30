// Resolves Story IR cast entries into concrete CharacterBuilder definitions.
// Explicit presets win; otherwise an archetype template is picked and the description is applied as safe overrides.
import { CHARACTER_PRESETS, ARCHETYPE_PRESETS, getPreset } from './registry.js';
import { capabilitiesForCharacter } from './capabilities.js';

const PALETTE_HINTS = [
  [/rust|brown/, '#4a3324'], [/teal|cyan-green/, '#1f4a4f'], [/crimson|blood|red/, '#5a1f24'],
  [/navy|dark blue/, '#1f2c4f'], [/green|moss/, '#2a4034'], [/black|dark/, '#14151b'],
  [/white|ivory|pale/, '#d8d3c4'], [/violet|purple/, '#3c2a52'], [/gold|amber/, '#7a5a2a'],
];
const HAIR_STYLE = [[/spik/, 'spiked'], [/messy|tousled/, 'messy']];
const HAIR_LENGTH = [[/long hair|long-haired|hair falls|flowing hair/, 'long'], [/short hair/, 'short']];
const VOICE_RE = /\bvoice\s*[:=]\s*([a-z]{2}_[a-z]+)\b/i;
const PRESET_RE = /\bpreset\s*[:=]\s*([a-z0-9_-]+)\b/i;

function clone(x) { return JSON.parse(JSON.stringify(x)); }

function applyAppearance(def, appearance = {}) {
  if (!appearance) return;
  if (appearance.skin) def.skin = appearance.skin;
  if (appearance.eyeColor) def.eyes = { ...(def.eyes || {}), color: appearance.eyeColor };
  if (appearance.hairColor) def.hair = { ...(def.hair || {}), color: appearance.hairColor, streak: def.hair?.streak === def.hair?.color || appearance.noStreak ? appearance.hairColor : def.hair?.streak };
  if (appearance.hairStyle) def.hair = { ...(def.hair || {}), style: appearance.hairStyle };
  if (appearance.hairLength) def.hair = { ...(def.hair || {}), length: appearance.hairLength };
  if (appearance.capeColor) def.outfit = { ...(def.outfit || {}), cape: appearance.capeColor };
  if (appearance.scarfColor) def.outfit = { ...(def.outfit || {}), scarf: appearance.scarfColor };
  if (appearance.crownColor) def.outfit = { ...(def.outfit || {}), crown: appearance.crownColor, crownColor: appearance.crownColor };
  if (appearance.beardColor) def.outfit = { ...(def.outfit || {}), beard: appearance.beardColor, beardColor: appearance.beardColor };
  if (appearance.blindfoldColor) def.outfit = { ...(def.outfit || {}), blindfold: appearance.blindfoldColor, blindfoldColor: appearance.blindfoldColor };
  if (appearance.coatColor) def.outfit = { ...(def.outfit || {}), palette: { ...(def.outfit?.palette || {}), coat: appearance.coatColor } };
  if (appearance.scale) def.scale = appearance.scale;
  if (Array.isArray(appearance.accessories)) {
    def.outfit = { ...(def.outfit || {}) };
    if (appearance.accessories.includes('cape')) def.outfit.cape = def.outfit.cape || '#1b1e2a';
    if (appearance.accessories.includes('pauldrons')) def.outfit.pauldrons = true;
    if (appearance.accessories.includes('horns')) def.outfit.hornColor = def.outfit.hornColor || '#2a2f2a';
    if (appearance.accessories.includes('scarf')) def.outfit.scarf = def.outfit.scarf || '#9a4a36';
    if (appearance.accessories.includes('crown')) def.outfit.crown = def.outfit.crown || '#d4a63c';
    if (appearance.accessories.includes('beard')) def.outfit.beard = def.outfit.beard || '#dfe3ea';
    if (appearance.accessories.includes('blindfold')) def.outfit.blindfold = def.outfit.blindfold || '#b9a27a';
  }
}

/** Extracts machine-readable appearance hints from a free-text character description. */
export function appearanceFromDescription(desc = '') {
  const d = String(desc).toLowerCase();
  const a = {};
  const presetM = d.match(PRESET_RE); if (presetM) a.preset = presetM[1];
  const voiceM = d.match(VOICE_RE); if (voiceM) a.voice = voiceM[1];
  for (const [re, col] of PALETTE_HINTS) if (re.test(d) && /coat|wears|dressed|robe|jacket|armor|armour/.test(d)) { a.coatColor = col; break; }
  for (const [re, val] of HAIR_STYLE) if (re.test(d)) { a.hairStyle = val; break; }
  for (const [re, val] of HAIR_LENGTH) if (re.test(d)) { a.hairLength = val; break; }
  if (/white hair|silver hair/.test(d)) a.hairColor = '#d9dde6';
  if (/red hair|auburn hair|ginger hair/.test(d)) a.hairColor = '#7a3a2a';
  if (/black hair|dark hair/.test(d)) a.hairColor = '#15161d';
  if (/blond|golden hair/.test(d)) a.hairColor = '#c9a45c';
  if (/glowing (teal|cyan|blue) eyes/.test(d)) a.eyeColor = '#67ffd6';
  if (/glowing red eyes|red eyes/.test(d)) a.eyeColor = '#ff5a3c';
  if (/green eyes/.test(d)) a.eyeColor = '#6aa88e';
  if (/blue eyes/.test(d)) a.eyeColor = '#5b8fe8';
  if (/amber eyes|golden eyes|yellow eyes/.test(d)) a.eyeColor = '#f0a43a';
  const acc = [];
  if (/cape|cloak/.test(d)) acc.push('cape');
  if (/pauldron|shoulder armor|shoulder armour|plate/.test(d)) acc.push('pauldrons');
  if (/horn|antler/.test(d)) acc.push('horns');
  if (/scarf/.test(d)) acc.push('scarf');
  if (/crown/.test(d)) acc.push('crown');
  if (/beard/.test(d)) acc.push('beard');
  if (/blindfold|blindfolded|blind eyes|bandage.*eyes/.test(d)) acc.push('blindfold');
  if (acc.length) a.accessories = acc;
  if (/giant|gigantic|towering|colossal|huge/.test(d)) a.scale = 1.7;
  else if (/tall/.test(d)) a.scale = 1.12;
  return a;
}

export function resolveArchetype(desc = '', explicit = null) {
  if (explicit) {
    const e = String(explicit).toLowerCase();
    if (ARCHETYPE_PRESETS[e]) return ARCHETYPE_PRESETS[e];
    if (CHARACTER_PRESETS[e]) return e;
  }
  const d = String(desc).toLowerCase();
  const order = ['creature', 'monster', 'giant', 'beast', 'guardian', 'stranger', 'figure', 'warrior', 'fighter', 'knight', 'hero', 'runner', 'traveler', 'boy', 'youth', 'messenger', 'woman', 'girl', 'scholar', 'student', 'detective', 'watcher', 'man', 'wanderer', 'wayfarer', 'king', 'monarch', 'ruler', 'keeper', 'steward', 'gatekeeper', 'warden', 'colossus'];
  for (const k of order) if (new RegExp(`\\b${k}s?\\b`).test(d)) return ARCHETYPE_PRESETS[k] || 'elian';
  return null;
}

/**
 * Resolve one cast entry from Story IR.
 * @returns {{ id, name, presetId, generated, def, voice, personality, defaultExpression, capabilities, diagnostics }}
 */
export function resolveCharacter(entry) {
  const diags = [];
  const id = entry.id;
  const display = entry.name || id;
  let preset = getPreset(entry.preset);
  // A `preset: <id>` written inline in a Markdown cast description is an explicit preset too (not an archetype guess).
  const inlinePreset = entry.preset ? null : appearanceFromDescription(entry.description || '').preset;
  if (!preset && inlinePreset) preset = getPreset(inlinePreset);
  if ((entry.preset || inlinePreset) && !preset) {
    diags.push({ level: 'warning', code: 'CHARACTER_PRESET_NOT_FOUND', message: `Character preset "${entry.preset || inlinePreset}" was not found; generated an editable definition from the description instead.` });
  }
  if (!preset) {
    const pid = resolveArchetype(entry.description || '', entry.archetype);
    if (pid) preset = getPreset(pid);
  }
  if (!preset) {
    // Fully generic generated character -> base human template with offsets from the name hash for variety.
    preset = getPreset('elian');
    diags.push({ level: 'suggestion', code: 'CHARACTER_GENERATED', message: `"${display}" has no archetype match; using the generic human template (editable in the generated cast).` });
  }
  const def = clone(preset.def);
  def.name = id;
  const look = { ...appearanceFromDescription(entry.description || ''), ...(entry.appearance || {}) };
  applyAppearance(def, look);
  const explicitPreset = entry.preset || look.preset;
  const generated = !explicitPreset || String(explicitPreset).toLowerCase() !== preset.id;
  const caps = capabilitiesForCharacter(def, preset);
  return {
    id, name: display, presetId: preset.id, generated, def, scale: def.scale || 1,
    voice: entry.voice || look.voice || preset.voice || 'am_onyx',
    personality: entry.personality || preset.personality || 'calm',
    defaultExpression: entry.defaultExpression || preset.defaultExpression || 'calm',
    capabilities: caps,
    diagnostics: diags,
  };
}

export function resolveCast(cast = []) {
  const resolved = [];
  const diagnostics = [];
  for (const c of cast) {
    const r = resolveCharacter(c);
    resolved.push(r);
    diagnostics.push(...r.diagnostics.map((d) => ({ ...d, character: c.id })));
  }
  // Duplicate ids → keep first, report error.
  const seen = new Set();
  for (const c of resolved) {
    if (seen.has(c.id)) diagnostics.push({ level: 'error', code: 'DUPLICATE_CHARACTER', message: `Duplicate character id "${c.id}" in cast.` });
    seen.add(c.id);
  }
  return { cast: resolved, diagnostics };
}
