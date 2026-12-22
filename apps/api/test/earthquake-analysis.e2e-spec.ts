import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { PrismaService } from '../src/database/prisma/prisma.service';
import { DeveloperProfileType, Role } from '../src/generated/prisma/enums';
import { EarthquakeAnalysisService } from '../src/modules/hazards/earthquake-analysis.service';
import { HazardDataVersionService } from '../src/modules/hazards/hazard-data-version.service';
import { LocationAnalysisService } from '../src/modules/spatial/location-analysis.service';
import { LocationSubjectService } from '../src/modules/spatial/location-subject.service';
import { SpatialQueryService } from '../src/modules/spatial/spatial-query.service';
import { TEST_CATALOG_SOURCE_ID } from './catalog-fixture';
import {
  installHazardFixture,
  NO_PGA,
  P,
  P2,
  removeHazardFixture,
} from './hazard-fixture';
import {
  confirmTestLocation,
  TEST_STRUCTURED_ADDRESS,
} from './strict-location';

// FAZ 6 / Paket 2: deprem analiz motoru, yaşam döngüsü ve güvenlik.
const password = 'password123';
const prefix = 'faz6p2-';
const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);

describe('Earthquake analysis engine (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let eventIds: Record<string, string> = {};
  let engine: EarthquakeAnalysisService;
  let origin = '';
  let sequence = 0;
  const boundaryIds: string[] = [];

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    engine = app.get(EarthquakeAnalysisService);
    origin = app
      .get(ConfigService)
      .getOrThrow<string>('CORS_ORIGIN')
      .split(',')[0]
      .trim();
    await cleanupUsers();
    eventIds = (await installHazardFixture(prisma)).eventIds;
    app.get(HazardDataVersionService).invalidate();
  });

  afterAll(async () => {
    if (prisma) {
      await engine?.drain();
      try {
        await cleanupUsers();
        await prisma.$executeRawUnsafe(
          `DELETE FROM neighborhood_boundaries WHERE "osmFeatureId" LIKE $1`,
          `${prefix}%`,
        );
      } finally {
        await removeHazardFixture(prisma);
      }
    }
    await app?.close();
  });

  // ------------------------------------------------------------ helpers

  // Bireysel ilanlar kullanıcıyla basamaklı silinmez: önce ilanlar.
  async function cleanupUsers() {
    await prisma.property.deleteMany({
      where: {
        OR: [
          { ownerUser: { email: { startsWith: prefix } } },
          { agentProfile: { user: { email: { startsWith: prefix } } } },
          { developerProfile: { user: { email: { startsWith: prefix } } } },
        ],
      },
    });
    await prisma.user.deleteMany({ where: { email: { startsWith: prefix } } });
  }

  const http = () => request(app.getHttpServer());
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  const unique = (name: string) => {
    sequence += 1;
    return `${name}${Date.now()}${sequence}`;
  };

  async function account(role: Role = Role.USER) {
    const email = `${unique(prefix)}@example.com`;
    expect(
      (await http().post('/api/v1/auth/register').send({ email, password }))
        .status,
    ).toBe(201);
    if (role !== Role.USER) {
      await prisma.user.update({ where: { email }, data: { role } });
    }
    const login = await http()
      .post('/api/v1/auth/login')
      .set('Origin', origin)
      .send({ email, password });
    expect(login.status).toBe(200);
    const body = obj(login.body);
    return {
      email,
      token: str(body.accessToken),
      userId: str(obj(body.user).id),
    };
  }

  async function agent() {
    const a = await account(Role.AGENT);
    await prisma.agentProfile.create({
      data: {
        userId: a.userId,
        slug: unique(prefix),
        companyName: 'P2 Emlak',
        phone: '+905551110000',
        email: a.email,
        taxNumber: '1234567890',
        city: 'Konya',
        district: 'Selcuklu',
        address: 'Ofis adresi 1',
      },
    });
    return a;
  }

  async function developer(type: DeveloperProfileType) {
    const a = await account(
      type === DeveloperProfileType.CONTRACTOR
        ? Role.CONTRACTOR
        : Role.CONSTRUCTION_COMPANY,
    );
    await prisma.developerProfile.create({
      data: {
        userId: a.userId,
        profileType: type,
        slug: unique(prefix),
        displayName: 'P2 Yapi',
        legalName: 'P2 Yapi Ltd',
        phone: '+905551110000',
        email: a.email,
        taxNumber: '12345678901',
        contractorLicenseNumber: 'YB-42/1001',
        city: 'Konya',
        district: 'Selcuklu',
        address: 'Ofis adresi 1',
      },
    });
    return a;
  }

  async function place() {
    const city = await prisma.city.upsert({
      where: { name: 'Konya' },
      update: { sourceId: TEST_CATALOG_SOURCE_ID },
      create: { name: 'Konya', sourceId: TEST_CATALOG_SOURCE_ID },
    });
    const district = await prisma.district.upsert({
      where: { cityId_name: { cityId: city.id, name: 'Selcuklu' } },
      update: { sourceId: TEST_CATALOG_SOURCE_ID },
      create: {
        cityId: city.id,
        name: 'Selcuklu',
        sourceId: TEST_CATALOG_SOURCE_ID,
      },
    });
    const neighborhood = await prisma.neighborhood.upsert({
      where: { districtId_name: { districtId: district.id, name: 'Yazir' } },
      update: { sourceId: TEST_CATALOG_SOURCE_ID },
      create: {
        districtId: district.id,
        name: 'Yazir',
        sourceId: TEST_CATALOG_SOURCE_ID,
      },
    });
    return {
      cityId: city.id,
      districtId: district.id,
      neighborhoodId: neighborhood.id,
    };
  }

  const listingBody = () => ({
    title: 'Deprem Analizi Test Ilani',
    description: 'Genis ve aydinlik bir daire. Okula yakin.',
    listingType: 'SALE',
    propertyType: 'APARTMENT',
    price: '4250000.50',
    grossAreaM2: '145.00',
    netAreaM2: '125.00',
    rooms: 3,
    livingRooms: 1,
    buildingAge: 5,
    floor: 4,
    totalFloors: 8,
    heatingType: 'COMBI',
    ...TEST_STRUCTURED_ADDRESS,
  });

  /** Taslak + görsel + konum onayı; publish=true ise yayınlar. */
  async function listing(
    base: string,
    token: string,
    point: { latitude: number; longitude: number } = P,
    publish = true,
  ) {
    const created = await http()
      .post(base)
      .set(auth(token))
      .send({ ...listingBody(), ...(await place()) });
    expect(created.status).toBe(201);
    const id = str(obj(created.body).id);
    expect(
      (
        await http()
          .post(`${base}/${id}/images`)
          .set(auth(token))
          .attach('file', jpeg, {
            filename: 'c.jpg',
            contentType: 'image/jpeg',
          })
      ).status,
    ).toBe(201);
    await confirmTestLocation(app.getHttpServer(), prisma, base, id, token, {
      point,
    });
    if (publish) {
      const published = await http()
        .post(`${base}/${id}/publish`)
        .set(auth(token));
      expect([200, 201]).toContain(published.status);
    }
    return id;
  }

  async function project(token: string, point = P) {
    const draft = await http()
      .post('/api/v1/projects')
      .set(auth(token))
      .send({
        name: 'P2 Park Evleri',
        projectType: 'RESIDENTIAL_PROJECT',
        shortDescription: 'Bahceli site',
        description: 'Sosyal tesisli, yesil alanli yeni konut projesi.',
        ...TEST_STRUCTURED_ADDRESS,
        constructionStatus: 'UNDER_CONSTRUCTION',
        startDate: '2026-01-15',
        deliveryDate: '2027-12-31',
        blockCount: 3,
        amenities: ['SECURITY'],
        ...(await place()),
      });
    expect(draft.status).toBe(201);
    const id = str(obj(draft.body).id);
    expect(
      (
        await http()
          .post(`/api/v1/projects/${id}/unit-types`)
          .set(auth(token))
          .send({
            name: '2+1 Daire',
            rooms: 2,
            livingRooms: 1,
            grossAreaMinM2: '95',
            grossAreaMaxM2: '110',
            netAreaMinM2: '80',
            netAreaMaxM2: '95',
            totalUnits: 20,
            availableUnits: 8,
            minPrice: '1000000',
            maxPrice: '1400000',
          })
      ).status,
    ).toBe(201);
    expect(
      (
        await http()
          .post(`/api/v1/projects/${id}/images`)
          .set(auth(token))
          .attach('file', jpeg, {
            filename: 'p.jpg',
            contentType: 'image/jpeg',
          })
      ).status,
    ).toBe(201);
    await confirmTestLocation(
      app.getHttpServer(),
      prisma,
      '/api/v1/projects',
      id,
      token,
      { target: 'project', point },
    );
    expect(
      (await http().post(`/api/v1/projects/${id}/publish`).set(auth(token)))
        .status,
    ).toBe(201);
    return id;
  }

  async function record(kind: 'property' | 'project', id: string) {
    return app.get(LocationAnalysisService).find('EARTHQUAKE', kind, id);
  }

  const analysisUrl = (kind: 'properties' | 'projects', id: string) =>
    `/api/v1/hazards/${kind}/${id}/earthquake-analysis`;

  // -------------------------------------------------------------- tests

  it('analyses a USER listing automatically after publishing (known values)', async () => {
    const user = await account();
    const id = await listing('/api/v1/user-properties', user.token);
    await engine.drain();

    const stored = await record('property', id);
    expect(stored?.status).toBe('COMPLETED');
    expect(stored?.attempts).toBe(1);
    expect(stored?.score).toBe(31);
    expect(stored?.scoreClass).toBe('LOW');

    const res = await http().get(analysisUrl('properties', id));
    expect(res.status).toBe(200);
    const body = obj(res.body);
    expect(body.status).toBe('COMPLETED');
    expect(body.statusLabel).toBe('Tamamlandı');
    const hazard = obj(body.relativeHazard);
    expect(hazard.score).toBe(31);
    expect(obj(hazard.hazardClass).label).toBe('Düşük');
    expect(hazard.pga).toBeCloseTo(0.32, 6);
    expect(obj(hazard.rank)).toEqual({ below: 31, equal: 1, total: 100 });
    expect(hazard.officialClassification).toBe(false);
    // Okuma yeniden hesaplamaz.
    expect((await record('property', id))?.attempts).toBe(1);
  });

  it('returns TDTH values, distinct nearest faults and cumulative history', async () => {
    const user = await account();
    const id = await listing('/api/v1/user-properties', user.token);
    await engine.drain();
    const res = await http().get(`${analysisUrl('properties', id)}/details`);
    expect(res.status).toBe(200);
    const body = obj(res.body);

    const tdth = obj(body.tdth);
    const values = arr(tdth.values).map(obj);
    expect(values).toHaveLength(16);
    expect(tdth.complete).toBe(true);
    const pgaDd2 = values.find(
      (v) => v.parameter === 'PGA' && v.designLevel === 'DD-2',
    );
    expect(pgaDd2?.value).toBeCloseTo(0.32, 4);
    expect(pgaDd2?.unit).toBe('g');
    const pgaDd1 = values.find(
      (v) => v.parameter === 'PGA' && v.designLevel === 'DD-1',
    );
    expect(pgaDd1?.returnPeriodYears).toBe(2475);
    expect(pgaDd1?.value).toBeCloseTo(0.512, 4);
    expect(String(tdth.referenceSoil)).toContain('760');

    const nearest = arr(obj(body.faults).nearest).map(obj);
    expect(nearest.map((f) => f.faultName)).toEqual([
      'E2E A FAYI',
      'E2E B FAYI',
      'E2E C FAYI',
    ]);
    // Meridyen yayı (WGS84, φ≈37.92°): 0.1° = 11.099 km; 0.2° G ≈ 22.19 km.
    expect(num(nearest[0].distanceKm)).toBeCloseTo(11.099, 1);
    expect(nearest[0].segmentName).toBe('A1 Segmenti');
    expect(nearest[0].segmentCount).toBe(2);
    expect(num(nearest[1].distanceKm)).toBeGreaterThan(22.1);
    expect(num(nearest[1].distanceKm)).toBeLessThan(22.3);
    expect(nearest[2].faultNo).toBeNull();
    // '' ve '<Null>' FAY_NO'lu segmentler ada göre tek fay sayılır.
    expect(nearest[2].segmentCount).toBe(2);
    expect(nearest[2].segmentName).toBeNull();

    const history = obj(body.history);
    expect(history.radiiCumulative).toBe(true);
    const radii = arr(history.radii).map(obj);
    expect(radii.map((r) => [r.radiusKm, r.total, r.comparableTotal])).toEqual([
      [10, 2, 1],
      [25, 4, 3],
      [50, 5, 4],
    ]);
    const r50 = radii[2];
    expect(obj(r50.largest).magnitude).toBe(5.1);
    expect(num(obj(r50.largest).distanceKm)).toBeCloseTo(20, 0);
    const windows = arr(radii[0].windows).map(obj);
    expect(windows.map((w) => [w.years, w.total])).toEqual([
      [1, 1],
      [5, 2],
      [10, 2],
      [30, 2],
    ]);
    expect(obj(radii[0].sources)).toEqual({
      afadOnly: 1,
      usgsOnly: 0,
      afadAndUsgs: 1,
    });
    // e7 (kanonik olmayan kopya) hiçbir sayıma girmez.
    const yearly = arr(history.yearly).map(obj);
    expect(yearly.find((y) => y.year === 2026)?.r50).toBe(1);
  });

  it('returns scoped history (radius × period × magnitude) without changing the score', async () => {
    const owner = await account();
    const id = await listing('/api/v1/user-properties', owner.token);
    await engine.drain();
    const before = await http().get(`${analysisUrl('properties', id)}/details`);
    expect(before.status).toBe(200);
    const score = obj(obj(before.body).relativeHazard).score;
    const radii = arr(obj(obj(before.body).history).radii).map(obj);

    const scoped = async (query: string) => {
      const res = await http().get(
        `${analysisUrl('properties', id)}/history${query}`,
      );
      expect(res.status).toBe(200);
      return obj(res.body);
    };
    // Varsayılan kapsam: 50 km, son 10 yıl, M ≥ 3 (e1 4,0 ve e3 3,5).
    const def = await scoped('');
    expect(def.scope).toMatchObject({
      radiusKm: 50,
      years: 10,
      minMagnitude: 3,
    });
    const summary = obj(def.summary);
    expect(summary.total).toBe(2);
    expect(obj(summary.largest).magnitude).toBe(4);
    expect(arr(def.events)).toHaveLength(2);
    expect(def.eventsTruncated).toBe(false);
    // Kayıtlı analizin 50 km / 10 yıl / M≥3 penceresiyle aynı sayı.
    const w10 = arr(radii[2].windows)
      .map(obj)
      .find((w) => w.years === 10);
    expect(w10?.comparableTotal).toBe(summary.total);
    // e7 (kanonik olmayan kopya) sayılmaz; olaylar büyüklüğe göre sıralı.
    expect(arr(def.events).map((e) => obj(e).magnitude)).toEqual([4, 3.5]);

    // 25 km, 30 yıl, tüm büyüklükler: e1, e2, e3, e4.
    const wide = obj(
      (await scoped('?radiusKm=25&years=30&minMagnitude=0')).summary,
    );
    expect(wide.total).toBe(4);
    expect(obj(wide.largest).magnitude).toBe(5.1);
    expect(
      arr(wide.magnitudeBins)
        .map(obj)
        .reduce((n, b) => n + num(b.count), 0),
    ).toBe(4);
    expect(
      arr(wide.yearly)
        .map(obj)
        .map((y) => [y.year, y.count]),
    ).toEqual([
      [2000, 1],
      [2020, 1],
      [2025, 1],
      [2026, 1],
    ]);
    // M ≥ 5, 50 km, 30 yıl: yalnız e4.
    expect(
      obj((await scoped('?radiusKm=50&years=30&minMagnitude=5')).summary).total,
    ).toBe(1);
    // 10 km, son 1 yıl: e1.
    expect(
      obj((await scoped('?radiusKm=10&years=1&minMagnitude=0')).summary).total,
    ).toBe(1);

    // Desteklenmeyen değerler reddedilir.
    for (const bad of ['?radiusKm=30', '?years=2', '?minMagnitude=2.5']) {
      const res = await http().get(
        `${analysisUrl('properties', id)}/history${bad}`,
      );
      expect([bad, res.status]).toEqual([bad, 400]);
    }

    // Filtreler skoru değiştirmez.
    const after = await http().get(analysisUrl('properties', id));
    expect(obj(obj(after.body).relativeHazard).score).toBe(score);
    expect((await record('property', id))?.attempts).toBe(1);
  });

  it('lists analyses for ADMIN only', async () => {
    const owner = await account();
    const id = await listing('/api/v1/user-properties', owner.token);
    await engine.drain();
    const url = '/api/v1/hazards/admin/earthquake-analysis/analyses';
    expect((await http().get(url)).status).toBe(401);
    expect((await http().get(url).set(auth(owner.token))).status).toBe(403);
    const admin = await account(Role.ADMIN);
    const res = await http()
      .get(`${url}?kind=property&limit=100`)
      .set(auth(admin.token));
    expect(res.status).toBe(200);
    const row = arr(obj(res.body).items)
      .map(obj)
      .find((item) => item.subjectId === id);
    expect(row).toMatchObject({
      kind: 'property',
      status: 'COMPLETED',
      statusLabel: 'Tamamlandı',
    });
    expect(num(row?.score)).toBe(31);
    const completed = await http()
      .get(`${url}?status=COMPLETED&limit=100`)
      .set(auth(admin.token));
    expect(
      arr(obj(completed.body).items)
        .map(obj)
        .some((i) => i.subjectId === id),
    ).toBe(true);
    expect(
      (await http().get(`${url}?status=WRONG`).set(auth(admin.token))).status,
    ).toBe(400);
  });

  it('analyses AGENT, CONTRACTOR and CONSTRUCTION_COMPANY listings', async () => {
    const a = await agent();
    const c = await developer(DeveloperProfileType.CONTRACTOR);
    const cc = await developer(DeveloperProfileType.CONSTRUCTION_COMPANY);
    const ids = [
      await listing('/api/v1/properties', a.token),
      await listing('/api/v1/developer-properties', c.token),
      await listing('/api/v1/developer-properties', cc.token),
    ];
    await engine.drain();
    for (const id of ids) {
      const stored = await record('property', id);
      expect(stored?.status).toBe('COMPLETED');
      expect(stored?.score).toBe(31);
    }
  });

  it('analyses a housing project after publishing', async () => {
    const dev = await developer(DeveloperProfileType.CONSTRUCTION_COMPANY);
    const id = await project(dev.token);
    await engine.drain();
    expect((await record('project', id))?.status).toBe('COMPLETED');
    const res = await http().get(analysisUrl('projects', id));
    expect(res.status).toBe(200);
    expect(obj(obj(res.body).relativeHazard).score).toBe(31);
    const map = await http().get(`${analysisUrl('projects', id)}/map`);
    expect(map.status).toBe(200);
    const features = arr(obj(obj(map.body).faults).features);
    expect(features.length).toBeGreaterThanOrEqual(3);
    expect(arr(obj(map.body).earthquakes).length).toBe(4); // M ≥ 3, 50 km
  });

  it('marks the analysis stale on location change and recomputes', async () => {
    const user = await account();
    const id = await listing('/api/v1/user-properties', user.token);
    await engine.drain();
    const first = await record('property', id);
    expect(first?.score).toBe(31);

    // Konum değişikliği (yeniden onay, farklı nokta) → trigger STALE.
    await prisma.$executeRawUnsafe(
      `UPDATE properties SET latitude = $2, longitude = $3 WHERE id = $1::uuid`,
      id,
      P2.latitude,
      P2.longitude,
    );
    expect((await record('property', id))?.status).toBe('STALE');
    const status = await http().get(`${analysisUrl('properties', id)}/status`);
    expect(obj(status.body).status).toBe('STALE');

    const res = await http().get(analysisUrl('properties', id));
    expect(res.status).toBe(200);
    expect(obj(obj(res.body).relativeHazard).score).toBe(35);
    const second = await record('property', id);
    expect(second?.attempts).toBe(2);
    expect(second?.locationFingerprint).not.toBe(first?.locationFingerprint);
  });

  it('recomputes after a data version change', async () => {
    const user = await account();
    const id = await listing('/api/v1/user-properties', user.token);
    await engine.drain();
    const before = await record('property', id);
    await prisma.$executeRawUnsafe(
      `UPDATE hazard_data_sources SET "datasetVersion" = $1 WHERE code = 'MTA_TDFH_2026'`,
      `e2e-${Date.now()}`,
    );
    app.get(HazardDataVersionService).invalidate();
    const status = await http().get(`${analysisUrl('properties', id)}/status`);
    expect(obj(status.body).status).toBe('STALE');
    expect(obj(status.body).currentDataVersion).not.toBe(before?.dataVersion);
    await http().get(analysisUrl('properties', id));
    const after = await record('property', id);
    expect(after?.dataVersion).not.toBe(before?.dataVersion);
    expect(after?.attempts).toBe((before?.attempts ?? 0) + 1);
  });

  it('a new listing does not change the score of an existing one', async () => {
    const user = await account();
    const first = await listing('/api/v1/user-properties', user.token);
    await engine.drain();
    const before = await http().get(analysisUrl('properties', first));
    await listing('/api/v1/user-properties', user.token, P2);
    await engine.drain();
    const after = await http().get(analysisUrl('properties', first));
    expect(obj(obj(after.body).relativeHazard).score).toBe(
      obj(obj(before.body).relativeHazard).score,
    );
  });

  it('does not compute twice for concurrent requests (single-flight + advisory lock)', async () => {
    const user = await account();
    const id = await listing('/api/v1/user-properties', user.token);
    await engine.drain();
    await prisma.$executeRawUnsafe(
      `DELETE FROM location_analyses WHERE "propertyId" = $1::uuid`,
      id,
    );
    const responses = await Promise.all(
      Array.from({ length: 5 }, () =>
        http().get(analysisUrl('properties', id)),
      ),
    );
    expect(responses.every((r) => r.status === 200)).toBe(true);
    expect((await record('property', id))?.attempts).toBe(1);

    // Süreç içi tek uçuşu atlayıp iki ayrı hesaplamayı aynı anda başlat:
    // advisory lock ikincisini bekletir, o da güncel sonucu bulur.
    await prisma.$executeRawUnsafe(
      `DELETE FROM location_analyses WHERE "propertyId" = $1::uuid`,
      id,
    );
    const subject = await app.get(LocationSubjectService).load('property', id);
    if (!subject) throw new Error('subject missing');
    const versions = await app.get(HazardDataVersionService).snapshot();
    // Özel run(): süreç içi tek uçuşu atlayarak yalnız advisory lock'u sınar.
    const lifecycle: { run: (...args: unknown[]) => Promise<unknown> } =
      app.get<LocationAnalysisService, LocationAnalysisService>(
        LocationAnalysisService,
      ) as unknown as { run: (...args: unknown[]) => Promise<unknown> };
    let computeCalls = 0;
    const compute = async () => {
      computeCalls += 1;
      await new Promise((r) => setTimeout(r, 200));
      return engine.compute(subject, versions);
    };
    await Promise.all([
      lifecycle.run('EARTHQUAKE', subject, versions, compute, {}),
      lifecycle.run('EARTHQUAKE', subject, versions, compute, {}),
    ]);
    expect(computeCalls).toBe(1);
    expect((await record('property', id))?.attempts).toBe(1);
  });

  it('hides non-public listings from everyone but the owner and ADMIN', async () => {
    const owner = await account();
    const other = await account();
    const admin = await account(Role.ADMIN);
    const id = await listing('/api/v1/user-properties', owner.token);
    await engine.drain();
    const urls = [
      `/api/v1/hazards/properties/${id}`,
      analysisUrl('properties', id),
      `${analysisUrl('properties', id)}/details`,
      `${analysisUrl('properties', id)}/map`,
      `${analysisUrl('properties', id)}/status`,
      `${analysisUrl('properties', id)}/history`,
    ];
    const expectStatus = async (code: number, token?: string) => {
      for (const url of urls) {
        const req = http().get(url);
        const res = token ? await req.set(auth(token)) : await req;
        expect([url, res.status]).toEqual([url, code]);
      }
    };
    await expectStatus(200);

    // Moderasyon engeli.
    await prisma.property.update({
      where: { id },
      data: { moderationStatus: 'BLOCKED' },
    });
    await expectStatus(404);
    await expectStatus(404, other.token);
    await expectStatus(200, owner.token);
    await expectStatus(200, admin.token);
    await prisma.property.update({
      where: { id },
      data: { moderationStatus: 'ALLOWED' },
    });

    // Pasif ilan, askıya alınmış hesap, silinmiş ilan.
    await prisma.property.update({
      where: { id },
      data: { status: 'INACTIVE' },
    });
    await expectStatus(404);
    await prisma.property.update({ where: { id }, data: { status: 'ACTIVE' } });
    await prisma.user.update({
      where: { id: owner.userId },
      data: { isActive: false },
    });
    await expectStatus(404);
    await expectStatus(200, admin.token);
    await prisma.user.update({
      where: { id: owner.userId },
      data: { isActive: true },
    });
    await prisma.property.update({
      where: { id },
      data: { deletedAt: new Date() },
    });
    await expectStatus(404);
    await expectStatus(200, admin.token);
  });

  it('hides non-public projects from everyone but the owner and ADMIN', async () => {
    const dev = await developer(DeveloperProfileType.CONSTRUCTION_COMPANY);
    const other = await account();
    const admin = await account(Role.ADMIN);
    const id = await project(dev.token);
    await engine.drain();
    const urls = [
      analysisUrl('projects', id),
      `${analysisUrl('projects', id)}/details`,
      `${analysisUrl('projects', id)}/map`,
      `${analysisUrl('projects', id)}/status`,
      `${analysisUrl('projects', id)}/history`,
    ];
    const expectStatus = async (code: number, token?: string) => {
      for (const url of urls) {
        const req = http().get(url);
        const res = token ? await req.set(auth(token)) : await req;
        expect([url, res.status]).toEqual([url, code]);
      }
    };
    await expectStatus(200);
    for (const data of [
      { status: 'INACTIVE' as const },
      { moderationStatus: 'BLOCKED' as const },
    ]) {
      await prisma.project.update({ where: { id }, data });
      await expectStatus(404);
      await expectStatus(404, other.token);
      await expectStatus(200, dev.token);
      await expectStatus(200, admin.token);
      await prisma.project.update({
        where: { id },
        data: { status: 'ACTIVE', moderationStatus: 'ALLOWED' },
      });
    }
    // Askıya alınmış geliştirici profili.
    await prisma.developerProfile.update({
      where: { userId: dev.userId },
      data: { isActive: false },
    });
    await expectStatus(404);
    await expectStatus(200, admin.token);
    await prisma.developerProfile.update({
      where: { userId: dev.userId },
      data: { isActive: true },
    });
    await expectStatus(200);
  });

  it('closes the legacy endpoint leak for draft listings', async () => {
    const owner = await account();
    const admin = await account(Role.ADMIN);
    const id = await listing('/api/v1/user-properties', owner.token, P, false);
    expect((await http().get(`/api/v1/hazards/properties/${id}`)).status).toBe(
      404,
    );
    const asAdmin = await http()
      .get(`/api/v1/hazards/properties/${id}`)
      .set(auth(admin.token));
    expect(asAdmin.status).toBe(200);
    expect(obj(asAdmin.body).nearestFault).not.toBeNull();
    // Taslak için otomatik analiz yapılmadı.
    expect(await record('property', id)).toBeNull();
  });

  it('reports missing data explicitly (unconfirmed location, no PGA)', async () => {
    const owner = await account();
    const draft = await http()
      .post('/api/v1/user-properties')
      .set(auth(owner.token))
      .send({ ...listingBody(), ...(await place()) });
    const draftId = str(obj(draft.body).id);
    const unconfirmed = await http()
      .get(analysisUrl('properties', draftId))
      .set(auth(owner.token));
    expect(unconfirmed.status).toBe(200);
    expect(obj(unconfirmed.body).status).toBe('NO_DATA');
    expect(obj(unconfirmed.body).statusReason).toBe('LOCATION_NOT_CONFIRMED');
    expect(obj(unconfirmed.body).relativeHazard).toBeNull();

    const id = await listing('/api/v1/user-properties', owner.token, NO_PGA);
    await engine.drain();
    const res = await http().get(analysisUrl('properties', id));
    const body = obj(res.body);
    expect(body.status).toBe('PARTIAL');
    expect(body.statusLabel).toBe('Kısmi veri');
    const hazard = obj(body.relativeHazard);
    expect(hazard.score).toBeNull();
    expect(hazard.scoreReason).toBe('PGA_NOT_AVAILABLE');
    expect(hazard.hazardClass).toBeNull();
  });

  it('restricts admin endpoints and backfills idempotently', async () => {
    const user = await account();
    const admin = await account(Role.ADMIN);
    const url = '/api/v1/hazards/admin/earthquake-analysis/recompute';
    expect((await http().post(url).send({})).status).toBe(401);
    expect((await http().post(url).set(auth(user.token)).send({})).status).toBe(
      403,
    );
    expect(
      (
        await http()
          .get('/api/v1/hazards/admin/earthquake-analysis/stats')
          .set(auth(user.token))
      ).status,
    ).toBe(403);

    const id = await listing('/api/v1/user-properties', user.token);
    await engine.drain();
    await prisma.$executeRawUnsafe(
      `DELETE FROM location_analyses WHERE "propertyId" = $1::uuid`,
      id,
    );
    const dry = await http()
      .post(url)
      .set(auth(admin.token))
      .send({ kind: 'property', ids: [id], dryRun: true });
    expect(dry.status).toBe(200);
    expect(obj(dry.body).eligible).toBe(1);
    expect(obj(dry.body).computed).toBe(0);
    expect(await record('property', id)).toBeNull();

    const run = await http()
      .post(url)
      .set(auth(admin.token))
      .send({ kind: 'property', ids: [id] });
    expect(obj(run.body).computed).toBe(1);
    const again = await http()
      .post(url)
      .set(auth(admin.token))
      .send({ kind: 'property', ids: [id] });
    expect(obj(again.body).computed).toBe(0);
    expect(obj(again.body).alreadyFresh).toBe(1);
    expect((await record('property', id))?.attempts).toBe(1);

    const stats = await http()
      .get('/api/v1/hazards/admin/earthquake-analysis/stats')
      .set(auth(admin.token));
    expect(stats.status).toBe(200);
  });

  it('serves the bounded admin earthquake map to ADMIN only', async () => {
    const user = await account();
    const agent = await account(Role.AGENT);
    const admin = await account(Role.ADMIN);
    const id = await listing('/api/v1/user-properties', user.token);
    await engine.drain();
    const map = '/api/v1/hazards/admin/earthquake-map';
    // Fikstür noktası çevresi; e6 (60 km) kutunun dışındadır.
    const box = 'minLat=37.6&maxLat=38.3&minLng=32.2&maxLng=32.8';
    for (const url of [
      `${map}/events?${box}`,
      `${map}/faults?${box}&zoom=6`,
      `${map}/subjects`,
    ]) {
      expect([url, (await http().get(url)).status]).toEqual([url, 401]);
      for (const token of [user.token, agent.token]) {
        const res = await http().get(url).set(auth(token));
        expect([url, res.status]).toEqual([url, 403]);
      }
    }
    const read = (url: string) => http().get(url).set(auth(admin.token));
    const ids = (body: unknown) => arr(obj(body).items).map((i) => obj(i).id);

    const events = await read(`${map}/events?${box}&minMagnitude=3`);
    expect(events.status).toBe(200);
    // Büyükten küçüğe; kanonik olmayan e7 (M4,1) hiç dönmez.
    expect(ids(events.body)).toEqual(
      ['e4', 'e1', 'e3', 'e5'].map((k) => eventIds[k]),
    );
    expect(obj(events.body)).toMatchObject({ total: 4, limited: false });
    const first = await read(`${map}/events?${box}&minMagnitude=0&limit=2`);
    expect(obj(first.body)).toMatchObject({ total: 5, limited: true });
    expect(ids(first.body)).toHaveLength(2);
    const usgs = await read(
      `${map}/events?${box}&minMagnitude=0&provider=USGS`,
    );
    expect(ids(usgs.body)).toEqual([eventIds.e3]);
    const recent = await read(`${map}/events?${box}&minMagnitude=0&years=5`);
    expect(ids(recent.body)).toEqual(['e1', 'e2'].map((k) => eventIds[k]));

    // Uzak ölçekte fay, yakın ölçekte segment bazında.
    const far = obj((await read(`${map}/faults?${box}&zoom=6`)).body);
    const near = obj((await read(`${map}/faults?${box}&zoom=12`)).body);
    expect(far.grouping).toBe('FAULT');
    expect(near.grouping).toBe('SEGMENT');
    const names = arr(far.features).map((f) => obj(obj(f).properties).name);
    expect(names.sort()).toEqual(['E2E A FAYI', 'E2E B FAYI', 'E2E C FAYI']);
    expect(arr(near.features)).toHaveLength(5);
    // Çizilebilir çizgi geometrisi: boş GeometryCollection dönmemeli.
    for (const f of [...arr(far.features), ...arr(near.features)]) {
      const geometry = obj(obj(f).geometry);
      expect(geometry.type).toMatch(/^(Multi)?LineString$/);
      expect(arr(geometry.coordinates).length).toBeGreaterThan(0);
    }

    const subjects = await read(`${map}/subjects`);
    expect(
      arr(obj(subjects.body).items)
        .map(obj)
        .find((s) => s.subjectId === id),
    ).toMatchObject({ kind: 'property', status: 'COMPLETED', score: 31 });

    for (const bad of [
      `${map}/events`,
      `${map}/events?minLat=38&maxLat=37&minLng=32&maxLng=33`,
      `${map}/events?${box}&limit=5000`,
      `${map}/events?${box}&minMagnitude=abc`,
      `${map}/faults?${box}`,
    ]) {
      expect([bad, (await read(bad)).status]).toEqual([bad, 400]);
    }
  });

  it('removes analyses when the listing is deleted (cascade)', async () => {
    const user = await account();
    const id = await listing('/api/v1/user-properties', user.token);
    await engine.drain();
    expect(await record('property', id)).not.toBeNull();
    await prisma.property.delete({ where: { id } });
    expect(await record('property', id)).toBeNull();
  });

  it('matches the neighborhood polygon separately from the catalog', async () => {
    const spatial = app.get(SpatialQueryService);
    const { neighborhoodId } = await place();
    const missing = await spatial.neighborhoodMatch(P, neighborhoodId);
    expect(missing.agreement).toBe('NO_BOUNDARY');
    expect(missing.spatialNeighborhoodId).toBeNull();

    await prisma.$executeRawUnsafe(
      `INSERT INTO neighborhood_boundaries ("neighborhoodId", "osmFeatureId", "updatedAt", geometry)
       VALUES ($1::uuid, $2, now(), ST_Multi(ST_MakeEnvelope(32.48, 37.86, 32.50, 37.88, 4326)))
       ON CONFLICT ("neighborhoodId") DO NOTHING`,
      neighborhoodId,
      `${prefix}relation/1`,
    );
    boundaryIds.push(neighborhoodId);
    const match = await spatial.neighborhoodMatch(P, neighborhoodId);
    expect(match.agreement).toBe('MATCH');
    const outside = await spatial.neighborhoodMatch(P2, neighborhoodId);
    expect(outside.agreement).toBe('NO_BOUNDARY');
    expect(outside.catalogHasBoundary).toBe(true);
    expect((await spatial.neighborhoodMatch(P, null)).agreement).toBe(
      'NO_CATALOG',
    );
  });

  it('validates coordinates (range, order, Turkey boundary) and distances', async () => {
    const spatial = app.get(SpatialQueryService);
    expect((await spatial.validateCoordinate(37.87, 32.49)).valid).toBe(true);
    // Enlem/boylam yer değiştirirse Türkiye dışında kalır.
    expect(await spatial.validateCoordinate(32.49, 37.87)).toEqual({
      valid: false,
      reason: 'OUTSIDE_TURKEY',
    });
    expect(await spatial.validateCoordinate(95, 32)).toEqual({
      valid: false,
      reason: 'INVALID_COORDINATES',
    });
    expect(await spatial.validateCoordinate('x', 32)).toEqual({
      valid: false,
      reason: 'INVALID_COORDINATES',
    });
    // Ankara (39.9334, 32.8597) – İstanbul (41.0082, 28.9784): ~350 km.
    const km = await spatial.distanceKm(
      { latitude: 39.9334, longitude: 32.8597 },
      { latitude: 41.0082, longitude: 28.9784 },
    );
    expect(km).toBeGreaterThan(345);
    expect(km).toBeLessThan(355);
    // 1° enlem (φ 37-38) ≈ 110.99 km.
    const meridian = await spatial.distanceKm(
      { latitude: 37, longitude: 32 },
      { latitude: 38, longitude: 32 },
    );
    expect(meridian).toBeCloseTo(110.99, 1);
  });

  it('exposes sources, attribution and the non-official class note', async () => {
    const res = await http().get('/api/v1/hazards/sources');
    expect(res.status).toBe(200);
    const body = obj(res.body);
    expect(body.officialClassification).toBe(false);
    expect(arr(body.classes)).toHaveLength(5);
    expect(arr(body.attribution).join(' ')).toContain('U.S. Geological Survey');
  });
});

function obj(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}
function arr(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}
function str(value: unknown) {
  return typeof value === 'string' ? value : '';
}
function num(value: unknown) {
  return typeof value === 'number' ? value : Number(value);
}
