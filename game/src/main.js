// main.js — game state and loop for the Vale of the Five Beacons.
// Explore on foot, horseback or by sail; kindle all five beacons to win.

import { Renderer } from './render.js';
import { Hud } from './hud.js';
import { ValeAudio } from './audio.js';
import { mixColor } from './geometry.js';
import {
  WORLD_HALF, WATER_Y, terrainHeight, biomeAt, BEACONS, NPCS,
  CRYSTAL_SPOTS, SHARD_SPOTS, clamp, lerp, dist2, riverCenterX, smoothstep,
} from './world.js';

const canvas = document.getElementById('game-canvas');
const renderer = new Renderer(canvas);
const hud = new Hud();
const audio = new ValeAudio();

const state = {
  started: false,
  time: 0,
  dayTime: 0.335,          // 0 = midnight, 0.5 = noon
  day: 1,
  weather: 'clear',
  weatherTimer: 70,
  rain: 0,
  cloudDark: 0,
  health: 100,
  stamina: 100,
  hurtFlash: 0,
  hurtCooldown: 0,
  crystalsHeld: 0,
  shards: 0,
  litBeacons: new Set(),
  stage: 0,                // 0 talk, 1 crystals, 2 first beacon, 3 rest, 4 return, 5 won
  mount: null,             // null | 'horse' | 'boat'
  swinging: 0,
  swingCooldown: 0,
  dialogue: null,
  won: false,
  startStamp: performance.now(),
  wispsDefeated: 0,
};

const player = {
  x: -46, z: 96, y: 0, yaw: Math.PI, vy: 0, grounded: true,
  walkPhase: 0, moving: false, color: [0.16, 0.42, 0.55], hat: 'hood', speedNow: 0,
};
player.y = terrainHeight(player.x, player.z);

const horse = { x: -84, z: 84, y: 0, yaw: 2.4, walkPhase: 0, moving: false };
horse.y = terrainHeight(horse.x, horse.z);
const boat = { x: -160, z: 252, y: WATER_Y, yaw: -1.4, walkPhase: 0, moving: false };

const npcs = NPCS.map((def, i) => ({
  ...def, homeX: def.x, homeZ: def.z, y: terrainHeight(def.x, def.z),
  yaw: i * 1.1, walkPhase: i * 2, moving: false, wanderT: i * 3.7, hasQuest: i === 0,
}));
const crystals = CRYSTAL_SPOTS.map(s => ({ ...s, taken: false }));
const shards = SHARD_SPOTS.map(([x, z]) => ({ x, z, taken: false }));
const wisps = [];

const camera = { yaw: 0.15, pitch: 0.34, dist: 27, eye: [0, 20, 130], target: [0, 10, 60] };
const keys = new Set();
let dragging = false, lastMouseX = 0, lastMouseY = 0;
let stepDistance = 0;

function groundAt(x, z) {
  // The stone bridge deck overrides the riverbed beneath it.
  const bx = riverCenterX(62);
  if (Math.abs(z - 62) < 4.6 && Math.abs(x - bx) < 24) {
    return 5.75 - Math.abs(x - bx) * 0.055;
  }
  return terrainHeight(x, z);
}
function facingYaw(dx, dz) { return Math.atan2(-dx, dz); }
function bearingTo(x, z) { return Math.atan2(x - player.x, -(z - player.z)); }

function currentObjective() {
  if (state.stage === 0) return { x: npcs[0].x, z: npcs[0].z, label: 'Elder Mira' };
  if (state.stage === 1) {
    const next = crystals.find(c => !c.taken);
    if (next) return { x: next.x, z: next.z, label: 'Ember crystal shrine' };
  }
  if (state.stage === 2) {
    const b = BEACONS[0];
    return { x: b.x, z: b.z, label: b.name };
  }
  if (state.stage === 3) {
    let best = null, bestD = 1e9;
    for (const b of BEACONS) {
      if (state.litBeacons.has(b.id)) continue;
      const d = dist2(player.x, player.z, b.x, b.z);
      if (d < bestD) { bestD = d; best = b; }
    }
    if (best) return { x: best.x, z: best.z, label: best.name };
  }
  if (state.stage === 4) return { x: npcs[0].x, z: npcs[0].z, label: 'Elder Mira' };
  return null;
}
function questInfo() {
  const objective = currentObjective();
  const dist = objective ? Math.round(dist2(player.x, player.z, objective.x, objective.z)) : 0;
  const texts = [
    'Speak with Elder Mira in Emberford Village.',
    `Gather ember crystals from the meadow shrines (${state.crystalsHeld} / 3).`,
    'Kindle Emberford Beacon — stand close and press E.',
    `Kindle the remaining beacons (${state.litBeacons.size} / 5 lit). Follow the pilgrim road.`,
    'All five beacons burn! Return to Elder Mira.',
    'The vale is lit. Explore freely, keeper.',
  ];
  return {
    objective,
    title: 'The Five Beacons',
    text: texts[state.stage],
    dist: objective ? `◆ ${objective.label} · ${dist} paces` : '',
  };
}

function environment() {
  const sunAngle = (state.dayTime - 0.25) * Math.PI * 2; // sunrise at 06:00
  const sunHeight = Math.sin(sunAngle);
  const sunDir = [Math.cos(sunAngle) * 0.85, Math.max(sunHeight, -0.35), -0.42];
  const len = Math.hypot(...sunDir);
  const dir = sunDir.map(v => v / len);
  const day = smoothstep(-0.06, 0.32, sunHeight);
  const dusk = clamp(1 - Math.abs(sunHeight) / 0.34, 0, 1) * (sunHeight > -0.25 ? 1 : 0);
  let sky = mixColor([0.045, 0.07, 0.16], [0.42, 0.68, 0.92], day);
  sky = mixColor(sky, [0.98, 0.55, 0.30], dusk * 0.55);
  sky = mixColor(sky, [0.42, 0.48, 0.58], state.cloudDark * 0.55 * day);
  const fog = mixColor(sky, [1, 1, 1], 0.12 * day);
  const ambientLevel = lerp(0.30, 0.62, day);
  const beaconGlow = state.litBeacons.size * 0.012;
  return {
    time: state.time,
    sky, fog, sunDir: dir, sunHeight,
    sunCol: mixColor([0.10, 0.12, 0.28], [0.85, 0.80, 0.68], day),
    ambient: [ambientLevel + beaconGlow, ambientLevel + beaconGlow * 0.8, ambientLevel + 0.06],
    fogNear: lerp(90, 210, day) - state.rain * 55,
    fogFar: lerp(520, 980, day) - state.rain * 260,
    night: 1 - day,
    rain: state.rain,
    cloudDark: state.cloudDark,
  };
}
function clockText() {
  const totalMinutes = Math.floor(state.dayTime * 24 * 60);
  const hh = String(Math.floor(totalMinutes / 60)).padStart(2, '0');
  const mm = String(totalMinutes % 60).padStart(2, '0');
  const icon = state.rain > 0.4 ? '🌧' : (state.dayTime > 0.27 && state.dayTime < 0.76 ? '☀' : '🌙');
  return `Day ${state.day} · ${hh}:${mm} ${icon}`;
}

// ---- interaction ----------------------------------------------------------

function nearestNpc() {
  let best = null, bestD = 9;
  for (const npc of npcs) {
    const d = dist2(player.x, player.z, npc.x, npc.z);
    if (d < bestD) { bestD = d; best = npc; }
  }
  return best;
}
function nearestBeacon() {
  let best = null, bestD = 13;
  for (const b of BEACONS) {
    const d = dist2(player.x, player.z, b.x, b.z);
    if (d < bestD) { bestD = d; best = b; }
  }
  return best;
}
function interactionPrompt() {
  if (state.dialogue) return '';
  if (state.mount === 'horse') return 'E — Dismount Biscuit';
  if (state.mount === 'boat') return 'E — Step ashore';
  const npc = nearestNpc();
  if (npc) return `E — Talk to ${npc.name}`;
  const beacon = nearestBeacon();
  if (beacon && !state.litBeacons.has(beacon.id)) {
    if (state.stage < 2) return `${beacon.name} is dark — Elder Mira knows why`;
    return `E — Kindle ${beacon.name}`;
  }
  if (dist2(player.x, player.z, horse.x, horse.z) < 9) return 'E — Ride Biscuit the horse';
  if (dist2(player.x, player.z, boat.x, boat.z) < 12) return 'E — Sail the lake skiff';
  return '';
}
function talkTo(npc) {
  state.dialogue = { npc, line: 0 };
  npc.yaw = facingYaw(player.x - npc.x, player.z - npc.z);
  hud.showDialogue(npc, npc.lines[0]);
  audio.talk();
}
function advanceDialogue() {
  const d = state.dialogue;
  if (!d) return;
  d.line++;
  if (d.line < d.npc.lines.length) {
    hud.showDialogue(d.npc, d.npc.lines[d.line]);
    audio.talk();
    return;
  }
  const npc = d.npc;
  state.dialogue = null;
  hud.hideDialogue();
  if (npc.name === 'Elder Mira' && state.stage === 0) {
    state.stage = 1;
    npcs[0].hasQuest = false;
    hud.toast('Quest: gather 3 ember crystals from the glowing meadow shrines ◆', 5);
    audio.questDone();
  } else if (npc.name === 'Elder Mira' && state.stage === 4) {
    winGame();
  } else {
    state.health = clamp(state.health + 12, 0, 100);
    hud.toast(`${npc.name} shares a warm meal. Health restored.`, 3);
  }
}
function lightBeacon(beacon) {
  state.litBeacons.add(beacon.id);
  audio.beaconLit();
  state.health = clamp(state.health + 25, 0, 100);
  if (beacon.id === 'village' && state.stage === 2) state.stage = 3;
  if (state.litBeacons.size >= 5) {
    state.stage = 4;
    npcs[0].hasQuest = true;
    hud.toast('🔥 All five beacons burn! Return to Elder Mira in Emberford.', 6);
  } else {
    hud.toast(`🔥 ${beacon.name} kindled! ${state.litBeacons.size} / 5 beacons lit.`, 5);
  }
}
function interact() {
  if (state.dialogue) { advanceDialogue(); return; }
  if (state.mount === 'horse') {
    state.mount = null;
    player.x += Math.cos(horse.yaw) * 3.4;
    player.z += -Math.sin(horse.yaw) * 3.4;
    player.y = groundAt(player.x, player.z);
    hud.toast('You dismount. Biscuit waits patiently.', 2.4);
    return;
  }
  if (state.mount === 'boat') {
    // Step ashore at the nearest dry point around the skiff.
    let placed = false;
    for (let r = 6; r < 42 && !placed; r += 4) {
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        const x = boat.x + Math.cos(a) * r, z = boat.z + Math.sin(a) * r;
        if (terrainHeight(x, z) > 1.6) {
          player.x = x; player.z = z; player.y = terrainHeight(x, z);
          placed = true; break;
        }
      }
    }
    if (placed) { state.mount = null; hud.toast('You step ashore.', 2.2); }
    else hud.toast('No shore within reach — sail closer to land.', 2.6);
    return;
  }
  const npc = nearestNpc();
  if (npc) { talkTo(npc); return; }
  const beacon = nearestBeacon();
  if (beacon && !state.litBeacons.has(beacon.id) && state.stage >= 2) { lightBeacon(beacon); return; }
  if (dist2(player.x, player.z, horse.x, horse.z) < 9) {
    state.mount = 'horse';
    hud.toast('🐴 Riding Biscuit — WASD to ride, Shift to gallop, E to dismount.', 4);
    audio.talk();
    return;
  }
  if (dist2(player.x, player.z, boat.x, boat.z) < 12) {
    state.mount = 'boat';
    hud.toast('⛵ Sailing the skiff — WASD to sail, E to step ashore.', 4);
    audio.splash();
  }
}
function swingStaff() {
  if (state.swingCooldown > 0 || state.dialogue) return;
  state.swinging = 0.32;
  state.swingCooldown = 0.42;
  audio.swing();
  for (const wisp of wisps) {
    if (dist2(player.x, player.z, wisp.x, wisp.z) < 8.5) {
      wisp.hp--;
      wisp.x += (wisp.x - player.x) * 0.55;
      wisp.z += (wisp.z - player.z) * 0.55;
      audio.hit();
      if (wisp.hp <= 0) {
        wisp.dead = true;
        state.wispsDefeated++;
        state.health = clamp(state.health + 8, 0, 100);
        hud.toast('✦ Wisp banished! Its light mends you.', 2.6);
        audio.pickup();
      }
    }
  }
}
function winGame() {
  state.stage = 5;
  state.won = true;
  audio.victory();
  const minutes = Math.max(1, Math.round((performance.now() - state.startStamp) / 60000));
  document.getElementById('win-stats').innerHTML =
    `🔥 5 / 5 beacons lit &nbsp;·&nbsp; ◆ ${state.shards} / 12 star shards<br>` +
    `✦ ${state.wispsDefeated} wisps banished &nbsp;·&nbsp; Journey time ${minutes} min`;
  document.getElementById('win-screen').classList.add('show');
}
function respawn() {
  state.health = 65;
  state.mount = null;
  player.x = -55; player.z = 80; player.y = groundAt(player.x, player.z);
  wisps.length = 0;
  hud.toast('The beacon light carries you back to Emberford. Rest, then ride out again.', 5);
  audio.questDone();
}

// ---- per-frame updates ----------------------------------------------------

function updatePlayer(dt) {
  const forwardInput = (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0);
  const sideInput = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
  const camForwardX = -Math.sin(camera.yaw), camForwardZ = -Math.cos(camera.yaw);
  const camRightX = -camForwardZ, camRightZ = camForwardX;
  let moveX = camForwardX * forwardInput + camRightX * sideInput;
  let moveZ = camForwardZ * forwardInput + camRightZ * sideInput;
  const moveLen = Math.hypot(moveX, moveZ);
  const wantsMove = moveLen > 0.01 && !state.dialogue;
  if (wantsMove) { moveX /= moveLen; moveZ /= moveLen; }
  const sprinting = (keys.has('ShiftLeft') || keys.has('ShiftRight')) && state.stamina > 1;
  const groundHere = groundAt(player.x, player.z);
  const swimming = !state.mount && groundHere < WATER_Y - 0.4;
  let speed = 0;
  if (state.mount === 'horse') speed = sprinting ? 34 : 19;
  else if (state.mount === 'boat') speed = sprinting ? 22 : 13;
  else if (swimming) speed = 6.5;
  else speed = sprinting ? 17.5 : 10.5;
  if (wantsMove) {
    const targetYaw = facingYaw(moveX, moveZ);
    let diff = targetYaw - player.yaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    player.yaw += diff * Math.min(1, dt * (state.mount ? 4.5 : 10));
    const nextX = clamp(player.x + moveX * speed * dt, -WORLD_HALF + 8, WORLD_HALF - 8);
    const nextZ = clamp(player.z + moveZ * speed * dt, -WORLD_HALF + 8, WORLD_HALF - 8);
    const nextGround = groundAt(nextX, nextZ);
    const blockedByWater = state.mount === 'horse' && nextGround < 1.1;
    const blockedByLand = state.mount === 'boat' && terrainHeight(nextX, nextZ) > -0.6;
    const tooSteep = !state.mount && nextGround - groundHere > 7.5 && player.grounded;
    if (!blockedByWater && !blockedByLand && !tooSteep) {
      player.x = nextX; player.z = nextZ;
    } else if (blockedByWater) {
      hud.toast('Biscuit refuses deep water — find the stone bridge.', 2.2);
    }
    player.moving = true;
    player.speedNow = speed;
    player.walkPhase += dt * speed * (state.mount === 'horse' ? 0.62 : 0.95);
    stepDistance += speed * dt;
    const stepEvery = state.mount === 'horse' ? 7.5 : 4.6;
    if (stepDistance > stepEvery) {
      stepDistance = 0;
      if (state.mount === 'horse') audio.hoofbeat();
      else if (swimming || state.mount === 'boat') audio.splash();
      else audio.footstep(sprinting);
    }
    if (sprinting && state.mount !== 'boat') {
      const desertDrain = player.x > 160 && player.z > 150 ? 1.8 : 1;
      state.stamina = clamp(state.stamina - dt * 13 * desertDrain, 0, 100);
    }
  } else {
    player.moving = false;
    player.speedNow = 0;
  }
  if (!sprinting || !wantsMove) state.stamina = clamp(state.stamina + dt * 15, 0, 100);
  if (swimming) {
    state.stamina = clamp(state.stamina - dt * 6, 0, 100);
    if (state.stamina <= 0) state.health -= dt * 4;
  }
  // Vertical: jump and gravity on foot; mounts follow their surface.
  const ground = groundAt(player.x, player.z);
  if (state.mount === 'boat') {
    boat.x = player.x; boat.z = player.z; boat.y = WATER_Y;
    boat.yaw = player.yaw; boat.moving = player.moving;
    player.y = WATER_Y;
  } else if (state.mount === 'horse') {
    horse.x = player.x; horse.z = player.z; horse.y = ground;
    horse.yaw = player.yaw; horse.moving = player.moving;
    horse.walkPhase = player.walkPhase;
    player.y = ground;
  } else {
    const floorY = swimming ? WATER_Y - 1.5 : ground;
    if ((keys.has('Space')) && player.grounded && !state.dialogue) {
      player.vy = 11.5;
      player.grounded = false;
      audio.jump();
    }
    player.vy -= 30 * dt;
    player.y += player.vy * dt;
    if (player.y <= floorY) {
      player.y = floorY;
      player.vy = 0;
      player.grounded = true;
    } else {
      player.grounded = false;
    }
    // Keep the unmounted horse and boat where they were left.
    horse.y = groundAt(horse.x, horse.z);
    boat.y = WATER_Y;
  }
  // Beacon towers and village houses are solid.
  for (const b of BEACONS) {
    const d = dist2(player.x, player.z, b.x, b.z);
    if (d < 6.4 && d > 0.01) {
      player.x = b.x + (player.x - b.x) / d * 6.4;
      player.z = b.z + (player.z - b.z) / d * 6.4;
    }
  }
}

function updateNpcs(dt) {
  for (const npc of npcs) {
    npc.wanderT -= dt;
    const nearPlayer = dist2(player.x, player.z, npc.x, npc.z) < 13;
    if (nearPlayer || (state.dialogue && state.dialogue.npc === npc)) {
      npc.moving = false;
      npc.yaw = facingYaw(player.x - npc.x, player.z - npc.z);
      continue;
    }
    if (npc.wanderT <= 0) {
      npc.wanderT = 3 + Math.random() * 5;
      npc.targetX = npc.homeX + (Math.random() * 2 - 1) * 15;
      npc.targetZ = npc.homeZ + (Math.random() * 2 - 1) * 15;
    }
    if (npc.targetX !== undefined) {
      const dx = npc.targetX - npc.x, dz = npc.targetZ - npc.z;
      const d = Math.hypot(dx, dz);
      if (d > 1.2) {
        npc.x += dx / d * 2.6 * dt;
        npc.z += dz / d * 2.6 * dt;
        npc.yaw = facingYaw(dx, dz);
        npc.moving = true;
        npc.walkPhase += dt * 5.2;
      } else npc.moving = false;
    }
    npc.y = groundAt(npc.x, npc.z);
  }
}

function updateWisps(dt, env) {
  const nearLitBeacon = BEACONS.some(b => state.litBeacons.has(b.id) && dist2(player.x, player.z, b.x, b.z) < 55);
  if (env.night > 0.55 && wisps.length < 4 && !nearLitBeacon && Math.random() < dt * 0.16) {
    const a = Math.random() * Math.PI * 2;
    const x = clamp(player.x + Math.cos(a) * 46, -380, 380);
    const z = clamp(player.z + Math.sin(a) * 46, -380, 380);
    wisps.push({ x, z, y: terrainHeight(x, z) + 3.4, hp: 2, seed: Math.random() * 9, dead: false });
    hud.toast('🌙 Shadow wisps stir in the dark — F to swing your staff!', 3.4);
  }
  for (const wisp of wisps) {
    const dx = player.x - wisp.x, dz = player.z - wisp.z;
    const d = Math.hypot(dx, dz) || 1;
    const speed = env.night > 0.4 ? 8.2 : 4;
    wisp.x += dx / d * speed * dt;
    wisp.z += dz / d * speed * dt;
    wisp.y = Math.max(terrainHeight(wisp.x, wisp.z), WATER_Y) + 3.2 + Math.sin(state.time * 3 + wisp.seed) * 0.7;
    if (d < 4.2 && state.hurtCooldown <= 0) {
      state.hurtCooldown = 1.1;
      state.hurtFlash = 0.9;
      state.health -= 11;
      audio.hurt();
      hud.toast('A wisp strikes! Swing with F, or flee to beacon light.', 2.8);
      if (state.health <= 0) respawn();
    }
    if (env.night < 0.15) wisp.dead = true; // dawn banishes them
  }
  for (let i = wisps.length - 1; i >= 0; i--) if (wisps[i].dead) wisps.splice(i, 1);
}

function updatePickups() {
  for (const crystal of crystals) {
    if (!crystal.taken && dist2(player.x, player.z, crystal.x, crystal.z) < 6) {
      crystal.taken = true;
      state.crystalsHeld++;
      audio.pickup();
      if (state.stage === 1 && state.crystalsHeld >= 3) {
        state.stage = 2;
        hud.toast('◆ Three ember crystals gathered! Kindle Emberford Beacon (E).', 5);
        audio.questDone();
      } else {
        hud.toast(`◆ Ember crystal gathered (${state.crystalsHeld} / 3).`, 3.4);
      }
    }
  }
  for (const shard of shards) {
    if (!shard.taken && dist2(player.x, player.z, shard.x, shard.z) < 6) {
      shard.taken = true;
      state.shards++;
      audio.shard();
      hud.toast(`✦ Star shard found! ${state.shards} / 12 hidden across the vale.`, 3.4);
    }
  }
}

function updateWeatherAndTime(dt) {
  const previous = state.dayTime;
  state.dayTime += dt / 300;
  if (state.dayTime >= 1) { state.dayTime -= 1; state.day++; }
  if (previous < 0.76 && state.dayTime >= 0.76) hud.toast('🌇 Dusk falls. Wisps hunt away from beacon light.', 4);
  if (previous < 0.27 && state.dayTime >= 0.27) hud.toast('🌅 Dawn breaks over the vale.', 4);
  state.weatherTimer -= dt;
  if (state.weatherTimer <= 0) {
    state.weatherTimer = 65 + Math.random() * 55;
    const roll = Math.random();
    state.weather = roll < 0.55 ? 'clear' : roll < 0.8 ? 'cloudy' : 'rain';
    if (state.weather === 'rain') hud.toast('🌧 Rain sweeps across the vale.', 3.4);
    if (state.weather === 'clear') hud.toast('☀ The sky clears over the beacons.', 3.4);
  }
  const rainTarget = state.weather === 'rain' ? 1 : 0;
  const cloudTarget = state.weather === 'clear' ? 0 : state.weather === 'cloudy' ? 0.55 : 1;
  state.rain += (rainTarget - state.rain) * Math.min(1, dt * 0.35);
  state.cloudDark += (cloudTarget - state.cloudDark) * Math.min(1, dt * 0.3);
  audio.setRain(state.rain);
}

function updateCamera(dt) {
  const focusY = player.y + (state.mount === 'horse' ? 7.4 : 4.6);
  const target = [player.x, focusY, player.z];
  const horizontal = Math.cos(camera.pitch) * camera.dist;
  const eye = [
    player.x + Math.sin(camera.yaw) * horizontal,
    focusY + Math.sin(camera.pitch) * camera.dist,
    player.z + Math.cos(camera.yaw) * horizontal,
  ];
  const minEyeY = groundAt(eye[0], eye[2]) + 2.4;
  if (eye[1] < minEyeY) eye[1] = minEyeY;
  const blend = Math.min(1, dt * 7);
  camera.eye = camera.eye.map((v, i) => lerp(v, eye[i], blend));
  camera.target = camera.target.map((v, i) => lerp(v, target[i], blend));
}

let lastStamp = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - lastStamp) / 1000);
  lastStamp = now;
  if (state.started) {
    state.time += dt;
    state.swinging = Math.max(0, state.swinging - dt);
    state.swingCooldown = Math.max(0, state.swingCooldown - dt);
    state.hurtCooldown = Math.max(0, state.hurtCooldown - dt);
    state.hurtFlash = Math.max(0, state.hurtFlash - dt * 1.6);
    updateWeatherAndTime(dt);
    updatePlayer(dt);
    updateNpcs(dt);
    updatePickups();
    const env = environment();
    updateWisps(dt, env);
    updateCamera(dt);
    const quest = questInfo();
    const camForwardX = -Math.sin(camera.yaw), camForwardZ = -Math.cos(camera.yaw);
    hud.update({
      health: state.health, stamina: state.stamina,
      questTitle: quest.title, questText: quest.text, questDist: quest.dist,
      litCount: state.litBeacons.size, shards: state.shards, crystals: state.crystalsHeld,
      clock: clockText(), biome: biomeAt(player.x, player.z),
      level: 1 + state.litBeacons.size + Math.floor(state.shards / 4),
      hurtFlash: state.hurtFlash,
      heading: Math.atan2(camForwardX, -camForwardZ),
      objectiveBearing: quest.objective ? bearingTo(quest.objective.x, quest.objective.z) : null,
      objective: quest.objective,
      player, litBeacons: state.litBeacons,
    });
    hud.setPrompt(interactionPrompt());
    renderer.render({
      time: state.time, env, camera, player, horse, boat, npcs, wisps,
      crystals, shards, litBeacons: state.litBeacons,
      objective: quest.objective, mount: state.mount,
      swinging: state.swinging > 0,
    });
  }
}
requestAnimationFrame(frame);

// ---- input ----------------------------------------------------------------

window.addEventListener('keydown', (event) => {
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.code)) event.preventDefault();
  if (event.repeat) return;
  keys.add(event.code);
  if (!state.started) return;
  if (event.code === 'KeyE') interact();
  if (event.code === 'KeyF') swingStaff();
  if (event.code === 'KeyM') hud.toggleMap();
  if (event.code === 'KeyN') hud.toast(audio.toggleMute() ? 'Sound off' : 'Sound on', 1.8);
  if (event.code === 'Escape') hud.toggleMap(false);
});
window.addEventListener('keyup', (event) => keys.delete(event.code));
canvas.addEventListener('mousedown', (event) => {
  dragging = true; lastMouseX = event.clientX; lastMouseY = event.clientY;
});
window.addEventListener('mouseup', () => { dragging = false; });
window.addEventListener('mousemove', (event) => {
  if (!dragging) return;
  camera.yaw -= (event.clientX - lastMouseX) * 0.0052;
  camera.pitch = clamp(camera.pitch + (event.clientY - lastMouseY) * 0.004, 0.06, 1.05);
  lastMouseX = event.clientX; lastMouseY = event.clientY;
});
canvas.addEventListener('wheel', (event) => {
  camera.dist = clamp(camera.dist + Math.sign(event.deltaY) * 3, 13, 46);
}, { passive: true });
canvas.addEventListener('click', () => { if (state.started) swingStaff(); });

function beginGame() {
  if (state.started) return;
  state.started = true;
  state.startStamp = performance.now();
  document.getElementById('menu').classList.add('hidden');
  audio.start();
  hud.toast('Welcome to Emberford. Elder Mira waits by the beacon ◆', 5);
}
document.getElementById('start-button').addEventListener('click', beginGame);
document.getElementById('keep-exploring').addEventListener('click', () => {
  document.getElementById('win-screen').classList.remove('show');
  hud.toast('The vale is yours to explore, keeper. Find every star shard!', 4);
});

// ---- screenshot staging (?shot=cover|village|map|night) -------------------
// Deterministic scenes so the entry screenshots show real gameplay states.

function stageShot(name) {
  state.started = true;
  document.getElementById('menu').classList.add('hidden');
  if (name === 'cover') {
    // On the pilgrim road south of Emberford, looking north across the
    // village and its lit beacon toward Frostfall Peak.
    state.stage = 3;
    state.crystalsHeld = 3;
    state.litBeacons.add('village');
    state.dayTime = 0.36;
    player.x = 34; player.z = 76; player.y = groundAt(player.x, player.z);
    player.yaw = facingYaw(-1, -0.22);
    horse.x = 42; horse.z = 84; horse.y = groundAt(horse.x, horse.z); horse.yaw = facingYaw(-1, -0.22);
    camera.yaw = 1.22; camera.pitch = 0.22; camera.dist = 36;
    hud.toast('🔥 Emberford Beacon kindled! 1 / 5 beacons lit.', 30);
  } else if (name === 'village') {
    state.stage = 0;
    state.dayTime = 0.40;
    player.x = -58; player.z = 56; player.y = groundAt(player.x, player.z);
    player.yaw = facingYaw(-0.5, -1);
    horse.x = -46; horse.z = 66; horse.y = groundAt(horse.x, horse.z); horse.yaw = 2.2;
    camera.yaw = 0.58; camera.pitch = 0.34; camera.dist = 30;
    talkTo(npcs[0]);
  } else if (name === 'map') {
    state.stage = 3;
    state.crystalsHeld = 3;
    state.shards = 5;
    state.litBeacons.add('village');
    state.litBeacons.add('forest');
    state.dayTime = 0.44;
    player.x = 108; player.z = 112; player.y = groundAt(player.x, player.z);
    player.yaw = facingYaw(0.7, 0.7);
    camera.yaw = -0.7; camera.pitch = 0.34; camera.dist = 28;
    hud.toggleMap(true);
  } else if (name === 'night') {
    state.stage = 3;
    state.crystalsHeld = 3;
    state.shards = 8;
    state.litBeacons.add('village');
    state.litBeacons.add('forest');
    state.litBeacons.add('lake');
    state.dayTime = 0.90;
    state.weather = 'rain';
    state.rain = 0.85;
    state.cloudDark = 0.8;
    player.x = -124; player.z = 200; player.y = groundAt(player.x, player.z);
    player.yaw = facingYaw(-0.62, 0.78);
    boat.x = -188; boat.z = 238; boat.yaw = -0.8;
    horse.x = -110; horse.z = 208; horse.y = groundAt(horse.x, horse.z); horse.yaw = facingYaw(-0.62, 0.78);
    wisps.push({ x: -142, z: 232, y: terrainHeight(-142, 232) + 6, hp: 2, seed: 3, dead: false });
    wisps.push({ x: -132, z: 246, y: terrainHeight(-132, 246) + 7, hp: 2, seed: 6, dead: false });
    camera.yaw = 2.42; camera.pitch = 0.22; camera.dist = 38;
    hud.toast('🌧 Lakelight Beacon burns through the rain — 3 / 5 lit.', 30);
  }
  // Snap the camera so the first rendered frame is already composed.
  const focusY = player.y + 4.6;
  const horizontal = Math.cos(camera.pitch) * camera.dist;
  camera.eye = [
    player.x + Math.sin(camera.yaw) * horizontal,
    focusY + Math.sin(camera.pitch) * camera.dist,
    player.z + Math.cos(camera.yaw) * horizontal,
  ];
  camera.target = [player.x, focusY, player.z];
}
const shotName = new URLSearchParams(window.location.search).get('shot');
if (shotName) stageShot(shotName);
