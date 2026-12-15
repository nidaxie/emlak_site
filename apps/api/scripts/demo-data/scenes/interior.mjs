// One-point perspective scenes: interiors, gardens, pools, land, streets.
// A tiny 3D projection (camera at the origin looking down +Z) keeps every
// object consistent with the room.
import {
  Scene, circle, clouds, cypress, ellipse, f, hills, line, linear, olive, palm, poly, radial, rect,
  rng, shade, sky, skyline, text, tree, vignette, watermark,
} from './common.mjs';

function camera({ vx = 800, vy = 480, focal = 367, eye = 1.6 } = {}) {
  const P = (x, y, z) => [vx + (x * focal) / z, vy + ((eye - y) * focal) / z];
  // Visible faces of an axis-aligned box, painter-ordered by the caller.
  const box = (x0, x1, y0, y1, z0, z1, c) => {
    let s = '';
    if (x1 < 0) s += poly([P(x1, y0, z0), P(x1, y0, z1), P(x1, y1, z1), P(x1, y1, z0)], c.side ?? shade(c.front, -0.12));
    if (x0 > 0) s += poly([P(x0, y0, z0), P(x0, y0, z1), P(x0, y1, z1), P(x0, y1, z0)], c.side ?? shade(c.front, -0.12));
    if (y1 < eye) s += poly([P(x0, y1, z0), P(x1, y1, z0), P(x1, y1, z1), P(x0, y1, z1)], c.top ?? shade(c.front, 0.1));
    if (y0 > eye) s += poly([P(x0, y0, z0), P(x1, y0, z0), P(x1, y0, z1), P(x0, y0, z1)], c.bottom ?? shade(c.front, -0.2));
    s += poly([P(x0, y0, z0), P(x1, y0, z0), P(x1, y1, z0), P(x0, y1, z0)], c.front);
    return s;
  };
  const floorQuad = (x0, x1, z0, z1, fill, y = 0, extra = '') => poly([P(x0, y, z0), P(x1, y, z0), P(x1, y, z1), P(x0, y, z1)], fill, extra);
  const wallX = (x, z0, z1, y0, y1, fill, extra = '') => poly([P(x, y0, z0), P(x, y0, z1), P(x, y1, z1), P(x, y1, z0)], fill, extra);
  const wallZ = (z, x0, x1, y0, y1, fill, extra = '') => poly([P(x0, y0, z), P(x1, y0, z), P(x1, y1, z), P(x0, y1, z)], fill, extra);
  return { P, box, floorQuad, wallX, wallZ, eye, focal };
}

const ROOM = { w: 3.5, h: 2.9, back: 2.6, front: 0.5 };

const INTERIOR = {
  cream: { wall: '#efe7da', floor: '#c49a6c', sofa: '#8a9a8c', accent: '#c9774f', rug: '#d9cbb3', wood: '#8c6239' },
  sage: { wall: '#e4e8de', floor: '#b88f63', sofa: '#6f8a73', accent: '#d8a657', rug: '#efe6d3', wood: '#7a5634' },
  walnut: { wall: '#ece4d8', floor: '#8f6a48', sofa: '#4f5d6b', accent: '#d9a15b', rug: '#c9b89c', wood: '#5e4029' },
  grey: { wall: '#e6e6e3', floor: '#b5a58f', sofa: '#7a7f86', accent: '#4f8aa0', rug: '#d4d6d8', wood: '#6b5a48' },
  white: { wall: '#f4f2ee', floor: '#d2b48c', sofa: '#c7b8a3', accent: '#5b8c7a', rug: '#e9e4da', wood: '#a07a52' },
  warm: { wall: '#f1e3cf', floor: '#a9784e', sofa: '#b0674d', accent: '#e2b25a', rug: '#e4d2b5', wood: '#6e4a2c' },
  luxe: { wall: '#e9e5df', floor: '#d9d4cc', sofa: '#e2ddd3', accent: '#b48a4a', rug: '#cfc6b8', wood: '#4a3b30' },
  light: { wall: '#f6f4ef', floor: '#e2d3bb', sofa: '#9fb4bf', accent: '#e07a5f', rug: '#f0e9dc', wood: '#b08b62' },
  mint: { wall: '#e6efe9', floor: '#c9a77d', sofa: '#7fa79a', accent: '#f0b45c', rug: '#eee7d6', wood: '#8a6440' },
  blue: { wall: '#e3e9ef', floor: '#bf9c76', sofa: '#5d7896', accent: '#e3b05c', rug: '#dfe5ea', wood: '#7a5a3c' },
  sand: { wall: '#efe6d6', floor: '#b8916a', sofa: '#a69378', accent: '#7d9a8c', rug: '#e7dcc8', wood: '#7c5a3b' },
  oak: { wall: '#f1ede6', floor: '#c7a57b', sofa: '#8d9aa6', accent: '#d27d55', rug: '#e6dfd2', wood: '#b48a5a' },
  green: { wall: '#eef0ea', floor: '#c19a6b', sofa: '#7f8f7a', accent: '#3f7d5c', rug: '#e5e2d6', wood: '#8b6a45' },
};
const ipal = (name) => INTERIOR[name] ?? INTERIOR.cream;

function roomShell(s, cam, pal, { windowSide = 'left', view = 'trees', r }) {
  const { P, wallX, wallZ } = cam;
  const { w, h, back, front } = ROOM;
  const floor = s.grad(linear([[0, shade(pal.floor, -0.12)], [1, shade(pal.floor, 0.05)]]));
  s.add(rect(0, 0, s.width, s.height, shade(pal.wall, -0.05)));
  s.add(poly([P(-w, h, front), P(w, h, front), P(w, h, back), P(-w, h, back)], shade(pal.wall, 0.06)));
  s.add(wallX(-w, front, back, 0, h, shade(pal.wall, -0.08)));
  s.add(wallX(w, front, back, 0, h, shade(pal.wall, -0.04)));
  s.add(wallZ(back, -w, w, 0, h, pal.wall));
  s.add(poly([P(-w, 0, front), P(w, 0, front), P(w, 0, back), P(-w, 0, back)], floor));
  // planks
  for (let x = -w; x <= w; x += 0.32) s.add(line(...P(x, 0, front), ...P(x, 0, back), shade(pal.floor, -0.18), 1.2, 'opacity="0.55"'));
  for (let z = front + 0.4; z < back; z += 0.45) {
    const off = (Math.round(z * 10) % 3) * 0.3 - 0.3;
    for (let x = -w + off; x < w; x += 1.2) s.add(line(...P(x, 0, z), ...P(x + 0.32, 0, z), shade(pal.floor, -0.2), 1, 'opacity="0.4"'));
  }
  // baseboards
  s.add(wallZ(back - 0.001, -w, w, 0, 0.08, '#ffffff', 'opacity="0.85"'));
  s.add(wallX(-w + 0.001, front, back, 0, 0.08, '#ffffff', 'opacity="0.8"'));
  s.add(wallX(w - 0.001, front, back, 0, 0.08, '#ffffff', 'opacity="0.8"'));
  // ceiling lights
  for (const [x, z] of [[-1.5, 1.4], [1.5, 1.4], [-1.5, 2.2], [1.5, 2.2]]) {
    const [cx, cy] = P(x, h, z);
    s.add(ellipse(cx, cy, 30 / z, 9 / z, '#fffbe8'));
  }
  if (windowSide === 'left') windowOnSide(s, cam, -w, 1.3, 2.35, 0.75, 2.45, view, r);
  if (windowSide === 'right') windowOnSide(s, cam, w, 1.3, 2.35, 0.75, 2.45, view, r);
  if (windowSide === 'back') windowOnBack(s, cam, back, -1.6, 1.6, 0.6, 2.5, view, r);
}

function viewFill(s, view) {
  if (view === 'city') return s.grad(linear([[0, '#9cc6ea'], [0.7, '#d7e9f6'], [1, '#c4cdd6']]));
  if (view === 'sea') return s.grad(linear([[0, '#8cc7f0'], [0.55, '#d8eefb'], [0.56, '#5aa7cf'], [1, '#2e7fae']]));
  return s.grad(linear([[0, '#9ccbee'], [0.6, '#dcefd8'], [1, '#7fae63']]));
}

function windowOnSide(s, cam, x, z0, z1, y0, y1, view, r) {
  const { wallX, P } = cam;
  s.add(wallX(x, z0 - 0.06, z1 + 0.06, y0 - 0.06, y1 + 0.06, '#ffffff'));
  s.add(wallX(x, z0, z1, y0, y1, viewFill(s, view)));
  if (view === 'trees') {
    for (let i = 0; i < 4; i++) {
      const z = z0 + ((z1 - z0) * (i + 0.5)) / 4;
      const [tx, ty] = P(x, y0 + 0.5 + (r ? r.range(0, 0.3) : 0), z);
      s.add(circle(tx, ty, 34 / z, '#6a9b58', 'opacity="0.9"'));
    }
  }
  const mid = (z0 + z1) / 2;
  s.add(line(...P(x, y0, mid), ...P(x, y1, mid), '#ffffff', 5));
  s.add(line(...P(x, (y0 + y1) / 2, z0), ...P(x, (y0 + y1) / 2, z1), '#ffffff', 3));
  // light patch on the floor
  s.add(poly([P(x * 0.98, 0, z0), P(x * 0.98, 0, z1), P(x * 0.4, 0, z1 + 0.25), P(x * 0.4, 0, z0 + 0.25)], '#fff6dd', 'opacity="0.22"'));
}

function windowOnBack(s, cam, z, x0, x1, y0, y1, view, r) {
  const { wallZ, P } = cam;
  s.add(wallZ(z, x0 - 0.06, x1 + 0.06, y0 - 0.06, y1 + 0.06, '#ffffff'));
  s.add(wallZ(z, x0, x1, y0, y1, viewFill(s, view)));
  const [ax, ay] = P(x0, y0, z);
  const [bx, by] = P(x1, y1, z);
  if (view === 'city') {
    let sx = ax;
    while (sx < bx) {
      const bw = (bx - ax) * (r ? r.range(0.05, 0.12) : 0.08);
      const bh = (ay - by) * (r ? r.range(0.15, 0.55) : 0.3);
      s.add(rect(sx, ay - bh, bw - 2, bh, '#9fb0c2', 'opacity="0.85"'));
      sx += bw;
    }
  } else if (view === 'trees') {
    for (let i = 0; i < 6; i++) s.add(circle(ax + ((bx - ax) * (i + 0.5)) / 6, ay - (ay - by) * 0.18, (bx - ax) / 9, i % 2 ? '#6a9b58' : '#7aa964'));
  }
  const cols = 4;
  for (let i = 1; i < cols; i++) s.add(line(...P(x0 + ((x1 - x0) * i) / cols, y0, z), ...P(x0 + ((x1 - x0) * i) / cols, y1, z), '#ffffff', 4));
}

function plant(cam, x, z, size = 1) {
  const { P, box } = cam;
  let s = box(x - 0.13 * size, x + 0.13 * size, 0, 0.3 * size, z - 0.13 * size, z + 0.13 * size, { front: '#cfc7b9', top: '#5b4636' });
  const [cx, cy] = P(x, 0.3 * size, z);
  const sc = cam.focal / z;
  for (const [dx, dy, rr, c] of [[0, -0.45, 0.32, '#4f7f4a'], [-0.22, -0.3, 0.24, '#5f9356'], [0.22, -0.32, 0.25, '#3f6f3e'], [0, -0.72, 0.22, '#6aa05f']]) {
    s += ellipse(cx + dx * sc * size, cy + dy * sc * size, rr * sc * size, rr * sc * 0.75 * size, c);
  }
  return s;
}

function art(cam, z, x0, x1, y0, y1, r, pal) {
  const { wallZ, P } = cam;
  let s = wallZ(z - 0.002, x0 - 0.04, x1 + 0.04, y0 - 0.04, y1 + 0.04, '#3b3b3b');
  s += wallZ(z - 0.003, x0, x1, y0, y1, '#f7f3ea');
  const [ax, ay] = P(x0, y1, z);
  const [bx, by] = P(x1, y0, z);
  const w = bx - ax;
  const h = by - ay;
  s += circle(ax + w * 0.38, ay + h * 0.45, Math.min(w, h) * 0.26, pal.accent, 'opacity="0.85"');
  s += rect(ax + w * 0.5, ay + h * 0.3, w * 0.32, h * 0.5, shade(pal.sofa, -0.1), 'opacity="0.8"');
  s += line(ax + w * 0.1, ay + h * 0.82, ax + w * 0.9, ay + h * 0.82, '#3b3b3b', 2);
  void r;
  return s;
}

function pendant(cam, x, y, z, color = '#2f2f2f') {
  const { P } = cam;
  const [tx, ty] = P(x, ROOM.h, z);
  const [bx, by] = P(x, y, z);
  const sc = cam.focal / z;
  return line(tx, ty, bx, by, '#444', 1.5) + poly([[bx - 0.16 * sc, by + 0.18 * sc], [bx + 0.16 * sc, by + 0.18 * sc], [bx + 0.06 * sc, by], [bx - 0.06 * sc, by]], color) + ellipse(bx, by + 0.18 * sc, 0.16 * sc, 0.03 * sc, '#ffe9b0');
}

// ------------------------------------------------------------- interiors

export function livingRoom(seed, variant = 'cream') {
  const r = rng(seed);
  const s = new Scene(1600, 1067);
  const cam = camera();
  const pal = ipal(variant);
  const side = r.pick(['left', 'back']);
  roomShell(s, cam, pal, { windowSide: side, view: r.pick(['trees', 'city']), r });
  const { box, floorQuad, P } = cam;
  if (side !== 'back') s.add(art(cam, ROOM.back, -0.9, 0.9, 1.45, 2.15, r, pal));
  s.add(floorQuad(-1.7, 1.7, 1.25, 2.45, pal.rug));
  s.add(floorQuad(-1.55, 1.55, 1.35, 2.35, 'none', 0.001, `stroke="${shade(pal.rug, -0.15)}" stroke-width="3"`));
  // sofa against back wall
  const sofa = pal.sofa;
  s.add(box(-1.6, 1.6, 0, 0.85, 2.38, 2.58, { front: shade(sofa, -0.05) }));
  s.add(box(-1.6, -1.35, 0, 0.62, 1.85, 2.58, { front: shade(sofa, -0.1) }));
  s.add(box(1.35, 1.6, 0, 0.62, 1.85, 2.58, { front: shade(sofa, -0.1) }));
  s.add(box(-1.35, 1.35, 0.08, 0.44, 1.9, 2.38, { front: sofa, top: shade(sofa, 0.12) }));
  for (const [x0, x1] of [[-1.3, -0.45], [-0.42, 0.42], [0.45, 1.3]]) s.add(box(x0, x1, 0.44, 0.52, 1.95, 2.36, { front: shade(sofa, 0.06), top: shade(sofa, 0.16) }));
  s.add(box(-1.2, -0.75, 0.52, 0.86, 2.22, 2.32, { front: pal.accent }));
  s.add(box(0.8, 1.2, 0.52, 0.84, 2.22, 2.32, { front: shade(pal.accent, 0.2) }));
  // coffee table
  s.add(box(-0.7, 0.7, 0.36, 0.42, 1.35, 1.7, { front: shade(pal.wood, -0.1), top: pal.wood }));
  for (const lx of [-0.65, 0.6]) s.add(box(lx, lx + 0.05, 0, 0.36, 1.37, 1.42, { front: shade(pal.wood, -0.25) }));
  const [bx, by] = P(-0.2, 0.42, 1.5);
  s.add(ellipse(bx, by, 26, 8, '#f3efe6') + rect(bx + 40, by - 34, 46, 30, '#556b7a', 'rx="3"'));
  // side table, lamp, plant
  s.add(box(1.75, 2.2, 0, 0.55, 2.2, 2.55, { front: shade(pal.wood, -0.05) }));
  const [lx, ly] = P(1.97, 0.55, 2.38);
  s.add(line(lx, ly, lx, ly - 60, '#555', 3) + poly([[lx - 26, ly - 60], [lx + 26, ly - 60], [lx + 16, ly - 92], [lx - 16, ly - 92]], '#f3e3c3'));
  s.add(plant(cam, -2.6, 2.3, 1.5));
  // TV unit on the right wall
  s.add(box(3.05, 3.45, 0, 0.5, 1.2, 2.1, { front: shade(pal.wood, 0.05), side: pal.wood }));
  s.add(cam.wallX(3.44, 1.35, 1.95, 0.9, 1.5, '#1d232b'));
  vignette(s, 0.28);
  watermark(s);
  return s.svg();
}

export function kitchen(seed, variant = 'white') {
  const r = rng(seed);
  const s = new Scene(1600, 1067);
  const cam = camera();
  const pal = ipal(variant);
  roomShell(s, cam, pal, { windowSide: 'right', view: 'trees', r });
  const { box, wallZ, P } = cam;
  const cab = variant === 'green' ? '#5d7f6a' : variant === 'oak' ? '#c59e6f' : variant === 'cream' ? '#efe4cf' : variant === 'luxe' ? '#2f3338' : '#f3f1ec';
  const top = variant === 'luxe' ? '#d9d4cc' : '#3e4246';
  // backsplash tiles
  s.add(wallZ(ROOM.back - 0.001, -3.4, 2.6, 0.92, 1.5, variant === 'luxe' ? '#cfc8bc' : '#e9eef0'));
  for (let x = -3.4; x < 2.6; x += 0.2) s.add(line(...P(x, 0.92, ROOM.back - 0.002), ...P(x, 1.5, ROOM.back - 0.002), '#c8d0d4', 1));
  for (let y = 0.92; y < 1.5; y += 0.1) s.add(line(...P(-3.4, y, ROOM.back - 0.002), ...P(2.6, y, ROOM.back - 0.002), '#c8d0d4', 1));
  // lower cabinets + counter
  s.add(box(-3.45, 2.6, 0, 0.88, 2.0, 2.6, { front: cab }));
  for (let x = -3.45; x < 2.6; x += 0.6) {
    s.add(line(...P(x, 0.05, 2.0), ...P(x, 0.86, 2.0), shade(cab, -0.2), 2));
    s.add(line(...P(x + 0.25, 0.75, 1.999), ...P(x + 0.35, 0.75, 1.999), '#8a8a8a', 3));
  }
  s.add(box(-3.48, 2.64, 0.88, 0.93, 1.97, 2.6, { front: shade(top, -0.1), top }));
  // upper cabinets
  s.add(box(-3.45, 0.2, 1.55, 2.3, 2.27, 2.6, { front: cab, bottom: shade(cab, -0.25) }));
  for (let x = -3.45; x < 0.2; x += 0.6) s.add(line(...P(x, 1.56, 2.27), ...P(x, 2.29, 2.27), shade(cab, -0.2), 2));
  // hood
  s.add(box(0.6, 1.5, 1.6, 1.9, 2.25, 2.6, { front: '#b9bcc0' }) + box(0.9, 1.2, 1.9, 2.9, 2.45, 2.6, { front: '#c4c7ca' }));
  // window above sink
  s.add(wallZ(ROOM.back - 0.001, 1.8, 2.5, 1.55, 2.4, '#ffffff'));
  s.add(wallZ(ROOM.back - 0.002, 1.85, 2.45, 1.6, 2.35, viewFill(s, 'trees')));
  // island
  s.add(box(-1.1, 0.9, 0, 0.9, 1.6, 1.95, { front: shade(cab, -0.06) }));
  s.add(box(-1.2, 1.0, 0.9, 0.95, 1.52, 2.0, { front: shade(top, -0.1), top }));
  for (const x of [-0.75, -0.1, 0.55]) {
    s.add(box(x - 0.02, x + 0.02, 0, 0.62, 1.41, 1.45, { front: '#333' }));
    s.add(box(x - 0.16, x + 0.16, 0.62, 0.68, 1.33, 1.5, { front: shade(pal.wood, -0.1), top: pal.wood }));
  }
  for (const x of [-0.7, 0, 0.7]) s.add(pendant(cam, x, 2.05, 1.78, variant === 'luxe' ? '#b48a4a' : '#2f2f2f'));
  const [fx, fy] = P(-0.3, 0.95, 1.75);
  s.add(ellipse(fx, fy, 34, 10, '#e9e3d6') + circle(fx - 10, fy - 8, 9, '#d35400') + circle(fx + 8, fy - 9, 9, '#f1c40f') + circle(fx, fy - 16, 8, '#27ae60'));
  s.add(plant(cam, -3.0, 1.75, 1.1));
  vignette(s, 0.28);
  watermark(s);
  return s.svg();
}

export function bedroom(seed, variant = 'blue') {
  const r = rng(seed);
  const s = new Scene(1600, 1067);
  const cam = camera();
  const pal = ipal(variant);
  roomShell(s, cam, pal, { windowSide: 'left', view: r.pick(['trees', 'city']), r });
  const { box, floorQuad, wallX, P } = cam;
  // curtains
  s.add(wallX(-3.49, 1.12, 1.32, 0.2, 2.6, shade(pal.sofa, 0.35)));
  s.add(wallX(-3.49, 2.36, 2.56, 0.2, 2.6, shade(pal.sofa, 0.35)));
  s.add(floorQuad(-1.6, 1.6, 1.0, 2.4, shade(pal.rug, -0.12)));
  s.add(box(-1.1, 1.1, 0, 1.25, 2.5, 2.6, { front: shade(pal.sofa, -0.15) }));
  for (const x of [-1.65, 1.2]) {
    s.add(box(x, x + 0.45, 0, 0.5, 2.15, 2.55, { front: pal.wood }));
    const [lx, ly] = P(x + 0.22, 0.5, 2.35);
    s.add(line(lx, ly, lx, ly - 34, '#555', 2) + poly([[lx - 18, ly - 34], [lx + 18, ly - 34], [lx + 11, ly - 58], [lx - 11, ly - 58]], '#f6e7c8'));
  }
  s.add(box(-1.0, 1.0, 0, 0.32, 1.3, 2.5, { front: shade(pal.wood, -0.1) }));
  s.add(box(-0.98, 0.98, 0.32, 0.55, 1.32, 2.48, { front: '#f6f4ef', top: '#fbfaf7' }));
  s.add(box(-1.0, 1.0, 0.4, 0.6, 1.3, 2.0, { front: shade(pal.sofa, 0.1), top: shade(pal.sofa, 0.25) }));
  s.add(box(-0.9, -0.08, 0.55, 0.78, 2.28, 2.46, { front: '#ffffff' }) + box(0.08, 0.9, 0.55, 0.78, 2.28, 2.46, { front: '#ffffff' }));
  s.add(box(-0.6, 0.6, 0.6, 0.72, 2.18, 2.26, { front: pal.accent }));
  // wardrobe on the right wall
  s.add(box(2.85, 3.48, 0, 2.35, 1.4, 2.55, { front: shade(pal.wood, 0.25), side: shade(pal.wood, 0.15) }));
  s.add(line(...P(2.85, 0.05, 1.98), ...P(2.85, 2.3, 1.98), shade(pal.wood, -0.1), 2));
  s.add(art(cam, ROOM.back, -0.7, 0.7, 1.55, 2.1, r, pal));
  vignette(s, 0.3);
  watermark(s);
  return s.svg();
}

export function studio(seed, variant = 'mint') {
  // compact 1+1: living corner plus bed in view
  const r = rng(seed);
  const s = new Scene(1600, 1067);
  const cam = camera();
  const pal = ipal(variant);
  roomShell(s, cam, pal, { windowSide: 'back', view: 'city', r });
  const { box, floorQuad } = cam;
  s.add(floorQuad(-2.4, 0.4, 1.3, 2.3, pal.rug));
  s.add(box(-2.6, -0.4, 0, 0.8, 2.3, 2.5, { front: shade(pal.sofa, -0.05) }));
  s.add(box(-2.6, -0.4, 0.08, 0.44, 1.85, 2.3, { front: pal.sofa, top: shade(pal.sofa, 0.12) }));
  s.add(box(-2.2, -1.7, 0.44, 0.75, 2.15, 2.25, { front: pal.accent }));
  s.add(box(-1.9, -0.9, 0.38, 0.43, 1.35, 1.65, { front: shade(pal.wood, -0.1), top: pal.wood }));
  s.add(box(1.0, 3.4, 0, 1.1, 2.5, 2.6, { front: shade(pal.sofa, -0.15) }));
  s.add(box(1.0, 3.3, 0, 0.32, 1.4, 2.5, { front: shade(pal.wood, -0.1) }) + box(1.02, 3.28, 0.32, 0.55, 1.42, 2.48, { front: '#f6f4ef', top: '#fbfaf7' }) + box(1.0, 3.3, 0.4, 0.6, 1.4, 2.0, { front: shade(pal.sofa, 0.1), top: shade(pal.sofa, 0.25) }));
  s.add(box(1.3, 2.1, 0.55, 0.75, 2.3, 2.45, { front: '#ffffff' }) + box(2.2, 3.0, 0.55, 0.75, 2.3, 2.45, { front: '#ffffff' }));
  s.add(plant(cam, 0.55, 2.45, 1.1));
  vignette(s, 0.28);
  watermark(s);
  return s.svg();
}

export function officeInterior(seed, variant = 'open') {
  const r = rng(seed);
  const s = new Scene(1600, 1067);
  const cam = camera();
  const pal = variant === 'modern' ? { wall: '#eceff2', floor: '#9aa3ab', sofa: '#46525e', accent: '#e07a5f', rug: '#c9ced3', wood: '#c9b08c' } : { wall: '#f0efea', floor: '#b4a48c', sofa: '#3d4a57', accent: '#3f7d9c', rug: '#d6d3cb', wood: '#d8c3a0' };
  roomShell(s, cam, pal, { windowSide: 'none', view: 'city', r });
  windowOnBack(s, cam, ROOM.back, -3.4, 3.4, 0.4, 2.7, 'city', r);
  const { box, P } = cam;
  s.add(plant(cam, -3.1, 2.4, 1.4) + plant(cam, 3.1, 2.4, 1.4));
  for (const z of [2.1, 1.6]) {
    for (const [x0, x1] of [[-3.0, -0.6], [0.6, 3.0]]) {
      s.add(box(x0, x1, 0.72, 0.76, z, z + 0.45, { front: shade(pal.wood, -0.1), top: pal.wood }));
      s.add(box(x0 + 0.05, x0 + 0.08, 0, 0.72, z + 0.05, z + 0.4, { front: '#9aa0a6', side: '#8a9096' }) + box(x1 - 0.08, x1 - 0.05, 0, 0.72, z + 0.05, z + 0.4, { front: '#9aa0a6', side: '#8a9096' }));
      for (let m = x0 + 0.35; m < x1 - 0.3; m += 0.8) {
        s.add(box(m, m + 0.5, 0.82, 1.12, z + 0.38, z + 0.4, { front: '#1f2a33' }) + box(m + 0.22, m + 0.28, 0.76, 0.82, z + 0.38, z + 0.4, { front: '#555' }));
        s.add(box(m + 0.08, m + 0.42, 0.42, 0.47, z - 0.22, z + 0.02, { front: pal.sofa, top: shade(pal.sofa, 0.15) }) + box(m + 0.08, m + 0.42, 0.47, 0.9, z - 0.26, z - 0.22, { front: shade(pal.sofa, -0.1) }));
      }
    }
  }
  for (const z of [1.2, 1.8, 2.4]) s.add(poly([P(-1.2, ROOM.h, z), P(1.2, ROOM.h, z), P(1.2, ROOM.h, z + 0.12), P(-1.2, ROOM.h, z + 0.12)], '#fffdf2'));
  vignette(s, 0.25);
  watermark(s);
  return s.svg();
}

export function meetingRoom(seed, variant = 'wood') {
  const r = rng(seed);
  const s = new Scene(1600, 1067);
  const cam = camera();
  const pal = variant === 'glass' ? { wall: '#e9edf0', floor: '#8d969e', sofa: '#2f3a45', accent: '#4f8aa0', rug: '#c7cdd2', wood: '#e8e4dc' } : { wall: '#efe9e0', floor: '#a88a68', sofa: '#4b3f36', accent: '#c9774f', rug: '#d8cfc1', wood: '#7a5634' };
  roomShell(s, cam, pal, { windowSide: 'left', view: 'city', r });
  const { box, wallX, wallZ, P } = cam;
  s.add(wallZ(ROOM.back - 0.002, -1.1, 1.1, 1.1, 2.3, '#1c232b'));
  s.add(wallZ(ROOM.back - 0.003, -1.0, 1.0, 1.2, 2.2, s.grad(linear([[0, '#2c5d7c'], [1, '#183447']]))));
  s.add(text(...P(0, 1.75, ROOM.back - 0.004), 'YUVA', { size: 30, fill: '#ffffff', weight: 700, anchor: 'middle', extra: 'opacity="0.85"' }));
  // glass wall on the right
  s.add(wallX(3.49, 0.6, 2.6, 0, 2.9, '#cfe2ec', 'opacity="0.45"'));
  for (let z = 0.8; z < 2.6; z += 0.45) s.add(line(...P(3.49, 0, z), ...P(3.49, 2.9, z), '#9aa9b3', 3));
  s.add(plant(cam, -3.1, 2.4, 1.3));
  // table + chairs
  s.add(box(-0.95, 0.95, 0.72, 0.78, 1.15, 2.35, { front: shade(pal.wood, -0.12), top: pal.wood }));
  s.add(box(-0.3, 0.3, 0, 0.72, 1.6, 2.0, { front: shade(pal.wood, -0.3) }));
  for (let z = 2.2; z >= 1.2; z -= 0.33) {
    s.add(box(-1.45, -1.0, 0.45, 0.5, z - 0.15, z + 0.15, { front: pal.sofa }) + box(-1.5, -1.42, 0.5, 1.05, z - 0.15, z + 0.15, { front: shade(pal.sofa, -0.1) }));
    s.add(box(1.0, 1.45, 0.45, 0.5, z - 0.15, z + 0.15, { front: pal.sofa }) + box(1.42, 1.5, 0.5, 1.05, z - 0.15, z + 0.15, { front: shade(pal.sofa, -0.1) }));
  }
  vignette(s, 0.25);
  watermark(s);
  return s.svg();
}

export function shopInterior(seed) {
  const r = rng(seed);
  const s = new Scene(1600, 1067);
  const cam = camera();
  const pal = { wall: '#f3f2ee', floor: '#d6d2c8', sofa: '#888', accent: '#c9774f', rug: '#ddd', wood: '#b08b62' };
  roomShell(s, cam, pal, { windowSide: 'none', view: 'city', r });
  const { P, wallX, box } = cam;
  // tile grid over planks
  s.add(poly([P(-3.5, 0.001, 0.5), P(3.5, 0.001, 0.5), P(3.5, 0.001, 2.6), P(-3.5, 0.001, 2.6)], '#dcd8ce'));
  for (let x = -3.5; x <= 3.5; x += 0.6) s.add(line(...P(x, 0.002, 0.5), ...P(x, 0.002, 2.6), '#c3beb2', 1.2));
  for (let z = 0.6; z <= 2.6; z += 0.3) s.add(line(...P(-3.5, 0.002, z), ...P(3.5, 0.002, z), '#c3beb2', 1.2));
  // shopfront glazing on the left wall
  s.add(wallX(-3.49, 0.7, 2.5, 0.05, 2.7, viewFill(s, 'city')));
  for (let z = 0.7; z <= 2.5; z += 0.6) s.add(line(...P(-3.49, 0.05, z), ...P(-3.49, 2.7, z), '#5f6b75', 5));
  s.add(poly([P(-3.4, 0.003, 0.9), P(-3.4, 0.003, 2.4), P(-1.2, 0.003, 2.6), P(-1.2, 0.003, 1.1)], '#fff7e0', 'opacity="0.35"'));
  // track lights
  for (const x of [-1.2, 1.2]) {
    s.add(line(...P(x, ROOM.h - 0.01, 0.8), ...P(x, ROOM.h - 0.01, 2.6), '#333', 4));
    for (let z = 1.0; z < 2.6; z += 0.4) {
      const [lx, ly] = P(x, ROOM.h - 0.05, z);
      s.add(rect(lx - 6, ly, 12, 18, '#2b2b2b', 'rx="3"'));
    }
  }
  // mezzanine stair on the right
  for (let i = 0; i < 9; i++) s.add(box(2.4, 3.45, i * 0.17, i * 0.17 + 0.17, 1.4 + i * 0.12, 1.55 + i * 0.12, { front: '#9a8f82', top: '#c4b8aa' }));
  s.add(box(2.2, 3.5, 1.5, 1.62, 2.4, 2.6, { front: '#e6e3dc', bottom: '#cfcac0' }));
  vignette(s, 0.22);
  watermark(s);
  return s.svg();
}

// ------------------------------------------------------------- outdoors

function outdoorCam(eye = 1.7) {
  return camera({ vx: 800, vy: 470, focal: 900, eye });
}

function groundPlane(s, cam, horizonY, color) {
  const g = s.grad(linear([[0, shade(color, -0.1)], [1, shade(color, 0.08)]]));
  s.add(rect(0, horizonY, s.width, s.height - horizonY, g));
}

export function gardenView(seed, variant = 'lush') {
  const r = rng(seed);
  const s = new Scene(1600, 1067);
  const cam = outdoorCam();
  sky(s, r.pick(['day', 'golden']), 470);
  clouds(s, r, 4, 30, 260);
  hills(s, r, 470, ['#a9bb9c', '#93ad86'], 40);
  groundPlane(s, cam, 470, variant === 'orchard' ? '#86ad5f' : '#7fb062');
  const { P, box, floorQuad } = cam;
  // back fence + hedge
  s.add(poly([P(-14, 0, 22), P(14, 0, 22), P(14, 1.6, 22), P(-14, 1.6, 22)], '#6a9150'));
  // trees in rows
  for (let i = 0; i < 7; i++) {
    const x = -10 + i * 3.4 + r.range(-0.6, 0.6);
    const z = r.range(12, 20);
    const [tx, ty] = P(x, 0, z);
    s.add(tree(tx, ty, (4.2 * cam.focal) / z, { color: variant === 'orchard' ? r.pick(['#6c9a47', '#7aa84f']) : '#5a8f4e' }));
    if (variant === 'orchard') for (let k = 0; k < 6; k++) s.add(circle(tx + r.range(-1, 1) * (1.6 * cam.focal) / z, ty - r.range(2.5, 4.2) * cam.focal / z, 4.5, r.pick(['#e74c3c', '#f39c12'])));
  }
  // path and flower beds
  s.add(floorQuad(-0.8, 0.8, 2.5, 12, '#d8ccb4'));
  for (const side of [-1, 1]) {
    s.add(floorQuad(side * 1.2, side * 3.2, 3, 9, '#6b4a33'));
    for (let k = 0; k < 26; k++) {
      const [fx, fy] = P(side * r.range(1.4, 3.0), 0.15, r.range(3.2, 8.8));
      s.add(circle(fx, fy, r.range(5, 9), r.pick(['#e84a5f', '#ffb6b9', '#fce38a', '#f9f7f7', '#c06c84'])));
    }
  }
  // gazebo / kamelya
  const gx = variant === 'terrace' ? -5 : 4.5;
  s.add(floorQuad(gx - 1.6, gx + 1.6, 9, 12, '#cdbfa8'));
  for (const [px, pz] of [[gx - 1.4, 9.2], [gx + 1.4, 9.2], [gx - 1.4, 11.8], [gx + 1.4, 11.8]]) s.add(box(px - 0.08, px + 0.08, 0, 2.4, pz - 0.08, pz + 0.08, { front: '#7b5b3d' }));
  s.add(poly([P(gx - 1.8, 2.4, 9), P(gx + 1.8, 2.4, 9), P(gx, 3.3, 10.5)], '#8e4a33') + poly([P(gx - 1.8, 2.4, 9), P(gx, 3.3, 10.5), P(gx - 1.8, 2.4, 12)], '#73402d'));
  s.add(box(gx - 0.8, gx + 0.8, 0.7, 0.76, 10, 11, { front: '#8c6239', top: '#a77b4e' }));
  // house corner on the left
  s.add(poly([[0, 0], [260, 0], [260, 1067], [0, 1067]], '#efe2c8') + rect(40, 300, 170, 230, '#4f6a82') + rect(40, 300, 170, 230, 'none', 'stroke="#ffffff" stroke-width="10"'));
  vignette(s, 0.25);
  watermark(s);
  return s.svg();
}

export function poolView(seed, variant = 'hills') {
  const r = rng(seed);
  const s = new Scene(1600, 1067);
  const cam = outdoorCam(1.6);
  const sea = variant === 'palm';
  sky(s, variant === 'olive' ? 'golden' : 'clear', 470);
  clouds(s, r, 3, 30, 220);
  if (sea) s.add(rect(0, 430, 1600, 45, '#3f8fc0'), rect(0, 430, 1600, 6, '#7fbde0'));
  else hills(s, r, 470, variant === 'olive' ? ['#a3b393', '#8aa07f'] : ['#9fb18f', '#8ea684'], 60);
  groundPlane(s, cam, 470, '#7caa5f');
  const { P, box, floorQuad } = cam;
  s.add(floorQuad(-9, 9, 2, 26, '#e4d6bd'));
  for (let x = -9; x <= 9; x += 1.2) s.add(line(...P(x, 0.001, 2), ...P(x, 0.001, 26), '#d2c3a7', 1));
  const water = s.grad(linear([[0, '#2b8fb8'], [1, '#6fd3e8']]));
  s.add(floorQuad(-3.5, 3.5, 5, 18, water, 0.01));
  s.add(floorQuad(-3.5, 3.5, 5, 18, 'none', 0.012, 'stroke="#ffffff" stroke-width="6" opacity="0.8"'));
  for (let i = 0; i < 14; i++) {
    const z = r.range(5.5, 17);
    const x = r.range(-3, 2.6);
    s.add(line(...P(x, 0.015, z), ...P(x + 0.6, 0.015, z), '#e8fbff', 2, 'opacity="0.7"'));
  }
  for (const z of [6, 9]) {
    s.add(box(4.6, 5.4, 0.3, 0.42, z, z + 2, { front: '#f4f1ea', top: '#ffffff' }) + box(4.6, 5.4, 0.42, 0.95, z, z + 0.25, { front: '#f4f1ea' }));
  }
  const [ux, uy] = P(6.5, 2.4, 7.5);
  s.add(line(...P(6.5, 0, 7.5), ux, uy, '#777', 4) + `<path d="M${f(ux - 120)},${f(uy + 26)} Q${f(ux)},${f(uy - 50)} ${f(ux + 120)},${f(uy + 26)} Z" fill="#f2efe6"/>`);
  const kind = variant === 'palm' ? 'palm' : variant === 'olive' ? 'olive' : 'cypress';
  for (const [x, z] of [[-8, 10], [-7, 18], [8, 16], [9.5, 22], [-11, 26]]) {
    const [tx, ty] = P(x, 0, z);
    const size = (4 * cam.focal) / z;
    s.add(kind === 'palm' ? palm(tx, ty, size) : kind === 'olive' ? olive(tx, ty, size) : cypress(tx, ty, size));
  }
  vignette(s, 0.22);
  watermark(s);
  return s.svg();
}

export function balconyView(seed) {
  const r = rng(seed);
  const s = new Scene(1600, 1067);
  sky(s, 'golden', 520);
  clouds(s, r, 3, 30, 220);
  hills(s, r, 520, ['#a9b49b', '#909f86'], 60);
  skyline(s, r, 560, '#b9b3a6', { maxH: 90 });
  s.add(rect(0, 560, 1600, 100, '#9db27f'));
  const cam = camera({ vy: 560, focal: 420, eye: 1.5 });
  const { P, box, floorQuad, wallX } = cam;
  s.add(floorQuad(-3, 3, 0.5, 2.2, '#cbb79a'));
  for (let x = -3; x <= 3; x += 0.4) s.add(line(...P(x, 0, 0.5), ...P(x, 0, 2.2), '#b7a283', 1));
  for (let z = 0.6; z < 2.2; z += 0.3) s.add(line(...P(-3, 0, z), ...P(3, 0, z), '#b7a283', 1));
  s.add(wallX(-3, 0.5, 2.2, 0, 2.8, '#ede3d2'));
  s.add(wallX(3, 0.5, 2.2, 0, 2.8, '#e3d7c3'));
  s.add(poly([P(-3, 0, 2.2), P(3, 0, 2.2), P(3, 1.05, 2.2), P(-3, 1.05, 2.2)], '#d6eaf2', 'opacity="0.45"'));
  s.add(line(...P(-3, 1.05, 2.2), ...P(3, 1.05, 2.2), '#8c8c8c', 6));
  for (const x of [-0.9, 0.9]) s.add(box(x - 0.25, x + 0.25, 0.42, 0.47, 1.2, 1.6, { front: '#5b4636', top: '#7a5c45' }) + box(x - 0.25, x + 0.25, 0.47, 0.95, 1.55, 1.6, { front: '#5b4636' }));
  s.add(box(-0.3, 0.3, 0.68, 0.72, 1.35, 1.75, { front: '#2f2f2f', top: '#3d3d3d' }) + box(-0.03, 0.03, 0, 0.68, 1.5, 1.55, { front: '#2f2f2f' }));
  const [px, py] = P(-2.6, 0, 1.4);
  s.add(rect(px - 24, py - 50, 48, 50, '#c9774f', 'rx="4"') + circle(px, py - 80, 36, '#5f9356'));
  vignette(s, 0.25);
  watermark(s);
  return s.svg();
}

export function landView(seed, variant = 'wheat') {
  const r = rng(seed);
  const s = new Scene(1600, 1067);
  const cam = outdoorCam(1.7);
  sky(s, variant === 'dry' ? 'haze' : r.pick(['day', 'clear', 'golden']), 470);
  clouds(s, r, 5, 30, 300);
  hills(s, r, 470, ['#a7b39c', '#8f9f86'], 45);
  skyline(s, r, 472, '#b3bdc6', { maxH: 50 });
  const color = { wheat: '#d8c27a', meadow: '#94b866', dry: '#c9b48a' }[variant] ?? '#d8c27a';
  groundPlane(s, cam, 470, color);
  const { P, floorQuad, box } = cam;
  for (let x = -40; x <= 40; x += 1.6) s.add(line(...P(x, 0, 3), ...P(x, 0, 120), shade(color, -0.1), 1.4, 'opacity="0.55"'));
  s.add(floorQuad(-9.5, -6.5, 2, 140, '#bfa98a'));
  // parcel stakes with tape
  const corners = [[-5, 8], [7, 8], [7, 26], [-5, 26]];
  const tops = corners.map(([x, z]) => P(x, 1.1, z));
  corners.forEach(([x, z]) => s.add(box(x - 0.05, x + 0.05, 0, 1.1, z - 0.05, z + 0.05, { front: '#f2f2f2' }) + box(x - 0.05, x + 0.05, 0.75, 0.95, z - 0.06, z + 0.06, { front: '#d64541' })));
  for (let i = 0; i < 4; i++) {
    const a = tops[i];
    const b = tops[(i + 1) % 4];
    s.add(line(a[0], a[1], b[0], b[1], '#d64541', 3) + line(a[0], a[1], b[0], b[1], '#ffffff', 3, 'stroke-dasharray="14 14"'));
  }
  for (let i = 0; i < 5; i++) {
    const [tx, ty] = P(r.range(-30, 30), 0, r.range(40, 90));
    s.add(tree(tx, ty, r.range(30, 46), { color: '#6f9a55' }));
  }
  vignette(s, 0.22);
  watermark(s);
  return s.svg();
}

export function landSign(seed, variant = 'a') {
  const r = rng(seed);
  const s = new Scene(1600, 1067);
  const cam = outdoorCam(1.5);
  sky(s, 'day', 470);
  clouds(s, r, 4, 30, 260);
  hills(s, r, 470, ['#a7b39c', '#8f9f86'], 45);
  const color = { a: '#d1bd7a', b: '#9dbb6c', c: '#cbb88f' }[variant] ?? '#d1bd7a';
  groundPlane(s, cam, 470, color);
  const { P } = cam;
  for (let x = -30; x <= 30; x += 1.2) s.add(line(...P(x, 0, 2), ...P(x, 0, 100), shade(color, -0.12), 1.2, 'opacity="0.5"'));
  // sign board
  s.add(rect(620, 560, 26, 420, '#6b4f3a') + rect(954, 560, 26, 420, '#6b4f3a'));
  s.add(rect(560, 300, 480, 300, '#ffffff', 'rx="10" stroke="#1f4e79" stroke-width="10"'));
  s.add(rect(560, 300, 480, 90, '#1f4e79', 'rx="10"'));
  s.add(text(800, 362, 'SATILIK ARSA', { size: 50, fill: '#ffffff', weight: 800, anchor: 'middle' }));
  s.add(text(800, 452, 'DEMO İLAN', { size: 44, fill: '#1f4e79', weight: 800, anchor: 'middle' }));
  s.add(text(800, 510, 'Ada / parsel bilgisi ilan detayında', { size: 24, fill: '#37474f', weight: 600, anchor: 'middle' }));
  s.add(text(800, 560, 'YUVA', { size: 30, fill: '#e0a43a', weight: 800, anchor: 'middle' }));
  s.add(ellipse(800, 985, 260, 20, '#000', 'opacity="0.12"'));
  vignette(s, 0.22);
  watermark(s);
  return s.svg();
}

// Top-down cadastral style map (temsili).
export function landAerial(seed, variant = 'a', label = '') {
  const r = rng(seed);
  const s = new Scene(1600, 1067);
  s.add(rect(0, 0, 1600, 1067, '#cfd8b8'));
  const fields = ['#c9d6a8', '#d8d2a0', '#bfcf9a', '#e0d6aa', '#b9c99b'];
  for (let gx = 0; gx < 8; gx++) for (let gy = 0; gy < 6; gy++) s.add(rect(gx * 210 - 30 + r.range(-6, 6), gy * 190 - 20 + r.range(-6, 6), 200, 180, r.pick(fields), 'stroke="#a9b48d" stroke-width="2"'));
  s.add(rect(0, 470, 1600, 54, '#8d9399'), line(0, 497, 1600, 497, '#f4f4f4', 3, 'stroke-dasharray="26 22"'));
  s.add(rect(720, 0, 46, 1067, '#a3a8ad'));
  for (let i = 0; i < 26; i++) s.add(rect(r.range(0, 1550), r.pick([r.range(40, 430), r.range(540, 1020)]), r.range(30, 60), r.range(30, 50), r.pick(['#b8644a', '#9d8f80', '#c47a5a']), 'opacity="0.9"'));
  for (let i = 0; i < 60; i++) s.add(circle(r.range(0, 1600), r.range(0, 1067), r.range(8, 16), '#6f9a55', 'opacity="0.85"'));
  const px = { a: 840, b: 980, c: 360 }[variant] ?? 840;
  s.add(rect(px, 560, 300, 230, '#f6e7a1', 'opacity="0.55"'));
  s.add(rect(px, 560, 300, 230, 'none', 'stroke="#e0a43a" stroke-width="7" stroke-dasharray="18 10"'));
  s.add(rect(px + 20, 600, 260, 70, '#ffffff', 'rx="8" opacity="0.92"'));
  s.add(text(px + 150, 632, label || 'Ada / Parsel (temsili)', { size: 22, fill: '#37414d', weight: 700, anchor: 'middle' }));
  s.add(text(px + 150, 658, 'Konum temsilidir', { size: 17, fill: '#5d6b78', weight: 500, anchor: 'middle' }));
  s.add(`<g transform="translate(90,90)"><polygon points="0,-34 12,10 0,2 -12,10" fill="#37414d"/><text x="0" y="34" font-family="Segoe UI" font-size="20" font-weight="700" text-anchor="middle" fill="#37414d">K</text></g>`);
  watermark(s, 'YUVA demo · temsili parsel krokisi');
  return s.svg();
}

export function shopFacade(seed, variant = 'corner') {
  const r = rng(seed);
  const s = new Scene(1600, 1067);
  sky(s, 'clear', 900);
  clouds(s, r, 3, 20, 110);
  const wall = r.pick(['#e8d8bf', '#d9c4a5', '#e3d5c3']);
  s.add(rect(0, 200, 140, 690, shade(wall, -0.12)) + rect(1460, 160, 140, 730, '#cfd6dc'));
  s.add(rect(140, 110, 1320, 780, wall));
  for (let fl = 0; fl < 3; fl++) {
    for (let c = 0; c < 6; c++) {
      const x = 200 + c * 210;
      const y = 140 + fl * 135;
      s.add(rect(x, y, 120, 100, '#ffffff') + rect(x + 8, y + 8, 104, 84, '#56728c') + rect(x + 8, y + 8, 40, 84, '#ffffff', 'opacity="0.15"') + rect(x - 10, y + 100, 140, 9, shade(wall, -0.15)));
    }
  }
  s.add(rect(140, 545, 1320, 44, '#2b2b2b'));
  s.add(text(800, 576, 'DÜKKAN · DEMO İLAN', { size: 28, fill: '#f5d76e', weight: 800, anchor: 'middle' }));
  for (let i = 0; i < 12; i++) s.add(poly([[150 + i * 110, 589], [260 + i * 110, 589], [270 + i * 110, 640], [140 + i * 110, 640]], i % 2 ? '#ffffff' : '#c0392b'));
  s.add(rect(140, 640, 1320, 250, '#3d4852'));
  s.add(rect(180, 668, 1240, 200, s.grad(linear([[0, '#a8c7dc'], [1, '#e2eef5']]))));
  for (let x = 180; x <= 1420; x += 310) s.add(rect(x - 6, 668, 12, 200, '#3d4852'));
  s.add(rect(560, 700, 230, 168, '#2a3540') + rect(570, 710, 210, 158, '#cde0ea', 'opacity="0.75"'));
  s.add(rect(1010, 720, 300, 110, '#ffffff', 'rx="8"') + text(1160, 768, 'SATILIK', { size: 40, fill: '#c0392b', weight: 800, anchor: 'middle' }) + text(1160, 808, 'temsili görsel', { size: 22, fill: '#555', weight: 600, anchor: 'middle' }));
  s.add(rect(0, 890, 1600, 80, '#c9c3b8') + rect(0, 970, 1600, 97, '#6b7077'));
  for (let x = 0; x < 1600; x += 80) s.add(line(x, 890, x + 30, 970, '#b5aea2', 2));
  s.add(rect(90, 560, 12, 330, '#3b3b3b') + ellipse(96, 555, 30, 12, '#3b3b3b'));
  s.add(tree(1530, 905, 150, { color: '#5c9150' }));
  void variant;
  vignette(s, 0.2);
  watermark(s);
  return s.svg();
}

export function streetView(seed) {
  const r = rng(seed);
  const s = new Scene(1600, 1067);
  const cam = outdoorCam(1.7);
  sky(s, 'day', 470);
  clouds(s, r, 4, 20, 220);
  groundPlane(s, cam, 470, '#8a8f95');
  const { P, floorQuad, wallX } = cam;
  s.add(floorQuad(-4, 4, 2, 200, '#6b7077'));
  for (let z = 3; z < 200; z += 8) s.add(floorQuad(-0.12, 0.12, z, z + 3.5, '#f4f4f4', 0.01));
  s.add(floorQuad(-7, -4, 2, 200, '#c9c3b8') + floorQuad(4, 7, 2, 200, '#c9c3b8'));
  for (const side of [-1, 1]) {
    let z = 3;
    while (z < 140) {
      const len = r.range(8, 14);
      const h = r.range(9, 16);
      const col = r.pick(['#e8d8bf', '#d9c4a5', '#e3d5c3', '#cfd6dc', '#e9e1d4']);
      s.add(wallX(side * 7, z, z + len, 0, h, side < 0 ? shade(col, -0.05) : col));
      s.add(wallX(side * 7, z + 0.4, z + len - 0.4, 0.2, 3.2, '#3d4852'));
      s.add(wallX(side * 6.99, z + 0.8, z + len - 0.8, 0.5, 3.0, '#b9d0de'));
      s.add(wallX(side * 6.98, z, z + len, 3.2, 3.8, r.pick(['#c0392b', '#2c6e8f', '#2f6b3b', '#7d4632'])));
      for (let fl = 4.6; fl < h - 1.5; fl += 3) for (let c = z + 1; c < z + len - 1.5; c += 2.4) s.add(wallX(side * 6.99, c, c + 1.2, fl, fl + 1.6, '#56728c'));
      z += len;
    }
  }
  for (let i = 7; i >= 0; i--) {
    const z = 14 + i * 12;
    for (const side of [-1, 1]) {
      const [tx, ty] = P(side * 5.5, 0, z);
      s.add(tree(tx, ty, (4.2 * cam.focal) / z, { color: '#5c9150' }));
    }
  }
  vignette(s, 0.22);
  watermark(s);
  return s.svg();
}
