// Floor plans, logos, profile covers and demo document pages.
import { Scene, circle, escapeXml, f, line, linear, poly, rect, rng, shade, text } from './common.mjs';

// ------------------------------------------------------------ floor plans

const WALL = '#2f3640';

function roomRect(s, sc, ox, oy, x, y, w, h, label, { fill = '#ffffff', area = true, small = false } = {}) {
  const X = ox + x * sc;
  const Y = oy + y * sc;
  s.add(rect(X, Y, w * sc, h * sc, fill, `stroke="${WALL}" stroke-width="5"`));
  const m2 = Math.round(w * h * 10) / 10;
  const size = small ? 17 : 21;
  // labels are collected and drawn last, above furniture symbols
  const halo = 'stroke="#ffffff" stroke-width="5" paint-order="stroke" stroke-linejoin="round"';
  const ly = Y + (h * sc) * (area ? 0.7 : 0.5);
  s.labels = s.labels ?? [];
  s.labels.push(text(X + (w * sc) / 2, ly - (area ? 4 : -6), label, { size, fill: '#2f3640', weight: 700, anchor: 'middle', extra: halo }));
  if (area) s.labels.push(text(X + (w * sc) / 2, ly + 20, `${m2.toLocaleString('tr-TR')} m²`, { size: size - 3, fill: '#5d6b78', weight: 500, anchor: 'middle', extra: halo }));
  return { X, Y, W: w * sc, H: h * sc };
}

function door(s, x, y, size, dir = 'down') {
  // gap in the wall + swing arc
  const g = '#ffffff';
  if (dir === 'down' || dir === 'up') {
    s.add(rect(x, y - 4, size, 8, g));
    const sy = dir === 'down' ? 1 : -1;
    s.add(`<path d="M${f(x)},${f(y)} L${f(x)},${f(y + sy * size)} A${f(size)},${f(size)} 0 0,${sy > 0 ? 0 : 1} ${f(x + size)},${f(y)}" fill="none" stroke="#7a8794" stroke-width="2"/>`);
  } else {
    s.add(rect(x - 4, y, 8, size, g));
    const sx = dir === 'right' ? 1 : -1;
    s.add(`<path d="M${f(x)},${f(y)} L${f(x + sx * size)},${f(y)} A${f(size)},${f(size)} 0 0,${sx > 0 ? 1 : 0} ${f(x)},${f(y + size)}" fill="none" stroke="#7a8794" stroke-width="2"/>`);
  }
}

function windowMark(s, x, y, len, horizontal = true) {
  if (horizontal) s.add(rect(x, y - 5, len, 10, '#dff1fb', 'stroke="#5aa0c8" stroke-width="2"'));
  else s.add(rect(x - 5, y, 10, len, '#dff1fb', 'stroke="#5aa0c8" stroke-width="2"'));
}

const icon = {
  bed: (s, X, Y, W, H) => {
    const bw = Math.min(W * 0.55, 150);
    const bh = Math.min(H * 0.6, 190);
    const x = X + (W - bw) / 2;
    const y = Y + 14;
    s.add(rect(x, y, bw, bh, '#f1f3f5', 'stroke="#9aa5b1" stroke-width="2" rx="6"'));
    s.add(rect(x + 8, y + 8, bw / 2 - 12, 28, '#ffffff', 'stroke="#9aa5b1" stroke-width="2" rx="5"') + rect(x + bw / 2 + 4, y + 8, bw / 2 - 12, 28, '#ffffff', 'stroke="#9aa5b1" stroke-width="2" rx="5"'));
    s.add(line(x, y + bh * 0.45, x + bw, y + bh * 0.45, '#9aa5b1', 2));
  },
  sofa: (s, X, Y, W, H) => {
    const w = Math.min(W * 0.6, 260);
    const x = X + (W - w) / 2;
    const y = Y + H - 96;
    s.add(rect(x, y, w, 60, '#eef1f4', 'stroke="#9aa5b1" stroke-width="2" rx="8"') + rect(x, y + 40, w, 20, '#e2e7ec', 'stroke="#9aa5b1" stroke-width="2" rx="6"'));
    s.add(rect(x + w * 0.3, y - 80, w * 0.4, 46, '#ffffff', 'stroke="#9aa5b1" stroke-width="2" rx="6"'));
    s.add(circle(X + W * 0.18, Y + H * 0.32, 34, '#ffffff', 'stroke="#9aa5b1" stroke-width="2"'));
  },
  kitchen: (s, X, Y, W, H) => {
    s.add(rect(X + 6, Y + 6, W - 12, 34, '#eef1f4', 'stroke="#9aa5b1" stroke-width="2"') + rect(X + W - 40, Y + 6, 34, H - 12, '#eef1f4', 'stroke="#9aa5b1" stroke-width="2"'));
    s.add(circle(X + W * 0.35, Y + 23, 9, 'none', 'stroke="#9aa5b1" stroke-width="2"') + circle(X + W * 0.5, Y + 23, 9, 'none', 'stroke="#9aa5b1" stroke-width="2"'));
  },
  bath: (s, X, Y, W, H) => {
    s.add(rect(X + 8, Y + 8, Math.min(W - 16, 60), Math.min(H - 16, 120), '#eef7fb', 'stroke="#9aa5b1" stroke-width="2" rx="8"'));
    s.add(`<ellipse cx="${f(X + W - 26)}" cy="${f(Y + H - 30)}" rx="13" ry="18" fill="#ffffff" stroke="#9aa5b1" stroke-width="2"/>`);
  },
};

function apartmentPlan(s, unit, box) {
  const net = (unit.netAreaMinM2 + unit.netAreaMaxM2) / 2;
  const rooms = unit.rooms;
  const ratio = 1.5;
  const H = Math.sqrt(net / ratio);
  const W = H * ratio;
  const sc = Math.min(box.w / W, box.h / (H + 1.6));
  const ox = box.x + (box.w - W * sc) / 2;
  const oy = box.y + 10;
  const top = H * 0.38;
  const mid = Math.max(H * 0.16, 1.8);
  const bot = H - top - mid;
  const placed = [];
  // bedrooms in the top band
  const topRooms = Math.min(rooms, 3);
  const bathW = rooms >= 3 ? W * 0.16 : 0;
  const bedW = (W - bathW) / topRooms;
  for (let i = 0; i < topRooms; i++) {
    const label = i === 0 && rooms >= 3 ? 'Ebeveyn Y.O.' : 'Yatak Odası';
    const rr = roomRect(s, sc, ox, oy, i * bedW, 0, bedW, top, label);
    icon.bed(s, rr.X, rr.Y, rr.W, rr.H);
    placed.push(rr);
    windowMark(s, rr.X + rr.W * 0.25, rr.Y, rr.W * 0.5);
    door(s, rr.X + rr.W * 0.62, rr.Y + rr.H, Math.min(38, rr.W * 0.25), 'up');
  }
  if (bathW) {
    const rr = roomRect(s, sc, ox, oy, W - bathW, 0, bathW, top, 'Ebeveyn Banyo', { small: true });
    icon.bath(s, rr.X, rr.Y, rr.W, rr.H);
  }
  // middle band: hall, bath, extra room for 4+
  const extra = rooms > 3;
  const hallX = extra ? W * 0.28 : 0;
  if (extra) {
    const rr = roomRect(s, sc, ox, oy, 0, top, W * 0.28, mid + bot * 0.45, 'Yatak Odası', { small: true });
    windowMark(s, rr.X, rr.Y + rr.H * 0.3, rr.H * 0.4, false);
  }
  const bathMid = W * 0.18;
  roomRect(s, sc, ox, oy, hallX, top, W - hallX - bathMid - W * 0.14, mid, 'Hol', { area: false, fill: '#f7f8fa', small: true });
  const b = roomRect(s, sc, ox, oy, W - bathMid - W * 0.14, top, bathMid, mid, 'Banyo', { small: true });
  icon.bath(s, b.X, b.Y, b.W, b.H);
  roomRect(s, sc, ox, oy, W - W * 0.14, top, W * 0.14, mid, 'Antre', { area: false, fill: '#f7f8fa', small: true });
  // bottom band: living + kitchen
  const livW = W * 0.6;
  const liv = roomRect(s, sc, ox, oy, extra ? W * 0.28 : 0, top + mid, extra ? livW - W * 0.28 + W * 0.1 : livW, bot, 'Salon');
  icon.sofa(s, liv.X, liv.Y, liv.W, liv.H);
  const kx = extra ? livW + W * 0.1 : livW;
  const kit = roomRect(s, sc, ox, oy, kx, top + mid, W - kx, bot, 'Mutfak');
  icon.kitchen(s, kit.X, kit.Y, kit.W, kit.H);
  if (extra) roomRect(s, sc, ox, oy, 0, top + mid + bot * 0.45, W * 0.28, bot * 0.55, 'WC', { small: true });
  windowMark(s, liv.X + liv.W * 0.2, liv.Y + liv.H, liv.W * 0.6);
  windowMark(s, kit.X + kit.W * 0.3, kit.Y + kit.H, kit.W * 0.4);
  // balcony outside the living room
  s.add(rect(liv.X + liv.W * 0.1, liv.Y + liv.H, liv.W * 0.8, 1.4 * sc, '#f4f1ea', `stroke="${WALL}" stroke-width="3" stroke-dasharray="10 6"`));
  s.add(text(liv.X + liv.W / 2, liv.Y + liv.H + 0.8 * sc, 'Balkon', { size: 18, fill: '#5d6b78', weight: 600, anchor: 'middle' }));
  // outer wall
  s.add(rect(ox, oy, W * sc, H * sc, 'none', `stroke="${WALL}" stroke-width="12"`));
  door(s, ox + W * sc - 6, oy + (top + mid * 0.1) * sc, mid * sc * 0.8, 'left');
  return { sc, W, H };
}

function villaPlan(s, unit, box) {
  const net = (unit.netAreaMinM2 + unit.netAreaMaxM2) / 2;
  const floorArea = net / 2;
  const ratio = 1.25;
  const H = Math.sqrt(floorArea / ratio);
  const W = H * ratio;
  const gap = 1.2;
  const sc = Math.min(box.w / (W * 2 + gap), box.h / (H + 1.2));
  const ox = box.x + (box.w - (W * 2 + gap) * sc) / 2;
  const oy = box.y + 40;
  // ground floor
  s.add(text(ox + (W * sc) / 2, oy - 14, 'Zemin Kat', { size: 22, fill: '#1f2933', weight: 800, anchor: 'middle' }));
  const liv = roomRect(s, sc, ox, oy, 0, H * 0.4, W * 0.62, H * 0.6, 'Salon');
  icon.sofa(s, liv.X, liv.Y, liv.W, liv.H);
  const kit = roomRect(s, sc, ox, oy, W * 0.62, H * 0.4, W * 0.38, H * 0.6, 'Mutfak');
  icon.kitchen(s, kit.X, kit.Y, kit.W, kit.H);
  const guest = roomRect(s, sc, ox, oy, 0, 0, W * 0.45, H * 0.4, unit.rooms >= 5 ? 'Misafir Odası' : 'Çalışma Odası', { small: true });
  icon.bed(s, guest.X, guest.Y, guest.W, guest.H);
  roomRect(s, sc, ox, oy, W * 0.45, 0, W * 0.14, H * 0.4, 'WC', { small: true });
  roomRect(s, sc, ox, oy, W * 0.59, 0, W * 0.41, H * 0.4, 'Giriş / Merdiven', { area: false, fill: '#f7f8fa', small: true });
  s.add(rect(ox, oy, W * sc, H * sc, 'none', `stroke="${WALL}" stroke-width="12"`));
  windowMark(s, liv.X + liv.W * 0.1, liv.Y + liv.H, liv.W * 0.8);
  s.add(rect(liv.X, liv.Y + liv.H, liv.W + kit.W, 1.0 * sc, '#eaf6fb', `stroke="#5aa0c8" stroke-width="3" stroke-dasharray="10 6"`));
  s.add(text(liv.X + (liv.W + kit.W) / 2, liv.Y + liv.H + 0.62 * sc, 'Teras · Havuz', { size: 18, fill: '#2f6f8a', weight: 600, anchor: 'middle' }));
  // upper floor
  const ux = ox + (W + gap) * sc;
  s.add(text(ux + (W * sc) / 2, oy - 14, '1. Kat', { size: 22, fill: '#1f2933', weight: 800, anchor: 'middle' }));
  const upperRooms = unit.rooms - 1;
  const bw = W / Math.max(2, Math.ceil(upperRooms / 2) + 0);
  let i = 0;
  for (let row = 0; row < 2 && i < upperRooms; row++) {
    for (let col = 0; col * bw < W - 0.01 && i < upperRooms; col++) {
      const y = row === 0 ? 0 : H * 0.58;
      const h = row === 0 ? H * 0.42 : H * 0.42;
      const rr = roomRect(s, sc, ux, oy, col * bw, y, bw, h, i === 0 ? 'Ebeveyn Y.O.' : 'Yatak Odası', { small: true });
      icon.bed(s, rr.X, rr.Y, rr.W, rr.H);
      i++;
    }
  }
  roomRect(s, sc, ux, oy, 0, H * 0.42, W * 0.6, H * 0.16, 'Hol', { area: false, fill: '#f7f8fa', small: true });
  const bath = roomRect(s, sc, ux, oy, W * 0.6, H * 0.42, W * 0.4, H * 0.16, 'Banyo', { small: true });
  void bath;
  s.add(rect(ux, oy, W * sc, H * sc, 'none', `stroke="${WALL}" stroke-width="12"`));
  return { sc, W, H };
}

export function floorPlan(seed, unit, project) {
  const s = new Scene(1600, 1200);
  s.add(rect(0, 0, 1600, 1200, '#fbfbf9'));
  for (let x = 0; x < 1600; x += 40) s.add(line(x, 0, x, 1200, '#eef0f2', 1));
  for (let y = 0; y < 1200; y += 40) s.add(line(0, y, 1600, y, '#eef0f2', 1));
  const box = { x: 120, y: 110, w: 1360, h: 860 };
  const villa = /villa|dubleks/i.test(unit.name);
  const res = villa ? villaPlan(s, unit, box) : apartmentPlan(s, unit, box);
  s.add(...(s.labels ?? []));
  // title block
  s.add(rect(80, 1030, 1440, 130, '#ffffff', 'stroke="#d0d5db" stroke-width="2" rx="10"'));
  s.add(text(110, 1078, `${project.name} · ${unit.name}`, { size: 30, fill: '#1f2933', weight: 800 }));
  const fmt = (n) => Number(n).toLocaleString('tr-TR');
  s.add(text(110, 1120, `Net ${fmt(unit.netAreaMinM2)}–${fmt(unit.netAreaMaxM2)} m² · Brüt ${fmt(unit.grossAreaMinM2)}–${fmt(unit.grossAreaMaxM2)} m² · ${unit.rooms}+${unit.livingRooms}`, { size: 22, fill: '#4b5563', weight: 500 }));
  s.add(text(1490, 1078, 'Temsili kat planı', { size: 22, fill: '#b45309', weight: 700, anchor: 'end' }));
  s.add(text(1490, 1116, 'Ölçüler yaklaşıktır · YUVA demo', { size: 18, fill: '#6b7280', weight: 500, anchor: 'end' }));
  // scale bar (approximate)
  const m = res.sc;
  s.add(rect(80, 70 - 6, m * 3, 12, '#ffffff', 'stroke="#2f3640" stroke-width="2"') + rect(80, 64, m, 12, '#2f3640') + rect(80 + 2 * m, 64, m, 12, '#2f3640'));
  s.add(text(80, 56, '0', { size: 15, fill: '#2f3640' }) + text(80 + 3 * m, 56, '3 m', { size: 15, fill: '#2f3640', anchor: 'middle' }));
  s.add(`<g transform="translate(1500,70)"><polygon points="0,-30 11,9 0,2 -11,9" fill="#2f3640"/><text x="0" y="30" font-family="Segoe UI" font-size="18" font-weight="700" text-anchor="middle" fill="#2f3640">K</text></g>`);
  void seed; void rng;
  return s.svg();
}

// ------------------------------------------------------------ logos

function emblem(style, cx, cy, size, color, accent) {
  const sz = size;
  switch (style) {
    case 'compass':
      return circle(cx, cy, sz, 'none', `stroke="${color}" stroke-width="${f(sz * 0.08)}"`) + poly([[cx, cy - sz * 0.85], [cx + sz * 0.2, cy], [cx, cy + sz * 0.85], [cx - sz * 0.2, cy]], color) + poly([[cx, cy - sz * 0.85], [cx + sz * 0.2, cy], [cx - sz * 0.2, cy]], accent);
    case 'leaf':
      return `<path d="M${f(cx - sz * 0.8)},${f(cy + sz * 0.7)} C${f(cx - sz * 0.9)},${f(cy - sz * 0.6)} ${f(cx + sz * 0.2)},${f(cy - sz * 0.95)} ${f(cx + sz * 0.85)},${f(cy - sz * 0.85)} C${f(cx + sz * 0.9)},${f(cy + sz * 0.1)} ${f(cx + sz * 0.1)},${f(cy + sz * 0.95)} ${f(cx - sz * 0.8)},${f(cy + sz * 0.7)}Z" fill="${color}"/>` + line(cx - sz * 0.75, cy + sz * 0.65, cx + sz * 0.6, cy - sz * 0.6, accent, sz * 0.07);
    case 'valley':
      return poly([[cx - sz, cy + sz * 0.6], [cx - sz * 0.35, cy - sz * 0.5], [cx, cy + sz * 0.05], [cx + sz * 0.4, cy - sz * 0.7], [cx + sz, cy + sz * 0.6]], color) + circle(cx + sz * 0.45, cy - sz * 0.75, sz * 0.18, accent);
    case 'blocks':
      return rect(cx - sz * 0.85, cy - sz * 0.2, sz * 0.5, sz * 0.9, color) + rect(cx - sz * 0.25, cy - sz * 0.85, sz * 0.5, sz * 1.55, accent) + rect(cx + sz * 0.35, cy - sz * 0.5, sz * 0.5, sz * 1.2, color);
    case 'tower':
      return poly([[cx - sz * 0.35, cy + sz * 0.8], [cx - sz * 0.25, cy - sz * 0.6], [cx, cy - sz * 0.95], [cx + sz * 0.25, cy - sz * 0.6], [cx + sz * 0.35, cy + sz * 0.8]], color) + rect(cx - sz * 0.8, cy + sz * 0.1, sz * 0.35, sz * 0.7, accent) + rect(cx + sz * 0.45, cy - sz * 0.1, sz * 0.35, sz * 0.9, accent);
    case 'roof':
      return poly([[cx - sz, cy + sz * 0.05], [cx, cy - sz * 0.85], [cx + sz, cy + sz * 0.05], [cx + sz * 0.78, cy + sz * 0.05], [cx, cy - sz * 0.55], [cx - sz * 0.78, cy + sz * 0.05]], color) + rect(cx - sz * 0.55, cy + sz * 0.05, sz * 1.1, sz * 0.75, 'none', `stroke="${accent}" stroke-width="${f(sz * 0.1)}"`);
    case 'wave':
      return `<path d="M${f(cx - sz)},${f(cy + sz * 0.1)} Q${f(cx - sz * 0.5)},${f(cy - sz * 0.5)} ${f(cx)},${f(cy + sz * 0.1)} T${f(cx + sz)},${f(cy + sz * 0.1)}" stroke="${color}" stroke-width="${f(sz * 0.18)}" fill="none" stroke-linecap="round"/>` + `<path d="M${f(cx - sz)},${f(cy + sz * 0.55)} Q${f(cx - sz * 0.5)},${f(cy - sz * 0.05)} ${f(cx)},${f(cy + sz * 0.55)} T${f(cx + sz)},${f(cy + sz * 0.55)}" stroke="${accent}" stroke-width="${f(sz * 0.14)}" fill="none" stroke-linecap="round"/>` + circle(cx + sz * 0.5, cy - sz * 0.55, sz * 0.22, accent);
    case 'olive':
    default:
      return line(cx, cy + sz * 0.9, cx, cy - sz * 0.6, color, sz * 0.08) + [0, 1, 2, 3].map((i) => `<ellipse cx="${f(cx + (i % 2 ? 1 : -1) * sz * 0.32)}" cy="${f(cy - sz * 0.45 + i * sz * 0.35)}" rx="${f(sz * 0.32)}" ry="${f(sz * 0.14)}" fill="${i % 2 ? accent : color}" transform="rotate(${i % 2 ? -30 : 30} ${f(cx)} ${f(cy - sz * 0.45 + i * sz * 0.35)})"/>`).join('');
  }
}

export function logo(brand, name) {
  const s = new Scene(640, 640);
  const bg = s.grad(linear([[0, shade(brand.primary, 0.08)], [1, shade(brand.primary, -0.12)]], { x2: 1, y2: 1 }));
  s.add(rect(0, 0, 640, 640, bg));
  s.add(circle(320, 250, 150, '#ffffff', 'opacity="0.10"'));
  s.add(emblem(brand.style, 320, 245, 120, '#ffffff', brand.accent));
  s.add(text(320, 480, brand.mark, { size: 64, fill: '#ffffff', weight: 800, anchor: 'middle', extra: 'letter-spacing="6"' }));
  const words = name.length > 18 ? name.split(' ') : [name];
  const lines = words.length > 2 ? [words.slice(0, 2).join(' '), words.slice(2).join(' ')] : [words.join(' ')];
  lines.forEach((l, i) => s.add(text(320, 545 + i * 36, l, { size: 30, fill: brand.accent, weight: 700, anchor: 'middle' })));
  return s.svg();
}

export function initialsAvatar(color, initials) {
  const s = new Scene(640, 640);
  s.add(rect(0, 0, 640, 640, color));
  s.add(text(320, 370, initials, { size: 220, fill: '#ffffff', weight: 800, anchor: 'middle' }));
  return s.svg();
}

// ------------------------------------------------------------ covers

export function cover(seed, brand) {
  const r = rng(seed);
  const s = new Scene(1600, 500);
  const bg = s.grad(linear([[0, shade(brand.primary, -0.35)], [0.55, shade(brand.primary, -0.05)], [1, shade(brand.primary, 0.25)]], { x2: 1, y2: 0.5 }));
  s.add(rect(0, 0, 1600, 500, bg));
  s.add(circle(1180, 170, 70, brand.accent, 'opacity="0.55"'));
  // three skyline layers, far to near
  const layers = [
    { base: 420, maxH: 230, tone: shade(brand.primary, 0.18), op: 0.45, win: false },
    { base: 455, maxH: 190, tone: shade(brand.primary, 0.05), op: 0.75, win: true },
    { base: 500, maxH: 130, tone: shade(brand.primary, -0.25), op: 1, win: true },
  ];
  for (const L of layers) {
    let x = 380 + r.range(-40, 0);
    while (x < 1640) {
      const w = r.range(55, 120);
      const h = r.range(L.maxH * 0.35, L.maxH);
      const y = L.base - h;
      s.add(rect(x, y, w, h + 10, L.tone, `opacity="${L.op}"`));
      if (r.chance(0.25)) s.add(poly([[x, y], [x + w / 2, y - w * 0.35], [x + w, y]], L.tone, `opacity="${L.op}"`));
      if (L.win) {
        for (let wy = y + 14; wy < L.base - 14; wy += 22) {
          for (let wx = x + 10; wx < x + w - 14; wx += 18) {
            if (r.chance(0.35)) s.add(rect(wx, wy, 8, 11, brand.accent, `opacity="${f(r.range(0.25, 0.7))}"`));
          }
        }
      }
      x += w + r.range(4, 24);
    }
  }
  // ground band and left fade (profile header text sits on the left)
  s.add(rect(0, 488, 1600, 12, shade(brand.primary, -0.4)));
  s.add(rect(0, 0, 1600, 500, s.grad(linear([[0, shade(brand.primary, -0.35), 1], [0.32, shade(brand.primary, -0.35), 0.85], [0.55, shade(brand.primary, -0.35), 0]], { x2: 1, y2: 0 }))));
  return s.svg();
}

// ------------------------------------------------------------ documents

export function documentHtml({ title, holder, number, kind }) {
  const today = '2026';
  return `<!doctype html><html><head><meta charset="utf-8"><style>
  body{margin:0;font-family:'Segoe UI',Arial,sans-serif;color:#1f2933}
  .page{width:794px;height:1123px;position:relative;box-sizing:border-box;padding:70px 70px}
  .band{background:#b91c1c;color:#fff;font-weight:800;text-align:center;padding:14px;font-size:22px;letter-spacing:1px}
  h1{font-size:30px;margin:40px 0 8px}
  .sub{color:#6b7280;font-size:16px;margin-bottom:36px}
  table{width:100%;border-collapse:collapse;font-size:18px}
  td{border:1px solid #d1d5db;padding:12px 14px} td:first-child{width:38%;background:#f3f4f6;font-weight:600}
  .mark{position:absolute;left:0;top:420px;width:100%;text-align:center;font-size:150px;font-weight:900;color:rgba(185,28,28,.12);transform:rotate(-24deg)}
  .foot{position:absolute;bottom:60px;left:70px;right:70px;font-size:14px;color:#6b7280;border-top:1px solid #e5e7eb;padding-top:14px}
  </style></head><body><div class="page">
  <div class="band">DEMO BELGE — RESMÎ BELGE DEĞİLDİR</div>
  <h1>${escapeXml(title)} (temsili)</h1>
  <div class="sub">YUVA demo veri seti için üretilmiş örnek dosya. Hiçbir kurum tarafından düzenlenmemiştir.</div>
  <table>
  <tr><td>Belge türü</td><td>${escapeXml(kind)}</td></tr>
  <tr><td>Unvan / Ad Soyad</td><td>${escapeXml(holder)}</td></tr>
  <tr><td>Demo numara</td><td>${escapeXml(number)}</td></tr>
  <tr><td>Yıl</td><td>${today}</td></tr>
  <tr><td>Durum</td><td>Kurgusal — doğrulama amaçlı kullanılamaz</td></tr>
  </table>
  <div class="mark">DEMO</div>
  <div class="foot">Bu PDF yalnızca yerel geliştirme ortamında başvuru akışını göstermek için oluşturulmuştur. Gerçek kişi, firma veya resmî kayıt içermez.</div>
  </div></body></html>`;
}
