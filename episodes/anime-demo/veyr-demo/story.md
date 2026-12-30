# VEYR — Project Zero 3.0 anime character demonstration

20 s vertical (9:16) cinematic test film proving the anime layer:

- **Character:** Veyr built by `CharacterBuilder.create(VEYR_DEF)` — HeadBuilder (parametric anime head),
  EyeBuilder (layered golden iris, highlights, lash lines, lids, gaze), HairBuilder (messy clumps + white streak),
  BodyBuilder (superellipse limbs, gloved hands with fingers), ClothingBuilder (long coat, standing collar, lapels,
  shirt inset, silver clasp, sleeves, cuffs, belt, five chain-bone skirt panels, pocket watch, silver ring).
- **Rig/animation:** 30-bone skeleton, clips (idle / walk / watch / lookup), timestamp blending, secondary coat/hair sway,
  deterministic blink + lip-sync mouth for "Again." (12.5 s), expression calm → alert.
- **Rendering:** cel-shaded toon materials with rim + specular glints, inverted-hull outlines, VSM shadows,
  MSAA HDR → UnrealBloom → OutputPass, procedural rainy night street (facades, lamps, wet-street shader with rain hits
  and lamp/dial reflections, GPU rain that parts around Veyr, clock tower at 11:59), 7 camera beats.

## Beats

| Time | Beat |
|---|---|
| 0–3 s | Wide establishing shot of the rainy city toward the clock tower |
| 3–5 s | Low street shot: rain across the frame, lamps, glowing dial down the avenue |
| 5.1–8.25 s | Veyr walks into the scene toward camera (stride-matched root motion, coat/hair secondary) |
| 8.5–10 s | Camera pushes to his bust |
| 10–11.4 s | Extreme close-up of his golden eyes (deterministic blink) |
| 11.4–13.8 s | He raises the pocket watch, looks down: **"Again."** (12.5 s, lip-synced) |
| 14–16.4 s | Looks up toward the tower (alert expression, head/eyes move independently) |
| 16.4–19.1 s | Camera pushes past him toward the glowing 11:59 dial |
| 19.1–20 s | Fade to black + end card |

Rendered with: `npm run film:voice -- episodes/anime-demo/veyr-demo` then `npm run stills -- …` and `npm run render -- …`
