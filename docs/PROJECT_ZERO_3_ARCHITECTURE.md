# Project Zero 3.0 — Architecture & Migration Plan

Status: living document. Phase 0 complete; phases 1–3 in progress (see §8 status table, updated as work lands).

## 1. Audit of the existing repository (pre-3.0)

Commit `ad37378`. Stack: Three.js **0.182.0**, playwright-core **1.66.1**, Chromium 1248, Node 24.21, Python 3.12.10,
ffmpeg N-126374, Kokoro-ONNX 0.7.0 (fp32 model). Git tree clean at audit time.

| Area | Files | LOC | State |
|---|---|---|---|
| Episode runtime | `engine/index.html`, `engine/main.js` | ~340 | Works. Deterministic `window.__seek(t)`, MSAA HDR → UnrealBloom → OutputPass |
| Episode set | `engine/scene/world.js`, `foliage.js`, `particles.js` | ~590 | Procedural town (day/dusk/night), 8 textures, fractal trees, alpha foliage, fireflies/dust, static merge (277→49 meshes) |
| Blocky characters | `engine/scene/characters.js`, `textures.js` | ~680 | R6 blocky rig, 7 expressions, 14 poses, walk/talk, hero extras (coat, gloves, watch, ring, boots, streak, eyeColor, calm/alert) |
| Camera / captions | `camera.js`, `captions.js` | ~215 | 9 shots, 3-word karaoke captions |
| Cinematic runtime | `engine/cinematic.html/.js`, `engine/scene/cityfilm.js` | ~1,120 | THE THIRTEENTH MINUTE EP 01: rainy city, clock tower (ticks → freeze → crack → doors), ringed hand, water/rain shaders, 14 shots |
| Audio | `tools/voice.mjs`, `film_voice.mjs`, `audio_mix.py`, `tts/*.py` | ~740 | Kokoro fp32 local TTS, optional Edge TTS, word timings, synthesized music (soft/tense/uplift/drone) + fx (rain, tick, bell, crack, door, boom) |
| Render / QA | `render.mjs`, `stills.mjs`, `preview.mjs`, `server.mjs`, `doctor.mjs` | ~430 | CDP JPEG capture → ffmpeg; contact sheets; live preview; env check |
| Content | `episodes/demo01`, `episodes/thirteenth-minute/...` | — | Verified renders: demo01 (21.5 s), EP01 (50 s) |
| Docs | `README.md`, `AGENTS.md`, `docs/ENGINE_REPORT.md` | — | Complete for v2 |

### 1.1 Baseline benchmark (before any 3.0 change)

`render.mjs --bench 24` = 3 warm-up frames + 24 measured frames, 1080×1920, CDP JPEG q92, CDP capture → not encoded.

| Benchmark | GPU selected | ms / frame | Est. 21.5 s | Est. 50 s |
|---|---|---|---|---|
| `demo01` (episode runtime, town) | Intel UHD (v2 default) | **119** | ~1.0 min | — |
| `demo01` (episode runtime, town) | **NVIDIA Quadro P520** (`--force_high_performance_gpu`) | **62** | ~0.5 min | — |
| `ep01-the-city-stopped` (cinematic runtime) | Intel UHD | **130** | — | ~2.6 min |
| `ep01-the-city-stopped` (cinematic runtime) | **NVIDIA Quadro P520** | **60** | — | ~1.2 min |

**Finding (Phase 0):** headless Chromium picks Intel UHD by default even though `nvidia-smi` sees the Quadro P520.
Adding `--force_high_performance_gpu` to the ANGLE/D3D11 flag set switches WebGL to the Quadro P520 and is **~2× faster**
on both runtimes. (`--use-angle=vulkan` also reaches NVIDIA; `--force_high_performance_gpu` + D3D11 is kept as default.)
`--igpu` restores the Intel path. This gives ~2× GPU headroom for toon shading, outlines and richer geometry.

### 1.2 Limitations found

- Characters are blocky R6 boxes with flat faces — fine for *In This Town* rule stories, **not** for anime cinematography.
- Materials are Lambert/Basic only: no toon ramp, no rim light, no inverted-hull outlines, no speculars.
- No skeletal hierarchy, no animation clips/blending (poses are per-frame blended directly), no IK, no lip-sync visemes.
- No reusable procedural environment API (town & city are purpose-built), no interiors, no nature/cliffs, no level-of-detail.
- One monolithic film file (`cityfilm.js`) — works, but 3.0 needs reusable anime modules that it can later consume.
- Quality is global (flags per render), no named quality profiles.
- No character / environment / animation labs.

## 2. Proposed Project Zero 3.0 architecture

Keep the v2 system intact as the **production layer** (episode engine + cinematic EP01). Add an **anime layer** under
`engine/anime/` that is built in parallel, tested in labs, and only then wired into production.

```
engine/
  anime/                          NEW — reusable anime engine
    toon.js                       Toon materials (ramp DataTexture), rim light, spec, skin/hair/cloth/metal presets,
                                  inverted-hull outline (back-face expanded shell, configurable width/colour), quality helpers
    character/
      builder.js                  CharacterBuilder.create(def) — orchestrates the builders below
      head.js                     HeadBuilder: parametric anime head (lathe/parametric surface), ears, nose, neck,
                                  eyelids, lash lines, brows, mouth decal system
      eyes.js                     EyeBuilder: sclera, textured iris (layers/highlights), pupil, upper/lower lids,
                                  gaze control, blink; presets sharp/soft/narrow/round/mysterious/aggressive
      hair.js                     HairBuilder: curved tapered clump generator (tube/ribbon geometry along beziers),
                                  bangs/side/back/layers, spiky/messy/straight/long styles, streak colours, sway bones
      body.js                     BodyBuilder: parametric torso/pelvis/limbs from superellipse rings, hands with fingers,
                                  boots, anime proportions (height/headScale/shoulderWidth/slim/athletic)
      clothing.js                 ClothingBuilder: shirt, vest, coat shell, lapels, collar, sleeves, gloves, trousers,
                                  belt, boots, clasp; chain-bone coat skirt panels for secondary motion
      rig.js                      Skeleton: THREE.Bone hierarchy (root, pelvis, spine, chest, neck, head, clavicles,
                                  upper arms, forearms, hands, fingers, thighs, shins, feet, coat chain, hair chain)
      animation.js                Clip library (THREE.AnimationClip-style keyframe tracks evaluated analytically),
                                  pose blending (slerp/lerp with transition windows), state windows, lipsync visemes,
                                  deterministic secondary sway (hair/coat), blink/gaze
      presets/veyr.js             Character definition presets (Veyr 3.0 + generic templates)
    postfx.js                     Optional filmic grade/vignette helpers layered on the existing bloom chain
    labs/
      lab_character.html/.js      Character Laboratory
      lab_environment.html/.js    Environment Laboratory (Phase 4)
      lab_animation.html/.js      Animation Laboratory (Phase 3)
tools/
  lab_shot.mjs                    Headless screenshot tool for lab pages (contact sheets, benchmarks)
  render.mjs +quality profiles     preview | production | high
docs/PROJECT_ZERO_3_ARCHITECTURE.md
```

### 2.1 Design rules (non-negotiable)

1. **Determinism:** every new system is a pure function of `t` (or a clip evaluated at `t`); no state carried between
   frames, no `Math.random()` in render paths (seeded `mulberry32` for construction only).
2. **No heavy new dependencies:** reuse Three.js addons (`BufferGeometryUtils`), numpy, ffmpeg. No physics engine, no
   raytracers, no WebGPU.
3. **Hardware budget:** Quadro P520 4 GB. Draw calls controlled by merging within each character (hair black / hair white /
   skin / coat / metal …), no per-clump draw calls. Target < +40 ms/frame at 1080×1920 for the anime character over the
   existing baseline.
4. **Backward compatibility:** `episodes/demo01`, `episodes/thirteenth-minute/ep01-*`, all `tools/*` commands keep working
   unchanged. New features are opt-in.
5. **Rig strategy:** segmented **bone hierarchy** (`THREE.Bone`/`THREE.Object3D` tree, one merged mesh per material per
   segment) with overlapping rounded joint caps so limbs bend cleanly at anime angles. Skin weights/`SkinnedMesh` are
   deliberately not used in 3.0 phase 3 — rigid segmented rigs avoid procedural skinning artefacts on this budget; the
   `rig.js` API leaves room to add `SkinnedMesh` later.
6. **Materials:** toon ramps via `MeshToonMaterial` + gradientMap DataTexture; rim term injected through a shared
   `onBeforeCompile` patch or a compact custom `ShaderMaterial`; outlines as inverted hull only on silhouette-relevant
   meshes (head, hair, coat, limbs, boots) with per-material thickness (hair/boots thicker, cloth thinner).

## 3. Phase plan & deliverables

| Phase | Scope | Deliverable / verification |
|---|---|---|
| 0 | Audit, GPU selection, baseline | this document, doctor update, NVIDIA default (~2×) |
| 1 | Toon ramp + rim/spec, inverted-hull outlines, anime lighting presets, render quality profiles (`preview`/`production`/`high`) | toon/outline test rendered via `lab_shot.mjs`, stills inspected |
| 2 | CharacterBuilder: HeadBuilder, EyeBuilder, HairBuilder, BodyBuilder, ClothingBuilder, materials | **Veyr 3.0** procedural anime character in Character Lab (multi-angle contact sheet, expressions) |
| 3 | Bone rig, clips (idle/walk/run/watch/lookup/alert/turn), blending, face controller, lipsync mouth, hair/coat secondary, simple 2-bone IK helper | Animation Lab contact sheets + determinism test (random timestamp renders identical) |
| 4 | Reusable environment generators (city API refactor, interior room, forest/cliff, fantasy gate), lighting profiles | Environment Lab contact sheets |
| 5 | Camera director API + reusable effect presets (energy burst, magic circle, shockwave, flash, impact rings) | cinematic demo |
| 6 | Production integration: `CharacterBuilder` used by a cinematic episode / new film using anime layer; old EP01 preserved | new rendered short + regression renders of demo01 & EP01 |
| 7 | Benchmarks, memory/draw-call profiling, final report | numbers + updated docs |

## 4. Character (Veyr 3.0) target definition

```js
CharacterBuilder.create({
  name: 'veyr',
  proportions: { height: 1.82, headScale: 1.0, shoulderWidth: 1.04, build: 'athletic' },
  face:   { shape: 'sharp', jaw: 0.9, chin: 0.85 },
  eyes:   { preset: 'narrow', color: '#e2a72e', glow: 0.35 },
  hair:   { style: 'messy', color: '#0d0e14', streak: { color: '#eef0f6', side: -1 }, length: 'short' },
  body:   { type: 'athletic' },
  outfit: { type: 'long_coat', coat: '#12141d', lapel: '#2a3046', shirt: '#171a24', trousers: '#181c28',
            boots: '#2e364c', gloves: '#0c0d12', clasp: true, belt: true, ring: true, watch: true }
})
```

## 5. Hardware constraints & budgets

- Quadro P520 4 GB: 1080×1920 MSAA 4× half-float + bloom + VSM shadows already fits; budget per character ≈ 30–60k
  triangles and ≈ 12–20 draw calls (merged by material), 0 extra shadow maps.
- CPU (i7-10610U): TTS once per episode (~14 s for 8 lines); math per frame for animation must stay < 1 ms.
- Memory: textures generated as canvas/Data 256–512 px; total character textures < 8 MB.

## 6. Risks

- Procedural anime faces are the hardest visual target: head/eye/hair proportions must be iterated on contact sheets
  (front, 3/4, side, close-up) before animation.
- Merging hair clumps into one mesh per material forbids per-clump sway; secondary motion is therefore applied at the
  hair-group / lock level (a few sway groups: bangs, side locks, back) rather than per vertex.
- Outline thickness must stay subtle at 1080×1920 portrait framing; values are tuned per body part and verified in stills.
- Keep the old R6 rig untouched: `characters.js` stays for episode mode & EP01; new rig lives in `engine/anime/character/`.

## 7. Verification protocol (every phase)

1. `node tools/lab_shot.mjs <lab> ...` or `npm run stills -- <ep>` → contact sheet PNG → **read the image**.
2. Fix visual issues, repeat until acceptable.
3. `render.mjs --bench` compare against the baseline table in §1.1.
4. Regression: `stills` on `demo01` and `ep01` still render; `doctor` clean.
5. Commit with a descriptive message.

## 8. Status log (delivered in this iteration)

### Phase 0 — DONE (audit, GPU selection, baseline)
- Audit recorded in §1. Tools: Node 24.21, Three 0.182.0, playwright-core 1.66.1, Python 3.12.10, Kokoro-ONNX 0.7.0, ffmpeg N-126374.
- **GPU finding:** Chromium's default adapter is Intel UHD; `--force_high_performance_gpu` switches ANGLE/D3D11 to the **NVIDIA Quadro P520** (~2× faster). Now the default in `tools/server.mjs` (`GPU_ARGS`); `--igpu` restores Intel; `doctor.mjs` reports both.
- Baseline after adopting NVIDIA (1080×1920, CDP JPEG q92, 3 warm-up + 24 measured frames):
  `demo01` **58–62 ms/frame** · `ep01-the-city-stopped` **56–60 ms/frame** (Intel: 119 / 130 ms). Preview profile (540×960, msaa 0): 33 ms/frame.

### Phase 1 — DONE (anime cel-shading foundation)
- `engine/anime/toon.js`: `animeMaterial()` = MeshToonMaterial + nearest-filter gradient ramps (skin/hard/soft/hair/cloth/metal), **patch-injected rim light and hard-stepped specular glints** (world-space normal/pos varyings, shared key-light uniform `setAnimeKeyLight`), `outlineMaterial()` + `addOutline()` = inverted-hull back-face shells whose thickness is in view-fraction units (≈ screen-height ‰), cached per (colour, thickness).
- Outlines applied to head, hair clumps, coat shell/lapels/collar, sleeves, skirt panels, trousers, boots (thin 0.0026–0.0036); not on silver/clasp/joint balls (no double outlines on joints).
- Quality profiles in `tools/render.mjs`: `--profile preview | production | high` (preview = 0.5×, msaa 0, crf 22, veryfast; high = crf 15, jpeg 96, medium; explicit flags override).
- Visual evidence: Character Lab contact sheets `episodes/_lab/char1/` (front/threeq/side/bust/closeup/eyes), `episodes/_lab/expr1/` (10 expressions), `episodes/_lab/clips1/` (clips + Kira preset), and the rendered anime demo below.

### Phase 2 — DONE (procedural anime character)
- `engine/anime/character/`: `builder.js` (`CharacterBuilder.create(def)`), `head.js` (HeadBuilder: parametric anime head surface with V-jaw/cheek/crown shaping, ears, nose, 3D brows, mouth decal system, eye sockets), `eyes.js` (EyeBuilder: almond sclera, canvas-gradient **layered iris** with limbal ring/pupil/2 highlights, upper lash + outer flick + lower lash + crease, blink via lid scaling, gaze, iris scale; presets narrow/sharp/soft/round/mysterious/aggressive), `hair.js` (HairBuilder: tapered ribbon-tube clumps along beziers — bangs, side locks, crown/nape, streak groups, sway bones, cap), `body.js` (BodyBuilder: superellipse loft torso/pelvis/neck, limbs with rounded caps, gloved hands with 4 fingers + thumb, boots with sole/heel), `clothing.js` (ClothingBuilder: coat shell, shirt inset, lapels, standing collar, 3D silver clasp, sleeves, cuffs, belt+buckle, back/side/front skirt panels solidified from curved grids, pocket-watch prop), `materials.js`, `rig.js`, `presets/veyr.js` (VEYR_DEF + KIRA_DEF proving reuse).
- Veyr 3.0 verified from front / 3-quarter / side / back / full-body / bust / extreme close-up / eyes close-up; consistent face across angles, readable golden eyes, white streak, coat panels, ring/watch.
- Character Lab: `engine/anime/labs/lab_character.html/.js` + `tools/lab_shot.mjs` (headless multi-shot contact sheets). URL params: `char, view, expr, clip, t, blink, mouth, gaze, yaw, pitch, dist, ty, tx, outline, bg, shot`.

### Phase 3 — PARTIAL (rig & animation) — delivered & tested parts
- 30-bone skeleton (`rig.js`: root, pelvis, spine, chest, neck, head, 4 hair bones, clavicles/upper arms/forearms/hands R+L, thighs/shins/feet R+L, coat chain back1→back2, side L/R, front L/R). Segmented rigid skinning: merged mesh per material per bone + overlapping joint balls; **not** vertex-weighted `SkinnedMesh`.
- Clips (pure functions of time): `idle, walk, run, watch, lookup, alert`; blend via `blendFrom/blend` windows; stride-matched root speeds `CLIP_SPEEDS = { walk: 1.16, run: 3.36 } m/s`; secondary motion for 6 coat bones + 4 hair bones (sine-based, deterministic, responsive to movement).
- Face controller (`applyFace`): 11 expressions (calm, serious, determined, alert, happy, smirk, angry, sad, shock, fear, confused) blending numeric params; blink, gaze, iris scale, lip-sync mouth (open/curve/smirk), brow raise/tilt/asymmetry.
- **Not delivered in Phase 3 (honest):** hand IK is only a helper (`solveTwoBoneIK` in rig.js, not wired/tested); no finger bones; hair sway is per-group not per-clump; no AnimationMixer/AnimationClip objects (custom analytic clips instead).

### Phase 5 — PARTIAL/DONE as demo (anime cinematic demo)
- `engine/scene/anime_demo.js` (film id `anime_veyr_demo`, selected in `cinematic.js`): toon-lit rainy night street (facade buildings, lamps, clock tower with 11:59 dial, wet-street shader with rain-hit rings + lamp/dial reflections, GPU rain that parts around Veyr, fog, bloom), 7 camera beats, Veyr animated with clips + lip-synced "Again." (12.5 s), fade-to-black + end card.
- Episode folder `episodes/anime-demo/veyr-demo/` (episode.json, story.md). Rendered `out/veyr-demo.mp4`: **20.0 s, 480 frames, 1080×1920, 38.8 s render (81 ms/frame incl. warm-up), 26.3 MB**, audio mean −23.7 dB. Bench 53 ms/frame.

### Phase 4 / 6 / 7 — NOT delivered as separate generic systems (scope of this iteration)
- No generic Environment Lab / Animation Lab pages yet (environments are still the purpose-built town (episode engine), city (EP01) and anime street (demo); the animation state is inspectable in Character Lab via `clip=…&t=…`).
- EP01 `the-city-stopped` and `demo01` were left untouched and re-verified (stills + bench) — no regression.
- Visual effects library (energy bursts, magic circles, etc.) not built; existing bloom + shaders + particle systems remain.
- Next iteration candidates: wire Veyr 3.0 into EP02, generic environment builders, animation lab, per-clump hair physics-free sway, foot IK / contact planting validation, skinned deformable cloth.
