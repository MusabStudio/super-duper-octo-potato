# Project Zero — agent guide (OpenCode / any coding agent)

This repo turns a **story JSON** into a **1080×1920 blocky Roblox-style animated short** with
voiceover, original music, karaoke captions, camera direction and lip-sync — entirely from code.
No Roblox Studio, no Blender, no AI video generators, no paid APIs.

When the user gives a story, your job: write `episodes/<slug>/episode.json`, then run the pipeline,
**look at the stills**, fix what looks wrong, then render the MP4.

## Commands (run from repo root, PowerShell is fine)

| Step | Command |
|---|---|
| Environment check | `npm run doctor` |
| New episode skeleton | `npm run new -- episodes/ep02-slug` |
| Voice + timeline + music mix | `npm run voice -- episodes/ep02-slug` (`--force` to regenerate speech) |
| Preview stills + contact sheet (fast QA) | `npm run stills -- episodes/ep02-slug` (or `-- --times 1.0,4.5,9 --scale 0.5`) |
| Full render | `npm run render -- episodes/ep02-slug` (default: CDP JPEG q92 + `-preset fast`, fastest) |
| Lossless render (slow) | `npm run render -- episodes/ep02-slug -- --png` |
| Tune effects for a render | `--msaa 0|2|4`, `--no-bloom`, `--no-shadows`, `--pcf`, `--quality 92` |
| Fast low-res preview video | `npm run render -- episodes/ep02-slug -- --scale 0.5 --out episodes/ep02-slug/out/preview.mp4` |
| Live browser preview with audio | `npm run preview -- episodes/ep02-slug` |
| Speed benchmark | `npm run render -- episodes/ep02-slug -- --bench 24` |

Outputs: `episodes/<slug>/timeline.json`, `audio/mix.wav`, `out/<slug>.mp4`, `out/stills/sheet.png`.

**Always look at `out/stills/sheet.png` (read the image) before a full render** and after any engine change.

## Pipeline

1. `tools/voice.mjs` flattens `episode.json` lines → TTS per line (`tools/tts/kokoro_tts.py`, local
   Kokoro-82M fp32; or `edge_tts_runner.py` when `"tts": "edge"`) → word timings → `timeline.json` →
   `tools/audio_mix.py` places narration + synthesizes the music bed → `audio/mix.wav`.
2. `engine/index.html` + `engine/main.js` load `episode.json` + `timeline.json` in headless Chromium
   (Three.js r182). `window.__seek(t)` is a pure function of time: characters, camera, captions, clouds,
   particles, foliage wind. Render path: MSAA half-float target → UnrealBloom → OutputPass (sRGB).
3. `tools/render.mjs` captures each frame at `t = frame / fps` (raw CDP JPEG q92 by default, `--png` for
   lossless) and pipes it into ffmpeg (H.264/AAC, yuv420p, +faststart).

On this PC (i7-10610U, 32 GB, Intel UHD via ANGLE D3D11, no render GPU needed): v2 stack ≈ 100–120 ms/frame
(CDP-JPEG) → 21.5 s short ≈ 65–70 s; 60 s short ≈ 3–3.5 min. Lossless `--png` is ~580 ms/frame — only for
archival masters. Use `--scale 0.5` for quick motion previews. `--swiftshader` exists only as a fallback.
Worlds are built per `set|time`, and static meshes are merged per material at build time (the town goes from
277 meshes to 49 draw calls); keep new static props as plain `Mesh`es so the merge catches them, and set
`userData.noMerge = true` on anything that moves (clouds are added after the merge for that reason).

## episode.json schema

```jsonc
{
  "id": "ep02",
  "title": "Internal title",
  "tag": "PART 1",                  // small pill at top; omit to hide
  "fps": 24,                        // 24 recommended; 30 also fine
  "size": [1080, 1920],
  "msaa": 4,                        // optional: 4 default, 2 or 0 for speed
  "shadows": true,                  // optional: false disables shadows
  "tts": "kokoro",                  // "kokoro" (offline, default) | "edge" (online, exact word timing)
  "voice": "am_michael",            // narrator voice (kokoro) or e.g. "en-US-GuyNeural" (edge)
  "voiceSpeed": 1.08,               // kokoro speed; for edge converted to +8% rate
  "music": { "style": "soft", "gain": 0.17 },   // styles: soft | tense | uplift | none
  "cast": {
    "bolt":  { "shirt": "#2d6cdf", "pants": "#232733", "skin": "#f4c94a", "hair": "#1b1b22",
               "voice": "am_puck", "speed": 1.1 },
    "mayor": { "shirt": "#7a2e2e", "pants": "#2a2a2a", "skin": "#e8b98a", "hair": "#d8d8d8",
               "hat": true, "hatColor": "#1b1b22", "scale": 1.18, "voice": "am_adam", "speed": 1.0 }
  },
  "scenes": [
    { "set": "town", "time": "day",   // time: day | dusk | night   (sets are pre-built and switched per scene)
      "lines": [
        { "say": "In this town, nobody is allowed to sleep.", "who": "narrator", "shot": "wide" },
        { "say": "Wait. So when does anyone sleep?", "who": "bolt",
          "emotion": "shocked", "shot": "closeup", "pose": "shocked" }
      ] }
  ]
}
```

### Line fields
- `say` (required): the spoken sentence(s). Keep lines short (5–16 words). Non-English languages are not tested with Kokoro English voices — write English stories.
- `who`: a cast id, or omit / `"narrator"` for voice-only narration. Narrator lines keep characters on screen as listeners.
- `emotion` (speaker's face): `neutral` `happy` `sad` `angry` `shocked` `determined` `scared`. Listeners mirror `shocked`/`angry`/`scared`.
- `pose` (speaker body): `talk` (default when speaking) `point` `wave` `cheer` `shocked` `sad` `angry` `determined` `cross` `think` `look`.
- `shot`: `auto` (default) or override: `wide` `mid` `closeup` `two` `low` `high` `orbit` `pushin` `pullout`.
  Auto: narrator lines cycle wide/two/mid/pushin; character lines cycle mid/closeup/low/closeup/orbit/mid/pushin.
- `action`: optional entrance for the speaker: `walk:left` `walk:right` `run:left` `run:right` (starts off-screen and moves into the slot during the line). Avoid combining with `closeup`/`low` — use `mid`/`wide`/`two`.
- `voice` / `speed` optionally override per line.

### Voice names
- Kokoro (offline): `am_michael` `am_adam` `am_puck` `am_onyx` `am_fenrir` `am_echo` `am_eric` `am_liam` `bm_george` `bm_daniel` `bm_fable` `bm_lewis`; female `af_heart` `af_bella` `af_nicole` `af_sarah` `af_sky` `bf_emma` `bf_isabella`.
- Edge (online, exact word timings): `en-US-GuyNeural` `en-US-ChristopherNeural` `en-US-BrianNeural` `en-US-EricNeural` `en-US-AndrewNeural` `en-US-AriaNeural` `en-US-JennyNeural` `en-GB-RyanNeural` etc. Switch with `"tts": "edge"`.

### Cast / staging rules
- 1–3 cast per episode is the sweet spot (slots: 2 → x=±1.25; 3 → ±1.55 with the 3rd behind at z=-1.9). More than 3 works but only the first 3 are framed well.
- Characters are R6 blocky avatars (6 boxes + face texture). `scale` ~1.0–1.2; `hat: true` adds a hat.
- Scene `set` currently only `"town"`; `time` changes sky, fog, lights, lit windows and street lamps.
- First scene should be `day`/`dusk` for a bright hook; use `night` for mood/act 2.

## Writing episodes from a user's story (format law)

Target **60–90 s**, ~180–240 words, fast (1.05–1.15 speed). Structure:
1. **Hook (0–3 s):** the rule or impossible situation in the first sentence + a visual (wide/mid).
2. **Rule/gags (4–5 lines):** show consequences through short character lines + narrator lines.
3. **Turn (1–2 lines):** someone breaks the rule / a strange clue.
4. **Reveal (1–2 lines):** the twist, with a `pushin` or `closeup` and strong emotion.
5. **Cliffhanger / loop (1 line):** question, punchline, or "Part 2 drops next" feeling.
- Vary shots every line: never the same shot 3 lines in a row; use `wide` for rules/establishing, `closeup` + emotion for reactions, `low`/`high`/`orbit` for drama, `two` for dialogue.
- Assign `emotion` + `pose` to every character line. Match pose to emotion (shocked→shocked, angry→angry, happy→cheer/wave, thinking→think, explaining→point).
- Each scene 4–7 lines. 2 scenes (day → night/dusk) is a strong 60–75 s shape.
- Keep sentences caption-friendly: ≤ 14 characters per word ideally, no emoji, no ALL CAPS (captions uppercase automatically).
- The user supplies the storyline. Do not replace their story with your own; adapt their beats to this schema.

## Originality / safety rules
- Only original stories, characters and names. Never copy lines, rules, characters or footage from existing creators.
- Music is synthesized locally (original, license-free). TTS is local Kokoro (Apache-2.0) or Edge; don't clone real people's voices.
- No reposting other people's animations. No misleading "earn money fast" claims in content or docs.

## Project Zero 3.0 — anime layer

Purpose: procedural **anime-style** characters & cel-shaded rendering, kept separate from the R6 episode rig and the EP01 cityfilm (both untouched, both still working).

- **Shader layer** — `engine/anime/toon.js`: `animeMaterial({color, ramp:'skin|hard|soft|hair|cloth|metal', rim, rimStrength, rimPower, spec, specStrength, specPower, specCut, side, transparent, alphaTest, emissive})`; `addOutline(mesh, {thickness, color})` adds an inverted-hull child (thickness is a view fraction: 0.0026–0.0036 typical); `setAnimeKeyLight(x,y,z)` (shared uniform; call whenever the scene key light direction changes); `SHARED.uKeyDir`.
- **Character layer** — `engine/anime/character/`:
  - `builder.js`: `CharacterBuilder.create(def)` → `{ group, rig, bones, head, hair, mats, watch, update(t, state), setFace(state) }`.
  - `head.js` (HeadBuilder: parametric anime head, ears, nose, 3D brows, mouth decal `drawMouth`, `drawMouthState`), `eyes.js` (EyeBuilder + `EYE_PRESETS`: narrow/sharp/soft/round/mysterious/aggressive; `makeIrisTexture`; `createEyePair`), `hair.js` (HairBuilder: `hairClumps(style, {length, streakSide})`, `buildHair`, styles 'messy'/'spiked', lengths 'short'/'long'), `body.js` (BodyBuilder), `clothing.js` (ClothingBuilder + `buildWatch`, `coatFrontZ`), `geom.js` (loftRings, limbGeometry, tubeGeometry, solidifyGrid, bez, mergeGeos), `materials.js` (`makeCharacterMaterials`, `DEFAULT_PALETTE`), `rig.js` (REST positions, 30 bones, `createRig`, `solveTwoBoneIK` utility — untested), `animation.js` (CLIPS idle/walk/run/watch/lookup/alert, `CLIP_SPEEDS`, EXPRESSIONS ×11, `applyFace`, `updateCharacter`), `presets/veyr.js` (`VEYR_DEF`, `KIRA_DEF`).
  - Definition: `{ name, skin, face:{jawTaper,jawDepth,chinPush,cheek}, eyes:{preset,color,glow,overrides}, hair:{style,color,streak,streakSide,length}, browThickness, outfit:{ palette:{coat,lapel,shirt,trousers,boots,sole,gloves,belt,silver,skin} } }`.
  - `ch.update(t, state)`: `{ clip, blendFrom, blend, sway, rootX, rootY, rootZ, rootYaw (deg), expression, exprFrom, exprBlend, blink (0..1 closed), gaze:[x,y], mouthOpen, watch }` — pure function of `t`; no state carried.
- **Anime demo film** — `engine/scene/anime_demo.js` (`createAnimeVeyrDemo`, film id `anime_veyr_demo`, selected in `cinematic.js` when `episode.film === 'anime_veyr_demo'`). Episode: `episodes/anime-demo/veyr-demo/` (20 s, cues walkStart/walkEnd/revealAt/eyesAt/watchAt/watchEnd/lookupAt/pushAt/fadeOut/endCardAt). Run: `npm run film:voice -- episodes/anime-demo/veyr-demo` → `stills` → `render`.
- **Labs & tools** — Character Lab: `engine/anime/labs/lab_character.html/.js` (params: char, view=front|threeq|threeqR|side|back|bust|closeup|eyes|lower, expr, clip, t, blink, mouth, gaze, blendFrom, blend, exprFrom, exprBlend, yaw, pitch, dist, ty, tx, outline, bg=studio|night, shot=1). Headless shots: `node tools/lab_shot.mjs char --out <dir> --scale 0.5 --cols 4 "name|query" ...` (contact sheets `sheet.png`, `sheet_big.png`).
- **Quality profiles** — `render.mjs --profile preview|production|high` (preview: 0.5×, msaa 0, crf 22, veryfast; high: crf 15, jpeg 96, medium). `--igpu` uses Intel UHD; default is NVIDIA Quadro P520 (`--force_high_performance_gpu`).
- **Gotchas learned:** toon skin blows out white if total irradiance × skin albedo pushes past the bloom threshold — keep character key ≈1.5–2.6, few point lights near the character, bloom threshold 0.88–0.97 in bright/studio setups; the hair cap must sit behind the face plane (`(0,0.02,-0.024)`, rz 0.088) or it hides the eyes; eye groups sit at z≈0.076, yaw ±0.36 to follow the face curve; coat skirt panels are **local to their bone pivots** (`local: true` in attachParts); face parts must be parented inside `head.group` (its position is head bone + 0.108 in y).
- **Honest limits:** segmented rigid rig (no SkinnedMesh/vertex weights), no finger bones, IK helper untested, no generic env/anim labs yet, hair sway per-group. See `docs/PROJECT_ZERO_3_ARCHITECTURE.md` §8.

## Cinematic films (`"mode": "cinematic"`)
Series/short films with scripted cameras & set-pieces live in their own folder:
`episodes/<series>/series.json` (bible: premise, characters, chapters) + `episodes/<series>/<epNN-slug>/`
with `story.md`, `episode.json`, `timeline.json`, `audio/`, `out/`.

- Runtime: `engine/cinematic.html` + `engine/cinematic.js` (auto-selected by `stills.mjs` / `render.mjs` / `preview.mjs` when `episode.json` has `"mode": "cinematic"`). Same `window.__seek(t)` contract, captions, bloom, plus `#fade` (cut to black) and `#endcard` overlays.
- Film set & director: `engine/scene/cityfilm.js` → `createThirteenthMinute({episode, timeline, scene, camera, bloomPass, height})`. It owns the camera shots, Veyr (`BlockyCharacter` with coat/gloves/pocketWatch/ring/boots/eyeColor/hairStreak), clock state machine, doors, hand, water shader, rain shader, particles, lights-out, overrides `.tag`/captions/`#fade`/`#endcard` and bloom strength per frame.
- episode.json (cinematic): top-level `mode`, `film`, `tag`, `fps`, `size`, `duration`, `voice`, `cast`, `lines:[{id,who,text,at,voice,speed,echo}]`, `cues:{...}`, `music:{style:'drone',gain}`, `fx:[{type:'rain|tick|bell|crack|door|boom', at, gain, ...}]`. `film_voice.mjs` turns this into `timeline.json` + `audio/mix.wav`; cues stay in sync between picture & sound because both read the same JSON.
- Commands: `npm run film:voice -- <epDir>` (`--force` re-runs TTS), then `stills`/`render` as usual.
- Audio fx synth lives in `tools/audio_mix.py` (`fx_tick`, `fx_bell`, `fx_crack`, `fx_door`, `fx_boom`, `fx_rain`, `drone` style) — numpy only.
- Veyr's face: emotions `calm` (flat mouth + lowered brows) and `alert` (raised brows, larger eyes) plus `lookUp` (eyes shifted up) in `engine/scene/textures.js`; rig features in `characters.js` (`coat`, `gloves`, `pocketWatch`, `ring`, `boots`, `hairStreak`, `eyeColor`, poses `lookup`, `watch`).
- `cityfilm.js` gotchas (learned the hard way): the clock block is 4 piers around a hole with a black chamber (no occluder disc in front of the swinging doors); keep water above the ground and don't lay sidewalk slabs across the street; `addBox(parent,w,h,d,colorOrMaterial,...)` accepts a Material; rain is frozen via `uTime = min(t, cues.freeze)`; lights-out uses the `L(t)` flicker schedule.

## Engine files (edit carefully; keep deterministic)
- `engine/main.js` — loading, staging, per-frame state, `window.__seek`, preview mode, post chain (MSAA HDR target → UnrealBloomPass → OutputPass), URL tuning params (`msaa`, `bloom=0`, `shadows=0`, `shadowtype=pcfs`).
- `engine/scene/characters.js` — R6 rig + `POSES` library (degrees).
- `engine/scene/world.js` — procedural town + `TOWN` palettes (sky, fog, lights, bloom strength/radius/threshold, sky sprite, particle set per time), procedural materials `M(pattern, color, rx, ry)`, `mergeStatic` (draw-call merge), fractal trees/bushes, glow sprites, particles. `createTown({time})` returns `{group, background, fog, bloom, update(t)}`.
- `engine/scene/foliage.js` — `makeTreeParts(seed,{height,levels})` recursive tree geometry, `makeBushCards`, `makeLeafMaterial` (alphaTest 0.5, DoubleSide, wind sway via onBeforeCompile + `userData.uTime`), `mulberry32`.
- `engine/scene/particles.js` — `makeParticles({kind:'fireflies'|'dust'|'mist', count, box, color, size, opacity, speed, seed})`; returns `{points, material}` with uniform `uTime`.
- `engine/scene/camera.js` — `autoShot`, `cameraForShot` (pure functions of progress `p`).
- `engine/scene/captions.js` — chunking (max 3 words / 14 chars, pause-aware) + karaoke DOM.
- `engine/scene/textures.js` — procedural faces, tileable pattern textures (`makePatternTexture`: plaster, brick, roof, wood, bark, grass, pavement, asphalt), alpha foliage cards (`makeLeafTexture`: cluster, bush, fern), sky, windows, glow.
- `engine/index.html` — canvas, `#tag`, `#captions` styling (uses unitless `--u = viewportHeight/1920`); import map exposes `three` and `three/addons/`.

Visual tuning notes: bloom threshold must stay high in daylight (1.0) so white eyes/UI don't glow; HDR
emissives (lamp bulbs, lit windows ~1.2–2.6 linear, fireflies) are what bloom at dusk/night. Keep night
point lights modest (≈18) and lamp glow sprites small (1.15) — bigger values blow out faces. VSM is the
default shadow map (`renderer.shadowMap.type`), `--pcf` switches to PCFSoft; shadow radius/blurSamples are
set in `world.js`.

After editing engine files: run `npm run stills -- episodes/demo01` and inspect the sheet; then re-render.
