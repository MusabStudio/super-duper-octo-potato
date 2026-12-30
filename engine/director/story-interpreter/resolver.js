// Resolves raw interpreter events: pronouns, aliases, implicit characters, targets, environment sketch.
import { slugify, normName, stripArticle, titleCase, extractIndefiniteRef, PRONOUNS, isPronoun, ARCHETYPE_NOUNS, propKindFromText, isPropNoun } from './entities.js';
import { findEnvironmentByText, FEATURE_SET, FEATURE_ALIASES, ENVIRONMENTS } from '../environments/registry.js';

const CREATURE_ARCH = new Set(['creature', 'monster', 'beast', 'guardian', 'entity', 'demon']);

export function environmentSketchFromText(text = '') {
  const src = String(text).trim();
  const hit = findEnvironmentByText(src);
  const t = src.toLowerCase();
  let time = null;
  if (/\bnight|midnight|nighttime|after dark\b/.test(t)) time = 'night';
  else if (/\bevening|dusk|sunset|twilight\b/.test(t)) time = 'dusk';
  else if (/\bday|daytime|morning|noon|afternoon|sunrise|dawn\b/.test(t)) time = 'day';
  const features = new Set();
  for (const f of FEATURE_SET) {
    const phrase = f.replace(/_/g, ' ');
    if (new RegExp(`\\b${phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}s?\\b`).test(t)) features.add(f);
  }
  for (const [alias, f] of Object.entries(FEATURE_ALIASES)) {
    if (new RegExp(`\\b${alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}s?\\b`).test(t)) features.add(f);
  }
  // atmosphere words are features too
  for (const w of ['fog', 'mist', 'dust', 'rain', 'fireflies']) {
    if (new RegExp(`\\b${w}\\b`).test(t)) { features.add(w); }
  }
  const atmosphere = [];
  for (const w of ['fog', 'mist', 'dust', 'rain', 'fireflies']) if (features.has(w)) atmosphere.push(w);
  let primaryColor = null;
  if (/\b(faint |soft |pale )?blue light\b|\bblue glow\b|\bmoonlight\b/.test(t)) primaryColor = '#6f9cff';
  if (/\bwarm light\b|\bgolden light\b|\bamber light\b|\bevening light\b|\blamp light\b/.test(t)) primaryColor = '#ffb070';
  if (/\bred light\b|\bcrimson glow\b|\bblood red\b/.test(t)) primaryColor = '#ff5a4a';
  if (/\bgreen light\b|\bemerald glow\b/.test(t)) primaryColor = '#62e0a0';
  let mood = null;
  const moods = [['mysterious', 'mysterious'], ['suspenseful', 'suspenseful'], ['tense', 'tense'], ['eerie', 'eerie'], ['ominous', 'ominous'], ['noir', 'noir'], ['romantic', 'intimate'], ['melancholic', 'melancholic'], ['melancholy', 'melancholic'], ['sad', 'melancholic'], ['warm', 'intimate'], ['intimate', 'intimate'], ['calm', 'calm']];
  for (const [w, m] of moods) if (new RegExp(`\\b${w}\\b`).test(t)) { mood = m; break; }
  const props = [];
  const propKinds = [['letter', 'letter'], ['folded letter', 'letter'], ['card', 'letter'], ['note', 'letter'], ['message', 'letter'], ['book', 'book'], ['diary', 'book'], ['crate', 'crate'], ['clock', 'clock']];
  for (const [w, kind] of propKinds) {
    if (new RegExp(`\\b${w}s?\\b`).test(t) && !props.some((p) => p.kind === kind)) props.push({ id: kind, kind, anchor: kind === 'letter' || kind === 'book' ? 'table' : null });
  }
  return {
    type: hit ? hit.type : null,
    time, features: [...features], atmosphere, lighting: { mood, primaryColor }, props, sourceText: src,
  };
}

function addAlias(map, alias, id) {
  if (!alias) return;
  const k = normName(alias);
  if (!k) return;
  if (!map.has(k)) map.set(k, new Set());
  map.get(k).add(id);
}

export function resolveStoryDraft(draft) {
  const notes = [];
  const ambiguities = [];
  const unknown = [];
  const characters = [];
  const aliases = new Map();
  const charById = new Map();
  let lastActorId = null;

  function registerCharacter(c) {
    if (charById.has(c.id)) return charById.get(c.id);
    characters.push(c); charById.set(c.id, c);
    addAlias(aliases, c.name, c.id);
    addAlias(aliases, c.id, c.id);
    addAlias(aliases, stripArticle(c.name), c.id);
    if (c.description) {
      const d = c.description.toLowerCase();
      for (const n of ARCHETYPE_NOUNS) {
        if (new RegExp(`\\b${n}s?\\b`).test(d)) addAlias(aliases, n, c.id);
      }
    }
    return c;
  }

  for (const c of draft.characters || []) {
    registerCharacter({
      id: c.id || slugify(c.name), name: titleCase(c.name), description: c.description || '', archetype: c.archetype || null,
      preset: c.preset || null, voice: c.voice || null, defaultExpression: c.defaultExpression || null,
      personality: c.personality || null, appearance: c.appearance || {}, implicit: false,
    });
  }

  function uniqueAlias(key) {
    const ids = aliases.get(normName(key));
    if (!ids || !ids.size) return null;
    if (ids.size > 1) return { ambiguous: [...ids] };
    return { id: [...ids][0] };
  }

  function matchByHeadNoun(ref) {
    const words = normName(ref).split(/\s+/).filter(Boolean);
    for (let i = words.length - 1; i >= 0; i--) {
      const hit = uniqueAlias(words[i]);
      if (hit && hit.id) return hit;
      if (hit && hit.ambiguous) return hit;
    }
    return null;
  }

  /** Resolves a character reference. If allowCreate and the ref is a new actor NP, creates an implicit cast member. */
  function resolveActorRef(ref, { allowCreate = true, sourceText = '', forDialogue = false } = {}) {
    const raw = String(ref || '').trim().replace(/[.,;!?]+$/g, '');
    if (!raw) return { error: 'EMPTY_ACTOR_REF' };
    const pron = isPronoun(raw);
    if (pron) {
      if (!lastActorId) {
        ambiguities.push({ ref: raw, reason: 'Pronoun used before any character was mentioned.', sourceText });
        return { error: 'AMBIGUOUS_PRONOUN' };
      }
      return { id: lastActorId, resolvedBy: 'pronoun' };
    }
    // exact alias
    let hit = uniqueAlias(raw);
    if (hit && hit.id) return { id: hit.id, resolvedBy: 'alias' };
    if (hit && hit.ambiguous) {
      ambiguities.push({ ref: raw, candidates: hit.ambiguous, reason: 'Reference matches multiple characters.', sourceText });
      return { error: 'AMBIGUOUS_CHARACTER_REF', candidates: hit.ambiguous };
    }
    // head noun ("the mysterious figure" -> figure)
    hit = matchByHeadNoun(raw);
    if (hit && hit.id) return { id: hit.id, resolvedBy: 'archetype-noun' };
    if (hit && hit.ambiguous) {
      ambiguities.push({ ref: raw, candidates: hit.ambiguous, reason: 'Descriptive reference matches multiple characters.', sourceText });
      return { error: 'AMBIGUOUS_CHARACTER_REF', candidates: hit.ambiguous };
    }
    if (!allowCreate) return { error: 'UNKNOWN_CHARACTER_REF' };
    // create implicit character from NP
    const ind = extractIndefiniteRef(raw);
    const phrase = ind ? ind.phrase : raw;
    let name = titleCase(phrase);
    if (ind && ind.article === 'the') name = 'The ' + titleCase(phrase);
    const extra = (() => { const a = appearanceFromText(raw + ' ' + sourceText); return a; })();
    const c = registerCharacter({
      id: slugify(name), name, description: (ind && ind.article === 'a' ? 'a ' : '') + phrase, archetype: null,
      preset: null, voice: null, defaultExpression: null, personality: null, appearance: {}, implicit: true,
    });
    notes.push({ level: 'info', code: 'IMPLICIT_CHARACTER', message: `"${raw}" introduced a new character "${c.name}" (generated from description).` });
    return { id: c.id, resolvedBy: 'implicit-created' };
  }

  function appearanceFromText(text) {
    // Deferred to characters/resolver at resolution time; keep raw text as description.
    return {};
  }

  function resolveTargetRef(ref, sourceText = '') {
    const raw = String(ref || '').trim().replace(/[.,;!?]+$/g, '');
    if (!raw) return { targetType: 'none', targetRef: null };
    const low = normName(raw);
    if (/^(around|back|behind|forward|ahead|inside|outside|away)$/.test(low)) return { targetType: 'direction', targetRef: low };
    const hit = uniqueAlias(raw) || matchByHeadNoun(raw);
    if (hit && hit.id) return { targetType: 'character', targetId: hit.id, targetRef: raw };
    const propKind = propKindFromText(raw);
    if (propKind || isPropNoun(raw)) {
      // handle "the letter on the table" -> prop + anchor hint
      const am = raw.match(/\b(?:on|beside|near|by)\s+(?:the\s+)?([a-z ]+)$/i);
      return { targetType: 'prop', propKind: propKind || 'letter', targetRef: raw, anchorHint: am ? am[1].trim() : null };
    }
    return { targetType: 'anchor', targetRef: raw };
  }

  const scenes = [];
  const environments = [];
  const allProps = [];
  const draftScenes = draft.scenes && draft.scenes.length ? draft.scenes : [{ settingText: draft.settingText || '', items: draft.items || [] }];

  draftScenes.forEach((sc, si) => {
    const envId = `env_${si + 1}`;
    const sketch = environmentSketchFromText(sc.settingText || '');
    if (sketch.type && !sketch.time) sketch.time = null; // resolver picks default
    const env = { id: envId, ...sketch };
    environments.push(env);
    for (const p of sketch.props) if (!allProps.some((x) => x.kind === p.kind)) allProps.push({ ...p, ownerEnv: envId });
    const events = [];
    let order = 0;
    const push = (ev) => { ev.id = `ev_${si + 1}_${String(++order).padStart(3, '0')}`; ev.order = order; events.push(ev); };
    const sceneCharacters = new Set();

    for (const item of sc.items || []) {
      if (item.kind === 'dialogue') {
        const res = resolveActorRef(item.speakerRef, { allowCreate: true, sourceText: item.sourceText, forDialogue: true });
        if (res.error) { unknown.push({ type: 'dialogue', ref: item.speakerRef, reason: res.error, sourceText: item.sourceText }); continue; }
        if (res.id) lastActorId = res.id;
        sceneCharacters.add(res.id);
        push({ type: 'dialogue', actorId: res.id, speakerRef: item.speakerRef, text: item.text, sourceText: item.sourceText });
        continue;
      }
      for (const raw of item.events || []) {
        if (raw.type === 'ignore') continue;
        if (raw.type === 'sceneEnd') { push({ type: 'sceneEnd', sourceText: raw.sourceText }); continue; }
        if (raw.type === 'unknown') {
          unknown.push({ type: 'action', rawClause: raw.rawClause, sourceText: raw.sourceText });
          push({ type: 'unknown', rawClause: raw.rawClause, actorHint: raw.actorHint || null, sourceText: raw.sourceText });
          continue;
        }
        if (raw.type === 'voiceover') {
          push({ type: 'voiceover', text: raw.text, speakerRef: 'Narrator', sourceText: raw.sourceText || raw.text });
          continue;
        }
        if (raw.type === 'action') {
          const res = resolveActorRef(raw.actorRef, { allowCreate: true, sourceText: raw.sourceText });
          if (res.error) { unknown.push({ type: 'action', ref: raw.actorRef, reason: res.error, sourceText: raw.sourceText }); continue; }
          lastActorId = res.id; sceneCharacters.add(res.id);
          const target = resolveTargetRef(raw.targetRef, raw.sourceText);
          if (target.targetType === 'character') sceneCharacters.add(target.targetId);
          push({ type: 'action', actorId: res.id, action: raw.action, targetRef: target.targetRef, targetType: target.targetType, targetId: target.targetId || null, targetProp: target.propKind || null, anchorHint: target.anchorHint || null, modifiers: raw.modifiers || {}, sourceText: raw.sourceText });
        } else if (raw.type === 'emotion') {
          const res = resolveActorRef(raw.actorRef, { allowCreate: false, sourceText: raw.sourceText });
          let actorId = res.id;
          if (!actorId && res.error === 'AMBIGUOUS_PRONOUN' && lastActorId) { actorId = lastActorId; ambiguities.pop(); }
          if (!actorId) { unknown.push({ type: 'emotion', ref: raw.actorRef, reason: res.error || 'UNKNOWN_CHARACTER_REF', sourceText: raw.sourceText }); continue; }
          lastActorId = actorId; sceneCharacters.add(actorId);
          push({ type: 'emotion', actorId, expression: raw.emotion, word: raw.word, intensity: raw.intensity, modifiers: raw.modifiers || {}, sourceText: raw.sourceText });
        } else if (raw.type === 'sound') {
          let listenerId = null;
          if (raw.actorRef) {
            const res = resolveActorRef(raw.actorRef, { allowCreate: false, sourceText: raw.sourceText });
            if (res.id) { listenerId = res.id; lastActorId = res.id; sceneCharacters.add(res.id); }
          } else if (raw.listenerPronoun) {
            const res = resolveActorRef(raw.listenerPronoun, { allowCreate: false, sourceText: raw.sourceText });
            if (res.id) listenerId = res.id;
          }
          if (!listenerId && lastActorId && raw.listenerPronoun) listenerId = lastActorId;
          push({ type: 'sound', soundKind: raw.soundKind, listenerId, origin: raw.origin || null, modifiers: raw.modifiers || {}, sourceText: raw.sourceText });
        } else if (raw.type === 'camera') {
          const subject = raw.subjectRef ? resolveActorRef(raw.subjectRef, { allowCreate: false, sourceText: raw.sourceText }) : null;
          let subjectType = 'none', subjectId = null, propKind = null, anchorRef = raw.anchorRef || null;
          if (subject && subject.id) { subjectType = 'character'; subjectId = subject.id; }
          else {
            const pk = propKindFromText(raw.subjectRef || '') || (isPropNoun(raw.subjectRef || '') ? 'letter' : null);
            if (pk) { subjectType = 'prop'; propKind = pk; }
            else {
              const hit = matchByHeadNoun(raw.subjectRef || '');
              if (hit && hit.id) { subjectType = 'character'; subjectId = hit.id; }
              else { subjectType = 'target'; anchorRef = raw.subjectRef || raw.anchorRef || null; }
            }
          }
          if (subjectId) sceneCharacters.add(subjectId);
          push({ type: 'camera', directive: raw.directive, subjectType, subjectId, propKind, anchorRef, subjectRef: raw.subjectRef, modifiers: raw.modifiers || {}, sourceText: raw.sourceText });
        } else if (raw.type === 'presence') {
          const res = resolveActorRef(raw.actorRef, { allowCreate: true, sourceText: raw.sourceText });
          if (res.error) { unknown.push({ type: 'presence', ref: raw.actorRef, reason: res.error, sourceText: raw.sourceText }); continue; }
          lastActorId = res.id; sceneCharacters.add(res.id);
          push({ type: 'presence', actorId: res.id, targetRef: raw.targetRef ? String(raw.targetRef).replace(/[.,;!?]+$/g, '') : null, at: !!raw.at, anchorOnly: !!raw.anchorOnly, hidden: !!raw.hidden, sourceText: raw.sourceText });
        } else if (raw.type === 'prop') {
          if (!allProps.some((x) => x.kind === raw.propKind)) allProps.push({ id: raw.propKind, kind: raw.propKind, anchor: raw.targetRef || 'table', ownerEnv: envId });
          push({ type: 'prop', propKind: raw.propKind, targetRef: raw.targetRef || null, label: raw.label, sourceText: raw.sourceText });
        }
      }
    }
    // If a syntax item was skipped by unknown actions, keep an unknown event so the timeline shows a hole diagnostic.
    const scene = {
      id: `scene_${si + 1}`, title: sc.title || draft.title || `Scene ${si + 1}`,
      environmentId: envId, characters: [...sceneCharacters], events,
      dialogue: events.filter((e) => e.type === 'dialogue').map((e) => e.id),
      cameraRequirements: events.filter((e) => e.type === 'camera').map((e) => e.id),
      lighting: sketch.lighting,
      transitions: { in: { type: 'fade', duration: 0.5 }, out: { type: 'fade', duration: 0.8 } },
      source: { settingText: sc.settingText || '' },
    };
    scenes.push(scene);
  });

  // Drop characters that were never used? Keep declared cast (even if only for dialogue/spare). Implicit unused ones stay too.
  const cast = characters.map((c) => ({ ...c }));
  return {
    cast, environments, props: allProps, scenes,
    diagnostics: { notes, ambiguities, unknown },
  };
}
