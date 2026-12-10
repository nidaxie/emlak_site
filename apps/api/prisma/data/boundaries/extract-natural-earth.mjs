import { readFileSync, writeFileSync } from 'node:fs';
const [src, out] = process.argv.slice(2);
const fc = JSON.parse(readFileSync(src, 'utf8'));
const want = ['TUR', 'GRC', 'BGR', 'GEO', 'ARM', 'AZE', 'IRN', 'IRQ', 'SYR', 'CYP', 'CYN', 'CNM'];
const round = (c) => (typeof c[0] === 'number' ? [Number(c[0].toFixed(6)), Number(c[1].toFixed(6))] : c.map(round));
const features = fc.features
  .filter((f) => want.includes(f.properties.ADM0_A3))
  .map((f) => ({ type: 'Feature', properties: { code: f.properties.ADM0_A3, iso2: f.properties.ISO_A2_EH ?? f.properties.ISO_A2, name: f.properties.NAME_EN ?? f.properties.NAME }, geometry: { type: f.geometry.type, coordinates: round(f.geometry.coordinates) } }));
console.log(features.map((f) => f.properties.code + ':' + f.properties.iso2 + ':' + f.properties.name).join(', '));
writeFileSync(out, JSON.stringify({ type: 'FeatureCollection', source: 'Natural Earth 1:10m Admin 0 Countries v5.1.2 (public domain), https://www.naturalearthdata.com/ ; https://github.com/nvkelso/natural-earth-vector/tree/v5.1.2', features }));
