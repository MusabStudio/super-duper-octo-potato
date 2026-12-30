// Story input front-end. Accepts plain text, markdown story documents, structured JSON scripts and
// existing episode-style JSON. Produces a validated Story IR (via story-ir/validator).
import { parseCastBullet, normName, titleCase, slugify } from './entities.js';
import { parseDialogueLine } from './dialogue.js';
import { parseNarrationSentence, splitSentences } from './actions.js';
import { resolveStoryDraft, environmentSketchFromText } from './resolver.js';
import { validateStoryIR } from '../story-ir/validator.js';

function parseMarkdownDocument(text) {
  const raw = String(text || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const lines = raw.split('\n');
  const draft = { title: '', characters: [], scenes: [] };
  let scene = { title: '', settingText: '', items: [] };
  let inCast = false;
  let castBuffer = [];
  let knownNames = new Set();
  const flushCast = () => {
    for (const c of castBuffer) {
      if (!draft.characters.some((x) => x.id === c.id)) draft.characters.push(c);
      for (const n of [c.name, c.id, c.name.replace(/^the\s+/i, '')]) knownNames.add(normName(n));
    }
    castBuffer = [];
  };
  const finishScene = () => {
    if (scene.items.length || scene.settingText) {
      if (scene.title) scene.title = titleCase(scene.title);
      draft.scenes.push(scene);
    }
    scene = { title: '', settingText: '', items: [] };
  };
  const isKnownName = (name) => {
    const n = normName(name);
    if (knownNames.has(n)) return true;
    return draft.characters.some((c) => normName(c.name) === n);
  };

  for (let i = 0; i < lines.length; i++) {
    let line = lines[i].replace(/\s+$/, '');
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (/^---+$/.test(trimmed)) { flushCast(); inCast = false; continue; }
    if (/^#\s+/.test(trimmed) && !/^##/.test(trimmed)) {
      const t = trimmed.replace(/^#\s+/, '').trim();
      if (!draft.title) draft.title = t; else { finishScene(); scene.title = t; }
      inCast = false; continue;
    }
    if (/^#{2,3}\s+/.test(trimmed)) {
      flushCast(); finishScene(); scene.title = trimmed.replace(/^#{2,3}\s+/, '').trim(); inCast = false; continue;
    }
    if (/^(characters|cast)\s*:\s*$/i.test(trimmed)) { flushCast(); inCast = true; continue; }
    if (inCast) {
      const c = parseCastBullet(trimmed);
      if (c) { castBuffer.push(c); knownNames.add(normName(c.name)); for (const x of c.description.split(/\W+/)) { /* nouns resolved later */ } continue; }
      // Any non-bullet line ends the cast block.
      flushCast(); inCast = false;
    }
    const settingM = trimmed.match(/^(?:setting|location|environment)\s*:\s*(.+)$/i);
    if (settingM) {
      if (scene.items.length || scene.settingText) finishScene();
      scene.settingText = scene.settingText ? `${scene.settingText} ${settingM[1]}` : settingM[1];
      continue;
    }
    const content = trimmed.replace(/^[-*+]\s+/, '');
    // Dialogue (speaker-labelled or quoted speech).
    let dl = parseDialogueLine(content, (name) => isKnownName(name) || /^[A-Z][\w .'-]{1,30}$/.test(name));
    if (dl) {
      // A narrator / voice-over line is narration with spoken text, not a character in the cast.
      if (/^(?:narrator|narrator'?s voice|voice[\s-]?over)$/i.test(dl.speakerRef.trim())) {
        scene.items.push({ kind: 'narration', events: [{ type: 'voiceover', text: dl.text, sourceText: content }], sourceText: content });
        continue;
      }
      // A known-name check is preferred for unquoted lines; quoted lines are always dialogue.
      if (/["“]/.test(content) || isKnownName(dl.speakerRef)) {
        scene.items.push({ kind: 'dialogue', speakerRef: dl.speakerRef, text: dl.text, sourceText: content });
        continue;
      }
    }
    for (const sentence of splitSentences(content)) {
      const events = parseNarrationSentence(sentence);
      scene.items.push({ kind: 'narration', events, sourceText: sentence });
    }
  }
  flushCast();
  finishScene();
  flushCast();
  // Resolve aliases from descriptions for known names as well.
  return draft;
}

/** Structured JSON story script: { title, setting, characters, beats|lines, environment, music } */
function parseStructuredScript(json) {
  if (json.story && typeof json.story === 'string') {
    const d = parseMarkdownDocument(json.story);
    if (json.title) d.title = json.title;
    for (const c of json.characters || []) {
      const id = c.id || slugify(c.name || c.id);
      if (!d.characters.some((x) => x.id === id)) d.characters.push({ id, name: c.name || titleCase(id), description: c.description || '', preset: c.preset || null, voice: c.voice || null, archetype: c.archetype || null, appearance: c.appearance || {} });
    }
    if (json.music) d.music = json.music;
    if (json.tag) d.tag = json.tag;
    return d;
  }
  const draft = { title: json.title || '', characters: [], scenes: [{ title: json.title || '', settingText: '', items: [] }], music: json.music, tag: json.tag };
  const addChar = (c) => {
    const name = c.name || titleCase(c.id || 'character');
    const id = c.id || slugify(name);
    const existing = draft.characters.find((x) => x.id === id);
    if (existing) {
      // Declared cast entries may be parsed after implicit mentions in lines — fill in the real metadata.
      if (c.description || c.role) existing.description = c.description || c.role;
      if (c.preset || c.characterPreset) existing.preset = c.preset || c.characterPreset;
      if (c.voice) existing.voice = c.voice;
      if (c.archetype) existing.archetype = c.archetype;
      if (c.appearance && Object.keys(c.appearance).length) existing.appearance = c.appearance;
      if (c.defaultExpression) existing.defaultExpression = c.defaultExpression;
      if (c.personality) existing.personality = c.personality;
    } else draft.characters.push({ id, name, description: c.description || c.role || '', preset: c.preset || c.characterPreset || null, voice: c.voice || null, archetype: c.archetype || null, appearance: c.appearance || {}, defaultExpression: c.defaultExpression || null, personality: c.personality || null });
  };
  if (json.environment) {
    if (typeof json.environment === 'string') draft.scenes[0].settingText = json.environment;
    else {
      const e = json.environment;
      const feats = [...(e.features || []), ...(e.atmosphere || [])].join(', ');
      draft.scenes[0].settingText = `${e.type || ''} at ${e.time || ''}${feats ? '. ' + feats : ''}${e.lighting?.mood ? '. mood: ' + e.lighting.mood : ''}`;
      draft.environmentOverride = e;
    }
  } else if (json.setting) draft.scenes[0].settingText = typeof json.setting === 'string' ? json.setting : '';
  const items = draft.scenes[0].items;
  if (Array.isArray(json.lines)) {
    for (const l of json.lines) {
      if (typeof l === 'string') {
        const dl = parseDialogueLine(l, () => false);
        if (dl) items.push({ kind: 'dialogue', speakerRef: dl.speakerRef, text: dl.text, sourceText: l });
        else for (const s of splitSentences(l)) items.push({ kind: 'narration', events: parseNarrationSentence(s), sourceText: s });
      } else if (l && typeof l === 'object') {
        if (l.text && l.who) {
          const name = l.who === 'narrator' ? 'Narrator' : (draft.characters.find((c) => c.id === l.who)?.name || l.who);
          if (l.who === 'narrator') items.push({ kind: 'narration', events: [{ type: 'voiceover', text: l.text, sourceText: l.text }], sourceText: l.text });
          else {
            addChar({ id: l.who, name });
            items.push({ kind: 'dialogue', speakerRef: name, text: l.text, sourceText: l.text });
          }
        } else if (l.action) {
          items.push({ kind: 'narration', events: [{ type: 'action', actorRef: l.actor || l.who || '', action: String(l.action).toUpperCase(), targetRef: l.target || null, modifiers: l.modifiers || {}, sourceText: l.sourceText || '' }], sourceText: l.sourceText || '' });
        } else if (l.narration || l.beat) {
          for (const s of splitSentences(l.narration || l.beat)) items.push({ kind: 'narration', events: parseNarrationSentence(s), sourceText: s });
        }
      }
    }
  }
  for (const c of json.characters || json.cast || []) {
    if (typeof c === 'string') addChar({ name: c, id: slugify(c) });
    else addChar({ ...c, id: c.id || slugify(c.name || ''), characterPreset: c.characterPreset || c.preset });
  }
  if (json.beats) {
    for (const b of json.beats) {
      if (typeof b === 'string') {
        const dl = parseDialogueLine(b, () => false);
        if (dl) items.push({ kind: 'dialogue', speakerRef: dl.speakerRef, text: dl.text, sourceText: b });
        else for (const s of splitSentences(b)) items.push({ kind: 'narration', events: parseNarrationSentence(s), sourceText: s });
      } else if (b && b.dialogue) {
        addChar({ id: slugify(b.dialogue.who), name: b.dialogue.who });
        items.push({ kind: 'dialogue', speakerRef: b.dialogue.who, text: b.dialogue.text, sourceText: b.dialogue.text });
      }
    }
  }
  return draft;
}

/** Converts an existing episode.json (episode engine or cinematic) into a Story IR draft. */
function parseEpisodeJson(json) {
  const draft = { title: json.title || json.id || 'Episode', characters: [], scenes: [], music: json.music };
  const cast = json.cast || {};
  for (const [id, c] of Object.entries(cast)) {
    draft.characters.push({ id, name: titleCase(id), description: 'existing episode cast member', preset: c.preset || null, voice: c.voice || null, appearance: {} });
  }
  const srcScenes = Array.isArray(json.scenes) && json.scenes.length ? json.scenes : [{ set: json.environment?.type || 'city_street', time: json.environment?.time || json.time || 'night', lines: json.lines || [] }];
  for (const sc of srcScenes) {
    const set = sc.set || json.environment?.type || 'city';
    let type = set === 'town' ? 'city_street' : set;
    const time = sc.time || 'day';
    const items = [];
    for (const l of sc.lines || []) {
      const who = l.who || 'narrator';
      const text = l.say || l.text || '';
      if (!text) continue;
      if (who === 'narrator') items.push({ kind: 'narration', events: [{ type: 'voiceover', text, sourceText: text }], sourceText: text });
      else {
        if (!draft.characters.some((c) => c.id === who)) draft.characters.push({ id: who, name: titleCase(who), description: 'existing episode cast member', appearance: {} });
        items.push({ kind: 'dialogue', speakerRef: who, text, sourceText: text });
      }
    }
    draft.scenes.push({ title: sc.title || draft.title, settingText: `${type} at ${time}.`, items });
  }
  return draft;
}

/**
 * Main interpreter entry point.
 * @param {{text?:string, json?:object, format?:'markdown'|'text'|'json'|'episode', sourceName?:string}} input
 */
export function interpretStory(input = {}) {
  let draft; let format = input.format || 'markdown';
  if (input.json) {
    const j = input.json;
    if (j.mode === 'episode' || j.mode === 'cinematic' || (Array.isArray(j.lines) && !j.story && !j.characters && !j.beats)) {
      draft = parseEpisodeJson(j); format = 'episode-json';
    } else {
      draft = parseStructuredScript(j); format = 'json';
    }
  } else {
    draft = parseMarkdownDocument(input.text || '');
    const t = String(input.text || '');
    format = /^#\s|\n-\s|\n##/m.test(t) || input.format === 'markdown' ? 'markdown' : 'text';
  }
  if (!draft.title) draft.title = titleCase(input.sourceName || 'Untitled Story');
  const resolved = resolveStoryDraft(draft);
  const project = {
    title: draft.title, duration: draft.duration || null, style: 'anime', fps: 24, aspectRatio: '9:16',
    tag: draft.tag || draft.title.toUpperCase(), source: input.sourceName || null, format,
  };
  const music = draft.music || { style: 'drone', gain: 0.24 };
  const ir = {
    version: '4.0', project, cast: resolved.cast, environments: resolved.environments, props: resolved.props, scenes: resolved.scenes,
    audio: { music: { style: music.style || 'drone', gain: music.gain ?? 0.24 } },
    directorialStyle: { cameraRules: 'context-sensitive', continuity: '180-degree', framing: '9:16 safe margins', pacing: 'cinematic' },
    diagnostics: {
      notes: resolved.diagnostics.notes, ambiguities: resolved.diagnostics.ambiguities, unknown: resolved.diagnostics.unknown,
      unsupportedInterpretations: resolved.diagnostics.ambiguities.map((a) => `Ambiguous reference "${a.ref}": ${a.reason}`),
    },
  };
  const validation = validateStoryIR(ir);
  ir.diagnostics.validation = validation;
  return ir;
}

export { parseMarkdownDocument, parseStructuredScript, parseEpisodeJson };
