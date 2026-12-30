// Project Zero 4.0 — additional reusable anime character presets.
// Every preset is consumed by the existing CharacterBuilder (no alternate character generator).
import { VEYR_DEF, KIRA_DEF } from './veyr.js';

// Kael — wandering warrior (rust/bronze palette, cape, pauldrons).
export const KAEL_DEF = {
  name: 'kael',
  skin: '#e6c3a1',
  face: { jawTaper: 0.58, jawDepth: 0.41, chinPush: 0.012, cheek: 0.001 },
  eyes: { preset: 'sharp', color: '#f0a43a', glow: 0.38 },
  hair: { style: 'messy', color: '#2a1c16', streak: '#c98d4e', streakSide: 1, length: 'short' },
  browThickness: 0.0038,
  outfit: {
    type: 'long_coat',
    cape: '#5a2b24',
    pauldrons: true,
    palette: {
      coat: '#3a2c22', lapel: '#b58a4c', shirt: '#e2d5ba', trousers: '#2a2830', boots: '#4a3324',
      sole: '#14110f', gloves: '#2d2119', belt: '#3a2a1e', silver: '#e0bc6e',
    },
  },
  scale: 1.0,
};

// Elian — quiet scholar (slate coat, soft green eyes, scarf).
export const ELIAN_DEF = {
  name: 'elian',
  skin: '#e4c8ad',
  face: { jawTaper: 0.60, jawDepth: 0.39, chinPush: 0.010, cheek: 0.004 },
  eyes: { preset: 'soft', color: '#6aa88e', glow: 0.25, overrides: { w: 0.046, top: 0.62, bot: 0.44, tilt: 0.04 } },
  hair: { style: 'messy', color: '#33261f', streak: '#33261f', streakSide: 1, length: 'short' },
  browThickness: 0.0034,
  outfit: {
    type: 'long_coat',
    scarf: '#9a4a36',
    palette: {
      coat: '#4a4e5a', lapel: '#8a8f9e', shirt: '#d7d3c8', trousers: '#2b2f3a', boots: '#353035',
      sole: '#121216', gloves: '#3c3838', belt: '#2d2c31', silver: '#cfd5e2',
    },
  },
  scale: 1.0,
};

// Ren — young traveler (teal coat, red scarf, bright eyes).
export const REN_DEF = {
  name: 'ren',
  skin: '#e8c9a8',
  face: { jawTaper: 0.62, jawDepth: 0.37, chinPush: 0.009, cheek: 0.006 },
  eyes: { preset: 'round', color: '#5b8fe8', glow: 0.28 },
  hair: { style: 'messy', color: '#23262e', streak: '#c7d4f0', streakSide: -1, length: 'short' },
  browThickness: 0.0032,
  outfit: {
    type: 'long_coat',
    scarf: '#b33a32',
    palette: {
      coat: '#1f4a4f', lapel: '#d7c27a', shirt: '#e8e4da', trousers: '#20242c', boots: '#3b2f2a',
      sole: '#111214', gloves: '#1a1d24', belt: '#252b2e', silver: '#d9dde6',
    },
  },
  scale: 1.0,
};

// The Stranger — tall dark figure (crimson eyes, black coat, cape, red glow).
export const STRANGER_DEF = {
  name: 'stranger',
  skin: '#b8b3aa',
  face: { jawTaper: 0.52, jawDepth: 0.44, chinPush: 0.014, cheek: -0.002 },
  eyes: { preset: 'aggressive', color: '#ff5a3c', glow: 0.8, overrides: { w: 0.045, top: 0.58, bot: 0.36, tilt: 0.14 } },
  hair: { style: 'spiked', color: '#0b0c10', streak: '#3a3a42', streakSide: 1, length: 'short' },
  browThickness: 0.0042,
  outfit: {
    type: 'long_coat',
    cape: '#17171c',
    palette: {
      coat: '#141416', lapel: '#2a2a30', shirt: '#0d0d10', trousers: '#111114', boots: '#1a1a1e',
      sole: '#08080a', gloves: '#0c0c0e', belt: '#1c1c20', silver: '#6a6a72',
    },
  },
  scale: 1.14,
};

// Creature archetype — a towering ancient being (horns, grey-green skin, burning teal eyes).
export const CREATURE_DEF = {
  name: 'creature',
  skin: '#9fb0a2',
  face: { jawTaper: 0.48, jawDepth: 0.46, chinPush: 0.016, cheek: -0.004 },
  eyes: { preset: 'aggressive', color: '#67ffd6', glow: 0.5, overrides: { w: 0.050, top: 0.62, bot: 0.36, tilt: 0.16 } },
  hair: { style: 'spiked', color: '#101615', streak: '#2b3a33', streakSide: -1, length: 'short' },
  browThickness: 0.0048,
  outfit: {
    type: 'long_coat',
    cape: '#1d2a24',
    pauldrons: true,
    hornColor: '#2a2f2a',
    palette: {
      coat: '#1d2a24', lapel: '#3c5a4a', shirt: '#101614', trousers: '#151d1a', boots: '#242e28',
      sole: '#0a0d0c', gloves: '#121815', belt: '#1a231f', silver: '#7d9c86',
    },
  },
  scale: 1.7,
};

// Traveler (Tarin archetype) — young wanderer: sand-colored coat, warm cape and scarf, green eyes.
export const TRAVELER_DEF = {
  name: 'traveler',
  skin: '#e8c8a4',
  face: { jawTaper: 0.64, jawDepth: 0.36, chinPush: 0.008, cheek: 0.006 },
  eyes: { preset: 'round', color: '#5cae8e', glow: 0.26 },
  hair: { style: 'messy', color: '#3a2a1e', streak: '#d9b06a', streakSide: 1, length: 'short' },
  browThickness: 0.0033,
  outfit: {
    type: 'long_coat',
    cape: '#8a6a3c',
    scarf: '#c9623a',
    palette: {
      coat: '#6b5434', lapel: '#d7b877', shirt: '#e9dfc8', trousers: '#3a3228', boots: '#4a3524',
      sole: '#16120e', gloves: '#5a4630', belt: '#2f2418', silver: '#d9c08a',
    },
  },
  scale: 0.99,
};

// King (Blind King archetype) — old monarch: deep indigo coat, gold trim, crown, long white beard, blindfold.
export const KING_DEF = {
  name: 'king',
  skin: '#dcc4aa',
  face: { jawTaper: 0.52, jawDepth: 0.43, chinPush: 0.012, cheek: -0.004 },
  eyes: { preset: 'soft', color: '#cfd6e2', glow: 0.06, overrides: { w: 0.044, top: 0.55, bot: 0.4, tilt: 0.02 } },
  hair: { style: 'messy', color: '#d9dde6', streak: '#f2f4f8', streakSide: -1, length: 'long' },
  browThickness: 0.0042,
  outfit: {
    type: 'long_coat',
    crown: '#d4a63c',
    crownGem: '#b8323a',
    beard: '#e8ebf0',
    blindfold: '#b9a27a',
    palette: {
      coat: '#2a2d52', lapel: '#b08a3c', shirt: '#3b3f66', trousers: '#1f2140', boots: '#2a1c1c',
      sole: '#0e0e14', gloves: '#2a2a3a', belt: '#5a3f1e', silver: '#e0bc6e',
    },
  },
  scale: 1.04,
};

// Keeper (hooded warden archetype) — silent guardian of a secret: dark green cloak, brass trim, lantern-amber eyes.
export const KEEPER_DEF = {
  name: 'keeper',
  skin: '#c9ad92',
  face: { jawTaper: 0.56, jawDepth: 0.42, chinPush: 0.012, cheek: 0.001 },
  eyes: { preset: 'mysterious', color: '#c9a45c', glow: 0.3 },
  hair: { style: 'messy', color: '#14181a', streak: '#2f4a40', streakSide: 1, length: 'short' },
  browThickness: 0.0038,
  outfit: {
    type: 'long_coat',
    cape: '#1f2e28',
    palette: {
      coat: '#243a32', lapel: '#8a7a3c', shirt: '#1c2622', trousers: '#1a2420', boots: '#2a221c',
      sole: '#0c0e0d', gloves: '#1d2622', belt: '#3a2f1c', silver: '#bfa35a',
    },
  },
  scale: 1.05,
};

// Sun Warden (colossus archetype) — colossal ancient guardian: bronze skin, golden horns, burning amber eyes.
export const WARDEN_DEF = {
  name: 'warden',
  skin: '#8a6f55',
  face: { jawTaper: 0.46, jawDepth: 0.46, chinPush: 0.016, cheek: -0.004 },
  eyes: { preset: 'aggressive', color: '#ffb347', glow: 0.72, overrides: { w: 0.052, top: 0.64, bot: 0.36, tilt: 0.16 } },
  hair: { style: 'spiked', color: '#1a1410', streak: '#ffb347', streakSide: 1, length: 'short' },
  browThickness: 0.0050,
  outfit: {
    type: 'long_coat',
    cape: '#2a1d12',
    pauldrons: true,
    hornColor: '#d4a23c',
    palette: {
      coat: '#3a2a1a', lapel: '#d4a23c', shirt: '#1a120c', trousers: '#241a10', boots: '#2e2216',
      sole: '#0c0906', gloves: '#1a130c', belt: '#5a3f1e', silver: '#e6b85a',
    },
  },
  scale: 1.9,
};

export const PRESET_DEFS = {
  veyr: VEYR_DEF,
  kira: KIRA_DEF,
  kael: KAEL_DEF,
  elian: ELIAN_DEF,
  ren: REN_DEF,
  traveler: TRAVELER_DEF,
  king: KING_DEF,
  keeper: KEEPER_DEF,
  stranger: STRANGER_DEF,
  creature: CREATURE_DEF,
  warden: WARDEN_DEF,
};

export { VEYR_DEF, KIRA_DEF };
