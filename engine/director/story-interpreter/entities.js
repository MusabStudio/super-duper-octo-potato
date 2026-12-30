// Entity extraction helpers for the deterministic story interpreter.

export const PRONOUNS = {
  he: 'm', him: 'm', his: 'm', himself: 'm',
  she: 'f', her: 'f', hers: 'f', herself: 'f',
  they: 'n', them: 'n', their: 'n', theirs: 'n', themselves: 'n',
  it: 'n', its: 'n', itself: 'n',
};

export const ARCHETYPE_NOUNS = [
  'creature', 'monster', 'beast', 'guardian', 'entity', 'demon',
  'stranger', 'figure', 'silhouette', 'conductor', 'watcher',
  'keeper', 'steward', 'gatekeeper', 'king', 'monarch', 'ruler', 'warden', 'colossus',
  'wanderer', 'wayfarer',
  'warrior', 'fighter', 'knight', 'hero', 'protagonist', 'swordsman',
  'traveler', 'traveller', 'youth', 'boy', 'runner',
  'messenger', 'woman', 'girl', 'scholar', 'student', 'brother', 'man', 'detective',
];

export function slugify(s) {
  return String(s).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'character';
}

export function normName(s) {
  return String(s).toLowerCase().replace(/^\s*(the|a|an)\s+/, '').replace(/[^a-z0-9' -]/g, '').replace(/\s+/g, ' ').trim();
}

export function stripArticle(s) {
  return String(s).replace(/^\s*(the|a|an)\s+/i, '').trim();
}

export function titleCase(s) {
  return String(s).split(/\s+/).filter(Boolean).map((w) => (w.toLowerCase() === 'the' ? 'The' : w[0].toUpperCase() + w.slice(1).toLowerCase())).join(' ');
}

/** Parses a markdown cast bullet: "- Kael: a young warrior." or "- The Hollow — a giant creature". */
export function parseCastBullet(line) {
  const m = String(line).replace(/^[-*+]\s*/, '').match(/^([^:—–-]{2,48}?)\s*(?::|—|–|\s-\s)\s*(.+)$/);
  if (!m) return null;
  const name = m[1].trim();
  if (!name || /^(setting|location|scene|characters|cast)$/i.test(name)) return null;
  return { name, description: m[2].trim(), id: slugify(name) };
}

export function archetypeFromDescription(desc = '', explicit = null) {
  if (explicit) {
    const e = String(explicit).toLowerCase().trim();
    if (e) return e;
  }
  const d = String(desc).toLowerCase();
  for (const n of ARCHETYPE_NOUNS) {
    if (new RegExp(`\\b${n}s?\\b`).test(d)) return n;
  }
  return null;
}

export function isPropNoun(ref = '') {
  const s = normName(ref);
  return /^(folded )?(letter|card|note|message|book|diary|journal|crate|box|stone|rock|pillar|clock|watch|gate|door|lamp|lantern|table|chair|window|sign|bench|flower|key|ring|sword)$/.test(s);
}

export function propKindFromText(ref = '') {
  const s = normName(ref);
  if (/\b(letter|card|note|message|envelope|paper)\b/.test(s)) return 'letter';
  if (/\b(book|diary|journal)\b/.test(s)) return 'book';
  if (/\b(crate|box)\b/.test(s)) return 'crate';
  if (/\b(pillar)\b/.test(s)) return 'pillar';
  if (/\b(clock|watch)\b/.test(s)) return 'clock';
  if (/\b(gate)\b/.test(s)) return 'gate';
  if (/\b(lamp|lantern)\b/.test(s)) return 'lamp';
  if (/\b(tree)\b/.test(s)) return 'tree';
  if (/\b(rock|stone)\b/.test(s)) return 'rock';
  if (/\b(chair)\b/.test(s)) return 'chair';
  if (/\b(table|desk)\b/.test(s)) return 'table';
  if (/\b(door)\b/.test(s)) return 'door';
  return null;
}

export function isPronoun(ref = '') {
  const w = String(ref).trim().toLowerCase().replace(/[^a-z]/g, '');
  return Object.prototype.hasOwnProperty.call(PRONOUNS, w) ? w : null;
}

export function extractIndefiniteRef(text = '') {
  const m = String(text).trim().match(/^(a|an|the)\s+(.+)$/i);
  if (!m) return null;
  return { article: m[1].toLowerCase(), phrase: m[2].trim(), norm: normName(m[2]) };
}
