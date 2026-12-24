// geometry.js — a tiny low-poly mesh builder: boxes, cones, cylinders, prisms.
// Vertices carry position, normal, colour and an emissive flag packed in alpha.

export class MeshBuilder {
  constructor() { this.data = []; }
  get vertexCount() { return this.data.length / 10; }
  tri(a, b, c, color, emissive = 0) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len; ny /= len; nz /= len;
    for (const p of [a, b, c]) {
      this.data.push(p[0], p[1], p[2], nx, ny, nz, color[0], color[1], color[2], emissive);
    }
  }
  quad(a, b, c, d, color, emissive = 0) {
    this.tri(a, b, c, color, emissive);
    this.tri(a, c, d, color, emissive);
  }
  // Axis-aligned box centred at (x,y,z), optionally yaw-rotated.
  box(x, y, z, w, h, d, color, yaw = 0, emissive = 0) {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const corner = (lx, ly, lz) => [x + lx * c - lz * s, y + ly, z + lx * s + lz * c];
    const hw = w / 2, hh = h / 2, hd = d / 2;
    const p = [
      corner(-hw, -hh, -hd), corner(hw, -hh, -hd), corner(hw, -hh, hd), corner(-hw, -hh, hd),
      corner(-hw, hh, -hd), corner(hw, hh, -hd), corner(hw, hh, hd), corner(-hw, hh, hd),
    ];
    this.quad(p[4], p[5], p[6], p[7], color, emissive);            // top
    this.quad(p[1], p[0], p[3], p[2], shade(color, 0.55), emissive); // bottom
    this.quad(p[3], p[2], p[6], p[7], color, emissive);            // south
    this.quad(p[1], p[0], p[4], p[5], shade(color, 0.82), emissive); // north
    this.quad(p[2], p[1], p[5], p[6], shade(color, 0.9), emissive);  // east
    this.quad(p[0], p[3], p[7], p[4], shade(color, 0.72), emissive); // west
  }
  cone(x, y, z, radius, height, color, sides = 8, emissive = 0) {
    const apex = [x, y + height, z];
    for (let i = 0; i < sides; i++) {
      const a1 = (i / sides) * Math.PI * 2, a2 = ((i + 1) / sides) * Math.PI * 2;
      const p1 = [x + Math.cos(a1) * radius, y, z + Math.sin(a1) * radius];
      const p2 = [x + Math.cos(a2) * radius, y, z + Math.sin(a2) * radius];
      this.tri(p2, p1, apex, i % 2 ? shade(color, 0.88) : color, emissive);
    }
  }
  cylinder(x, y, z, radius, height, color, sides = 9, emissive = 0, topRadius = null) {
    const rt = topRadius === null ? radius : topRadius;
    for (let i = 0; i < sides; i++) {
      const a1 = (i / sides) * Math.PI * 2, a2 = ((i + 1) / sides) * Math.PI * 2;
      const b1 = [x + Math.cos(a1) * radius, y, z + Math.sin(a1) * radius];
      const b2 = [x + Math.cos(a2) * radius, y, z + Math.sin(a2) * radius];
      const t1 = [x + Math.cos(a1) * rt, y + height, z + Math.sin(a1) * rt];
      const t2 = [x + Math.cos(a2) * rt, y + height, z + Math.sin(a2) * rt];
      this.quad(b2, b1, t1, t2, i % 2 ? shade(color, 0.9) : color, emissive);
      this.tri([x, y + height, z], t2, t1, shade(color, 1.08), emissive);
    }
  }
  // Gabled roof prism: ridge along local X, yaw-rotated.
  roof(x, y, z, w, h, d, color, yaw = 0) {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const corner = (lx, ly, lz) => [x + lx * c - lz * s, y + ly, z + lx * s + lz * c];
    const hw = w / 2, hd = d / 2;
    const a = corner(-hw, 0, -hd), b = corner(hw, 0, -hd);
    const cc = corner(hw, 0, hd), d2 = corner(-hw, 0, hd);
    const r1 = corner(-hw, h, 0), r2 = corner(hw, h, 0);
    this.quad(d2, cc, r2, r1, color);
    this.quad(b, a, r1, r2, shade(color, 0.8));
    this.tri(a, d2, r1, shade(color, 0.9));
    this.tri(cc, b, r2, shade(color, 0.9));
  }
  // Flat disc used for soft blob shadows and beacon light pools.
  disc(x, y, z, radius, color, emissive = 0) {
    const sides = 14;
    for (let i = 0; i < sides; i++) {
      const a1 = (i / sides) * Math.PI * 2, a2 = ((i + 1) / sides) * Math.PI * 2;
      this.tri([x, y, z],
        [x + Math.cos(a2) * radius, y, z + Math.sin(a2) * radius],
        [x + Math.cos(a1) * radius, y, z + Math.sin(a1) * radius], color, emissive);
    }
  }
  // Floating octahedron crystal.
  crystal(x, y, z, size, color, spin = 0) {
    const top = [x, y + size * 1.5, z], bot = [x, y - size * 1.5, z];
    const ring = [];
    for (let i = 0; i < 4; i++) {
      const a = spin + i * Math.PI / 2;
      ring.push([x + Math.cos(a) * size, y, z + Math.sin(a) * size]);
    }
    for (let i = 0; i < 4; i++) {
      this.tri(ring[i], ring[(i + 1) % 4], top, color, 1);
      this.tri(ring[(i + 1) % 4], ring[i], bot, shade(color, 0.75), 1);
    }
  }
}

export function shade(color, f) {
  return [Math.min(1, color[0] * f), Math.min(1, color[1] * f), Math.min(1, color[2] * f)];
}
export function mixColor(a, b, t) {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}
