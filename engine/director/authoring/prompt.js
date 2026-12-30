// Prompt builder for the Project Zero AI authoring CLI (tools/pz.mjs).
// Pure ESM: the system prompt is generated from the real registries (environments, presets, voices,
// action vocabulary) so it stays in sync with the story interpreter.
import { ENVIRONMENTS, TIME_PRESETS } from '../environments/registry.js';
import { listPresets } from '../characters/registry.js';
import { SUPPORTED_ACTIONS, UNSUPPORTED_ACTIONS } from '../actions/registry.js';

export const KOKORO_VOICES = {
  male: ['am_michael', 'am_adam', 'am_puck', 'am_onyx', 'am_fenrir', 'am_echo', 'am_eric', 'am_liam', 'bm_george', 'bm_daniel', 'bm_fable', 'bm_lewis'],
  female: ['af_heart', 'af_bella', 'af_nicole', 'af_sarah', 'af_sky', 'bf_emma', 'bf_isabella'],
};

const ENV_INTENT = {
  temple: 'ancient temple / ruins: broken pillars, a large doorway, altar, glowing runes, mist and dust',
  interior_room: 'a small interior room: window, table, chair, lamp, letter prop, evening light and dust',
  train_station: 'a deserted train platform: railway tracks, platform, canopy, bench, station sign, lamps, fog and mist',
  city_street: 'a rainy city street: tall buildings, wet street, street lamps, a distant clock tower, rain and fog',
  forest_clearing: 'a forest clearing: trees, rocks, grass, bushes, mist and fireflies',
  underground_chamber: 'an underground chamber: glowing crystals, stalactites, puddle, mist; optional "artificial sun" (giant golden orb on a pedestal) and "stone stair" when mentioned',
  sunless_kingdom: 'a dark kingdom square: cobblestone, old houses, a great citadel gate with a hollow sun emblem, a broken golden sundial, banners, cold braziers, fog and mist',
  throne_hall: 'an old throne hall: stone pillars, tall moonlit windows, a stone throne, banners, candles and dust',
};

function envLines() {
  const out = [];
  for (const [type, e] of Object.entries(ENVIRONMENTS)) {
    const aliases = e.aliases.filter((a) => a !== type).slice(0, 5).join(', ');
    const anchors = Object.keys(e.anchors || {}).filter((k) => !/Facing$/.test(k)).join(', ');
    const feats = [...new Set([...e.defaultFeatures, ...e.supportedFeatures])].join(', ');
    out.push(`- **${type}** (${e.label}) — ${ENV_INTENT[type] || e.label}. Setting keywords: ${aliases}. Anchors you can name: ${anchors}. Feature words: ${feats}.`);
  }
  return out.join('\n');
}

function presetLines() {
  return listPresets().map((p) => `${p.id} (${p.label}; default voice ${p.voice})`).join(', ');
}

/** The static system prompt: format law, registries and worked example. */
export function buildSystemPrompt() {
  const voicesM = KOKORO_VOICES.male.join(', ');
  const voicesF = KOKORO_VOICES.female.join(', ');
  const unsupported = UNSUPPORTED_ACTIONS.join(', ');
  return `You are the story author for **Project Zero**, a local code-driven anime short-film engine (9:16 vertical, 24 fps, English). You write a complete story script as **Markdown** in the exact format below. A rule-based interpreter (not a human editor) turns every bullet into one timed beat with camera, animation, captions, voice-over and sound, then the engine renders it. Any bullet that does not match the grammar is reported as an "unknown sentence" and NOT animated, so follow the sentence forms literally.

# OUTPUT FORMAT

\`\`\`markdown
# <Title>

Cast:
- <Name>: <one-line description> (preset: <preset-id>, voice: <kokoro-voice-id>)
- <Name 2>: <one-line description> (preset: <preset-id>, voice: <kokoro-voice-id>)

## <Scene 1 title>

Setting: <one sentence with an environment keyword, the time of day and optional features/mood>.

- <beat>
- <beat>

## <Scene 2 title>

Setting: <setting sentence for this scene>

- <beat>
\`\`\`

- One \`# Title\`, one \`Cast:\` block before the first scene, one \`## Scene\` heading per scene and one \`Setting:\` line directly under it. Every beat is one bullet line (\`- ...\`).
- Reply with ONLY the finished script inside one \`\`\`markdown fenced block. No explanations, no notes, no extra headings.
- English only. No emoji, no ALL CAPS shouting, no markdown emphasis inside beats, no stage directions in parentheses.
- Each scene is staged independently: characters must be placed or brought in again in every scene (an \`enters ...\` / \`walks ...\` beat, a staging bullet, or a "lurks/waits in the shadows" bullet).
- Use 2–4 cast members in total and at most 3 in one scene. Use each character's name (or \`The <Name>\`) in narration and as the dialogue speaker.

# CAST RULES

- Every cast bullet MUST end with \`(preset: <id>, voice: <voice-id>)\` using one of the presets and Kokoro voices below.
- Presets: ${presetLines()}.
- Voices — male: ${voicesM}. Female: ${voicesF}. Match the voice to the character (deep/ominous: am_onyx, am_fenrir, bm_george; warm female: af_nicole, af_heart, bf_emma; young male: am_puck).
- Appearance words in the description that the engine understands: "long silver hair", "short hair", "spiky hair", "messy hair", "black hair", "red hair", "blond hair", "blue/green/amber/red eyes", "glowing teal eyes", "glowing red eyes", "black coat", "red coat", "rust-brown coat", "green coat", "navy coat", "gold coat", "cape", "cloak", "scarf", "crown", "beard", "blindfold", "horns", "tall", "towering/giant/colossal/huge" (makes the character ~1.7x bigger).
- If no \`preset:\` is written, the engine guesses from archetype nouns (warrior, creature, guardian, stranger, messenger, scholar, wanderer, king, keeper, warden); always write the preset explicitly.
- After a character is mentioned, a sentence may start with \`He\`, \`She\`, \`They\` or \`It\` (refers to the last-mentioned character).

# ENVIRONMENTS

- **${Object.keys(TIME_PRESETS).join(' / ')}** — time words: day (day, daytime, morning, noon, afternoon, sunrise, dawn); dusk (evening, dusk, sunset, twilight); night (night, midnight, night-time, after dark).
- Mood words the engine reads from the setting: mysterious, suspenseful, tense, eerie, ominous, noir, melancholic, sad, warm, intimate, calm. Light words: blue moonlight, warm light, golden light, evening light, red light.
- Available sets (the Setting sentence must contain one of the set's keywords):
${envLines()}
- Optional features are only built when the setting mentions them (e.g. "with a giant golden artificial sun and a stone stair" for underground_chamber). For interior_room mention "a window, a table, a chair and a lamp". For sunless_kingdom mention "a great gate, a broken sundial, old houses, banners, braziers, fog and mist". For throne_hall mention "tall windows, stone pillars, a stone throne, banners and dust".
- Places you can name in movement beats are the anchors listed above, plus "entrance", "inside", "the shadows"/"the far end" (works everywhere).

# BEAT GRAMMAR (every bullet must match one of these forms)

Start every narration bullet with a character's name, or with "The camera", or with "A/An/The" for sounds and props. One sentence per bullet. Keep sentences short and literal — do not write literary prose.

**Staging (no screen time; places a character before the other beats)**
- \`Name stands by the window.\` / \`Name waits at the throne.\` / \`Name sits on the throne.\` — places the character at that anchor.
- \`Name lurks in the shadows at the far end.\` / \`Name waits in the shadows by a pillar.\` — places the character at that anchor and keeps them HIDDEN until \`The camera slowly reveals Name.\` or \`Name emerges from the shadows.\` / \`Name emerges from behind the pillar.\`
- \`A folded letter rests on the table.\` — places a prop (letter, card, note, book, crate, clock, lamp) on an anchor.

**Movement**
- \`Name enters the castle.\` / \`Name enters the room.\` — walks in from off-screen to the scene's entry point (the word after "enters" should be the place name or an anchor).
- \`Name walks forward.\` — walks to the main standing spot of the scene.
- \`Name walks toward the gate.\` / \`Name walks to the window.\` / \`Name walks toward Name.\`
- \`Name runs toward the station.\` / \`Name runs to Name.\`
- \`Name approaches Name.\` / \`Name approaches the window.\` — walks to about 1 metre from the target and faces it.
- \`Name backs away.\` / \`Name retreats.\` — steps ~1.2 m backwards.
- \`Name follows Name.\`
- \`Name slows down and stops.\` / \`Name stops.\` / \`Name freezes.\`
- \`Name turns toward Name.\` / \`Name turns toward the gate.\` / \`Name turns away.\` / \`Name looks behind.\`
- \`Name looks at Name.\` / \`Name looks toward the gate.\` / \`Name notices the letter on the table.\` / \`Name looks away.\`

**Body language**
- \`Name sits.\` / \`Name stands.\` / \`Name crouches.\` / \`Name kneels.\` / \`Name jumps.\` / \`Name lands.\` / \`Name leans.\`
- \`Name waves.\` / \`Name points at the gate.\` / \`Name reaches for the letter.\` / \`Name raises a hand.\` / \`Name lowers a hand.\`
- \`Name looks up at the sky.\` — head and gaze tilt up (takes ~2 s).
- \`Name opens its eyes.\` — eyes open in a close-up (use for a creature/reveal; pair with a big reaction from another character).

**Reactions and emotions** (the shot cuts to the character's face; listeners also react)
- \`Name looks frightened.\` / \`Name looks shocked.\` / \`Name looks angry.\` / \`Name looks sad.\` / \`Name looks confused.\` / \`Name looks determined.\` / \`Name looks suspicious.\` / \`Name looks nervous.\` / \`Name looks curious.\` / \`Name looks calm.\` / \`Name looks serious.\`
- \`Name reacts with fear.\` (also: anger, surprise, sadness, confusion, suspicion, determination, relief)
- \`Name's expression changes to fear.\` (same emotion words)
- \`Name smiles.\` / \`Name frowns.\` / \`Name sighs.\` / \`Name trembles.\`

**Sounds** (procedural SFX; a beat that names a listener gets a tension shot on the listener)
- \`A distant bell tolls across the square.\` / \`A train horn blares through the station.\` / \`A low rumble echoes through the chamber.\` / \`Footsteps echo behind him.\` / \`A mysterious sound echoes behind her.\`
- \`Name hears a low rumble behind him.\` / \`Name hears a mysterious sound outside.\`
- Sound nouns: sound, noise, horn, bell, rumble, footsteps, steps, whisper, scream, roar, crack, thunder, train horn, chime, howl. Verbs: echoes, rings, sounds, rumbles, blares, rolls, tolls, chimes, clangs, booms, sweeps, fills.

**Camera**
- \`The camera slowly reveals Name.\` — slow push-in reveal of a hidden character (use it right after a "lurks/waits in the shadows" line).
- \`The camera focuses on the letter on the table.\` — close-up of a prop on its anchor (letter/card/note/book on the table).
- \`The camera reveals the altar.\` / \`The camera pans to the gate.\` — look at an anchor.

**Dialogue and narration**
- \`Name: "Short spoken line."\` — lip-synced dialogue (one or two short sentences, at most ~18 words).
- \`Narrator: "Narration line."\` — voice-over in the narrator voice (the shot becomes a slow establishing shot). Use 0–2 of these per scene (hook, time skip, closing narration).
- Do not put anything except the spoken words inside the quotes. Never use quotes inside a line.

**Never write these (not supported — they are dropped and reported):** ${unsupported}. Rewrite such ideas with supported forms: e.g. instead of picking something up use "Name reaches for the letter." + "The camera focuses on the letter on the table."; instead of opening a door use "Name enters the hall." / "Name turns toward the entrance."; instead of falling use "Name crouches." or cut the action.

# PACING (the engine derives durations; these are typical values)

- \`walks forward\` ≈ 2 m of walking ≈ 1.7 s; \`enters\` and \`approaches <character>\` can take 2–5 s. Avoid long cross-room walks (they become long tracking shots); start characters near where they act.
- \`looks up\` ≈ 2.2 s, \`sits\` ≈ 1.1 s, reactions ≈ 1.3–1.8 s, \`The camera slowly reveals X\` ≈ 2.5–3 s, \`The camera focuses on ...\` ≈ 2.5 s, sound beats ≈ 2–3 s, dialogue ≈ words / 2.6 seconds (+ ~0.45 s pause).
- A scene of 6–12 beats is comfortable. Vary shots: movement beats are tracked, reactions become close-ups, dialogue alternates two-shot / over-the-shoulder, "camera reveals/focuses" lines are dedicated inserts — use them for emphasis.
- Order a scene as: [place or hide characters] → [entrance / movement] → [dialogue] → [reaction or camera reveal] → [closing beat].
- A narrator voice-over at the top is a strong hook. End the last scene on a clear final beat (punchline, reveal, open question, or a creature opening its eyes).

# ORIGINALITY AND SAFETY

- Write only original stories, characters and names. Never reuse existing copyrighted characters, lines or plots, and never use real people. Keep everything PG: no sexual content, no graphic violence/gore, no hate, no instructions for real-world harm. The brief supplies the premise; adapt it faithfully into the format above.

# WORKED EXAMPLE (valid — compiles with zero warnings)

\`\`\`markdown
# The Lantern in the Woods

Cast:
- Mira: a young wanderer with a green coat, a warm scarf and a leather satchel (preset: traveler, voice: af_nicole)
- The Watcher: a tall hooded stranger with a black cloak and glowing amber eyes (preset: stranger, voice: am_onyx)

## The Dark Clearing

Setting: a misty forest clearing at dusk, with trees, rocks, grass, bushes, fog and mist. Eerie and quiet.

- A small lantern rests on the rock.
- Mira enters the clearing.
- Mira walks forward.
- The Watcher waits in the shadows at the far end.
- Mira hears a low rumble behind her.
- The camera slowly reveals the Watcher.
- Mira: "Who is hiding there?"
- The Watcher: "Keep your lantern lit, traveller. The dark is listening."
- Mira looks frightened.
- The Watcher backs away.
- The camera focuses on the lantern on the rock.
\`\`\`

Now write the script requested by the user.`;
}

/** Builds the user prompt from the story brief and options. */
export function buildUserPrompt({ idea, scenes = 2, seconds = 50, style = '', title = '', castHints = '', settingHints = '', endWith = '', avoid = '' } = {}) {
  const brief = String(idea || '').trim();
  const perBeat = 3.2; // rough average seconds per beat incl. dialogue pauses
  const beatGuide = Math.max(5, Math.round(Number(seconds || 50) / perBeat));
  const lines = [];
  lines.push('Write a Project Zero story script from this brief.');
  lines.push('');
  lines.push('BRIEF (the user\'s idea — follow its premise and beats; keep names and events original):');
  lines.push('"""');
  lines.push(brief || '(no brief given — invent a short, original, cinematic moment with a clear hook)');
  lines.push('"""');
  lines.push('');
  lines.push('REQUIREMENTS:');
  lines.push(`- Scenes: exactly ${scenes}. Give each scene its own \`## \` heading and a \`Setting:\` sentence.${Number(scenes) > 1 ? ' Use a different environment and/or time of day per scene when the brief changes location; every set below is available.' : ''}`);
  lines.push(`- Target length: about ${seconds} seconds of finished video → roughly ${beatGuide} beats in total (6–12 beats per scene). Dialogue runs ~2.6 words per second.`);
  lines.push(`- Tone / genre: ${style || 'match the brief'}.`);
  lines.push(`- Title: ${title ? `use "${title}" as the \`# \` title` : 'choose a short, original title in the \`# \` heading'}.`);
  if (castHints) lines.push(`- Cast: ${castHints}`);
  if (settingHints) lines.push(`- Settings: ${settingHints}`);
  lines.push('- Use 2–4 characters total, at most 3 in one scene. Every cast bullet ends with (preset: <id>, voice: <voice-id>).');
  lines.push('- Every narration bullet MUST match one of the supported sentence forms from the system prompt. Do not invent new sentence forms.');
  lines.push(`- Ending: ${endWith || 'finish on a strong closing beat — a punchline, a reveal, or an unresolved question.'}`);
  if (avoid) lines.push(`- Avoid: ${avoid}`);
  lines.push('- Re-read your draft before answering: every non-dialogue bullet must be one of the allowed forms; dialogue lines are `Name: "..."` or `Narrator: "..."`; no unsupported actions.');
  lines.push('');
  lines.push('Return ONLY the finished script in a single ```markdown fenced block.');
  return lines.join('\n');
}

/** Builds the repair prompt listing the exact problems the preflight found. */
export function buildRepairPrompt({ markdown, problemText, attempt = 1, maxAttempts = 2 }) {
  return `Your previous draft was parsed by the Project Zero story interpreter. Some lines were not understood, are unsupported, or trigger warnings (listed below). Rewrite the COMPLETE script so that every problem is fixed, keeping everything that already works (same title, cast, scenes, order of beats and length).

Rules for the fix:
- Fix only the listed lines; keep the rest word-for-word when possible.
- Every narration bullet must match a supported sentence form from the system prompt (or be deleted).
- Never use unsupported actions (${UNSUPPORTED_ACTIONS.join(', ')}).
- A character that must stay hidden needs "Name lurks in the shadows at ..." or "Name waits in the shadows at ..." before a "The camera slowly reveals Name." / "Name emerges from ..." line.
- Each scene needs its own \`Setting:\` sentence with an environment keyword, and all characters acting in it must be placed/entered in that scene.

PROBLEMS (attempt ${attempt} of ${maxAttempts}):
${problemText}

PREVIOUS DRAFT:
\`\`\`markdown
${String(markdown || '').trim()}
\`\`\`

Reply with ONLY the full corrected script inside one \`\`\`markdown fenced block.`;
}

/** Messages used by \`pz provider test\`. */
export function buildTestMessages() {
  return [{ role: 'user', content: 'Reply with exactly this token and nothing else: PZ_READY' }];
}

/** Short human summary of the authoring request for generation.json. */
export function requestSummary({ idea, scenes, seconds, style, music, title, provider, model, attempts }) {
  return { idea: String(idea || '').slice(0, 4000), scenes, seconds, style: style || '', music: music || '', title: title || '', provider: provider || '', model: model || '', maxRepairAttempts: attempts };
}

export { SUPPORTED_ACTIONS, UNSUPPORTED_ACTIONS };
