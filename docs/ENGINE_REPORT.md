# Project Zero — Engine Report

**Code-driven blocky animation studio for vertical 9:16 shorts.**
Everything — picture, voice, music, sound effects and captions — is generated from code and story JSON on this PC.
No Roblox Studio, no Blender, no AI video generators, no paid APIs, no downloaded image/audio assets.

| | |
|---|---|
| Machine | Intel i7-10610U (4c/8t, 1.8–2.3 GHz) · 32 GB RAM · Intel UHD Graphics via ANGLE D3D11 · Windows 11 |
| Stack | Three.js r182 · headless Chromium 1248 (Playwright) · ffmpeg (H.264/AAC) · Node 24 · Python 3.12 (numpy, Kokoro-ONNX, soundfile) |
| Runtimes | **Episode engine** (data-driven rule/story shorts) + **Cinematic engine** (scripted films) |
| Output | 1080×1920 · 24 fps · H.264 High + AAC 48 kHz stereo · faststart MP4 |
| Speed | 21.5 s short → 65–70 s · 50 s film → 133 s (~111–130 ms/frame including capture) |
| Codebase | 12 engine files (~2,600 lines) + 11 tool scripts (~1,200 lines) + stories/cues in JSON |

---

## 1. Architecture at a glance

```
                     ┌──────────────────────────── STORY INPUT ────────────────────────────┐
                     │  episode.json  (cast, lines, shots, poses, emotions, cues, fx)       │
                     └───────────────────────────────┬──────────────────────────────────────┘
                                                     │
                      ┌──────────────────────────────▼──────────────────────────────┐
   AUDIO PIPELINE     │  voice.mjs  /  film_voice.mjs                               │
   (Python + Node)    │   ├─ Kokoro-82M fp32 TTS  (or Edge TTS with word timings)   │
                      │   ├─ word timings → timeline.json (lines, words, cues)      │
                      │   ├─ audio_mix.py: narration placement + synthesized music  │
                      │   │   (soft | tense | uplift | drone) + synthesized fx      │
                      │   └─ audio/mix.wav   (48 kHz stereo)                        │
                      └──────────────────────────────┬──────────────────────────────┘
                                                     │
                      ┌──────────────────────────────▼──────────────────────────────┐
   PICTURE PIPELINE   │  engine/index.html  (Episode runtime)                       │
   (Browser / WebGL)  │  engine/cinematic.html (Cinematic runtime)                  │
                      │   ├─ window.__seek(t): PURE FUNCTION OF TIME                │
                      │   │   characters · camera · foliage wind · particles ·      │
                      │   │   rain/water · doors/hand/crack · captions DOM          │
                      │   ├─ post chain: MSAA 4× HalfFloat → UnrealBloom → Output   │
                      │   └─ VSM soft shadows · merged static geometry              │
                      └──────────────────────────────┬──────────────────────────────┘
                                                     │
                      ┌──────────────────────────────▼──────────────────────────────┐
   RENDER PIPELINE    │  render.mjs  (Playwright + Chromium, hardware WebGL)        │
                      │   for frame i:  __seek(i / 24)  →  CDP JPEG q92 screenshot  │
                      │   →  pipe into ffmpeg → H.264 + AAC + faststart MP4         │
                      │  stills.mjs: same seek → PNG stills + contact sheet for QA  │
                      └─────────────────────────────────────────────────────────────┘
```

**One idea holds it together: a frame is a pure function of time.** `window.__seek(t)` computes the complete
scene state for any second `t` from data alone (no physics integration, no accumulated randomness, no wall clock).
That gives frame-exact renders, instant previews at any timestamp, contact-sheet QA, and identical output between
a realtime browser preview and the offline renderer.

---

## 2. Project map

```
C:\D\Project Zero\
├─ engine\                       RUNTIME (browser, WebGL)
│  ├─ index.html / main.js       Episode runtime: loads episode.json + timeline.json, stages lines, post chain
│  ├─ cinematic.html / .js       Cinematic runtime: scripted film page, fade-to-black + end-card overlays
│  └─ scene\
│     ├─ world.js                Procedural town set (day/dusk/night) · textures · fractal trees · particles · merge
│     ├─ foliage.js              Recursive branching trees, bush/fern cards, alpha-masked wind-sway leaf material
│     ├─ particles.js            GPU fireflies / dust / mist (additive points, pure function of uTime)
│     ├─ characters.js           R6 blocky rig + 14 poses + hero features (coat, gloves, watch, ring, boots, streak)
│     ├─ camera.js               9 camera shots (wide, mid, closeup, two, low, high, orbit, pushin, pullout) + handheld
│     ├─ captions.js             Pause-aware 3-word chunking + karaoke caption DOM (active word highlighted)
│     ├─ textures.js             Canvas-generated: faces/emotions, 8 tileable patterns, leaf cards, sky, windows, glow
│     └─ cityfilm.js             THE THIRTEENTH MINUTE film: rainy city + clock tower + water/rain shaders + director
├─ tools\                        CLI (Node + Python)
│  ├─ voice.mjs                  Episode TTS + timeline + mix
│  ├─ film_voice.mjs             Cinematic TTS at fixed cue times + timeline + mix (with fx)
│  ├─ audio_mix.py               Mixer + synthesized music (soft/tense/uplift/drone) + synthesized fx
│  ├─ tts\kokoro_tts.py          Local Kokoro-82M fp32 batch TTS (Apache-2.0, offline)
│  ├─ tts\edge_tts_runner.py     Optional online Edge TTS with exact word boundaries
│  ├─ render.mjs                 Frame capture → ffmpeg; flags for scale/fps/from/to/quality/effects/bench
│  ├─ stills.mjs                 Preview stills + contact sheet (visual QA)
│  ├─ preview.mjs                Realtime browser preview with audio
│  ├─ new-episode.mjs            Episode skeleton generator
│  ├─ server.mjs                 Static file server + Chromium launcher (GPU flags)
│  └─ doctor.mjs                 Environment check (CPU/RAM/GPU/WebGL/tools/models)
├─ episodes\
│  ├─ demo01\                    Episode-mode smoke test (8 lines, 21.5 s, town day→night)
│  └─ thirteenth-minute\         Series folder
│     ├─ series.json             Series bible (premise, characters, chapters, next hook)
│     └─ ep01-the-city-stopped\  story.md · episode.json · timeline.json · audio\ · out\ep01-the-city-stopped.mp4
├─ assets\models\kokoro\         kokoro-v1.0.onnx (310 MB) + voices-v1.0.bin (27 MB) — downloaded once, git-ignored
├─ AGENTS.md                     Full authoring schema + rules for coding agents
├─ README.md                     Quick start & reference
└─ docs\ENGINE_REPORT.md         This report
```

---

## 3. Runtime A — Episode engine (data-driven shorts)

Used for the repetitive "rule story" format (e.g. *In This Town* style): a JSON script becomes a short in one command.

### 3.1 Data flow for one line

```
episode.json line {say, who, emotion, pose, shot, action}
   │
   ├─ voice.mjs → Kokoro wav + duration → timeline.json line {start, end, words[]}
   │
   ▼  at frame time t (main.js):
1. stageIndexAt(t) → which line owns the cut (gaps stay on the previous shot, no flicker)
2. charState(name, t):
     pose   = line.pose || 'talk' while speaking → back to 'idle' after (0.22–0.26 s blend)
     emotion face texture (7 emotions), mouth open while talking, deterministic blink
     action walk/run:left|right → root moves from off-screen into slot with procedural walk cycle
     listeners mirror strong emotions (shocked / angry / scared)
3. camera: shot = line.shot || autoShot(index, {speakerIsChar, castCount, action});
     cameraForShot(shot, {p, tx, t, seed}) → position/look/fov with eased dolly/orbit + handheld noise
4. world.update(t): drifting clouds, leaf wind (uTime), fireflies/dust (uTime)
5. captions.update(t): current 3-word chunk, active word highlighted
6. composer.render(): MSAA HalfFloat → UnrealBloom (per time-of-day strength/threshold) → OutputPass (sRGB)
```

### 3.2 Town set (`world.js`)

- **Built from code:** grass, plaza pavement, road with lane dashes, curbs, fence, 7 buildings (houses, shops, town hall
  with clock tower, flag, buttresses, foundation strips, windows with frames & sills, shop awnings), 5 street lamps
  (HDR bulbs + additive glow sprites + point lights at night), 8 fractal trees + bushes/ferns, mailbox, drifting clouds,
  cone hills, sun/moon sky sprite.
- **Procedural textures** (`textures.js`): tileable value-noise patterns — plaster, brick, roof shingles, wood planks,
  bark, grass, pavement slabs, asphalt — tinted per building via material color. Alpha leaf-cluster / bush / fern cards.
- **Time-of-day palettes:** `day`, `dusk`, `night` each define sky gradient, fog, hemisphere + directional light,
  lamp/glow/particle levels, particle set, bloom params and sky sprite. Worlds are pre-built per `set|time` and swapped.
- **Static merge:** every static mesh is merged per material at build time — **277 meshes → 49 draw calls** per world.
  Clouds are added after the merge (they move); glow sprites and particles are never merged.
- **Effects:** VSM soft shadows (2048, radius 5, 12 blur samples), HDR bloom (lamp bulbs ~2.6×, lit windows ~1.4×,
  fireflies 1.9×), sun/moon glow sprites (fog-exempt), fireflies + dust motes, wind-sway foliage via `onBeforeCompile`.

### 3.3 Characters (`characters.js`)

- Blocky **R6 avatar** (6 boxes + face plane) with hair cap/back/tufts, optional hat, sleeves, 7 expressions + mouth shapes + blink.
- **12 poses** (`idle talk point wave cheer shocked sad angry determined cross think look`) + `lookup` + `watch`.
- **Procedural motion** layered on top of pose targets: breathing sway, talking arm/head gesture, wave oscillation,
  cheer hop, walk/run cycles (legs/arms counter-swing, body bob, forward lean) — all pure functions of `t`.
- **Hero features** (optional per cast member): long coat with swinging panels, lapel V, silver clasp, gloved hands,
  pocket watch (HDR dial, shown only in `watch` pose), silver ring, boots, hair streak, coloured eyes,
  `calm` and `alert` faces, `lookUp` eye shift.
- **Staging:** cast slots — 2 members at x=±1.25, 3rd behind at z=−1.9; narrator lines keep characters on screen as listeners.

### 3.4 Camera language (`camera.js`)

`wide mid closeup two low high orbit pushin pullout`. Each is a closed-form function of line progress `p` with
eased dolly/orbit plus deterministic handheld noise (sine-mix, no random). Auto-sequencer avoids repeating the same
shot and alternates narrator/character grammars; every line can override with `"shot": "..."`.

### 3.5 Captions (`captions.js`)

Words are grouped into pause-aware chunks (≤3 words, ≤14 chars, split at sentence/clause pauses >0.17 s); the current
chunk pops in and the spoken word turns yellow (`#ffd84a`). Rendered as DOM over the canvas so screenshots include them.
Style: Arial Black 900, white fill, 10 px black stroke, drop shadow, bottom 300 px (at 1920).

---

## 4. Runtime B — Cinematic engine (scripted films)

`THE THIRTEENTH MINUTE — EP 01` needed bespoke shots and set-pieces, so it runs on a second page with the same
`__seek(t)` contract, driven by one big director function in `engine/scene/cityfilm.js` (929 lines).

### 4.1 The film set

- **City:** flooded street canyon (5 building rows per side with procedural lit-window facades, roof tanks, beacons),
  plaza mid-rises, 20 far skyscrapers with facades & antenna beacons, curbs, fog, sky gradient, moon/hemi light.
- **Clock tower:** stone base (brick pattern), cornices, buttresses, slate spire + beacon, lit slit windows, and a clock
  block built as **4 piers around a round opening with a pitch-black chamber behind** (so the swinging dial halves
  disappear into real darkness).
- **Clock state machine:** dial texture (radial gradient, rings, 60 ticks), 12 tick markers, dark hour/minute hands
  frozen at **11:59**, red second hand that ticks 300°→306°→312°→318° at cues (8.3 / 9.5 / 10.85 s) and stops;
  dial halves are `CircleGeometry` half-discs pivoting at ±R (hinges) and rotating inward up to 112° between
  33.9–37.7 s; a progressive glass crack (LineSegments drawRange) rides on the left door; hands/markers hide as doors open.
- **Emerging hand:** blocky forearm + cuff + palm + 4 jointed fingers + thumb + glowing silver ring; slides from
  z = −2.6 (inside the dark chamber) to +0.62 (out past the dial) with ease-out, fingers uncurling 0.95 → 0.22 rad.
- **Water shader** (GLSL): deep night base, low-frequency swell + fine ripple detail (distance-faded to kill moiré),
  crest glints, 5 warm lantern reflection streaks (alive only while lights are on), dial reflection streak down
  the street centre, **up to 4 simultaneous footstep ripple rings** (sin wave packets + splash core) fed by deterministic
  step events along Veyr's walk path.
- **Rain shader** (2400 additive line streaks): wrap-fall with lateral wind; `uTime = min(t, 11.0)` **freezes every
  streak mid-air** at the freeze cue; a dry-radius push **parts the rain around Veyr** (smoothstep cylinder, strength
  ramps in 11.9→14.5 s, fades above y≈8.5).
- **Lights-out schedule `L(t)`:** 1 before 10.95 s → 8-step flicker over 0.34 s → 0. One scalar drives lamp bulbs,
  glow sprites, point lights, tower windows, beacons, facade HDR tint, water reflections, bloom strength, clock light.
- **Camera:** 14 hand-keyed shots (aerial approach → tower 3/4 → clock close-up → street freeze → frozen tower →
  boots low-angle → tilt-up reveal → tower from street → Veyr close-up → clock extreme close-up → doors pulling back →
  Veyr alert close-up → hand push-in → black).
- **Veyr** is a `BlockyCharacter` with hero features, walking a smooth path (12.1→17.15 s), automatic footstep ripples,
  pose windows (`watch` 19.5–21.5, `lookup` 24.5–29.1, `lookup`+`alert` 38.25–41.3), and a **cool key light that follows
  him** to keep the black coat readable against the blacked-out street.

### 4.2 Cue timeline (single source of truth for picture & sound)

`episode.json → cues` + `lines[].at` + `fx[].at` are copied into `timeline.json`; `cityfilm.js` reads the same cues.
Key cues: freeze 11.0 · lightsOut 10.95 · tickTimes [8.3, 9.5, 10.85] · crack 30.9→32.3 · door 33.9→37.7 ·
veyrLook 38.25→41.3 · hand 42.8→47.0 · fadeOut 48.5 · endCard 49.05.
Dialogue: "Again." 20.35 · "You're early." 38.85 · "You finally remembered me." 44.75 (echoed ×3).

---

## 5. Audio pipeline

| Stage | Episode mode (`voice.mjs`) | Cinematic mode (`film_voice.mjs`) |
|---|---|---|
| Text → speech | Kokoro-82M fp32 local (or Edge TTS via `--tts edge`) | Same, 3 lines |
| Timing | Sequential: lead 0.45 s, gaps 0.18 / 0.55 s, tail 0.9 s | Fixed `at` times per line |
| Word timings | Estimated by character weight (or exact from Edge WordBoundary) | Same + echo repeat entries (−0.17/+0.36/+0.58 s at 34/17/8 %) |
| Music | `soft` / `tense` / `uplift` (pads, arps, kick/hat, bass — numpy) | `drone` (evolving minor pads, sub bass, sparse shimmer) |
| Sound fx | none | `rain` (stereo noise 0–11 s), `tick` (deep/light), `bell` (inharmonic partials + echoes), `crack`, `door` (stone rumble + sub + creak), `boom` |
| Mix | `audio_mix.py`: 48 kHz stereo float, narration centred, tanh soft clip, peak-normalise | Same; 16 fx events |

Kokoro facts measured on this CPU: fp32 RTF ≈ 0.7–1.1 (fine); the int8 quantised model was ~6× slower and was removed.
`kokoro-v1.0.onnx` (310 MB) + `voices-v1.0.bin` (27 MB) live in `assets/models/kokoro/` (git-ignored).
Available voices include `am_michael am_adam am_puck am_onyx am_fenrir …` and `af_heart af_bella …`.

---

## 6. Render pipeline & performance

`render.mjs`:
1. starts the static server, launches Chromium (Playwright, `--use-angle=d3d11 --enable-gpu`) at viewport = size × scale;
2. opens `engine/index.html` or `engine/cinematic.html` (auto by `mode`), waits for `window.__ready`;
3. per frame: `page.evaluate(t => __seek(t))` → CDP `Page.captureScreenshot` JPEG q92 `optimizeForSpeed`;
4. pipes buffers into ffmpeg stdin (`image2pipe → libx264 preset fast crf 18 yuv420p`, AAC 192 k, `+faststart`).

| Configuration | ms / frame | 21.5 s short | 50 s film | Notes |
|---|---|---|---|---|
| v1 PNG (before textures) | ~150–160 | 73–90 s | — | lossless PNG screenshots |
| v2 CDP JPEG q92 (current default) | ~100–130 | **65–70 s** | **133 s** | 1080×1920, bloom + VSM + MSAA |
| `--png` (lossless, textured frames) | ~580 | ~5 min | ~12 min | PNG compression hates texture noise |
| `--scale 0.5` | ~60–80 | ~40 s | — | 540×960 previews |
| `--msaa 0 / 2` | −5–10 % | — | — | edges slightly harder |
| `--no-bloom`, `--no-shadows`, `--pcf` | small deltas | — | — | tuning / fallback switches |
| `--swiftshader` | much slower | — | — | software WebGL fallback only |

GPU: headless Chromium picks **Intel UHD Graphics (ANGLE D3D11)**; the Quadro P520 is not needed. `doctor.mjs`
verifies WebGL renderer, tools and model files. `--bench N` warms up 3 frames then measures N frames without encoding.

---

## 7. Commands cheat sheet

```powershell
npm run doctor                                         # environment check
# Episode mode
npm run new    -- episodes/ep02-slug                   # scaffold episode.json
npm run voice  -- episodes/demo01 [--force]            # TTS + timeline + mix
npm run stills -- episodes/demo01 [-- --times 1,5,9 --scale 0.5]
npm run render -- episodes/demo01 [-- --scale 0.5 --from 0 --to 10 --png --msaa 2 --no-bloom --bench 24]
# Cinematic mode
npm run film:voice -- episodes/thirteenth-minute/ep01-the-city-stopped [--force]
npm run stills     -- episodes/thirteenth-minute/ep01-the-city-stopped -- --times 1.5,11.8,14.7,21,35.6,45.6 --scale 0.5
npm run render     -- episodes/thirteenth-minute/ep01-the-city-stopped
# Shared
npm run preview -- <episodeDir>                        # realtime preview with audio in browser
```

---

## 8. How a new short is made (workflow)

1. **Story → script.** The user supplies the storyline; it is written into `episodes/<series>/<ep>/story.md`
   (bible in `series.json`) and adapted to 60–75 s / 8–12 lines with hook → rule → turn → reveal → cliffhanger.
2. **episode.json.** Cast (colors, voices, hero features), scenes (`set`, `time`), lines (`say`, `who`, `emotion`,
   `pose`, `shot`, `action`) — or for films: `lines[].at`, `cues`, `fx`.
3. **Audio.** `voice` / `film:voice` → per-line wavs, `timeline.json`, `audio/mix.wav`.
4. **Visual QA.** `stills` → contact sheet `out/stills/sheet.png` → read the image, fix framing/lighting/cues (loop).
5. **Render.** `render` → `out/<ep>.mp4`; verify with ffprobe/volume/edge frames.
6. **Publish.** 9:16 MP4 for YouTube Shorts / TikTok / Instagram / Facebook.

---

## 9. Current content library

| Piece | Mode | Length | Render | Output |
|---|---|---|---|---|
| `episodes/demo01` — "Nobody Sleeps Here" (test story) | Episode | 21.5 s | ~65–70 s · 15.6 MB | `out/demo01.mp4` |
| `THE THIRTEENTH MINUTE` EP 01 — *The City Stopped* | Cinematic | 50.0 s | 133 s (111 ms/f) · 25.7 MB | `ep01-the-city-stopped/out/ep01-the-city-stopped.mp4` |

EP 01 beat list: aerial skyline → giant clock 11:59 with second-hand ticks → lights flicker out, rain freezes, newspapers hang
→ flooded street, boots walk with ripples/reflections → tilt-up reveal of Veyr, rain parts → pocket watch "Again." →
tower bell echo → Veyr looks up → glass crack → dial doors open into darkness → alert "You're early." →
hand with silver ring emerges → "You finally remembered me." → cut to black, "WHO IS INSIDE THE CLOCK?" end card.

---

## 10. Visual effects wishlist — status

| # | Effect | Status |
|---|---|---|
| 11 | Bloom (lanterns, windows, fireflies) | **Done** — UnrealBloomPass, per-time tuning, HDR emissives |
| 9 | Particle system (fireflies, dust; mist type ready) | **Done** (town emitter) · mist for a future falls set |
| 4 | Procedural textures (wood, bark, moss-like, bricks, roof, pavement…) | **Done** (8 patterns + facades + dial + newsprint) |
| 3 | Alpha-masked foliage cards | **Done** (leaf cluster, bush, fern; alphaTest, DoubleSide) |
| 2 | Fractal trees | **Done** (recursive 3–4 levels, merged) |
| 5 | Soft shadows | **Done as VSM** (radius 5, 12 blur samples) · true PCSS sampler still planned |
| 6 | Ambient occlusion | Planned (GTAO/N8AO pass; subtlest, skipped for speed) |
| 1 | Displacement cliffs | Planned (needs a canyon set) |
| 7 | Planar reflection | Planned (current: analytic reflection streaks in water shader) |
| 8 | Flow-map water | **Partial/analogous** — water shader has animated ripple detail, glints, rings; flow-map authored textures planned |
| 10 | Volumetric lighting | Planned (cheap god-ray post pass + additive shafts, not raymarch) |

---

## 11. Design decisions, constraints & gotchas

- **Deterministic by construction:** never integrate state across frames; everything is `f(t)` (seeded noise via
  `mulberry32`, sine-mix handheld, sine-based waves). First pass at any time `t` equals the final frame.
- **No GPU compute / no raymarched volumetrics:** Intel UHD iGPU budget; heavy effects are replaced by cheap
  equivalents (streak reflections, analytic water, billboard glows).
- **CDP JPEG capture** is the single biggest speed win (PNG encode of textured frames is ~4–5× slower).
- **Static merge** must run before moving objects are added; moving items (`userData.noMerge`, added after merge,
  or non-Mesh like sprites/points/lines) are excluded. Materials on merged meshes stay shared, so runtime colour
  animation (lights-out) still works.
- **`--u` CSS unit** in both HTML pages is unitless (`viewportHeight / 1920`); captions/tag/end-card scale with it.
- **Clock chamber:** no opaque disc in front of the swinging doors (it would hide them); the hole is formed by 4 piers.
- **Water vs ground:** water plane y = 0.085 above the street y ≈ 0; no sidewalk slabs across the street.
- **addBox in characters.js** accepts a colour OR a Material.
- **Kokoro fp32 only** (int8 is 6× slower on this CPU).
- **Windows CRLF warnings** on git add are harmless.

## 12. Roadmap (wave 2+)

1. **"Canyon Falls" set** for cinematic stories: displaced cliffs, waterfall water with flow-map detail + foam,
   planar reflection, mist/spray particles, volumetric god rays, PCSS upgrade, subtle SSAO.
2. **EP 02 of THE THIRTEENTH MINUTE** — who is inside the clock; reuse the city set + chamber interior set.
3. **Episode-engine polish:** more sets (`room`, `school`, `vault`), per-line `show` control, thumbnail export,
   batch queue (multiple episodes overnight), subtitle/end-card presets for the rule-story format.
4. **Distribution helpers:** automatic 6–10 s hook cut, vertical cover frame, long-form compilation stitch.

---

*Report generated for Project Zero — commit `8b582a3` (engine v2 + THE THIRTEENTH MINUTE EP 01).*
