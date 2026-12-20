import { randomUUID } from 'node:crypto';
import { Test } from '@nestjs/testing';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/database/prisma/prisma.service';
import type { INestApplication } from '@nestjs/common';
import { SERVICE_TYPES } from '../src/modules/neighborhood-intelligence/analysis/service-access-scoring';
import { TEST_CATALOG_SOURCE_ID } from './catalog-fixture';

// FAZ 7 / Paket 2: poi_access_profile düzeltmeleri ve neighborhood_service_access.
// Boş bir bölgede (Tuz Gölü çevresi) sentetik tesislerle, yalnız emlak_test'te.
const LON = 33.4;
const LAT = 38.7;
const VERSION = 'e2e-access-map';

type Row = {
  scoringType: string;
  nearestName: string | null;
  nearestDistanceM: number | null;
  nearestOutsideOwnNeighborhood: boolean | null;
  counts: Record<string, number>;
  outsideCounts: Record<string, number> | null;
};
type Profile = {
  analysisCategory: string;
  nearestName: string | null;
  nearestDistanceM: number | null;
  count: number;
  outsideOwnNeighborhood: number | null;
};

describe('Neighborhood service access SQL (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const sourceId = randomUUID();
  let cityId = '';
  let districtId = '';
  let neighborhoodId = '';
  let ownVersion = false;

  const poi = async (
    name: string,
    category: string,
    dx: number,
    dy: number,
    extra: {
      externalId?: string;
      isActive?: boolean;
      canonicalPoiId?: string;
      neighborhoodId?: string;
      attributes?: object;
    } = {},
  ) => {
    const id = randomUUID();
    await prisma.$executeRawUnsafe(
      `INSERT INTO neighborhood_pois (id, "sourceId", "externalId", category, name, latitude, longitude, "isActive",
         "updatedAt", "normalizedName", "isCanonical", "canonicalPoiId", "neighborhoodId", "sourceAttributes")
       VALUES ($1::uuid, $2::uuid, $3, $4, $5, $6, $7, $8, now(), poi_normalize_name($5), $9::uuid IS NULL, $9::uuid, $10::uuid, $11::jsonb)`,
      id,
      sourceId,
      extra.externalId ?? `node/${id}`,
      category,
      name,
      LAT + dy,
      LON + dx,
      extra.isActive ?? true,
      extra.canonicalPoiId ?? null,
      extra.neighborhoodId ?? null,
      JSON.stringify(extra.attributes ?? {}),
    );
    return id;
  };
  const access = async (dx = 0, dy = 0) => {
    const rows = await prisma.$queryRawUnsafe<Row[]>(
      'SELECT * FROM neighborhood_service_access($1::float8, $2::float8)',
      LON + dx,
      LAT + dy,
    );
    return Object.fromEntries(rows.map((r) => [r.scoringType, r]));
  };
  const profile = async (category: string, dx = 0, dy = 0) =>
    (
      await prisma.$queryRawUnsafe<Profile[]>(
        'SELECT * FROM poi_access_profile($1::float8, $2::float8, ARRAY[1000])',
        LON + dx,
        LAT + dy,
      )
    ).find((r) => r.analysisCategory === category)!;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);

    // Yarıda kesilmiş önceki koşudan kalan sürüm
    for (const t of ['mappings', 'mapping_versions'])
      await prisma.$executeRawUnsafe(
        `DELETE FROM poi_category_${t} WHERE version = $1`,
        VERSION,
      );
    const active = await prisma.$queryRawUnsafe<unknown[]>(
      'SELECT 1 FROM poi_category_mapping_versions WHERE "isActive"',
    );
    if (active.length === 0) {
      ownVersion = true;
      await prisma.$executeRawUnsafe(
        `INSERT INTO poi_category_mapping_versions (version, "isActive", description) VALUES ($1, true, 'e2e')`,
        VERSION,
      );
      for (const [raw, cat, type] of [
        ['hospital', 'HEALTH_EMERGENCY', 'hospital'],
        ['pharmacy', 'HEALTH_EMERGENCY', 'pharmacy'],
        ['clinic', 'HEALTH_EMERGENCY', 'primary_care'],
        ['bus_stop', 'TRANSPORT', 'bus_stop'],
        ['school', 'EDUCATION_SOCIAL', 'school'],
        ['butcher', 'DAILY_NEEDS', 'grocery'],
        ['supermarket', 'DAILY_NEEDS', 'grocery'],
        ['police', 'NOT_IN_INDEX', 'police'],
      ])
        await prisma.$executeRawUnsafe(
          `INSERT INTO poi_category_mappings (version, "rawCategory", "analysisCategory", "serviceType", "includeInIndex", "osmTags", description)
           VALUES ($1, $2, $3, $4, $3 <> 'NOT_IN_INDEX', '', 'e2e')`,
          VERSION,
          raw,
          cat,
          type,
        );
    }
    await prisma.$executeRawUnsafe(
      `INSERT INTO neighborhood_data_sources (id, "sourceKey", name, provider, "sourceUrl", license, "isActive", "updatedAt")
       VALUES ($1::uuid, $2, 'e2e access', 'e2e', 'https://example.test', 'e2e', true, now())`,
      sourceId,
      `e2e-access-${sourceId}`,
    );
    const city = await prisma.city.create({
      data: {
        name: `AccessE2E ${sourceId.slice(0, 8)}`,
        sourceId: TEST_CATALOG_SOURCE_ID,
      },
    });
    cityId = city.id;
    const district = await prisma.district.create({
      data: { cityId, name: 'AccessE2E', sourceId: TEST_CATALOG_SOURCE_ID },
    });
    districtId = district.id;
    const nb = await prisma.neighborhood.create({
      data: { districtId, name: 'AccessE2E', sourceId: TEST_CATALOG_SOURCE_ID },
    });
    neighborhoodId = nb.id;
    // Mahalle: nokta çevresinde ±0,004° kare (~±350–440 m)
    await prisma.$executeRawUnsafe(
      `INSERT INTO neighborhood_boundaries (id, "neighborhoodId", "osmFeatureId", geometry, source, "sourceLicense", "lastVerifiedAt", "updatedAt")
       VALUES (gen_random_uuid(), $1::uuid, $2, ST_Multi(ST_MakeEnvelope($3, $4, $5, $6, 4326)), 'e2e', 'e2e', now(), now())`,
      neighborhoodId,
      `e2e-${sourceId}`,
      LON - 0.004,
      LAT - 0.004,
      LON + 0.004,
      LAT + 0.004,
    );
  });

  afterEach(async () => {
    await prisma.$executeRawUnsafe(
      'DELETE FROM neighborhood_pois WHERE "sourceId" = $1::uuid',
      sourceId,
    );
  });

  afterAll(async () => {
    await prisma.$executeRawUnsafe(
      'DELETE FROM neighborhood_boundaries WHERE "neighborhoodId" = $1::uuid',
      neighborhoodId,
    );
    await prisma.neighborhood.delete({ where: { id: neighborhoodId } });
    await prisma.district.delete({ where: { id: districtId } });
    await prisma.city.delete({ where: { id: cityId } });
    await prisma.$executeRawUnsafe(
      'DELETE FROM neighborhood_data_sources WHERE id = $1::uuid',
      sourceId,
    );
    if (ownVersion) {
      await prisma.$executeRawUnsafe(
        'DELETE FROM poi_category_mappings WHERE version = $1',
        VERSION,
      );
      await prisma.$executeRawUnsafe(
        'DELETE FROM poi_category_mapping_versions WHERE version = $1',
        VERSION,
      );
    }
    await app.close();
  });

  it('returns exactly the configured scoring types', async () => {
    const rows = await access();
    const key = (t: string, c: string) => `${c}/${t}`;
    const types = await prisma.$queryRawUnsafe<
      Array<{ scoringType: string; analysisCategory: string }>
    >(
      'SELECT "scoringType", "analysisCategory" FROM neighborhood_service_access($1::float8, $2::float8)',
      LON,
      LAT,
    );
    expect(
      types.map((r) => key(r.scoringType, r.analysisCategory)).sort(),
    ).toEqual(SERVICE_TYPES.map((s) => key(s.type, s.category)).sort());
    expect(rows.pharmacy.nearestDistanceM).toBeNull();
    expect(rows.pharmacy.counts).toEqual({ '500': 0, '1000': 0, '2000': 0 });
  });

  it('orders the nearest facility by true geodesic distance', async () => {
    // Küre üzerindeki KNN'in elipsoitle ayrıştığı durum: kuzey/güney
    // yönündeki mesafe kürede doğu/batıya göre farklı ölçeklenir. Çift,
    // elipsoitte birkaç metre ayrışacak biçimde kurulur.
    const [{ east, north }] = await prisma.$queryRawUnsafe<
      Array<{ east: number; north: number }>
    >(
      `SELECT ST_X(ST_Project(p, 5000, radians(90))::geometry) - $1 AS east,
              ST_Y(ST_Project(p, 4995, 0)::geometry) - $2 AS north
       FROM (SELECT ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography p) x`,
      LON,
      LAT,
    );
    await poi('Dogu Eczanesi', 'pharmacy', east, 0);
    await poi('Kuzey Eczanesi', 'pharmacy', 0, north);
    const truth = await prisma.$queryRawUnsafe<
      Array<{ name: string; d: number }>
    >(
      `SELECT name, ST_Distance(location, ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography) d
       FROM neighborhood_pois WHERE "sourceId" = $3::uuid ORDER BY 2`,
      LON,
      LAT,
      sourceId,
    );
    const p = await profile('HEALTH_EMERGENCY');
    expect(p.nearestName).toBe(truth[0].name);
    expect(p.nearestDistanceM).toBeCloseTo(truth[0].d, 6);
    const a = await access();
    expect(a.pharmacy.nearestName).toBe(truth[0].name);
    expect(a.pharmacy.nearestDistanceM).toBeCloseTo(truth[0].d, 6);
  });

  it('ignores duplicates, inactive and not-in-index records', async () => {
    const canonical = await poi('Merkez Eczanesi', 'pharmacy', 0.002, 0);
    const before = (await access()).pharmacy;
    await poi('Merkez Eczanesi', 'pharmacy', 0.0001, 0, {
      canonicalPoiId: canonical,
    });
    await poi('Kapali Eczane', 'pharmacy', 0.0002, 0, { isActive: false });
    await poi('Karakol', 'police', 0.0001, 0);
    expect((await access()).pharmacy).toEqual(before);
    expect(before.counts['500']).toBe(1);
    expect((await profile('HEALTH_EMERGENCY')).count).toBe(1);
  });

  it('counts services across the boundary by polygon, not by stored id', async () => {
    await poi('Ic', 'pharmacy', 0.001, 0); // kayıtlı mahalle yok, poligonda içeride
    await poi('Dis', 'pharmacy', 0.006, 0, { neighborhoodId }); // kayıt yanlış, poligonda dışarıda
    const a = (await access()).pharmacy;
    expect(a.counts['1000']).toBe(2);
    expect(a.outsideCounts!['1000']).toBe(1);
    expect(a.nearestOutsideOwnNeighborhood).toBe(false);
    expect((await profile('HEALTH_EMERGENCY')).outsideOwnNeighborhood).toBe(1);
  });

  it('returns unknown instead of "outside" when the point has no polygon', async () => {
    await poi('Yakin', 'pharmacy', 0.021, 0);
    const a = (await access(0.02)).pharmacy;
    expect(a.counts['500']).toBe(1);
    expect(a.outsideCounts).toBeNull();
    expect(a.nearestOutsideOwnNeighborhood).toBeNull();
    expect(
      (await profile('HEALTH_EMERGENCY', 0.02)).outsideOwnNeighborhood,
    ).toBeNull();
  });

  it('maps records to scoring types', async () => {
    await poi('Merkez Semt Polikliniği', 'hospital', 0.0001, 0);
    await poi('Devlet Hastanesi', 'hospital', 0.003, 0);
    await poi('Özel Klinik', 'clinic', 0.0001, 0);
    await poi('1 Nolu ASM', 'clinic', 0.002, 0, {
      externalId: `kbb/aile-sagligi-2024/${sourceId}`,
    });
    await poi('Seyrek', 'bus_stop', 0.0005, 0, {
      externalId: `gtfs/a-${sourceId}`,
      attributes: { weekdayDepartures0719: 47 },
    });
    await poi('Sık', 'bus_stop', 0.0015, 0, {
      externalId: `gtfs/b-${sourceId}`,
      attributes: { weekdayDepartures0719: 48 },
    });
    await poi('Atatürk İlkokulu ve Ortaokulu', 'school', 0.001, 0);
    await poi('Kasap', 'butcher', 0.0001, 0);
    await poi('Market', 'supermarket', 0.001, 0);
    const a = await access();
    expect(a.hospital.nearestName).toBe('Devlet Hastanesi');
    expect(a.family_health_center.nearestName).toBe('1 Nolu ASM');
    expect(a.transit_stop.nearestName).toBe('Seyrek');
    expect(a.frequent_transit_stop.nearestName).toBe('Sık');
    expect(a.primary_school.counts['500']).toBe(1);
    expect(a.middle_school.counts['500']).toBe(1);
    expect(a.high_school.counts['500']).toBe(0);
    expect(a.grocery.nearestName).toBe('Market');
  });

  it('gives different values for different points of one neighborhood', async () => {
    await poi('Eczane', 'pharmacy', 0.003, 0.003);
    const [p, r] = [await access(0.002, 0.002), await access(-0.003, -0.003)];
    expect(p.pharmacy.nearestDistanceM!).toBeLessThan(
      r.pharmacy.nearestDistanceM!,
    );
    expect(p.pharmacy.counts['500']).toBe(1);
    expect(r.pharmacy.counts['500']).toBe(0);
    // Yeni tesis eklemek erişimi azaltmaz.
    await poi('Yeni Eczane', 'pharmacy', -0.003, -0.002);
    const after = (await access(-0.003, -0.003)).pharmacy;
    expect(after.nearestDistanceM!).toBeLessThan(r.pharmacy.nearestDistanceM!);
  });
});
