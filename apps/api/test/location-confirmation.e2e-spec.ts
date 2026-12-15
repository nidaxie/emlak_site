import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import request, { type Response } from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { PrismaService } from '../src/database/prisma/prisma.service';
import {
  DeveloperProfileType,
  PostalCodeStatus,
  Role,
} from '../src/generated/prisma/enums';
import {
  GEOCODING_CONFIG,
  GEOCODING_PROVIDER,
} from '../src/modules/geocoding/geocoding.tokens';
import type { GeocodingConfig } from '../src/modules/geocoding/geocoding.config';
import { GeocodingService } from '../src/modules/geocoding/geocoding.service';
import { signCandidate } from '../src/modules/geocoding/candidate-token';
import {
  FIXTURE_POINT,
  FixtureGeocodingProvider,
  fixturePlace,
} from '../src/modules/geocoding/providers/fixture.provider';
import type {
  ForwardQuery,
  ProviderPlace,
} from '../src/modules/geocoding/providers/geocoding-provider';
import {
  TEST_CATALOG_SOURCE_ID,
  ensureTestBoundaries,
} from './catalog-fixture';

// Paket 1: geocoding endpoints and location confirmation with the fixture
// provider (no Geoapify calls, no quota). Needs the location_boundaries
// rows from prisma/import-location-boundaries.mjs in emlak_test.
process.env.GEOCODING_PROVIDER = 'fixture';
process.env.GEOCODING_USER_SEARCH_PER_MINUTE = '1000';
process.env.GEOCODING_USER_AUTOCOMPLETE_PER_MINUTE = '1000';
process.env.GEOCODING_BACKEND_DAILY_CREDITS = '1000000';

const password = 'password123';
const prefix = 'paket1-';
const placePrefix = 'Paket1';
const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
const PARIS = { latitude: 48.8566, longitude: 2.3522 };
const SAMOS = { latitude: 37.754, longitude: 26.977 };
// About 130 m outside the 1:10m Turkey polygon, not in another country.
const COAST = { latitude: 40.98, longitude: 29.03 };

type Owner = { token: string; base: string; userId: string };

describe('Geocoding and location confirmation (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let provider: FixtureGeocodingProvider;
  let geocoding: GeocodingService;
  let origin = '';
  let sequence = 0;
  let place: { cityId: string; districtId: string; neighborhoodId: string };
  let cityName = '';
  let otherHood = '';

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    provider = app.get(GEOCODING_PROVIDER);
    geocoding = app.get(GeocodingService);
    origin = app
      .get(ConfigService)
      .getOrThrow<string>('CORS_ORIGIN')
      .split(',')[0]
      .trim();
    const boundaries = await prisma.locationBoundary.count({
      where: { code: 'TUR' },
    });
    if (boundaries !== 1) {
      throw new Error(
        'emlak_test needs location_boundaries (run prisma/import-location-boundaries.mjs)',
      );
    }
    await cleanup();
    await createPlaces();
  });

  // No LOCATION_PUBLISH_MODE: the application default (strict since
  // Paket 2). Tests of the legacy switch set it explicitly.
  beforeEach(() => {
    provider.reset();
    (geocoding as unknown as { cooldownUntil: number }).cooldownUntil = 0;
    delete process.env.LOCATION_PUBLISH_MODE;
  });
  const legacyMode = () => {
    process.env.LOCATION_PUBLISH_MODE = 'legacy';
  };

  afterAll(async () => {
    delete process.env.LOCATION_PUBLISH_MODE;
    if (prisma) await cleanup();
    await app?.close();
  });

  async function cleanup() {
    const users = { email: { startsWith: prefix } };
    await prisma.property.deleteMany({
      where: {
        OR: [
          { ownerUser: users },
          { agentProfile: { user: users } },
          { developerProfile: { user: users } },
        ],
      },
    });
    await prisma.project.deleteMany({
      where: { developerProfile: { user: users } },
    });
    await prisma.user.deleteMany({ where: users });
    const cities = await prisma.city.findMany({
      where: { name: { startsWith: placePrefix } },
      select: { id: true },
    });
    const cityIds = cities.map((city) => city.id);
    await prisma.neighborhood.deleteMany({
      where: { district: { cityId: { in: cityIds } } },
    });
    await prisma.district.deleteMany({ where: { cityId: { in: cityIds } } });
    await prisma.city.deleteMany({ where: { id: { in: cityIds } } });
  }

  function unique(name: string) {
    sequence += 1;
    return `${name}${Date.now()}${sequence}`;
  }

  async function createPlaces() {
    cityName = `${placePrefix} Konya ${unique('')}`;
    const city = await prisma.city.create({
      data: { name: cityName, sourceId: TEST_CATALOG_SOURCE_ID },
    });
    const district = await prisma.district.create({
      data: {
        cityId: city.id,
        name: 'Selçuklu',
        sourceId: TEST_CATALOG_SOURCE_ID,
      },
    });
    const hood = await prisma.neighborhood.create({
      data: {
        districtId: district.id,
        name: 'Yazır',
        sourceId: TEST_CATALOG_SOURCE_ID,
        postalCode: '42050',
        postalCodeStatus: PostalCodeStatus.OFFICIAL,
      },
    });
    const other = await prisma.neighborhood.create({
      data: {
        districtId: district.id,
        name: 'Bosna',
        sourceId: TEST_CATALOG_SOURCE_ID,
      },
    });
    otherHood = other.id;
    place = {
      cityId: city.id,
      districtId: district.id,
      neighborhoodId: hood.id,
    };
    // Synthetic polygons (province/district checks fail closed). The point
    // 37.85, 32.45 sits ~25 m outside the district polygon: a border case
    // (UNCERTAIN), where the provider's district stays the deciding signal.
    await ensureTestBoundaries(prisma, place, {
      holes: [{ latitude: 37.85, longitude: 32.45, halfSizeDeg: 0.0003 }],
    });
  }

  const http = () => request(app.getHttpServer());
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

  async function account(role: Role = Role.USER) {
    const email = `${unique(prefix)}@example.com`;
    expect(
      (await http().post('/api/v1/auth/register').send({ email, password }))
        .status,
    ).toBe(201);
    if (role !== Role.USER) {
      await prisma.user.update({ where: { email }, data: { role } });
    }
    const loggedIn = await http()
      .post('/api/v1/auth/login')
      .set('Origin', origin)
      .send({ email, password });
    expect(loggedIn.status).toBe(200);
    const body = data(loggedIn);
    return {
      email,
      token: text(body.accessToken),
      userId: text(nested(body.user).id),
    };
  }

  async function agent(): Promise<Owner> {
    const user = await account(Role.AGENT);
    await prisma.agentProfile.create({
      data: {
        userId: user.userId,
        slug: unique(prefix),
        companyName: 'Paket1 Emlak',
        phone: '+905551110000',
        email: user.email,
        taxNumber: '1234567890',
        city: 'Konya',
        district: 'Selçuklu',
        address: 'Ofis adresi 1',
      },
    });
    return { ...user, base: '/api/v1/properties' };
  }

  async function developer(): Promise<Owner> {
    const user = await account(Role.CONTRACTOR);
    await prisma.developerProfile.create({
      data: {
        userId: user.userId,
        profileType: DeveloperProfileType.CONTRACTOR,
        slug: unique(prefix),
        displayName: 'Paket1 Yapı',
        legalName: 'Paket1 Yapı Ltd',
        phone: '+905551110000',
        email: user.email,
        taxNumber: '12345678901',
        contractorLicenseNumber: 'YB-42/1001',
        city: 'Konya',
        district: 'Selçuklu',
        address: 'Ofis adresi 1',
      },
    });
    return { ...user, base: '/api/v1/developer-properties' };
  }

  async function individual(): Promise<Owner> {
    return { ...(await account(Role.USER)), base: '/api/v1/user-properties' };
  }

  const listingBody = (extra: Record<string, unknown> = {}) => ({
    title: 'Paket1 satılık daire',
    description: 'Konum onayı testi için geniş ve aydınlık daire.',
    listingType: 'SALE',
    propertyType: 'APARTMENT',
    price: '1500000',
    grossAreaM2: '120',
    rooms: 3,
    livingRooms: 1,
    ...place,
    addressKind: 'BUILDING',
    street: 'Örnek Sokak',
    buildingNo: '24',
    ...extra,
  });

  const legacyBody = () => {
    const body: Record<string, unknown> = {
      ...listingBody(),
      address: 'Eski usul serbest adres 12',
    };
    delete body.addressKind;
    delete body.street;
    delete body.buildingNo;
    return body;
  };

  async function listing(owner: Owner, extra: Record<string, unknown> = {}) {
    const created = await http()
      .post(owner.base)
      .set(auth(owner.token))
      .send(listingBody(extra));
    expect(created.status).toBe(201);
    return {
      id: text(data(created).id),
      fingerprint: (data(created).addressFingerprint as string | null) ?? null,
    };
  }

  async function addImage(owner: Owner, id: string) {
    const image = await http()
      .post(`${owner.base}/${id}/images`)
      .set(auth(owner.token))
      .attach('file', jpeg, { filename: 'a.jpg', contentType: 'image/jpeg' });
    expect(image.status).toBe(201);
  }

  const publish = (owner: Owner, id: string) =>
    http().post(`${owner.base}/${id}/publish`).set(auth(owner.token));

  const patch = (owner: Owner, id: string, body: Record<string, unknown>) =>
    http().patch(`${owner.base}/${id}`).set(auth(owner.token)).send(body);

  const search = (
    owner: Owner,
    id: string,
    extra: Record<string, unknown> = {},
    target = 'property',
  ) =>
    http()
      .post('/api/v1/geocoding/search')
      .set(auth(owner.token))
      .send({ target, id, ...extra });

  const putLocation = (
    owner: Owner,
    id: string,
    body: Record<string, unknown>,
    base = owner.base,
  ) => http().put(`${base}/${id}/location`).set(auth(owner.token)).send(body);

  function firstCandidate(response: Response) {
    const candidates = (data(response).candidates ?? []) as Array<
      Record<string, unknown>
    >;
    return text(
      candidates.find((candidate) => candidate.candidateId)?.candidateId,
    );
  }

  async function confirmedListing(
    owner: Owner,
    extra: Record<string, unknown> = {},
  ) {
    const created = await listing(owner, extra);
    const found = await search(owner, created.id);
    expect(found.status).toBe(200);
    const confirmed = await putLocation(owner, created.id, {
      addressFingerprint: created.fingerprint,
      candidateId: firstCandidate(found),
    });
    expect(confirmed.status).toBe(200);
    return { ...created, body: data(confirmed) };
  }

  const building = (patchPlace: Partial<ProviderPlace> = {}) =>
    fixturePlace({
      county: cityName,
      city: 'Selçuklu',
      housenumber: '24',
      ...patchPlace,
    });

  const calls = (op: string) => provider.calls.filter((call) => call.op === op);

  describe('access', () => {
    it('requires login and an owner role', async () => {
      expect(
        (await http().post('/api/v1/geocoding/search').send({})).status,
      ).toBe(401);
      expect(
        (await http().get('/api/v1/geocoding/autocomplete?text=abc')).status,
      ).toBe(401);
      const admin = await account(Role.ADMIN);
      const response = await http()
        .post('/api/v1/geocoding/search')
        .set(auth(admin.token))
        .send({ target: 'property', id: place.cityId });
      expect(response.status).toBe(403);
    });

    it("does not geocode or confirm someone else's listing", async () => {
      const owner = await agent();
      const stranger = await agent();
      const { id, fingerprint } = await listing(owner);
      expect((await search(stranger, id)).status).toBe(404);
      expect((await search(stranger, id, {}, 'project')).status).toBe(404);
      const pin = await putLocation(stranger, id, {
        addressFingerprint: fingerprint,
        latitude: 37.87,
        longitude: 32.49,
      });
      expect(pin.status).toBe(404);
      expect(provider.calls).toHaveLength(0);
    });

    it('needs a structured address first', async () => {
      const owner = await agent();
      const created = await http()
        .post(owner.base)
        .set(auth(owner.token))
        .send(legacyBody());
      expect(created.status).toBe(201);
      const response = await search(owner, text(data(created).id));
      expect(response.status).toBe(400);
      expect(data(response).code).toBe('STRUCTURED_ADDRESS_REQUIRED');
      expect(provider.calls).toHaveLength(0);
    });
  });

  describe('forward search', () => {
    it('returns a signed building candidate and a map start, never a confirmation', async () => {
      const owner = await agent();
      const { id, fingerprint } = await listing(owner);
      const response = await search(owner, id);
      expect(response.status).toBe(200);
      const body = data(response);
      expect(body).toMatchObject({
        outcome: 'MATCHED',
        code: null,
        manualPinRecommended: false,
        addressFingerprint: fingerprint,
        provider: 'fixture',
      });
      expect(body.mapStart).toMatchObject({
        latitude: FIXTURE_POINT.lat,
        longitude: FIXTURE_POINT.lon,
        matchLevel: 'BUILDING',
      });
      expect(firstCandidate(response)).toContain('.');
      expect(text(body.attribution)).toContain('OpenStreetMap');
      // The query is built on the backend from catalog names.
      const query = provider.calls[0].input as ForwardQuery & { mode: string };
      expect(query).toMatchObject({
        mode: 'structured',
        province: cityName,
        district: 'Selçuklu',
        street: 'Örnek Sokak',
        housenumber: '24',
      });
      const stored = await prisma.property.findUniqueOrThrow({ where: { id } });
      expect(stored.locationStatus).toBe('UNVERIFIED');
      expect(stored.latitude).toBeNull();
    });

    it('tries one free-text query when the structured one finds no building', async () => {
      const owner = await agent();
      const { id } = await listing(owner);
      provider.setScript((op, input) =>
        op === 'search' && (input as { mode: string }).mode === 'structured'
          ? [building({ resultType: 'street', housenumber: null, lat: 37.88 })]
          : [building()],
      );
      const response = await search(owner, id);
      expect(data(response).outcome).toBe('MATCHED');
      expect(
        provider.calls.map((call) => (call.input as { mode: string }).mode),
      ).toEqual(['structured', 'text']);
    });

    it('returns street-level results only as a map start', async () => {
      const owner = await agent();
      const { id } = await listing(owner);
      provider.setScript(() => [
        building({ resultType: 'street', housenumber: null }),
      ]);
      const body = data(await search(owner, id));
      expect(body).toMatchObject({
        outcome: 'APPROXIMATE',
        manualPinRecommended: true,
      });
      expect(body.mapStart).toMatchObject({ matchLevel: 'STREET' });
      const candidates = body.candidates as Array<Record<string, unknown>>;
      expect(candidates.every((c) => c.candidateId === null)).toBe(true);
      expect(provider.calls).toHaveLength(2);
    });

    it('reports ambiguous, not found and mismatching results', async () => {
      const owner = await agent();
      const { id } = await listing(owner);
      provider.setScript(() => [
        building(),
        building({ lat: FIXTURE_POINT.lat + 0.02 }),
      ]);
      expect(data(await search(owner, id))).toMatchObject({
        outcome: 'AMBIGUOUS',
        code: 'ADDRESS_AMBIGUOUS',
        manualPinRecommended: true,
      });
      provider.setScript(() => []);
      expect(data(await search(owner, id))).toMatchObject({
        outcome: 'NOT_FOUND',
        code: 'ADDRESS_NOT_FOUND',
      });
      provider.setScript(() => [
        building({ county: 'Ankara', city: 'Çankaya' }),
      ]);
      expect(data(await search(owner, id))).toMatchObject({
        outcome: 'MISMATCH',
        code: 'ADDRESS_MISMATCH',
      });
      provider.setScript(() => [building({ housenumber: '26' })]);
      expect(data(await search(owner, id)).outcome).toBe('APPROXIMATE');
      // Echoed number without building-level evidence (FAZ 5.1 NEG-02).
      provider.setScript(() => [building({ confidenceBuilding: 0 })]);
      expect(data(await search(owner, id))).toMatchObject({
        outcome: 'APPROXIMATE',
        mapStart: { matchLevel: 'STREET' },
      });
      // A district the provider does not report is not a mismatch.
      provider.setScript(() => [building({ city: cityName })]);
      expect(data(await search(owner, id)).outcome).toBe('MATCHED');
    });

    it('drops candidates outside Turkey even when the provider says TR', async () => {
      const owner = await agent();
      const { id } = await listing(owner);
      provider.setScript(() => [
        building({ lat: PARIS.latitude, lon: PARIS.longitude }),
      ]);
      expect(data(await search(owner, id)).outcome).toBe('MISMATCH');
    });

    it('validates a proposed address change without saving it', async () => {
      const owner = await agent();
      const { id, fingerprint } = await listing(owner);
      const response = await search(owner, id, {
        address: { street: 'Yeni Sokak', buildingNo: '24' },
      });
      expect(response.status).toBe(200);
      expect(data(response).addressFingerprint).not.toBe(fingerprint);
      const stored = await prisma.property.findUniqueOrThrow({ where: { id } });
      expect(stored.street).toBe('Örnek Sokak');
      const partial = await search(owner, id, {
        address: { cityId: place.cityId },
      });
      expect(partial.status).toBe(400);
      const badFlag = await search(owner, id, {
        address: { siteHasMultipleBlocks: 'evet' },
      });
      expect(badFlag.status).toBe(400);
    });

    it('maps provider failures to stable codes without leaking details', async () => {
      const owner = await agent();
      const { id } = await listing(owner);
      provider.setScript(() => 'TIMEOUT');
      const timeout = await search(owner, id);
      expect(timeout.status).toBe(504);
      expect(data(timeout)).toMatchObject({
        statusCode: 504,
        code: 'GEOCODING_TIMEOUT',
      });
      provider.setScript(() => 'AUTH');
      const failed = await search(owner, id);
      expect(failed.status).toBe(503);
      expect(data(failed).code).toBe('GEOCODING_UNAVAILABLE');
      expect(JSON.stringify(failed.body)).not.toMatch(/apiKey|geoapify\.com/i);
      provider.setScript(() => 'RATE_LIMIT');
      const limited = await search(owner, id);
      expect(limited.status).toBe(429);
      expect(data(limited).code).toBe('GEOCODING_QUOTA_EXCEEDED');
      provider.setScript(null);
      const blocked = await search(owner, id);
      expect(blocked.status).toBe(429);
      expect(provider.calls).toHaveLength(3);
    });
  });

  describe('confirmation with a candidate', () => {
    it('confirms the location and fills the PostGIS point', async () => {
      const owner = await agent();
      const { id, body } = await confirmedListing(owner);
      expect(body).toMatchObject({
        locationStatus: 'CONFIRMED',
        locationSource: 'GEOCODER_CONFIRMED',
        geocodeProvider: 'fixture',
        geocodeMatchLevel: 'BUILDING',
        geocodeConfidence: 1,
        locationConfirmedForCurrentAddress: true,
        latitude: FIXTURE_POINT.lat.toFixed(6),
      });
      const [row] = await prisma.$queryRaw<Array<{ lon: number; lat: number }>>`
        SELECT ST_X(location::geometry) AS lon, ST_Y(location::geometry) AS lat
        FROM properties WHERE id = ${id}::uuid`;
      expect(row.lat).toBeCloseTo(FIXTURE_POINT.lat, 6);
      expect(row.lon).toBeCloseTo(FIXTURE_POINT.lon, 6);
    });

    it('refuses client-sent confirmation fields and forged candidates', async () => {
      const owner = await agent();
      const other = await agent();
      const { id, fingerprint } = await listing(owner);
      const forged = await putLocation(owner, id, {
        addressFingerprint: fingerprint,
        latitude: 37.87,
        longitude: 32.49,
        locationStatus: 'CONFIRMED',
        geocodeMatchLevel: 'BUILDING',
      });
      expect(forged.status).toBe(400);
      const candidate = firstCandidate(await search(owner, id));
      const [body, mac] = candidate.split('.');
      const payload = JSON.parse(
        Buffer.from(body, 'base64url').toString(),
      ) as Record<string, unknown>;
      const tampered = `${Buffer.from(JSON.stringify({ ...payload, lat: 39.9 })).toString('base64url')}.${mac}`;
      const tamperedResponse = await putLocation(owner, id, {
        addressFingerprint: fingerprint,
        candidateId: tampered,
      });
      expect(data(tamperedResponse).code).toBe('INVALID_CANDIDATE');
      // Bound to the listing and the user.
      const second = await listing(owner);
      const elsewhere = await putLocation(owner, second.id, {
        addressFingerprint: second.fingerprint,
        candidateId: candidate,
      });
      expect(data(elsewhere).code).toBe('INVALID_CANDIDATE');
      const theirs = await listing(other);
      const otherUser = await putLocation(other, theirs.id, {
        addressFingerprint: theirs.fingerprint,
        candidateId: candidate,
      });
      expect(otherUser.status).toBe(400);
      // Exactly one of candidate / pin.
      expect(
        (await putLocation(owner, id, { addressFingerprint: fingerprint }))
          .status,
      ).toBe(400);
      const both = await putLocation(owner, id, {
        addressFingerprint: fingerprint,
        candidateId: candidate,
        latitude: 37.8,
        longitude: 32.4,
      });
      expect(both.status).toBe(400);
      const stored = await prisma.property.findUniqueOrThrow({ where: { id } });
      expect(stored.locationStatus).toBe('UNVERIFIED');
    });

    it('rejects a stale fingerprint and a candidate for an older address', async () => {
      const owner = await agent();
      const { id, fingerprint } = await listing(owner);
      const candidate = firstCandidate(await search(owner, id));
      const stale = await putLocation(owner, id, {
        addressFingerprint: 'a'.repeat(64),
        candidateId: candidate,
      });
      expect(stale.status).toBe(409);
      expect(data(stale).code).toBe('STALE_ADDRESS_FINGERPRINT');
      const patched = await patch(owner, id, { buildingNo: '26' });
      expect(patched.status).toBe(200);
      const newFingerprint = data(patched).addressFingerprint;
      expect(newFingerprint).not.toBe(fingerprint);
      const old = await putLocation(owner, id, {
        addressFingerprint: newFingerprint,
        candidateId: candidate,
      });
      expect(old.status).toBe(409);
      expect(data(old).code).toBe('STALE_ADDRESS_FINGERPRINT');
    });

    it('applies an address change and the location atomically', async () => {
      const owner = await agent();
      const { id, fingerprint } = await listing(owner);
      const address = { street: 'Yeni Sokak', buildingNo: '24' };
      const found = await search(owner, id, { address });
      const response = await putLocation(owner, id, {
        addressFingerprint: fingerprint,
        candidateId: firstCandidate(found),
        address,
      });
      expect(response.status).toBe(200);
      expect(data(response)).toMatchObject({
        street: 'Yeni Sokak',
        locationStatus: 'CONFIRMED',
        addressFingerprint: data(found).addressFingerprint,
      });
      // A candidate for the new address does not fit the old one.
      const second = await listing(owner);
      const secondFound = await search(owner, second.id, { address });
      const mismatch = await putLocation(owner, second.id, {
        addressFingerprint: second.fingerprint,
        candidateId: firstCandidate(secondFound),
      });
      expect(data(mismatch).code).toBe('STALE_ADDRESS_FINGERPRINT');
      const stored = await prisma.property.findUniqueOrThrow({
        where: { id: second.id },
      });
      expect(stored.locationStatus).toBe('UNVERIFIED');
      expect(stored.street).toBe('Örnek Sokak');
    });

    it('keeps confirmation and address consistent under concurrent writes', async () => {
      const owner = await agent();
      const { id, fingerprint } = await listing(owner);
      const candidate = firstCandidate(await search(owner, id));
      const results = await Promise.all([
        putLocation(owner, id, {
          addressFingerprint: fingerprint,
          candidateId: candidate,
        }),
        putLocation(owner, id, {
          addressFingerprint: fingerprint,
          latitude: 37.871,
          longitude: 32.491,
        }),
        patch(owner, id, { buildingNo: '30' }),
      ]);
      expect(results.every((r) => [200, 409].includes(r.status))).toBe(true);
      const row = await prisma.property.findUniqueOrThrow({ where: { id } });
      if (row.locationStatus === 'CONFIRMED') {
        expect(row.confirmedAddressFingerprint).toBe(row.addressFingerprint);
      } else {
        expect(row.confirmedAddressFingerprint).toBeNull();
      }
    });
  });

  describe('manual pin', () => {
    it('confirms an inside point with the reverse check', async () => {
      const owner = await agent();
      const { id, fingerprint } = await listing(owner);
      provider.setScript((op) =>
        op === 'reverse'
          ? [
              building({
                resultType: 'amenity',
                suburb: 'Yazır',
                housenumber: null,
              }),
            ]
          : [],
      );
      const response = await putLocation(owner, id, {
        addressFingerprint: fingerprint,
        latitude: 37.8713,
        longitude: 32.4846,
      });
      expect(response.status).toBe(200);
      expect(data(response)).toMatchObject({
        locationStatus: 'CONFIRMED',
        locationSource: 'MANUAL_PIN',
        geocodeProvider: null,
        geocodeMatchLevel: null,
        latitude: '37.871300',
        locationCheck: {
          boundary: 'INSIDE',
          addressCheck: 'MATCH',
          neighborhood: 'MATCH',
        },
      });
    });

    it.each([
      ['(0,0)', { latitude: 0, longitude: 0 }, 400, 'INVALID_COORDINATES'],
      [
        'out of range',
        { latitude: 91, longitude: 32 },
        400,
        'INVALID_COORDINATES',
      ],
      ['Paris', PARIS, 422, 'LOCATION_OUTSIDE_TURKEY'],
      ['Samos (Greece, inside the box)', SAMOS, 422, 'LOCATION_OUTSIDE_TURKEY'],
    ])('rejects %s', async (_name, point, status, code) => {
      const owner = await agent();
      const { id, fingerprint } = await listing(owner);
      const response = await putLocation(owner, id, {
        addressFingerprint: fingerprint,
        ...point,
      });
      expect(response.status).toBe(status);
      expect(data(response).code).toBe(code);
      expect(calls('reverse')).toHaveLength(0);
    });

    it('rejects a pin in another district, accepts an unverifiable one inside', async () => {
      const owner = await agent();
      const { id, fingerprint } = await listing(owner);
      provider.setScript(() => [
        building({ city: 'Meram', housenumber: null }),
      ]);
      const wrong = await putLocation(owner, id, {
        addressFingerprint: fingerprint,
        latitude: 37.85,
        longitude: 32.45,
      });
      expect(wrong.status).toBe(422);
      expect(data(wrong).code).toBe('ADDRESS_MISMATCH');
      provider.setScript(() => 'SERVER');
      const unverified = await putLocation(owner, id, {
        addressFingerprint: fingerprint,
        latitude: 37.85,
        longitude: 32.45,
      });
      expect(unverified.status).toBe(200);
      expect(data(unverified).locationCheck).toMatchObject({
        boundary: 'INSIDE',
        addressCheck: 'UNVERIFIED',
      });
    });

    it('needs a second signal for coastal points', async () => {
      const owner = await agent();
      const { id, fingerprint } = await listing(owner);
      provider.setScript(() => 'SERVER');
      const unavailable = await putLocation(owner, id, {
        addressFingerprint: fingerprint,
        ...COAST,
      });
      expect(unavailable.status).toBe(503);
      expect(data(unavailable).code).toBe('LOCATION_VALIDATION_UNAVAILABLE');
      provider.setScript(() => [building({ city: null, housenumber: null })]);
      const accepted = await putLocation(owner, id, {
        addressFingerprint: fingerprint,
        ...COAST,
      });
      expect(accepted.status).toBe(200);
      expect(data(accepted).locationCheck).toMatchObject({
        boundary: 'UNCERTAIN',
      });
    });
  });

  describe('address changes, legacy writes and public visibility', () => {
    it('drops the confirmation when the address changes, not on other edits', async () => {
      const owner = await agent();
      const { id } = await confirmedListing(owner);
      provider.reset();
      const price = await patch(owner, id, { price: '1600000' });
      expect(data(price)).toMatchObject({
        locationStatus: 'CONFIRMED',
        locationConfirmedForCurrentAddress: true,
      });
      const note = await patch(owner, id, { addressNote: 'Zil 3, arka kapı' });
      expect(data(note).locationStatus).toBe('CONFIRMED');
      expect(provider.calls).toHaveLength(0);
      const moved = await patch(owner, id, { street: 'Başka Sokak' });
      expect(data(moved)).toMatchObject({
        locationStatus: 'UNVERIFIED',
        latitude: null,
        longitude: null,
        locationSource: null,
        locationConfirmedForCurrentAddress: false,
      });
    });

    it('invalidates an unnumbered address when its identifying note changes', async () => {
      const owner = await agent();
      const created = await listing(owner, {
        addressKind: 'UNNUMBERED',
        street: null,
        buildingNo: null,
        propertyType: 'HOUSE',
        addressNote: 'Caminin karşısındaki müstakil ev',
      });
      const pin = await putLocation(owner, created.id, {
        addressFingerprint: created.fingerprint,
        latitude: 37.86,
        longitude: 32.47,
      });
      expect(pin.status).toBe(200);
      const edited = await patch(owner, created.id, {
        addressNote: 'Okulun arkasındaki yeşil ev',
      });
      expect(data(edited).locationStatus).toBe('UNVERIFIED');
    });

    it('hides unconfirmed and outdated coordinates of structured listings', async () => {
      const owner = await agent();
      const confirmed = await confirmedListing(owner);
      await addImage(owner, confirmed.id);
      expect((await publish(owner, confirmed.id)).status).toBe(201);
      const visible = data(
        await http().get(`/api/v1/properties/${confirmed.id}`),
      );
      expect(visible).toMatchObject({ latitude: FIXTURE_POINT.lat.toFixed(6) });
      expect(visible.locationStatus).toBeUndefined();
      expect(visible.addressNote).toBeUndefined();

      legacyMode(); // direct coordinate writes exist in legacy mode only
      const unconfirmed = await listing(owner, {
        latitude: '37.870000',
        longitude: '32.490000',
      });
      await addImage(owner, unconfirmed.id);
      expect((await publish(owner, unconfirmed.id)).status).toBe(201);
      expect(
        data(await http().get(`/api/v1/properties/${unconfirmed.id}`)),
      ).toMatchObject({ latitude: null, longitude: null });
      const stored = await prisma.property.findUniqueOrThrow({
        where: { id: unconfirmed.id },
      });
      expect(stored.latitude?.toString()).toBe('37.87');
      expect(stored.locationStatus).toBe('UNVERIFIED');
    });

    it('never shows unconfirmed legacy coordinates, in either mode', async () => {
      legacyMode();
      const owner = await agent();
      const created = await http()
        .post(owner.base)
        .set(auth(owner.token))
        .send({
          ...legacyBody(),
          latitude: '37.870000',
          longitude: '32.490000',
        });
      expect(created.status).toBe(201);
      const id = text(data(created).id);
      await addImage(owner, id);
      expect((await publish(owner, id)).status).toBe(201);
      // Paket 2: the legacy exception is gone. The point stays stored for
      // the owner but is never presented as the exact location.
      expect(data(await http().get(`/api/v1/properties/${id}`))).toMatchObject({
        latitude: null,
        longitude: null,
      });
      expect(
        (
          await prisma.property.findUniqueOrThrow({ where: { id } })
        ).latitude?.toFixed(2),
      ).toBe('37.87');
      process.env.LOCATION_PUBLISH_MODE = 'strict';
      expect(
        data(await http().get(`/api/v1/properties/${id}`)).latitude,
      ).toBeNull();
    });

    it('validates legacy coordinate writes and never confirms them', async () => {
      legacyMode();
      const owner = await agent();
      const { id } = await confirmedListing(owner);
      const zero = await patch(owner, id, { latitude: '0', longitude: '0' });
      expect(data(zero).code).toBe('INVALID_COORDINATES');
      const abroad = await patch(owner, id, {
        latitude: '48.8566',
        longitude: '2.3522',
      });
      expect(abroad.status).toBe(422);
      const moved = await patch(owner, id, { latitude: '37.9' });
      expect(moved.status).toBe(200);
      expect(data(moved)).toMatchObject({
        locationStatus: 'UNVERIFIED',
        latitude: '37.900000',
      });
      const draftAbroad = await http()
        .post(owner.base)
        .set(auth(owner.token))
        .send(listingBody({ latitude: '48.8566', longitude: '2.3522' }));
      expect(draftAbroad.status).toBe(422);
      const draftHalf = await http()
        .post(owner.base)
        .set(auth(owner.token))
        .send(listingBody({ latitude: '37.9' }));
      expect(draftHalf.status).toBe(400);
    });

    it('enforces the coordinate checks in the database', async () => {
      const owner = await agent();
      const { id } = await listing(owner);
      await expect(
        prisma.$executeRaw`UPDATE properties SET latitude = 40 WHERE id = ${id}::uuid`,
      ).rejects.toThrow();
      await expect(
        prisma.$executeRaw`UPDATE properties SET "locationStatus" = 'CONFIRMED' WHERE id = ${id}::uuid`,
      ).rejects.toThrow();
      await expect(
        prisma.$executeRaw`UPDATE properties SET "geocodeConfidence" = 1.5 WHERE id = ${id}::uuid`,
      ).rejects.toThrow();
    });
  });

  describe('publication modes', () => {
    it('keeps legacy publishing in legacy mode', async () => {
      legacyMode();
      const owner = await agent();
      const { id } = await listing(owner);
      await addImage(owner, id);
      expect((await publish(owner, id)).status).toBe(201);
    });

    it('requires a confirmed location and a structured address in strict mode', async () => {
      // Default mode, no env: strict (Paket 2).
      const owner = await agent();
      const { id, fingerprint } = await listing(owner);
      await addImage(owner, id);
      const blocked = await publish(owner, id);
      expect(blocked.status).toBe(400);
      expect(data(blocked).code).toBe('LOCATION_CONFIRMATION_REQUIRED');
      const pin = await putLocation(owner, id, {
        addressFingerprint: fingerprint,
        latitude: 37.87,
        longitude: 32.49,
      });
      expect(pin.status).toBe(200);
      expect((await publish(owner, id)).status).toBe(201);

      const legacy = await http()
        .post(owner.base)
        .set(auth(owner.token))
        .send(legacyBody());
      const legacyId = text(data(legacy).id);
      await addImage(owner, legacyId);
      const legacyPublish = await publish(owner, legacyId);
      expect(legacyPublish.status).toBe(400);
      expect(JSON.stringify(legacyPublish.body)).toContain(
        'Structured address is required',
      );

      const direct = await patch(owner, id, {
        latitude: '37.8',
        longitude: '32.4',
      });
      expect(direct.status).toBe(400);
      expect(data(direct).code).toBe('LOCATION_CONFIRMATION_REQUIRED');
    });
  });

  describe('other owners and projects', () => {
    it('confirms individual and developer listings on their own routes', async () => {
      for (const owner of [await individual(), await developer()]) {
        const { id, body } = await confirmedListing(owner);
        expect(body.locationStatus).toBe('CONFIRMED');
        const agentRoute = await putLocation(
          owner,
          id,
          {
            addressFingerprint: body.addressFingerprint,
            latitude: 37.87,
            longitude: 32.49,
          },
          '/api/v1/properties',
        );
        expect(agentRoute.status).toBe(403);
      }
    });

    it('confirms a project and fills its PostGIS location', async () => {
      const owner = await developer();
      const created = await http()
        .post('/api/v1/projects')
        .set(auth(owner.token))
        .send({
          name: 'Paket1 Park Evleri',
          projectType: 'RESIDENTIAL_PROJECT',
          description: 'Sosyal tesisli, yeşil alanlı yeni konut projesi.',
          constructionStatus: 'UNDER_CONSTRUCTION',
          blockCount: 3,
          ...place,
          addressKind: 'BUILDING',
          street: 'Örnek Caddesi',
          buildingNo: '24',
        });
      expect(created.status).toBe(201);
      const id = text(data(created).id);
      const found = await search(owner, id, {}, 'project');
      expect(data(found).outcome).toBe('MATCHED');
      const confirmed = await putLocation(
        owner,
        id,
        {
          addressFingerprint: data(created).addressFingerprint,
          candidateId: firstCandidate(found),
        },
        '/api/v1/projects',
      );
      expect(confirmed.status).toBe(200);
      expect(data(confirmed)).toMatchObject({
        locationStatus: 'CONFIRMED',
        locationSource: 'GEOCODER_CONFIRMED',
      });
      const [row] = await prisma.$queryRaw<Array<{ lat: number }>>`
        SELECT ST_Y(location::geometry) AS lat FROM projects WHERE id = ${id}::uuid`;
      expect(row.lat).toBeCloseTo(FIXTURE_POINT.lat, 6);
      // A listing candidate cannot confirm the project.
      const { id: listingId } = await listing(owner);
      const propertyCandidate = firstCandidate(await search(owner, listingId));
      const cross = await putLocation(
        owner,
        id,
        {
          addressFingerprint: data(confirmed).addressFingerprint,
          candidateId: propertyCandidate,
        },
        '/api/v1/projects',
      );
      expect(data(cross).code).toBe('INVALID_CANDIDATE');
      const moved = await http()
        .patch(`/api/v1/projects/${id}`)
        .set(auth(owner.token))
        .send({ street: 'Başka Caddesi' });
      expect(data(moved)).toMatchObject({
        locationStatus: 'UNVERIFIED',
        latitude: null,
      });
      const [cleared] = await prisma.$queryRaw<
        Array<{ location: string | null }>
      >`
        SELECT location::text AS location FROM projects WHERE id = ${id}::uuid`;
      expect(cleared.location).toBeNull();
    });

    it('validates legacy project coordinates', async () => {
      legacyMode();
      const owner = await developer();
      const response = await http()
        .post('/api/v1/projects')
        .set(auth(owner.token))
        .send({
          name: 'Paket1 Yurtdışı',
          latitude: '48.8566',
          longitude: '2.3522',
        });
      expect(response.status).toBe(422);
    });
  });

  describe('Paket 2 strict rules', () => {
    it('changes the address of a published listing only with a confirmed location', async () => {
      const owner = await agent();
      const { id } = await confirmedListing(owner);
      await addImage(owner, id);
      expect((await publish(owner, id)).status).toBe(201);
      const stored = await prisma.property.findUniqueOrThrow({
        where: { id },
      });

      const plain = await patch(owner, id, { street: 'Başka Sokak' });
      expect(plain.status).toBe(400);
      expect(data(plain).code).toBe('LOCATION_CONFIRMATION_REQUIRED');
      expect(String(data(plain).message)).toContain('Yayındaki kaydın adresi');
      // A price edit of the live listing still works and keeps the location.
      expect(data(await patch(owner, id, { price: '1700000' }))).toMatchObject({
        status: 'ACTIVE',
        locationStatus: 'CONFIRMED',
      });

      const moved = await putLocation(owner, id, {
        addressFingerprint: stored.addressFingerprint,
        latitude: 37.881,
        longitude: 32.501,
        address: {
          street: 'Başka Sokak',
          inSite: true,
          siteName: 'Yeşil Site',
        },
      });
      expect(moved.status).toBe(200);
      expect(data(moved)).toMatchObject({
        status: 'ACTIVE',
        inSite: true,
        siteName: 'Yeşil Site',
        street: 'Başka Sokak',
        locationStatus: 'CONFIRMED',
        locationSource: 'MANUAL_PIN',
        locationConfirmedForCurrentAddress: true,
      });
      expect(data(await http().get(`/api/v1/properties/${id}`))).toMatchObject({
        latitude: '37.881000',
        longitude: '32.501000',
      });
    });

    it('keeps a published legacy listing editable but not its address', async () => {
      legacyMode();
      const owner = await agent();
      const created = await http()
        .post(owner.base)
        .set(auth(owner.token))
        .send(legacyBody());
      const id = text(data(created).id);
      await addImage(owner, id);
      expect((await publish(owner, id)).status).toBe(201);
      delete process.env.LOCATION_PUBLISH_MODE;

      expect((await patch(owner, id, { price: '1700000' })).status).toBe(200);
      const text1 = await patch(owner, id, { address: 'Yeni serbest adres 5' });
      expect(data(text1).code).toBe('LOCATION_CONFIRMATION_REQUIRED');
      const structured = await patch(owner, id, {
        addressKind: 'BUILDING',
        street: 'Örnek Sokak',
        buildingNo: '24',
      });
      expect(data(structured).code).toBe('LOCATION_CONFIRMATION_REQUIRED');
      // Migration path: structured address + pin in one request.
      const migrated = await putLocation(owner, id, {
        addressFingerprint: null,
        latitude: 37.87,
        longitude: 32.49,
        address: {
          addressKind: 'BUILDING',
          street: 'Örnek Sokak',
          buildingNo: '24',
        },
      });
      expect(migrated.status).toBe(200);
      expect(data(migrated)).toMatchObject({
        status: 'ACTIVE',
        addressKind: 'BUILDING',
        locationStatus: 'CONFIRMED',
      });
    });

    it('does not store provider coordinates when result storage is off', async () => {
      const config = app.get<GeocodingConfig>(GEOCODING_CONFIG);
      const owner = await agent();
      const created = await listing(owner);
      const found = await search(owner, created.id);
      const token = firstCandidate(found);
      config.resultStorageEnabled = false;
      try {
        const hinted = await search(owner, created.id);
        expect(data(hinted)).toMatchObject({
          outcome: 'MATCHED',
          candidateStorage: false,
        });
        const candidates = data(hinted).candidates as Array<
          Record<string, unknown>
        >;
        expect(candidates[0]).toMatchObject({
          confirmable: true,
          candidateId: null,
        });
        const refused = await putLocation(owner, created.id, {
          addressFingerprint: created.fingerprint,
          candidateId: token,
        });
        expect(refused.status).toBe(409);
        expect(data(refused).code).toBe('PROVIDER_RESULT_STORAGE_DISABLED');
        const pin = await putLocation(owner, created.id, {
          addressFingerprint: created.fingerprint,
          latitude: 37.8712,
          longitude: 32.4913,
        });
        expect(pin.status).toBe(200);
        expect(data(pin).locationSource).toBe('MANUAL_PIN');
      } finally {
        config.resultStorageEnabled = true;
      }
    });

    it('refuses pins when the boundary data is missing', async () => {
      const owner = await agent();
      const created = await listing(owner);
      await prisma.$executeRaw`UPDATE location_boundaries SET code = 'XTR' WHERE code = 'TUR'`;
      try {
        const pin = await putLocation(owner, created.id, {
          addressFingerprint: created.fingerprint,
          latitude: 37.87,
          longitude: 32.49,
        });
        expect(pin.status).toBe(503);
        expect(data(pin).code).toBe('LOCATION_VALIDATION_UNAVAILABLE');
      } finally {
        await prisma.$executeRaw`UPDATE location_boundaries SET code = 'TUR' WHERE code = 'XTR'`;
      }
    });
  });

  // PAKET 4: who may confirm whose location, across all owner roles.
  describe('authorization matrix and candidate tokens', () => {
    async function company(): Promise<Owner> {
      const user = await account(Role.CONSTRUCTION_COMPANY);
      await prisma.developerProfile.create({
        data: {
          userId: user.userId,
          profileType: DeveloperProfileType.CONSTRUCTION_COMPANY,
          slug: unique(prefix),
          displayName: 'Paket4 İnşaat',
          legalName: 'Paket4 İnşaat A.Ş.',
          phone: '+905551110002',
          email: user.email,
          taxNumber: '1234567892',
          contractorLicenseNumber: 'YB-42/1002',
          city: 'Konya',
          district: 'Selçuklu',
          address: 'Ofis adresi 4',
        },
      });
      return { ...user, base: '/api/v1/developer-properties' };
    }

    async function draftProject(owner: Owner) {
      const created = await http()
        .post('/api/v1/projects')
        .set(auth(owner.token))
        .send({
          name: 'Paket4 Yetki Evleri',
          projectType: 'RESIDENTIAL_PROJECT',
          description: 'Konum onayı yetki testi için konut projesi.',
          constructionStatus: 'UNDER_CONSTRUCTION',
          blockCount: 1,
          ...place,
          addressKind: 'BUILDING',
          street: 'Örnek Caddesi',
          buildingNo: '24',
        });
      expect(created.status).toBe(201);
      return {
        id: text(data(created).id),
        fingerprint: data(created).addressFingerprint as string,
      };
    }

    const pin = (fingerprint: string | null) => ({
      addressFingerprint: fingerprint,
      latitude: 37.87,
      longitude: 32.49,
    });

    it('lets each role confirm only its own listings and projects', async () => {
      const owners = {
        user: await individual(),
        agent: await agent(),
        contractor: await developer(),
        company: await company(),
      };
      const listings = Object.fromEntries(
        await Promise.all(
          Object.entries(owners).map(
            async ([name, owner]) => [name, await listing(owner)] as const,
          ),
        ),
      );
      provider.setScript(() => 'SERVER');
      for (const [ownerName, owner] of Object.entries(owners)) {
        for (const [targetName, target] of Object.entries(listings)) {
          if (ownerName === targetName) continue;
          // Through the caller's own route and through the target's route.
          const ownRoute = await putLocation(
            owner,
            target.id,
            pin(target.fingerprint),
          );
          expect([403, 404]).toContain(ownRoute.status);
          const theirRoute = await putLocation(
            owner,
            target.id,
            pin(target.fingerprint),
            owners[targetName as keyof typeof owners].base,
          );
          expect([403, 404]).toContain(theirRoute.status);
        }
      }
      // Projects: contractor and construction company are separate owners.
      const contractorProject = await draftProject(owners.contractor);
      const companyProject = await draftProject(owners.company);
      for (const [owner, project] of [
        [owners.company, contractorProject],
        [owners.contractor, companyProject],
      ] as const) {
        const res = await putLocation(
          owner,
          project.id,
          pin(project.fingerprint),
          '/api/v1/projects',
        );
        expect(res.status).toBe(404);
      }
      for (const owner of [owners.user, owners.agent]) {
        const res = await putLocation(
          owner,
          contractorProject.id,
          pin(contractorProject.fingerprint),
          '/api/v1/projects',
        );
        expect(res.status).toBe(403);
      }
      // Anonymous: no confirmation at all. Admin: moderates, never confirms.
      const anonymous = await http()
        .put(`/api/v1/properties/${listings.agent.id}/location`)
        .send(pin(listings.agent.fingerprint));
      expect(anonymous.status).toBe(401);
      const admin = await account(Role.ADMIN);
      for (const [base, id, fingerprint] of [
        ['/api/v1/properties', listings.agent.id, listings.agent.fingerprint],
        [
          '/api/v1/projects',
          contractorProject.id,
          contractorProject.fingerprint,
        ],
      ] as const) {
        const res = await http()
          .put(`${base}/${id}/location`)
          .set(auth(admin.token))
          .send(pin(fingerprint));
        expect(res.status).toBe(403);
      }
      // Nothing was confirmed by anyone but the owner.
      const stored = await prisma.property.findMany({
        where: { id: { in: Object.values(listings).map((l) => l.id) } },
        select: { locationStatus: true, latitude: true },
      });
      expect(stored.every((row) => row.locationStatus !== 'CONFIRMED')).toBe(
        true,
      );
      expect(stored.every((row) => row.latitude === null)).toBe(true);
      // The owners themselves can.
      for (const [name, owner] of Object.entries(owners)) {
        const target = listings[name];
        expect(
          (await putLocation(owner, target.id, pin(target.fingerprint))).status,
        ).toBe(200);
      }
      for (const [owner, project] of [
        [owners.contractor, contractorProject],
        [owners.company, companyProject],
      ] as const) {
        const res = await putLocation(
          owner,
          project.id,
          pin(project.fingerprint),
          '/api/v1/projects',
        );
        expect(res.status).toBe(200);
      }
    });

    it('rejects an expired candidate even with a valid signature', async () => {
      const owner = await agent();
      const { id, fingerprint } = await listing(owner);
      const candidate = firstCandidate(await search(owner, id));
      const payload = JSON.parse(
        Buffer.from(candidate.split('.')[0], 'base64url').toString(),
      ) as Parameters<typeof signCandidate>[0];
      const secret = app.get(ConfigService).getOrThrow<string>('JWT_SECRET');
      const expired = signCandidate(
        { ...payload, expiresAt: Date.now() - 1_000 },
        secret,
      );
      const res = await putLocation(owner, id, {
        addressFingerprint: fingerprint,
        candidateId: expired,
      });
      expect(res.status).toBe(400);
      expect(data(res).code).toBe('INVALID_CANDIDATE');
      // The same, unexpired candidate still works: only the expiry differs.
      const ok = await putLocation(owner, id, {
        addressFingerprint: fingerprint,
        candidateId: signCandidate(payload, secret),
      });
      expect(ok.status).toBe(200);
    });

    it('leaves address and location untouched when a confirmation with an address change fails', async () => {
      const owner = await agent();
      const { id, fingerprint } = await listing(owner);
      provider.setScript(() => 'SERVER');
      const before = await prisma.property.findUniqueOrThrow({ where: { id } });
      // Outside Turkey together with an address change: nothing is written.
      const res = await putLocation(owner, id, {
        addressFingerprint: fingerprint,
        latitude: 48.8566,
        longitude: 2.3522,
        address: {
          ...place,
          addressKind: 'BUILDING',
          street: 'Yeni Sokak',
          buildingNo: '7',
        },
      });
      expect(res.status).toBe(422);
      const after = await prisma.property.findUniqueOrThrow({ where: { id } });
      expect(after.street).toBe(before.street);
      expect(after.buildingNo).toBe(before.buildingNo);
      expect(after.addressFingerprint).toBe(before.addressFingerprint);
      expect(after.latitude).toBeNull();
      expect(after.locationStatus).toBe(before.locationStatus);
    });
  });

  describe('reverse and autocomplete', () => {
    it('checks the boundary before calling the provider', async () => {
      const owner = await agent();
      const outside = await http()
        .post('/api/v1/geocoding/reverse')
        .set(auth(owner.token))
        .send(PARIS);
      expect(outside.status).toBe(422);
      expect(provider.calls).toHaveLength(0);
      provider.setScript(() => [
        building({ suburb: 'Yazır', housenumber: null }),
      ]);
      const inside = await http()
        .post('/api/v1/geocoding/reverse')
        .set(auth(owner.token))
        .send({ latitude: 37.87, longitude: 32.49, ...place });
      expect(inside.status).toBe(200);
      expect(data(inside)).toMatchObject({
        boundary: 'INSIDE',
        checks: { province: 'MATCH', district: 'MATCH', neighborhood: 'MATCH' },
      });
      provider.setScript(() => [building({ countryCode: 'gr' })]);
      const foreign = await http()
        .post('/api/v1/geocoding/reverse')
        .set(auth(owner.token))
        .send({ latitude: 37.87, longitude: 32.49 });
      expect(foreign.status).toBe(422);
    });

    it('scopes suggestions to the selected catalog area', async () => {
      const owner = await agent();
      const short = await http()
        .get('/api/v1/geocoding/autocomplete?text=ab')
        .set(auth(owner.token));
      expect(short.status).toBe(400);
      provider.setScript(() => [
        building({
          street: 'Örnek Sokak',
          housenumber: null,
          resultType: 'street',
        }),
        building({ city: 'Meram', street: 'Örnek Sokak' }),
        building({ countryCode: 'gr' }),
      ]);
      const response = await http()
        .get(
          `/api/v1/geocoding/autocomplete?text=${encodeURIComponent('Örnek')}&cityId=${place.cityId}&districtId=${place.districtId}&limit=5`,
        )
        .set(auth(owner.token));
      expect(response.status).toBe(200);
      const items = data(response).items as Array<Record<string, unknown>>;
      expect(items).toHaveLength(1);
      expect(items[0]).toMatchObject({
        street: 'Örnek Sokak',
        district: 'Selçuklu',
      });
      expect((provider.calls[0].input as { text: string }).text).toBe(
        `Örnek, Selçuklu, ${cityName}`,
      );
      const hoodOnly = await http()
        .get(
          `/api/v1/geocoding/autocomplete?text=abc&neighborhoodId=${otherHood}`,
        )
        .set(auth(owner.token));
      expect(hoodOnly.status).toBe(400);
    });
  });
});

function data(response: Response) {
  const body: unknown = response.body;
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    return {};
  }
  return body as Record<string, unknown>;
}

function nested(value: unknown) {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return {};
  }
  return value as Record<string, unknown>;
}

function text(value: unknown) {
  return typeof value === 'string' ? value : '';
}
