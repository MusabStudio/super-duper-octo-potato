// CharacterMaterials — toon material presets for the anime character (skin / coat / hair / metal / etc).
import * as THREE from 'three';
import { animeMaterial } from '../toon.js';

export const DEFAULT_PALETTE = {
  skin: '#e8cbb0', coat: '#141722', lapel: '#2c3450', shirt: '#1c2130', trousers: '#1d2232',
  boots: '#303a55', sole: '#11131b', gloves: '#0e0f16', silver: '#e6ecfb', belt: '#1a1e2b', hair: '#0d0e14', streak: '#eef0f6',
};

export function makeCharacterMaterials(palette = {}) {
  const c = { ...DEFAULT_PALETTE, ...palette };
  const mats = {
    colors: c,
    coat: animeMaterial({ color: c.coat, ramp: 'cloth', rim: 0x7c98ff, rimStrength: 0.44, rimPower: 2.6, spec: 0x8ea6ff, specStrength: 0.16, specPower: 22, specCut: 0.5 }),
    coatDouble: animeMaterial({ color: c.coat, ramp: 'cloth', rim: 0x7c98ff, rimStrength: 0.4, rimPower: 2.8, side: THREE.DoubleSide }),
    lapel: animeMaterial({ color: c.lapel, ramp: 'cloth', rim: 0x9fb4ff, rimStrength: 0.36, rimPower: 3.0, side: THREE.DoubleSide }),
    shirt: animeMaterial({ color: c.shirt, ramp: 'cloth', rim: 0x6f86d8, rimStrength: 0.22, rimPower: 3.2, side: THREE.DoubleSide }),
    trousers: animeMaterial({ color: c.trousers, ramp: 'cloth', rim: 0x6d82d4, rimStrength: 0.26, rimPower: 3.0 }),
    boots: animeMaterial({ color: c.boots, ramp: 'cloth', rim: 0x8fa6ff, rimStrength: 0.46, rimPower: 2.6, spec: 0xb9c8ff, specStrength: 0.7, specPower: 26, specCut: 0.42 }),
    sole: animeMaterial({ color: c.sole, ramp: 'hard', rimStrength: 0.08 }),
    gloves: animeMaterial({ color: c.gloves, ramp: 'cloth', rim: 0x8ea4ff, rimStrength: 0.44, rimPower: 2.6, spec: 0x9fb4ff, specStrength: 0.38, specPower: 24, specCut: 0.45 }),
    belt: animeMaterial({ color: c.belt, ramp: 'cloth', rim: 0x7f96e8, rimStrength: 0.3, spec: 0xc7d3ff, specStrength: 0.35, specPower: 20, specCut: 0.5 }),
    silver: animeMaterial({ color: c.silver, ramp: 'metal', rim: 0xffffff, rimStrength: 0.55, rimPower: 2.2, spec: 0xffffff, specStrength: 0.72, specPower: 18, specCut: 0.32, emissive: '#1f2742', emissiveIntensity: 0.32 }),
    skin: animeMaterial({ color: c.skin, ramp: 'skin', rim: 0xffc4a8, rimStrength: 0.2, rimPower: 3.4 }),
  };
  mats.watchDial = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.9, 0.82, 0.62), toneMapped: false });
  return mats;
}
