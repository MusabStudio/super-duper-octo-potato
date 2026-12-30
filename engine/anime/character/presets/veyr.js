// Character presets — VEYR 3.0 (THE THIRTEENTH MINUTE)
export const VEYR_DEF = {
  name: 'veyr',
  skin: '#e9cdb4',
  face: { jawTaper: 0.57, jawDepth: 0.38, chinPush: 0.013, cheek: 0.002 },
  eyes: { preset: 'narrow', color: '#e2a72e', glow: 0.45, overrides: { w: 0.044, top: 0.66, bot: 0.40, tilt: 0.10, iris: 0.52, outerLift: 0.26, flick: 0.010 } },
  hair: { style: 'messy', color: '#0e0f16', streak: '#eef1f8', streakSide: -1, length: 'short' },
  browThickness: 0.0036,
  outfit: {
    type: 'long_coat',
    palette: {
      coat: '#151925', lapel: '#2e3654', shirt: '#1d2234', trousers: '#1c2132', boots: '#33405e',
      sole: '#11131b', gloves: '#0e0f16', belt: '#1a1e2b', silver: '#e6ecfb',
    },
  },
  // reserved for the cinematic rig (optional globals)
  height: 1.0,
};

/** Example alternate character to prove the builder is reusable (different look from the same code). */
export const KIRA_DEF = {
  name: 'kira',
  skin: '#f1d4be',
  face: { jawTaper: 0.60, jawDepth: 0.40, chinPush: 0.010, cheek: 0.006 },
  eyes: { preset: 'round', color: '#3fa9e8', glow: 0.3 },
  hair: { style: 'messy', color: '#7a3a2a', streak: '#ffd9a0', streakSide: 1, length: 'long' },
  outfit: {
    type: 'long_coat',
    palette: { coat: '#2a3f66', lapel: '#dfe6f5', shirt: '#f2f2f6', trousers: '#242a3c', boots: '#20242f', gloves: '#f2f2f6', silver: '#e9d38a' },
  },
};
