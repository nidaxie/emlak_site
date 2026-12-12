// Isometric exterior scenes: apartment blocks, houses, villas, office towers
// and housing project renders.
import {
  Scene, bush, circle, clouds, cypress, ellipse, f, hills, line, linear, olive, palm, poly, rect,
  rng, shade, sky, skyline, text, tree, vignette, watermark,
} from './common.mjs';

const C30 = Math.cos(Math.PI / 6);

export function isoWorld(k, ox, oy) {
  const P = (x, y, z = 0) => [ox + (x - y) * C30 * k, oy + (x + y) * 0.5 * k - z * k];
  const quadY = (x0, x1, z0, z1, y) => [P(x0, y, z0), P(x1, y, z0), P(x1, y, z1), P(x0, y, z1)];
  const quadX = (y0, y1, z0, z1, x) => [P(x, y0, z0), P(x, y1, z0), P(x, y1, z1), P(x, y0, z1)];
  const quadZ = (x0, y0, x1, y1, z) => [P(x0, y0, z), P(x1, y0, z), P(x1, y1, z), P(x0, y1, z)];
  const box = (x, y, z, w, d, h, { top, fx, fy, stroke = '' }) =>
    poly(quadZ(x, y, x + w, y + d, z + h), top, stroke) +
    poly(quadY(x, x + w, z, z + h, y + d), fy, stroke) +
    poly(quadX(y, y + d, z, z + h, x + w), fx, stroke);
  return { k, P, quadY, quadX, quadZ, box };
}


// Picks scale and origin so the given volume fills the target rectangle.
export function fitWorld(b, target = [70, 150, 1530, 1010]) {
  const corners = [];
  for (const x of [b.x0, b.x1]) for (const y of [b.y0, b.y1]) for (const z of [0, b.z ?? 0]) corners.push([(x - y) * C30, (x + y) * 0.5 - z]);
  const minX = Math.min(...corners.map((c) => c[0]));
  const maxX = Math.max(...corners.map((c) => c[0]));
  const minY = Math.min(...corners.map((c) => c[1]));
  const maxY = Math.max(...corners.map((c) => c[1]));
  const [l, t, rr, bb] = target;
  const k = Math.min((rr - l) / (maxX - minX), (bb - t) / (maxY - minY));
  const ox = l + ((rr - l) - (maxX - minX) * k) / 2 - minX * k;
  const oy = t + ((bb - t) - (maxY - minY) * k) / 2 - minY * k;
  const W = isoWorld(k, ox, oy);
  // horizon: just above the far ground corner, kept in a sensible band
  W.horizon = Math.max(230, Math.min(470, W.P(b.x0, b.y0, 0)[1] - 30));
  return W;
}

const PALETTES = {
  warm: { wall: '#efe4d2', accent: '#c9825b', glass: '#55728f', roof: '#9b5a43' },
  sand: { wall: '#eadcc0', accent: '#8f7b5a', glass: '#4f6b85', roof: '#8a5a44' },
  cool: { wall: '#e3e8ee', accent: '#6f8fae', glass: '#3f5f80', roof: '#6b7a8c' },
  stone: { wall: '#dedad3', accent: '#7c7f86', glass: '#4b6378', roof: '#707070' },
  brick: { wall: '#c98f6f', accent: '#efe3d3', glass: '#4a5f73', roof: '#7d4632' },
  earth: { wall: '#eee2cc', accent: '#a5704a', glass: '#4e6880', roof: '#8c4f37' },
  green: { wall: '#eef0e8', accent: '#6f9b74', glass: '#4b6d74', roof: '#5f7f63' },
  aegean: { wall: '#f6f3ec', accent: '#3f7fa8', glass: '#46708c', roof: '#b9764f' },
  med: { wall: '#f4eee2', accent: '#c4a27a', glass: '#3f6f8a', roof: '#a86d4b' },
  white: { wall: '#f5f4f0', accent: '#8b8f94', glass: '#3e5a72', roof: '#5f6368' },
  glass: { wall: '#9fb6c8', accent: '#d9e3ea', glass: '#5f86a6', roof: '#8a99a6' },
  blue: { wall: '#7f9fbc', accent: '#e5edf3', glass: '#3d6b93', roof: '#7a8a99' },
};
export const palette = (name) => PALETTES[name] ?? PALETTES.warm;

// A mid/high-rise block. Visible faces: +x (fx, lit) and +y (fy, shade).
export function isoBlock(W, r, { x, y, w, d, floors, fh = 3, pal, lit = 0, balconies = true, roofUnits = true, ground = true }) {
  const { P, quadX, quadY, quadZ } = W;
  const h = floors * fh;
  const wall = pal.wall;
  const fx = shade(wall, 0.06);
  const fy = shade(wall, -0.16);
  let s = '';
  // contact shadow
  s += poly([P(x + w, y, 0), P(x + w + h * 0.35, y + h * 0.15, 0), P(x + w + h * 0.35, y + d + h * 0.15, 0), P(x + w, y + d, 0)], '#000', 'opacity="0.10"');
  s += poly(quadZ(x, y, x + w, y + d, h), shade(wall, 0.12));
  s += poly(quadY(x, x + w, 0, h, y + d), fy);
  s += poly(quadX(y, y + d, 0, h, x + w), fx);
  // floor bands
  for (let i = 1; i < floors; i++) {
    s += poly(quadY(x, x + w, i * fh - 0.12, i * fh + 0.12, y + d), shade(fy, -0.05));
    s += poly(quadX(y, y + d, i * fh - 0.12, i * fh + 0.12, x + w), shade(fx, -0.05));
  }
  const glass = (lighted) => (lighted ? r.pick(['#ffd27a', '#ffc861', '#ffe1a0']) : r.pick([pal.glass, shade(pal.glass, 0.12), shade(pal.glass, -0.08)]));
  const colsY = Math.max(2, Math.round(w / 3.2));
  const colsX = Math.max(2, Math.round(d / 3.2));
  for (let i = ground ? 1 : 0; i < floors; i++) {
    const z0 = i * fh + 0.85;
    const z1 = i * fh + fh - 0.45;
    for (let c = 0; c < colsY; c++) {
      const cw = w / colsY;
      const x0 = x + c * cw + cw * 0.22;
      const x1 = x + (c + 1) * cw - cw * 0.22;
      const on = lit > 0 && r.chance(lit);
      s += poly(quadY(x0, x1, z0, z1, y + d + 0.01), glass(on));
      if (!on) s += poly(quadY(x0, x0 + (x1 - x0) * 0.35, z0 + (z1 - z0) * 0.55, z1, y + d + 0.02), '#ffffff', 'opacity="0.18"');
      if (balconies && c % 2 === 1 && i > 0) {
        s += poly(quadZ(x0 - 0.3, y + d, x1 + 0.3, y + d + 1.2, i * fh + 0.1), shade(wall, 0.02));
        s += poly(quadY(x0 - 0.3, x1 + 0.3, i * fh - 0.15, i * fh + 0.1, y + d + 1.2), shade(fy, -0.12));
        s += poly(quadY(x0 - 0.3, x1 + 0.3, i * fh + 0.1, i * fh + 1.1, y + d + 1.2), '#cfe3ee', 'opacity="0.55"');
        s += poly(quadX(y + d, y + d + 1.2, i * fh + 0.1, i * fh + 1.1, x1 + 0.3), '#cfe3ee', 'opacity="0.45"');
      }
    }
    for (let c = 0; c < colsX; c++) {
      const cd = d / colsX;
      const y0 = y + c * cd + cd * 0.24;
      const y1 = y + (c + 1) * cd - cd * 0.24;
      const on = lit > 0 && r.chance(lit);
      s += poly(quadX(y0, y1, z0, z1, x + w + 0.01), glass(on));
      if (!on) s += poly(quadX(y0, y0 + (y1 - y0) * 0.35, z0 + (z1 - z0) * 0.55, z1, x + w + 0.02), '#ffffff', 'opacity="0.22"');
    }
  }
  if (ground) {
    // ground floor: entrance and darker plinth
    s += poly(quadY(x, x + w, 0, fh, y + d + 0.01), shade(pal.accent, -0.05), 'opacity="0.85"');
    s += poly(quadX(y, y + d, 0, fh, x + w + 0.01), shade(pal.accent, 0.05), 'opacity="0.85"');
    const ex = x + w * 0.42;
    s += poly(quadY(ex, ex + 3, 0, 2.6, y + d + 0.02), lit ? '#ffe2a6' : '#2d3b48');
    s += poly(quadZ(ex - 0.6, y + d, ex + 3.6, y + d + 1.6, 2.9), shade(pal.accent, -0.3));
    for (let c = 0; c < colsX; c++) {
      const cd = d / colsX;
      s += poly(quadX(y + c * cd + cd * 0.15, y + (c + 1) * cd - cd * 0.15, 0.6, fh - 0.4, x + w + 0.02), lit ? '#ffd890' : shade(pal.glass, 0.1));
    }
  }
  // parapet + roof units
  s += poly(quadY(x, x + w, h, h + 0.8, y + d), shade(fy, -0.08));
  s += poly(quadX(y, y + d, h, h + 0.8, x + w), shade(fx, -0.08));
  if (roofUnits) {
    const rx = x + w * 0.3;
    const ry = y + d * 0.3;
    s += W.box(rx, ry, h, 4, 3, 2.4, { top: '#d9d9d6', fx: '#c4c4c0', fy: '#a9a9a5' });
  }
  return s;
}

// Detached house with gable roof (ridge along x).
export function isoHouse(W, r, { x, y, w, d, floors = 1, pal, chimney = true }) {
  const { P, quadX, quadY, box } = W;
  const fh = 3;
  const h = floors * fh;
  const rh = d * 0.38;
  const wall = pal.wall;
  const fy = shade(wall, -0.14);
  const fx = shade(wall, 0.06);
  let s = '';
  s += poly([P(x + w, y, 0), P(x + w + 4, y + 2, 0), P(x + w + 4, y + d + 2, 0), P(x + w, y + d, 0)], '#000', 'opacity="0.12"');
  s += poly(quadY(x, x + w, 0, h, y + d), fy) + poly(quadX(y, y + d, 0, h, x + w), fx);
  // roof: back plane, gable, front plane
  const ov = 0.6;
  s += poly([P(x - ov, y - ov, h - 0.25), P(x + w + ov, y - ov, h - 0.25), P(x + w + ov, y + d / 2, h + rh), P(x - ov, y + d / 2, h + rh)], shade(pal.roof, -0.18));
  s += poly([P(x + w, y, h), P(x + w, y + d, h), P(x + w, y + d / 2, h + rh)], fx);
  s += poly([P(x - ov, y + d / 2, h + rh), P(x + w + ov, y + d / 2, h + rh), P(x + w + ov, y + d + ov, h - 0.25), P(x - ov, y + d + ov, h - 0.25)], pal.roof);
  for (let i = 1; i < 7; i++) {
    const t = i / 7;
    s += line(...P(x - ov + 0, y + d / 2 + (d / 2 + ov) * t, h + rh - (rh + 0.25) * t), ...P(x + w + ov, y + d / 2 + (d / 2 + ov) * t, h + rh - (rh + 0.25) * t), shade(pal.roof, -0.12), 1.4);
  }
  if (chimney) s += box(x + w * 0.25, y + d * 0.3, h + rh * 0.2, 0.9, 0.9, rh * 0.9, { top: '#6d6d6d', fx: shade(wall, -0.05), fy: shade(wall, -0.25) });
  // windows / door
  for (let i = 0; i < floors; i++) {
    const z0 = i * fh + 0.9;
    const z1 = i * fh + 2.3;
    const cols = Math.max(2, Math.round(w / 3));
    for (let c = 0; c < cols; c++) {
      const cw = w / cols;
      const x0 = x + c * cw + cw * 0.28;
      const x1 = x + (c + 1) * cw - cw * 0.28;
      if (i === 0 && c === Math.floor(cols / 2)) {
        s += poly(quadY(x0, x1, 0, 2.3, y + d + 0.02), shade(pal.accent, -0.35));
        s += poly(quadY(x0 - 0.3, x1 + 0.3, 2.3, 2.5, y + d + 0.4), shade(pal.accent, -0.2));
        continue;
      }
      s += poly(quadY(x0 - 0.12, x1 + 0.12, z0 - 0.12, z1 + 0.12, y + d + 0.01), '#ffffff');
      s += poly(quadY(x0, x1, z0, z1, y + d + 0.02), pal.glass);
      s += poly(quadY(x0, x0 + (x1 - x0) * 0.4, (z0 + z1) / 2, z1, y + d + 0.03), '#fff', 'opacity="0.2"');
      s += poly(quadY(x0 - 0.35, x0 - 0.12, z0, z1, y + d + 0.02), pal.accent);
      s += poly(quadY(x1 + 0.12, x1 + 0.35, z0, z1, y + d + 0.02), pal.accent);
    }
    const colsX = Math.max(1, Math.round(d / 3.5));
    for (let c = 0; c < colsX; c++) {
      const cd = d / colsX;
      s += poly(quadX(y + c * cd + cd * 0.3, y + (c + 1) * cd - cd * 0.3, z0, z1, x + w + 0.02), pal.glass);
    }
  }
  return s;
}

// Modern villa: two offset flat-roof volumes, large glazing.
export function isoVilla(W, r, { x, y, pal, lit = 0 }) {
  const { quadY, quadX, box } = W;
  const wall = pal.wall;
  const fy = shade(wall, -0.12);
  const fx = shade(wall, 0.05);
  let s = '';
  // ground volume
  s += box(x, y, 0, 16, 10, 3.4, { top: shade(wall, 0.1), fx, fy });
  s += poly(quadY(x + 1.2, x + 12.5, 0.3, 3.0, y + 10.02), lit ? '#ffd890' : pal.glass);
  for (let i = 1; i < 5; i++) s += poly(quadY(x + 1.2 + i * 2.26, x + 1.32 + i * 2.26, 0.3, 3.0, y + 10.03), shade(wall, -0.3));
  s += poly(quadY(x + 1.2, x + 5, 1.6, 3.0, y + 10.04), '#fff', 'opacity="0.18"');
  s += poly(quadX(y + 1.5, y + 7, 0.6, 2.8, x + 16.02), pal.glass);
  // stone wall element
  s += box(x + 13, y + 8.4, 0, 3.6, 1.8, 3.8, { top: shade(pal.accent, 0.1), fx: pal.accent, fy: shade(pal.accent, -0.15) });
  s += box(x - 0.3, y - 0.2, 3.4, 16.6, 10.6, 0.3, { top: shade(wall, 0.15), fx: shade(wall, -0.05), fy: shade(wall, -0.25) });
  // upper volume, cantilevered
  s += box(x - 1.5, y + 1, 3.4, 12, 8.6, 3.2, { top: shade(wall, 0.12), fx, fy });
  s += poly(quadY(x - 0.6, x + 9.8, 3.8, 6.2, y + 9.62), lit ? '#ffcf7a' : pal.glass);
  s += poly(quadY(x - 0.6, x + 3.6, 5.0, 6.2, y + 9.64), '#fff', 'opacity="0.18"');
  s += poly(quadX(y + 2, y + 8, 4, 6.1, x + 10.52), pal.glass);
  // roof slab lines
  s += box(x - 1.8, y + 0.8, 6.6, 12.6, 9.1, 0.35, { top: shade(wall, 0.15), fx: shade(wall, -0.05), fy: shade(wall, -0.25) });
  void r;
  return s;
}

function grassGround(scene, horizon, color) {
  const g = scene.grad(linear([[0, shade(color, -0.08)], [1, shade(color, 0.06)]]));
  scene.add(rect(0, horizon - 2, scene.width, scene.height - horizon + 2, g));
}

function isoRoad(W, x0, y0, x1, y1, color = '#6d7278') {
  return poly(W.quadZ(x0, y0, x1, y1, 0), color);
}

function isoTree(W, x, y, size, kind = 'round', color) {
  const [sx, sy] = W.P(x, y, 0);
  const px = size * W.k;
  if (kind === 'cypress') return cypress(sx, sy, px * 0.9, color ?? '#2f5d3a');
  if (kind === 'palm') return palm(sx, sy, px * 0.9);
  if (kind === 'olive') return olive(sx, sy, px * 0.9);
  return tree(sx, sy, px, { color: color ?? '#5c9150' });
}

function isoCar(W, x, y, color) {
  return (
    W.box(x, y, 0.25, 4.2, 1.8, 0.75, { top: shade(color, 0.15), fx: color, fy: shade(color, -0.2) }) +
    W.box(x + 1, y + 0.15, 1.0, 2.2, 1.5, 0.55, { top: '#9cb3c4', fx: '#7d98ab', fy: '#5f788a' })
  );
}

function draw(scene, items) {
  items.sort((a, b) => a.depth - b.depth);
  scene.add(...items.map((item) => item.svg));
}

// ------------------------------------------------------------------ scenes

function backdrop(s, r, W, { mood, lit, far = 'hills', ground = '#8fb273' }) {
  const horizon = W.horizon;
  sky(s, lit ? 'dusk' : mood, horizon);
  if (!lit) clouds(s, r, 4, 30, Math.max(120, horizon - 120));
  if (far === 'city') skyline(s, r, horizon + 8, lit ? '#39425f' : '#b4c1cd', { maxH: 130 });
  else if (far === 'mix') {
    hills(s, r, horizon + 4, lit ? ['#3a4360'] : ['#b2c0a8'], 45);
    skyline(s, r, horizon + 10, lit ? '#39425f' : '#bdc8d2', { maxH: 90 });
  } else hills(s, r, horizon + 10, lit ? ['#3a4360', '#2e3650'] : ['#aebd9f', '#93ab88'], 55);
  grassGround(s, horizon, lit ? '#4a6650' : ground);
}

function streetStrip(W, x0, x1, y, { width = 7, walk = 2.4, markings = true } = {}) {
  let s = isoRoad(W, x0, y, x1, y + walk, '#d3cdc2') + isoRoad(W, x0, y + walk, x1, y + walk + width, '#6b7077') + isoRoad(W, x0, y + walk + width, x1, y + walk * 2 + width, '#d3cdc2');
  if (markings) for (let i = x0; i < x1; i += 6) s += poly(W.quadZ(i, y + walk + width / 2 - 0.15, i + 3, y + walk + width / 2 + 0.15, 0.01), '#f4f4f4');
  return s;
}

export function aptExterior(seed, variant = 'warm', { lit = 0 } = {}) {
  const r = rng(seed);
  const s = new Scene(1600, 1067);
  const floors = r.int(6, 8);
  const W = fitWorld({ x0: -26, y0: -18, x1: 46, y1: 30, z: floors * 3 + 2 }, [40, 120, 1560, 1040]);
  backdrop(s, r, W, { mood: r.pick(['day', 'clear', 'golden']), lit, far: 'city', ground: '#94b37d' });
  const pal = palette(variant);
  const items = [];
  items.push({ depth: -1000, svg: poly(W.quadZ(-26, -18, 46, 17, 0.005), '#8fb078') + streetStrip(W, -80, 100, 18) });
  items.push({ depth: -1000, svg: poly(W.quadZ(-3, -3, 31, 16, 0.01), '#86ab6c') + poly(W.quadZ(9, 12, 12, 18, 0.015), '#ddd5c6') });
  items.push({ depth: 20, svg: isoBlock(W, r, { x: 0, y: 0, w: 26, d: 12, floors, pal, lit }) });
  items.push({ depth: -10, svg: isoBlock(W, r, { x: -24, y: -14, w: 18, d: 12, floors: floors - 1, pal: palette(r.pick(['cool', 'stone', 'sand'])), lit }) });
  items.push({ depth: 30, svg: isoBlock(W, r, { x: 34, y: -16, w: 14, d: 12, floors: floors + 1, pal: palette(r.pick(['stone', 'cool'])), lit }) });
  for (let i = 0; i < 8; i++) {
    const tx = -4 + i * 5 + r.range(-0.8, 0.8);
    if (tx > 7 && tx < 14) continue;
    items.push({ depth: tx + 16, svg: isoTree(W, tx, 16, r.range(3.2, 4.2)) });
  }
  for (let i = 0; i < 4; i++) items.push({ depth: 30 + i, svg: isoTree(W, 29.5, 1 + i * 4, r.range(3, 3.8), 'cypress') });
  for (const [cx, cy, col] of [[-6, 21.3, '#b03a2e'], [16, 21.4, '#ecf0f1'], [30, 24.4, '#2c3e50'], [2, 24.5, '#7f8c8d']]) items.push({ depth: cx + cy + 5, svg: isoCar(W, cx, cy, col) });
  draw(s, items);
  vignette(s, 0.22);
  watermark(s);
  return s.svg();
}

export function lowriseExterior(seed, variant = 'earth', { lit = 0 } = {}) {
  const r = rng(seed);
  const s = new Scene(1600, 1067);
  const W = fitWorld({ x0: -8, y0: -26, x1: 48, y1: 26, z: 14 }, [60, 150, 1540, 1030]);
  backdrop(s, r, W, { mood: 'golden', lit, ground: '#8fb173' });
  const pal = palette(variant);
  const items = [];
  items.push({ depth: -1000, svg: poly(W.quadZ(-10, -30, 52, 22, 0.005), '#84ad68') + isoRoad(W, -40, 22, 90, 25, '#d8cfbf') + isoRoad(W, 18, -40, 21, 22, '#d8cfbf') + streetStrip(W, -60, 110, 25, { markings: true }) });
  items.push({ depth: 8, svg: isoBlock(W, r, { x: -4, y: 4, w: 18, d: 12, floors: 4, pal, lit, roofUnits: false }) });
  items.push({ depth: 30, svg: isoBlock(W, r, { x: 26, y: 4, w: 18, d: 12, floors: 4, pal, lit, roofUnits: false }) });
  items.push({ depth: -20, svg: isoBlock(W, r, { x: -4, y: -24, w: 18, d: 12, floors: 4, pal, lit, roofUnits: false }) });
  items.push({ depth: 2, svg: isoBlock(W, r, { x: 26, y: -24, w: 18, d: 12, floors: 4, pal, lit, roofUnits: false }) });
  for (let i = 0; i < 9; i++) items.push({ depth: i * 6 + 18, svg: isoTree(W, -6 + i * 6 + r.range(-0.6, 0.6), 19.5, r.range(3.2, 4.2)) });
  for (let i = 0; i < 5; i++) items.push({ depth: 14 + i * 6, svg: isoTree(W, 22.8, -20 + i * 7, r.range(3, 3.8), 'cypress') });
  draw(s, items);
  vignette(s, 0.22);
  watermark(s);
  return s.svg();
}

export function houseExterior(seed, variant = 'cream') {
  const r = rng(seed);
  const s = new Scene(1600, 1067);
  const W = fitWorld({ x0: -6, y0: -4, x1: 26, y1: 26, z: 10 }, [90, 170, 1510, 1030]);
  backdrop(s, r, W, { mood: r.pick(['day', 'golden', 'clear']), ground: '#87ae69' });
  const pals = {
    cream: { wall: '#f1e6cf', accent: '#7b5b3d', glass: '#4f6a82', roof: '#a3523a' },
    terracotta: { wall: '#e6c3a2', accent: '#6b4a32', glass: '#4b6378', roof: '#8e4a33' },
    stone: { wall: '#d9d2c4', accent: '#5f5345', glass: '#465d72', roof: '#6d4b3d' },
  };
  const pal = pals[variant] ?? pals.cream;
  const items = [];
  items.push({ depth: -1000, svg: poly(W.quadZ(-6, -6, 26, 24, 0.01), '#7fa862') + poly(W.quadZ(6, 13, 8.5, 26, 0.02), '#d9cdb6') + poly(W.quadZ(16, 13, 22, 26, 0.02), '#cfc6b6') + isoRoad(W, -40, 26, 60, 32) });
  const floors = variant === 'terracotta' ? 1 : 2;
  items.push({ depth: 18, svg: isoHouse(W, r, { x: 0, y: 4, w: 14, d: 9, floors, pal }) });
  items.push({ depth: 22, svg: W.box(16, 6, 0, 6, 7, 2.8, { top: shade(pal.wall, 0.1), fx: shade(pal.wall, 0.04), fy: shade(pal.wall, -0.18) }) + poly(W.quadY(16.6, 21.4, 0, 2.3, 13.02), '#8d8f93') });
  let fence = '';
  for (let x = -6; x <= 26; x += 1.2) if (!(x > 5.5 && x < 9) && !(x > 15.5 && x < 22.5)) fence += poly(W.quadY(x, x + 0.25, 0, 1.2, 24.2), '#f3efe7');
  fence += poly(W.quadY(-6, 5.6, 0.9, 1.05, 24.21), '#e6dfd2') + poly(W.quadY(9, 15.6, 0.9, 1.05, 24.21), '#e6dfd2') + poly(W.quadY(22.5, 26, 0.9, 1.05, 24.21), '#e6dfd2');
  items.push({ depth: 60, svg: fence });
  for (const [tx, ty, size] of [[-3, 19, 3.2], [-4, 2, 4.2], [24, -2, 4.6], [12, 20, 2.4], [25, 18, 3]]) items.push({ depth: tx + ty, svg: isoTree(W, tx, ty, size, 'round', r.pick(['#5c9150', '#6d9c4f', '#4f8547'])) });
  for (let i = 0; i < 5; i++) {
    const [bx, by] = W.P(-1 + i * 1.3, 14.6, 0);
    items.push({ depth: 14 + i * 0.2, svg: bush(bx, by, W.k * 0.7, r.pick(['#5d9150', '#6aa05a', '#a7c46b'])) });
  }
  items.push({ depth: 40, svg: isoCar(W, 17, 17, r.pick(['#34495e', '#b03a2e', '#d0d3d4'])) });
  draw(s, items);
  vignette(s, 0.2);
  watermark(s);
  return s.svg();
}

export function villaExterior(seed, variant = 'white') {
  const r = rng(seed);
  const s = new Scene(1600, 1067);
  const W = fitWorld({ x0: -6, y0: -4, x1: 22, y1: 24, z: 7.5 }, [120, 200, 1480, 1030]);
  const mood = variant === 'med' ? 'clear' : variant === 'aegean' ? 'golden' : 'day';
  backdrop(s, r, W, { mood, ground: '#7fae62' });
  const pal = palette(variant === 'aegean' ? 'aegean' : variant === 'med' ? 'med' : 'white');
  const items = [];
  const water = s.grad(linear([[0, '#58c3dc'], [1, '#2b8fb8']], { x1: 0, y1: 0, x2: 1, y2: 1 }));
  let ripples = '';
  for (let i = 0; i < 5; i++) ripples += line(...W.P(2 + i * 2.2, 14 + (i % 3), 0.06), ...W.P(3.4 + i * 2.2, 14.6 + (i % 3), 0.06), '#e8fbff', 2, 'opacity="0.6"');
  items.push({ depth: -1000, svg: poly(W.quadZ(-8, -6, 26, 26, 0.01), '#79a95c') + poly(W.quadZ(-3, 10, 20, 21, 0.02), '#dccbab') + poly(W.quadZ(1, 12.5, 13, 18.5, 0.04), water) + poly(W.quadZ(1, 12.5, 13, 12.9, 0.05), '#ffffff', 'opacity="0.35"') + ripples });
  items.push({ depth: 10, svg: isoVilla(W, r, { x: 0, y: 0, pal }) });
  for (const [lx, ly] of [[15, 13], [15, 16]]) items.push({ depth: lx + ly, svg: W.box(lx, ly, 0.3, 2.2, 0.8, 0.2, { top: '#ffffff', fx: '#e8e8e8', fy: '#d0d0d0' }) });
  items.push({ depth: 40, svg: W.box(17.5, 14.2, 0, 0.2, 0.2, 2.4, { top: '#888', fx: '#999', fy: '#777' }) + poly([W.P(16, 12.7, 2.4), W.P(19, 12.7, 2.4), W.P(19, 15.7, 2.4), W.P(16, 15.7, 2.4)], '#f2efe8') });
  const kind = variant === 'med' ? 'palm' : variant === 'aegean' ? 'olive' : 'cypress';
  for (const [tx, ty, size] of [[-6, 3, 4.2], [-6, 9, 3.8], [19, -3, 4.4], [23, 6, 4], [-4, 22, 3.4], [22, 22, 3.6]]) items.push({ depth: tx + ty, svg: isoTree(W, tx, ty, size, kind) });
  draw(s, items);
  vignette(s, 0.2);
  watermark(s);
  return s.svg();
}

export function officeTower(seed, variant = 'glass') {
  const r = rng(seed);
  const s = new Scene(1600, 1067);
  const floors = variant === 'blue' ? 16 : 12;
  const W = fitWorld({ x0: -20, y0: -14, x1: 40, y1: 30, z: floors * 3.6 + 3 }, [80, 90, 1520, 1040]);
  backdrop(s, r, W, { mood: 'clear', far: 'city', ground: '#a7aba6' });
  const pal = palette(variant);
  const items = [];
  items.push({ depth: -1000, svg: poly(W.quadZ(-20, -14, 40, 19, 0.005), '#b8bab5') + streetStrip(W, -100, 120, 19) });
  items.push({ depth: 10, svg: curtainTower(W, r, { x: 0, y: 0, w: 22, d: 16, floors, pal }) });
  items.push({ depth: -20, svg: isoBlock(W, r, { x: -26, y: -16, w: 20, d: 14, floors: 8, pal: palette('stone') }) });
  items.push({ depth: 30, svg: isoBlock(W, r, { x: 30, y: -18, w: 16, d: 14, floors: 7, pal: palette('cool') }) });
  for (let i = 0; i < 9; i++) items.push({ depth: i * 5, svg: isoTree(W, -18 + i * 6, 17.6, 3.2) });
  for (const [cx, cy, col] of [[-10, 22.3, '#ecf0f1'], [18, 25.3, '#2c3e50'], [36, 22.4, '#c0392b']]) items.push({ depth: cx + cy + 5, svg: isoCar(W, cx, cy, col) });
  draw(s, items);
  vignette(s, 0.2);
  watermark(s);
  return s.svg();
}

function curtainTower(W, r, { x, y, w, d, floors, pal }) {
  const { quadX, quadY, box } = W;
  const fh = 3.6;
  const h = floors * fh;
  let s = box(x, y, 0, w, d, h, { top: '#c7d0d6', fx: shade(pal.glass, 0.18), fy: shade(pal.glass, -0.05) });
  for (let i = 0; i <= floors; i++) {
    s += poly(quadY(x, x + w, i * fh - 0.1, i * fh + 0.18, y + d + 0.01), pal.accent);
    s += poly(quadX(y, y + d, i * fh - 0.1, i * fh + 0.18, x + w + 0.01), pal.accent);
  }
  for (let c = 0; c <= 8; c++) {
    s += poly(quadY(x + (w / 8) * c - 0.08, x + (w / 8) * c + 0.08, 0, h, y + d + 0.02), shade(pal.accent, -0.1));
    s += poly(quadX(y + (d / 6) * c - 0.08, y + (d / 6) * c + 0.08, 0, h, x + w + 0.02), shade(pal.accent, -0.1));
  }
  // sky reflection streaks
  s += poly(quadX(y + d * 0.1, y + d * 0.45, h * 0.35, h * 0.95, x + w + 0.03), '#ffffff', 'opacity="0.18"');
  s += poly(quadY(x + w * 0.55, x + w * 0.8, h * 0.2, h * 0.7, y + d + 0.03), '#ffffff', 'opacity="0.10"');
  s += box(x + w * 0.35, y + d * 0.35, h, 6, 5, 3, { top: '#d5d9dc', fx: '#bfc5ca', fy: '#a3abb1' });
  s += poly(quadY(x + w * 0.35, x + w * 0.65, 0, 3.4, y + d + 0.04), '#2b3b4a');
  s += box(x + w * 0.3, y + d, 3.4, w * 0.4, 2.4, 0.4, { top: '#e7ecef', fx: '#cfd6db', fy: '#b0b9c0' });
  return s;
}

// ------------------------------------------------------------- projects

export function projectRender(seed, cfg, { lit = 0, mood, angle = 0 } = {}) {
  const r = rng(seed);
  const s = new Scene(1600, 1067);
  const pal = palette(cfg.palette);
  const treeKind = cfg.palette === 'med' ? 'palm' : cfg.palette === 'aegean' ? 'olive' : 'round';
  const items = [];

  if (cfg.variant === 'villas') {
    const spots = [];
    for (let gx = 0; gx < 3; gx++) for (let gy = 0; gy < 6; gy++) spots.push([gx * 25 + (gx > 0 ? 6 : 0), gy * 18]);
    const used = spots.slice(0, cfg.blocks);
    const W = fitWorld({ x0: -6, y0: -4, x1: 78, y1: 112, z: 7 }, [40, 150, 1560, 1040]);
    backdrop(s, r, W, { mood: lit ? 'dusk' : mood ?? 'clear', lit, ground: '#86b06a' });
    items.push({ depth: -1000, svg: poly(W.quadZ(-8, -6, 80, 114, 0.005), lit ? '#40604a' : '#7eab62') + isoRoad(W, 21.5, -6, 29.5, 114, '#d6cdbc') + streetStrip(W, -40, 140, 114) });
    used.forEach(([vx, vy]) => {
      const water = s.grad(linear([[0, '#5fc8e0'], [1, '#2b8fb8']]));
      items.push({ depth: vx + vy - 50, svg: poly(W.quadZ(vx - 2, vy + 10.5, vx + 18, vy + 16.5, 0.02), '#dccbab') + poly(W.quadZ(vx + 1.5, vy + 11.5, vx + 11, vy + 15.2, 0.03), water) });
      items.push({ depth: vx + vy, svg: isoVilla(W, r, { x: vx, y: vy, pal, lit }) });
      items.push({ depth: vx + vy + 16, svg: isoTree(W, vx + 17, vy + 15, 3.4, treeKind) });
      items.push({ depth: vx + vy - 8, svg: isoTree(W, vx - 3, vy + 2, 3, treeKind) });
    });
  } else {
    const n = cfg.blocks;
    const floors = cfg.floors;
    const size = cfg.variant === 'residence' ? [20, 18] : cfg.variant === 'lowrise' ? [18, 12] : [22, 13];
    const layout = {
      towers: n === 4 ? [[0, 0], [34, 0], [0, 32], [34, 32]] : [[0, 0], [36, 0], [18, 34]],
      lowrise: n === 6 ? [[0, 0], [26, 0], [52, 0], [0, 28], [26, 28], [52, 28]] : [[0, 0], [30, 0], [0, 30], [30, 30]],
      residence: [[0, 0], [36, 12]],
    }[cfg.variant];
    const maxX = Math.max(...layout.map((p) => p[0])) + size[0] + 10;
    const maxY = Math.max(...layout.map((p) => p[1])) + size[1] + 10;
    const fh = cfg.variant === 'residence' ? 3.2 : 3;
    const W = fitWorld({ x0: -10, y0: -10, x1: maxX, y1: maxY + 8, z: floors * fh + 3 }, [50, 110, 1550, 1045]);
    backdrop(s, r, W, { mood: lit ? 'dusk' : mood ?? r.pick(['golden', 'day', 'clear']), lit, far: cfg.variant === 'residence' ? 'city' : 'mix', ground: '#8db571' });
    const lawn = lit ? '#466a4d' : '#7fae63';
    let ground = poly(W.quadZ(-10, -10, maxX, maxY, 0.005), lawn) + streetStrip(W, -60, maxX + 60, maxY);
    // internal paths
    const midX = layout.length > 1 ? (layout[0][0] + size[0] + layout[1][0]) / 2 : maxX / 2;
    const midY = cfg.variant === 'residence' ? size[1] + 6 : (layout[0][1] + size[1] + (layout.find((p) => p[1] > 0)?.[1] ?? maxY)) / 2;
    ground += poly(W.quadZ(midX - 1.6, -10, midX + 1.6, maxY, 0.01), '#e5dccb') + poly(W.quadZ(-10, midY - 1.6, maxX, midY + 1.6, 0.01), '#e5dccb');
    items.push({ depth: -1000, svg: ground });
    if (cfg.variant === 'residence') {
      items.push({ depth: -500, svg: W.box(-6, -6, 0, 66, 46, 2.2, { top: '#d7d2c8', fx: '#c8c2b6', fy: '#ada699' }) });
      // landscaped courtyard on the podium (the pool is indoors)
      const lawnTop = lit ? '#4f7a55' : '#8cbf6e';
      items.push({ depth: -400, svg: poly(W.quadZ(2.5, 22.5, 25.5, 33.5, 2.21), '#efe8da') + poly(W.quadZ(4, 24, 24, 32, 2.25), lawnTop) + poly(W.quadZ(13, 24, 15, 32, 2.27), '#e5dccb') });
    }
    if (cfg.amenity === 'playground' || cfg.variant === 'towers') {
      const px = midX + 4;
      const py = midY + 4;
      items.push({ depth: px + py, svg: poly(W.quadZ(px, py, px + 9, py + 8, 0.02), '#e9a15b') + W.box(px + 2, py + 2, 0, 1.2, 1.2, 2.6, { top: '#f4d03f', fx: '#e74c3c', fy: '#c0392b' }) + W.box(px + 5, py + 4, 0, 2.6, 0.6, 1.2, { top: '#5dade2', fx: '#3498db', fy: '#2874a6' }) });
    }
    if (cfg.amenity === 'pool' && cfg.variant !== 'residence') {
      const water = s.grad(linear([[0, '#62cbe2'], [1, '#2f96bd']]));
      items.push({ depth: midX + midY - 40, svg: poly(W.quadZ(midX + 3, midY + 3, midX + 15, midY + 9, 0.02), '#efe6d4') + poly(W.quadZ(midX + 4, midY + 4, midX + 14, midY + 8, 0.03), water) });
    }
    for (const [bx, by] of layout) {
      items.push({ depth: bx + by + 10, svg: isoBlock(W, r, { x: bx, y: by, w: size[0], d: size[1], floors, pal, lit, roofUnits: cfg.variant !== 'lowrise', fh }) });
    }
    for (let i = 0; i < 40; i++) {
      const tx = r.range(-9, maxX - 1);
      const ty = r.range(-9, maxY - 1);
      const clash = layout.some(([bx, by]) => tx > bx - 2.5 && tx < bx + size[0] + 1 && ty > by - 2.5 && ty < by + size[1] + 1.5) || Math.abs(tx - midX) < 2.6 || Math.abs(ty - midY) < 2.6;
      if (!clash) items.push({ depth: tx + ty, svg: isoTree(W, tx, ty, r.range(2.6, 3.8), treeKind) });
    }
    for (let i = 0; i < 4; i++) items.push({ depth: 2000, svg: isoCar(W, -20 + i * 18 + r.range(0, 6), maxY + (i % 2 ? 6.2 : 3.2), r.pick(['#ecf0f1', '#2c3e50', '#b03a2e', '#7f8c8d'])) });
  }
  void angle;
  draw(s, items);
  if (lit) s.add(rect(0, 0, s.width, s.height, '#0b1430', 'opacity="0.10"'));
  vignette(s, 0.22);
  watermark(s, 'YUVA demo · temsili proje görseli');
  return s.svg();
}

// Top-down site plan.
export function sitePlan(seed, cfg, project) {
  const r = rng(seed);
  const s = new Scene(1600, 1067);
  s.add(rect(0, 0, 1600, 1067, '#f4f1ea'));
  const green = '#b9d6a3';
  s.add(rect(140, 120, 1320, 800, green, 'rx="18"'));
  s.add(rect(140, 120, 1320, 800, 'none', 'rx="18" stroke="#7a9a68" stroke-width="4" stroke-dasharray="14 10"'));
  s.add(rect(0, 930, 1600, 70, '#8a9096'), line(0, 965, 1600, 965, '#f5f5f5', 4, 'stroke-dasharray="30 24"'));
  s.add(rect(720, 120, 60, 810, '#e3dccd'), rect(140, 500, 1320, 50, '#e3dccd'));
  const n = cfg.variant === 'villas' ? Math.min(cfg.blocks, 18) : cfg.blocks;
  const blocks = [];
  if (cfg.variant === 'villas') {
    for (let i = 0; i < n; i++) {
      const col = i % 6;
      const row = Math.floor(i / 6);
      blocks.push([190 + col * 210 + (col >= 3 ? 40 : 0), 160 + row * 250 + (row >= 2 ? 30 : 0), 120, 90]);
    }
  } else {
    const spots = [[220, 170], [880, 170], [220, 600], [880, 600], [460, 170], [460, 600]];
    for (let i = 0; i < n; i++) blocks.push([...spots[i], cfg.variant === 'residence' ? 300 : 240, cfg.variant === 'lowrise' ? 140 : 170]);
  }
  blocks.forEach(([x, y, w, h], i) => {
    s.add(rect(x + 8, y + 10, w, h, '#000', 'opacity="0.12" rx="6"'));
    s.add(rect(x, y, w, h, '#fbfaf7', 'rx="6" stroke="#5b6470" stroke-width="3"'));
    if (cfg.variant === 'villas') s.add(rect(x + 18, y + h + 8, 70, 30, '#7fd0e6', 'rx="4"'));
    const label = cfg.variant === 'villas' ? `V${i + 1}` : `${String.fromCharCode(65 + i)} Blok`;
    s.add(text(x + w / 2, y + h / 2 + 8, label, { size: cfg.variant === 'villas' ? 24 : 30, fill: '#37414d', weight: 700, anchor: 'middle' }));
  });
  if (cfg.amenity === 'pool') s.add(rect(560, 360, 150, 80, '#7fd0e6', 'rx="10" stroke="#4aa7c2" stroke-width="3"'), text(635, 408, 'Havuz', { size: 18, fill: '#1f5f73', anchor: 'middle' }));
  if (cfg.amenity === 'playground' || cfg.variant === 'towers') s.add(rect(800, 360, 120, 110, '#f1c27d', 'rx="10"'), text(860, 420, 'Oyun alanı', { size: 17, fill: '#6b4a1e', anchor: 'middle' }));
  for (let i = 0; i < 70; i++) {
    const x = r.range(160, 1440);
    const y = r.range(140, 900);
    if (blocks.some(([bx, by, w, h]) => x > bx - 25 && x < bx + w + 25 && y > by - 25 && y < by + h + 25)) continue;
    if ((x > 700 && x < 800) || (y > 480 && y < 570)) continue;
    s.add(circle(x, y, r.range(12, 22), r.pick(['#7fae63', '#6c9c56', '#8dbb6e']), 'opacity="0.95"'));
  }
  s.add(rect(1180, 40, 380, 64, '#ffffff', 'rx="12" stroke="#d0cbbf"'));
  s.add(text(1200, 68, project.name, { size: 22, fill: '#1f2933', weight: 700 }));
  s.add(text(1200, 94, 'Vaziyet planı · temsili, ölçeksiz', { size: 16, fill: '#5d6b78', weight: 500 }));
  // north arrow
  s.add(`<g transform="translate(80,80)"><polygon points="0,-34 12,10 0,2 -12,10" fill="#37414d"/><text x="0" y="34" font-family="Segoe UI" font-size="20" font-weight="700" text-anchor="middle" fill="#37414d">K</text></g>`);
  watermark(s, 'YUVA demo · temsili vaziyet planı');
  void f; void ellipse;
  return s.svg();
}
