// Reusable procedural environment metadata (pure data — no Three.js imports, safe in Node and the browser).
// Anchors are world-space metres shared by the planner, choreographer, camera director and runtime builder.

export const TIME_PRESETS = {
  day: {
    sky: [[0, '#6fa8e8'], [0.55, '#a9cdf5'], [1, '#e7f1fb']],
    fogColor: '#a8bfd8', fogNear: 14, fogFar: 70,
    hemiSky: '#bcd6ff', hemiGround: '#4d4438', hemi: 1.0,
    key: '#fff3df', keyIntensity: 2.1, rim: '#9cc4ff', rimIntensity: 0.7,
    bloom: { strength: 0.26, radius: 0.5, threshold: 1.0 }, ambient: '#8aa0c0', ambientIntensity: 0.25,
    glyphGlow: 0.6, lampGlow: 0.3,
  },
  dusk: {
    sky: [[0, '#1a2140'], [0.45, '#5b3a5a'], [0.78, '#d07a4e'], [1, '#f2b170']],
    fogColor: '#3a3048', fogNear: 10, fogFar: 48,
    hemiSky: '#b58cb0', hemiGround: '#2a1f25', hemi: 0.65,
    key: '#ffb37a', keyIntensity: 1.75, rim: '#8f8cff', rimIntensity: 1.0,
    bloom: { strength: 0.42, radius: 0.55, threshold: 0.9 }, ambient: '#6a5a80', ambientIntensity: 0.2,
    glyphGlow: 1.2, lampGlow: 1.6,
  },
  night: {
    sky: [[0, '#02040b'], [0.45, '#071027'], [0.8, '#11204a'], [1, '#24386e']],
    fogColor: '#0a1024', fogNear: 9, fogFar: 62,
    hemiSky: '#6378c8', hemiGround: '#0c101c', hemi: 0.5,
    key: '#fff0e2', keyIntensity: 1.55, rim: '#8fb6ff', rimIntensity: 1.3,
    bloom: { strength: 0.56, radius: 0.55, threshold: 0.88 }, ambient: '#3a4a78', ambientIntensity: 0.16,
    glyphGlow: 2.4, lampGlow: 2.7,
  },
};

const TEMPLE = {
  type: 'temple', label: 'Ancient Temple', aliases: ['temple', 'ruins', 'shrine', 'sanctuary', 'ancient temple'],
  defaultTime: 'night', defaultMood: 'mysterious', primaryColor: '#6f9cff',
  defaultFeatures: ['broken_pillars', 'large_entrance', 'stone_floor', 'runes', 'altar', 'fog', 'dust'],
  supportedFeatures: ['broken_pillars', 'large_entrance', 'stone_floor', 'runes', 'altar', 'fog', 'dust', 'mist', 'rain', 'moon', 'stars'],
  atmosphere: ['fog', 'dust'],
  anchors: {
    spawn: { x: 0, z: -10.4 }, approach: { x: 0, z: -7.1 }, entrance: { x: 0, z: -5.2 }, inside: { x: 0, z: -2.6 },
    slot0: { x: 0, z: 1.25 }, far: { x: 0, z: -5.0 }, door: { x: 0, z: -5.2 }, altar: { x: 0, z: -3.7 }, center: { x: 0, z: -1.6 },
    spawnFacing: -180, approachFacing: -180, insideFacing: 0,
  },
  stage: { slots: ['slot0', 'far'], entry: { spawn: 'spawn', threshold: 'entrance', inside: 'inside' }, approach: 'approach', far: 'far', defaultFacing: { slot0: 0, far: 0 } },
  camera: {
    establish: { posFrom: [-2.5, 2.5, 10.6], posTo: [-1.2, 2.05, 8.4], look: [0, 2.35, -2.0], lookTo: [0, 2.2, -2.6], fov: [41, 37] },
    interaction: { slot0: { x: 0, z: 1.25 }, facingTarget: 'far' },
  },
  envIntent: 'ancient stone temple interior / doorway at the back, colonnade and fog',
};

const INTERIOR_ROOM = {
  type: 'interior_room', label: 'Small Interior Room', aliases: ['room', 'interior', 'apartment', 'study', 'bedroom', 'living room', 'small room'],
  defaultTime: 'dusk', defaultMood: 'intimate', primaryColor: '#ffb070',
  defaultFeatures: ['window', 'table', 'chair', 'lamp', 'stone_floor'],
  supportedFeatures: ['window', 'table', 'chair', 'lamp', 'stone_floor', 'door', 'fog', 'dust', 'rain'],
  atmosphere: ['dust'],
  anchors: {
    spawn: { x: 4.9, z: 0.9 }, entry: { x: 2.55, z: 0.75 }, 'slot0': { x: -0.2, z: 0.35 },
    slot1: { x: 0.95, z: -1.25 }, window: { x: 0.75, z: -2.95 }, table: { x: -1.05, z: -0.75 }, chair: { x: -0.35, z: -0.28 },
    letter: { x: -1.02, y: 0.93, z: -0.62 }, lamp: { x: -1.42, y: 1.28, z: -0.82 }, center: { x: 0, z: 0.1 },
    door: { x: 3.05, z: 0.75 }, far: { x: 0.95, z: -1.25 },
  },
  stage: { slots: ['slot0', 'slot1'], entry: { spawn: 'spawn', threshold: 'entry', inside: 'slot0' }, approach: 'slot1', far: 'slot1', defaultFacing: { slot0: 0, slot1: 180 } },
  camera: {
    establish: { posFrom: [-2.5, 1.95, 4.7], posTo: [-1.35, 1.7, 4.05], look: [0.05, 1.28, -1.15], lookTo: [0.05, 1.35, -1.2], fov: [44, 40] },
    propCams: {
      letter: { posFrom: [-0.35, 1.22, 0.15], posTo: [-0.62, 1.12, -0.15], look: [-1.02, 0.92, -0.68], lookTo: [-1.02, 0.92, -0.7], fov: [31, 28] },
      table: { posFrom: [-0.15, 1.5, 1.25], posTo: [-0.55, 1.3, 0.65], look: [-1.05, 0.95, -0.75], lookTo: [-1.05, 0.95, -0.75], fov: [36, 33] },
    },
    interaction: { slot0: { x: -0.2, z: 0.35 }, facingTarget: 'slot1' },
  },
  envIntent: 'small warm interior room with a window, table, chair, lamp and evening light',
};

const TRAIN_STATION = {
  type: 'train_station', label: 'Deserted Train Platform', aliases: ['train station', 'station', 'platform', 'railway platform', 'railway', 'train platform'],
  defaultTime: 'night', defaultMood: 'suspenseful', primaryColor: '#ffcf8f',
  defaultFeatures: ['tracks', 'platform', 'canopy', 'bench', 'station_sign', 'lamps', 'fog', 'mist'],
  supportedFeatures: ['tracks', 'platform', 'canopy', 'bench', 'station_sign', 'lamps', 'fog', 'mist', 'dust', 'rain', 'moon', 'stars', 'clock_tower'],
  atmosphere: ['fog', 'mist'],
  anchors: {
    spawn: { x: 0.55, z: 6.4 }, entry: { x: 0.35, z: 3.4 }, slot0: { x: 0.15, z: 0.25 }, slot1: { x: 0, z: -16.2 },
    far: { x: 0, z: -16.2 }, rail: { x: -2.6, z: -4.2 }, center: { x: 0, z: -7.0 }, sign: { x: 1.55, z: -3.2 },
  },
  stage: { slots: ['slot0', 'far'], entry: { spawn: 'spawn', threshold: 'entry', inside: 'slot0' }, approach: 'slot0', far: 'far', defaultFacing: { slot0: 0, far: 0 } },
  camera: {
    establish: { posFrom: [1.0, 2.55, 8.9], posTo: [0.55, 2.1, 7.2], look: [0, 1.9, -7.5], lookTo: [0, 1.7, -9.0], fov: [39, 36] },
    interaction: { slot0: { x: 0.15, z: 0.25 }, facingTarget: 'far' },
  },
  envIntent: 'deserted train platform at night: rails, canopy, lamps, bench, sign, long foggy vanishing point',
};

const CITY_STREET = {
  type: 'city_street', label: 'Rainy City Street', aliases: ['city street', 'street', 'city', 'alley', 'downtown', 'avenue'],
  defaultTime: 'night', defaultMood: 'noir', primaryColor: '#ffcf8f',
  defaultFeatures: ['city_buildings', 'wet_street', 'lamps', 'clock_tower', 'rain', 'fog'],
  supportedFeatures: ['city_buildings', 'wet_street', 'lamps', 'clock_tower', 'rain', 'fog', 'mist', 'moon', 'stars'],
  atmosphere: ['rain', 'fog'],
  anchors: {
    spawn: { x: 0.72, z: -3.15 }, entry: { x: 0.55, z: -2.2 }, slot0: { x: 0.3, z: 0.55 }, slot1: { x: 1.15, z: -1.1 },
    far: { x: 0, z: -15 }, center: { x: 0, z: -4.5 }, tower: { x: 0, z: -44 },
  },
  stage: { slots: ['slot0', 'slot1'], entry: { spawn: 'spawn', threshold: 'entry', inside: 'slot0' }, approach: 'slot0', far: 'far', defaultFacing: { slot0: 0, slot1: 180 } },
  camera: {
    establish: { posFrom: [-1.7, 3.3, 10.4], posTo: [-0.45, 2.2, 7.2], look: [0, 2.7, -24], lookTo: [0, 3.6, -24], fov: [40, 36] },
    interaction: { slot0: { x: 0.3, z: 0.55 }, facingTarget: 'slot1' },
  },
  envIntent: 'rainy neon-noir city street canyon with wet asphalt, lamps and a distant clock tower',
};

const FOREST_CLEARING = {
  type: 'forest_clearing', label: 'Forest Clearing', aliases: ['forest clearing', 'forest', 'woods', 'woodland', 'clearing', 'glade'],
  defaultTime: 'dusk', defaultMood: 'eerie', primaryColor: '#7fb0ff',
  defaultFeatures: ['trees', 'rocks', 'grass', 'bushes', 'mist'],
  supportedFeatures: ['trees', 'rocks', 'grass', 'bushes', 'mist', 'fog', 'fireflies', 'rain', 'moon', 'stars', 'dust'],
  atmosphere: ['mist', 'dust'],
  anchors: {
    spawn: { x: 0.4, z: 5.0 }, entry: { x: 0.2, z: 3.6 }, slot0: { x: 0, z: 1.0 }, slot1: { x: 1.1, z: -1.5 },
    far: { x: 0, z: -5.8 }, center: { x: 0, z: -1.8 }, rock: { x: -1.5, z: -0.8 },
  },
  stage: { slots: ['slot0', 'far'], entry: { spawn: 'spawn', threshold: 'entry', inside: 'slot0' }, approach: 'slot0', far: 'far', defaultFacing: { slot0: 0, far: 0 } },
  camera: {
    establish: { posFrom: [-2.6, 2.7, 8.4], posTo: [-1.2, 2.2, 6.6], look: [0, 1.9, -2.6], lookTo: [0, 1.8, -3.2], fov: [42, 38] },
    interaction: { slot0: { x: 0, z: 1.0 }, facingTarget: 'far' },
  },
  envIntent: 'misty forest clearing ringed by tall trees and rocks, fireflies',
};

const UNDERGROUND_CHAMBER = {
  type: 'underground_chamber', label: 'Underground Chamber', aliases: ['underground chamber', 'chamber', 'cave', 'cavern', 'tunnel', 'crypt', 'dungeon'],
  defaultTime: 'night', defaultMood: 'ominous', primaryColor: '#58c8ff',
  defaultFeatures: ['stone_floor', 'crystals', 'puddle', 'stalactites', 'mist', 'fog'],
  supportedFeatures: ['stone_floor', 'crystals', 'puddle', 'stalactites', 'mist', 'fog', 'dust', 'fireflies', 'rain', 'artificial_sun', 'stone_stairs'],
  atmosphere: ['mist', 'dust'],
  anchors: {
    spawn: { x: 0, z: 5.0 }, entry: { x: 0, z: 3.1 }, slot0: { x: 0, z: 1.25 }, slot1: { x: 0, z: -3.5 },
    far: { x: 0, z: -3.5 }, center: { x: 0, z: -0.6 }, rift: { x: 0, z: -4.6 },
  },
  stage: { slots: ['slot0', 'far'], entry: { spawn: 'spawn', threshold: 'entry', inside: 'slot0' }, approach: 'slot0', far: 'far', defaultFacing: { slot0: 0, far: 0 } },
  camera: {
    establish: { posFrom: [-1.9, 2.3, 7.4], posTo: [-0.8, 1.95, 6.2], look: [0, 1.7, -2.4], lookTo: [0, 1.55, -2.8], fov: [43, 39] },
    interaction: { slot0: { x: 0, z: 1.25 }, facingTarget: 'far' },
  },
  envIntent: 'underground stone chamber with glowing crystals, stalactites, a shallow puddle and a shaft of blue light',
};

const SUNLESS_KINGDOM = {
  type: 'sunless_kingdom', label: 'Sunless Kingdom Square', aliases: ['sunless kingdom', 'sunless city', 'kingdom square', 'kingdom plaza', 'castle square', 'dark kingdom', 'kingdom'],
  defaultTime: 'night', defaultMood: 'melancholic', primaryColor: '#8fa8e0',
  defaultFeatures: ['cobblestone', 'houses', 'citadel_gate', 'sun_monument', 'banners', 'braziers', 'fog', 'mist'],
  supportedFeatures: ['cobblestone', 'houses', 'citadel_gate', 'sun_monument', 'banners', 'braziers', 'fog', 'mist', 'rain', 'moon', 'stars'],
  atmosphere: ['fog', 'mist'],
  anchors: {
    spawn: { x: 0.35, z: 6.4 }, entry: { x: 0.3, z: 3.6 }, square: { x: 0.9, z: 2.6 }, slot0: { x: 1.45, z: 0.5 },
    slot1: { x: 1.35, z: -1.2 }, far: { x: -0.85, z: -2.6 }, center: { x: 0, z: -1.2 }, gate: { x: 0, z: -8.6 }, monument: { x: -2.9, z: -4.8 },
  },
  stage: { slots: ['slot0', 'slot1'], entry: { spawn: 'spawn', threshold: 'entry', inside: 'square' }, approach: 'slot0', far: 'far', defaultFacing: { slot0: 0, slot1: 0 } },
  camera: {
    establish: { posFrom: [-1.0, 2.9, 10.2], posTo: [-0.2, 2.3, 8.4], look: [0, 2.6, -5.0], lookTo: [0, 2.4, -5.8], fov: [41, 37] },
    interaction: { slot0: { x: 1.45, z: 0.5 }, facingTarget: 'far' },
  },
  envIntent: 'dark kingdom square at night with a citadel gate, a broken golden sundial ring, old houses, tattered banners, cold braziers and fog',
};

const THRONE_HALL = {
  type: 'throne_hall', label: 'Old Throne Hall', aliases: ['throne hall', 'throne room', 'great hall', 'palace hall', 'audience chamber'],
  defaultTime: 'night', defaultMood: 'ominous', primaryColor: '#7f9cff',
  defaultFeatures: ['stone_floor', 'pillars', 'tall_windows', 'throne', 'banners', 'candles', 'dust', 'moon'],
  supportedFeatures: ['stone_floor', 'pillars', 'tall_windows', 'throne', 'banners', 'candles', 'dust', 'fog', 'mist'],
  atmosphere: ['dust'],
  anchors: {
    spawn: { x: 2.5, z: 1.7 }, entry: { x: 2.3, z: -2.2 }, slot0: { x: 0, z: 0.2 }, slot1: { x: 0, z: -2.6 }, far: { x: 0, z: -2.8 },
    center: { x: 0, z: -1.1 }, throne: { x: 0, z: -5.0 }, pillar: { x: -2.45, z: -1.2 }, entrance: { x: 2.2, z: 2.2 },
  },
  stage: { slots: ['slot0', 'far'], entry: { spawn: 'spawn', threshold: 'entry', inside: 'slot0' }, approach: 'slot0', far: 'far', defaultFacing: { slot0: 0, far: 0 } },
  camera: {
    establish: { posFrom: [-1.4, 2.5, 7.4], posTo: [-0.5, 2.05, 6.0], look: [0, 2.2, -3.2], lookTo: [0, 2.05, -3.8], fov: [42, 38] },
    interaction: { slot0: { x: 0, z: 0.2 }, facingTarget: 'far' },
  },
  envIntent: 'old stone throne hall at night: tall moonlit windows, a colonnade, a stone throne on a low dais, faded banners and dust',
};

export const ENVIRONMENTS = {
  temple: TEMPLE, interior_room: INTERIOR_ROOM, train_station: TRAIN_STATION,
  city_street: CITY_STREET, forest_clearing: FOREST_CLEARING, underground_chamber: UNDERGROUND_CHAMBER,
  sunless_kingdom: SUNLESS_KINGDOM, throne_hall: THRONE_HALL,
};

export const FEATURE_SET = new Set([
  'broken_pillars', 'large_entrance', 'stone_floor', 'runes', 'altar', 'window', 'table', 'chair', 'lamp', 'door',
  'tracks', 'platform', 'canopy', 'bench', 'station_sign', 'lamps', 'city_buildings', 'clock_tower', 'wet_street',
  'trees', 'rocks', 'grass', 'bushes', 'fireflies', 'crystals', 'puddle', 'stalactites', 'artificial_sun', 'stone_stairs',
  'cobblestone', 'houses', 'citadel_gate', 'sun_monument', 'banners', 'braziers', 'pillars', 'tall_windows', 'throne', 'candles',
  'mist', 'dust', 'fog', 'rain', 'moon', 'stars',
]);

export const PROP_KINDS = ['letter', 'card', 'book', 'crate', 'stone', 'pillar', 'clock', 'gate', 'lamp', 'tree', 'rock', 'chair', 'table', 'door', 'puddle'];

export const FEATURE_ALIASES = {
  'broken pillar': 'broken_pillars', 'broken pillars': 'broken_pillars', 'ruined pillars': 'broken_pillars',
  'large entrance': 'large_entrance', 'huge doorway': 'large_entrance', 'big entrance': 'large_entrance', 'gateway': 'large_entrance',
  'stone floor': 'stone_floor', 'runes': 'runes', 'glowing runes': 'runes', 'altar': 'altar', 'window': 'window', 'table': 'table',
  'chair': 'chair', 'lamp': 'lamp', 'lamps': 'lamps', 'street lamps': 'lamps', 'door': 'door', 'tracks': 'tracks', 'railway': 'tracks',
  'railway tracks': 'tracks', 'rails': 'tracks', 'platform': 'platform', 'canopy': 'canopy', 'bench': 'bench', 'sign': 'station_sign',
  'station sign': 'station_sign', 'buildings': 'city_buildings', 'city buildings': 'city_buildings', 'clock tower': 'clock_tower',
  'wet street': 'wet_street', 'trees': 'trees', 'rocks': 'rocks', 'grass': 'grass', 'bushes': 'bushes', 'fireflies': 'fireflies',
  'crystals': 'crystals', 'glowing crystals': 'crystals', 'puddle': 'puddle', 'puddles': 'puddle', 'stalactites': 'stalactites',
  'artificial sun': 'artificial_sun', 'false sun': 'artificial_sun', 'golden sun': 'artificial_sun', 'sun orb': 'artificial_sun',
  'stone stair': 'stone_stairs', 'stone stairs': 'stone_stairs', 'old stair': 'stone_stairs', 'ancient stair': 'stone_stairs', 'staircase': 'stone_stairs', 'stairs': 'stone_stairs',
  'cobblestone': 'cobblestone', 'house': 'houses', 'houses': 'houses', 'old houses': 'houses', 'citadel gate': 'citadel_gate', 'great gate': 'citadel_gate',
  'sundial': 'sun_monument', 'sun dial': 'sun_monument', 'sun monument': 'sun_monument', 'banners': 'banners', 'faded banners': 'banners', 'braziers': 'braziers',
  'pillars': 'pillars', 'stone pillars': 'pillars', 'columns': 'pillars', 'tall windows': 'tall_windows', 'windows': 'tall_windows', 'throne': 'throne', 'candles': 'candles',
  'mist': 'mist', 'dust': 'dust', 'fog': 'fog', 'rain': 'rain', 'moon': 'moon', 'stars': 'stars',
};

export function findEnvironmentByText(text = '') {
  const t = String(text).toLowerCase();
  // most specific aliases first
  const order = ['train_station', 'underground_chamber', 'interior_room', 'forest_clearing', 'temple', 'city_street', 'throne_hall', 'sunless_kingdom'];
  let best = null;
  for (const key of order) {
    for (const a of ENVIRONMENTS[key].aliases) {
      const idx = t.indexOf(a);
      if (idx >= 0 && (!best || a.length > best.alias.length)) best = { type: key, alias: a, index: idx };
    }
  }
  return best;
}
