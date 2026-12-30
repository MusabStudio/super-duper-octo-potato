# Project Zero 4.0 — Story-to-Animation Director (architecture)

PZ4.0 adds a reusable, data-driven **story compiler** on top of the PZ3.0 anime layer. A plain-text /
Markdown / JSON story is compiled into a Story IR, a scene/choreography plan, a camera plan and a
deterministic multi-track timeline, then played by a separate story runtime (`engine/story.html` +
`engine/story.js`) and rendered with the existing Chromium + ffmpeg pipeline.

Everything is local and procedural: no paid APIs, cloud calls, AI video generators, downloaded LLMs or
assets. Nothing in PZ4.0 is hardcoded per story - the three single-scene test stories and the three-scene
Episode 1 (`story-sunless-kingdom`) are just data files.

## Design laws

- `window.__seek(t)` / `window.__probe(t)` remain **pure functions of time**. All track sampling, VFX
  positions, caption DOM, overlay opacity, lighting and character state are resolved from `t` alone; no
  state is carried between frames or calls. Verified in a real browser by `tools/determinism.mjs`.
- Compiler modules under `engine/director/**` (except `runtime/`) are pure ESM with **no `three` imports**,
  so they run in Node (unit tests, CLI) and in the browser (runtime imports the same pure samplers).
- One character builder: `CharacterBuilder` from PZ3.0 (`engine/anime/character/`). PZ4 adds preset
  definitions (`presets/characters.js`) and an accessory helper (`extras.js`) — no second builder.
- Unsupported capabilities are reported, never faked: the action registry marks them
  `support: 'unsupported'` with a reason + suggestion; the validator emits a suggestion, the planner drops
  the beat and records it in `plan.unsupported` with a warning.
- Old paths (R6 `engine/main.js`, `engine/scene/cityfilm.js`, `anime_veyr_demo`) are untouched in
  behaviour. `engine/story.html` is selected only when `episode.json` has `"mode": "story"`.

## Pipeline

```
story.md / .txt / .json
  │  tools/story.mjs compile
  ▼
story-interpreter (parser → entities → dialogue → actions → emotions → resolver)   engine/director/story-interpreter/
  ▼  Story IR (project, cast, environments, props, scenes, audio, directorialStyle, diagnostics)
story-ir/validator.js                                                              Story IR validation
  ▼
characters/resolver.js  +  environments/resolver.js                                presets, voices, rig caps, env features
  ▼
scene-planner/planner.js                                                           staging + ordered beats (drops unsupported)
  ▼
choreography/choreographer.js                                                      per-character tracks (transform, clips, face, eyes, gaze, looks, freezes)
  ▼
camera-director/director.js                                                        one shot per beat (shots/reverse-shot, reveals, tracking, prop focus)
  ▼
timeline/compiler.js                                                               deterministic timeline (cast defs, env, tracks, dialogue, sfx, vfx, overlays, lighting, music)
  ▼
episode.json → tools/film_voice.mjs (Kokoro TTS + music/SFX mix → audio/mix.wav + manifest)  → recompile dialogue starts with real audio durations (fixed-point, up to 4 passes)
  ▼
timeline.json (kind: "story-timeline")  →  engine/story.html (headless Chromium)  →  tools/render.mjs  →  MP4
```

### Story IR

```
{
  version: "4.0",
  project: { title, duration, style, fps, aspectRatio, tag, source, format, tts?, voice?, voiceSpeed? },
  cast: [{ id, name, description, archetype, preset, voice, defaultExpression, personality, appearance, implicit }],
  environments: [{ id, type, time, features[], atmosphere[], lighting{mood,primaryColor}, props[], camera?, anchors? }],
  props: [{ id, kind, name, anchor?, environmentId?, sourceText }],
  scenes: [{ id, title, environmentId, characters[], events[], dialogue[], camera?, lighting?, sound?, transitions? }],
  audio: { music: { style, gain } },
  directorialStyle: { cameraRules, continuity, framing, pacing },
  diagnostics: { notes, ambiguities, unknown, unsupportedInterpretations, validation }
}
```

Scene events carry `{ id, type, actorId?, targetId?, action?, emotion?, props?, camera?, sourceText }`; types are
`action | emotion | dialogue | presence | prop | sound | camera | environment | voiceover | unknown`.
They are the editor-friendly IR: hand-editing `story-ir.json` and recompiling is supported.

### Interpreter

- Markdown: `# Title`, `Cast:` bullets (`- Name: description (preset: x, voice: y)`), `## Scene` headings,
  `Setting:` / `Environment:` lines, `- beat` items. Plain text works too. JSON scripts
  (`{ title, characters, environment, lines|beats, music }`), `{ story, ... }` and existing `episode.json`
  (episode or cinematic) inputs are accepted.
- Cast presets/voices can be written inline (`preset: kael, voice: am_fenrir`) or as JSON fields; archetype
  nouns in descriptions become aliases. Unused mentions become implicit cast members.
- Narration patterns cover the action vocabulary (movement, body, reactions, cinematic, camera directives
  such as "the camera slowly reveals X" / "the camera focuses on the letter on the table", sounds such as
  "hears a distant train horn", props such as "the letter rests on the table", presence such as "lurks in
  the shadows at the far end"). Dialogue: `Name: "line"`, `"line" Name said`, JSON `{ who, text }`.
- Additional patterns added for Episode 1: `Narrator: "line"` (also `voiceover:` / `voice over:`) is a
  **voiceover** beat spoken with the narrator voice and never creates a narrator cast member; seated
  presence (`X sits on the throne`) places the actor at that anchor; `tolls / chimes / clangs / booms`
  are sound verbs (`bell` maps to the bell SFX); `looks up at ...` is LOOK_UP. An inline `preset: <id>`
  in a Markdown cast bullet is now honoured by the cast resolver as an explicit preset (previously only
  JSON `preset` fields were explicit, so archetype guessing could override it).
- Anything not understood becomes an `unknown` event **and** is reported (validator warning
  `UNRECOGNIZED_SENTENCE`, `ir.diagnostics.unknown`) - never silently dropped.

### Action registry (`engine/director/actions/registry.js`)

60 actions in the documented vocabulary, plus `OPEN_EYES` (creature reveal) and `SOUND_*` beat types.

| Support | Actions |
|---|---|
| **Supported** | ENTER, EXIT, WALK, RUN, APPROACH, RETREAT, STOP, TURN, FOLLOW, MOVE_TO, LOOK_AT, LOOK_AWAY, STAND, SIT, CROUCH, KNEEL, JUMP, LAND, LEAN, POINT, REACH, WAVE, RAISE_HAND, LOWER_HAND, OPEN_EYES, APPROACH_OBJECT, SURPRISE, FEAR, ANGER, CONFUSION, SADNESS, RELIEF, DETERMINATION, CURIOSITY, SUSPICION, DRAMATIC_ENTRANCE, SLOW_TURN, SLOW_WALK, FREEZE_IN_PLACE, LOOK_UP, LOOK_BEHIND, REVEAL, APPROACH_CAMERA, BLOCK, DASH, DODGE |
| **Unsupported** (dropped + reported) | PICK_UP, DROP, HOLD, PLACE, OPEN, CLOSE, TOUCH, INTERACT_WITH, EVADE, ENERGY_CHARGE, ENERGY_RELEASE, IMPACT_REACTION, FALL, RECOVERY |

Unsupported reasons are rig-level facts: no hand-target IK / object attachment / object state machine,
no combat or energy state, no ragdoll/prone pose. Each has a concrete suggestion (e.g. `PICK_UP` → use
`REACH` and stage the item). `tests/` asserts that every unsupported entry has reason + suggestion and that
the planner never emits a beat for one.

Rig capability audit (`characters/capabilities.js`): presets list what the segmented rig lacks
(`handTarget, objectInteraction, fingerBones, skinnedMesh, footIK`) in `capabilities-report.json`.

### Characters (`characters/`, `engine/anime/character/presets/characters.js`, `extras.js`)

Presets (all built with `CharacterBuilder`, so toon shader + outline are reused):
`veyr`, `kira`, `kael` (wandering warrior — cape, shoulder guards), `elian` (young man, brown hair),
`ren` (protagonist — teal/cream jacket, headphones), `stranger` (tall figure, dark coat, red eyes),
`creature` (towering horned ancient guardian, teal eyes, scale 1.7), `traveler` (young wanderer: sand
coat, cape, rust scarf), `king` (old monarch: indigo/gold coat, crown, long white beard, blindfold),
`keeper` (silent hooded guardian: dark green cloak, brass trim, amber eyes), `warden` (colossal bronze
guardian: golden horns, gold pauldrons, burning amber eyes, preset scale 1.9). Voices: Kokoro ids
resolved per preset/character description. Unknown preset names fall back to a generated definition
(reported). Optional accessories in `extras.js` (all parented through `CharacterBuilder.attachParts`):
`cape`, `scarf`, `pauldrons`, `horns`, `crown` (band + spikes + gem), `beard` (tapered sheet + moustache
bar) and `blindfold` (open cylinder band across the eyes + knot tails); description words (`crown`,
`beard`, `blindfold`, `glowing amber eyes`, `golden horns`, ...) feed them through
`appearanceFromDescription` / `applyAppearance`.

### Environments (`environments/registry.js`, `resolver.js`, `runtime/environments.js`)

Eight deterministic procedural sets: `temple` (ancient ruins, broken pillars, large glyph door, altar,
runes, cubicle mist/dust), `interior_room` (window, table, chair, lamp, letter prop), `train_station`
(tracks, platform, canopy, bench, station sign, lamps, fog/mist), `city_street`, `forest_clearing`,
`underground_chamber`, `sunless_kingdom` (dark kingdom square: citadel wall + iron-bound gate with a
hollow gold sun emblem, flanking towers, old houses with a few dim windows, a broken bronze sundial ring
on a pedestal, tattered crimson/gold banners that sway, cold blue braziers with flicker, moon, drifting
fog/mist, plus opt-in `artificial_sun` / `stone_stairs` built only when the setting sentence mentions
them: giant golden orb on a stone pedestal, three orbiting armillary rings, four ceiling chains, layered
glow sprites, warm floor pool, beam and two warm point lights, with the old blue rift glow/shaft reduced
or removed so gold dominates) and `throne_hall` (old stone hall: colonnade, two tall moon-textured
windows with cold light shafts and mullions, banners on back/side walls, a stone throne with low
backrest + armrests + floating gold sun ring on a slim iron rod, two candle stands, dust/mist). Each has
anchors (`spawn`, `entry`, `slot0`, `slot1`, `center`, `far`, `entrance`,
`window`, `table`, `rail`, …), camera presets (establishing, prop cameras, interaction) and a feature
registry (`broken_pillars`, `large_entrance`, `fog`, `dust`, `window`, `table`, `chair`, `tracks`, …)
mapped from the story's setting sentence. Time presets: `day | dusk | night`. Static geometry is merged
per material; lights are tuned so point lights never sit within ~1 m of character heads (toon skin
blows out past the bloom threshold).

### Scene planner / choreography

`planStory({ ir, resolvedCast, environments, voice, options })` → `plan = { title, fps, duration, cast,
environments, scenes[], sfx[], vfx[], unsupported[], dialogue[] }`. Each scene has `staging.actors`
(initial position, facing, hidden flag, slot/hint) and an ordered, non-overlapping `beats[]`
(`move | state | gesture | reaction | emotion | dialogue | camera | sound | prop`). Supported choice
includes: actors starting off-stage with no ENTER stay hidden; camera reveals un-hide the subject at the
beat start; `MOVE_SPEEDS` equals the runtime `CLIP_SPEEDS` (walk 1.16 m/s, run 3.36 m/s) so feet do not
slide; dialogue lines alternate speakers with a listener; STT/estimated speech durations set beat length.

Options: `tail` (seconds after the content for fade/end card), `sceneGap`, `leadIn`, `dialoguePad` and
`endHold` (extra seconds that keep the final beat's last frame on screen before the fade-out / end card;
the choreographer keeps the final scene's actors and clips alive through the hold, e.g. Episode 1 ends on
a 2.2 s hold of the Warden's opening eyes).

`choreograph(plan)` produces per-character tracks: `visible` windows, `transform` keys (x, z, yaw, y),
`clips` segments with blend/timeScale, `expressions` (fade), `eyes` (1 closed → 0 open; `OPEN_EYES`
holds closed ~0.2 s into the close-up then opens), `looks` (gaze/turn windows), `freezes`. All samplers
live in `core/tracks.js` (shared by Node and browser): `sampleTransform`, `clipAtTrack`, `expressionAt`,
`valueAt`, `inWindows`.

### Camera director (`camera-director/director.js`)

One shot per beat: `establishing`, `tracking` (follow/walk/run/retreat), `tension` (sound beats on the
listener), `medium`, `reaction`, `reveal` (push-in + FOV tighten on the subject), `eyes`, `propFocus`
(uses the environment's prop camera), `twoShot`, `ots` (over-the-shoulder dialogue), `look`. Rules:
- 9:16 safe framing; camera never inside a body; dialogue shots stay on the stage-front side of the
  actor axis (180° rule — OTS perpendicular offsets always point to the stage-front side; `sideSign`
  only changes how tight the OTS is, it never crosses the line).
- `actorShot` supports `preferFace`: when the actor's settled yaw faces away from stage-front, the camera
  is placed on the actor's facing side with one direction for the whole shot (no orbiting during a TURN),
  so reactions/emotions/sound-tension/gesture/close-up/TURN shots show the face.
- Reveal beats on a hidden subject start on a hidden actor and cut to the push-in; prop focus cuts to a
  close-up of the prop (letter) using the prop camera; camera shake is a deterministic hash of shot index
  and `t`.
- Seated speakers: `ots()` lowers its look target and camera by the pose clip's root drop (`sit` 0.435 m,
  `kneel`/`crouch` 0.4 m, times the actor's scale) and widens the lateral offset to at least 0.56, so a
  seated monarch is framed at real head height and the sightline clears the listener's shoulder. The
  `throne_hall` throne therefore has a low backrest (no tall slab behind a seated speaker).
- Blocking notes: `two-shot` framing looks along the stage-front axis from the midpoint, so two speakers
  read best when they are offset laterally (Episode 1 approaches the Keeper / the King diagonally from a
  side entry anchor instead of head-on, which also keeps the approach tracking camera from passing the
  listener).

### Timeline compiler (`timeline/compiler.js`)

`compileTimeline({ ir, plan, tracks, shots, voice, diagnostics })` emits `kind: "story-timeline"`:
cast defs (resolved preset JSON), environments, `tracks.characters`, `tracks.camera`, `tracks.vfx`,
`tracks.props`, `tracks.sfx`, `dialogue`, `lines` (captions with word timings), `sfx`, `lighting`,
`overlays` (fadeIn/fadeOut/endCard/tag), `music`, `stats`. Real TTS durations replace estimates when the
voice manifest is supplied; otherwise deterministic word estimates are used. Dialogue word timings for
Kokoro are interpolated inside the real line duration (Kokoro has no word-level timestamps) — reported
honestly in `stats.voiceWordTimingsEstimated` and `out/report.md`.

Scene transitions (multi-scene stories): the first scene fades in from black; each later scene's
`fadeIn` starts exactly when the previous scene's 0.45 s `fadeOut` ends, and the runtime overlay code
keeps the screen black between a scene's fade-out and the next scene's fade-in (single-scene fade
behaviour is unchanged). The active environment, lighting rig and sky switch at each scene start.

### Story runtime (`engine/story.html`, `engine/story.js`)

Loads `episode.json` + `timeline.json` relative to the episode dir; builds `CharacterBuilder` actors from
`timeline.cast[].def`, environment runtimes and VFX runtime; composes MSAA HDR → UnrealBloom → OutputPass;
karaoke captions reuse `engine/scene/captions.js`; lip-sync / blinks / gaze / listener nods / secondary
motion are pure functions of `t`. Exposes `window.__seek(t)`, `window.__probe(t)` (state fingerprint
returned after apply: camera, bloom, DOM overlays + caption DOM hash, VFX visibility/positions, all actor
roots + key bone quaternions), `window.__sceneStats(t)` (main-scene draw calls/triangles for reports),
`__renderer`, `__scene`, `__duration`, `__fps`, `__info`, `__ready`.

Determinism fixes found by the browser check: hidden actors are still fully sampled (root + bones) so a
hidden actor never keeps a stale transform from a previously probed time; inactive VFX always resolve
their position; captions apply full deterministic state (display/opacity/transform/classes) to every chunk
and span on every call; the probe also fingerprints the caption DOM. `tools/determinism.mjs` probes
`[0,5,10,3,8,1]` in 5 orders (original, reversed, rotated, evens-then-odds, sorted) plus a repeat-call
check and requires byte-identical JSON per timestamp.

### Performance profiles, reveal patterns, VFX

- **VFX registry** (`vfx/registry.js`, runtime `runtime/vfx.js`): 12 presets — `mist`, `dust`, `rain`,
  `sparks`, `glow`, `energyAura`, `lightBurst`, `groundRipple`, `magicCircle`, `crack`, `shockwave`,
  `screenFlash` — all implemented procedurally; `energyAura`, `magicCircle`, `crack`, `shockwave` are
  flagged `approximation: true` in the registry (shockwave is a stylised ring + sphere pulse, not physics).
  Auto VFX: `mist` on `reveal` VFX directives, `glow` (small, 0.075 × scale radius at eye height) on
  `OPEN_EYES`.
- **Reveal**: generic cinematic reveal shot (push-in + FOV tighten, slow tilt on hidden subjects, eyes
  close-up for `OPEN_EYES`, prop focus for props, slow reveal for "the camera slowly reveals X"). There
  are not three separately typed reveal-pattern presets.
- **Performance profiles**: `personality` is parsed/resolved and stored on cast/plan (`calm | nervous |
  confident | fearful | curious | suspicious | angry | sad | surprised` are accepted values), but the
  runtime does not yet apply distinct per-personality timing/camera tables — expression comes from
  emotion beats/reactions and the expression library, timing from beat durations. This is partial and
  listed under limitations.

### Audio / dialogue

`tools/film_voice.mjs` is reused unchanged in flow: `tools/story.mjs compile` writes `episode.json`
(`mode: "story"`, `lines[]` with speaker ids/voices/speeds, `fx[]`, `music`) and runs it. Kokoro lines are
cached by id in `audio/lines/tts.json`; `tools/audio_mix.py` places narration + music bed + SFX. New
procedural numpy SFX added for PZ4: `fx_horn`, `train_horn`, `steps`, `roar`, `whisper`, `whoosh`,
`rumble`. Dialogue lines are lip-synced from the word timings, drive speaker expression/brow/head motion,
listeners nod/react to speech, and mouths close after speech (`mouthFor` → 0). Audio cues from the
timeline (train horn, rumble, whoosh) trigger listening beats/camera tension shots via the planner.

## AI authoring CLI (`tools/pz.mjs`, `engine/director/authoring/*`)

An optional prompt-to-episode layer on top of the compiler (documented in `docs/PROJECT_ZERO_AI_CLI.md`):

```
prompt -> system prompt from the live registries -> chat model (local server or custom OpenAI-compatible API)
       -> extract Markdown -> preflight (interpretStory -> validateStoryIR -> resolveCast -> resolveEnvironment -> planStory)
       -> repair passes (max 2 by default) -> episodes/<slug>/{story.md, story.json, generation.json}
       -> tools/story.mjs compile -> optional stills -> optional render
```

- `authoring/providers.js` (pure, Node-safe): `PROVIDER_PRESETS` (ollama / lmstudio / llamacpp / opencode-go /
  custom), `normalizeProvider`, `normalizeConfig`, `configForSave`, `publicProvider` (no key; `apiKeySet`;
  sensitive headers masked), `maskSecret`, `looksLikeSecret` (a key-like string typed as a label is
  replaced by the default label), `normalizeHeaders` (custom `headers` map; Authorization / Content-Type /
  Content-Length / Host / Connection / Accept-Encoding / Transfer-Encoding are reserved and ignored),
  `resolveApiKey` (`apiKeyEnv` env var wins over the stored key), `effectiveFlavor`
  (`auto` → native ollama only for `:11434` URLs without `/v1`), `chatEndpoint`, `isOpenCodeGo`,
  `newSessionId`, `PZ_USER_AGENT = 'project-zero-ai/0.2.0'`, `buildChatRequest` (OpenAI
  `POST <base>/chat/completions` with Bearer header only if a key exists; native Ollama `POST <base>/api/chat`
  with `options.num_predict`; every request sends the project-zero User-Agent; OpenCode Go endpoints also get
  `x-opencode-session: <conversation id>` — the same id across draft + repair passes, a fresh one per
  `provider test`), `extractChatText` (OpenAI string / content parts / legacy text / Ollama
  `message.content` / `response`), `chatCompletion` (timeout via AbortController, `ProviderError` kinds
  config|network|timeout|auth|http|bad-response|empty with friendly messages; HTTP 400 hints at custom
  `--header` / the automatic OpenCode session header), `listModels` (GET `/models`, fallback Ollama
  `/api/tags`; same headers).
- `authoring/prompt.js`: `buildSystemPrompt()` is generated from `ENVIRONMENTS`, `listPresets()`,
  `KOKORO_VOICES`, `UNSUPPORTED_ACTIONS`; it states the format law, cast bullet syntax, beat grammar
  (staging, movement, body, reactions, sounds, camera, dialogue/narrator VO), pacing values, an
  originality/safety rule and a worked example that compiles with 0 diagnostics (asserted in tests).
  `buildUserPrompt`, `buildRepairPrompt`, `buildTestMessages`.
- `authoring/draft.js`: `extractStoryMarkdown` (fenced block / preamble / CRLF), `titleFromMarkdown`,
  `slugFromTitle`, `preflightStory` (runs the real chain offline, collects problems: unknown sentences,
  unsupported actions dropped by the planner with the exact sentence, other non-info diagnostics; stats),
  `formatProblems`.
- `tools/pz.mjs`: settings file `config/providers.json` (git-ignored; `--config` / `PZ_CONFIG`), commands
  `create`/bare prompt, `provider list|add|set|default|remove|test|models|show`, `settings show|set|path`,
  `episodes`, and the interactive studio (`menu`: create, providers & settings wizards, compile / stills /
  render / report / preview existing episodes). Generated `story.json` carries title, tag, fps, music
  (+gain per style), `options.tail` / `options.endHold`; `generation.json` records provider, model,
  per-pass timings/usage/problem counts and the remaining problems (never API keys).
- Tests (`tests/authoring-cli.test.mjs`, 20): config/masking/secret hygiene, request building both flavours, response
  extraction, prompt contents + example validity, preflight problem reporting, mock local HTTP servers
  (chat success, 401/404/400/empty/non-JSON, connection refused, timeout, model listing + Ollama
  fallback), OpenCode Go automatic `x-opencode-session` + User-Agent (stable across passes), custom
  `--header` merging/reserved names/label secret repair, CLI provider/settings commands (non-secret
  output), `provider test|models`, `create` with repair loop (bad draft → repair prompt contains the exact
  sentences → clean final), `--no-repair`, overwrite protection / unique folders, missing-provider
  guidance, dead-port error guidance, and a full `create --compile` run through the real engine pipeline
  into a temp episodes dir. The OpenCode Go provider was also verified against the live endpoint
  (`deepseek-v4.1-flash`: provider test OK in ~1.3 s; a real one-scene story generated in one pass with
  0 preflight problems in ~13 s, 4341 prompt / 2155 completion tokens incl. reasoning).

## CLI (`tools/story.mjs`)

| Command | What it does |
|---|---|
| `npm run story:compile -- <dir> [--force] [--no-tts] [--no-mix]` | interpret → resolve → plan → TTS/mix → fixed-point recompile → write outputs |
| `npm run story:plan -- <dir>` | offline plan (no TTS/audio), prints beats/shots/diagnostics |
| `npm run story:validate -- <dir>` | Story IR validation + capability audit (no files written) |
| `npm run story:preview -- <dir>` | compiled story in the browser with audio (local HTTP server) |
| `npm run story:render -- <dir> [-- ...render flags]` | full MP4 (delegates to `tools/render.mjs`; default NVIDIA, 1080×1920, 24 fps, CDP-JPEG q92, preset fast) |
| `npm run story:stills -- <dir> --times a,b,c --scale 0.5` | contact sheet for QA |
| `npm run story:report -- <dir> [--no-probe] [--at t]` | measured report → `out/report.md` |
| `npm test` | 30 Node unit/integration tests (`tests/story-director.test.mjs`) |
| `npm run test:determinism -- <dir>` | browser determinism check (`tools/determinism.mjs`) |

Per-episode layout (`episodes/<slug>/`): `story.md`, optional `story.json` (overrides: id, options,
music, tail), compiled `story-ir.json`, `scene-plan.json`, `capabilities-report.json`, `episode.json`,
`timeline.json`, `timeline/story-timeline.json`, `characters/cast.json`, `audio/{mix.wav,lines/}`,
`out/{<slug>.mp4,stills/,report.md,bench.json,determinism.json}`.

## Test stories (all Markdown, same generic pipeline)

| | **TEST A — The Abandoned Temple** | **TEST B — The Last Message** | **TEST C — The Final Train** |
|---|---|---|---|
| Folder | `episodes/story-temple` | `episodes/story-last-message` | `episodes/story-final-train` |
| Genre / env | mystery-fantasy, `temple@night` | emotional drama, `interior_room@dusk` | suspense, `train_station@night` |
| Cast | Kael (`kael`), The Hollow Guardian (`creature`) | Elian (`elian`), Kira (`kira`) | Ren (`ren`), The Stranger (`stranger`) |
| Story beats | approach → enter → walk → sound → stop → turn → reveal (eyes open) → fear → retreat | A enters, B by window, approach, 10 dialogue lines, B sad, letter focus, Kira reveal | run to platform → slow stop → horn/rumble → look → slow reveal of figure → fear → retreat |
| Scenes / beats / shots | 1 / 11 / 11 | 1 / 16 / 16 | 1 / 9 / 9 |
| Dialogue lines / SFX / VFX / props | 0 / 2 / 2 / 0 | 10 / 0 / 1 / 1 (`letter`) | 0 / 3 / 1 / 0 |
| Duration (content) | 27.146 s (23.746 s) | 45.041 s (41.441 s) | 21.757 s (18.157 s) |
| Diagnostics | 0 errors, 0 warnings, 0 suggestions, 0 unknown, 0 unsupported | same | same |

### Episode 1 - The Kingdom Without a Sun (`episodes/story-sunless-kingdom`, multi-scene)

First episode of an original mini-series, written as one Markdown story with three `##` scenes and
compiled by the same generic pipeline (no story-specific code):

| | Scene 1 - The Sunless Kingdom | Scene 2 - The Blind King | Scene 3 - The Chamber Below |
|---|---|---|---|
| Environment | `sunless_kingdom` @ night | `throne_hall` @ night | `underground_chamber` @ night + `artificial_sun`, `stone_stairs` |
| Characters | Tarin (`traveler`), The Keeper (`keeper`) | The Blind King (`king`), Tarin, The Keeper | Tarin, The Sun Warden (`warden`, scale 1.7) |
| Beats | 15: narrator hook VO, Tarin enters / walks / looks up, bell tolls, Keeper emerges from the shadows, Tarin approaches, 5 dialogue lines, Keeper backs away, Tarin turns to the gate | 17: blind King seated on the throne, Tarin enters & approaches, 6 dialogue lines, Keeper emerges from behind a pillar, Tarin notices, Keeper approaches, 4 dialogue lines, Tarin turns | 7: narrator VO over the chamber, Tarin enters / walks, low rumble (tension shot), slow reveal of the hidden Warden, narrator VO over the artificial sun, **Warden opens its eyes** (eyes close-up + amber glow, held 2.2 s, fade, end card) |
| Dialogue / SFX / VFX | 6 lines (1 VO) / bell / mist (reveal) | 10 lines / - / mist (reveal) | 2 VO lines / rumble / mist + glow |
| Duration | 30.48 s | 38.31 s | 17.66 s (+ 2.2 s `endHold`, 3.6 s tail) |
| Story totals | 3 scenes, 4 characters, 39 beats / 39 shots (establishing 4, tracking 9, medium 6, reveal 3, twoShot 6, ots 9, tension 1, eyes 1), 18 spoken lines (Kokoro, 15 character + 3 narrator), 2 SFX, 2 VFX, 0 unknown, 0 unsupported, 93.249 s total | | |

Measured: bench 24 frames in 2.18 s → 91 ms/frame (est. 3.39 min); full render 2238 frames in 237.9 s
(106 ms/frame avg, production profile, CDP-JPEG q92) → 73.41 MB (76,971,950 B), ffprobe h264 1080x1920
24/1 + aac, 93.25 s. GPU probe (540x960, msaa 0): 118 / 121 / 38 draw calls and 27,820 / 32,552 / 3,568
triangles at t=22.41 s (square), 49.31 s (throne hall) and 71.72 s (chamber establishing); 121 peak
draw calls (min 38), 32,552 peak triangles; see `out/report.md` (geometries 302, textures 38,
scene meshes 579 across the three built sets, 80 shader programs, 15 lights, 72 sprites, 6 particle systems).
Determinism: PASS (5 orders of `[0,5,10,3,8,1]` + repeat check, fingerprint ~1628 bytes/time).

## Measured benchmarks (this machine, NVIDIA Quadro P520, production profile, 1080×1920 @ 24 fps)

| Metric | Temple | Last Message | Final Train |
|---|---|---|---|
| Frames | 652 | 1081 | 523 |
| Capture bench (24 frames, CDP-JPEG q92) | 56 ms/frame (1.34 s) | 54 ms/frame (1.30 s) | 57 ms/frame (1.37 s) |
| Full render wall time | 60.4 s | 101.2 s | 58.5 s |
| Render avg (wall / frame, incl. mux wait) | 93 ms/frame | 94 ms/frame | 112 ms/frame |
| MP4 size | 19.57 MB (20,517,898 B) | 30.06 MB (31,516,267 B) | 14.05 MB (14,733,480 B) |
| MP4 probe | h264 1080×1920 24/1 + aac, 27.166 s | h264 1080×1920 24/1 + aac, 45.042 s | h264 1080×1920 24/1 + aac, 21.777 s |
| Output | `out/story-temple.mp4` | `out/story-last-message.mp4` | `out/story-final-train.mp4` |
| GPU probe (540×960, msaa 0) — draw calls peak / min | 276 @ t=19.0 s / 128 | 237 @ t=33.15 s / 19 | 276 @ t=14.53 s / 119 |
| Triangles peak | 62,696 | 58,240 | 60,174 |
| Scene meshes (total / visible at last probe) | 297 / 283 | 262 / 248 | 293 / 279 |
| Geometries / textures / programs | 210 / 32 / 46 | 180 / 30 / 45 | 208 / 34 / 53 |
| Lights / sprites / particle systems | 6 / 20 / 2 | 6 / 12 / 1 | 7 / 26 / 2 |
| Per-frame probe (draw calls / tris) | t=5.94: 138/31,846 · t=13.06: 128/28,608 · t=19.0: 276/62,696 | t=10.36: 148/37,760 · t=22.79: 19/542 (letter close-up) · t=33.15: 237/58,240 | t=4.54: 119/26,816 · t=9.99: 135/31,142 · t=14.53: 276/60,174 |

Probe numbers are the main scene color pass (shadow maps and post passes excluded) from
`window.__sceneStats(t)`; capture bench and render timings come from `out/bench.json`; MP4 facts from
ffprobe. `out/report.md` in each story folder is regenerated by `story:report`.

## Determinism

`tools/determinism.mjs <dir>` (540×960, msaa 0, engine/story.html): 5 sampling orders of
`[0, 5, 10, 3, 8, 1]` + repeat-call check → **PASS** for all four stories (the three test stories and
`story-sunless-kingdom`) (`out/determinism.json`).
Fingerprint covers camera pos/quat/fov, bloom, overlay opacities, caption DOM hash, VFX visibility/pos,
and every actor root/head/spine/armR/armL/thighL. Node tests additionally verify that compiling each
story twice yields byte-identical IR, plan, tracks, shots and timeline, and that pure track sampling is
order-independent.

## Unit / integration tests (`tests/story-director.test.mjs`, `npm test`)

30 tests, pure Node (no browser): markdown/JSON parsing; cast/preset/voice/archetype extraction; dialogue
patterns; narration → action vocabulary; emotion lexicon; unknown reporting; JSON script input; IR
validation (valid + broken IR); action registry completeness + unsupported reasons/suggestions;
supported/unsupported lists; VFX registry (12 presets + aliases); unsupported dropped by planner with
warning; environment resolution + anchors; planner staging/beats/hidden-reveal per story (temple, room,
train); run stride speed == runtime `CLIP_SPEEDS`; creature eye state timeline; transform continuity and
finiteness; track sampler helpers; camera continuity/finiteness/framing; 180° side rule for OTS and
two-shots; reveal push-in / eyes close-up / prop camera / face-visible reactions; timeline shape, tracks,
overlays, captions, word estimate; determinism (double compile + reorder sampling); three stories compile
with zero errors/unknown/unsupported; **Episode 1 multi-scene checks** (3 scenes / 3 environments, inline
presets + crown/beard/blindfold accessories, opt-in `artificial_sun` / `stone_stairs`, 3 narrator voiceover
beats and no narrator cast member, ends on OPEN_EYES, `endHold` extends `contentEnd` and keeps the Warden
visible, fade-in never overlaps the previous fade-out); new environment registry checks; OTS seated-speaker
framing check (look height and camera height drop below standing values).

## Regressions checked (PZ3.0 / v2 preserved)

- `node tools/stills.mjs episodes/demo01 --scale 0.4` → sheet inspected, captions render with the pure
  captions code.
- `node tools/stills.mjs episodes/thirteenth-minute/ep01-the-city-stopped --scale 0.4` → sheet inspected.
- `node tools/stills.mjs episodes/anime-demo/veyr-demo --scale 0.4` → Veyr 3.0 demo sheet inspected.
- `node tools/lab_shot.mjs char --out <tmp> ... "veyr|char=veyr" "kael|char=kael" "creature|char=creature"` →
  Character Lab renders; lab now accepts all PZ4 presets via `PRESET_DEFS` (old `veyr|kira` still work).
  Also checked with `traveler`, `king` (sit clip), `keeper`, `warden` after Episode 1.
- After the PZ4 Episode 1 changes: the three test stories were recompiled with unchanged counts,
  durations (27.146 / 45.041 / 21.757 s), 0 diagnostics and PASS determinism; `npm test` 30/30.
- `npm run stills`/`render` auto-select pages by `episode.mode`; non-story modes unchanged.

## Limitations / unfinished (honest)

- **Unsupported actions stay unsupported** (list above): no hand/object IK, attachment, door/window
  opening, generic interaction, combat/energy, ragdoll/fall/recovery.
- **Performance profiles are partial**: `personality` is carried in IR/cast/plan but does not yet drive
  per-profile timing/camera tables; body language comes from actions/clips, faces from the expression
  library (11 expressions), and reactions from flinch timing.
- **Reveal patterns are one generic reveal family** (push-in/tilt/eyes/prop), not separately authored
  "character / suspense / emotional" pattern sets.
- **Kokoro has no word-level timestamps**: real TTS line duration drives timing; word highlight times
  inside a line are interpolated (`voiceWordTimingsEstimated: true` when TTS lines exist).
- **Rig limits**: segmented rigid 30-bone rig (no SkinnedMesh, finger bones, foot IK, eye/hand targets);
  expressions are face-decal/eye-brow blends; "hold/place/pick up" cannot be shown literally.
- **Set scope**: one environment is active per scene and the runtime cuts between them with a fade to
  black at each scene start (no continuous walk between sets, no multi-set overlap). The three test
  stories are single-scene; `story-sunless-kingdom` (Episode 1) exercises three scenes / three sets in one
  episode. All three sets of an episode are built up front (memory / shader-program count grows with the
  number of distinct environments; the 3-set Episode 1 reports 579 scene meshes, 80 programs, 15 lights).
- **Lighting tuning is per environment**; point lights near characters must stay modest or toon skin
  blooms out (documented above).
- **Story preview** is a local static-server browser page with audio (tap to play), not a timeline
  scrubbing editor; a lightweight director lab/lab_shot equivalent exists only for character presets.
- **Authoring quality depends on the chosen model**: small local models can still leave unknown
  sentences after the repair passes; those are reported honestly in the CLI output and `generation.json`
  and the episode compiles with the affected beats dropped exactly like a hand-written draft. Authoring
  network scope is only chat-completions endpoints (`/chat/completions` or Ollama `/api/chat`) and model
  listing (`/models`, `/api/tags`) — no streaming, tool calling or image models. API keys live in plain
  text in the git-ignored `config/providers.json` if passed with `--api-key` (prefer `--api-key-env`);
  they are never printed or written into episode files. `npm test` runs 50 tests in total (30 compiler
  tests + 20 authoring/CLI tests, all offline — mock HTTP servers on 127.0.0.1 only; the live OpenCode Go
  check is a manual `provider test` / `create`, not part of `npm test`).
- **Determinism tool** runs at 540×960 msaa 0 (fast); rendered output frames use the same pure sampling
  but the check is done at the smaller probe resolution.
- **`out/report.md` GPU probe** measures the main scene pass without shadow/post passes; values are
  indicative of scene complexity, not a GPU capture benchmark.
- Bench capture (24 frames, 54–57 ms/frame) is faster than full-render average (93–112 ms/frame) because
  the bench samples only 24 frames early in the timeline and excludes ffmpeg backpressure.

## File map (PZ4 additions → modified)

New:
`engine/director/actions/registry.js`, `camera-director/director.js`, `characters/{capabilities,registry,resolver}.js`,
`choreography/choreographer.js`, `core/{anchors,math,tracks}.js`, `environments/{registry,resolver}.js`,
`runtime/{environments,vfx}.js`, `scene-planner/planner.js`, `story-interpreter/{actions,dialogue,emotions,entities,parser,resolver}.js`,
`story-ir/{schema,validator}.js`, `timeline/compiler.js`, `vfx/registry.js`; `engine/story.html`, `engine/story.js`;
`engine/anime/character/extras.js`, `engine/anime/character/presets/characters.js`; `tools/story.mjs`,
`tools/determinism.mjs`; `tests/story-director.test.mjs`; `docs/PROJECT_ZERO_4_ARCHITECTURE.md`;
`episodes/story-{temple,last-message,final-train}/` (sources + compiled outputs + MP4s);
`episodes/story-sunless-kingdom/` (Episode 1: story.md, story.json, 3-scene compiled outputs, audio,
`out/story-sunless-kingdom.mp4`, report, bench, determinism);
`tools/pz.mjs`; `engine/director/authoring/{providers,prompt,draft}.js`; `config/providers.example.json`;
`docs/PROJECT_ZERO_AI_CLI.md`; `tests/authoring-cli.test.mjs`; `.gitignore` additions
(`config/providers.json`, `episodes/**/generation.json`).

Modified (uncommitted): `engine/anime/character/animation.js`, `engine/anime/character/builder.js` (optional
accessories / preset support), `engine/anime/labs/lab_character.js` (all presets via `PRESET_DEFS`),
`engine/scene/captions.js` (pure deterministic render; shared with old engine), `tools/render.mjs`
(bench.json capture + render timing), `tools/audio_mix.py` (new procedural SFX), `tools/stills.mjs` /
`tools/preview.mjs` (story page selection), `package.json` (scripts `story:*`, `test`, `test:determinism`),
`README.md`, `AGENTS.md`.
