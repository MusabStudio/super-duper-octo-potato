<div align="center">

# PROJECT ZERO

### Write a story. Get an animated short — entirely from code.

![Project Zero — story to animated short](docs/media/hero.jpg)

**A local, code-driven animation studio for vertical 9:16 shorts.**  
Write a story as Markdown (or just type a prompt) and Project Zero compiles it into a **1080×1920, 24 fps** short with
voice-over, original music & SFX, karaoke captions, camera direction, character animation and rendering — powered by
Three.js in headless Chromium, local Kokoro TTS and ffmpeg.

`1080×1920 · 24 fps · H.264/AAC` &nbsp;·&nbsp; `50 Node tests` &nbsp;·&nbsp; `deterministic window.__seek(t)` &nbsp;·&nbsp; `no Blender · no Roblox Studio · no paid APIs`

</div>

---

## ✨ Highlights

- **📝 Story compiler (PZ 4.0).** A plain Markdown story (cast, scenes, settings, beats, dialogue, narrator lines, camera & sound directives) is compiled into a Story IR → scene plan → choreography → camera plan → deterministic multi-track timeline → MP4. Three varied test stories + a three-scene Episode 1 ship in the repo, all compiling with **0 errors / 0 warnings / 0 unknown** lines.
- **🤖 AI authoring CLI (`npm run pz`).** Describe an idea in one line; a chat model **you** configure writes the script, the CLI validates it with the *real* compiler, asks the model to repair lines it could not understand, compiles it and renders — local servers (Ollama, LM Studio, llama.cpp) or any custom OpenAI-compatible API (base URL + API key + model id), including OpenCode Go.
- **🎭 Procedural anime layer (PZ 3.0).** One `CharacterBuilder` generates every avatar from code: parametric head, layered eyes, hair clumps, outfit + accessories, 30-bone rig, toon ramp + inverted-hull outlines, clips (idle / walk / run / sit / kneel / point / reach / wave / guard / jump…), 11 blendable expressions, blinks, gaze, lip-sync and listener reactions. **11 presets.**
- **🌍 Eight procedural sets:** ancient temple, interior room, train station, rainy city street, forest clearing, underground chamber (with optional artificial sun & stone stair), sunless kingdom square and a throne hall — each with anchors, camera presets, feature flags and day / dusk / night moods.
- **🗣 Audio, fully local.** Kokoro-82M voice-over, music beds (`soft / tense / uplift / drone / none`), synthesized SFX (bell, rumble, horn, steps, roar, whisper, whoosh…) and word-by-word karaoke captions.
- **⚙️ Deterministic by construction.** `window.__seek(t)` is a pure function of time — verified in a real browser (`tools/determinism.mjs`) and by Node tests. `npm test` runs **50 tests** (compiler + authoring CLI, all offline).

---

## 🎬 Gallery

*Every screenshot below is frames extracted from the rendered MP4s (or real headless engine / CLI output). Rendered videos are written locally to `episodes/<slug>/out/` and are git-ignored — only sources, compiled timelines and these screenshots are in the repo.*

### Episode 1 — The Kingdom Without a Sun

[![Episode 1 — The Kingdom Without a Sun](docs/media/ep1-kingdom-without-a-sun.jpg)](episodes/story-sunless-kingdom/story.md)

> A young traveller enters a kingdom where the sun vanished a hundred years ago, meets a blind old king and a Keeper hiding an oath, travels underground and finds a giant creature guarding an artificial sun. **Ends as the Sun Warden opens its eyes.**
> **3 scenes · 4 characters · 39 beats / 39 shots · 18 spoken lines (15 dialogue + 3 narrator) · 93.25 s · 2238 frames · 73.41 MB** — [story.md](episodes/story-sunless-kingdom/story.md)

### Three test stories, one generic pipeline

| | |
|---|---|
| [![Test A — The Abandoned Temple](docs/media/test-a-abandoned-temple.jpg)](episodes/story-temple/story.md) | [![Test B — The Last Message](docs/media/test-b-last-message.jpg)](episodes/story-last-message/story.md) |
| **TEST A · The Abandoned Temple** — mystery / fantasy. Kael approaches a foggy temple, enters, hears a sound, turns… and the hidden Hollow Guardian opens its eyes. `27.17 s · 652 frames · 19.57 MB` · [story.md](episodes/story-temple/story.md) | **TEST B · The Last Message** — emotional drama. Elian comes home, Kira is by the window, 10 TTS dialogue lines, the letter on the table becomes the focus, Kira's final reveal. `45.04 s · 1081 frames · 30.06 MB` · [story.md](episodes/story-last-message/story.md) |
| [![Test C — The Final Train](docs/media/test-c-final-train.jpg)](episodes/story-final-train/story.md) | [![Characters — one CharacterBuilder, eleven presets](docs/media/characters.jpg)](engine/anime/labs/lab_character.html) |
| **TEST C · The Final Train** — suspense. Ren runs onto a deserted platform, slows down, hears a train horn and a rumble, turns toward the rails — the Stranger is already waiting at the far end. `21.76 s · 523 frames · 14.05 MB` · [story.md](episodes/story-final-train/story.md) | **Characters** — Veyr, Kira, Kael, Warden from the Character Lab (headless shots). Presets: `veyr, kira, kael, elian, ren, traveler, king, keeper, stranger, creature, warden`. |

### Earlier layers (still working, still rendered)

| | |
|---|---|
| [![Veyr 3.0 — anime character demo](docs/media/veyr-3-anime-demo.jpg)](episodes/anime-demo/veyr-demo/) | [![The Thirteenth Minute EP01 — The City Stopped](docs/media/ep01-the-city-stopped.jpg)](episodes/thirteenth-minute/ep01-the-city-stopped/) |
| **PZ 3.0 — Veyr anime demo** (`20.0 s`). Rainy neon street, wet shader, clock tower at 11:59, lip-synced *“Again.”* — the anime toon/outline layer + 30-bone character. | **The Thirteenth Minute · EP 01 — The City Stopped** (`50.0 s`). Cinematic series film with scripted cameras, rainy city set, Veyr hero rig, water/rain shaders and film audio FX. |
| [![Original R6 blocky engine — Demo 01](docs/media/demo01-blocky-short.jpg)](episodes/demo01/) | **Demo 01 — Town** (`21.5 s`). The original JSON-episode engine: blocky R6 avatars, procedural town, VSM soft shadows, bloom, fireflies, karaoke captions, TTS + music. |

### AI authoring CLI

| | |
|---|---|
| [![npm run pz — interactive studio](docs/media/cli-studio.jpg)](docs/PROJECT_ZERO_AI_CLI.md) | [![npm run pz create — prompt to compiled episode](docs/media/cli-create.jpg)](docs/PROJECT_ZERO_AI_CLI.md) |
| **`npm run pz`** — interactive studio: create from a prompt, manage providers & settings, compile / stills / render existing episodes. | **`npm run pz -- create --prompt "…"`** — a real run: OpenCode Go (`deepseek-v4.1-flash`) wrote the script in one pass, 0 preflight problems, compiled locally. |

---

## 🚀 Quick start

Requirements: **Node.js 24+**, **ffmpeg** on `PATH`, Chromium/Chrome for Playwright, Python with `kokoro-onnx`, `soundfile`, `numpy`, and the Kokoro-82M v1.0 model files in `assets/models/kokoro/` (`kokoro-v1.0.onnx` + `voices-v1.0.bin`, ~350 MB, not in git). `npm run doctor` checks every dependency and prints what is missing.

```powershell
npm install
npm run doctor                    # checks Node, ffmpeg, Chromium/GPU, TTS assets

# ── 1) from a prompt (AI authoring CLI) ─────────────────────────────────────────
npm run pz                        # interactive studio → 1) Create a story from a prompt
# or one-shot:
npm run pz -- provider add --type local --preset ollama --id ollama --model qwen2.5:7b --default
npm run pz -- "A lighthouse keeper hears a knock from below the sea." --scenes 2 --seconds 50 --stills

# ── 2) from a Markdown story (story compiler, PZ 4.0) ───────────────────────────
npm run story:validate -- episodes/story-temple     # IR validation + capability audit
npm run story:plan     -- episodes/story-temple     # offline plan (no TTS)
npm run story:compile  -- episodes/story-temple     # story-ir.json, scene-plan.json, capabilities-report.json, timeline.json, audio/mix.wav
npm run story:stills   -- episodes/story-temple --scale 0.4      # contact sheet QA (out/stills/sheet.png)
npm run story:render   -- episodes/story-temple     # → episodes/story-temple/out/story-temple.mp4  (1080×1920 @ 24, H.264/AAC)
npm run story:report   -- episodes/story-temple     # measured report → out/report.md (bench, ffprobe, GPU probe)
npm run story:preview  -- episodes/story-temple     # play the compiled story in the browser with audio

# ── 3) classic JSON episodes (blocky engine, PZ 1–2) ────────────────────────────
npm run voice  -- episodes/demo01                   # TTS + timeline + music mix
npm run stills -- episodes/demo01                   # 8-frame contact sheet
npm run render -- episodes/demo01                   # → episodes/demo01/out/demo01.mp4
npm run preview -- episodes/demo01                  # realtime preview in the browser with audio
```

---

## 🧭 Three ways to make an episode

### 1) Prompt → episode with the AI authoring CLI

```powershell
npm run pz                                                                   # interactive studio
npm run pz -- "A masked courier crosses a rainy city at night to deliver one last letter."

# local servers
npm run pz -- provider add --type local --preset ollama   --id ollama   --model qwen2.5:7b --default
npm run pz -- provider add --type local --preset lmstudio --id lmstudio --model <model-id>
npm run pz -- provider add --type local --preset llamacpp --id llamacpp --model <model-id>
# custom OpenAI-compatible API (base URL + API key + model id) — or OpenCode Go
npm run pz -- provider add --type custom --preset opencode-go --id opencode-go --model deepseek-v4.1-flash --api-key <key> --default
npm run pz -- provider add --type custom --id my-api --base-url https://api.example.com/v1 --model <model-id> --api-key <key>
npm run pz -- provider test                          # tiny request → latency or a friendly error
npm run pz -- provider models                        # list model ids offered by the endpoint
npm run pz -- settings set music soft                # defaults: music, scenes, seconds, stills, render, attempts
```

```
prompt ─▶ system prompt built from the live registries ─▶ chat model ─▶ extract Markdown
       ─▶ preflight (real interpreter → validator → cast/env resolvers → planner)
       ─▶ repair passes for unknown sentences / unsupported actions (max 2 by default)
       ─▶ episodes/<slug>/{story.md, story.json, generation.json}
       ─▶ story:compile ─▶ (stills) ─▶ (render)
```

- **Providers live in `config/providers.json`** (git-ignored; override with `--config` or `PZ_CONFIG`; template in [`config/providers.example.json`](config/providers.example.json)). Fields: `type: local|custom`, `baseUrl`, `model`, `apiKey` or `apiKeyEnv` (env var wins), `flavor: openai|ollama|auto`, `headers`, `temperature`, `maxTokens`, `timeoutMs`.
- **OpenCode Go** (`…/inference/go/v1`) is supported out of the box: a per-conversation `x-opencode-session` header (shared by draft + repair passes) and a `project-zero-ai` User-Agent are sent automatically. Other gateways that need extra headers: `--header "Name: Value"` (repeatable) or `--headers '{"Name":"Value"}'`.
- **Only the story text comes from the model** — TTS, music, SFX, animation and rendering stay 100% local. Keys are never printed (masked listings; `apiKeySet` in JSON) and a key-like string typed as a label is replaced by the default label.
- **Repair loop:** any bullet the interpreter cannot match, or any unsupported action the planner would drop, is sent back to the model with the exact sentence and a suggested rewrite; the final `generation.json` records passes, timings, token usage and remaining problems.

📖 Full guide + troubleshooting: **[docs/PROJECT_ZERO_AI_CLI.md](docs/PROJECT_ZERO_AI_CLI.md)**

### 2) Markdown story → compiled short (PZ 4.0 story director)

```markdown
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
```

Scenes (`## `) each get their own `Setting:` (environment, time, features, mood). Beats are one bullet each: **staging** (`waits at the throne`, `lurks in the shadows at the far end`), **movement** (`enters`, `walks forward`, `approaches …`, `backs away`, `turns toward …`), **body** (`sits`, `kneels`, `points at …`, `looks up at the sky`, `opens its eyes`), **reactions** (`looks frightened`, `reacts with fear`, `'s expression changes to …`), **sounds** (`A distant bell tolls…`, `Name hears a low rumble…`), **camera** (`The camera slowly reveals …`, `The camera focuses on the letter on the table.`), **dialogue** (`Name: "…"`) and **narrator voice-over** (`Narrator: "…"`). Unsupported or unrecognised lines are reported honestly — never faked.

📖 Architecture, action registry, environments, limits: **[docs/PROJECT_ZERO_4_ARCHITECTURE.md](docs/PROJECT_ZERO_4_ARCHITECTURE.md)**

### 3) Classic JSON episodes & cinematic films (PZ 1–3)

```powershell
npm run new -- episodes/ep02-my-story        # JSON episode skeleton (blocky R6 engine, 1080×1920 @ 24)
npm run voice  -- episodes/ep02-my-story     # TTS + word timings + music mix
npm run stills -- episodes/ep02-my-story
npm run render -- episodes/ep02-my-story --profile production   # preview | production | high
npm run film:voice -- episodes/thirteenth-minute/ep01-the-city-stopped   # cinematic film (scripted cameras, cues, fx)
```

The R6 engine ([`engine/main.js`](engine/main.js), [`engine/scene/`](engine/scene)) renders `demo01`-style episodes: json lines with `say / who / emotion / pose / shot`, auto-sequenced cameras, blocking captions and procedural town. The **anime layer** ([`engine/anime/`](engine/anime)) adds `CharacterBuilder`, toon/outline rendering and the Character Lab (`node tools/lab_shot.mjs char --out episodes/_lab/char --shots "bust|view=bust&expr=calm"`). See [docs/PROJECT_ZERO_3_ARCHITECTURE.md](docs/PROJECT_ZERO_3_ARCHITECTURE.md).

---

## 🔧 How it works

```mermaid
flowchart LR
  subgraph Authoring
    A1[story.md / .json] --> I
    A2["prompt → chat model<br/>(local or custom API)"] --> R[preflight + repair] --> I
  end
  subgraph Compiler["engine/director (pure ESM, no three)"]
    I[story interpreter] --> IR[Story IR + validator] --> RS[cast & env resolvers] --> P[scene planner] --> C[choreography] --> CD[camera director] --> TL[timeline compiler]
  end
  TL --> V["film_voice.mjs<br/>Kokoro TTS + audio mix + SFX"]
  V --> RT["engine/story.html<br/>Three.js runtime · pure __seek(t)"]
  RT --> RD["render.mjs<br/>CDP-JPEG → ffmpeg H.264/AAC"]
  RD --> MP4["episodes/&lt;slug&gt;/out/&lt;slug&gt;.mp4"]
```

- **Story IR** carries `project, cast, environments, props, scenes, events, audio, directorialStyle, diagnostics`. Every beat keeps its source sentence.
- **Planner → choreography → camera → timeline** produce per-character tracks (`transform`, `clips`, `expressions`, `eyes`, `looks`, `freezes`, `visible`), camera shots (establishing, tracking, medium, reaction, reveal, eyes, propFocus, two-shot, over-the-shoulder, tension, look), VFX/props/SFX cues, dialogue with word timings, captions, lighting and overlays.
- **Camera director rules:** 9:16 safe framing, 180° rule for dialogue, face-aware reaction framing, seated-speaker height correction for OTS shots, deterministic hand-held shake.
- **Audio** is generated by `tools/film_voice.mjs` + `tools/audio_mix.py`: Kokoro-82M lines (cached in `audio/lines/`), music bed, SFX; dialogue starts are converged with the timeline (fixed-point recompile) so lip-sync and captions match the real audio.
- **Determinism:** `window.__seek(t)` / `window.__probe(t)` resolve all state from `t` alone — hidden actors, inactive VFX, captions, overlays and camera all included in the fingerprint. `npm run test:determinism -- episodes/story-temple` checks 5 sampling orders of `0,5,10,3,8,1` in a headless browser.

---

## 🧩 What's inside

| Area | Files | What it does |
|---|---|---|
| **Story director** | `engine/director/**` | Interpreter, validator, action registry (60 actions: 46 supported / 14 reported unsupported), cast & environment resolvers, planner, choreographer, camera director, timeline compiler, VFX registry (12 presets), runtime VFX |
| **Story runtime** | `engine/story.html`, `engine/story.js` | Loads `episode.json` + `timeline.json`, builds actors/sets/VFX, MSAA HDR → UnrealBloom → OutputPass, captions, overlays, `__seek/__probe/__sceneStats` |
| **AI authoring** | `tools/pz.mjs`, `engine/director/authoring/*` | Provider settings + requests (OpenAI-compatible & native Ollama), prompt builder from the live registries, Markdown extraction, preflight + repair, interactive studio |
| **Anime layer** | `engine/anime/**` | Toon shader + outlines, `CharacterBuilder` (head, eyes, hair, body, clothing, accessories), 30-bone rig, clips, 11 expressions, Character Lab + `tools/lab_shot.mjs` |
| **Blocky R6 engine** | `engine/main.js`, `engine/scene/**` | Procedural town (day/dusk/night), R6 avatars, 9 camera shots, VSM shadows, bloom, particles, captions, `window.__seek(t)` |
| **Cinematic film** | `engine/scene/cityfilm.js` | The Thirteenth Minute: scripted cameras/set-pieces, clock state machine, rain/water shaders, lights-out, end card |
| **Audio** | `tools/film_voice.mjs`, `tools/voice.mjs`, `tools/tts/*`, `tools/audio_mix.py` | Kokoro-82M local TTS (offline; optional Edge TTS), music synthesis, SFX synth, mixing |
| **Render & QA** | `tools/render.mjs`, `tools/stills.mjs`, `tools/preview.mjs`, `tools/determinism.mjs`, `tools/story.mjs`, `tools/report` | CDP-JPEG frame capture → ffmpeg, quality profiles, contact sheets, browser preview, determinism check, reports |
| **Tests** | `tests/story-director.test.mjs`, `tests/authoring-cli.test.mjs` | 50 Node tests (parsing → planning → camera → timeline → determinism; provider config, mock HTTP servers, CLI, repair loop, full compile run) |

---

## 🌍 Environments · 👤 Presets · 🎬 Actions

**8 procedural environments** (`Setting:` keywords in brackets):
`temple` (ruins, broken pillars, glyph door, altar, runes) · `interior_room` (window, table, chair, lamp, letter) · `train_station` (tracks, platform, canopy, lamps, sign) · `city_street` (buildings, wet street, clock tower, rain) · `forest_clearing` (trees, rocks, bushes, mist, fireflies) · `underground_chamber` (crystals, stalactites + opt-in `artificial sun`, `stone stair`) · `sunless_kingdom` (citadel gate with hollow sun emblem, broken sundial, houses, banners, braziers) · `throne_hall` (colonnade, tall moonlit windows, stone throne with floating sun ring, banners, candles). Time presets: `day | dusk | night`.

**11 character presets** (all built by the same `CharacterBuilder`):
`veyr` · `kira` · `kael` · `elian` · `ren` · `traveler` · `king` · `keeper` · `stranger` · `creature` · `warden`

**Action vocabulary (60):** 46 supported — movement (`ENTER EXIT WALK RUN APPROACH RETREAT STOP TURN FOLLOW MOVE_TO LOOK_AT LOOK_AWAY`), body (`STAND SIT CROUCH KNEEL JUMP LAND LEAN POINT REACH WAVE RAISE_HAND LOWER_HAND OPEN_EYES`), interaction (`APPROACH_OBJECT`), reactions (`SURPRISE FEAR ANGER CONFUSION SADNESS RELIEF DETERMINATION CURIOSITY SUSPICION`), cinematic (`DRAMATIC_ENTRANCE SLOW_TURN SLOW_WALK FREEZE_IN_PLACE LOOK_UP LOOK_BEHIND REVEAL APPROACH_CAMERA`), optional (`BLOCK DASH DODGE`).
**Unsupported & honestly reported** (dropped by the planner with reason + suggestion, never faked): `PICK_UP DROP HOLD PLACE OPEN CLOSE TOUCH INTERACT_WITH EVADE ENERGY_CHARGE ENERGY_RELEASE IMPACT_REACTION FALL RECOVERY`.

**VFX presets (12):** `mist, dust, rain, sparks, glow, energyAura, lightBurst, groundRipple, magicCircle, crack, shockwave, screenFlash` (aura / circle / crack / shockwave flagged as stylised approximations). **SFX:** bell, rumble, train horn / horn, steps, roar, whisper, whoosh, door, crack, boom, rain, tick.

---

## 📊 Measured benchmarks

All numbers below are measured on this machine (Intel i7-10610U, 32 GB RAM, NVIDIA Quadro P520 via ANGLE D3D11, production profile: 1080×1920 @ 24 fps, CDP-JPEG q92, ffmpeg preset fast). Sources: `episodes/*/out/bench.json` and `out/report.md`.

| | **EP 1 — The Kingdom Without a Sun** | **Test A — The Abandoned Temple** | **Test B — The Last Message** | **Test C — The Final Train** |
|---|---|---|---|---|
| Scenes / characters | 3 / 4 | 1 / 2 | 1 / 2 | 1 / 2 |
| Beats / camera shots | 39 / 39 | 11 / 11 | 16 / 16 | 9 / 9 |
| Dialogue lines (TTS) | 18 (15 + 3 narrator) | 0 | 10 | 0 |
| SFX / VFX cues | 2 / 2 | 2 / 2 | 0 / 1 | 3 / 1 |
| Duration | 93.25 s | 27.17 s | 45.04 s | 21.76 s |
| Frames rendered | 2238 | 652 | 1081 | 523 |
| Capture bench (24 frames) | 91 ms/frame | 56 ms/frame | 54 ms/frame | 57 ms/frame |
| Full render wall time | 237.9 s (106 ms/frame avg) | 60.4 s (93 ms/frame) | 101.2 s (94 ms/frame) | 58.5 s (112 ms/frame) |
| MP4 size | 73.41 MB | 19.57 MB | 30.06 MB | 14.05 MB |
| Peak draw calls / triangles* | 121 / 32,552 | 276 / 62,696 | 237 / 58,240 | 276 / 60,174 |
| Diagnostics | 0 errors · 0 warnings · 0 unknown · 0 unsupported | same | same | same |
| Browser determinism | PASS | PASS | PASS | PASS |

<sub>* main scene colour pass only (shadow maps and post passes excluded), probed at 540×960 msaa 0 via `window.__sceneStats(t)`. Earlier films: demo01 21.5 s · The Thirteenth Minute EP01 50.0 s · Veyr 3.0 anime demo 20.0 s.</sub>

---

## 🧪 Testing & determinism

```powershell
npm test                                              # 50 Node tests: compiler (30) + AI authoring CLI (20)
npm run test:determinism -- episodes/story-temple     # browser: identical state at identical t in any order
npm run test:determinism -- episodes/story-sunless-kingdom
```

- **Compiler tests** cover parsing, cast/preset/voice extraction, dialogue & narration → action vocabulary, IR validation, capability audit, environment registry, planner staging & beats for all stories, choreography/eye timelines, track samplers, camera continuity/180° rule/OTS framing, timeline shape & captions, determinism, and Episode 1's three scenes.
- **Authoring CLI tests** cover provider config/masking/secret hygiene, OpenAI-compatible & native Ollama request building, response extraction, prompt content + example validity, preflight problem reporting, mock local HTTP servers (success, 401/404/400, empty, non-JSON, connection refused, timeout, `/models` + Ollama `/api/tags`), OpenCode Go session headers, `--header` merging, CLI provider/settings commands, the create → repair loop, `--no-repair`, overwrite protection, secret-leak checks and a full `create --compile` run through the real engine.
- **Zero external services** are needed for tests; the authoring tests use local mock HTTP servers on `127.0.0.1`.

---

## 📚 Docs

| Document | Contents |
|---|---|
| [docs/PROJECT_ZERO_4_ARCHITECTURE.md](docs/PROJECT_ZERO_4_ARCHITECTURE.md) | PZ 4.0 story-to-animation director: pipeline, Story IR, interpreter grammar, action registry, environments, planner, camera rules, timeline, runtime, determinism, Episode 1 & test story details, benchmarks, limitations |
| [docs/PROJECT_ZERO_AI_CLI.md](docs/PROJECT_ZERO_AI_CLI.md) | AI authoring CLI guide: quick start, interactive studio, provider settings (local / custom / OpenCode Go), headers, create flags, how generation + repair works, privacy, troubleshooting |
| [docs/PROJECT_ZERO_3_ARCHITECTURE.md](docs/PROJECT_ZERO_3_ARCHITECTURE.md) | PZ 3.0 anime layer: toon/outline shaders, `CharacterBuilder` anatomy, rig & clips, expressions, Character Lab, anime demo film, quality profiles |
| [docs/ENGINE_REPORT.md](docs/ENGINE_REPORT.md) | Engine v2 report: procedural town, foliage, particles, VSM shadows, bloom, merge optimisations, benchmarks |
| [AGENTS.md](AGENTS.md) | Working guide for coding agents: commands, schema, rules, gotchas |

---

## ⚠️ Honest limits

- **Rig:** segmented rigid 30-bone rig — no skinned mesh, no finger bones, no hand-target or foot IK, no ragdoll. Expressions are eye/brow/mouth blends; "pick up / place / hold / open a door" are **not** supported and are reported as such.
- **Performance profiles & reveal patterns are partial:** `personality` is parsed and stored but does not yet drive separate timing/camera tables; reveals are one generic family (push-in / tilt / eyes close-up / prop focus).
- **AI authoring depends on the chosen model:** small local models may leave unknown sentences after repair passes — they are printed and stored in `generation.json`, and the episode still compiles with those beats dropped/reported like a hand-written draft. Only chat-completions endpoints are supported (no streaming, no tool calling, no image models). Reasoning models spend tokens thinking — raise `--max-tokens` if needed.
- **Multi-scene stories** cut between sets with a fade to black; all sets of an episode are built up front (memory / shader programs grow with the number of distinct sets).
- **`story:preview`** is a local browser playback page with audio, not a timeline scrubbing editor. Character Lab / `lab_shot.mjs` covers character presets, not a generic scene editor.
- **Kokoro** provides real line durations only; word-highlight timings inside a line are interpolated (`voiceWordTimingsEstimated: true`).
- **GPU probe** in reports counts the main scene colour pass without shadow/post passes — a scene-complexity indicator, not a GPU capture benchmark. Benchmark numbers are for this laptop's hardware.
- **Not in git:** rendered MP4s, stills, audio caches, TTS models and `config/providers.json` (provider keys) are git-ignored; they are produced locally by the commands above.

---

## 🗂 Project layout

```
engine/
  director/          PZ 4.0 pure compiler: story-interpreter, story-ir, actions, characters, environments,
                     scene-planner, choreography, camera-director, timeline, vfx, core, runtime, authoring
  anime/             PZ 3.0 character layer: character/ (builder, head, eyes, hair, body, clothing, rig, animation,
                     extras, presets), toon.js, labs/ (Character Lab)
  scene/             world.js, foliage.js, particles.js, characters.js, camera.js, captions.js, textures.js, cityfilm.js, anime_demo.js
  story.html/.js     PZ 4.0 story runtime          index.html / main.js — R6 blocky runtime          cinematic.html / .js — films
episodes/
  story-sunless-kingdom/   Episode 1 (3 scenes) — story.md, story.json, compiled IR/plan/timeline, audio/, out/ (local)
  story-temple/ story-last-message/ story-final-train/   the three test stories
  demo01/  thirteenth-minute/ep01-the-city-stopped/  anime-demo/veyr-demo/   earlier layers
tools/               pz.mjs (AI authoring CLI), story.mjs (PZ 4.0 CLI), render.mjs, stills.mjs, preview.mjs, determinism.mjs,
                     film_voice.mjs, voice.mjs, audio_mix.py, tts/ (kokoro_tts.py), lab_shot.mjs, server.mjs, doctor.mjs
tests/               story-director.test.mjs (30), authoring-cli.test.mjs (20)
docs/                architecture docs, AI CLI guide, media/ (README screenshots)
config/              providers.example.json (copy to providers.json or use `npm run pz` → Providers & settings)
```

<div align="center">

**Built with** [Three.js](https://threejs.org) · [Playwright](https://playwright.dev) headless Chromium · [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M) (Apache-2.0) · ffmpeg · Node.js

*Repo: [github.com/MusabStudio/super-duper-octo-potato](https://github.com/MusabStudio/super-duper-octo-potato)*

</div>
