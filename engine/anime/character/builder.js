// CharacterBuilder — orchestrates the procedural anime character: materials, rig, head, hair, body, clothing, watch.
import * as THREE from 'three';
import { makeCharacterMaterials } from './materials.js';
import { createRig, REST } from './rig.js';
import { buildBody } from './body.js';
import { buildClothing, buildWatch } from './clothing.js';
import { buildExtras } from './extras.js';
import { buildHead } from './head.js';
import { buildHair } from './hair.js';
import { addOutline } from '../toon.js';
import { mergeGeos } from './geom.js';
import { updateCharacter, applyFace } from './animation.js';

const HEAD_LOCAL_Y = 0.108;

function attachParts(rig, parts) {
  for (const [boneName, list] of Object.entries(parts)) {
    const bone = rig.bones[boneName];
    if (!bone) continue;
    const rest = REST[boneName];
    const buckets = new Map();
    for (const item of list) {
      const key = item.mat.uuid;
      if (!buckets.has(key)) buckets.set(key, { mat: item.mat, geos: [], outline: 0 });
      const b = buckets.get(key);
      b.geos.push(item.geo.index ? item.geo.toNonIndexed() : item.geo.clone());
      if (item.local) b.local = true;
      b.outline = Math.max(b.outline, item.outline || 0);
    }
    for (const b of buckets.values()) {
      const geo = mergeGeos(b.geos);
      if (!b.local) geo.translate(-rest[0], -rest[1], -rest[2]);
      const mesh = new THREE.Mesh(geo, b.mat);
      mesh.name = `${boneName}_${Math.round(b.geos.length)}`;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      bone.add(mesh);
      if (b.outline > 0) addOutline(mesh, { thickness: b.outline, color: '#05060c' });
    }
  }
}

export const CharacterBuilder = {
  /**
   * def: { name, skin, face:{jaw}, eyes:{preset,color,glow,overrides}, hair:{style,color,streak,streakSide,length},
   *        outfit:{ palette overrides (coat,lapel,shirt,trousers,boots,gloves,sole,belt,silver) }, browThickness }
   */
  create(def = {}) {
    const outfit = def.outfit || {};
    const palette = {
      ...(def.skin ? { skin: def.skin } : {}),
      ...(outfit.palette || {}),
    };
    if (outfit.primaryColor && !palette.coat) palette.coat = outfit.primaryColor;
    const mats = makeCharacterMaterials(palette);
    if (def.skin && !outfit.palette?.skin) mats.skin.color.set(def.skin);

    const rig = createRig();
    const group = new THREE.Group();
    group.name = `anime_${def.name || 'character'}`;
    group.add(rig.root);

    // ---- head + hair ----
    const head = buildHead({
      skin: def.skin || mats.colors.skin,
      hairColor: def.hair?.color || mats.colors.hair,
      browColor: def.hair?.color || mats.colors.hair,
      eye: { preset: def.eyes?.preset || 'narrow', color: def.eyes?.color || '#e2a72e', glow: def.eyes?.glow ?? 0.35, overrides: def.eyes?.overrides || {} },
      jaw: def.face || {},
      browThickness: def.browThickness ?? 0.0034,
    });
    head.group.position.set(0, HEAD_LOCAL_Y, 0);
    rig.bones.head.add(head.group);

    const hair = buildHair({
      style: def.hair?.style || 'messy', color: def.hair?.color || mats.colors.hair,
      streak: def.hair?.streak || mats.colors.streak, streakSide: def.hair?.streakSide ?? -1, length: def.hair?.length || 'short',
    });
    head.group.add(hair.cap);
    hair.cap.position.set(0, 0.012, -0.016);
    const hairBones = [['bangs', 'hairBangs'], ['sideL', 'hairSideL'], ['sideR', 'hairSideR'], ['back', 'hairBack']];
    for (const [hk, bk] of hairBones) {
      const hg = hair.bones[hk];
      hg.position.set(0, 0, 0);
      rig.bones[bk].add(hg);
    }

    // ---- body + clothing ----
    const body = buildBody(mats);
    const cloth = buildClothing(mats);
    attachParts(rig, body.parts);
    attachParts(rig, cloth.parts);
    const extras = buildExtras(mats, def);
    attachParts(rig, extras.parts);

    // ---- pocket watch (left hand) ----
    const watch = buildWatch(mats);
    rig.bones.handL.add(watch);
    watch.visible = false;

    // ---- API ----
    const ch = {
      name: def.name || 'character', def, group, rig, bones: rig.bones, head, hair, mats, watch,
      setFace(state) { applyFace(ch, state); },
      update(t, state = {}) { return updateCharacter(ch, t, state); },
      bonesList: Object.keys(rig.bones),
    };
    // rest pose initialisation
    ch.update(0, { clip: 'idle', expression: 'calm' });
    return ch;
  },
};
