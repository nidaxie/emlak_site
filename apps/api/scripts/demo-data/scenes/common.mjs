// Shared SVG helpers for the synthetic demo images. Pure string builders,
// deterministic for a given seed.

export function rng(seed) {
  let h = 1779033703 ^ String(seed).length;
  for (const ch of String(seed)) {
    h = Math.imul(h ^ ch.charCodeAt(0), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  let a = h >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  next.range = (lo, hi) => lo + next() * (hi - lo);
  next.int = (lo, hi) => Math.floor(lo + next() * (hi - lo + 1));
  next.pick = (list) => list[Math.floor(next() * list.length)];
  next.chance = (p) => next() < p;
  return next;
}

export const f = (n) => (Math.round(n * 10) / 10).toString();
export const pts = (list) => list.map(([x, y]) => `${f(x)},${f(y)}`).join(' ');
export const poly = (list, fill, extra = '') => `<polygon points="${pts(list)}" fill="${fill}" ${extra}/>`;
export const rect = (x, y, w, h, fill, extra = '') =>
  `<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}" fill="${fill}" ${extra}/>`;
export const circle = (x, y, r, fill, extra = '') => `<circle cx="${f(x)}" cy="${f(y)}" r="${f(r)}" fill="${fill}" ${extra}/>`;
export const ellipse = (x, y, rx, ry, fill, extra = '') =>
  `<ellipse cx="${f(x)}" cy="${f(y)}" rx="${f(rx)}" ry="${f(ry)}" fill="${fill}" ${extra}/>`;
export const line = (x1, y1, x2, y2, stroke, w = 1, extra = '') =>
  `<line x1="${f(x1)}" y1="${f(y1)}" x2="${f(x2)}" y2="${f(y2)}" stroke="${stroke}" stroke-width="${w}" ${extra}/>`;
export const text = (x, y, value, { size = 20, fill = '#222', weight = 600, anchor = 'start', family = 'Segoe UI, Arial, sans-serif', extra = '' } = {}) =>
  `<text x="${f(x)}" y="${f(y)}" font-family="${family}" font-size="${size}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}" ${extra}>${escapeXml(value)}</text>`;

export function escapeXml(value) {
  return String(value).replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c]);
}

export function mix(a, b, t) {
  const pa = hex(a);
  const pb = hex(b);
  const c = pa.map((v, i) => Math.round(v + (pb[i] - v) * t));
  return `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}
export const shade = (color, t) => (t >= 0 ? mix(color, '#ffffff', t) : mix(color, '#000000', -t));
function hex(color) {
  const h = color.replace('#', '');
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
}

let gradientId = 0;
export function linear(stops, { x1 = 0, y1 = 0, x2 = 0, y2 = 1 } = {}) {
  const id = `g${++gradientId}`;
  const body = stops.map(([o, c, op = 1]) => `<stop offset="${o}" stop-color="${c}" stop-opacity="${op}"/>`).join('');
  return { id, def: `<linearGradient id="${id}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}">${body}</linearGradient>`, url: `url(#${id})` };
}
export function radial(stops, { cx = 0.5, cy = 0.5, r = 0.5 } = {}) {
  const id = `g${++gradientId}`;
  const body = stops.map(([o, c, op = 1]) => `<stop offset="${o}" stop-color="${c}" stop-opacity="${op}"/>`).join('');
  return { id, def: `<radialGradient id="${id}" cx="${cx}" cy="${cy}" r="${r}">${body}</radialGradient>`, url: `url(#${id})` };
}

// A scene collects defs and body parts.
export class Scene {
  constructor(width, height) {
    this.width = width;
    this.height = height;
    this.defs = [];
    this.parts = [];
  }
  grad(g) {
    this.defs.push(g.def);
    return g.url;
  }
  add(...items) {
    this.parts.push(...items);
    return this;
  }
  svg() {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${this.width}" height="${this.height}" viewBox="0 0 ${this.width} ${this.height}"><defs>${this.defs.join('')}<filter id="soft" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="6"/></filter><filter id="blur2"><feGaussianBlur stdDeviation="2"/></filter><filter id="blur12" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="12"/></filter></defs>${this.parts.join('')}</svg>`;
  }
}

export const SKIES = {
  day: ['#5fa8e8', '#a9d2f5', '#e6f2fb'],
  clear: ['#3d8fd8', '#8cc4ef', '#dcedf9'],
  golden: ['#6e9fd0', '#f3c98b', '#fbe5c4'],
  dusk: ['#1d2a52', '#5a4a7c', '#e49a6c'],
  haze: ['#9bbad6', '#cddcea', '#eef3f7'],
};

export function sky(scene, mood = 'day', horizon = scene.height * 0.5) {
  const [a, b, c] = SKIES[mood] ?? SKIES.day;
  const g = scene.grad(linear([[0, a], [0.65, b], [1, c]]));
  scene.add(rect(0, 0, scene.width, horizon + 4, g));
  if (mood === 'golden' || mood === 'dusk') {
    const sun = scene.grad(radial([[0, '#fff6d8', 0.95], [0.3, '#ffd59a', 0.55], [1, '#ffb070', 0]]));
    scene.add(circle(scene.width * 0.78, horizon - 40, 260, sun));
  } else {
    const sun = scene.grad(radial([[0, '#ffffff', 0.9], [0.25, '#fff7dc', 0.45], [1, '#ffffff', 0]]));
    scene.add(circle(scene.width * 0.82, horizon * 0.28, 200, sun));
  }
}

export function clouds(scene, r, count = 4, top = 40, bottom = 260) {
  for (let i = 0; i < count; i++) {
    const x = r.range(-100, scene.width);
    const y = r.range(top, bottom);
    const s = r.range(0.6, 1.4);
    const op = r.range(0.55, 0.85);
    let c = '';
    for (let k = 0; k < 5; k++) {
      c += ellipse(x + k * 46 * s, y + Math.sin(k * 1.7) * 8 * s, 60 * s, 26 * s, '#ffffff');
    }
    scene.add(`<g opacity="${op.toFixed(2)}" filter="url(#blur2)">${c}</g>`);
  }
}

export function hills(scene, r, horizon, colors = ['#9fb7a6', '#86a58f'], amp = 50) {
  colors.forEach((color, layer) => {
    const base = horizon - (colors.length - layer) * 10;
    const list = [[0, scene.height]];
    const step = 80;
    let phase = r.range(0, 6);
    for (let x = 0; x <= scene.width + step; x += step) {
      const y = base - Math.abs(Math.sin(x / 260 + phase)) * amp * (1 - layer * 0.3) - r.range(0, 12);
      list.push([x, y]);
    }
    list.push([scene.width, scene.height]);
    scene.add(poly(list, color));
    phase += 1;
  });
}

export function skyline(scene, r, horizon, color = '#9eb0c4', { count = 26, maxH = 140, domes = false } = {}) {
  let x = -20;
  let s = '';
  while (x < scene.width + 40) {
    const w = r.range(30, 80);
    const h = r.range(30, maxH);
    s += rect(x, horizon - h, w, h + 2, color);
    if (domes && r.chance(0.08)) {
      s += ellipse(x + w / 2, horizon - h, w * 0.45, w * 0.35, color);
      s += rect(x + w + 6, horizon - h - 70, 6, h + 70, color);
    }
    x += w + r.range(-6, 10);
  }
  scene.add(`<g opacity="0.75">${s}</g>`);
  void count;
}

// Round deciduous tree, front view.
export function tree(x, y, size, { color = '#4f8a4a', trunk = '#6b4f3a', r } = {}) {
  const dark = shade(color, -0.25);
  const light = shade(color, 0.22);
  let s = rect(x - size * 0.06, y - size * 0.75, size * 0.12, size * 0.75, trunk);
  s += ellipse(x, y + 2, size * 0.45, size * 0.1, '#000', 'opacity="0.18"');
  const blobs = [
    [0, -1.05, 0.55],
    [-0.32, -0.85, 0.4],
    [0.33, -0.86, 0.42],
    [-0.12, -1.3, 0.4],
    [0.18, -1.25, 0.38],
  ];
  for (const [dx, dy, rr] of blobs) s += circle(x + dx * size, y + dy * size, rr * size, dark);
  for (const [dx, dy, rr] of blobs) s += circle(x + dx * size - size * 0.05, y + dy * size - size * 0.06, rr * size * 0.82, color);
  s += circle(x - size * 0.18, y - size * 1.22, size * 0.2, light, 'opacity="0.8"');
  void r;
  return s;
}

export function cypress(x, y, size, color = '#2f5d3a') {
  return (
    ellipse(x, y + 2, size * 0.16, size * 0.05, '#000', 'opacity="0.18"') +
    `<path d="M${f(x)},${f(y - size * 1.9)} C${f(x + size * 0.22)},${f(y - size * 1.2)} ${f(x + size * 0.2)},${f(y - size * 0.3)} ${f(x)},${f(y)} C${f(x - size * 0.2)},${f(y - size * 0.3)} ${f(x - size * 0.22)},${f(y - size * 1.2)} ${f(x)},${f(y - size * 1.9)}Z" fill="${color}"/>` +
    `<path d="M${f(x)},${f(y - size * 1.85)} C${f(x - size * 0.12)},${f(y - size * 1.2)} ${f(x - size * 0.14)},${f(y - size * 0.4)} ${f(x - size * 0.02)},${f(y - size * 0.05)}" stroke="${shade(color, 0.25)}" stroke-width="${f(size * 0.05)}" fill="none" opacity="0.6"/>`
  );
}

export function palm(x, y, size) {
  let s = ellipse(x + size * 0.2, y + 2, size * 0.5, size * 0.08, '#000', 'opacity="0.15"');
  s += `<path d="M${f(x)},${f(y)} Q${f(x + size * 0.12)},${f(y - size * 0.9)} ${f(x + size * 0.05)},${f(y - size * 1.8)}" stroke="#8a6b4a" stroke-width="${f(size * 0.07)}" fill="none"/>`;
  const tx = x + size * 0.05;
  const ty = y - size * 1.8;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const ex = tx + Math.cos(a) * size * 0.7;
    const ey = ty + Math.sin(a) * size * 0.32 + size * 0.12;
    s += `<path d="M${f(tx)},${f(ty)} Q${f((tx + ex) / 2)},${f(ty - size * 0.25)} ${f(ex)},${f(ey)}" stroke="${i % 2 ? '#3f7d3a' : '#5a9a46'}" stroke-width="${f(size * 0.09)}" fill="none" stroke-linecap="round"/>`;
  }
  return s;
}

export function olive(x, y, size) {
  let s = ellipse(x, y + 2, size * 0.5, size * 0.1, '#000', 'opacity="0.15"');
  s += `<path d="M${f(x - size * 0.05)},${f(y)} C${f(x - size * 0.15)},${f(y - size * 0.4)} ${f(x + size * 0.1)},${f(y - size * 0.5)} ${f(x)},${f(y - size * 0.8)}" stroke="#6d5a45" stroke-width="${f(size * 0.11)}" fill="none"/>`;
  for (const [dx, dy, rr, c] of [
    [-0.35, -0.95, 0.35, '#7d9070'],
    [0.3, -0.95, 0.36, '#879a78'],
    [0, -1.2, 0.4, '#93a683'],
    [-0.1, -0.85, 0.3, '#728566'],
  ]) {
    s += ellipse(x + dx * size, y + dy * size, rr * size * 1.2, rr * size * 0.8, c);
  }
  return s;
}

export function bush(x, y, size, color = '#5a8f4e') {
  return (
    ellipse(x, y, size, size * 0.55, shade(color, -0.2)) +
    ellipse(x - size * 0.2, y - size * 0.12, size * 0.7, size * 0.42, color) +
    ellipse(x + size * 0.3, y - size * 0.05, size * 0.5, size * 0.35, shade(color, 0.12))
  );
}

export function watermark(scene, label = 'YUVA demo · sentetik görsel') {
  const w = label.length * 9.4 + 34;
  scene.add(
    `<g opacity="0.9">${rect(scene.width - w - 22, scene.height - 52, w, 34, '#0f172a', 'rx="17" opacity="0.55"')}${text(scene.width - w / 2 - 22, scene.height - 29, label, { size: 17, fill: '#ffffff', weight: 600, anchor: 'middle' })}</g>`,
  );
}

// Subtle film grain/vignette so flat shapes read less flat.
export function vignette(scene, strength = 0.35) {
  const g = scene.grad(radial([[0.55, '#000', 0], [1, '#000', strength]], { r: 0.75 }));
  scene.add(rect(0, 0, scene.width, scene.height, g));
}
