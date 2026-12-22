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
import { LocationNeighborhoodService } from '../src/modules/neighborhood-intelligence/location-neighborhood.service';
import { NeighborhoodDataVersionService } from '../src/modules/neighborhood-intelligence/neighborhood-data-version.service';
import {
  NeighborhoodDataChangedError,
  NeighborhoodIndexService,
} from '../src/modules/neighborhood-intelligence/neighborhood-index.service';
import { NeighborhoodRecomputeService } from '../src/modules/neighborhood-intelligence/neighborhood-recompute.service';
import {
  AnalysisSupersededError,
  LocationAnalysisService,
} from '../src/modules/spatial/location-analysis.service';
import { LocationSubjectService } from '../src/modules/spatial/location-subject.service';
import { TEST_CATALOG_SOURCE_ID } from './catalog-fixture';
import {
  CENTER,
  EDGE,
  FAR,
  FULL_SCORE,
  IN_PARTIAL,
  installNeighborhoodFixture,
  type NeighborhoodFixture,
  OUTSIDE,
  removeNeighborhoodFixture,
} from './neighborhood-fixture';
import {
  confirmTestLocation,
  TEST_STRUCTURED_ADDRESS,
} from './strict-location';

// FAZ 7 / Paket 3: Güvenli Muhit backend entegrasyonu.
const password = 'password123';
const prefix = 'faz7p3-';
const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
const base = '/api/v1/neighborhood-intelligence';
const BOX = 'minLat=37.8&maxLat=37.9&minLng=32.45&maxLng=32.6';
type Point = { latitude: number; longitude: number };
type Kind = 'property' | 'project';

describe('Neighborhood analysis backend (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let engine: LocationNeighborhoodService;
  let index: NeighborhoodIndexService;
  let recomputation: NeighborhoodRecomputeService;
  let versions: NeighborhoodDataVersionService;
  let lifecycle: LocationAnalysisService;
  let fx: NeighborhoodFixture;
  let adminToken = '';
  let origin = '';
  let sequence = 0;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    engine = app.get(LocationNeighborhoodService);
    index = app.get(NeighborhoodIndexService);
    recomputation = app.get(NeighborhoodRecomputeService);
    versions = app.get(NeighborhoodDataVersionService);
    lifecycle = app.get(LocationAnalysisService);
    origin = app
      .get(ConfigService)
      .getOrThrow<string>('CORS_ORIGIN')
      .split(',')[0]
      .trim();
    await cleanupUsers();
    fx = await installNeighborhoodFixture(prisma);
    adminToken = (await account(Role.ADMIN)).token;
  });

  afterAll(async () => {
    if (prisma) {
      await drain();
      await recomputation?.drain();
      await cleanupUsers();
      await removeNeighborhoodFixture(prisma);
    }
    await app?.close();
  });

  // ------------------------------------------------------------ helpers

  async function drain() {
    await engine?.drain();
    await app?.get(EarthquakeAnalysisService).drain();
  }

  async function cleanupUsers() {
    await prisma.property.deleteMany({
      where: { ownerUser: { email: { startsWith: prefix } } },
    });
    await prisma.user.deleteMany({ where: { email: { startsWith: prefix } } });
  }

  const http = () => request(app.getHttpServer());
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  const unique = (name: string) => {
    sequence += 1;
    return `${name}${Date.now()}${sequence}`;
  };
  const get = async (url: string, token?: string) => {
    const req = http().get(url);
    return token ? await req.set(auth(token)) : await req;
  };
  const body = async (url: string, token?: string) => {
    const res = await get(url, token);
    expect([url, res.status]).toEqual([url, 200]);
    return obj(res.body);
  };
  const url = (kind: Kind, id: string) =>
    `${base}/${kind === 'property' ? 'properties' : 'projects'}/${id}`;
  const record = (kind: Kind, id: string) =>
    lifecycle.find('NEIGHBORHOOD', kind, id);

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
    const b = obj(login.body);
    return { email, token: str(b.accessToken), userId: str(obj(b.user).id) };
  }

  async function developer() {
    const a = await account(Role.CONTRACTOR);
    await prisma.developerProfile.create({
      data: {
        userId: a.userId,
        profileType: DeveloperProfileType.CONTRACTOR,
        slug: unique(prefix),
        displayName: 'P3 Yapi',
        legalName: 'P3 Yapi Ltd',
        phone: '+905551110000',
        email: a.email,
        taxNumber: '12345678901',
        contractorLicenseNumber: 'YB-42/1001',
        city: 'Konya',
        district: 'Karatay',
        address: 'Ofis adresi 1',
      },
    });
    return a;
  }

  async function listing(
    token: string,
    point: Point = CENTER,
    neighborhoodId = fx.fullId,
    place: { cityId: string; districtId: string } = fx,
  ) {
    const root = '/api/v1/user-properties';
    const created = await http()
      .post(root)
      .set(auth(token))
      .send({
        title: 'Guvenli Muhit Test Ilani',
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
        cityId: place.cityId,
        districtId: place.districtId,
        neighborhoodId,
      });
    expect(created.status).toBe(201);
    const id = str(obj(created.body).id);
    await http()
      .post(`${root}/${id}/images`)
      .set(auth(token))
      .attach('file', jpeg, { filename: 'c.jpg', contentType: 'image/jpeg' });
    await confirmTestLocation(app.getHttpServer(), prisma, root, id, token, {
      point,
    });
    const published = await http()
      .post(`${root}/${id}/publish`)
      .set(auth(token));
    expect([200, 201]).toContain(published.status);
    return id;
  }

  async function project(token: string, point: Point) {
    const root = '/api/v1/projects';
    const draft = await http()
      .post(root)
      .set(auth(token))
      .send({
        name: 'P3 Park Evleri',
        projectType: 'RESIDENTIAL_PROJECT',
        shortDescription: 'Bahceli site',
        description: 'Sosyal tesisli, yesil alanli yeni konut projesi.',
        ...TEST_STRUCTURED_ADDRESS,
        constructionStatus: 'UNDER_CONSTRUCTION',
        startDate: '2026-01-15',
        deliveryDate: '2027-12-31',
        blockCount: 3,
        amenities: ['SECURITY'],
        cityId: fx.cityId,
        districtId: fx.districtId,
        neighborhoodId: fx.fullId,
      });
    expect(draft.status).toBe(201);
    const id = str(obj(draft.body).id);
    await http().post(`${root}/${id}/unit-types`).set(auth(token)).send({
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
    });
    await http()
      .post(`${root}/${id}/images`)
      .set(auth(token))
      .attach('file', jpeg, { filename: 'p.jpg', contentType: 'image/jpeg' });
    await confirmTestLocation(app.getHttpServer(), prisma, root, id, token, {
      target: 'project',
      point,
    });
    expect(
      (await http().post(`${root}/${id}/publish`).set(auth(token))).status,
    ).toBe(201);
    return id;
  }

  const move = (id: string, p: Point) =>
    prisma.$executeRaw`UPDATE properties SET latitude = ${p.latitude}, longitude = ${p.longitude} WHERE id = ${id}::uuid`;

  const recompute = (payload: Record<string, unknown>) =>
    http()
      .post(`${base}/admin/recompute`)
      .set(auth(adminToken))
      .send(payload)
      .then((r) => r);

  async function recomputeAll(payload: Record<string, unknown> = {}) {
    const res = await recompute(payload);
    expect(res.status).toBe(200);
    expect(obj(res.body).mode).toBe('STARTED');
    await recomputation.drain();
    const job = obj((await body(`${base}/admin/recompute`, adminToken)).job);
    expect(job.status).toBe('COMPLETED');
    return job;
  }

  const indexRows = () =>
    prisma.neighborhoodAnalysis.findMany({
      where: { neighborhoodId: { in: [fx.fullId, fx.partialId] } },
      orderBy: { id: 'asc' },
    });

  // ---------------------------------------------------- mahalle endeksi

  it('lists neighborhoods without analysis first, then computes known values', async () => {
    const dry = await recompute({ dryRun: true });
    expect(dry.status).toBe(200);
    const plan = obj(obj(dry.body).plan);
    const targets = arr(obj(plan.neighborhoods).targets).map(obj);
    expect(targets.filter((t) => str(t.name).startsWith('e2e-p3-'))).toEqual([
      expect.objectContaining({ id: fx.partialId, reason: 'NOT_ANALYSED' }),
      expect.objectContaining({ id: fx.fullId, reason: 'NOT_ANALYSED' }),
    ]);
    expect(await indexRows()).toHaveLength(0);
    expect((await body(`${base}/neighborhoods/${fx.fullId}`)).status).toBe(
      'DATA_UNAVAILABLE',
    );

    const job = await recomputeAll({
      neighborhoodIds: [fx.fullId, fx.partialId],
    });
    expect(job.neighborhoods).toEqual({ total: 2, succeeded: 2, failed: 0 });

    const full = await body(`${base}/neighborhoods/${fx.fullId}`);
    const analysis = obj(full.neighborhoodAnalysis);
    expect(analysis).toMatchObject({
      status: 'COMPLETED',
      score: FULL_SCORE,
      classification: { code: 'GOOD' },
      fresh: true,
      profile: null,
    });
    expect(
      Object.fromEntries(
        arr(analysis.categories)
          .map(obj)
          .map((c) => [c.key, c.score]),
      ),
    ).toEqual({
      HEALTH_EMERGENCY: 75,
      TRANSPORT: 66.67,
      EDUCATION_SOCIAL: 62.5,
      GREEN_ENVIRONMENT: 50,
      DAILY_NEEDS: 50,
    });
    expect(full.demographics).toMatchObject({ status: 'DATA_UNAVAILABLE' });
    expect(full.environmentalRisks).toMatchObject({
      status: 'DATA_UNAVAILABLE',
    });
    expect(str(full.disclaimer)).toContain('ölçümü değildir');
    expect(JSON.stringify(full)).not.toContain('coordinates');
  });

  it('keeps the index null with a reason when market coverage is unverified', async () => {
    const res = await body(`${base}/neighborhoods/${fx.partialId}`);
    const analysis = obj(res.neighborhoodAnalysis);
    expect(analysis).toMatchObject({
      status: 'PARTIAL_DATA',
      score: null,
      classification: null,
      dataCoverage: {
        missingServiceTypes: ['grocery'],
        missingReasons: [{ code: 'SERVICE_COVERAGE_NOT_VERIFIED' }],
      },
    });
    const categories = arr(analysis.categories).map(obj);
    expect(categories.find((c) => c.key === 'DAILY_NEEDS')?.score).toBeNull();
    // Komşu mahalledeki hizmetler sayılır: duraklar eşikten uzak (gerçek 0),
    // akaryakıt 3 km içinde → (0+0+100)/3.
    expect(categories.find((c) => c.key === 'TRANSPORT')?.score).toBe(33.33);
    expect(categories.find((c) => c.key === 'HEALTH_EMERGENCY')?.score).toBe(
      50,
    );
  });

  it('answers 404 for neighborhoods outside the pilot', async () => {
    const other = await outsidePlace();
    expect(
      (await get(`${base}/neighborhoods/${other.neighborhoodId}`)).status,
    ).toBe(404);
    const res = await recompute({ neighborhoodIds: [other.neighborhoodId] });
    expect(res.status).toBe(404);
  });

  async function outsidePlace() {
    const district = await prisma.district.upsert({
      where: { cityId_name: { cityId: fx.cityId, name: 'Selcuklu' } },
      update: { sourceId: TEST_CATALOG_SOURCE_ID },
      create: {
        cityId: fx.cityId,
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
      cityId: fx.cityId,
      districtId: district.id,
      neighborhoodId: neighborhood.id,
    };
  }

  // ---------------------------------------------------- ilan ve proje

  it('analyses a listing on publish; canonical POIs only, neighbours included', async () => {
    const user = await account();
    const id = await listing(user.token);
    await drain();
    const stored = await record('property', id);
    expect(stored).toMatchObject({ status: 'COMPLETED', attempts: 1 });
    expect(stored?.score).toBeNull();

    const res = await body(url('property', id));
    expect(res).toMatchObject({
      status: 'COMPLETED',
      scope: { pilotRegion: true, supported: true },
      neighborhood: { id: fx.fullId, matchStatus: 'MATCH' },
      neighborhoodAnalysis: { score: FULL_SCORE },
    });
    const nearest = byType(res);
    // 0,001° boylam ≈ 87,9 m; tekrar ve kapalı eczaneler daha yakındır.
    expect(nearest.pharmacy.nearest).toMatchObject({ id: fx.pois.eczane });
    expect(num(obj(nearest.pharmacy.nearest).distanceM)).toBeCloseTo(88, 0);
    expect(nearest.hospital).toMatchObject({
      nearest: { name: 'E2E Hastanesi', inOtherNeighborhood: true },
      countsByRadius: { '500': 0, '1000': 0, '2000': 1 },
      outsideNeighborhoodByRadius: { '2000': 1 },
      withinThreshold: true,
    });
    expect(obj(nearest.pharmacy.nearest).lastVerifiedAt).toBe(
      '2026-12-01T00:00:00.000Z',
    );
    const access = obj(res.locationAccessibility);
    expect(arr(access.otherServices)).toEqual([
      expect.objectContaining({ serviceType: 'library' }),
      expect.objectContaining({ serviceType: 'primary_care' }),
    ]);
    const metadata = obj(res.metadata);
    expect(str(metadata.dataVersion)).toMatch(/^nbv-/);
    expect(arr(metadata.attributions)).toHaveLength(2);
    expect(metadata).not.toHaveProperty('error');
    // Deprem analizi aynı konuda bağımsız kayıttır.
    expect(await lifecycle.find('EARTHQUAKE', 'property', id)).not.toBeNull();
  });

  function byType(res: Record<string, unknown>) {
    return Object.fromEntries(
      arr(obj(res.locationAccessibility).nearestServices)
        .map(obj)
        .map((s) => [str(s.serviceType), s]),
    );
  }

  it('gives two listings of one neighbourhood the same index but own distances', async () => {
    const user = await account();
    const a = await body(url('property', await listing(user.token)));
    const b = await body(url('property', await listing(user.token, FAR)));
    expect(obj(b.neighborhoodAnalysis).score).toBe(
      obj(a.neighborhoodAnalysis).score,
    );
    const far = num(obj(byType(b).pharmacy.nearest).distanceM);
    expect(far).toBeGreaterThan(1000);
    expect(byType(b).pharmacy.withinThreshold).toBe(false);
    expect(byType(a).pharmacy.withinThreshold).toBe(true);
  });

  it('analyses projects with the same contract', async () => {
    const dev = await developer();
    const id = await project(dev.token, CENTER);
    await drain();
    expect(await record('project', id)).toMatchObject({ status: 'COMPLETED' });
    const res = await body(url('project', id));
    expect(res).toMatchObject({
      subject: { kind: 'project', id },
      status: 'COMPLETED',
      neighborhoodAnalysis: { score: FULL_SCORE },
    });
    expect(
      (await body(`${url('project', id)}/services`)).total,
    ).toBeGreaterThan(0);
    expect((await body(`${url('project', id)}/status`)).fresh).toBe(true);
  });

  it('separates partial data, mismatch, ambiguous boundary and out of pilot', async () => {
    const user = await account();
    const partial = await body(
      url('property', await listing(user.token, IN_PARTIAL, fx.partialId)),
    );
    expect(partial).toMatchObject({
      status: 'PARTIAL_DATA',
      neighborhood: { matchStatus: 'MATCH' },
      neighborhoodAnalysis: { score: null },
      locationAccessibility: { status: 'PARTIAL_DATA' },
    });
    // Kapsamı doğrulanmamış türde yokluk "uzak" sayılmaz.
    expect(byType(partial).grocery).toMatchObject({
      withinThreshold: null,
      coverageVerified: false,
    });

    const mismatch = await body(
      url('property', await listing(user.token, CENTER, fx.partialId)),
    );
    expect(mismatch).toMatchObject({
      status: 'NEIGHBORHOOD_MISMATCH',
      neighborhood: {
        id: fx.fullId,
        matchStatus: 'MISMATCH',
        address: { id: fx.partialId },
      },
      neighborhoodAnalysis: { score: null, classification: null },
    });
    // Yakın hizmetler koordinata aittir ve endeks olmasa da sunulur.
    expect(num(obj(byType(mismatch).pharmacy.nearest).distanceM)).toBeLessThan(
      100,
    );

    const edge = await body(
      url('property', await listing(user.token, EDGE, fx.partialId)),
    );
    expect(edge).toMatchObject({
      status: 'BOUNDARY_AMBIGUOUS',
      neighborhoodAnalysis: { score: null },
    });

    const place = await outsidePlace();
    const outsideId = await listing(
      user.token,
      OUTSIDE,
      place.neighborhoodId,
      place,
    );
    expect(await body(url('property', outsideId))).toMatchObject({
      status: 'OUTSIDE_PILOT_AREA',
      scope: { pilotRegion: false, supported: false },
      neighborhood: { id: null },
      neighborhoodAnalysis: { score: null },
      locationAccessibility: null,
    });
    expect(await body(`${url('property', outsideId)}/services`)).toMatchObject({
      status: 'OUTSIDE_PILOT_AREA',
      items: [],
      total: 0,
    });
  });

  it('gives no coordinates or analysis for an unconfirmed location', async () => {
    const user = await account();
    const id = await listing(user.token);
    await prisma.property.update({
      where: { id },
      data: { locationStatus: 'UNVERIFIED' },
    });
    const viewer = (await get(url('property', id))).status === 200;
    const token = viewer ? undefined : user.token;
    expect(await body(url('property', id), token)).toMatchObject({
      status: 'LOCATION_NOT_CONFIRMED',
      neighborhood: { id: null, matchStatus: 'LOCATION_NOT_CONFIRMED' },
      locationAccessibility: null,
    });
    expect(await body(`${url('property', id)}/services`, token)).toMatchObject({
      status: 'LOCATION_NOT_CONFIRMED',
      center: null,
      items: [],
    });
  });

  // ---------------------------------------------------- harita ve filtre

  it('filters map services with the same scope for items and counters', async () => {
    const user = await account();
    const id = await listing(user.token);
    const main = await body(url('property', id));
    const services = `${url('property', id)}/services`;
    const before = await record('property', id);

    const all = await body(`${services}?radiusM=500`);
    const items = arr(all.items).map(obj);
    expect(all).toMatchObject({ truncated: false, returned: items.length });
    expect(all.total).toBe(items.length);
    expect(items.map((i) => i.id)).not.toContain(fx.pois['eczane-tekrar']);
    expect(items.map((i) => i.id)).not.toContain(fx.pois['eczane-kapali']);
    expect(items.map((i) => i.id)).not.toContain(fx.pois.karakol);
    const distances = items.map((i) => num(i.distanceM));
    expect(distances).toEqual([...distances].sort((a, b) => a - b));
    expect(items[0]).toEqual(
      expect.objectContaining({
        name: 'E2E kasap',
        category: 'DAILY_NEEDS',
        serviceType: 'grocery',
        label: 'Market ve bakkal',
        scoringTypes: [],
        sourceKey: 'e2e-p3-source',
        lastVerifiedAt: '2026-12-01T00:00:00.000Z',
      }),
    );
    // Sekme özeti, harita sayacı ve liste aynı sayıyı verir.
    const summary = arr(obj(main.locationAccessibility).radiusSummaries)
      .map(obj)
      .find((r) => r.radiusM === 500);
    expect(all.total).toBe(summary?.total);
    expect(obj(all.counts).byCategory).toEqual(summary?.byCategory);

    const health = await body(
      `${services}?radiusM=2000&category=HEALTH_EMERGENCY`,
    );
    expect(health.total).toBe(4);
    expect(obj(health.counts).byCategory).toEqual({ HEALTH_EMERGENCY: 4 });
    const primary = await body(`${services}?scoringType=primary_school`);
    expect(arr(primary.items)).toHaveLength(1);
    expect((await body(`${services}?serviceType=school`)).total).toBe(3);
    expect((await body(`${services}?serviceType=grocery`)).total).toBe(2);
    expect((await body(`${services}?scoringType=grocery`)).total).toBe(1);

    const page = await body(`${services}?limit=3&sort=name`);
    expect(page).toMatchObject({ returned: 3, truncated: true });
    expect(num(page.total)).toBeGreaterThan(3);

    for (const q of [
      'radiusM=750',
      'category=CRIME',
      'serviceType=abc',
      'limit=501',
      'sort=random',
      'userId=1',
    ]) {
      expect([q, (await get(`${services}?${q}`)).status]).toEqual([q, 400]);
    }
    // Filtre kayıtlı analizi veya endeksi değiştirmez.
    expect(await record('property', id)).toEqual(before);
    expect(
      obj((await body(url('property', id))).neighborhoodAnalysis).score,
    ).toBe(FULL_SCORE);
  });

  // ---------------------------------------------------- yaşam döngüsü

  it('marks stale on location change and recomputes without touching the index', async () => {
    const user = await account();
    const id = await listing(user.token);
    await drain();
    const first = await record('property', id);
    const rows = await indexRows();
    await move(id, FAR);
    expect((await record('property', id))?.status).toBe('STALE');
    expect(await body(`${url('property', id)}/status`)).toMatchObject({
      status: 'STALE',
      fresh: false,
    });
    const res = await body(url('property', id));
    expect(num(obj(byType(res).pharmacy.nearest).distanceM)).toBeGreaterThan(
      1000,
    );
    const second = await record('property', id);
    expect(second?.attempts).toBe(2);
    expect(second?.locationFingerprint).not.toBe(first?.locationFingerprint);
    expect(await indexRows()).toEqual(rows);
  });

  it('computes once for concurrent requests', async () => {
    const user = await account();
    const id = await listing(user.token);
    await drain();
    await prisma.$executeRaw`DELETE FROM location_analyses WHERE "propertyId" = ${id}::uuid`;
    const all = await Promise.all(
      Array.from({ length: 6 }, () => get(url('property', id))),
    );
    expect(all.map((r) => r.status)).toEqual(Array(6).fill(200));
    expect((await record('property', id))?.attempts).toBe(1);
    const rows = await prisma.$queryRaw<Array<{ n: number }>>`
      SELECT count(*)::int AS n FROM location_analyses
      WHERE "propertyId" = ${id}::uuid AND "analysisType" = 'NEIGHBORHOOD'`;
    expect(rows[0].n).toBe(1);
    // Güncel sonuç yeniden hesaplanmaz.
    await get(url('property', id));
    expect((await record('property', id))?.attempts).toBe(1);
  });

  it('never lets an older computation overwrite a newer location', async () => {
    const user = await account();
    const id = await listing(user.token);
    await drain();
    const old = await app.get(LocationSubjectService).load('property', id);
    if (!old) throw new Error('subject missing');
    await prisma.$executeRaw`DELETE FROM location_analyses WHERE "propertyId" = ${id}::uuid`;
    const pair = versions.locationVersions(await versions.snapshot());
    let release = () => {};
    const gate = new Promise<void>((r) => (release = r));
    let entered = () => {};
    const started = new Promise<void>((r) => (entered = r));
    const slow = lifecycle.ensure('NEIGHBORHOOD', old, pair, async () => {
      entered();
      await gate;
      return { status: 'COMPLETED', result: { marker: 'old' } };
    });
    const slowResult = slow.then(
      () => null,
      (e: unknown) => e,
    );
    await started;
    await move(id, FAR);
    // Yeni konumun isteği, süren eski hesaplamanın sonucunu paylaşmaz.
    const current = body(url('property', id));
    release();
    expect(await slowResult).toBeInstanceOf(AnalysisSupersededError);
    const res = await current;
    expect(num(obj(byType(res).pharmacy.nearest).distanceM)).toBeGreaterThan(
      1000,
    );
    const saved = await record('property', id);
    expect(saved?.status).toBe('COMPLETED');
    expect(saved?.result).not.toHaveProperty('marker');

    // Yeni sonuç yazıldıktan sonra başlayan eski istek de satırı değiştirmez.
    await expect(
      lifecycle.ensure('NEIGHBORHOOD', old, pair, () =>
        Promise.resolve({ status: 'COMPLETED', result: { marker: 'old' } }),
      ),
    ).rejects.toBeInstanceOf(AnalysisSupersededError);
    expect(await record('property', id)).toEqual(saved);
  });

  it('does not store a result whose data version changed meanwhile', async () => {
    const user = await account();
    const id = await listing(user.token);
    await drain();
    const subject = await app.get(LocationSubjectService).load('property', id);
    if (!subject) throw new Error('subject missing');
    const pair = { algorithmVersion: 'x', dataVersion: 'old' };
    const now = { algorithmVersion: 'x', dataVersion: 'old' };
    await expect(
      lifecycle.ensure(
        'NEIGHBORHOOD',
        subject,
        pair,
        () => {
          now.dataVersion = 'new';
          return Promise.resolve({ status: 'COMPLETED', result: {} });
        },
        { currentVersions: () => Promise.resolve({ ...now }) },
      ),
    ).rejects.toThrow('VERSION_CHANGED');
    expect((await record('property', id))?.dataVersion).not.toBe('old');
    expect((await body(url('property', id))).status).toBe('COMPLETED');
  });

  it('records a failure without a partial result and recovers on next read', async () => {
    const user = await account();
    const id = await listing(user.token);
    await drain();
    await move(id, FAR);
    const spy = jest
      .spyOn(engine, 'compute')
      .mockRejectedValue(new Error('boom'));
    try {
      const res = await body(url('property', id));
      expect(res).toMatchObject({
        status: 'FAILED',
        locationAccessibility: null,
        neighborhoodAnalysis: { score: null },
      });
      expect(JSON.stringify(res)).not.toContain('boom');
      const owner = await body(`${url('property', id)}/status`, user.token);
      expect(owner.error).toBe('boom');
    } finally {
      spy.mockRestore();
    }
    expect((await body(url('property', id))).status).toBe('COMPLETED');
    expect((await record('property', id))?.error).toBeNull();

    // API yarıda kapandıysa kalan RUNNING satırı da okumada tamamlanır.
    await prisma.$executeRaw`UPDATE location_analyses SET status = 'RUNNING', "updatedAt" = now() - interval '1 hour'
      WHERE "propertyId" = ${id}::uuid AND "analysisType" = 'NEIGHBORHOOD'`;
    expect((await body(`${url('property', id)}/status`)).status).toBe('STALE');
    expect((await body(url('property', id))).status).toBe('COMPLETED');
  });

  it('changes the data version only when pilot content changes', async () => {
    const v1 = (await versions.snapshot()).dataVersion;
    await prisma.$executeRaw`UPDATE neighborhood_pois SET "updatedAt" = now() WHERE "sourceId" = ${fx.sourceId}::uuid`;
    expect((await versions.snapshot()).dataVersion).toBe(v1);
    await fx.addPoi('uzak', 'pharmacy', { latitude: 41, longitude: 29 });
    expect((await versions.snapshot()).dataVersion).toBe(v1);
    await prisma.$executeRaw`UPDATE neighborhood_sampling_inputs SET "coreUrban" = "coreUrban"`;
    expect((await versions.snapshot()).dataVersion).toBe(v1);
  });

  it('invalidates everything after a data change; admin recompute restores it', async () => {
    const user = await account();
    const id = await listing(user.token, FAR);
    await drain();
    const before = await record('property', id);
    const profile = {
      modelVersion: 'yuva-nbh-kmeans-v1',
      clusterId: 1,
      silhouette: 0.5,
    };
    await prisma.$executeRaw`UPDATE neighborhood_analyses
      SET indicators = jsonb_set(indicators, '{clusterProfile}', ${JSON.stringify(profile)}::jsonb)
      WHERE "neighborhoodId" = ${fx.fullId}::uuid`;
    // Profil puanı değiştirmez ve aynı puanlarda yeniden hesaplamada korunur.
    await recomputeAll({ neighborhoodIds: [fx.fullId], force: true });
    const same = obj(
      (await body(`${base}/neighborhoods/${fx.fullId}`)).neighborhoodAnalysis,
    );
    expect(same).toMatchObject({
      score: FULL_SCORE,
      profile: { clusterId: 1, experimental: true, affectsScore: false },
    });

    // FAR noktasının yanına eczane: FULL sağlık puanı 75 → 87,5.
    await fx.addPoi('eczane-yeni', 'pharmacy', FAR);
    expect(await body(`${url('property', id)}/status`)).toMatchObject({
      status: 'STALE',
    });
    const stale = await body(url('property', id));
    expect(stale).toMatchObject({
      status: 'STALE',
      neighborhoodAnalysis: { status: 'STALE', score: null, categories: [] },
    });
    // Konum analizi okunurken yenilendi; mahalle endeksi admin'i bekler.
    expect(num(obj(byType(stale).pharmacy.nearest).distanceM)).toBeLessThan(1);
    const after = await record('property', id);
    expect(after?.dataVersion).not.toBe(before?.dataVersion);
    const boundaries = await body(`${base}/boundaries`, adminToken);
    expect(
      arr(boundaries.neighborhoods)
        .map(obj)
        .find((n) => n.id === fx.fullId)?.analysis,
    ).toMatchObject({ status: 'STALE', overallScore: FULL_SCORE });

    const dry = obj((await recompute({ dryRun: true })).body);
    expect(
      arr(obj(obj(dry.plan).neighborhoods).targets)
        .map(obj)
        .find((t) => t.id === fx.fullId)?.reason,
    ).toBe('VERSION_CHANGED');
    await recomputeAll({ scope: 'ALL' });
    const fresh = await body(url('property', id));
    expect(fresh).toMatchObject({
      status: 'COMPLETED',
      neighborhoodAnalysis: { score: 63.33, profile: null },
    });
  });

  it('rolls back a neighborhood recompute when data changes or it fails', async () => {
    const rows = await indexRows();
    const snapshot = await versions.snapshot();
    const spy = jest
      .spyOn(versions, 'snapshot')
      .mockResolvedValueOnce(snapshot)
      .mockResolvedValueOnce({ ...snapshot, dataVersion: 'nbv-other' });
    await expect(index.recompute([fx.fullId])).rejects.toBeInstanceOf(
      NeighborhoodDataChangedError,
    );
    spy.mockRestore();
    expect(await indexRows()).toEqual(rows);

    const failing = jest
      .spyOn(index, 'recompute')
      .mockRejectedValue(new Error('db down'));
    await recompute({ neighborhoodIds: [fx.fullId], force: true });
    await recomputation.drain();
    failing.mockRestore();
    const job = obj((await body(`${base}/admin/recompute`, adminToken)).job);
    expect(job).toMatchObject({
      status: 'COMPLETED_WITH_ERRORS',
      neighborhoods: { total: 1, succeeded: 0, failed: 1 },
      failures: [{ kind: 'neighborhood', error: 'db down' }],
    });
    expect(await indexRows()).toEqual(rows);
  });

  it('runs one recompute job at a time and writes an audit record', async () => {
    const payload = { neighborhoodIds: [fx.fullId], force: true };
    const results = await Promise.all([recompute(payload), recompute(payload)]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    await recomputation.drain();
    const started = results.find((r) => r.status === 200);
    const jobId = str(obj(obj(started?.body).job).id);
    const entry = await prisma.auditLog.findFirst({
      where: { entityId: jobId },
    });
    expect(entry).toMatchObject({
      action: 'NEIGHBORHOOD_ANALYSIS_RECOMPUTED',
      entityType: 'NEIGHBORHOOD_ANALYSIS',
      metadata: { scope: 'NEIGHBORHOODS', neighborhoods: 1 },
    });
    expect(await indexRows()).toHaveLength(2);
  });

  // ---------------------------------------------------- yönetim

  it('restricts every admin endpoint to ADMIN', async () => {
    const user = await account();
    const agent = await account(Role.AGENT);
    const urls = [
      `${base}/boundaries`,
      `${base}/admin/summary`,
      `${base}/admin/neighborhoods`,
      `${base}/admin/neighborhoods/${fx.fullId}`,
      `${base}/admin/recompute`,
      `${base}/admin/demographics`,
      `${base}/admin/service-points?${BOX}&layers=health`,
    ];
    for (const u of urls) {
      expect([u, (await get(u)).status]).toEqual([u, 401]);
      expect([u, (await get(u, user.token)).status]).toEqual([u, 403]);
      expect([u, (await get(u, agent.token)).status]).toEqual([u, 403]);
    }
    const post = http().post(`${base}/admin/recompute`);
    expect((await post.send({ dryRun: true })).status).toBe(401);
    expect(
      (
        await http()
          .post(`${base}/admin/recompute`)
          .set(auth(user.token))
          .send({ dryRun: true })
      ).status,
    ).toBe(403);
    expect((await recompute({ scope: 'EVERYTHING' })).status).toBe(400);
  });

  it('serves scored service layers and district demographics to ADMIN', async () => {
    const points = `${base}/admin/service-points`;
    const read = async (query: string) =>
      body(`${points}?${BOX}&${query}`, adminToken);
    const health = await read('layers=health');
    const names = arr(health.items).map((i) => obj(i).name);
    expect(names).toContain('E2E eczane');
    // Tekrar ve kapalı kayıtlar haritada da yer almaz.
    expect(names).not.toContain('E2E eczane-tekrar');
    expect(names).not.toContain('E2E eczane-kapali');
    expect(arr(health.items).every((i) => obj(i).layer === 'health')).toBe(
      true,
    );
    const both = await read('layers=education,green');
    expect(new Set(arr(both.items).map((i) => obj(i).layer as string))).toEqual(
      new Set(['education', 'green']),
    );
    // Puanlanmayan kütüphane ve karakol hiçbir katmanda yoktur.
    const all = await read(
      'layers=health,transport,education,green,daily,fuel,worship',
    );
    const every = JSON.stringify(all.items);
    expect(every).toContain('E2E akaryakit');
    expect(every).toContain('E2E ibadethane');
    expect(every).not.toContain('kutuphane');
    expect(every).not.toContain('karakol');
    const limited = await read('layers=health&limit=1');
    expect(arr(limited.items)).toHaveLength(1);
    expect(limited.limited).toBe(true);
    for (const bad of [
      `${points}?${BOX}&layers=ev_charging`,
      `${points}?${BOX}`,
      `${points}?layers=health`,
    ]) {
      expect([bad, (await get(bad, adminToken)).status]).toEqual([bad, 400]);
    }

    const demo = await body(`${base}/admin/demographics`, adminToken);
    const karatay = arr(demo.items)
      .map(obj)
      .find((d) => obj(d.district).name === 'Karatay');
    // Fikstürde demografi yoktur: sayı uydurulmaz.
    expect(karatay).toMatchObject({
      status: 'DATA_UNAVAILABLE',
      usedInScoring: false,
      geographicLevel: 'DISTRICT',
      quality: { values: 0, verified: 0, notVerified: 0 },
    });
  });

  it('computes the admin summary from stored rows', async () => {
    const s = await body(`${base}/admin/summary`, adminToken);
    const n = obj(s.neighborhoods);
    expect(num(n.total)).toBe(
      num(n.fullIndex) +
        num(n.partialData) +
        num(n.insufficientData) +
        num(n.stale) +
        num(n.notAnalysed),
    );
    const karatay = arr(s.districts)
      .map(obj)
      .find((d) => d.districtName === 'Karatay');
    expect(karatay).toMatchObject({ fullIndex: 1, partialData: 1, stale: 0 });
    expect(arr(s.categories)).toHaveLength(5);
    // Aşama 2: Çevresel Riskler kapsam dışı; yalnız demografi eksik kaynak.
    expect(arr(s.missingSources)).toHaveLength(1);
    expect(JSON.stringify(s.missingSources)).not.toContain(
      'ENVIRONMENTAL_RISKS',
    );
    expect(obj(s.locationAnalyses).counts).toBeDefined();
  });

  it('filters, sorts and paginates the admin neighborhood list', async () => {
    const list = `${base}/admin/neighborhoods`;
    const names = async (q: string) =>
      arr((await body(`${list}?q=e2e-p3&${q}`, adminToken)).items)
        .map(obj)
        .map((i) => i.id);
    expect(await names('sort=score&order=desc')).toEqual([
      fx.fullId,
      fx.partialId,
    ]);
    expect(await names('status=COMPLETED')).toEqual([fx.fullId]);
    expect(await names('status=PARTIAL_DATA')).toEqual([fx.partialId]);
    expect(await names('accessClass=GOOD')).toEqual([fx.fullId]);
    expect(await names('missingReason=SERVICE_COVERAGE_NOT_VERIFIED')).toEqual([
      fx.partialId,
    ]);
    expect(await names('missingReason=SETTLEMENT_DATA_INSUFFICIENT')).toEqual(
      [],
    );
    // Harita kümesi sayfadan bağımsızdır.
    const paged = await body(`${list}?q=e2e-p3&limit=1`, adminToken);
    expect(arr(paged.items)).toHaveLength(1);
    expect(paged.total).toBe(2);
    expect([...arr(paged.matchingIds)].sort()).toEqual(
      [fx.fullId, fx.partialId].sort(),
    );
    expect(await names('minScore=64')).toEqual([]);
    expect(await names('maxScore=64')).toEqual([fx.fullId]);
    expect(await names('clusterId=1')).toEqual([]);
    expect(await names(`districtId=${fx.districtId}&limit=1&page=2`)).toEqual([
      fx.fullId,
    ]);
    // Türkçe büyük/küçük harf duyarsız arama ("Kısmi").
    expect(
      arr((await body(`${list}?q=KISMİ`, adminToken)).items)
        .map(obj)
        .map((i) => i.id),
    ).toContain(fx.partialId);
    expect((await get(`${list}?limit=101`, adminToken)).status).toBe(400);
    expect((await get(`${list}?sort=drop`, adminToken)).status).toBe(400);
  });

  it('returns polygon, sampling and sources in the admin detail', async () => {
    const d = await body(
      `${base}/admin/neighborhoods/${fx.fullId}`,
      adminToken,
    );
    expect(d).toMatchObject({
      neighborhood: { id: fx.fullId, district: { name: 'Karatay' } },
      geometry: { type: 'MultiPolygon' },
      sampling: { basis: 'SETTLEMENT', pointCount: 2, coreUrban: true },
    });
    expect(num(obj(d.locationAnalyses).properties)).toBeGreaterThan(0);
    const map = await body(`${base}/boundaries`, adminToken);
    const feature = arr(map.features)
      .map(obj)
      .find((f) => obj(f.properties).id === fx.partialId);
    expect(obj(feature?.properties)).toMatchObject({
      overallScore: null,
      status: 'PARTIAL_DATA',
      accessClass: null,
    });
  });

  // ---------------------------------------------------- görünürlük, yayın

  it('hides non-public records from everyone but the owner and ADMIN', async () => {
    const owner = await account();
    const other = await account();
    const id = await listing(owner.token);
    await drain();
    const urls = ['', '/status', '/services'].map(
      (s) => `${url('property', id)}${s}`,
    );
    const expectStatus = async (code: number, token?: string) => {
      for (const u of urls) {
        expect([u, (await get(u, token)).status]).toEqual([u, code]);
      }
    };
    await expectStatus(200);
    for (const data of [
      { status: 'INACTIVE' as const },
      { status: 'DRAFT' as const },
      { moderationStatus: 'BLOCKED' as const },
      { deletedAt: new Date() },
    ]) {
      await prisma.property.update({ where: { id }, data });
      await expectStatus(404);
      await expectStatus(404, other.token);
      await expectStatus(200, adminToken);
      await prisma.property.update({
        where: { id },
        data: {
          status: 'ACTIVE',
          moderationStatus: 'ALLOWED',
          deletedAt: null,
        },
      });
    }
    await prisma.user.update({
      where: { id: owner.userId },
      data: { isActive: false },
    });
    await expectStatus(404);

    const dev = await developer();
    const projectId = await project(dev.token, CENTER);
    expect((await get(url('project', projectId))).status).toBe(200);
    await prisma.developerProfile.update({
      where: { userId: dev.userId },
      data: { isActive: false },
    });
    expect((await get(url('project', projectId))).status).toBe(404);
    expect((await get(url('project', projectId), adminToken)).status).toBe(200);
  });

  it('answers 451 in production until publication is approved', async () => {
    const user = await account();
    const id = await listing(user.token);
    const previous = {
      env: process.env.NODE_ENV,
      flag: process.env.NEIGHBORHOOD_DATA_PUBLICATION_APPROVED,
      earthquake: process.env.EARTHQUAKE_DATA_PUBLICATION_APPROVED,
    };
    const earthquake = `/api/v1/hazards/properties/${id}/earthquake-analysis/status`;
    try {
      process.env.NODE_ENV = 'production';
      delete process.env.NEIGHBORHOOD_DATA_PUBLICATION_APPROVED;
      delete process.env.EARTHQUAKE_DATA_PUBLICATION_APPROVED;
      for (const u of [
        url('property', id),
        `${url('property', id)}/services`,
        `${base}/neighborhoods/${fx.fullId}`,
      ]) {
        const res = await get(u);
        expect(res.status).toBe(451);
        expect(JSON.stringify(res.body)).not.toContain(`${FULL_SCORE}`);
      }
      process.env.NEIGHBORHOOD_DATA_PUBLICATION_APPROVED = 'true';
      expect((await get(url('property', id))).status).toBe(200);
      // Deprem verisinin izni ayrıdır; bu bayrak onu açmaz.
      expect((await get(earthquake)).status).toBe(451);
    } finally {
      restore('NODE_ENV', previous.env);
      restore('NEIGHBORHOOD_DATA_PUBLICATION_APPROVED', previous.flag);
      restore('EARTHQUAKE_DATA_PUBLICATION_APPROVED', previous.earthquake);
    }
    expect((await get(url('property', id))).status).toBe(200);
  });
});

function restore(key: string, value: string | undefined) {
  if (value === undefined) delete process.env[key];
  else process.env[key] = value;
}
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
