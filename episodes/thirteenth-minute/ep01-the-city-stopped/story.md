# THE THIRTEENTH MINUTE

**Genre:** Dark fantasy · Mystery · Sci-fi · Suspense
**Format:** 40–60 second episodes, vertical 9:16

**Premise:** There is a city where time stops every night at 11:59 PM. Nobody knows why. One mysterious man is the only person who can move freely when the clock stops. But he has no memory of what happens during the missing minute.

---

## MAIN CHARACTER — VEYR

- **Name:** Veyr
- **Age:** 24
- **Personality:** Quiet, calculating, fearless, observant. Never shouts. Never explains himself unnecessarily.
- **Appearance:**
  - Tall, athletic silhouette.
  - Messy black hair with one white streak.
  - Pale golden eyes.
  - Long black coat with a silver clasp.
  - Black gloves and a small silver pocket watch.
  - His expression remains calm even when the world is collapsing.
- **Signature aura:** Whenever Veyr enters a scene, the wind stops, the rain slows, nearby lights flicker, and background sounds fade away. The camera should make him feel important without needing exaggerated movements.
- **Voice:** Deep, calm, controlled. Very few words.

---

# SHORT 01 — THE CITY STOPPED

**Episode 1** · **Duration:** 50 seconds

## Scene 1 — The impossible city (00:00–00:12)

- **Environment:** An enormous deserted city. Midnight rain. Empty streets. Giant buildings surround an old clock tower.
- **Camera:** Begin with a high aerial shot moving slowly toward the clock tower. Cut to a close-up of the clock.
- **Action:** The clock reads 11:59. Its second hand moves once. Then everything freezes. Rain stops in midair. A falling newspaper hangs above the street. Every light goes dark.
- **Sound:** Deep clock ticking, followed by complete silence.

## Scene 2 — The arrival (00:12–00:30)

- **Environment:** A flooded street beneath the clock tower.
- **Camera:** Low-angle shot of black boots walking through shallow water. Slowly tilt upward to reveal Veyr.
- **Action:** The rain parts around him. His coat moves slightly despite the frozen wind. He looks at his pocket watch.
- **Veyr:** "Again."
- He closes the watch.
- A metallic sound echoes from the clock tower.

## Scene 3 — The door (00:30–00:43)

- **Camera:** Extreme close-up of the clock face.
- **Action:** A thin crack appears across the glass. The clock face slowly opens like a gigantic door. Behind it is complete darkness. Veyr looks up. For the first time, his expression changes slightly.
- **Veyr:** "You're early."

## Scene 4 — Cliffhanger (00:43–00:50)

- A hand slowly emerges from the darkness behind the clock face. It wears the exact same silver ring as Veyr.
- **Unknown voice:** "You finally remembered me."
- Cut to black.

**CLIFFHANGER: Who is inside the clock?**

---

## Production notes (engine mapping)

| Time | Beat | Engine / cues |
|---|---|---|
| 0.0–4.6 s | Aerial approach over the rainy city toward the clock tower | shot 1, rain shader on, city facades lit |
| 4.6–8.0 s | Aerial 3/4 shot of the tower | shot 2 |
| 8.0–10.9 s | Close-up of the clock: 11:59, second hand ticks (8.30, 9.50, 10.85) | shot 3, `tickTimes` |
| 10.9–12.2 s | Lights flicker out; rain freezes mid-air at 11.0; hanging newspapers; second hand stops | shot 4, `lightsOut` 10.95, `freeze` 11.0 |
| 12.2–17.4 s | Low-angle boots walking through shallow water, ripples, reflections | shot 5, footstep ripples |
| 17.4–22.2 s | Tilt up to reveal Veyr; rain parts around him; coat sways; raises pocket watch: **"Again."** (20.35 s) | shot 6, pose `watch`, coat wind |
| 22.2–24.2 s | Tower from the street; metallic echo from the clock tower (22.2 s) | shot 7, `bell` fx |
| 24.2–30.0 s | Veyr close-up, looks up | shot 8, pose `lookup` |
| 30.0–33.6 s | Extreme close-up clock; crack spreads (30.9–32.3 s) | shot 9, `crackStart/End` |
| 33.6–38.0 s | Dial halves swing open like giant doors (33.9–37.7 s) revealing black void | shot 10, `doorStart/End`, `door` fx |
| 38.0–41.4 s | Veyr looks up, eyes alert: **"You're early."** (38.85 s) | shot 11, emotion `alert` |
| 41.4–48.5 s | Hand with silver ring emerges from the darkness: **"You finally remembered me."** (44.75 s, echoing) | shot 12, `handStart/End` |
| 48.5–50.0 s | Cut to black + end card "WHO IS INSIDE THE CLOCK?" | `fadeOut`, `endCardAt` |

**Series bible:** `../series.json` · **Engine config:** `episode.json` · **Render:** `out/tm-ep01-the-city-stopped.mp4`
