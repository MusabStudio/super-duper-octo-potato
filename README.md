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

## What's in the box

| Path | What it does |
|---|---|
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
