// Project Zero 4.0 — unit + integration tests for the story-to-animation director compiler.
// Pure Node (no Three.js, no browser): every module imported here is deterministic and DOM-free.
// Run: npm test      (or: node --test tests/)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { interpretStory, parseMarkdownDocument } from '../engine/director/story-interpreter/parser.js';
import { parseCastBullet, archetypeFromDescription, slugify } from '../engine/director/story-interpreter/entities.js';
import { parseNarrationSentence } from '../engine/director/story-interpreter/actions.js';
import { parseDialogueLine } from '../engine/director/story-interpreter/dialogue.js';
import { exprForWord, detectEmotion } from '../engine/director/story-interpreter/emotions.js';
import { validateStoryIR } from '../engine/director/story-ir/validator.js';
import { ACTIONS, ACTION_NAMES, normalizeActionName, actionCapability, UNSUPPORTED_ACTIONS } from '../engine/director/actions/registry.js';
import { VFX_PRESETS, VFX_NAMES, normalizeVfxName } from '../engine/director/vfx/registry.js';
import { ENVIRONMENTS, findEnvironmentByText } from '../engine/director/environments/registry.js';
import { resolveEnvironment } from '../engine/director/environments/resolver.js';
import { resolveCast } from '../engine/director/characters/resolver.js';
import { planStory, MOVE_SPEEDS } from '../engine/director/scene-planner/planner.js';
import { choreograph } from '../engine/director/choreography/choreographer.js';
import { directCameras, sampleShot } from '../engine/director/camera-director/director.js';
import { compileTimeline, estimateWords } from '../engine/director/timeline/compiler.js';
import { sampleTransform, clipAtTrack, expressionAt, valueAt, inWindows } from '../engine/director/core/tracks.js';
import { resolveAnchor, stageFront, standAt } from '../engine/director/core/anchors.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/^\uFEFF/, '');

/** Offline compile (estimated voice durations, exactly like `story:plan`). */
function compileMarkdown(md, cfg = {}) {
  const ir = interpretStory({ text: md, sourceName: cfg.title || 'Test Story' });
  ir.project.id = cfg.id || 'test-story';
  ir.project.fps = 24;
  ir.project.tts = 'kokoro';
  ir.project.voiceSpeed = 1.04;
  if (cfg.music) ir.audio.music = cfg.music;
  if (cfg.options) ir.project.options = cfg.options;
  const validation = validateStoryIR(ir);
  const rc = resolveCast(ir.cast);
  const envs = ir.environments.map((e, i) => resolveEnvironment(e, i));
  const envDiags = envs.flatMap((e) => (e.diagnostics || []).map((d) => ({ ...d, stage: 'environment' })));
  const options = { fps: 24, voiceSpeed: 1.04, narratorVoice: 'am_michael', ...(cfg.options || {}) };
  const { plan, diagnostics } = planStory({ ir, resolvedCast: rc.cast, environments: envs, voice: null, options });
  const tracks = choreograph(plan);
  const cam = directCameras(plan, tracks.characters);
  const allDiags = [...validation.diagnostics, ...rc.diagnostics, ...envDiags, ...diagnostics, ...cam.diagnostics];
  const tl = compileTimeline({ ir, plan, tracks, shots: cam.shots, voice: null, diagnostics: allDiags });
  return { ir, validation, rc, envs, plan, tracks, cam, tl, diagnostics: allDiags };
}

const TINY_STORY = `# Tiny Test

Cast:
- Kael: a wandering warrior with an old cape (preset: kael, voice: am_fenrir)
- The Hollow Guardian: a towering ancient creature with glowing teal eyes (preset: creature, voice: am_onyx)

## The Hall

Setting: an ancient temple at night, with broken pillars, a large entrance, fog and dust.

- Kael enters the temple.
- The Hollow Guardian lurks in the shadows at the far end.
- Kael picks up the letter.
- The camera slowly reveals the Hollow Guardian.
- The Hollow Guardian opens its eyes.
- Kael looks frightened.
- Something purple happens.
`;

const storyMd = (dir) => read(`episodes/${dir}/story.md`);
const storyCfg = (dir) => JSON.parse(read(`episodes/${dir}/story.json`));

// ---------------------------------------------------------------------------------------------------
// 1. Parsing / extraction
// ---------------------------------------------------------------------------------------------------
test('parsing: cast bullets, presets, voices, archetypes', () => {
  const a = parseCastBullet('- Kael: a wandering warrior with an old cape (preset: kael, voice: am_fenrir)');
  assert.equal(a.name, 'Kael');
  assert.equal(a.id, 'kael');
  assert.match(a.description, /preset: kael, voice: am_fenrir/);
  const b = parseCastBullet('- The Hollow Guardian: a towering ancient creature with horns and glowing teal eyes (preset: creature, voice: am_onyx)');
  assert.equal(b.name, 'The Hollow Guardian');
  assert.equal(slugify(b.name), 'the-hollow-guardian');
  assert.equal(archetypeFromDescription('a tall mysterious figure with glowing red eyes', null), 'figure');
  assert.equal(archetypeFromDescription('a gentle messenger with long silver hair', 'npc'), 'npc');
  // preset / voice are extracted from the description at cast-resolution time
  const rc = resolveCast([
    { id: 'kael', name: 'Kael', description: a.description },
    { id: 'the-hollow-guardian', name: 'The Hollow Guardian', description: b.description },
  ]);
  assert.equal(rc.cast[0].presetId, 'kael');
  assert.equal(rc.cast[0].voice, 'am_fenrir');
  assert.equal(rc.cast[0].generated, false);
  assert.equal(rc.cast[1].presetId, 'creature');
  assert.equal(rc.cast[1].voice, 'am_onyx');
  assert.ok(rc.cast[1].scale > 1.3, 'creature preset should be towering');
});

test('parsing: markdown document structure (title, cast, scene, setting)', () => {
  const doc = parseMarkdownDocument(TINY_STORY);
  assert.equal(doc.title, 'Tiny Test');
  assert.equal(doc.characters.length, 2);
  assert.equal(doc.scenes.length, 1);
  assert.equal(doc.scenes[0].title, 'The Hall');
  assert.match(doc.scenes[0].settingText, /ancient temple at night/);
  assert.equal(doc.scenes[0].items.length, 7);
});

test('extraction: dialogue patterns ("Name: line" and quoted line + said)', () => {
  const d1 = parseDialogueLine('Kira: "You came back sooner than I expected."', () => true);
  assert.equal(d1.speakerRef, 'Kira');
  assert.equal(d1.text, 'You came back sooner than I expected.');
  const d2 = parseDialogueLine('"It is nothing. It is only the evening light." Kira said.', () => true);
  assert.equal(d2.speakerRef, 'Kira');
  assert.equal(d2.text, 'It is nothing. It is only the evening light.');
  assert.equal(parseDialogueLine('Kael walks forward.', () => true), null);
});

test('extraction: narration patterns map to the documented action vocabulary', () => {
  const act = (s) => parseNarrationSentence(s)[0];
  assert.equal(act('Kael approaches the temple.').action, 'APPROACH');
  assert.equal(act('Kael enters the temple.').action, 'ENTER');
  assert.equal(act('He walks forward.').action, 'WALK');
  assert.equal(act('He stops.').action, 'STOP');
  const turn = act('He turns toward the entrance.');
  assert.equal(turn.action, 'TURN'); assert.equal(turn.targetRef, 'the entrance');
  assert.equal(act('The Hollow Guardian opens its eyes.').action, 'OPEN_EYES');
  const back = act('Kael backs away slowly.');
  assert.equal(back.action, 'RETREAT'); assert.equal(back.modifiers.pace, 'slow');
  assert.equal(act('Kael looks frightened.').type, 'emotion');
  assert.equal(act('Kael looks frightened.').emotion, 'fear');
  assert.equal(act('Ren runs toward the platform.').action, 'RUN');
  const slow = act('Ren slows down and stops.');
  assert.equal(slow.action, 'STOP'); assert.equal(slow.modifiers.decelerate, true);
  assert.equal(act('Ren looks toward the railway.').action, 'LOOK_AT');
  assert.equal(act('Ren\'s expression changes to fear.').type, 'emotion');
  assert.equal(act('Elian picks up the letter.').action, 'PICK_UP');
  const cam = act('The camera slowly reveals the Stranger.');
  assert.equal(cam.type, 'camera'); assert.equal(cam.directive, 'reveal');
  const pf = act('The camera focuses on the letter on the table.');
  assert.equal(pf.type, 'camera'); assert.equal(pf.directive, 'propFocus');
  const letter = act('The letter rests on the table.');
  assert.equal(letter.type, 'prop');
});

test('emotions: lexicon → expression names', () => {
  for (const w of ['frightened', 'fear', 'scared']) assert.equal(exprForWord(w), 'fear');
  assert.equal(exprForWord('sad'), 'sad');
  assert.equal(detectEmotion('Kira looks at Elian with a sad expression').expression, 'sad');
  assert.equal(detectEmotion('he seems nervous').expression, 'alert');
});

test('interpreter: unknown sentences become reported unknown events, never dropped silently', () => {
  const ir = interpretStory({ text: TINY_STORY, sourceName: 'Tiny Test' });
  const unknownEv = ir.scenes[0].events.filter((e) => e.type === 'unknown');
  assert.equal(unknownEv.length, 1);
  assert.match(unknownEv[0].sourceText, /Something purple happens/);
  assert.equal(ir.diagnostics.unknown.length, 1);
  const codes = validateStoryIR(ir).diagnostics.map((d) => d.code);
  assert.ok(codes.includes('UNRECOGNIZED_SENTENCE'));
});

test('interpreter: structured JSON scripts are accepted too', () => {
  const ir = interpretStory({
    json: {
      title: 'JSON Story',
      characters: [{ id: 'kael', name: 'Kael', preset: 'kael', voice: 'am_fenrir' }],
      environment: 'a forest clearing at day, with trees and mist',
      lines: ['Kael enters the forest clearing.', 'Kael looks around.', { who: 'kael', text: 'Where is everyone?' }],
    },
  });
  assert.equal(ir.project.title, 'JSON Story');
  assert.equal(ir.cast.length, 1);
  assert.equal(ir.cast[0].name, 'Kael');
  const rc = resolveCast(ir.cast);
  assert.equal(rc.cast[0].presetId, 'kael');
  assert.equal(rc.cast[0].voice, 'am_fenrir');
  assert.equal(ir.environments[0].type, 'forest_clearing');
  assert.equal(ir.scenes[0].dialogue.length, 1);
  assert.ok(ir.scenes[0].events.some((e) => e.action === 'ENTER'));
});

// ---------------------------------------------------------------------------------------------------
// 2. Story IR validation
// ---------------------------------------------------------------------------------------------------
test('IR validation: valid story passes, broken IR reports structural errors', () => {
  const ir = interpretStory({ text: TINY_STORY, sourceName: 'Tiny Test' });
  const ok = validateStoryIR(ir);
  assert.equal(ok.ok, true, JSON.stringify(ok.errors));
  assert.equal(ok.errors.length, 0);

  const broken = JSON.parse(JSON.stringify(ir));
  delete broken.scenes[0].environmentId;
  broken.environments[0].type = 'moon_base';
  broken.scenes[0].events.push({ id: 'ev_bad', type: 'emotion', actorId: 'kael', expression: 'ecstatic' });
  broken.scenes[0].events.push({ id: 'ev_bad2', type: 'action', actorId: 'ghost', action: 'NOT_AN_ACTION' });
  delete broken.directorialStyle;
  const bad = validateStoryIR(broken);
  assert.equal(bad.ok, false);
  const errs = bad.errors.map((e) => e.code + ':' + e.message).join('\n');
  assert.match(errs, /UNKNOWN_ENVIRONMENT/);
  assert.match(errs, /SCENE_MISSING_KEY.*environmentId|SCENE_ENV_MISSING/);
  assert.match(errs, /ACTION_UNKNOWN.*NOT_AN_ACTION/);
  assert.match(errs, /EVENT_ACTOR_UNKNOWN.*ghost/);
  assert.match(errs, /IR_MISSING_KEY.*directorialStyle/);
  const warns = bad.warnings.map((e) => e.code + ':' + e.message).join('\n');
  assert.match(warns, /UNKNOWN_EMOTION_EXPRESSION.*ecstatic/);
});

// ---------------------------------------------------------------------------------------------------
// 3. Action registry + capability resolution
// ---------------------------------------------------------------------------------------------------
test('capabilities: every vocabulary action is registered; unsupported ones carry reason + suggestion', () => {
  const vocab = [
    'ENTER', 'EXIT', 'WALK', 'RUN', 'APPROACH', 'RETREAT', 'STOP', 'TURN', 'FOLLOW', 'MOVE_TO', 'LOOK_AT', 'LOOK_AWAY',
    'STAND', 'SIT', 'CROUCH', 'KNEEL', 'JUMP', 'LAND', 'LEAN', 'POINT', 'REACH', 'WAVE', 'RAISE_HAND', 'LOWER_HAND',
    'PICK_UP', 'DROP', 'HOLD', 'PLACE', 'OPEN', 'CLOSE', 'TOUCH', 'APPROACH_OBJECT', 'INTERACT_WITH',
    'SURPRISE', 'FEAR', 'ANGER', 'CONFUSION', 'SADNESS', 'RELIEF', 'DETERMINATION', 'CURIOSITY', 'SUSPICION',
    'DRAMATIC_ENTRANCE', 'SLOW_TURN', 'SLOW_WALK', 'FREEZE_IN_PLACE', 'LOOK_UP', 'LOOK_BEHIND', 'REVEAL', 'APPROACH_CAMERA',
    'EVADE', 'BLOCK', 'DASH', 'DODGE', 'ENERGY_CHARGE', 'ENERGY_RELEASE', 'IMPACT_REACTION', 'FALL', 'RECOVERY',
  ];
  for (const v of vocab) assert.ok(ACTIONS[v], `missing action ${v}`);
  for (const name of UNSUPPORTED_ACTIONS) {
    const cap = actionCapability(name);
    assert.equal(cap.support, 'unsupported');
    assert.ok(cap.reason && cap.reason.length > 8, `${name} needs a reason`);
    assert.ok(cap.suggestion && cap.suggestion.length > 5, `${name} needs a suggestion`);
  }
  for (const must of ['PICK_UP', 'DROP', 'HOLD', 'PLACE', 'OPEN', 'CLOSE', 'TOUCH', 'INTERACT_WITH', 'EVADE', 'ENERGY_CHARGE', 'ENERGY_RELEASE', 'IMPACT_REACTION', 'FALL', 'RECOVERY']) {
    assert.ok(UNSUPPORTED_ACTIONS.includes(must), `${must} must be marked unsupported`);
  }
  for (const must of ['ENTER', 'WALK', 'RUN', 'APPROACH', 'RETREAT', 'STOP', 'TURN', 'FOLLOW', 'MOVE_TO', 'LOOK_AT', 'OPEN_EYES', 'DRAMATIC_ENTRANCE', 'SLOW_TURN', 'SLOW_WALK', 'LOOK_UP', 'LOOK_BEHIND', 'REVEAL', 'APPROACH_CAMERA']) {
    assert.equal(ACTIONS[must].support, 'supported', `${must} should be supported`);
  }
  assert.equal(normalizeActionName('pick up'), 'PICK_UP');
  assert.equal(normalizeActionName('slow-turn'), 'SLOW_TURN');
  assert.equal(normalizeActionName('slow turn'), 'SLOW_TURN');
  assert.equal(normalizeActionName('not an action'), null);
  assert.equal(actionCapability('not an action').known, false);
  assert.equal(actionCapability('not an action').support, 'unsupported');
  assert.equal(ACTION_NAMES.length, Object.keys(ACTIONS).length);
  for (const name of ACTION_NAMES) assert.ok(['supported', 'unsupported'].includes(ACTIONS[name].support), `${name} has invalid support flag`);
});

test('capabilities: VFX registry exposes all 12 documented presets', () => {
  for (const name of ['mist', 'dust', 'rain', 'sparks', 'glow', 'energyAura', 'lightBurst', 'groundRipple', 'magicCircle', 'crack', 'shockwave', 'screenFlash']) {
    assert.ok(VFX_PRESETS[name], `missing VFX ${name}`);
  }
  assert.equal(VFX_NAMES.length, 12);
  assert.equal(normalizeVfxName('energy aura'), 'energyAura');
  assert.equal(normalizeVfxName('screen flash'), 'screenFlash');
  assert.equal(normalizeVfxName('nope'), null);
});

test('capabilities: unsupported actions are dropped by the planner with a warning (never faked)', () => {
  const c = compileMarkdown(TINY_STORY, { id: 'tiny' });
  assert.equal(c.plan.unsupported.length, 1);
  assert.equal(c.plan.unsupported[0].action, 'PICK_UP');
  assert.ok(c.plan.unsupported[0].reason.length > 5);
  const warn = c.diagnostics.filter((d) => d.code === 'ACTION_UNSUPPORTED' && d.level === 'warning');
  assert.equal(warn.length, 1);
  assert.equal(warn[0].level, 'warning');
  // the validator also raises a non-fatal suggestion for the same action with the same guidance
  const suggestions = c.diagnostics.filter((d) => d.code === 'ACTION_UNSUPPORTED' && d.level === 'suggestion');
  assert.ok(suggestions.length >= 1 && suggestions[0].suggestion.length > 5);
  for (const sc of c.plan.scenes) for (const b of sc.beats) assert.notEqual(b.action, 'PICK_UP');
});

// ---------------------------------------------------------------------------------------------------
// 4. Scene planning + staging
// ---------------------------------------------------------------------------------------------------
test('environment resolution + anchors for the three test stories', () => {
  assert.equal(findEnvironmentByText('an ancient temple in the night with broken pillars').type, 'temple');
  assert.equal(findEnvironmentByText('a small room with a window, a table and a chair').type, 'interior_room');
  assert.equal(findEnvironmentByText('a deserted train station platform at night with tracks').type, 'train_station');
  assert.equal(findEnvironmentByText('a forest clearing at day').type, 'forest_clearing');
  assert.equal(findEnvironmentByText('rainy city street at night').type, 'city_street');
  assert.equal(findEnvironmentByText('underground chamber with runes').type, 'underground_chamber');
  for (const [type, env] of Object.entries(ENVIRONMENTS)) {
    for (const k of ['spawn', 'slot0', 'center', 'far']) assert.ok(env.anchors[k], `${type} missing anchor ${k}`);
  }
  const temple = resolveEnvironment({ id: 'env_1', type: 'temple', time: 'night' }, 0);
  // resolveAnchor maps natural-language references to an anchor key; standAt returns the standing spot
  assert.equal(resolveAnchor('entrance', temple), 'entrance');
  assert.equal(resolveAnchor('the broken entrance', temple), 'entrance');
  assert.equal(resolveAnchor('somewhere unknown', temple), null);
  assert.deepEqual(temple.anchors.entrance, { x: 0, z: -5.2 });
  const front = stageFront(temple);
  assert.ok(front.z > 0.9 && Math.abs(Math.hypot(front.x, front.z) - 1) < 1e-6, 'temple stage front should face +z');
  assert.ok(standAt('far', temple));
  const room = resolveEnvironment({ id: 'e', type: 'interior_room', time: 'dusk' }, 0);
  // wall-ish anchors push the standing spot inward, toward the stage front
  assert.ok(standAt('window', room).z > room.anchors.window.z);
  assert.ok(standAt('table', room).x > room.anchors.table.x);
});

test('planner: temple story — hidden creature revealed by camera, beats ordered and complete', () => {
  const md = storyMd('story-temple');
  const cfg = storyCfg('story-temple');
  const c = compileMarkdown(md, { id: cfg.id, options: cfg.options, music: cfg.music });
  const sc = c.plan.scenes[0];
  const guardian = sc.staging.actors['the-hollow-guardian'];
  assert.equal(guardian.initial.hidden, true);
  assert.equal(guardian.initial.visible, false);
  assert.equal(guardian.hint.replace(/\.$/, ''), 'far end');
  const kael = sc.staging.actors.kael;
  assert.equal(kael.initial.hidden, false);
  assert.equal(kael.initial.x, c.envs[0].anchors.spawn.x);
  assert.equal(kael.initial.z, c.envs[0].anchors.spawn.z);
  const actions = sc.beats.map((b) => b.action || b.type);
  for (const must of ['APPROACH', 'ENTER', 'WALK', 'OPEN_EYES', 'RETREAT', 'TURN', 'STOP']) assert.ok(actions.includes(must), `missing beat ${must}`);
  // every beat starts at/after the previous one ends, all durations positive
  for (let i = 0; i < sc.beats.length; i++) {
    const b = sc.beats[i];
    assert.ok(b.end > b.start, `beat ${b.id} non-positive duration`);
    if (i) assert.ok(b.start >= sc.beats[i - 1].end - 1e-6, `beat ${b.id} overlaps previous`);
  }
  // "He stops." / "He turns toward the entrance." / "backs away slowly" resolve pronouns to Kael
  const stop = sc.beats.find((b) => b.action === 'STOP');
  assert.equal(stop.actorId, 'kael');
  const turn = sc.beats.find((b) => b.action === 'TURN');
  assert.equal(turn.actorId, 'kael');
  const retreat = sc.beats.find((b) => b.action === 'RETREAT');
  assert.equal(retreat.actorId, 'kael');
  assert.equal(retreat.params.pace || retreat.params.track?.pace || 'slow', 'slow');
  // the entrance is walked into (inside anchor), walking forward ends at the stage slot
  const walk = sc.beats.find((b) => b.action === 'WALK');
  assert.ok(Math.abs(walk.params.to.x - c.envs[0].anchors.slot0.x) < 1e-6 && Math.abs(walk.params.to.z - c.envs[0].anchors.slot0.z) < 1e-6);
  // sound beats carry listeners + sfx
  assert.ok(c.plan.sfx.length >= 2);
  assert.ok(c.plan.sfx.some((s) => s.type === 'rumble'));
});

test('planner: interiors, dialogue, prop focus + unsupported interaction on Test B', () => {
  const md = storyMd('story-last-message');
  const cfg = storyCfg('story-last-message');
  const c = compileMarkdown(md, { id: cfg.id, options: cfg.options, music: cfg.music });
  const sc = c.plan.scenes[0];
  assert.equal(sc.envType, 'interior_room');
  assert.equal(sc.time, 'dusk');
  assert.ok(c.ir.scenes[0].events.some((e) => e.type === 'prop' && e.propKind === 'letter'));
  const propEvent = c.ir.scenes[0].events.find((e) => e.type === 'prop');
  assert.ok(propEvent, 'letter prop event missing');
  assert.equal(c.plan.dialogue.length, 10);
  // dialogue beats alternate speakers and always have a listener
  const speakers = sc.beats.filter((b) => b.type === 'dialogue').map((b) => b.actorId);
  assert.deepEqual([...new Set(speakers)].sort(), ['elian', 'kira']);
  for (const b of sc.beats.filter((x) => x.type === 'dialogue')) {
    assert.ok(b.params.listenerId && b.params.listenerId !== b.actorId, 'dialogue beat without listener');
    assert.ok(b.end > b.start);
  }
  const pf = sc.beats.find((b) => b.type === 'camera' && b.params.directive === 'propFocus');
  assert.ok(pf, 'propFocus beat missing');
  assert.equal(pf.params.propKind, 'letter');
  // both actors are visible in the room by the time dialogue starts
  const tr = c.tracks.characters;
  const tDlg = sc.beats.find((b) => b.type === 'dialogue').start + 0.1;
  assert.ok(inWindows(tr.elian.visible, tDlg));
  assert.ok(inWindows(tr.kira.visible, tDlg));
  // Kira is standing at the window anchor when Elian enters (blocking)
  const kiraP = sampleTransform(tr.kira.transform, 0.6);
  const win = c.envs[0].anchors.window;
  assert.ok(Math.hypot(kiraP.x - win.x, kiraP.z - win.z) < 0.9, 'Kira should start by the window');
});

test('planner: train station story — run → stop → look/reveal → fear → retreat', () => {
  const md = storyMd('story-final-train');
  const cfg = storyCfg('story-final-train');
  const c = compileMarkdown(md, { id: cfg.id, options: cfg.options, music: cfg.music });
  const sc = c.plan.scenes[0];
  assert.equal(sc.envType, 'train_station');
  const names = sc.beats.map((b) => b.action || b.type);
  for (const must of ['RUN', 'STOP', 'SOUND_TRAIN_HORN', 'SOUND_RUMBLE', 'LOOK_AT', 'CAMERA_REVEAL', 'EMOTION', 'RETREAT']) assert.ok(names.includes(must), `missing ${must}`);
  const run = sc.beats.find((b) => b.action === 'RUN');
  assert.equal(run.actorId, 'ren');
  assert.equal(run.params.clip, 'run');
  // run distance / speed must match the runtime clip speed (walk 1.16 m/s, run 3.36 m/s)
  const runDist = Math.hypot(run.params.to.x - run.params.from.x, run.params.to.z - run.params.from.z);
  assert.ok(Math.abs((run.end - run.start) - runDist / MOVE_SPEEDS.run) < 0.02);
  // the stranger is hidden at the far end until the camera reveal
  const st = sc.staging.actors['the-stranger'];
  assert.equal(st.initial.hidden, true);
  assert.equal(st.initial.visible, false);
  const far = c.envs[0].anchors.far;
  assert.ok(Math.abs(st.initial.x - far.x) < 1e-6 && Math.abs(st.initial.z - far.z) < 1e-6);
  const vis = c.tracks.characters['the-stranger'].visible;
  const revealBeat = sc.beats.find((b) => b.action === 'CAMERA_REVEAL');
  assert.equal(vis.length, 1);
  assert.ok(Math.abs(vis[0].t0 - revealBeat.start) < 0.05, 'stranger visibility should start at the reveal beat');
  const sfxTypes = c.plan.sfx.map((s) => s.type);
  assert.ok(sfxTypes.includes('horn') && sfxTypes.includes('rumble'));
  // sound listening is attributed to Ren
  const horn = sc.beats.find((b) => b.action === 'SOUND_TRAIN_HORN');
  assert.equal(horn.params.listenerId, 'ren');
});

// ---------------------------------------------------------------------------------------------------
// 5. Choreography tracks
// ---------------------------------------------------------------------------------------------------
test('choreography: creature eyes are closed (1) from scene start, then open after OPEN_EYES', () => {
  const c = compileMarkdown(storyMd('story-temple'), { id: 'story-temple', options: storyCfg('story-temple').options });
  const g = c.tracks.characters['the-hollow-guardian'];
  const closed = (t) => { const r = valueAt(g.eyes, t, 0); return r.from + (r.value - r.from) * r.blend; };
  assert.equal(g.eyes.length, 2);
  assert.equal(g.eyes[0].value, 1);
  assert.equal(closed(c.plan.scenes[0].start + 1), 1);
  const openBeat = c.plan.scenes[0].beats.find((b) => b.action === 'OPEN_EYES');
  assert.equal(closed(openBeat.start + 0.1), 1, 'eyes should still be closed at the start of the close-up');
  assert.equal(closed(openBeat.end + 0.1), 0, 'eyes should be open after the beat');
  // hidden until the reveal beat
  assert.ok(g.visible[0].t0 >= c.plan.scenes[0].beats.find((b) => b.action === 'CAMERA_REVEAL').start - 0.05);
  // kael's expression switches to fear when frightened
  const fearT = c.tracks.characters.kael.expressions.find((e) => e.expression === 'fear').t;
  assert.ok(fearT > c.plan.scenes[0].beats.find((b) => b.action === 'RETREAT').start);
});

test('choreography: transforms are continuous, finite and sampled deterministically', () => {
  const c = compileMarkdown(storyMd('story-final-train'), { id: 'story-final-train' });
  const tr = c.tracks.characters.ren;
  let prev = null;
  for (let t = c.plan.scenes[0].start; t <= c.plan.scenes[0].end; t += 0.1) {
    const p = sampleTransform(tr.transform, t);
    for (const k of ['x', 'y', 'z', 'yaw']) assert.ok(Number.isFinite(p[k]), `non-finite ${k} at ${t}`);
    if (prev) assert.ok(Math.hypot(p.x - prev.x, p.z - prev.z) < 0.6, `teleport between samples at t=${t.toFixed(2)}`);
    prev = p;
  }
  // final position after running toward the platform is the slot
  const slot = c.envs[0].anchors.slot0;
  const run = c.plan.scenes[0].beats.find((b) => b.action === 'RUN');
  const pEnd = sampleTransform(tr.transform, run.end);
  assert.ok(Math.hypot(pEnd.x - slot.x, pEnd.z - slot.z) < 0.05);
  // the RUN beat plays the run clip for (about) the whole beat at 1x speed (stride speed already matches)
  const clip = clipAtTrack(tr.clips, (run.start + run.end) / 2);
  assert.ok(clip && clip.clip === 'run');
  assert.equal(clip.timeScale, 1);
  assert.ok(Math.abs((clip.segment.t1 - clip.segment.t0) - (run.end - run.start)) < 0.05);
});

test('tracks: pure sampling helpers', () => {
  const keys = [{ t: 0, x: 0, z: 0, yaw: 0 }, { t: 2, x: 4, z: 0, yaw: 90 }];
  const mid = sampleTransform(keys, 1);
  assert.ok(Math.abs(mid.x - 2) < 1e-9 && Math.abs(mid.yaw - 45) < 1e-9);
  assert.equal(sampleTransform(keys, -5).x, 0);
  assert.equal(sampleTransform(keys, 99).x, 4);
  const segs = [{ t0: 0, t1: 1, clip: 'idle' }, { t0: 1, t1: 3, clip: 'walk' }];
  assert.equal(clipAtTrack(segs, 2).clip, 'walk');
  assert.equal(clipAtTrack(segs, 0.5).clip, 'idle');
  assert.equal(clipAtTrack(segs, 5), null);
  const ex = [{ t: 0, expression: 'calm', fade: 0 }, { t: 2, expression: 'fear', fade: 0.5 }];
  assert.deepEqual(expressionAt(ex, 1), { expression: 'calm', exprFrom: 'calm', exprBlend: 1 });
  assert.equal(expressionAt(ex, 2.6).expression, 'fear');
  assert.equal(expressionAt(ex, 2.6).exprFrom, 'calm');
  assert.equal(expressionAt(ex, 2.6).exprBlend, 1);
  assert.equal(expressionAt([], 1).expression, null);
  // valueAt returns { value (target), from (previous), blend (0..1 eased) } so the eye-open state resolves to 1 → 0
  const blend = (keys, t) => { const r = valueAt(keys, t, 0); return r.from + (r.value - r.from) * r.blend; };
  const eyes = [{ t: 0, value: 1, fade: 0.01 }, { t: 1, value: 0, fade: 1 }];
  assert.equal(blend(eyes, 0.5), 1);
  assert.ok(Math.abs(blend(eyes, 1.5) - 0.5) < 1e-9);
  assert.equal(blend(eyes, 2.5), 0);
  assert.equal(valueAt([], 3, 0.25).value, 0.25);
  assert.equal(inWindows([{ t0: 1, t1: 2 }], 1.5), true);
  assert.equal(inWindows([{ t0: 1, t1: 2 }], 2.5), false);
});

test('walk/run stride speeds stay in sync with the runtime clip speeds', () => {
  const src = read('engine/anime/character/animation.js');
  const m = src.match(/CLIP_SPEEDS\s*=\s*\{\s*walk:\s*([\d.]+)\s*,\s*run:\s*([\d.]+)\s*\}/);
  assert.ok(m, 'CLIP_SPEEDS not found in animation.js');
  assert.equal(MOVE_SPEEDS.walk, Number(m[1]));
  assert.equal(MOVE_SPEEDS.run, Number(m[2]));
});

// ---------------------------------------------------------------------------------------------------
// 6. Camera director
// ---------------------------------------------------------------------------------------------------
test('camera director: finite shots, contiguous coverage, vertical framing, reveal on hidden subject', () => {
  for (const dir of ['story-temple', 'story-last-message', 'story-final-train']) {
    const cfg = storyCfg(dir);
    const c = compileMarkdown(storyMd(dir), { id: cfg.id, options: cfg.options, music: cfg.music });
    const shots = c.tl.tracks.camera;
    assert.ok(shots.length === c.plan.scenes[0].beats.length || shots.length >= c.plan.scenes[0].beats.length - 1, `${dir}: expected one shot per beat (${shots.length})`);
    assert.equal(c.cam.diagnostics.length, 0, JSON.stringify(c.cam.diagnostics));
    let prevT = c.plan.scenes[0].start - 1e-6;
    for (const s of shots) {
      assert.ok(s.t1 > s.t0, `${dir} ${s.id} non-positive duration`);
      assert.ok(s.t0 >= prevT - 1e-3, `${dir} ${s.id} gap/overlap`);
      prevT = s.t1;
      for (const k of ['from', 'to']) for (const v of [...s[k].pos, ...s[k].look, s[k].fov]) assert.ok(Number.isFinite(v), `${dir} ${s.id} non-finite`);
      // camera stays above the floor and outside the actor (never inside a body)
      const d = Math.hypot(s.from.pos[0] - s.from.look[0], s.from.pos[1] - s.from.look[1], s.from.pos[2] - s.from.look[2]);
      assert.ok(d > 0.9, `${dir} ${s.id} camera too close (${d.toFixed(2)} m)`);
      for (let p = 0; p <= 1.0001; p += 0.25) {
        const f = sampleShot(s, s.t0 + (s.t1 - s.t0) * p);
        for (const v of [...f.pos, ...f.look]) assert.ok(Number.isFinite(v));
      }
    }
    assert.ok(Math.abs(prevT - c.plan.scenes[0].end) < 0.05, `${dir}: shots should cover to scene end`);
    // first shot of a story that opens on movement is an establishing shot
    assert.equal(shots[0].type, 'establishing');
  }
});

test('camera director: shot/reverse-shot keeps the camera on the stage-front side of the dialogue line', () => {
  const cfg = storyCfg('story-last-message');
  const c = compileMarkdown(storyMd('story-last-message'), { id: cfg.id, options: cfg.options });
  const Fd = stageFront(c.envs[0]);
  const otsShots = c.tl.tracks.camera.filter((s) => s.type === 'ots');
  assert.ok(otsShots.length >= 3, 'expected several OTS shots');
  // 180-degree rule: every dialogue shot (two-shots and OTS) stays on the stage-front side of the actor-to-actor
  // line. The test is symmetric in the two actors: sign(cross(D, cam - p)) == sign(cross(D, Fd)).
  const sideOfLine = (p, q, camPt) => {
    const D = { x: q.x - p.x, z: q.z - p.z };
    const rel = { x: camPt[0] - p.x, z: camPt[2] - p.z };
    const front = D.x * Fd.z - D.z * Fd.x;
    return Math.sign(D.x * rel.z - D.z * rel.x) * Math.sign(front);
  };
  for (const s of otsShots) {
    const ps = sampleTransform(c.tracks.characters[s.actorId].transform, (s.t0 + s.t1) / 2);
    const pl = sampleTransform(c.tracks.characters[s.listenerId].transform, (s.t0 + s.t1) / 2);
    assert.equal(sideOfLine(ps, pl, s.from.pos), 1, `${s.id}: OTS camera crossed the 180° line`);
    // over-the-shoulder: camera sits just behind the listener and frames the speaker's head
    const dToListener = Math.hypot(s.from.pos[0] - pl.x, s.from.pos[2] - pl.z);
    assert.ok(dToListener > 0.6 && dToListener < 2.2, `${s.id}: OTS camera distance to listener ${dToListener.toFixed(2)} m`);
    assert.ok(Math.hypot(s.from.look[0] - ps.x, s.from.look[2] - ps.z) < 0.4, `${s.id} not aimed at the speaker`);
    // reverse shots alternate the side relative to the axis so the eyeline stays consistent
    assert.ok((ps.x - pl.x) * (s.from.pos[0] - pl.x) + (ps.z - pl.z) * (s.from.pos[2] - pl.z) < 0, `${s.id}: camera is not on the listener side of the speaker`);
  }
  // two-shots frame both actors inside the horizontal FOV (9:16)
  const two = c.tl.tracks.camera.filter((s) => s.type === 'twoShot');
  assert.ok(two.length >= 2);
  for (const s of two) {
    const pa = sampleTransform(c.tracks.characters[s.actorId].transform, (s.t0 + s.t1) / 2);
    const pb = sampleTransform(c.tracks.characters[s.listenerId].transform, (s.t0 + s.t1) / 2);
    assert.equal(sideOfLine(pa, pb, s.from.pos), 1, `${s.id}: two-shot camera crossed the 180° line`);
    const hHalf = Math.atan(Math.tan((s.from.fov * Math.PI) / 360) * (9 / 16));
    const d = Math.hypot(s.from.pos[0] - s.from.look[0], s.from.pos[2] - s.from.look[2]);
    const halfW = Math.tan(hHalf) * d;
    const maxOff = Math.max(Math.abs(pa.x - s.from.look[0]), Math.abs(pb.x - s.from.look[0]));
    assert.ok(maxOff < halfW, `${s.id}: actor outside horizontal frame (${maxOff.toFixed(2)} > ${halfW.toFixed(2)})`);
  }
});

test('camera director: reveal beat pushes in on the hidden subject, propFocus uses the prop camera, face-visible reactions', () => {
  const tmpCfg = storyCfg('story-temple');
  const temple = compileMarkdown(storyMd('story-temple'), { id: 't', options: tmpCfg.options });
  const reveal = temple.tl.tracks.camera.find((s) => s.type === 'reveal' && s.targetId === 'the-hollow-guardian');
  assert.ok(reveal, 'reveal shot missing');
  const d0 = Math.hypot(reveal.from.pos[0] - reveal.from.look[0], reveal.from.pos[2] - reveal.from.look[2]);
  const d1 = Math.hypot(reveal.to.pos[0] - reveal.to.look[0], reveal.to.pos[2] - reveal.to.look[2]);
  assert.ok(d1 < d0, 'reveal should push in');
  assert.ok(reveal.from.fov > reveal.to.fov, 'reveal should tighten FOV');
  const eyes = temple.tl.tracks.camera.find((s) => s.type === 'eyes');
  assert.ok(eyes && eyes.t1 - eyes.t0 > 0.5, 'eyes close-up missing');

  const bCfg = storyCfg('story-last-message');
  const b = compileMarkdown(storyMd('story-last-message'), { id: 'b', options: bCfg.options });
  const pf = b.tl.tracks.camera.find((s) => s.type === 'propFocus');
  assert.ok(pf, 'propFocus shot missing');
  const cam = b.envs[0].camera.propCams.letter;
  assert.ok(cam, 'letter prop camera missing from the room environment');
  assert.ok(Math.hypot(pf.from.pos[0] - cam.posFrom[0], pf.from.pos[2] - cam.posFrom[2]) < 0.05, 'propFocus should start at the prop camera posFrom');
  assert.ok(Math.abs(pf.from.pos[1] - cam.posFrom[1]) < 0.05 && Math.abs(pf.to.pos[1] - cam.posTo[1]) < 0.05, 'propFocus should use the prop camera height');
  assert.ok(pf.to.fov < pf.from.fov, 'propFocus should push in on the prop');

  // Test C: after Ren turns to the railway and the Stranger is revealed, his reaction/emotion shots must face him
  const cCfg = storyCfg('story-final-train');
  const c = compileMarkdown(storyMd('story-final-train'), { id: 'c', options: cCfg.options });
  const react = c.tl.tracks.camera.filter((s) => s.type === 'reaction' && s.actorId === 'ren');
  assert.ok(react.length >= 1, 'Ren reaction shot missing');
  for (const s of react) {
    const p = sampleTransform(c.tracks.characters.ren.transform, (s.t0 + s.t1) / 2);
    const yaw = (p.yaw * Math.PI) / 180;
    const face = { x: Math.sin(yaw), z: Math.cos(yaw) };
    const toCam = { x: s.from.pos[0] - p.x, z: s.from.pos[2] - p.z };
    const dot = (face.x * toCam.x + face.z * toCam.z) / Math.hypot(toCam.x, toCam.z);
    assert.ok(dot > 0.5, `${s.id}: reaction camera sees Ren's back (dot ${dot.toFixed(2)})`);
  }
});

// ---------------------------------------------------------------------------------------------------
// 7. Timeline compiler
// ---------------------------------------------------------------------------------------------------
test('timeline compiler: story timeline shape, tracks, overlays, captions and estimated word timings', () => {
  const cfg = storyCfg('story-last-message');
  const c = compileMarkdown(storyMd('story-last-message'), { id: 'story-last-message', options: cfg.options, music: cfg.music });
  const tl = c.tl;
  assert.equal(tl.kind, 'story-timeline');
  assert.equal(tl.mode, 'story');
  assert.equal(tl.fps, 24);
  assert.equal(tl.width, 1080);
  assert.equal(tl.height, 1920);
  assert.equal(tl.cast.length, 2);
  assert.equal(tl.environments.length, 1);
  assert.ok(tl.tracks.camera.length > 0);
  assert.ok(tl.tracks.characters.elian && tl.tracks.characters.kira);
  for (const tr of Object.values(tl.tracks.characters)) {
    for (const k of ['visible', 'transform', 'clips', 'expressions', 'eyes', 'looks', 'freezes']) assert.ok(Array.isArray(tr[k]), `track missing ${k}`);
  }
  assert.ok(Array.isArray(tl.tracks.vfx));
  assert.equal(tl.tracks.props.length, 1);
  assert.equal(tl.tracks.props[0].kind, 'letter');
  assert.ok(tl.overlays.fadeIn && tl.overlays.fadeOut && tl.overlays.endCard);
  assert.equal(tl.lighting.length, 1);
  assert.ok(tl.contentEnd < tl.duration, 'tail should extend past contentEnd');
  // dialogue lines → captions with words spanning the line
  assert.equal(tl.lines.length, tl.dialogue.length);
  assert.equal(tl.lines.length, 10);
  for (const l of tl.lines) {
    assert.ok(l.end > l.start);
    assert.ok(l.words.length >= 3);
    for (const w of l.words) { assert.ok(w.end >= w.start - 1e-6); assert.ok(w.start >= l.start - 0.2 && w.end <= l.end + 0.2); }
  }
  // offline compile (no TTS voice manifest): every line carries estimated word timings and caption metadata
  assert.equal(tl.stats.dialogueLines, 10);
  assert.equal(tl.stats.scenes, 1);
  assert.equal(tl.stats.unsupportedActions, 0);
  assert.ok(tl.lines.every((l) => l.words.every((w) => w.w && Number.isFinite(w.start) && Number.isFinite(w.end))));
  // captions keep the text's capitalisation for karaoke highlighting; only the CSS uppercases it
  assert.equal(tl.lines[0].words[0].w, 'You');
  assert.equal(tl.lines[0].text, 'You came back sooner than I expected.');
  // JSON serialisable + no NaN/Infinity anywhere
  const s = JSON.stringify(tl, (k, v) => { if (typeof v === 'number' && !Number.isFinite(v)) throw new Error(`non-finite at ${k}`); return v; });
  assert.ok(s.length > 1000);
});

test('timeline compiler: estimateWords is proportional, word-order preserving, bounded', () => {
  const words = estimateWords('One two three four five six', 10, 3);
  assert.equal(words.length, 6);
  assert.equal(words[0].w, 'One');
  assert.equal(words[5].w, 'six');
  assert.ok(Math.abs(words[0].start - 10) < 1e-6);
  assert.ok(Math.abs(words[words.length - 1].end - 13) < 1e-6);
  for (let i = 1; i < words.length; i++) assert.ok(words[i].start >= words[i - 1].start);
  assert.equal(estimateWords('', 0, 2).length, 0);
});

// ---------------------------------------------------------------------------------------------------
// 8. Determinism
// ---------------------------------------------------------------------------------------------------
test('determinism: compiling twice gives byte-identical IR, plan, tracks, shots and timeline', () => {
  for (const dir of ['story-temple', 'story-last-message', 'story-final-train']) {
    const cfg = storyCfg(dir);
    const md = storyMd(dir);
    const a = compileMarkdown(md, { id: dir, options: cfg.options, music: cfg.music });
    const b = compileMarkdown(md, { id: dir, options: cfg.options, music: cfg.music });
    assert.equal(JSON.stringify(a.ir), JSON.stringify(b.ir), `${dir}: IR differs`);
    assert.equal(JSON.stringify(a.plan), JSON.stringify(b.plan), `${dir}: plan differs`);
    assert.equal(JSON.stringify(a.tracks), JSON.stringify(b.tracks), `${dir}: tracks differ`);
    assert.equal(JSON.stringify(a.cam.shots), JSON.stringify(b.cam.shots), `${dir}: shots differ`);
    assert.equal(JSON.stringify(a.tl), JSON.stringify(b.tl), `${dir}: timeline differs`);
  }
});

test('determinism: sampling order never changes state (times 0,5,10,3,8,1 then reordered)', () => {
  const cfg = storyCfg('story-temple');
  const c = compileMarkdown(storyMd('story-temple'), { id: 'story-temple', options: cfg.options });
  const times = [0, 5, 10, 3, 8, 1];
  const orders = [times, [10, 8, 5, 3, 1, 0], [3, 1, 10, 0, 8, 5], [1, 3, 5, 8, 10, 0]];
  const probe = (t) => {
    const out = { camera: sampleShot(c.tl.tracks.camera.find((s) => t >= s.t0 && t < s.t1) || c.tl.tracks.camera[c.tl.tracks.camera.length - 1], t), actors: {} };
    for (const [id, tr] of Object.entries(c.tl.tracks.characters)) {
      const p = sampleTransform(tr.transform, t);
      out.actors[id] = {
        x: p.x, y: p.y, z: p.z, yaw: p.yaw,
        visible: inWindows(tr.visible, t),
        clip: clipAtTrack(tr.clips, t)?.clip || null,
        expr: expressionAt(tr.expressions, t).expression,
        eyes: valueAt(tr.eyes, t, 0),
      };
    }
    return out;
  };
  const ref = {}; for (const t of orders[0]) ref[t] = JSON.stringify(probe(t));
  for (const order of orders) for (const t of order) assert.equal(JSON.stringify(probe(t)), ref[t], `state at t=${t} changed with sampling order`);
});

test('determinism: three test stories compile with zero errors and zero unknown sentences', () => {
  for (const dir of ['story-temple', 'story-last-message', 'story-final-train']) {
    const cfg = storyCfg(dir);
    const c = compileMarkdown(storyMd(dir), { id: dir, options: cfg.options, music: cfg.music });
    assert.equal(c.validation.ok, true, `${dir}: validation failed ${JSON.stringify(c.validation.errors)}`);
    assert.equal(c.ir.diagnostics.unknown.length, 0, `${dir}: unknown sentences ${JSON.stringify(c.ir.diagnostics.unknown)}`);
    assert.equal(c.diagnostics.filter((d) => d.level === 'error').length, 0, `${dir}: ${JSON.stringify(c.diagnostics.filter((d) => d.level === 'error'))}`);
    assert.equal(c.plan.unsupported.length, 0, `${dir}: unexpected unsupported actions`);
    assert.ok(c.plan.duration > 10 && c.plan.duration < 120, `${dir}: duration out of range (${c.plan.duration})`);
  }
});

// ---------------------------------------------------------------------------------------------------
// 10. Multi-scene episode: "The Kingdom Without a Sun" (new presets, environments, narrator VO, endHold)
// ---------------------------------------------------------------------------------------------------
test('episode: "The Kingdom Without a Sun" compiles as a 3-scene story with zero errors/unknowns', () => {
  const dir = 'story-sunless-kingdom';
  const cfg = storyCfg(dir);
  const md = storyMd(dir);
  const c = compileMarkdown(md, { id: dir, options: cfg.options, music: cfg.music });
  assert.equal(c.validation.ok, true);
  assert.equal(c.ir.diagnostics.unknown.length, 0, JSON.stringify(c.ir.diagnostics.unknown));
  assert.equal(c.diagnostics.filter((d) => d.level === 'error' || d.level === 'warning').length, 0, JSON.stringify(c.diagnostics.filter((d) => d.level !== 'info')));
  assert.equal(c.plan.unsupported.length, 0);
  assert.equal(c.tl.stats.scenes, 3);
  assert.deepEqual(c.envs.map((e) => e.type), ['sunless_kingdom', 'throne_hall', 'underground_chamber']);
  assert.deepEqual(c.envs.map((e) => e.time), ['night', 'night', 'night']);
  // cast: inline `preset:` honoured (traveler / king / keeper / warden), accessories resolved from the description
  const byId = Object.fromEntries(c.rc.cast.map((x) => [x.id, x]));
  assert.equal(byId.tarin.presetId, 'traveler'); assert.equal(byId.tarin.generated, false);
  assert.equal(byId['the-blind-king'].presetId, 'king');
  assert.ok(byId['the-blind-king'].def.outfit.crown && byId['the-blind-king'].def.outfit.beard && byId['the-blind-king'].def.outfit.blindfold, 'blind king accessories missing');
  assert.equal(byId['the-keeper'].presetId, 'keeper');
  assert.equal(byId['the-sun-warden'].presetId, 'warden');
  assert.ok(byId['the-sun-warden'].scale >= 1.7 && byId['the-sun-warden'].def.outfit.hornColor, 'warden should be a horned giant');
  // environment features come from the setting text
  assert.ok(c.envs[0].features.includes('sun_monument') && c.envs[0].features.includes('citadel_gate'));
  assert.ok(c.envs[1].features.includes('throne') && c.envs[1].features.includes('tall_windows'));
  assert.ok(c.envs[2].features.includes('artificial_sun') && c.envs[2].features.includes('stone_stairs'));
  // narrator lines are voice-over beats (no narrator character in the cast)
  const vo = c.plan.scenes.flatMap((s) => s.beats).filter((b) => b.type === 'voiceover');
  assert.equal(vo.length, 3);
  assert.equal(c.ir.cast.some((x) => /narrator/i.test(x.id)), false);
  assert.equal(c.tl.dialogue.filter((l) => l.who === 'narrator').length, 3);
  // the episode ends on the creature opening its eyes and holds that final frame for `endHold`
  const last = c.plan.scenes[2].beats[c.plan.scenes[2].beats.length - 1];
  assert.equal(last.action, 'OPEN_EYES');
  assert.ok(Math.abs((c.plan.contentEnd - c.plan.scenes[2].end) - 2.2) < 1e-6, 'endHold should extend contentEnd by 2.2s');
  const wardenVis = c.tracks.characters['the-sun-warden'].visible;
  assert.ok(wardenVis.some((w) => w.t1 >= c.plan.contentEnd - 1e-6), 'the Warden must stay visible through endHold');
  // scene transitions: every later scene fades in only after the previous fade-out has ended
  const tr = c.tl.overlays.transitions;
  for (const [a, b] of [['scene_1', 'scene_2'], ['scene_2', 'scene_3']]) {
    const fo = tr.find((x) => x.type === 'fadeOut' && x.sceneId === a);
    const fi = tr.find((x) => x.type === 'fadeIn' && x.sceneId === b);
    assert.ok(fo && fi && fi.at >= fo.at + fo.duration - 1e-6, `${a} -> ${b}: fade-in overlaps fade-out`);
  }
});

test('environment registry: sunless_kingdom + throne_hall resolve with core anchors; optional features stay opt-in', () => {
  for (const type of ['sunless_kingdom', 'throne_hall']) {
    const env = resolveEnvironment({ id: 'e', type, time: 'night' }, 0);
    assert.equal(env.type, type);
    for (const k of ['spawn', 'entry', 'slot0', 'far', 'center']) assert.ok(env.anchors[k], `${type} missing anchor ${k}`);
    assert.equal(env.camera.establish.posFrom.length, 3);
    assert.equal(env.camera.establish.fov.length, 2);
  }
  assert.equal(findEnvironmentByText('a dark kingdom square with a broken sundial').type, 'sunless_kingdom');
  assert.equal(findEnvironmentByText('the old throne hall of the palace at night with tall windows').type, 'throne_hall');
  assert.equal(resolveEnvironment({ id: 'e', type: 'underground_chamber', time: 'night' }, 0).features.includes('artificial_sun'), false);
});

test('camera director: OTS frames a seated speaker at seated head height and stays clear of the listener', () => {
  const cfg = storyCfg('story-sunless-kingdom');
  const c = compileMarkdown(storyMd('story-sunless-kingdom'), { id: 'story-sunless-kingdom', options: cfg.options, music: cfg.music });
  const kingScale = c.rc.cast.find((x) => x.id === 'the-blind-king').scale;
  const otsKing = c.cam.shots.filter((s) => s.type === 'ots' && s.targetId === 'the-blind-king');
  assert.ok(otsKing.length >= 2, 'expected OTS shots on the seated king');
  for (const s of otsKing) {
    assert.ok(s.from.look[1] < 1.683 * kingScale - 0.2, `OTS on seated king looks too high (${s.from.look[1]})`);
    assert.ok(s.from.pos[1] < 1.58 * 0.99 - 0.1, `OTS camera height should drop for a seated speaker (${s.from.pos[1]})`);
  }
  // Markdown `Narrator: "..."` lines become voiceover events and never create a narrator cast member
  const mini = interpretStory({ text: '# Mini\n\nCast:\n- Tarin: a young wanderer (preset: traveler)\n\n## One\n\nSetting: a dark kingdom square at night.\n\n- Narrator: "A hundred years ago, the sun vanished."\n- Tarin enters the kingdom square.\n- The Keeper approaches Tarin.\n', sourceName: 'Mini' });
  assert.equal(mini.cast.some((x) => /narrator/i.test(x.id)), false);
  const miniEv = mini.scenes[0].events;
  assert.equal(miniEv.filter((e) => e.type === 'voiceover').length, 1);
  assert.equal(miniEv.find((e) => e.type === 'voiceover').text, 'A hundred years ago, the sun vanished.');
  // a new, undeclared actor mentioned in an action becomes an implicit cast member referenced by the pronoun rule
  assert.ok(mini.cast.some((x) => x.id === 'the-keeper' || x.id === 'keeper'));
});
