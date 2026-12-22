import { randomUUID } from 'node:crypto';
import type { PrismaService } from '../src/database/prisma/prisma.service';
import { TEST_CATALOG_SOURCE_ID } from './catalog-fixture';

// FAZ 7 / Paket 3 E2E fikstürü (yalnız emlak_test). Elle hesaplanabilir iki
// komşu pilot mahalle; gerçek veri içermez, yalnız kendi satırlarını siler.
//
//   FULL (32.50–32.52)      | PARTIAL (32.52–32.54)   lat 37.85–37.87
//   kent içi, 2 örnek nokta | kent dokusu dışında (market kapsamı yok)
//
// Hizmetler CENTER'ın ~100 m çevresindedir; FAR ~1,2 km uzaktadır. Bu yüzden
// FULL'da 500/750/1000 m eşikli türler %50, 2500/3000 m eşikliler %100 alır:
//   sağlık (100+50+50+100)/4 = 75, ulaşım (50+50+100)/3 = 66,67,
//   eğitim (50+50+100+50)/4 = 62,5, yeşil 50, günlük 50
//   → endeks 60,83 (yuva-nbh-access-v2; akaryakıt 3000 m, ibadethane 400 m).
export const CENTER = { latitude: 37.86, longitude: 32.51 } as const;
export const FAR = { latitude: 37.8685, longitude: 32.5185 } as const;
/** FULL poligonunda, PARTIAL sınırına ~9 m. */
export const EDGE = { latitude: 37.86, longitude: 32.5199 } as const;
export const IN_PARTIAL = { latitude: 37.86, longitude: 32.53 } as const;
/** Hiçbir pilot poligonda değil. */
export const OUTSIDE = { latitude: 37.95, longitude: 32.3 } as const;
export const FULL_SCORE = 60.83;

const VERSION = 'e2e-backend-map';
const PREFIX = 'e2e-p3-';

const MAPPING: Array<[string, string, string]> = [
  ['hospital', 'HEALTH_EMERGENCY', 'hospital'],
  ['clinic', 'HEALTH_EMERGENCY', 'primary_care'],
  ['pharmacy', 'HEALTH_EMERGENCY', 'pharmacy'],
  ['fire_station', 'HEALTH_EMERGENCY', 'emergency_station'],
  ['bus_stop', 'TRANSPORT', 'bus_stop'],
  ['fuel', 'TRANSPORT', 'fuel_station'],
  ['place_of_worship', 'EDUCATION_SOCIAL', 'worship_place'],
  ['school', 'EDUCATION_SOCIAL', 'school'],
  ['library', 'EDUCATION_SOCIAL', 'library'],
  ['park', 'GREEN_ENVIRONMENT', 'park'],
  ['playground', 'GREEN_ENVIRONMENT', 'playground'],
  ['supermarket', 'DAILY_NEEDS', 'grocery'],
  ['butcher', 'DAILY_NEEDS', 'grocery'],
  ['marketplace', 'DAILY_NEEDS', 'market'],
  ['bank', 'DAILY_NEEDS', 'banking'],
  ['police', 'NOT_IN_INDEX', 'police'],
];

export type NeighborhoodFixture = {
  cityId: string;
  districtId: string;
  fullId: string;
  partialId: string;
  sourceId: string;
  pois: Record<string, string>;
  addPoi: (
    key: string,
    category: string,
    point: { latitude: number; longitude: number },
    extra?: PoiExtra,
  ) => Promise<string>;
};
type PoiExtra = {
  externalId?: string;
  isActive?: boolean;
  canonicalPoiId?: string;
  attributes?: object;
  name?: string;
};

export async function installNeighborhoodFixture(
  prisma: PrismaService,
): Promise<NeighborhoodFixture> {
  await removeNeighborhoodFixture(prisma);
  const active = await prisma.poiCategoryMappingVersion.count({
    where: { isActive: true },
  });
  if (active > 0) throw new Error('emlak_test: beklenmeyen etkin eşleme');
  await prisma.poiCategoryMappingVersion.create({
    data: { version: VERSION, isActive: true, description: 'e2e' },
  });
  for (const [raw, category, type] of MAPPING) {
    await prisma.$executeRaw`
      INSERT INTO poi_category_mappings (version, "rawCategory", "analysisCategory", "serviceType", "includeInIndex", "osmTags", description)
      VALUES (${VERSION}, ${raw}, ${category}, ${type}, ${category !== 'NOT_IN_INDEX'}, '', 'e2e')`;
  }
  const city = await prisma.city.upsert({
    where: { name: 'Konya' },
    update: { sourceId: TEST_CATALOG_SOURCE_ID },
    create: { name: 'Konya', sourceId: TEST_CATALOG_SOURCE_ID },
  });
  const district = await prisma.district.upsert({
    where: { cityId_name: { cityId: city.id, name: 'Karatay' } },
    update: { sourceId: TEST_CATALOG_SOURCE_ID },
    create: {
      cityId: city.id,
      name: 'Karatay',
      sourceId: TEST_CATALOG_SOURCE_ID,
    },
  });
  const neighborhood = async (
    name: string,
    west: number,
    coreUrban: boolean,
    points: string,
    basis: string,
  ) => {
    const row = await prisma.neighborhood.create({
      data: {
        districtId: district.id,
        name: `${PREFIX}${name}`,
        sourceId: TEST_CATALOG_SOURCE_ID,
      },
    });
    await prisma.$executeRaw`
      INSERT INTO neighborhood_boundaries ("neighborhoodId", "osmFeatureId", "updatedAt", geometry, "areaM2")
      VALUES (${row.id}::uuid, ${PREFIX + name}, now(),
        ST_Multi(ST_MakeEnvelope(${west}::float8, 37.85, ${west + 0.02}::float8, 37.87, 4326)), 3900000)`;
    await prisma.$executeRaw`
      INSERT INTO neighborhood_sampling_inputs ("neighborhoodId", basis, "gridM", "usedStepM", "pointCount",
        "coreUrban", "settlementRepresentation", "settlementAreaM2", "settlementSource", "settlementLicense", points)
      SELECT ${row.id}::uuid, ${basis}, 250, 250, ST_NumGeometries(g), ${coreUrban}, 0.9, 500000, 'e2e', 'e2e', g
      FROM (SELECT ST_GeomFromText(${points}, 4326) AS g) x`;
    return row.id;
  };
  const fullId = await neighborhood(
    'Tam',
    32.5,
    true,
    `MULTIPOINT((${CENTER.longitude} ${CENTER.latitude}),(${FAR.longitude} ${FAR.latitude}))`,
    'SETTLEMENT',
  );
  const partialId = await neighborhood(
    'Kısmi',
    32.52,
    false,
    `MULTIPOINT((${IN_PARTIAL.longitude} ${IN_PARTIAL.latitude}))`,
    'SETTLEMENT',
  );
  const source = await prisma.neighborhoodDataSource.create({
    data: {
      sourceKey: `${PREFIX}source`,
      name: 'E2E hizmet kaynağı',
      provider: 'e2e',
      sourceUrl: 'https://example.test',
      license: 'CC-BY-4.0',
      lastFetchedAt: new Date('2026-12-01T00:00:00Z'),
    },
  });
  const pois: Record<string, string> = {};
  const addPoi: NeighborhoodFixture['addPoi'] = async (
    key,
    category,
    point,
    extra = {},
  ) => {
    const id = randomUUID();
    const name = extra.name ?? `E2E ${key}`;
    await prisma.$executeRaw`
      INSERT INTO neighborhood_pois (id, "sourceId", "externalId", category, name, latitude, longitude, "isActive",
        "updatedAt", "normalizedName", "isCanonical", "canonicalPoiId", "sourceAttributes")
      VALUES (${id}::uuid, ${source.id}::uuid, ${extra.externalId ?? `node/${id}`}, ${category}, ${name},
        ${point.latitude}, ${point.longitude}, ${extra.isActive ?? true}, now(), poi_normalize_name(${name}),
        ${!extra.canonicalPoiId}, ${extra.canonicalPoiId ?? null}::uuid, ${JSON.stringify(extra.attributes ?? {})}::jsonb)`;
    pois[key] = id;
    return id;
  };
  const near = (dx: number, dy = 0) => ({
    latitude: CENTER.latitude + dy,
    longitude: CENTER.longitude + dx,
  });
  await addPoi('hastane', 'hospital', IN_PARTIAL, { name: 'E2E Hastanesi' });
  await addPoi('asm', 'clinic', near(0.001), {
    externalId: 'kbb/aile-sagligi-2024/e2e',
  });
  await addPoi('eczane', 'pharmacy', near(0.001));
  await addPoi('itfaiye', 'fire_station', near(0, 0.001));
  await addPoi('durak', 'bus_stop', near(-0.001), {
    externalId: 'gtfs/e2e',
    attributes: { weekdayDepartures0719: 60 },
  });
  await addPoi('akaryakit', 'fuel', near(-0.002));
  await addPoi('ibadethane', 'place_of_worship', near(0, 0.002));
  await addPoi('ilkokul', 'school', near(0, -0.001), { name: 'E2E İlkokulu' });
  await addPoi('ortaokul', 'school', near(0.001, 0.001), {
    name: 'E2E Ortaokulu',
  });
  await addPoi('lise', 'school', near(-0.001, 0.001), { name: 'E2E Lisesi' });
  await addPoi('park', 'park', near(0.001, -0.001));
  await addPoi('oyun', 'playground', near(-0.001, -0.001));
  await addPoi('market', 'supermarket', near(0.0005));
  await addPoi('kasap', 'butcher', near(0.0004));
  await addPoi('pazar', 'marketplace', near(0.002), {
    externalId: 'kbb/pazar/e2e',
  });
  await addPoi('banka', 'bank', near(-0.0005));
  await addPoi('kutuphane', 'library', near(0.003));
  await addPoi('karakol', 'police', near(0.0001));
  // Sayılmaması gerekenler: tekrar kayıt ve kapalı tesis daha yakındır.
  await addPoi('eczane-tekrar', 'pharmacy', near(0.0002), {
    canonicalPoiId: pois.eczane,
  });
  await addPoi('eczane-kapali', 'pharmacy', near(0.0001), { isActive: false });
  return {
    cityId: city.id,
    districtId: district.id,
    fullId,
    partialId,
    sourceId: source.id,
    pois,
    addPoi,
  };
}

export async function removeNeighborhoodFixture(prisma: PrismaService) {
  await prisma.$executeRaw`
    DELETE FROM neighborhood_pois WHERE "canonicalPoiId" IS NOT NULL AND "sourceId" IN
      (SELECT id FROM neighborhood_data_sources WHERE "sourceKey" = ${`${PREFIX}source`})`;
  await prisma.$executeRaw`
    DELETE FROM neighborhood_pois WHERE "sourceId" IN
      (SELECT id FROM neighborhood_data_sources WHERE "sourceKey" = ${`${PREFIX}source`})`;
  await prisma.neighborhoodDataSource.deleteMany({
    where: { sourceKey: `${PREFIX}source` },
  });
  // Sınır, örnekleme girdisi ve analizler basamaklı silinir.
  await prisma.neighborhood.deleteMany({
    where: { name: { startsWith: PREFIX } },
  });
  await prisma.poiCategoryMapping.deleteMany({ where: { version: VERSION } });
  await prisma.poiCategoryMappingVersion.deleteMany({
    where: { version: VERSION },
  });
}
