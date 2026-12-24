// render.js — hand-written WebGL1 renderer: terrain, water, props, characters.
// Static scenery is baked once; people, animals and magic rebuild each frame.

import { MeshBuilder, shade, mixColor } from './geometry.js';
import {
  WORLD_HALF, WATER_Y, terrainHeight, terrainColor, seededRandom,
  BEACONS, distanceToRoad, riverCenterX, dist2, clamp, lerp,
} from './world.js';

const VERT = `
attribute vec3 aPos; attribute vec3 aNorm; attribute vec4 aCol;
uniform mat4 uMVP; uniform mat4 uModel;
varying vec3 vNorm; varying vec4 vCol; varying float vDepth; varying vec3 vWorld;
void main(){
  vec4 world = uModel * vec4(aPos, 1.0);
  vWorld = world.xyz;
  vNorm = normalize(mat3(uModel) * aNorm);
  vCol = aCol;
  vec4 clip = uMVP * vec4(aPos, 1.0);
  vDepth = clip.w;
  gl_Position = clip;
}`;
const FRAG = `
precision mediump float;
varying vec3 vNorm; varying vec4 vCol; varying float vDepth; varying vec3 vWorld;
uniform vec3 uSunDir; uniform vec3 uSunCol; uniform vec3 uAmbient;
uniform vec3 uFogCol; uniform vec2 uFogRange; uniform vec3 uCamPos;
uniform float uAlpha; uniform float uTime; uniform float uWater;
void main(){
  vec3 n = normalize(vNorm);
  float diff = max(dot(n, normalize(uSunDir)), 0.0);
  vec3 col = vCol.rgb * (uAmbient + uSunCol * diff);
  col += vCol.rgb * vCol.a * 1.35;
  if (uWater > 0.5) {
    float sparkle = sin(vWorld.x * 2.6 + uTime * 2.2) * sin(vWorld.z * 3.1 - uTime * 1.7);
    col += vec3(0.05, 0.07, 0.08) * smoothstep(0.72, 1.0, sparkle);
  }
  float fog = smoothstep(uFogRange.x, uFogRange.y, vDepth);
  col = mix(col, uFogCol, fog);
  gl_FragColor = vec4(col, uAlpha);
}`;

function perspective(fov, aspect, near, far) {
  const f = 1 / Math.tan(fov / 2), nf = 1 / (near - far);
  return [f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0];
}
function lookAt(eye, center, up) {
  let zx = eye[0] - center[0], zy = eye[1] - center[1], zz = eye[2] - center[2];
  let l = Math.hypot(zx, zy, zz) || 1; zx /= l; zy /= l; zz /= l;
  let xx = up[1] * zz - up[2] * zy, xy = up[2] * zx - up[0] * zz, xz = up[0] * zy - up[1] * zx;
  l = Math.hypot(xx, xy, xz) || 1; xx /= l; xy /= l; xz /= l;
  const yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
  return [xx, yx, zx, 0, xy, yy, zy, 0, xz, yz, zz, 0,
    -(xx * eye[0] + xy * eye[1] + xz * eye[2]),
    -(yx * eye[0] + yy * eye[1] + yz * eye[2]),
    -(zx * eye[0] + zy * eye[1] + zz * eye[2]), 1];
}
function multiply(a, b) {
  const o = new Array(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++)
    for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return o;
}
const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl', { antialias: true });
    if (!gl) throw new Error('WebGL is not available in this browser.');
    this.gl = gl;
    this.program = this.buildProgram();
    this.loc = {};
    for (const name of ['aPos', 'aNorm', 'aCol']) this.loc[name] = gl.getAttribLocation(this.program, name);
    for (const name of ['uMVP', 'uModel', 'uSunDir', 'uSunCol', 'uAmbient', 'uFogCol', 'uFogRange', 'uCamPos', 'uAlpha', 'uTime', 'uWater'])
      this.loc[name] = gl.getUniformLocation(this.program, name);
    this.staticBuffer = gl.createBuffer();
    this.dynamicBuffer = gl.createBuffer();
    this.waterBuffer = gl.createBuffer();
    this.buildStaticWorld();
    this.buildWater();
  }
  buildProgram() {
    const gl = this.gl;
    const compile = (type, src) => {
      const sh = gl.createShader(type);
      gl.shaderSource(sh, src); gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh));
      return sh;
    };
    const prog = gl.createProgram();
    gl.attachShader(prog, compile(gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    return prog;
  }
  upload(buffer, builder) {
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(builder.data), gl.STATIC_DRAW);
    return builder.vertexCount;
  }
  buildStaticWorld() {
    const m = new MeshBuilder();
    this.buildTerrain(m);
    this.buildForest(m);
    this.buildVillage(m);
    this.buildLandmarks(m);
    this.staticCount = this.upload(this.staticBuffer, m);
  }
  buildTerrain(m) {
    const N = 150, step = (WORLD_HALF * 2) / N;
    const heights = [];
    for (let j = 0; j <= N; j++) {
      heights.push([]);
      for (let i = 0; i <= N; i++) {
        heights[j].push(terrainHeight(-WORLD_HALF + i * step, -WORLD_HALF + j * step));
      }
    }
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const x0 = -WORLD_HALF + i * step, z0 = -WORLD_HALF + j * step;
      const x1 = x0 + step, z1 = z0 + step;
      const h00 = heights[j][i], h10 = heights[j][i + 1], h01 = heights[j + 1][i], h11 = heights[j + 1][i + 1];
      const slope = Math.max(Math.abs(h10 - h00), Math.abs(h01 - h00)) / step;
      const c = terrainColor(x0 + step / 2, z0 + step / 2, (h00 + h11) / 2, slope);
      const c2 = shade(c, 0.96);
      m.tri([x0, h00, z0], [x0, h01, z1], [x1, h10, z0], c);
      m.tri([x1, h10, z0], [x0, h01, z1], [x1, h11, z1], c2);
    }
  }
  buildWater() {
    const m = new MeshBuilder();
    const c = [0.16, 0.45, 0.62];
    m.quad([-WORLD_HALF, WATER_Y, WORLD_HALF], [WORLD_HALF, WATER_Y, WORLD_HALF],
      [WORLD_HALF, WATER_Y, -WORLD_HALF], [-WORLD_HALF, WATER_Y, -WORLD_HALF], c);
    this.waterCount = this.upload(this.waterBuffer, m);
  }
  tree(m, x, z, scale, kind) {
    const y = terrainHeight(x, z);
    if (kind === 'pine') {
      m.cylinder(x, y, z, 0.35 * scale, 2.2 * scale, [0.38, 0.25, 0.15], 6);
      m.cone(x, y + 1.6 * scale, z, 2.1 * scale, 4.6 * scale, [0.13, 0.38, 0.22], 8);
      m.cone(x, y + 3.6 * scale, z, 1.5 * scale, 3.8 * scale, [0.17, 0.46, 0.26], 8);
      m.cone(x, y + 5.4 * scale, z, 0.9 * scale, 2.8 * scale, [0.22, 0.54, 0.30], 8);
    } else if (kind === 'palm') {
      m.cylinder(x, y, z, 0.3 * scale, 4.4 * scale, [0.55, 0.42, 0.26], 6);
      m.cone(x, y + 4.0 * scale, z, 2.6 * scale, 1.5 * scale, [0.25, 0.62, 0.30], 7);
    } else if (kind === 'cactus') {
      m.cylinder(x, y, z, 0.55 * scale, 3.4 * scale, [0.25, 0.55, 0.32], 7);
      m.cylinder(x + 0.9 * scale, y + 1.6 * scale, z, 0.32 * scale, 1.6 * scale, [0.28, 0.60, 0.35], 6);
      m.box(x + 0.45 * scale, y + 1.7 * scale, z, 0.9 * scale, 0.4 * scale, 0.4 * scale, [0.28, 0.60, 0.35]);
    } else {
      m.cylinder(x, y, z, 0.42 * scale, 2.8 * scale, [0.42, 0.30, 0.18], 6);
      m.cone(x, y + 2.2 * scale, z, 2.5 * scale, 3.6 * scale, [0.30, 0.62, 0.26], 8);
      m.cone(x + 1.1 * scale, y + 3.4 * scale, z + 0.4 * scale, 1.5 * scale, 2.4 * scale, [0.38, 0.70, 0.30], 7);
    }
  }
  buildForest(m) {
    const rand = seededRandom(20261224);
    let placed = 0, guard = 0;
    while (placed < 950 && guard++ < 9000) {
      const x = (rand() * 2 - 1) * 385, z = (rand() * 2 - 1) * 385;
      const h = terrainHeight(x, z);
      if (h < 1.8 || h > 44) continue;
      if (distanceToRoad(x, z) < 10) continue;
      if (dist2(x, z, -55, 55) < 62) continue;
      if (BEACONS.some(b => dist2(x, z, b.x, b.z) < 20)) continue;
      const desert = x > 150 && z > 140;
      const forest = x < -120 && z < 180;
      const roll = rand();
      if (desert) { if (roll < 0.55) this.tree(m, x, z, 0.8 + rand() * 0.7, 'cactus'); else continue; }
      else if (x < -140 && z > 190) { if (roll < 0.6) this.tree(m, x, z, 0.9 + rand() * 0.6, 'palm'); else continue; }
      else if (forest || h > 20) this.tree(m, x, z, 0.9 + rand() * 1.1, 'pine');
      else if (roll < 0.62) this.tree(m, x, z, 0.8 + rand() * 0.9, 'oak');
      else continue;
      placed++;
    }
    // Rocks, flowers and grass tufts for ground-level detail.
    for (let i = 0; i < 420; i++) {
      const x = (rand() * 2 - 1) * 380, z = (rand() * 2 - 1) * 380;
      const h = terrainHeight(x, z);
      if (h < 1.5 || distanceToRoad(x, z) < 6) continue;
      const roll = rand();
      if (roll < 0.35) m.cone(x, h, z, 0.8 + rand() * 1.6, 0.9 + rand() * 1.8, [0.52, 0.52, 0.55], 6);
      else if (roll < 0.7) m.cone(x, h, z, 0.55, 0.9, [0.35, 0.72, 0.32], 5);
      else {
        const petal = [[0.95, 0.45, 0.55], [0.98, 0.80, 0.30], [0.75, 0.55, 0.95]][i % 3];
        m.cylinder(x, h, z, 0.07, 0.7, [0.25, 0.55, 0.25], 4);
        m.crystal(x, h + 0.85, z, 0.28, petal, rand() * 3);
      }
    }
  }
  house(m, x, z, yaw, wall, roofCol, w = 11, d = 9, h = 6) {
    const y = terrainHeight(x, z);
    m.box(x, y + h / 2, z, w, h, d, wall, yaw);
    m.roof(x, y + h, z, w + 1.6, 3.6, d + 1.8, roofCol, yaw);
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const doorX = x + (d / 2 + 0.15) * -s, doorZ = z + (d / 2 + 0.15) * c;
    m.box(doorX, y + 1.9, doorZ, 1.9, 3.8, 0.35, [0.36, 0.22, 0.12], yaw);
    for (const off of [-w / 4, w / 4]) {
      const wx = x + off * c + (d / 2 + 0.12) * -s;
      const wz = z + off * s + (d / 2 + 0.12) * c;
      m.box(wx, y + h * 0.62, wz, 1.7, 1.7, 0.3, [1.0, 0.82, 0.45], yaw, 0.55);
    }
    m.box(x + w * 0.3 * c, y + h + 2.6, z + w * 0.3 * s, 1.3, 3.2, 1.3, [0.55, 0.48, 0.44], yaw);
  }
  buildVillage(m) {
    const walls = [[0.93, 0.85, 0.70], [0.90, 0.78, 0.62], [0.85, 0.80, 0.72], [0.92, 0.82, 0.66]];
    const roofs = [[0.72, 0.30, 0.20], [0.55, 0.28, 0.42], [0.30, 0.45, 0.55], [0.65, 0.38, 0.18]];
    const spots = [
      [-88, 38, 0.4], [-80, 72, -0.3], [-30, 38, 0.9], [-24, 82, 0.2],
      [-70, 96, 1.2], [-95, 92, 0.7], [-18, 58, -0.8], [-42, 104, 0.1],
    ];
    spots.forEach(([x, z, yaw], i) => this.house(m, x, z, yaw, walls[i % 4], roofs[i % 4], 10 + (i % 3) * 2, 9, 5.6 + (i % 2)));
    // Market stalls with striped awnings around the square.
    for (let i = 0; i < 5; i++) {
      const x = -72 + i * 9, z = 62 + (i % 2) * 7, y = terrainHeight(x, z);
      m.box(x, y + 1.1, z, 5.4, 2.2, 3.4, [0.55, 0.38, 0.22]);
      m.roof(x, y + 3.4, z, 6.4, 1.6, 4.6, [[0.85, 0.35, 0.30], [0.25, 0.55, 0.65], [0.90, 0.65, 0.25]][i % 3]);
      m.box(x - 1.2, y + 2.5, z, 1.1, 0.8, 1.1, [0.90, 0.45, 0.25]);
      m.box(x + 1.1, y + 2.5, z, 1.1, 0.8, 1.1, [0.55, 0.75, 0.35]);
    }
    // Stable, fences, well and lantern posts.
    const sy = terrainHeight(-88, 88);
    m.box(-88, sy + 2.4, 88, 14, 4.8, 9, [0.62, 0.45, 0.30], 0.2);
    m.roof(-88, sy + 4.8, 88, 15.5, 3, 10.5, [0.45, 0.30, 0.18], 0.2);
    for (let i = 0; i < 12; i++) {
      const x = -98 + i * 3.2, z = 76, y = terrainHeight(x, z);
      m.box(x, y + 0.9, z, 0.35, 1.8, 0.35, [0.5, 0.36, 0.2]);
      if (i < 11) m.box(x + 1.6, y + 1.25, z, 3.2, 0.28, 0.22, [0.58, 0.42, 0.25]);
    }
    const wy = terrainHeight(-55, 66);
    m.cylinder(-55, wy, 66, 2.3, 1.6, [0.58, 0.56, 0.58], 10);
    m.cylinder(-55, wy + 1.2, 66, 1.9, 0.25, [0.2, 0.45, 0.65], 10);
    for (const [x, z] of [[-55, 30], [-40, 62], [-70, 62], [-55, 92], [18, 62], [-120, 84], [120, 128]]) {
      const y = terrainHeight(x, z);
      m.cylinder(x, y, z, 0.22, 4.6, [0.35, 0.26, 0.18], 6);
      m.box(x, y + 4.9, z, 1.0, 1.2, 1.0, [1.0, 0.78, 0.38], 0, 0.9);
    }
    // Stone bridge over the river on the pilgrim road.
    const bx = riverCenterX(62);
    for (let i = -4; i <= 4; i++) {
      const x = bx + i * 5.2;
      const deckY = 5.2 - Math.abs(i) * 0.28;
      m.box(x, deckY, 62, 5.4, 1.1, 8.5, [0.62, 0.60, 0.58]);
      m.box(x, deckY + 1.0, 58.2, 5.4, 1.1, 0.7, [0.55, 0.53, 0.52]);
      m.box(x, deckY + 1.0, 65.8, 5.4, 1.1, 0.7, [0.55, 0.53, 0.52]);
      if (i % 3 === 0) m.box(x, deckY / 2, 62, 2.4, deckY, 6.5, [0.52, 0.50, 0.49]);
    }
  }
  beaconTower(m, b, lit, time) {
    const y = terrainHeight(b.x, b.z);
    m.cylinder(b.x, y, b.z, 5.2, 3, [0.58, 0.56, 0.58], 10);
    m.cylinder(b.x, y + 2.6, b.z, 3.4, 15, [0.72, 0.68, 0.64], 10, 0, 2.5);
    m.cylinder(b.x, y + 17.4, b.z, 4.1, 1.4, [0.5, 0.48, 0.5], 10);
    for (let i = 0; i < 4; i++) {
      const a = i * Math.PI / 2 + 0.4;
      m.box(b.x + Math.cos(a) * 3.6, y + 20.4, b.z + Math.sin(a) * 3.6, 0.8, 5.2, 0.8, [0.45, 0.42, 0.46]);
    }
    m.cone(b.x, y + 22.6, b.z, 4.6, 3.4, [0.35, 0.32, 0.48], 8);
    if (lit) {
      const flicker = 0.9 + 0.18 * Math.sin(time * 9 + b.x);
      m.crystal(b.x, y + 20.6, b.z, 1.7 * flicker, [1.0, 0.62, 0.18], time * 0.8);
      m.disc(b.x, y + 0.25, b.z, 17, [0.85, 0.62, 0.30], 0.35);
    } else {
      m.crystal(b.x, y + 20.6, b.z, 1.35, [0.45, 0.55, 0.70], time * 0.3);
    }
  }
  buildLandmarks(m) {
    // Windmill on the eastern hills (blades are dynamic, tower is static).
    const wx = 95, wz = -95, wy = terrainHeight(wx, wz);
    m.cylinder(wx, wy, wz, 5.5, 17, [0.90, 0.84, 0.72], 10, 0, 4.0);
    m.cone(wx, wy + 17, wz, 5.6, 5, [0.62, 0.34, 0.22], 10);
    m.box(wx, wy + 3, wz + 5.2, 2.4, 6, 0.5, [0.4, 0.26, 0.15]);
    // Desert ruins and obelisk ring.
    const rand = seededRandom(777);
    for (let i = 0; i < 14; i++) {
      const x = 215 + rand() * 130, z = 190 + rand() * 130;
      if (dist2(x, z, 265, 245) < 24) continue;
      const y = terrainHeight(x, z), h = 3 + rand() * 9;
      m.box(x, y + h / 2, z, 2.6, h, 2.6, [0.86, 0.74, 0.52], rand() * 3);
      m.box(x, y + h + 0.5, z, 3.6, 1, 3.6, [0.80, 0.66, 0.44], rand() * 3);
    }
    // Forest shrine arch and standing stones.
    const sx = -225, sz = 95, sy = terrainHeight(sx, sz);
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2;
      const x = sx + Math.cos(a) * 13, z = sz + Math.sin(a) * 13;
      m.box(x, terrainHeight(x, z) + 3.2, z, 2.2, 6.4, 1.4, [0.5, 0.55, 0.52], a);
    }
    m.box(sx - 6, sy + 4, sz + 14, 1.6, 8, 1.6, [0.45, 0.5, 0.48]);
    m.box(sx + 6, sy + 4, sz + 14, 1.6, 8, 1.6, [0.45, 0.5, 0.48]);
    m.box(sx, sy + 8.4, sz + 14, 14, 1.6, 1.8, [0.42, 0.47, 0.45]);
    // Lake dock.
    for (let i = 0; i < 7; i++) {
      m.box(-138 - i * 3.4, 1.5, 252, 3.6, 0.5, 5, [0.58, 0.42, 0.26]);
      m.cylinder(-138 - i * 3.4, -1, 250, 0.35, 3, [0.45, 0.33, 0.2], 5);
      m.cylinder(-138 - i * 3.4, -1, 254, 0.35, 3, [0.45, 0.33, 0.2], 5);
    }
    // Crystal shrines in the meadows.
    for (const spot of [{ x: -18, z: 8 }, { x: 42, z: 118 }, { x: -112, z: -18 }]) {
      const y = terrainHeight(spot.x, spot.z);
      m.cylinder(spot.x, y, spot.z, 3.2, 1.2, [0.6, 0.58, 0.6], 8);
      for (let i = 0; i < 4; i++) {
        const a = i * Math.PI / 2 + 0.4;
        m.box(spot.x + Math.cos(a) * 3.6, y + 1.8, spot.z + Math.sin(a) * 3.6, 0.7, 3.6, 0.7, [0.52, 0.5, 0.54]);
      }
    }
  }
  drawBuffer(buffer, count, mvp, alpha, water, env) {
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    const stride = 10 * 4;
    gl.enableVertexAttribArray(this.loc.aPos);
    gl.enableVertexAttribArray(this.loc.aNorm);
    gl.enableVertexAttribArray(this.loc.aCol);
    gl.vertexAttribPointer(this.loc.aPos, 3, gl.FLOAT, false, stride, 0);
    gl.vertexAttribPointer(this.loc.aNorm, 3, gl.FLOAT, false, stride, 12);
    gl.vertexAttribPointer(this.loc.aCol, 4, gl.FLOAT, false, stride, 24);
    gl.uniformMatrix4fv(this.loc.uMVP, false, mvp);
    gl.uniformMatrix4fv(this.loc.uModel, false, IDENTITY);
    gl.uniform1f(this.loc.uAlpha, alpha);
    gl.uniform1f(this.loc.uWater, water);
    gl.uniform1f(this.loc.uTime, env.time);
    gl.drawArrays(gl.TRIANGLES, 0, count);
  }
  render(scene) {
    const gl = this.gl, canvas = this.canvas;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
    const w = Math.floor(canvas.clientWidth * dpr), h = Math.floor(canvas.clientHeight * dpr);
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    gl.viewport(0, 0, w, h);
    const env = scene.env;
    gl.clearColor(env.sky[0], env.sky[1], env.sky[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.useProgram(this.program);
    gl.uniform3fv(this.loc.uSunDir, env.sunDir);
    gl.uniform3fv(this.loc.uSunCol, env.sunCol);
    gl.uniform3fv(this.loc.uAmbient, env.ambient);
    gl.uniform3fv(this.loc.uFogCol, env.fog);
    gl.uniform2f(this.loc.uFogRange, env.fogNear, env.fogFar);
    gl.uniform3fv(this.loc.uCamPos, scene.camera.eye);
    const proj = perspective(1.08, w / h, 0.3, 1400);
    const view = lookAt(scene.camera.eye, scene.camera.target, [0, 1, 0]);
    const mvp = multiply(proj, view);
    this.drawBuffer(this.staticBuffer, this.staticCount, mvp, 1, 0, env);
    const dyn = new MeshBuilder();
    buildDynamicScene(dyn, scene);
    const dynCount = this.upload(this.dynamicBuffer, dyn);
    this.drawBuffer(this.dynamicBuffer, dynCount, mvp, 1, 0, env);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    this.drawBuffer(this.waterBuffer, this.waterCount, mvp, 0.78, 1, env);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
  }
}

// ---- dynamic actors -------------------------------------------------------

function drawPerson(m, p, opts) {
  const { x, y, z, yaw, color, walkPhase, moving, hat } = p;
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const local = (lx, ly, lz) => [x + lx * c - lz * s, y + ly, z + lx * s + lz * c];
  const swing = moving ? Math.sin(walkPhase) * 0.55 : 0;
  m.disc(x, Math.max(terrainHeight(x, z), WATER_Y) + 0.12, z, 1.05, [0.28, 0.42, 0.24]);
  // Legs swing from the hip; arms counter-swing.
  for (const side of [-1, 1]) {
    const legSwing = side * swing;
    const hip = local(side * 0.34, 1.55, 0);
    const foot = local(side * 0.34, 0.12, legSwing);
    m.box((hip[0] + foot[0]) / 2, (hip[1] + foot[1]) / 2, (hip[2] + foot[2]) / 2,
      0.42, 1.6, 0.46, shade(color, 0.62), yaw);
    const armSwing = -side * swing * 0.8;
    const sh = local(side * 0.82, 3.15, 0);
    const hand = local(side * 0.92, 1.75, armSwing);
    m.box((sh[0] + hand[0]) / 2, (sh[1] + hand[1]) / 2, (sh[2] + hand[2]) / 2,
      0.36, 1.55, 0.4, shade(color, 0.88), yaw);
  }
  m.box(x, y + 2.45, z, 1.25, 1.75, 0.78, color, yaw);                    // torso / cloak
  m.cone(x, y + 1.35, z, 0.95, 1.5, shade(color, 0.8), 8);               // cloak skirt
  m.box(x, y + 2.9, z, 1.34, 0.34, 0.86, [0.85, 0.68, 0.30], yaw);       // belt sash
  const head = local(0, 3.85, 0);
  m.box(head[0], head[1], head[2], 0.82, 0.92, 0.82, [0.96, 0.76, 0.60], yaw);
  if (hat === 'hood') {
    m.cone(head[0], head[1] + 0.28, head[2], 0.78, 1.15, shade(color, 1.12), 8);
  } else if (hat === 'cap') {
    m.cylinder(head[0], head[1] + 0.42, head[2], 0.58, 0.34, shade(color, 0.7), 8);
    const brim = local(0, 4.28, 0.62);
    m.box(brim[0], brim[1], brim[2], 0.85, 0.12, 0.6, shade(color, 0.7), yaw);
  }
  if (opts && opts.staff) {
    const hand = local(0.98, 1.9, -swing * 0.8);
    const tip = local(1.15, 4.9, -swing * 0.8 + (opts.swinging ? 1.6 : 0));
    const mid = [(hand[0] + tip[0]) / 2, (hand[1] + tip[1]) / 2, (hand[2] + tip[2]) / 2];
    m.box(mid[0], mid[1], mid[2], 0.16, 3.3, 0.16, [0.42, 0.30, 0.18], yaw);
    m.crystal(tip[0], tip[1] + 0.35, tip[2], 0.42, [1.0, 0.66, 0.22], opts.time * 2);
  }
  if (opts && opts.marker) {
    m.crystal(x, y + 5.6 + Math.sin(opts.time * 3) * 0.25, z, 0.4, [1.0, 0.85, 0.25], opts.time * 2.4);
  }
}

function drawHorse(m, horse, time) {
  const { x, y, z, yaw, walkPhase, moving } = horse;
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const local = (lx, ly, lz) => [x + lx * c - lz * s, y + ly, z + lx * s + lz * c];
  const body = [0.52, 0.34, 0.20], dark = [0.30, 0.19, 0.11];
  m.disc(x, terrainHeight(x, z) + 0.12, z, 2.0, [0.28, 0.42, 0.24]);
  m.box(x, y + 2.55, z, 1.5, 1.55, 3.6, body, yaw);
  const neck = local(0, 3.55, 2.15);
  m.box(neck[0], neck[1], neck[2], 0.85, 1.9, 1.15, body, yaw);
  const head = local(0, 4.35, 3.05);
  m.box(head[0], head[1], head[2], 0.72, 0.85, 1.7, shade(body, 1.08), yaw);
  for (const side of [-1, 1]) {
    const ear = local(side * 0.28, 5.0, 2.55);
    m.cone(ear[0], ear[1], ear[2], 0.2, 0.55, dark, 4);
  }
  const mane = local(0, 3.9, 1.75);
  m.box(mane[0], mane[1], mane[2], 0.34, 2.2, 0.9, dark, yaw);
  const tail = local(0, 2.7, -2.05);
  m.box(tail[0], tail[1], tail[2], 0.4, 1.9, 0.4, dark, yaw);
  m.box(x, y + 3.45, z, 1.7, 0.32, 1.7, [0.62, 0.24, 0.22], yaw);   // saddle blanket
  m.box(x, y + 3.68, z, 1.25, 0.3, 1.25, [0.42, 0.27, 0.16], yaw);  // saddle
  for (const [lx, lz, phase] of [[-0.55, 1.35, 0], [0.55, 1.35, Math.PI], [-0.55, -1.35, Math.PI], [0.55, -1.35, 0]]) {
    const swing = moving ? Math.sin(walkPhase + phase) * 0.7 : 0;
    const top = local(lx, 2.0, lz), foot = local(lx, 0.15, lz + swing);
    m.box((top[0] + foot[0]) / 2, (top[1] + foot[1]) / 2, (top[2] + foot[2]) / 2, 0.42, 2.05, 0.46, shade(body, 0.85), yaw);
  }
}

function drawBoat(m, boat, time) {
  const { x, y, z, yaw } = boat;
  const bob = Math.sin(time * 1.6) * 0.12;
  m.box(x, y + 0.55 + bob, z, 3.0, 1.1, 7.2, [0.55, 0.38, 0.22], yaw);
  m.box(x, y + 1.15 + bob, z, 3.5, 0.35, 7.8, [0.66, 0.47, 0.28], yaw);
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const bow = [x + 4.4 * s, y + 0.9 + bob, z + 4.4 * c];
  m.cone(bow[0], bow[1] - 0.7, bow[2], 1.45, 1.6, [0.6, 0.42, 0.25], 4);
  m.cylinder(x, y + 1.2 + bob, z, 0.18, 6.4, [0.45, 0.33, 0.2], 6);
  // Triangular sail catching the lake breeze.
  const top = [x, y + 7.4 + bob, z];
  const footA = [x - 2.6 * s, y + 1.8 + bob, z - 2.6 * c];
  const footB = [x + 0.2 * s, y + 1.8 + bob, z + 0.2 * c];
  m.tri(top, footA, footB, [0.96, 0.92, 0.82]);
  m.tri(top, footB, footA, shade([0.96, 0.92, 0.82], 0.85));
  m.crystal(x, y + 7.9 + bob, z, 0.35, [1.0, 0.7, 0.3], time * 2);
}

function buildDynamicScene(m, scene) {
  const t = scene.time;
  // Sun, moon and drifting clouds sit far away but inside the far plane.
  const cam = scene.camera.eye;
  if (scene.env.sunHeight > -0.12) {
    const d = 820;
    m.crystal(cam[0] + scene.env.sunDir[0] * d, cam[1] + scene.env.sunDir[1] * d,
      cam[2] + scene.env.sunDir[2] * d, 34, [1.0, 0.82, 0.42], 0.4);
  }
  if (scene.env.night > 0.25) {
    const rand = seededRandom(4242);
    for (let i = 0; i < 130; i++) {
      const a = rand() * Math.PI * 2, e = 0.25 + rand() * 1.1;
      m.crystal(cam[0] + Math.cos(a) * Math.cos(e) * 850, cam[1] + Math.sin(e) * 850,
        cam[2] + Math.sin(a) * Math.cos(e) * 850, 2.2, [0.9, 0.94, 1.0], rand() * 3);
    }
    m.crystal(cam[0] - scene.env.sunDir[0] * 820, cam[1] + Math.abs(scene.env.sunDir[1]) * 820 + 120,
      cam[2] - scene.env.sunDir[2] * 820, 24, [0.92, 0.95, 1.0], 0.2);
  }
  for (let i = 0; i < 16; i++) {
    const cx = ((i * 173 + t * (2.2 + (i % 4))) % 900) - 450;
    const cz = ((i * 271) % 800) - 400;
    const cy = 118 + (i % 5) * 14;
    const col = mixColor([1, 1, 1], [0.45, 0.48, 0.58], scene.env.cloudDark);
    m.box(cx, cy, cz, 46 + (i % 4) * 16, 5, 22 + (i % 3) * 8, col, 0, 0.55);
    m.box(cx + 18, cy + 3.5, cz + 4, 30, 5, 18, col, 0, 0.55);
    m.box(cx - 20, cy + 2.5, cz - 3, 26, 4.5, 16, shade(col, 0.94), 0, 0.55);
  }
  // Windmill blades turn above the eastern hills.
  {
    const wx = 95, wz = -95, wy = terrainHeight(wx, wz) + 14.5;
    for (let i = 0; i < 4; i++) {
      const a = t * 0.7 + i * Math.PI / 2;
      const tipX = wx + Math.cos(a) * 10.5, tipY = wy + Math.sin(a) * 10.5;
      m.box((wx + tipX) / 2, (wy + tipY) / 2, wz + 5.6, 1.7, 10.5, 0.25,
        [0.94, 0.90, 0.80], 0);
      // Rotate blade visually by offsetting a second segment.
      m.box(wx + Math.cos(a) * 7.5, wy + Math.sin(a) * 7.5, wz + 5.6, 2.6, 4.6, 0.25,
        [0.90, 0.85, 0.74], 0);
    }
    m.crystal(wx, wy, wz + 5.8, 0.9, [0.5, 0.36, 0.22], 0);
  }
  for (const b of BEACONS) {
    // Reuse the tower builder through a throwaway renderer-free path.
    drawBeacon(m, b, scene.litBeacons.has(b.id), t);
  }
  for (const crystal of scene.crystals) {
    if (crystal.taken) continue;
    const y = terrainHeight(crystal.x, crystal.z);
    m.crystal(crystal.x, y + 2.6 + Math.sin(t * 2.4 + crystal.x) * 0.35, crystal.z, 0.95, [1.0, 0.55, 0.16], t * 1.6);
    m.disc(crystal.x, y + 0.2, crystal.z, 3.4, [0.9, 0.6, 0.28], 0.4);
  }
  for (const shard of scene.shards) {
    if (shard.taken) continue;
    const y = Math.max(terrainHeight(shard.x, shard.z), WATER_Y);
    m.crystal(shard.x, y + 1.9 + Math.sin(t * 3 + shard.z) * 0.3, shard.z, 0.55, [0.62, 0.85, 1.0], t * 2.2);
  }
  drawHorse(m, scene.horse, t);
  drawBoat(m, scene.boat, t);
  for (const npc of scene.npcs) {
    drawPerson(m, npc, { marker: npc.hasQuest, time: t });
  }
  for (const wisp of scene.wisps) {
    const pulse = 1 + Math.sin(t * 7 + wisp.seed) * 0.18;
    m.crystal(wisp.x, wisp.y, wisp.z, 0.85 * pulse, [0.55, 0.35, 0.95], t * 3 + wisp.seed);
    m.crystal(wisp.x, wisp.y + 0.2, wisp.z, 0.42 * pulse, [0.85, 0.7, 1.0], -t * 4);
  }
  const player = scene.player;
  if (scene.mount === 'horse') {
    drawPerson(m, { ...player, y: player.y + 3.55, moving: false }, { staff: true, swinging: scene.swinging, time: t });
  } else if (scene.mount === 'boat') {
    drawPerson(m, { ...player, y: player.y + 1.35, moving: false }, { staff: true, swinging: scene.swinging, time: t });
  } else {
    drawPerson(m, player, { staff: true, swinging: scene.swinging, time: t });
  }
  // Objective light pillar so the current task always pulls you forward.
  if (scene.objective) {
    const o = scene.objective;
    const y = terrainHeight(o.x, o.z);
    for (let i = 0; i < 7; i++) {
      const yy = y + 4 + i * 5.2 + Math.sin(t * 2.6 - i) * 0.8;
      m.crystal(o.x, yy, o.z, 0.52 - i * 0.04, [1.0, 0.84, 0.30], t * 2 + i);
    }
    m.disc(o.x, y + 0.3, o.z, 5.5 + Math.sin(t * 3) * 0.7, [0.95, 0.78, 0.35], 0.5);
  }
  // Rain streaks around the camera when the weather turns.
  if (scene.env.rain > 0.02) {
    const rand = seededRandom(Math.floor(t * 14));
    for (let i = 0; i < 260 * scene.env.rain; i++) {
      const x = cam[0] + (rand() * 2 - 1) * 55;
      const z = cam[2] + (rand() * 2 - 1) * 55;
      const y = cam[1] + rand() * 34 - 6;
      m.box(x, y, z, 0.035, 1.15, 0.035, [0.55, 0.68, 0.88], 0, 0.12);
    }
  }
  // Fireflies over the meadows at dusk.
  if (scene.env.night > 0.15 && scene.env.rain < 0.4) {
    const rand = seededRandom(99);
    for (let i = 0; i < 70; i++) {
      const x = player.x + (rand() * 2 - 1) * 90;
      const z = player.z + (rand() * 2 - 1) * 90;
      const y = terrainHeight(x, z) + 1.6 + Math.sin(t * 2 + i * 2.7) * 0.8;
      if (Math.sin(t * 1.7 + i * 4.1) > 0.1) m.crystal(x, y, z, 0.16, [0.85, 1.0, 0.45], i);
    }
  }
}

function drawBeacon(m, b, lit, time) {
  const y = terrainHeight(b.x, b.z);
  m.cylinder(b.x, y, b.z, 5.2, 3, [0.58, 0.56, 0.58], 10);
  m.cylinder(b.x, y + 2.6, b.z, 3.4, 15, [0.72, 0.68, 0.64], 10, 0, 2.5);
  m.cylinder(b.x, y + 17.4, b.z, 4.1, 1.4, [0.5, 0.48, 0.5], 10);
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2 + 0.4;
    m.box(b.x + Math.cos(a) * 3.6, y + 20.4, b.z + Math.sin(a) * 3.6, 0.8, 5.2, 0.8, [0.45, 0.42, 0.46]);
  }
  m.cone(b.x, y + 22.6, b.z, 4.6, 3.4, [0.35, 0.32, 0.48], 8);
  if (lit) {
    const flicker = 0.9 + 0.18 * Math.sin(time * 9 + b.x);
    m.crystal(b.x, y + 20.6, b.z, 1.8 * flicker, [1.0, 0.62, 0.18], time * 0.8);
    m.disc(b.x, y + 0.25, b.z, 18, [0.85, 0.62, 0.30], 0.38);
    for (let i = 0; i < 5; i++) {
      m.crystal(b.x, y + 24 + i * 6 + Math.sin(time * 2 - i) * 1.2, b.z,
        0.7 - i * 0.09, [1.0, 0.72, 0.30], time + i);
    }
  } else {
    m.crystal(b.x, y + 20.6, b.z, 1.4, [0.45, 0.55, 0.70], time * 0.3);
  }
}

export { clamp, lerp };
