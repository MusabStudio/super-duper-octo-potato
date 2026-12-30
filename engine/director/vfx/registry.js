// VFX preset registry (pure data). Presets map to deterministic runtime effects in
// engine/director/runtime/vfx.js. "approximation" marks effects that are stylistic stand-ins.
export const VFX_PRESETS = {
  mist: { label: 'Mist', description: 'Low drifting translucent mist cards.', duration: 6, params: { density: 14, color: '#9fb4e8', height: 0.5 }, approximation: false },
  dust: { label: 'Dust', description: 'Floating dust motes catching light.', duration: 5, params: { count: 60, color: '#cfe0ff' }, approximation: false },
  rain: { label: 'Rain', description: 'Additive rain streaks around the camera.', duration: 8, params: { intensity: 0.8 }, approximation: false },
  sparks: { label: 'Sparks', description: 'Short-lived additive spark burst.', duration: 0.9, params: { count: 26, color: '#ffd08a' }, approximation: false },
  glow: { label: 'Glow', description: 'Soft additive glow sprite pulse at a point.', duration: 3, params: { color: '#67ffd6', radius: 0.8 }, approximation: false },
  energyAura: { label: 'Energy Aura', description: 'Pulsing additive aura rings around a point.', duration: 3, params: { color: '#67ffd6', radius: 0.9 }, approximation: true },
  lightBurst: { label: 'Light Burst', description: 'Brief radial flash sprite.', duration: 0.7, params: { color: '#ffffff', radius: 2.4 }, approximation: false },
  groundRipple: { label: 'Ground Ripple', description: 'Expanding ring on the ground plane.', duration: 1.4, params: { color: '#9fc8ff', radius: 2.2 }, approximation: false },
  magicCircle: { label: 'Magic Circle', description: 'Rotating rune ring on the ground.', duration: 4, params: { color: '#6ff2ff', radius: 1.3 }, approximation: true },
  crack: { label: 'Environmental Crack', description: 'Jagged light-crack decal spreading on the ground.', duration: 2.4, params: { color: '#ffd9a0', radius: 1.1 }, approximation: true },
  shockwave: { label: 'Shockwave', description: 'Expanding translucent pressure ring.', duration: 1.1, params: { color: '#cfe4ff', radius: 3.0 }, approximation: true, note: 'Stylised ring + sphere pulse, not a physical simulation.' },
  screenFlash: { label: 'Screen Flash', description: 'Full-frame exposure flash (DOM overlay).', duration: 0.6, params: { color: '#ffffff', strength: 0.85 }, approximation: false },
};

export const VFX_NAMES = Object.keys(VFX_PRESETS);

export function normalizeVfxName(raw) {
  if (!raw) return null;
  const k = String(raw).trim();
  if (VFX_PRESETS[k]) return k;
  const low = k.toLowerCase().replace(/[\s_-]+/g, '');
  for (const key of VFX_NAMES) if (key.toLowerCase() === low) return key;
  const aliases = { aura: 'energyAura', energy: 'energyAura', burst: 'lightBurst', ripple: 'groundRipple', magiccircle: 'magicCircle', runes: 'magicCircle', flash: 'screenFlash', fog: 'mist', embers: 'sparks', sparks: 'sparks' };
  return aliases[low] || null;
}
