// hud.js — minimap, full vale map, compass, quest tracker and dialogue.
// The maps are painted from the same height function as the 3D terrain.

import {
  WORLD_HALF, WATER_Y, terrainHeight, BEACONS, LANDMARKS, ALL_ROADS, clamp,
} from './world.js';

function mapColor(x, z) {
  const h = terrainHeight(x, z);
  if (h < WATER_Y) return '#2e6f9e';
  if (h < 1.8) return '#d9c184';
  if (h > 72) return '#f2f5f8';
  if (h > 50) return '#9aa0a6';
  const wobble = Math.sin(x * 0.05 + z * 0.037) * 26;
  if (x + wobble > 165 && z + wobble > 150) return '#e3b96e';
  if (x + wobble < -135 && z < 185) return '#2f6b3c';
  if (h > 24) return '#7d9a52';
  return '#58a34c';
}

export class Hud {
  constructor() {
    this.el = {};
    for (const id of ['health-fill', 'stamina-fill', 'quest-title', 'quest-text', 'quest-dist',
      'beacon-count', 'shard-count', 'crystal-count', 'clock', 'biome', 'toast', 'prompt',
      'dialogue', 'dialogue-name', 'dialogue-role', 'dialogue-text', 'compass-strip',
      'minimap', 'bigmap', 'bigmap-wrap', 'menu', 'win-screen', 'win-stats', 'hurt-vignette',
      'level-badge']) {
      this.el[id] = document.getElementById(id);
    }
    this.toastTimer = 0;
    this.mapOpen = false;
    this.paintBaseMap();
  }
  paintBaseMap() {
    // Pre-render the whole vale once at low resolution; both maps reuse it.
    const size = 220;
    this.baseMap = document.createElement('canvas');
    this.baseMap.width = size; this.baseMap.height = size;
    const ctx = this.baseMap.getContext('2d');
    const cell = (WORLD_HALF * 2) / size;
    for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
      ctx.fillStyle = mapColor(-WORLD_HALF + i * cell, -WORLD_HALF + j * cell);
      ctx.fillRect(i, j, 1.4, 1.4);
    }
  }
  toast(text, seconds = 3.6) {
    this.el['toast'].textContent = text;
    this.el['toast'].classList.add('show');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => this.el['toast'].classList.remove('show'), seconds * 1000);
  }
  setPrompt(text) {
    this.el['prompt'].textContent = text || '';
    this.el['prompt'].classList.toggle('show', Boolean(text));
  }
  showDialogue(npc, line) {
    this.el['dialogue-name'].textContent = npc.name;
    this.el['dialogue-role'].textContent = npc.role;
    this.el['dialogue-text'].textContent = line;
    this.el['dialogue'].classList.add('show');
  }
  hideDialogue() { this.el['dialogue'].classList.remove('show'); }
  toggleMap(force) {
    this.mapOpen = force !== undefined ? force : !this.mapOpen;
    this.el['bigmap-wrap'].classList.toggle('show', this.mapOpen);
    return this.mapOpen;
  }
  update(state) {
    this.el['health-fill'].style.width = `${clamp(state.health, 0, 100)}%`;
    this.el['stamina-fill'].style.width = `${clamp(state.stamina, 0, 100)}%`;
    this.el['quest-title'].textContent = state.questTitle;
    this.el['quest-text'].textContent = state.questText;
    this.el['quest-dist'].textContent = state.questDist;
    this.el['beacon-count'].textContent = `${state.litCount} / 5 beacons`;
    this.el['shard-count'].textContent = `${state.shards} / 12 shards`;
    this.el['crystal-count'].textContent = `${state.crystals} ember crystals`;
    this.el['clock'].textContent = state.clock;
    this.el['biome'].textContent = state.biome;
    this.el['level-badge'].textContent = `Keeper Lv ${state.level}`;
    this.el['hurt-vignette'].style.opacity = state.hurtFlash > 0 ? String(Math.min(0.85, state.hurtFlash)) : '0';
    this.drawCompass(state.heading, state.objectiveBearing);
    this.drawMinimap(state);
    if (this.mapOpen) this.drawBigMap(state);
  }
  drawCompass(heading, objectiveBearing) {
    const strip = this.el['compass-strip'];
    const marks = [];
    const names = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
    for (let i = 0; i < 8; i++) {
      let rel = ((i * Math.PI / 4 - heading) % (Math.PI * 2) + Math.PI * 3) % (Math.PI * 2) - Math.PI;
      if (Math.abs(rel) < 1.25) {
        const pct = 50 + (rel / 1.25) * 48;
        marks.push(`<span class="compass-mark" style="left:${pct}%">${names[i]}</span>`);
      }
    }
    if (objectiveBearing !== null && objectiveBearing !== undefined) {
      let rel = ((objectiveBearing - heading) % (Math.PI * 2) + Math.PI * 3) % (Math.PI * 2) - Math.PI;
      const clamped = clamp(rel, -1.25, 1.25);
      const pct = 50 + (clamped / 1.25) * 48;
      marks.push(`<span class="compass-objective" style="left:${pct}%">◆</span>`);
    }
    strip.innerHTML = marks.join('');
  }
  drawMapFeatures(ctx, toPx, state, labels) {
    // Pilgrim roads first: the route the quest asks you to travel.
    ctx.strokeStyle = 'rgba(146,104,58,0.95)';
    ctx.lineWidth = labels ? 4 : 2.4;
    ctx.lineCap = 'round';
    for (const road of ALL_ROADS) {
      ctx.beginPath();
      road.forEach(([x, z], i) => {
        const [px, py] = toPx(x, z);
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      });
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(240,220,170,0.8)';
    ctx.lineWidth = labels ? 1.6 : 1;
    ctx.setLineDash([5, 5]);
    for (const road of ALL_ROADS) {
      ctx.beginPath();
      road.forEach(([x, z], i) => {
        const [px, py] = toPx(x, z);
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      });
      ctx.stroke();
    }
    ctx.setLineDash([]);
    for (const mark of LANDMARKS) {
      const [px, py] = toPx(mark.x, mark.z);
      ctx.fillStyle = '#fff7e0';
      ctx.strokeStyle = 'rgba(40,30,15,0.8)';
      ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.arc(px, py, labels ? 5 : 3, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      if (labels) {
        ctx.font = 'bold 13px Georgia, serif';
        ctx.fillStyle = '#2c2113';
        ctx.strokeStyle = 'rgba(255,248,225,0.9)';
        ctx.lineWidth = 3;
        ctx.strokeText(mark.name, px + 9, py + 4);
        ctx.fillText(mark.name, px + 9, py + 4);
      }
    }
    for (const b of BEACONS) {
      const [px, py] = toPx(b.x, b.z);
      const lit = state.litBeacons.has(b.id);
      ctx.fillStyle = lit ? '#ffb02e' : '#7d8aa0';
      ctx.strokeStyle = '#2c2113';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(px, py - (labels ? 11 : 7));
      ctx.lineTo(px + (labels ? 8 : 5), py + (labels ? 8 : 5));
      ctx.lineTo(px - (labels ? 8 : 5), py + (labels ? 8 : 5));
      ctx.closePath(); ctx.fill(); ctx.stroke();
      if (lit) {
        ctx.fillStyle = 'rgba(255,176,46,0.35)';
        ctx.beginPath(); ctx.arc(px, py, labels ? 20 : 11, 0, Math.PI * 2); ctx.fill();
      }
    }
    if (state.objective) {
      const [px, py] = toPx(state.objective.x, state.objective.z);
      const pulse = 1 + Math.sin(performance.now() / 280) * 0.25;
      ctx.strokeStyle = '#ffd23e';
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(px, py, (labels ? 16 : 10) * pulse, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = '#ffd23e';
      ctx.font = `bold ${labels ? 20 : 14}px Georgia, serif`;
      ctx.fillText('!', px - 3, py - (labels ? 20 : 14));
    }
    // The keeper: a white arrow turned toward the camera heading.
    const [px, py] = toPx(state.player.x, state.player.z);
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(state.heading);
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#1d3557';
    ctx.lineWidth = 2;
    const s = labels ? 11 : 8;
    ctx.beginPath();
    ctx.moveTo(0, -s); ctx.lineTo(s * 0.7, s); ctx.lineTo(0, s * 0.45); ctx.lineTo(-s * 0.7, s);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.restore();
  }
  drawMinimap(state) {
    const canvas = this.el['minimap'];
    const ctx = canvas.getContext('2d');
    const size = canvas.width;
    const range = 330; // world units across the minimap
    const scale = size / range;
    const cx = state.player.x, cz = state.player.z;
    ctx.clearRect(0, 0, size, size);
    ctx.save();
    ctx.beginPath(); ctx.arc(size / 2, size / 2, size / 2 - 2, 0, Math.PI * 2); ctx.clip();
    const srcScale = this.baseMap.width / (WORLD_HALF * 2);
    const srcSize = range * srcScale;
    const srcX = (cx + WORLD_HALF) * srcScale - srcSize / 2;
    const srcY = (cz + WORLD_HALF) * srcScale - srcSize / 2;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.baseMap, srcX, srcY, srcSize, srcSize, 0, 0, size, size);
    const toPx = (x, z) => [size / 2 + (x - cx) * scale, size / 2 + (z - cz) * scale];
    this.drawMapFeatures(ctx, toPx, state, false);
    ctx.restore();
    ctx.strokeStyle = 'rgba(255,240,200,0.95)';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(size / 2, size / 2, size / 2 - 2, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#fff7e0';
    ctx.font = 'bold 15px Georgia, serif';
    ctx.fillText('N', size / 2 - 5, 18);
  }
  drawBigMap(state) {
    const canvas = this.el['bigmap'];
    const ctx = canvas.getContext('2d');
    const w = canvas.width, h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(this.baseMap, 0, 0, w, h);
    const toPx = (x, z) => [(x + WORLD_HALF) / (WORLD_HALF * 2) * w, (z + WORLD_HALF) / (WORLD_HALF * 2) * h];
    this.drawMapFeatures(ctx, toPx, state, true);
    ctx.fillStyle = 'rgba(44,33,19,0.92)';
    ctx.font = 'bold 26px Georgia, serif';
    ctx.fillText('The Vale of the Five Beacons', 22, 36);
    ctx.font = '15px Georgia, serif';
    ctx.fillText('▲ beacon   ● landmark   - - pilgrim road   ! current task      Press M to close', 22, h - 18);
  }
}
