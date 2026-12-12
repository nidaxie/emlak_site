import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { PrismaService } from '../src/database/prisma/prisma.service';
import { Role } from '../src/generated/prisma/enums';
import {
  TEST_CATALOG_SOURCE_ID,
  ensureTestBoundaries,
} from './catalog-fixture';
import { TEST_STRUCTURED_ADDRESS } from './strict-location';

// PAKET 3: public map search (bbox / radius) and the province/district
// polygon check of the location confirmation. Rows are tagged with a unique
// title/name stamp and every query filters on it, so data left by other
// suites in emlak_test cannot change the counts.

const password = 'password123';
const PREFIX = 'p3map-';
const DATASET = 'e2e-p3-admin';
const FP = 'a'.repeat(64);
// Van, away from the Konya points other suites use.
const C = { lat: 38.5, lng: 43.4 };
const M_PER_DEG_LAT = 111_320;
const mPerDegLng = M_PER_DEG_LAT * Math.cos((C.lat * Math.PI) / 180);
const north = (m: number) => C.lat + m / M_PER_DEG_LAT;
const east = (m: number) => C.lng + m / mPerDegLng;

type Rec = Record<string, unknown>;
const rec = (v: unknown) => v as Rec;
const items = (body: unknown) => rec(body).items as Rec[];

describe('Map search and boundary checks (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let origin = '';
  let seq = 0;
  let home: { cityId: string; districtId: string; neighborhoodId: string };
  const stamp = `P3MAP${Date.now()}`;

  const http = () => request(app.getHttpServer());

  async function cleanup() {
    await prisma.$executeRawUnsafe(
      `DELETE FROM admin_boundaries WHERE dataset = '${DATASET}'`,
    );
    await prisma.property.deleteMany({
      where: { title: { startsWith: 'P3MAP' } },
    });
    await prisma.project.deleteMany({
      where: { name: { startsWith: 'P3MAP' } },
    });
    await prisma.user.deleteMany({ where: { email: { startsWith: PREFIX } } });
    const cities = await prisma.city.findMany({
      where: { name: { startsWith: 'P3Map ' } },
      select: { id: true },
    });
    const ids = cities.map((c) => c.id);
    if (ids.length) {
      await prisma.neighborhood.deleteMany({
        where: { district: { cityId: { in: ids } } },
      });
      await prisma.district.deleteMany({ where: { cityId: { in: ids } } });
      await prisma.city.deleteMany({ where: { id: { in: ids } } });
    }
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    origin = app
      .get(ConfigService)
      .getOrThrow<string>('CORS_ORIGIN')
      .split(',')[0]
      .trim();
    await cleanup();
    const p = await place();
    home = { cityId: p.cityId, ...p.districts[0] };
    await ensureTestBoundaries(prisma, home);
  });

  afterAll(async () => {
    if (prisma) await cleanup();
    await app?.close();
  });

  async function account(role: Role) {
    seq += 1;
    const email = `${PREFIX}${Date.now()}-${seq}@example.com`;
    expect(
      (await http().post('/api/v1/auth/register').send({ email, password }))
        .status,
    ).toBe(201);
    await prisma.user.update({ where: { email }, data: { role } });
    const login = await http()
      .post('/api/v1/auth/login')
      .set('Origin', origin)
      .send({ email, password });
    expect(login.status).toBe(200);
    const body = rec(login.body);
    return {
      email,
      token: body.accessToken as string,
      userId: rec(body.user).id as string,
    };
  }

  async function agent() {
    const owner = await account(Role.AGENT);
    const profile = await prisma.agentProfile.create({
      data: {
        userId: owner.userId,
        slug: `${PREFIX}${owner.userId}`,
        companyName: 'P3 Emlak',
        phone: '+905551110000',
        email: owner.email,
        taxNumber: '1234567890',
        city: 'Van',
        district: 'Tusba',
        address: 'Ofis adresi 1',
      },
    });
    return { ...owner, profileId: profile.id };
  }

  async function developer(
    type: 'CONTRACTOR' | 'CONSTRUCTION_COMPANY' = 'CONSTRUCTION_COMPANY',
  ) {
    const owner = await account(Role[type]);
    const profile = await prisma.developerProfile.create({
      data: {
        userId: owner.userId,
        profileType: type,
        slug: `${PREFIX}${owner.userId}`,
        displayName: 'P3 Yapı',
        legalName: 'P3 Yapı A.Ş.',
        phone: '+905551110001',
        email: owner.email,
        taxNumber: '1234567891',
        contractorLicenseNumber: 'L-1',
        city: 'Van',
        district: 'Tusba',
        address: 'Ofis adresi 2',
      },
    });
    return { ...owner, profileId: profile.id };
  }

  async function place(districts = ['Bir']) {
    seq += 1;
    const city = await prisma.city.create({
      data: {
        name: `P3Map ${Date.now()} ${seq}`,
        sourceId: TEST_CATALOG_SOURCE_ID,
      },
    });
    const out: Array<{ districtId: string; neighborhoodId: string }> = [];
    for (const name of districts) {
      const district = await prisma.district.create({
        data: { cityId: city.id, name, sourceId: TEST_CATALOG_SOURCE_ID },
      });
      const nb = await prisma.neighborhood.create({
        data: {
          districtId: district.id,
          name: 'Merkez',
          sourceId: TEST_CATALOG_SOURCE_ID,
        },
      });
      out.push({ districtId: district.id, neighborhoodId: nb.id });
    }
    return { cityId: city.id, districts: out };
  }

  /** A visible, confirmed listing written directly (read-path fixture). */
  async function listing(
    owner: { profileId: string },
    lat: number,
    lng: number,
    extra: Record<string, unknown> = {},
  ) {
    seq += 1;
    const row = await prisma.property.create({
      data: {
        title: `${stamp} ilan ${seq}`,
        description: 'Gizli açıklama metni',
        addressNote: 'Özel adres tarifi',
        listingType: 'SALE',
        propertyType: 'APARTMENT',
        price: 1_000_000 + seq * 1000,
        currency: 'TRY',
        rooms: 3,
        livingRooms: 1,
        grossAreaM2: 120,
        sellerType: 'AGENT',
        agentProfileId: owner.profileId,
        ...home,
        address: 'Merkez, Test Caddesi, No: 1',
        status: 'ACTIVE',
        addressFingerprint: FP,
        confirmedAddressFingerprint: FP,
        locationStatus: 'CONFIRMED',
        locationSource: 'MANUAL_PIN',
        locationConfirmedAt: new Date(),
        latitude: lat,
        longitude: lng,
        ...extra,
      },
      select: { id: true },
    });
    return row.id;
  }

  const bbox = (n: number, s: number, e: number, w: number) =>
    `north=${n}&south=${s}&east=${e}&west=${w}`;

  async function mapIds(query: string) {
    const res = await http().get(
      `/api/v1/properties/map?search=${stamp}&${query}`,
    );
    expect(res.status).toBe(200);
    return res;
  }

  it('returns listings inside the bounding box only, edges included', async () => {
    const owner = await agent();
    const inside = await listing(owner, north(100), east(100));
    const edge = await listing(owner, north(1000), C.lng); // on the north edge
    const outside = await listing(owner, north(5000), east(5000));
    const res = await mapIds(
      bbox(north(1000), north(-1000), east(1000), east(-1000)),
    );
    const ids = items(res.body).map((i) => i.id);
    expect(ids).toEqual(expect.arrayContaining([inside, edge]));
    expect(ids).not.toContain(outside);
    expect(rec(res.body).total).toBe(2);
    expect(rec(res.body).limited).toBe(false);
  });

  it('returns only marker fields, never private or internal data', async () => {
    const owner = await agent();
    const id = await listing(owner, north(-3000), east(-3000));
    const res = await mapIds(
      bbox(north(-2900), north(-3100), east(-2900), east(-3100)),
    );
    const marker = items(res.body).find((i) => i.id === id)!;
    expect(marker).toBeDefined();
    expect(typeof marker.latitude).toBe('string');
    expect(marker.price).toMatch(/^\d+\.\d{2}$/);
    for (const key of [
      'description',
      'addressNote',
      'addressFingerprint',
      'confirmedAddressFingerprint',
      'locationStatus',
      'agentProfileId',
      'ownerUserId',
    ]) {
      expect(marker).not.toHaveProperty(key);
    }
  });

  it('applies the list filters together with the area', async () => {
    const owner = await agent();
    const cheap = await listing(owner, north(-6000), C.lng, { price: 500_000 });
    const dear = await listing(owner, north(-6000), east(50), {
      price: 9_000_000,
    });
    const rent = await listing(owner, north(-6000), east(100), {
      listingType: 'RENT',
      price: 20_000,
    });
    const area = bbox(north(-5900), north(-6100), east(200), east(-100));
    const byPrice = await mapIds(`${area}&maxPrice=1000000`);
    const ids = items(byPrice.body).map((i) => i.id);
    expect(ids).toEqual(expect.arrayContaining([cheap, rent]));
    expect(ids).not.toContain(dear);
    const rentOnly = await mapIds(`${area}&listingType=RENT`);
    expect(items(rentOnly.body).map((i) => i.id)).toEqual([rent]);
    const none = await mapIds(`${area}&minPrice=99000000`);
    expect(items(none.body)).toEqual([]);
    expect(rec(none.body).total).toBe(0);
  });

  it('reports a limited result instead of hiding it', async () => {
    const owner = await agent();
    for (let i = 0; i < 4; i += 1)
      await listing(owner, north(-9000), east(i * 20));
    const res = await mapIds(
      `${bbox(north(-8900), north(-9100), east(200), east(-100))}&markerLimit=2`,
    );
    expect(items(res.body)).toHaveLength(2);
    expect(rec(res.body).total).toBe(4);
    expect(rec(res.body).limited).toBe(true);
  });

  it('finds listings within a radius in metres, ordered by distance', async () => {
    const owner = await agent();
    const center = { lat: north(20_000), lng: C.lng };
    const at = (m: number) => center.lat + m / M_PER_DEG_LAT;
    const m0 = await listing(owner, at(0), center.lng);
    const m400 = await listing(owner, at(400), center.lng);
    const m900 = await listing(owner, at(900), center.lng);
    const m2500 = await listing(owner, at(2500), center.lng);
    const m8000 = await listing(owner, at(8000), center.lng);
    const q = (r: number) =>
      mapIds(`centerLat=${center.lat}&centerLng=${center.lng}&radius=${r}`);
    const r500 = items((await q(500)).body).map((i) => i.id);
    const r1k = items((await q(1000)).body);
    const r3k = items((await q(3000)).body).map((i) => i.id);
    expect(r500).toEqual([m0, m400]);
    expect(r1k.map((i) => i.id)).toEqual([m0, m400, m900]);
    expect(r3k).toEqual([m0, m400, m900, m2500]);
    expect(r3k).not.toContain(m8000);
    expect(r1k[2].distanceM).toBeGreaterThan(850);
    expect(r1k[2].distanceM).toBeLessThan(950);
  });

  it('includes a listing exactly on the radius', async () => {
    const owner = await agent();
    const center = { lat: north(30_000), lng: C.lng };
    const id = await listing(owner, center.lat + 1000 / M_PER_DEG_LAT, C.lng);
    const probe = await mapIds(
      `centerLat=${center.lat}&centerLng=${center.lng}&radius=5000`,
    );
    const exact = items(probe.body).find((i) => i.id === id)!
      .distanceM as number;
    const at = await mapIds(
      `centerLat=${center.lat}&centerLng=${center.lng}&radius=${exact + 1}`,
    );
    expect(items(at.body).map((i) => i.id)).toContain(id);
    const below = await mapIds(
      `centerLat=${center.lat}&centerLng=${center.lng}&radius=${Math.floor(exact) - 2}`,
    );
    expect(items(below.body).map((i) => i.id)).not.toContain(id);
  });

  it('rejects invalid map areas', async () => {
    const base = `/api/v1/properties/map?search=${stamp}`;
    const bad = [
      '',
      'north=38&south=37&east=43',
      'north=37&south=38&east=44&west=43',
      'north=38&south=37&east=43&west=44',
      'north=45&south=30&east=44&west=26',
      'north=91&south=37&east=44&west=43',
      'centerLat=38.5&centerLng=43.4',
      'centerLat=38.5&centerLng=43.4&radius=-5',
      'centerLat=38.5&centerLng=43.4&radius=50',
      'centerLat=38.5&centerLng=43.4&radius=999999',
      'centerLat=abc&centerLng=43.4&radius=1000',
      'north=38&south=37&east=44&west=43&markerLimit=10000',
    ];
    for (const q of bad) {
      const res = await http().get(`${base}&${q}`);
      expect({ q, status: res.status }).toEqual({ q, status: 400 });
    }
  });

  it('never returns hidden or unconfirmed listings', async () => {
    const owner = await agent();
    const lat = north(-12_000);
    const visible = await listing(owner, lat, C.lng);
    const hidden = [
      await listing(owner, lat, east(10), { status: 'DRAFT' }),
      await listing(owner, lat, east(20), { status: 'INACTIVE' }),
      await listing(owner, lat, east(30), { deletedAt: new Date() }),
      await listing(owner, lat, east(40), { moderationStatus: 'BLOCKED' }),
      await listing(owner, lat, east(50), { locationStatus: 'UNVERIFIED' }),
      // Address changed after the confirmation: stale fingerprint.
      await listing(owner, lat, east(60), {
        addressFingerprint: 'b'.repeat(64),
      }),
    ];
    const suspended = await agent();
    hidden.push(await listing(suspended, lat, east(70)));
    await prisma.agentProfile.update({
      where: { id: suspended.profileId },
      data: { isActive: false },
    });
    const inactiveUser = await agent();
    hidden.push(await listing(inactiveUser, lat, east(80)));
    await prisma.user.update({
      where: { id: inactiveUser.userId },
      data: { isActive: false },
    });
    const res = await mapIds(
      bbox(north(-11_900), north(-12_100), east(200), east(-100)),
    );
    expect(items(res.body).map((i) => i.id)).toEqual([visible]);
    expect(rec(res.body).total).toBe(1);
  });

  it('searches projects on the map, one marker per project', async () => {
    const dev = await developer();
    const lat = north(40_000);
    const make = async (extra: Record<string, unknown> = {}) => {
      seq += 1;
      return (
        await prisma.project.create({
          data: {
            developerProfileId: dev.profileId,
            name: `${stamp} proje ${seq}`,
            status: 'ACTIVE',
            projectType: 'RESIDENTIAL_PROJECT',
            description: 'Gizli proje açıklaması',
            ...home,
            address: 'Merkez, Proje Caddesi, No: 2',
            constructionStatus: 'UNDER_CONSTRUCTION',
            startingPrice: 2_500_000,
            currency: 'TRY',
            addressFingerprint: FP,
            confirmedAddressFingerprint: FP,
            locationStatus: 'CONFIRMED',
            locationSource: 'MANUAL_PIN',
            locationConfirmedAt: new Date(),
            latitude: lat,
            longitude: C.lng,
            ...extra,
          },
          select: { id: true },
        })
      ).id;
    };
    const shown = await make();
    const near = await make({ latitude: lat + 2000 / M_PER_DEG_LAT });
    const draft = await make({ status: 'DRAFT' });
    const stale = await make({ addressFingerprint: 'c'.repeat(64) });
    const box = await http().get(
      `/api/v1/projects/map?search=${stamp}&${bbox(lat + 0.001, lat - 0.001, C.lng + 0.001, C.lng - 0.001)}`,
    );
    expect(box.status).toBe(200);
    expect(items(box.body).map((i) => i.id)).toEqual([shown]);
    const marker = items(box.body)[0];
    expect(marker.startingPrice).toBe('2500000.00');
    expect(marker).not.toHaveProperty('description');
    const radius = await http().get(
      `/api/v1/projects/map?search=${stamp}&centerLat=${lat}&centerLng=${C.lng}&radius=3000`,
    );
    const ids = items(radius.body).map((i) => i.id);
    expect(ids).toEqual([shown, near]);
    expect(ids).not.toContain(draft);
    expect(ids).not.toContain(stale);
  });

  it('leaks no private location fields or hidden coordinates on any public surface', async () => {
    const owner = await agent();
    const lat = 37.61;
    const visible = await listing(owner, lat, 33.111111);
    // A draft is not public at all; listings with an unconfirmed or
    // outdated location stay public, but without coordinates.
    const draftId = await listing(owner, lat, 33.222222, { status: 'DRAFT' });
    await listing(owner, lat, 33.333333, {
      addressFingerprint: 'c'.repeat(64),
    });
    await listing(owner, lat, 33.444444, { locationStatus: 'UNVERIFIED' });
    const slug = `${PREFIX}${owner.userId}`;
    const viewer = await account(Role.USER);
    expect(
      (
        await http()
          .post(`/api/v1/favorites/${visible}`)
          .set('Authorization', `Bearer ${viewer.token}`)
      ).status,
    ).toBeLessThan(300);
    const bodies = await Promise.all(
      [
        `/api/v1/properties?search=${stamp}&limit=50`,
        `/api/v1/properties/${visible}`,
        `/api/v1/properties/map?${bbox(lat + 0.1, lat - 0.1, 33.6, 33.0)}`,
        `/api/v1/agents/${slug}`,
        `/api/v1/agents/${slug}/properties`,
        `/api/v1/agents/${slug}/showcase`,
        '/api/v1/favorites',
      ].map(async (url) => {
        const res = await http()
          .get(url)
          .set('Authorization', `Bearer ${viewer.token}`);
        expect(res.status).toBe(200);
        return { url, text: JSON.stringify(res.body) };
      }),
    );
    for (const { url, text } of bodies) {
      for (const key of [
        'addressNote',
        'addressFingerprint',
        'confirmedAddressFingerprint',
        'candidateId',
        'geocodeProvider',
        'geocodeConfidence',
        'locationSource',
        'Özel adres tarifi',
      ]) {
        expect({ url, leaked: text.includes(key) ? key : null }).toEqual({
          url,
          leaked: null,
        });
      }
      expect(text).not.toContain(draftId);
      for (const lng of ['33.222222', '33.333333', '33.444444']) {
        expect(text).not.toContain(lng);
      }
    }
    // The visible record does carry its confirmed point where coordinates
    // belong (detail and map).
    expect(bodies[1].text).toContain('33.111111');
    expect(bodies[2].text).toContain('33.111111');
  });

  it.each(['CONTRACTOR', 'CONSTRUCTION_COMPANY'] as const)(
    'runs the project flow for %s: publish needs a confirmed location, the public map shows it',
    async (type) => {
      const dev = await developer(type);
      const auth = { Authorization: `Bearer ${dev.token}` };
      const created = await http()
        .post('/api/v1/projects')
        .set(auth)
        .send({
          name: `${stamp} akış ${type}`,
          projectType: 'RESIDENTIAL_PROJECT',
          description: 'Uçtan uca harita akışı test projesi.',
          constructionStatus: 'UNDER_CONSTRUCTION',
          blockCount: 2,
          ...TEST_STRUCTURED_ADDRESS,
          ...home,
        });
      expect(created.status).toBe(201);
      const id = rec(created.body).id as string;
      const unit = await http()
        .post(`/api/v1/projects/${id}/unit-types`)
        .set(auth)
        .send({
          name: '2+1 Daire',
          rooms: 2,
          livingRooms: 1,
          grossAreaMinM2: '95',
          grossAreaMaxM2: '110',
          netAreaMinM2: '80',
          netAreaMaxM2: '95',
          totalUnits: 10,
          availableUnits: 4,
          minPrice: '3200000',
          maxPrice: '3900000',
        });
      expect(unit.status).toBe(201);
      const image = await http()
        .post(`/api/v1/projects/${id}/images`)
        .set(auth)
        .attach('file', Buffer.from([0xff, 0xd8, 0xff, 0xd9]), {
          filename: 'p.jpg',
          contentType: 'image/jpeg',
        });
      expect(image.status).toBe(201);

      const blocked = await http()
        .post(`/api/v1/projects/${id}/publish`)
        .set(auth);
      expect(blocked.status).toBe(400);
      expect(rec(blocked.body).code).toBe('LOCATION_CONFIRMATION_REQUIRED');

      // Two points well inside Turkey, apart from the other tests' points.
      const pin =
        type === 'CONTRACTOR'
          ? { latitude: north(60_000), longitude: C.lng }
          : { latitude: north(-60_000), longitude: east(-60_000) };
      const confirmed = await http()
        .put(`/api/v1/projects/${id}/location`)
        .set(auth)
        .send({
          addressFingerprint: rec(created.body).addressFingerprint,
          ...pin,
        });
      expect(confirmed.status).toBe(200);
      expect(rec(confirmed.body).locationStatus).toBe('CONFIRMED');
      const published = await http()
        .post(`/api/v1/projects/${id}/publish`)
        .set(auth);
      expect(published.status).toBe(201);

      const detail = await http().get(`/api/v1/projects/${id}`);
      expect(detail.status).toBe(200);
      expect(Number(rec(detail.body).latitude)).toBeCloseTo(pin.latitude, 5);
      const area = `search=${stamp}&centerLat=${pin.latitude}&centerLng=${pin.longitude}&radius=500`;
      const onMap = await http().get(`/api/v1/projects/map?${area}`);
      expect(items(onMap.body).map((i) => i.id)).toEqual([id]);

      // A published project's address cannot change without a new
      // confirmation; the public marker stays where it was confirmed.
      const moved = await http()
        .patch(`/api/v1/projects/${id}`)
        .set(auth)
        .send({ street: 'Başka Caddesi' });
      expect(moved.status).toBe(400);
      expect(rec(moved.body).code).toBe('LOCATION_CONFIRMATION_REQUIRED');
      const after = await http().get(`/api/v1/projects/map?${area}`);
      expect(items(after.body).map((i) => i.id)).toEqual([id]);
    },
  );

  describe('province / district polygon check on confirmation', () => {
    // Synthetic boundaries: province A (two districts) and province B north
    // of it; a large ADM0 square so the Turkey check passes.
    const A = { s: 38.0, n: 38.2, w: 43.0, e: 43.4 };
    const square = (s: number, n: number, w: number, e: number) =>
      `ST_Multi(ST_MakeEnvelope(${w}, ${s}, ${e}, ${n}, 4326))`;

    let owner: Awaited<ReturnType<typeof agent>>;
    let areaA: Awaited<ReturnType<typeof place>>;
    let areaB: Awaited<ReturnType<typeof place>>;

    beforeAll(async () => {
      owner = await agent();
      areaA = await place(['Bati', 'Dogu', 'Sinirsiz']);
      areaB = await place(['Kuzey']);
      const insert = async (
        level: string,
        src: string,
        geom: string,
        cityId: string | null,
        districtId: string | null,
      ) =>
        prisma.$executeRawUnsafe(
          `INSERT INTO admin_boundaries (level, dataset, "sourceId", name, "cityId", "districtId",
             "matchStatus", "isActive", source, license, "sourceVersion", geom)
           VALUES ('${level}', '${DATASET}', '${src}', '${src}', ${cityId ? `'${cityId}'` : 'NULL'},
             ${districtId ? `'${districtId}'` : 'NULL'}, '${level === 'ADM0' ? 'NOT_APPLICABLE' : 'MATCHED'}',
             true, 'e2e', 'e2e', 'e2e', ${geom})`,
        );
      await insert('ADM0', 'tr', square(35, 42.5, 27, 45), null, null);
      await insert('ADM1', 'a', square(A.s, A.n, A.w, A.e), areaA.cityId, null);
      await insert(
        'ADM1',
        'b',
        square(A.n, A.n + 0.2, A.w, A.e),
        areaB.cityId,
        null,
      );
      await insert(
        'ADM2',
        'a1',
        square(A.s, A.n, A.w, 43.2),
        areaA.cityId,
        areaA.districts[0].districtId,
      );
      await insert(
        'ADM2',
        'a2',
        square(A.s, A.n, 43.2, A.e),
        areaA.cityId,
        areaA.districts[1].districtId,
      );
      await insert(
        'ADM2',
        'b1',
        square(A.n, A.n + 0.2, A.w, A.e),
        areaB.cityId,
        areaB.districts[0].districtId,
      );
    });

    async function draft(
      cityId: string,
      d: { districtId: string; neighborhoodId: string },
    ) {
      const res = await http()
        .post('/api/v1/properties')
        .set('Authorization', `Bearer ${owner.token}`)
        .send({
          title: `${stamp} onay`,
          description: 'Konum onayı sınır testi ilanı.',
          listingType: 'SALE',
          propertyType: 'APARTMENT',
          price: 1000000,
          grossAreaM2: 100,
          rooms: 3,
          livingRooms: 1,
          ...TEST_STRUCTURED_ADDRESS,
          cityId,
          districtId: d.districtId,
          neighborhoodId: d.neighborhoodId,
        });
      expect(res.status).toBe(201);
      return rec(res.body);
    }

    async function confirm(row: Rec, latitude: number, longitude: number) {
      return http()
        .put(`/api/v1/properties/${row.id as string}/location`)
        .set('Authorization', `Bearer ${owner.token}`)
        .send({
          addressFingerprint: row.addressFingerprint,
          latitude,
          longitude,
        });
    }

    it('accepts a pin inside the selected province and district', async () => {
      const row = await draft(areaA.cityId, areaA.districts[0]);
      const res = await confirm(row, 38.1, 43.1);
      expect(res.status).toBe(200);
      const check = rec(rec(res.body).locationCheck);
      expect(check.province).toBe('MATCH');
      expect(check.district).toBe('MATCH');
    });

    it('rejects a pin in another province', async () => {
      const row = await draft(areaA.cityId, areaA.districts[0]);
      const res = await confirm(row, 38.3, 43.1);
      expect(res.status).toBe(422);
      expect(rec(res.body).code).toBe('LOCATION_PROVINCE_MISMATCH');
    });

    it('rejects a pin in another district of the same province', async () => {
      const row = await draft(areaA.cityId, areaA.districts[0]);
      const res = await confirm(row, 38.1, 43.3);
      expect(res.status).toBe(422);
      expect(rec(res.body).code).toBe('LOCATION_DISTRICT_MISMATCH');
      const stored = await prisma.property.findUniqueOrThrow({
        where: { id: row.id as string },
        select: { latitude: true, locationStatus: true },
      });
      expect(stored.latitude).toBeNull();
      expect(stored.locationStatus).not.toBe('CONFIRMED');
    });

    it('treats a pin a few metres over the district border as uncertain, not a mismatch', async () => {
      const row = await draft(areaA.cityId, areaA.districts[0]);
      const res = await confirm(row, 38.1, 43.2 + 20 / mPerDegLng);
      expect(res.status).toBe(200);
      expect(rec(rec(res.body).locationCheck).district).toBe('UNCERTAIN');
    });

    it('does not pass a district that has no boundary while data is loaded', async () => {
      const row = await draft(areaA.cityId, areaA.districts[2]);
      const res = await confirm(row, 38.1, 43.1);
      expect(res.status).toBe(503);
      expect(rec(res.body).code).toBe('LOCATION_VALIDATION_UNAVAILABLE');
    });

    it.each(['ADM2', 'ADM1'])(
      'fails closed when no %s data is active at all (no auto pass)',
      async (level) => {
        const row = await draft(areaA.cityId, areaA.districts[0]);
        // Only in emlak_test: switch the whole level off, then restore it.
        const ids = await prisma.$queryRawUnsafe<Array<{ id: string }>>(
          `UPDATE admin_boundaries SET "isActive" = false
            WHERE level = $1 AND "isActive" RETURNING id::text`,
          level,
        );
        try {
          const res = await confirm(row, 38.1, 43.1);
          expect(res.status).toBe(503);
          expect(rec(res.body)).toMatchObject({
            code: 'LOCATION_VALIDATION_UNAVAILABLE',
            message:
              'Konum doğrulama hizmeti şu anda kullanılamıyor. Lütfen daha sonra tekrar deneyin.',
          });
          // No internal detail (reason, checks) reaches the client.
          expect(rec(res.body).reason).toBeUndefined();
          expect(rec(res.body).checks).toBeUndefined();
          const stored = await prisma.property.findUniqueOrThrow({
            where: { id: row.id as string },
            select: { latitude: true, locationStatus: true },
          });
          expect(stored.latitude).toBeNull();
          expect(stored.locationStatus).not.toBe('CONFIRMED');
        } finally {
          await prisma.$executeRawUnsafe(
            `UPDATE admin_boundaries SET "isActive" = true WHERE id::text = ANY($1)`,
            ids.map((r) => r.id),
          );
        }
        // Restored: the same pin is accepted again.
        expect((await confirm(row, 38.1, 43.1)).status).toBe(200);
      },
    );

    it('returns district and province bounds from the active data', async () => {
      const city = await prisma.city.findUniqueOrThrow({
        where: { id: areaA.cityId },
        select: { name: true },
      });
      // Test catalog rows have a negative sourceId, so they count as catalog.
      const district = await http()
        .get('/api/v1/locations/area-bounds')
        .query({ city: city.name, district: 'Bati' });
      expect(district.body).toEqual({
        level: 'DISTRICT',
        west: 43,
        south: 38,
        east: 43.2,
        north: 38.2,
      });
      const province = await http()
        .get('/api/v1/locations/area-bounds')
        .query({ city: city.name, district: 'Sinirsiz' });
      expect(province.body).toMatchObject({ level: 'CITY', east: 43.4 });
      const none = await http()
        .get('/api/v1/locations/area-bounds')
        .query({ city: 'Olmayan Şehir' });
      expect(none.body).toEqual({ level: null });
    });

    it('uses the active ADM0 polygon for the Turkey check', async () => {
      const row = await draft(areaA.cityId, areaA.districts[0]);
      // Edirne: inside the Natural Earth Turkey, outside the e2e ADM0 square.
      const res = await confirm(row, 41.6771, 26.5557);
      expect(res.status).toBe(422);
      expect(rec(res.body).code).toBe('LOCATION_OUTSIDE_TURKEY');
    });
  });
});
