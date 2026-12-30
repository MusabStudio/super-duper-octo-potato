# Project Zero

A code-driven **blocky Roblox-style animation shorts engine** that runs on this PC with zero paid tools.
You write a story as JSON; the engine generates the voiceover, music, captions, camera work, character
animation and renders a 1080×1920 MP4 ready for Instagram / Facebook / YouTube Shorts.

Built and benchmarked on this machine: Intel i7-10610U (4c/8t), 32 GB RAM, Intel UHD Graphics (ANGLE D3D11).
**v2 render stack:** procedural textures, fractal trees + alpha-masked foliage with wind sway, VSM soft
shadows, HDR bloom with glowing lanterns/windows, sun/moon glow, GPU fireflies & dust particles, merged
static geometry, and a faster CDP-JPEG capture path. A 21.5 s short renders in **~65–70 s** — faster than
v1 despite looking much richer.

## Quick start

```powershell
npm run doctor                              # check everything is installed
npm run voice  -- episodes/demo01           # TTS + timeline + music mix
npm run stills -- episodes/demo01           # 9-frame contact sheet for visual QA (fast)
npm run render -- episodes/demo01           # full 1080x1920 MP4  -> episodes/demo01/out/demo01.mp4
npm run preview -- episodes/demo01          # realtime preview with audio in your browser
```

Making a new episode from the user's story:

```powershell
npm run new -- episodes/ep02-my-story       # creates episodes/ep02-my-story/episode.json
# edit episode.json (or let the agent write it), then:
npm run voice  -- episodes/ep02-my-story
npm run stills -- episodes/ep02-my-story
npm run render -- episodes/ep02-my-story
```

## Project Zero 3.0 — anime layer (NEW)

On top of the v2 episode/cinematic engines there is now a **code-driven anime character & cel-shading layer**:

- **GPU:** headless Chromium now selects the **NVIDIA Quadro P520** by default (`--force_high_performance_gpu`) — ~2× faster than Intel UHD (demo01 bench 58–62 ms/frame vs 119; EP01 56–60 vs 130). `--igpu` restores Intel.
- **Toon rendering** (`engine/anime/toon.js`): `animeMaterial()` (MeshToonMaterial + nearest ramp + injected rim light & hard specular glints), inverted-hull outlines (`addOutline`), shared key-light uniform (`setAnimeKeyLight`).
- **Procedural anime character** (`engine/anime/character/`): `CharacterBuilder.create(def)` assembling **HeadBuilder, EyeBuilder, HairBuilder, BodyBuilder, ClothingBuilder** on a **30-bone skeleton** (rig.js) with clips (idle / walk / run / watch / lookup / alert), timestamp blending, secondary coat + hair sway, 11 blendable facial expressions, blink, gaze and lip-sync mouth decal.
  Presets: `VEYR_DEF` (Veyr 3.0) and `KIRA_DEF` in `engine/anime/character/presets/veyr.js`.
- **Character Lab:** `engine/anime/labs/lab_character.html` (live) and headless contact sheets via `node tools/lab_shot.mjs char --out episodes/_lab/x --shots "bust|view=bust&expr=smirk" ...`.
- **Anime demo film** `episodes/anime-demo/veyr-demo/` (film id `anime_veyr_demo`, built by `engine/scene/anime_demo.js`): 20 s, 7 camera beats, rainy neon street, wet shader, rain parting around Veyr, clock tower at 11:59, lip-synced "Again.". Rendered `out/veyr-demo.mp4` in ~39 s (53–81 ms/frame).
- **Quality profiles:** `render.mjs --profile preview|production|high` (preview = 0.5×/msaa 0/crf 22; high = crf 15/jpeg 96/medium).
- Architecture, benchmark baseline and honest phase status: **`docs/PROJECT_ZERO_3_ARCHITECTURE.md`**.

### Anime layer commands

```powershell
node tools/doctor.mjs                                     # now reports NVIDIA (high) + Intel (--igpu) WebGL paths
node tools/lab_shot.mjs char --out episodes/_lab/char --scale 0.5 --cols 4 "front|view=front" "bust|view=bust&expr=calm" "eyes|view=eyes&expr=alert"
node tools/render.mjs episodes/anime-demo/veyr-demo        # anime demo film (NVIDIA default)
node tools/render.mjs episodes/anime-demo/veyr-demo --profile preview   # fast 0.5x draft
```

## Project Zero 4.0 — story-to-animation director (NEW)

PZ4.0 turns a **plain Markdown / text (or JSON) story** into a finished short with a generic, data-driven
compiler — no story-specific director code, no cloud, no paid APIs:

```powershell
# episodes/<slug>/story.md  (+ optional story.json: id, music, options, tail)
npm run story:validate -- episodes/story-temple          # IR validation + capability audit
npm run story:plan     -- episodes/story-temple          # offline plan (no TTS)
npm run story:compile  -- episodes/story-temple          # → story-ir.json, scene-plan.json, capabilities-report.json, timeline.json, audio/mix.wav
npm run story:stills   -- episodes/story-temple --times 2,9,15.4,17.9,20.4 --scale 0.4   # contact sheet QA
npm run story:render   -- episodes/story-temple          # → episodes/story-temple/out/story-temple.mp4 (1080×1920 @ 24, H.264/AAC)
npm run story:report   -- episodes/story-temple          # measured report → out/report.md (bench, ffprobe, GPU probe)
npm run story:preview  -- episodes/story-temple          # play compiled story in the browser with audio
npm test                                                  # 50 Node tests: compiler (30) + AI authoring CLI (20)
npm run test:determinism -- episodes/story-temple        # browser check: identical state at identical t in any order
```

- **Pipeline:** `story-interpreter → Story IR → validator → cast/env resolvers → scene planner → choreography → camera director → timeline compiler → film_voice.mjs (Kokoro + mix) → engine/story.html → render`. Pure modules live in `engine/director/**` (Node + browser, no `three` in the compiler).
- **Actions:** 60-action vocabulary; unsupported ones (`PICK_UP, DROP, HOLD, PLACE, OPEN, CLOSE, TOUCH, INTERACT_WITH, EVADE, ENERGY_CHARGE, ENERGY_RELEASE, IMPACT_REACTION, FALL, RECOVERY`) are dropped by the planner **with a warning + reason + suggestion**, never faked.
- **Environments (8):** `city_street`, `interior_room`, `forest_clearing`, `temple`, `underground_chamber` (+ opt-in `artificial_sun`, `stone_stairs`), `train_station`, `sunless_kingdom`, `throne_hall` — procedural sets with anchors, props, feature registry, day/dusk/night presets.
- **Presets:** `veyr, kira, kael, elian, ren, traveler, king, keeper, stranger, creature, warden` (all via `CharacterBuilder`; accessories in `extras.js`: cape, scarf, pauldrons, horns, crown, beard, blindfold; Character Lab accepts all of them via `char=`).
- **Multi-scene episodes & narrator VO:** several `## Scene` sections per story, one environment per scene (fade-to-black transitions), `Narrator: "..."` voice-over lines, `options.endHold` to hold the final close-up, OTS framing that lowers for seated speakers.
- **Three shipped test stories** (same generic pipeline, 0 errors / 0 warnings / 0 unknown):
  - `episodes/story-temple` — *The Abandoned Temple* (mystery/fantasy, 27.15 s, 652 frames, 20.5 MB, 60.4 s render)
  - `episodes/story-last-message` — *The Last Message* (emotional drama, 10 TTS lines, 45.04 s, 1081 frames, 31.5 MB, 101.2 s render)
  - `episodes/story-final-train` — *The Final Train* (suspense, 21.76 s, 523 frames, 14.7 MB, 58.5 s render)
- **Episode 1 — *The Kingdom Without a Sun*** (`episodes/story-sunless-kingdom`, 3 scenes, 4 characters, 18 spoken lines incl. 3 narrator VO, 93.25 s, 2238 frames, 73.41 MB, 237.9 s render): Tarin the wanderer enters a kingdom without a sun → meets the blind old king and the Keeper who hides a secret → goes underground and finds the Sun Warden guarding an artificial sun; the episode ends as the Warden opens its eyes (eyes close-up held 2.2 s, fade, end card). Environments: `sunless_kingdom` → `throne_hall` → `underground_chamber` (+ `artificial_sun`, `stone_stairs`); presets: `traveler`, `king`, `keeper`, `warden`. 0 errors / 0 warnings / 0 unknown / 0 unsupported; determinism PASS.
  All three pass the browser determinism check (5 sampling orders of `0,5,10,3,8,1`). Architecture, module map, benchmarks and honest limits: **`docs/PROJECT_ZERO_4_ARCHITECTURE.md`**.
- **Honest limits:** segmented rig without hand IK/fingers/foot IK; performance `personality` is stored but not yet applied as timing/camera profiles; one generic reveal family; Kokoro word timings inside a line are interpolated from the real line duration.

## AI authoring CLI — prompt to episode (`npm run pz`)

Write an idea in plain language; a chat model you configure (a **local** server — Ollama, LM Studio,
llama.cpp — or **any custom OpenAI-compatible API**: base URL + API key + model id) drafts the story
script, the CLI validates it with the real compiler and asks the model to repair lines it could not
understand, then compiles it with the local engine and optionally renders stills / the MP4. Only the
story text comes from the model — TTS, music, SFX, animation and rendering stay 100% local.

```powershell
npm run pz                                                # interactive studio: create / providers & settings / episodes
npm run pz -- provider add --type local --preset ollama --id ollama --model qwen2.5:7b --default
npm run pz -- provider add --type custom --id my-api --base-url https://api.example.com/v1 --model <model-id> --api-key <key>
npm run pz -- provider models / test / list [--json] / set <id> --model <id> / default <id> / remove <id>
npm run pz -- settings [show|path] | settings set music soft
npm run pz -- "A lighthouse keeper hears a knock from below the sea."
npm run pz -- create --prompt "..." --scenes 2 --seconds 50 --style "suspense" --music tense --stills --render
```

- **Settings:** `config/providers.json` (git-ignored; override with `--config` or `PZ_CONFIG`), template in
  `config/providers.example.json`. Providers: `type: local|custom`, `baseUrl`, `model`, `apiKey` or
  `apiKeyEnv` (env var wins), `flavor: openai|ollama|auto`, `headers`, `temperature`, `maxTokens`, `timeoutMs`.
  Presets: `ollama`, `lmstudio`, `llamacpp`, `opencode-go` (OpenCode Go `https://opencode.ai/inference/go/v1`;
  sends a per-conversation `x-opencode-session` header + `project-zero-ai` User-Agent automatically), `custom`.
  Extra headers: `--header "Name: Value"` (repeatable) / `--headers '{"Name":"Value"}'`; `Authorization`
  and `Content-Type` stay CLI-managed. Keys are never printed (masked in lists, `apiKeySet` in JSON); a
  key-like string typed as a label is replaced by the default label. Defaults: music, scenes, seconds,
  stills, render, attempts.
- **Flow:** prompt → system prompt built from the live registries (environments, presets, voices, action
  grammar, example) → chat model → extract Markdown → preflight through `interpretStory → validator →
  cast/env resolvers → planner` → repair passes (max 2 by default, `--no-repair` to skip) → write
  `episodes/<slug>/{story.md, story.json, generation.json}` → `story:compile` → optional stills → optional MP4.
- **Flags:** `--episode`, `--title`, `--tag`, `--music`, `--tail`, `--end-hold`, `--cast-hints`,
  `--setting-hints`, `--ending`, `--avoid`, `--attempts`, `--temperature`, `--max-tokens`, `--provider`,
  `--model`, `--base-url`, `--api-key`, `--prompt-file`, `--stills`, `--render`, `--no-compile`, `--force`,
  `--yes`, `--out-dir`.
- **Files:** `tools/pz.mjs`; `engine/director/authoring/{providers,prompt,draft}.js`; `tests/authoring-cli.test.mjs`
  (20 tests incl. mock local HTTP servers, OpenCode Go session headers, header/label secret hygiene and a
  full `create --compile` run). Verified against the real OpenCode Go endpoint (`deepseek-v4.1-flash`).
  Full guide with
  troubleshooting: **`docs/PROJECT_ZERO_AI_CLI.md`**.

## What's in the box

| Path | What it does |
|---|---|
| `tools/pz.mjs` | AI authoring CLI: interactive studio, prompt → story, provider/settings management, compile/stills/render |
| `engine/director/authoring/*` | provider settings + request building (OpenAI-compatible & native Ollama), prompt builder, Markdown extraction, draft preflight/repair problems |
| `config/providers.example.json` | provider settings template (copy to `config/providers.json` or use `npm run pz` → Providers & settings) |
| `engine/index.html`, `engine/main.js` | WebGL stage + deterministic `window.__seek(t)`; post chain: MSAA half-float target → UnrealBloom → sRGB output |
| `engine/scene/world.js` | Procedural **town** set from code: textured brick/plaster houses, town hall + clock tower, shops, road, fence, lamps with glow sprites + point lights, clouds, hills, particles in `day` / `dusk` / `night`; builds geometry then **merges static meshes** into a few draw calls |
| `engine/scene/foliage.js` | **Fractal trees** (recursive branching, merged geometry), bush/fern card clumps, alpha-masked leaf material with vertex-shader **wind sway** |
| `engine/scene/particles.js` | GPU **particles**: pulsing fireflies, drifting dust motes (additive points, pure function of time) |
| `engine/scene/textures.js` | Procedural canvas textures: faces/emotions, 8 tileable patterns (plaster, brick, roof, wood, bark, grass, pavement, asphalt), leaf/fern alpha cards, sky gradients, windows, glow |
| `engine/scene/characters.js` | **R6 blocky avatars** (6 boxes + face texture), 12-pose library, procedural talk/wave/cheer/walk/run motion |
| `engine/scene/camera.js` | 9 camera shots: `wide mid closeup two low high orbit pushin pullout`, auto-sequenced per line + handheld noise |
| `engine/scene/captions.js` | Word-by-word karaoke captions (3-word chunks, yellow active word, black stroke) |
| `tools/voice.mjs` | Episode → TTS per line → word timings → `timeline.json` → music + mix (`audio/mix.wav`) |
| `tools/tts/kokoro_tts.py` | Local offline TTS — Kokoro-82M fp32, Apache-2.0 (default, no internet needed after model download) |
| `tools/tts/edge_tts_runner.py` | Optional online TTS with exact word boundaries (`"tts": "edge"`) |
| `tools/audio_mix.py` | Places narration on timeline + synthesizes original license-free music (`soft` / `tense` / `uplift`) |
| `tools/render.mjs` | Headless Chromium frame capture → ffmpeg H.264/AAC. Default: JPEG q92 via raw CDP + `-preset fast` (fastest). Flags: `--png` (lossless, ~4× slower), `--quality`, `--msaa`, `--no-bloom`, `--no-shadows`, `--pcf`, `--no-cdp`, `--scale`, `--from/--to`, `--crf`, `--preset`, `--bench` |
| `tools/stills.mjs` | Preview stills + contact sheet (`out/stills/sheet.png`) |
| `tools/new-episode.mjs`, `tools/preview.mjs`, `tools/doctor.mjs` | Scaffold / live preview / environment check |

### Cinematic films (`mode: "cinematic"`)

Scripted story films with their own set, cameras, set-pieces and synthesized sound design use a second runtime:

| Path | What it does |
|---|---|
| `engine/cinematic.html`, `engine/cinematic.js` | Cinematic runtime: same `__seek(t)` contract + post chain, captions, fade-to-black overlay, end card, `?play=1` preview |
| `engine/scene/cityfilm.js` | **THE THIRTEENTH MINUTE** film set: rainy midnight city + skyline facades, clock tower with 11:59 dial / ticking second hand / crack / opening dial-doors / emerging hand with silver ring, flooded street water shader (flowing ripple detail, lantern + dial reflections, footstep ripple rings), GPU rain that freezes mid-air and parts around Veyr, flickering lights-out, Veyr (coat, clasp, gloves, pocket watch, ring, hair streak, golden eyes, calm/alert faces) |
| `tools/film_voice.mjs` | Cinematic audio builder: TTS for sparse dialogue lines placed at fixed `at` times (Kokoro, echo repeats for the unknown voice) + timeline.json (cues, lines) + `audio/mix.wav` with fx (rain, ticking, bell, glass crack, stone door, boom) and `drone` music |
| `episodes/thirteenth-minute/` | Series folder: `series.json` (bible), `ep01-the-city-stopped/` (story.md, episode.json, timeline.json, audio/, out/) |

Commands for the film:

```powershell
npm run film:voice -- episodes/thirteenth-minute/ep01-the-city-stopped
npm run stills     -- episodes/thirteenth-minute/ep01-the-city-stopped -- --times 1.5,6,9.2,11.8,14.7,21,26.5,32.2,35.6,38.9,45.6,49.6 --scale 0.5
npm run render     -- episodes/thirteenth-minute/ep01-the-city-stopped
```

Timing lives in `episode.json` → `cues` (freeze, lightsOut, tickTimes, crackStart/End, doorStart/End, veyrLookStart/End, handStart/End, fadeOut, endCardAt/Text/Sub), `lines[].at`, and `fx[].at` — the film and the sound both read the same values (stills/render auto-pick `cinematic.html` when `mode === "cinematic"`).

## Episode JSON (short version)

```json
{
  "id": "ep02", "tag": "PART 1", "fps": 24, "size": [1080, 1920],
  "tts": "kokoro", "voice": "am_michael", "voiceSpeed": 1.08,
  "music": { "style": "soft", "gain": 0.17 },
  "cast": {
    "bolt":  { "shirt": "#2d6cdf", "pants": "#232733", "skin": "#f4c94a", "hair": "#1b1b22", "voice": "am_puck", "speed": 1.1 },
    "mayor": { "shirt": "#7a2e2e", "pants": "#2a2a2a", "skin": "#e8b98a", "hair": "#d8d8d8", "hat": true, "scale": 1.18, "voice": "am_adam", "speed": 1.0 }
  },
  "scenes": [
    { "set": "town", "time": "day", "lines": [
      { "say": "In this town, nobody is allowed to sleep. Not even the mayor.", "who": "narrator", "shot": "wide" },
      { "say": "Wait. So when does anyone sleep?", "who": "bolt", "emotion": "shocked", "shot": "closeup", "pose": "shocked" },
      { "say": "Sleep is for the weak, kid. We nap standing up.", "who": "mayor", "emotion": "determined", "shot": "mid", "pose": "point", "action": "walk:left" }
    ] }
  ]
}
```

Line fields: `say`, `who` (cast id or `narrator`), `emotion` (`neutral happy sad angry shocked determined scared`),
`pose` (`talk point wave cheer shocked sad angry determined cross think look`),
`shot` (`auto wide mid closeup two low high orbit pushin pullout`),
`action` (`walk:left|right`, `run:left|right`).
Full reference and writing rules: **`AGENTS.md`**.

## Episode 1 — THE THIRTEENTH MINUTE: "The City Stopped" (cinematic film)

`episodes/thirteenth-minute/ep01-the-city-stopped/` — 50 s, 4 scenes per the brief in `story.md`:

- 1200 frames @ 24 fps, 1080×1920, rendered in **133 s** (~111 ms/frame), H.264 + AAC, 25.7 MB
- Output: `episodes/thirteenth-minute/ep01-the-city-stopped/out/ep01-the-city-stopped.mp4`
- Audio: Kokoro voices (Veyr = `am_onyx` 0.9; Unknown voice = `am_fenrir` 0.86 with echo), 16 synthesized fx events (rain, 11 clock ticks, tower bell, glass crack, stone door, final boom), `drone` music bed; peak 0.86, mean −22 dB
- Verified frames from the final MP4: aerial skyline → clock reads 11:59 with second-hand ticks → lights flicker out & rain freezes → flooded street with Veyr's boots, ripple rings & reflections → tilt up to Veyr → "Again." with pocket watch → tower bell shot → Veyr looks up → crack spreads → dial doors open into darkness → "You're early." → ringed hand emerges → "You finally remembered me." → cut to black + "WHO IS INSIDE THE CLOCK?" end card

## Verified demo (pipeline smoke test)

`episodes/demo01` — 8 lines, 21.5 s placeholder story ("In this town, nobody is allowed to sleep…"):

- TTS: 8 lines generated in ~14 s (Kokoro fp32, ~0.8× real-time on this CPU)
- Render (v2 default): 517 frames @ 24 fps, 1080×1920, **~65–70 s** (~110–130 ms/frame incl. warm-up), H.264 + AAC, ~15.6 MB
- Render (v1 before v2): 73–90 s for the same short
- Bench: 1080×1920 CDP-JPEG ≈ 100–120 ms/frame; lossless PNG ≈ 580 ms/frame (avoid for full renders)
- Output: `episodes/demo01/out/demo01.mp4` · stills: `episodes/demo01/out/stills/sheet.png`

This demo story is only a test — the real storylines come from the user.

## Visual effects — done vs planned

**Done in v2:** procedural textures (brick, plaster, roof shingles, wood, bark, grass, pavement, asphalt), fractal branching trees, alpha-masked leaf/fern/bush cards with wind sway, VSM soft shadows, HDR bloom (lanterns, lit windows, fireflies, moon/sun glow), GPU particles (fireflies, dust motes), static geometry merge, MSAA 4× HDR pipeline, CDP-JPEG fast capture.

**Planned (wave 2, needs a new "canyon/falls" set):** displacement-mapped cliffs, water with flow-map normals + foam, planar reflection, PCSS shadow upgrade, SSAO, volumetric light-shaft god rays, mist/spray particles.

## Notes

- The demo/final episode's `episode.json` is the single source of truth. `timeline.json` and `audio/` are regenerated by `npm run voice`.
- Add `--force` to `npm run voice` after editing TTS lines (otherwise existing line WAVs are reused).
- Rendering uses hardware WebGL (Intel UHD via ANGLE D3D11). `--swiftshader` forces software rendering (slower).
- Speed tips: keep the default CDP-JPEG capture; use `--scale 0.5` for motion previews; use `stills.mjs` for visual QA; `--msaa 2` or `--no-bloom` shave a little more; `--png` is only for final archival masters.
- Episode JSON can override renderer defaults: `"msaa": 2` (or 0), `"shadows": false`.
- Kokoro int8 model is much slower on this CPU than fp32 — keep `kokoro-v1.0.onnx` (fp32).
- Roadmap ideas: more sets (`room`, `vault`, `school`), more poses, subtitle styles, multi-part series helpers, thumbnail export, Edge TTS for exact caption sync.
