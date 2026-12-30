// Character registry for Project Zero 4.0. Wraps the anime character presets (single source of truth).
import { PRESET_DEFS } from '../../anime/character/presets/characters.js';
import { capabilitiesForCharacter } from './capabilities.js';

const META = {
  veyr: { label: 'Veyr', voice: 'am_onyx', personality: 'calm', defaultExpression: 'calm', archetypes: ['watcher', 'detective'], gender: 'm' },
  kira: { label: 'Kira', voice: 'af_nicole', personality: 'warm', defaultExpression: 'calm', archetypes: ['messenger', 'woman', 'scholar'], gender: 'f' },
  kael: { label: 'Kael', voice: 'am_fenrir', personality: 'brave', defaultExpression: 'serious', archetypes: ['warrior', 'fighter', 'hero', 'protagonist'], gender: 'm' },
  elian: { label: 'Elian', voice: 'am_michael', personality: 'reserved', defaultExpression: 'serious', archetypes: ['scholar', 'brother', 'man', 'student'], gender: 'm' },
  ren: { label: 'Ren', voice: 'am_puck', personality: 'anxious', defaultExpression: 'alert', archetypes: ['traveler', 'youth', 'boy', 'protagonist', 'runner'], gender: 'm' },
  traveler: { label: 'Tarin the Wanderer', voice: 'am_puck', personality: 'curious', defaultExpression: 'serious', archetypes: ['wanderer', 'traveler', 'traveller'], gender: 'm' },
  king: { label: 'The Blind King', voice: 'am_adam', personality: 'solemn', defaultExpression: 'serious', archetypes: ['king', 'monarch', 'ruler', 'elder'], gender: 'm' },
  keeper: { label: 'The Keeper', voice: 'am_onyx', personality: 'guarded', defaultExpression: 'serious', archetypes: ['keeper', 'steward', 'gatekeeper'], gender: 'm' },
  stranger: { label: 'The Stranger', voice: 'am_onyx', personality: 'menacing', defaultExpression: 'serious', archetypes: ['stranger', 'figure', 'man'], gender: 'm' },
  creature: { label: 'The Creature', voice: 'am_onyx', personality: 'ancient', defaultExpression: 'serious', archetypes: ['creature', 'monster', 'beast', 'guardian', 'entity'], gender: 'n' },
  warden: { label: 'The Sun Warden', voice: 'am_fenrir', personality: 'ancient', defaultExpression: 'serious', archetypes: ['warden', 'colossus', 'guardian', 'creature'], gender: 'n' },
};

/** Definitions keyed by preset id. Runtime clones these before applying overrides. */
export const CHARACTER_PRESETS = Object.fromEntries(
  Object.entries(PRESET_DEFS).map(([id, def]) => {
    const meta = META[id] || {};
    return [id, {
      id, ...meta, label: meta.label || def.name || id, def,
      capabilities: capabilitiesForCharacter(def, meta),
    }];
  })
);

export function getPreset(id) {
  if (!id) return null;
  return CHARACTER_PRESETS[String(id).toLowerCase()] || null;
}

export function listPresets() {
  return Object.values(CHARACTER_PRESETS).map((p) => ({ id: p.id, label: p.label, archetypes: p.archetypes || [], voice: p.voice }));
}

/** Aliases used by the interpreter/resolver to map a description archetype to a preset. */
export const ARCHETYPE_PRESETS = {
  warrior: 'kael', fighter: 'kael', hero: 'kael', protagonist: 'kael', knight: 'kael', swordsman: 'kael',
  creature: 'creature', monster: 'creature', beast: 'creature', guardian: 'creature', entity: 'creature', demon: 'creature',
  stranger: 'stranger', figure: 'stranger', silhouette: 'stranger', conductor: 'stranger', watcher: 'stranger',
  keeper: 'keeper', steward: 'keeper', gatekeeper: 'keeper',
  king: 'king', monarch: 'king', ruler: 'king', elder: 'king',
  warden: 'warden', colossus: 'warden',
  wanderer: 'traveler', wayfarer: 'traveler',
  messenger: 'kira', woman: 'kira', girl: 'kira', scholar: 'elian', student: 'elian', brother: 'elian',
  traveler: 'ren', youth: 'ren', boy: 'ren', runner: 'ren', detective: 'veyr', man: 'elian',
};
