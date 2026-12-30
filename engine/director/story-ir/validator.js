// Story IR validation: structural errors, suspicious content warnings, optional suggestions.
import { ENVIRONMENTS } from '../environments/registry.js';
import { ACTIONS } from '../actions/registry.js';
import { EXPRESSION_NAMES, REQUIRED_IR_KEYS, SCENE_REQUIRED_KEYS, STORY_IR_VERSION, EVENT_TYPES } from './schema.js';

function diag(level, code, message, extra = {}) { return { level, code, message, stage: 'story-ir', ...extra }; }

export function validateStoryIR(ir) {
  const errors = [], warnings = [], suggestions = [], info = [];
  const push = (d) => { ({ error: errors, warning: warnings, suggestion: suggestions, info }[d.level] || info).push(d); };
  if (!ir || typeof ir !== 'object') { push(diag('error', 'IR_NOT_OBJECT', 'Story IR is missing or not an object.')); return finish(); }
  for (const k of REQUIRED_IR_KEYS) if (!(k in ir)) push(diag('error', 'IR_MISSING_KEY', `Story IR is missing required key "${k}".`));
  if (ir.version && ir.version !== STORY_IR_VERSION) push(diag('warning', 'IR_VERSION', `Story IR version "${ir.version}" differs from compiler version "${STORY_IR_VERSION}".`));
  const p = ir.project || {};
  if (!p.title) push(diag('error', 'PROJECT_TITLE_MISSING', 'Project title is empty.'));
  if (!p.style) push(diag('warning', 'PROJECT_STYLE_MISSING', 'Project style missing; defaulting to anime.'));
  if (!Number.isFinite(Number(p.fps)) || Number(p.fps) <= 0) push(diag('error', 'PROJECT_FPS_INVALID', 'Project fps must be a positive number.'));
  if (p.duration != null && (!Number.isFinite(Number(p.duration)) || Number(p.duration) < 3)) push(diag('error', 'PROJECT_DURATION_INVALID', 'Explicit project duration must be >= 3 seconds.'));

  const castIds = new Set();
  if (!Array.isArray(ir.cast) || !ir.cast.length) push(diag('error', 'CAST_EMPTY', 'Story has no characters; at least one character is required.'));
  for (const c of ir.cast || []) {
    if (!c.id) push(diag('error', 'CHARACTER_ID_MISSING', 'Cast member is missing an id.'));
    else if (castIds.has(c.id)) push(diag('error', 'DUPLICATE_CHARACTER', `Duplicate character id "${c.id}".`));
    else castIds.add(c.id);
    if (!c.name) push(diag('warning', 'CHARACTER_NAME_MISSING', `Character "${c.id}" has no display name.`));
  }

  if (!Array.isArray(ir.environments) || !ir.environments.length) push(diag('error', 'ENVIRONMENT_MISSING', 'Story has no environment.'));
  const envIds = new Set();
  for (const e of ir.environments || []) {
    if (!e.id) push(diag('error', 'ENVIRONMENT_ID_MISSING', 'Environment is missing an id.'));
    else envIds.add(e.id);
    if (!e.type || !ENVIRONMENTS[e.type]) {
      push(diag('error', 'UNKNOWN_ENVIRONMENT', `Unknown environment type "${e.type || 'unknown'}". Known: ${Object.keys(ENVIRONMENTS).join(', ')}.`, { suggestion: `Use one of: ${Object.keys(ENVIRONMENTS).join(', ')}` }));
    }
  }
  if (!Array.isArray(ir.scenes) || !ir.scenes.length) push(diag('error', 'SCENES_EMPTY', 'Story has no scenes.'));
  for (const s of ir.scenes || []) {
    for (const k of SCENE_REQUIRED_KEYS) if (!(k in s)) push(diag('error', 'SCENE_MISSING_KEY', `Scene "${s.id || '?'}" is missing "${k}".`));
    if (!envIds.has(s.environmentId)) push(diag('error', 'SCENE_ENV_MISSING', `Scene "${s.id}" references unknown environment "${s.environmentId}".`));
    for (const cid of s.characters || []) if (!castIds.has(cid)) push(diag('error', 'SCENE_CHARACTER_UNKNOWN', `Scene "${s.id}" lists unknown character "${cid}".`));
    const seenIds = new Set();
    let ended = false; let dialogueCount = 0;
    for (const ev of s.events || []) {
      if (!ev.id) push(diag('error', 'EVENT_ID_MISSING', `Scene "${s.id}" has an event without an id.`));
      else if (seenIds.has(ev.id)) push(diag('error', 'EVENT_ID_DUPLICATE', `Duplicate event id "${ev.id}".`)); else seenIds.add(ev.id);
      if (!EVENT_TYPES.includes(ev.type)) push(diag('error', 'EVENT_TYPE_UNKNOWN', `Event "${ev.id}" has unknown type "${ev.type}".`));
      if (ev.type === 'unknown') push(diag('warning', 'UNRECOGNIZED_SENTENCE', `Could not interpret "${ev.sourceText || ev.rawClause}"; it will not be animated.`, { eventId: ev.id, suggestion: 'Rephrase with a supported action pattern or edit story-ir.json.' }));
      if (ev.actorId && !castIds.has(ev.actorId)) push(diag('error', 'EVENT_ACTOR_UNKNOWN', `Event "${ev.id}" references unknown actor "${ev.actorId}".`));
      if (ev.type === 'dialogue') {
        dialogueCount++;
        if (ended) push(diag('warning', 'DIALOGUE_AFTER_SCENE_END', `Dialogue "${ev.id}" appears after "The scene ends."`));
        if (!ev.text) push(diag('error', 'DIALOGUE_EMPTY', `Dialogue event "${ev.id}" has no text.`));
        if (!ev.actorId) push(diag('error', 'DIALOGUE_ACTOR_MISSING', `Dialogue event "${ev.id}" has no actor (narrator lines must use a voiceover event).`));
      }
      if (ev.type === 'emotion' && !EXPRESSION_NAMES.includes(ev.expression)) push(diag('warning', 'UNKNOWN_EMOTION_EXPRESSION', `Emotion expression "${ev.expression}" is not in the character face library; falling back to alert.`));
      if (ev.type === 'action' && ev.targetType === 'character' && ev.targetId && !castIds.has(ev.targetId)) push(diag('error', 'TARGET_UNKNOWN', `Action "${ev.id}" targets unknown character "${ev.targetId}".`));
      if (ev.type === 'action' && (!ev.action || !ACTIONS[String(ev.action).toUpperCase()])) {
        push(diag('error', 'ACTION_UNKNOWN', `Event "${ev.id}" uses action "${ev.action}", which is not in the action registry.`, { eventId: ev.id, suggestion: 'Use a name from engine/director/actions/registry.js or rephrase the sentence.' }));
      } else if (ev.type === 'action' && ACTIONS[String(ev.action).toUpperCase()].support !== 'supported') {
        push(diag('suggestion', 'ACTION_UNSUPPORTED', `Action "${ev.action}" (event "${ev.id}") is not supported by the current rig and will be dropped by the planner.`, { eventId: ev.id, suggestion: ACTIONS[String(ev.action).toUpperCase()].suggestion }));
      }
      if (ev.type === 'sceneEnd') ended = true;
    }
    if (s.dialogue && dialogueCount !== s.dialogue.length) push(diag('warning', 'DIALOGUE_INDEX_MISMATCH', `Scene "${s.id}" dialogue index length differs from dialogue events.`));
    if (!(s.events || []).length) push(diag('warning', 'SCENE_EMPTY', `Scene "${s.id}" has no events.`));
  }

  for (const a of ir.diagnostics?.ambiguities || []) push(diag('warning', 'AMBIGUOUS_REFERENCE', `${a.reason} (${a.ref}${a.candidates ? ' → ' + a.candidates.join('/') : ''})`, { sourceText: a.sourceText }));
  for (const u of ir.diagnostics?.unknown || []) push(diag('warning', 'UNKNOWN_STORY_ITEM', `Unresolved ${u.type} reference "${u.ref || u.rawClause}" (${u.reason || 'no match'}).`, { sourceText: u.sourceText }));
  for (const n of ir.diagnostics?.notes || []) push(diag(n.level === 'warning' ? 'warning' : 'info', n.code || 'NOTE', n.message));
  return finish();

  function finish() {
    return { ok: errors.length === 0, errors, warnings, suggestions, info, diagnostics: [...errors, ...warnings, ...suggestions, ...info] };
  }
}
