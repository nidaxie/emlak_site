// Generates every synthetic demo asset from fixtures.mjs into IMAGE_DIR.
// Deterministic: same fixtures + same Chromium → same pictures.
// Usage (from apps/api): node scripts/demo-data/images.mjs [--only=listings,projects,plans,brands,docs]
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { LISTINGS, PROFESSIONALS, PROJECTS } from './fixtures.mjs';
import { IMAGE_DIR, args } from './lib/guard.mjs';
import { openRenderer } from './lib/render.mjs';
import * as ex from './scenes/exterior.mjs';
import * as inn from './scenes/interior.mjs';
import * as pl from './scenes/plans.mjs';

const W = 1600;
const H = 1067;

export const SCENE_FN = {
  aptExterior: (seed, v) => ex.aptExterior(seed, v),
  lowriseExterior: (seed, v) => ex.lowriseExterior(seed, v),
  house: (seed, v) => ex.houseExterior(seed, v),
  villa: (seed, v) => ex.villaExterior(seed, v),
  officeTower: (seed, v) => ex.officeTower(seed, v),
  living: (seed, v) => inn.livingRoom(seed, v),
  kitchen: (seed, v) => inn.kitchen(seed, v),
  bedroom: (seed, v) => inn.bedroom(seed, v),
  studio: (seed, v) => inn.studio(seed, v),
  office: (seed, v) => inn.officeInterior(seed, v),
  meeting: (seed, v) => inn.meetingRoom(seed, v),
  shop: (seed, v) => inn.shopFacade(seed, v),
  shopInterior: (seed) => inn.shopInterior(seed),
  street: (seed) => inn.streetView(seed),
  garden: (seed, v) => inn.gardenView(seed, v),
  pool: (seed, v) => inn.poolView(seed, v),
  balcony: (seed) => inn.balconyView(seed),
  land: (seed, v) => inn.landView(seed, v),
  landSign: (seed, v) => inn.landSign(seed, v),
};

const AMENITY_SCENE = {
  playground: (seed) => inn.gardenView(seed, 'lush'),
  walk: (seed) => inn.gardenView(seed, 'terrace'),
  pool: (seed, cfg) => inn.poolView(seed, cfg.palette === 'aegean' ? 'olive' : 'palm'),
  indoorpool: (seed) => inn.gardenView(seed, 'terrace'), // courtyard; the pool itself is indoors
};
const INTERIOR_FOR = { warm: 'cream', earth: 'walnut', green: 'sage', cool: 'grey', med: 'light', aegean: 'white' };

function listingSvg(listing, sceneKey, index) {
  const [name, variant] = sceneKey.split(':');
  const seed = `${listing.key}-${index}`;
  if (name === 'landAerial') {
    const a = listing.address;
    return inn.landAerial(seed, variant, `Ada ${a.cadastralBlock} / Parsel ${a.parcelNumber}`);
  }
  const fn = SCENE_FN[name];
  if (!fn) throw new Error(`Bilinmeyen sahne: ${sceneKey}`);
  return fn(seed, variant);
}

export function slug(value) {
  return value
    .toLocaleLowerCase('tr-TR')
    .replace(/[çğıöşü]/g, (c) => ({ ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u' })[c])
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

export const DOCS_FOR = {
  AGENT: [['TAX_CERTIFICATE', 'Vergi levhası'], ['AUTHORIZATION_CERTIFICATE', 'Taşınmaz ticareti yetki belgesi']],
  CONTRACTOR: [['TAX_CERTIFICATE', 'Vergi levhası'], ['CONTRACTOR_AUTHORIZATION_CERTIFICATE', 'Yapı müteahhitliği yetki belgesi']],
  CONSTRUCTION_COMPANY: [['TAX_CERTIFICATE', 'Vergi levhası'], ['CONTRACTOR_AUTHORIZATION_CERTIFICATE', 'Yapı müteahhitliği yetki belgesi'], ['SIGNATURE_CIRCULAR', 'İmza sirküleri']],
};

// Relative paths (inside IMAGE_DIR) used by seed.mjs.
export const paths = {
  listing: (key, i) => `listings/${key}-${i + 1}.jpg`,
  project: (key, i) => `projects/${key}-${i + 1}.jpg`,
  plan: (key, unitName) => `plans/${key}-${slug(unitName)}.png`,
  logo: (key) => `brands/${key}-logo.png`,
  cover: (key) => `brands/${key}-cover.jpg`,
  doc: (key, type) => `docs/${key}-${type.toLowerCase()}.pdf`,
};

async function main() {
  const a = args();
  const onlyArg = a.value("only");
  const only = onlyArg ? new Set(onlyArg.split(",")) : null;
  const want = (k) => !only || only.has(k);
  for (const d of ['listings', 'projects', 'plans', 'brands', 'docs']) mkdirSync(join(IMAGE_DIR, d), { recursive: true });
  const R = await openRenderer();
  const manifest = [];
  const save = (rel, buf, source) => {
    writeFileSync(join(IMAGE_DIR, rel), buf);
    manifest.push({ file: rel, bytes: buf.length, source });
  };
  try {
    if (want('listings')) {
      for (const l of LISTINGS) {
        for (const [i, sc] of l.scenes.entries()) {
          save(paths.listing(l.key, i), await R.image(listingSvg(l, sc, i), W, H, 'jpeg', 86), `sentetik SVG sahne ${sc}`);
        }
      }
    }
    if (want('projects')) {
      for (const p of PROJECTS) {
        const cfg = p.scenes;
        const shots = [
          ['render (gündüz)', ex.projectRender(`${p.key}-day`, cfg)],
          ['render (akşam)', ex.projectRender(`${p.key}-dusk`, cfg, { lit: 0.6, mood: 'dusk' })],
          ['vaziyet planı', ex.sitePlan(`${p.key}-plan`, cfg, p)],
          [cfg.amenity === 'indoorpool' ? 'peyzajlı avlu' : `ortak alan ${cfg.amenity}`, AMENITY_SCENE[cfg.amenity](`${p.key}-amenity`, cfg)],
          ['örnek iç mekân', inn.livingRoom(`${p.key}-interior`, INTERIOR_FOR[cfg.palette] ?? 'cream')],
        ];
        for (const [i, [label, svg]] of shots.entries()) save(paths.project(p.key, i), await R.image(svg, W, H, 'jpeg', 86), `sentetik ${label}`);
      }
    }
    if (want('plans')) {
      for (const p of PROJECTS) {
        for (const u of p.units) save(paths.plan(p.key, u.name), await R.image(pl.floorPlan(`${p.key}-${u.name}`, u, p), 1600, 1200, 'png'), 'sentetik temsili kat planı');
      }
    }
    if (want('brands')) {
      for (const pr of PROFESSIONALS.filter((x) => x.brand)) {
        const name = pr.companyName ?? `${pr.firstName} ${pr.lastName}`;
        save(paths.logo(pr.key), await R.image(pl.logo(pr.brand, name), 640, 640, 'png'), 'sentetik logo');
        save(paths.cover(pr.key), await R.image(pl.cover(`${pr.key}-cover`, pr.brand), 1600, 500, 'jpeg', 86), 'sentetik kapak');
      }
    }
    if (want('docs')) {
      for (const pr of PROFESSIONALS) {
        const holder = pr.companyName ?? `${pr.firstName} ${pr.lastName}`;
        for (const [type, title] of DOCS_FOR[pr.type]) {
          const number = type === 'TAX_CERTIFICATE' ? pr.taxNumber : (pr.licence ?? `DEMO-${pr.taxNumber}`);
          save(paths.doc(pr.key, type), await R.pdf(pl.documentHtml({ title, holder, number, kind: type })), 'sentetik DEMO PDF');
        }
      }
    }
  } finally {
    await R.close();
  }
  writeFileSync(join(IMAGE_DIR, 'manifest.json'), JSON.stringify({ generatedAt: new Date().toISOString(), files: manifest }, null, 2));
  console.log(`${manifest.length} dosya → ${IMAGE_DIR}`);
}

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}` || process.argv[1]?.endsWith('images.mjs')) {
  await main();
}
