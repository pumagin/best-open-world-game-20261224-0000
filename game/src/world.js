// world.js — the Vale of the Five Beacons: terrain shape, biomes, roads and places.
// One analytic height function drives the mesh, walking, swimming and the map,
// so the minimap always matches the ground under your feet.

export const WORLD_HALF = 400;

export function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
export function lerp(a, b, t) { return a + (b - a) * t; }
export function smoothstep(a, b, v) {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}
export function dist2(ax, az, bx, bz) {
  const dx = ax - bx, dz = az - bz;
  return Math.sqrt(dx * dx + dz * dz);
}

// Deterministic pseudo-random from a seed, so every visit grows the same forest.
export function seededRandom(seed) {
  let s = seed >>> 0;
  return function next() {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function gauss(x, z, cx, cz, radius, height) {
  const dx = x - cx, dz = z - cz;
  return height * Math.exp(-(dx * dx + dz * dz) / (radius * radius));
}

// The river S-curves from the snow peak in the north to the lake in the south.
export function riverCenterX(z) {
  return 55 * Math.sin(z * 0.009) + 30 * Math.sin(z * 0.0035 + 1.2);
}

export function terrainHeight(x, z) {
  let h = 7
    + 3.2 * Math.sin(x * 0.018) * Math.cos(z * 0.015)
    + 1.8 * Math.sin(x * 0.045 + 2.0) * Math.sin(z * 0.04)
    + 0.7 * Math.sin(x * 0.11) * Math.cos(z * 0.09);
  // Landmark mountains: snow peak NW, pine ridge W, ember crag NE.
  h += gauss(x, z, -285, -285, 150, 88);
  h += gauss(x, z, -330, -40, 130, 34);
  h += gauss(x, z, 300, -270, 140, 52);
  h += gauss(x, z, 120, -330, 120, 26);
  // Desert basin in the south-east flattens into dunes.
  const desert = smoothstep(120, 260, x) * smoothstep(90, 230, z);
  const dunes = 5 + 2.6 * Math.sin(x * 0.05 + z * 0.02) + 1.4 * Math.sin(z * 0.09);
  h = lerp(h, dunes, desert * 0.85);
  // Village terrace and beacon clearings are levelled so buildings sit flat.
  for (const flat of FLAT_SPOTS) {
    const d = dist2(x, z, flat.x, flat.z);
    if (d < flat.r) h = lerp(flat.h, h, smoothstep(flat.r * 0.45, flat.r, d));
  }
  // Carve the river channel, then the southern lake bowl.
  const riverD = Math.abs(x - riverCenterX(z));
  const riverCut = smoothstep(26, 7, riverD) * smoothstep(-360, -250, z);
  h = lerp(h, -3.2, riverCut * 0.92);
  const lakeD = Math.sqrt(((x + 215) / 130) ** 2 + ((z - 285) / 95) ** 2);
  h = lerp(h, -4.5, smoothstep(1.15, 0.55, lakeD) * 0.95);
  // Rim of the vale rises so the horizon is always ringed by hills.
  const edge = Math.max(Math.abs(x), Math.abs(z));
  h += smoothstep(345, 400, edge) * 46;
  return h;
}

export const WATER_Y = 0.4;

export const FLAT_SPOTS = [
  { x: -55, z: 55, r: 78, h: 7.5 },    // Emberford village
  { x: -225, z: 95, r: 46, h: 10 },    // forest shrine
  { x: 265, z: 245, r: 52, h: 6 },     // desert obelisk
  { x: -252, z: -238, r: 44, h: 58 },  // snow beacon shoulder
  { x: -150, z: 225, r: 48, h: 5.5 },  // lake lighthouse shore
  { x: 285, z: -235, r: 48, h: 34 },   // ember crag
];

export const BEACONS = [
  { id: 'village', name: 'Emberford Beacon', x: -55, z: 18, biome: 'Village' },
  { id: 'forest', name: 'Pine Shrine Beacon', x: -225, z: 95, biome: 'Whisperwood' },
  { id: 'desert', name: 'Sun Obelisk Beacon', x: 265, z: 245, biome: 'Gilded Dunes' },
  { id: 'snow', name: 'Snowpeak Beacon', x: -252, z: -238, biome: 'Frostfall Peak' },
  { id: 'lake', name: 'Lakelight Beacon', x: -150, z: 225, biome: 'Mirror Lake' },
];

export const LANDMARKS = [
  { name: 'Emberford Village', x: -55, z: 62, kind: 'village' },
  { name: 'Whisperwood', x: -250, z: 40, kind: 'forest' },
  { name: 'Mirror Lake', x: -215, z: 300, kind: 'lake' },
  { name: 'Gilded Dunes', x: 280, z: 290, kind: 'desert' },
  { name: 'Frostfall Peak', x: -290, z: -290, kind: 'peak' },
  { name: 'Ember Crag', x: 300, z: -265, kind: 'crag' },
  { name: 'Old Stone Bridge', x: 18, z: 62, kind: 'bridge' },
  { name: 'Windmill Hill', x: 95, z: -95, kind: 'windmill' },
];

// The pilgrim road: a hand-laid route linking every beacon through the village.
// Terrain vertices near it turn to packed earth; the map draws the same polyline.
export const ROAD = [
  [-252, -238], [-205, -170], [-150, -105], [-95, -35], [-55, 18], [-55, 62],
  [18, 62], [80, 95], [150, 150], [215, 205], [265, 245],
];
export const ROAD_WEST = [
  [-55, 62], [-120, 80], [-180, 90], [-225, 95],
];
export const ROAD_LAKE = [
  [-55, 95], [-95, 150], [-130, 195], [-150, 225],
];
export const ALL_ROADS = [ROAD, ROAD_WEST, ROAD_LAKE];

export function distanceToRoad(x, z) {
  let best = 1e9;
  for (const road of ALL_ROADS) {
    for (let i = 0; i + 1 < road.length; i++) {
      const [ax, az] = road[i], [bx, bz] = road[i + 1];
      const abx = bx - ax, abz = bz - az;
      const t = clamp(((x - ax) * abx + (z - az) * abz) / (abx * abx + abz * abz), 0, 1);
      const d = dist2(x, z, ax + abx * t, az + abz * t);
      if (d < best) best = d;
    }
  }
  return best;
}

// Biome colour for a terrain vertex, blended by height, slope and region.
export function terrainColor(x, z, h, slope) {
  const desert = smoothstep(120, 260, x) * smoothstep(90, 230, z);
  const forest = smoothstep(-90, -190, x) * smoothstep(190, 60, z);
  let r = 0.36, g = 0.62, b = 0.30;                       // meadow
  const dry = smoothstep(14, 30, h);
  r = lerp(r, 0.62, dry); g = lerp(g, 0.58, dry); b = lerp(b, 0.34, dry);
  r = lerp(r, 0.16, forest * 0.7); g = lerp(g, 0.42, forest * 0.7); b = lerp(b, 0.24, forest * 0.7);
  r = lerp(r, 0.88, desert); g = lerp(g, 0.72, desert); b = lerp(b, 0.42, desert);
  const rock = smoothstep(0.55, 1.15, slope);
  r = lerp(r, 0.45, rock); g = lerp(g, 0.43, rock); b = lerp(b, 0.46, rock);
  const snow = smoothstep(46, 62, h) * (1 - rock * 0.45);
  r = lerp(r, 0.96, snow); g = lerp(g, 0.97, snow); b = lerp(b, 1.0, snow);
  if (h < 1.6) { r = 0.76; g = 0.68; b = 0.46; }          // sandy shore
  if (h < -0.5) { r = 0.35; g = 0.42; b = 0.36; }         // riverbed
  const roadD = distanceToRoad(x, z);
  if (roadD < 7 && h > 1.6) {
    const t = smoothstep(7, 3.2, roadD);
    r = lerp(r, 0.66, t); g = lerp(g, 0.52, t); b = lerp(b, 0.34, t);
  }
  const jitter = 0.94 + 0.12 * ((Math.sin(x * 12.9898 + z * 78.233) * 43758.5453) % 1 + 1) % 1;
  return [r * jitter, g * jitter, b * jitter];
}

export function biomeAt(x, z) {
  const h = terrainHeight(x, z);
  if (h < WATER_Y + 0.4) return 'River Aurel';
  if (dist2(x, z, -55, 55) < 80) return 'Emberford Village';
  if (h > 46) return 'Frostfall Peak';
  if (x > 170 && z > 160) return 'Gilded Dunes';
  if (x < -150 && z > 190) return 'Mirror Lake';
  if (x < -140 && z < 190) return 'Whisperwood';
  if (x > 190 && z < -150) return 'Ember Crag';
  if (x > 60 && z < -40) return 'Windmill Hills';
  return 'Vale Meadows';
}

export const NPCS = [
  { name: 'Elder Mira', role: 'Keeper of the Beacons', x: -62, z: 48, color: [0.55, 0.25, 0.62], hat: 'hood',
    lines: ['The five beacons have gone dark, traveller, and the wisps grow bold after dusk.',
      'Gather three ember crystals from the meadow shrines, then kindle Emberford Beacon.',
      'Follow the pilgrim road on your map (M). Each lit beacon pushes back the night.'] },
  { name: 'Bram the Smith', role: 'Blacksmith', x: -38, z: 74, color: [0.62, 0.32, 0.18], hat: 'cap',
    lines: ['Mind the river — swim if you must, but the stone bridge east of the village is drier.',
      'Press F to swing your staff. Wisps hate a good thump and a lit beacon.'] },
  { name: 'Sella', role: 'Stablehand', x: -78, z: 82, color: [0.20, 0.50, 0.55], hat: 'cap',
    lines: ['That is Biscuit, fastest horse in the vale. Walk up and press E to ride.',
      'Hold Shift to gallop. She will not swim, mind — use the bridge.'] },
  { name: 'Old Fenwick', role: 'Ferryman', x: -128, z: 248, color: [0.30, 0.42, 0.28], hat: 'hood',
    lines: ['My skiff is yours, keeper. Press E at the dock to sail Mirror Lake.',
      'Star shards glint on the shore at dawn. Twelve of them make a fine story.'] },
  { name: 'Yara of the Dunes', role: 'Caravan Guide', x: 238, z: 218, color: [0.85, 0.55, 0.20], hat: 'hood',
    lines: ['The Sun Obelisk drinks the noon light. Kindle it and the dunes will glow.',
      'Carry water in your heart: sprinting in sand drains stamina twice as fast.'] },
  { name: 'Brother Ansel', role: 'Shrine Warden', x: -212, z: 112, color: [0.35, 0.38, 0.55], hat: 'hood',
    lines: ['Whisperwood remembers every keeper. Light the Pine Shrine and listen.',
      'At night, stay near beacon light or keep your staff swinging.'] },
];

export const CRYSTAL_SPOTS = [
  { x: -18, z: 8 }, { x: 42, z: 118 }, { x: -112, z: -18 },
];
export const SHARD_SPOTS = [
  [-20, -60], [70, -30], [120, 40], [-160, 30], [-190, 160], [-95, 205],
  [180, 120], [230, 300], [310, 180], [150, -180], [-60, -160], [-300, -120],
];
