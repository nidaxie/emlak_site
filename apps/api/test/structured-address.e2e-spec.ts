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
  SettlementType,
} from '../src/generated/prisma/enums';
import {
  TEST_CATALOG_SOURCE_ID,
  ensureTestBoundaries,
} from './catalog-fixture';

// FAZ 5.2A: location catalog filtering, structured addresses on listings and
// projects, generated `address`, fingerprint, legacy compatibility and public
// visibility. Runs only against emlak_test (see e2e-guard.ts).

const password = 'password123';
const prefix = 'faz52a-';
const placePrefix = 'Faz52A';
const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);

type Place = {
  cityId: string;
  districtId: string;
  neighborhoodId: string;
};

import { confirmTestLocation } from './strict-location';

describe('Structured address and location catalog (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let origin = '';
  let sequence = 0;
  let place: Place;
  let coded: Place & { cityName: string };
  let village: Place;
  let foreign: { cityId: string; districtId: string; neighborhoodId: string };
  let hiddenDistrictId = '';
  let hiddenNeighborhoodId = '';
  let noPostalNeighborhoodId = '';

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
    await createPlaces();
  });

  afterAll(async () => {
    if (prisma) await cleanup();
    await app?.close();
  });

  async function cleanup() {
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
    const cities = await prisma.city.findMany({
      where: { name: { startsWith: placePrefix } },
      select: { id: true },
    });
    const cityIds = cities.map((city) => city.id);
    await prisma.neighborhood.deleteMany({
      where: {
        OR: [
          { district: { cityId: { in: cityIds } } },
          { name: { startsWith: placePrefix } },
        ],
      },
    });
    await prisma.district.deleteMany({
      where: {
        OR: [
          { cityId: { in: cityIds } },
          { name: { startsWith: placePrefix } },
        ],
      },
    });
    await prisma.city.deleteMany({ where: { id: { in: cityIds } } });
  }

  function unique(name: string) {
    sequence += 1;
    return `${name}${Date.now()}${sequence}`;
  }

  async function createPlaces() {
    const stamp = unique('');
    const city = await prisma.city.create({
      data: {
        name: `${placePrefix} Konya ${stamp}`,
        sourceId: TEST_CATALOG_SOURCE_ID,
      },
    });
    const district = await prisma.district.create({
      data: {
        cityId: city.id,
        name: 'Selçuklu',
        sourceId: TEST_CATALOG_SOURCE_ID,
      },
    });
    const neighborhood = await prisma.neighborhood.create({
      data: {
        districtId: district.id,
        name: 'Yazır',
        sourceId: TEST_CATALOG_SOURCE_ID,
        postalCode: '42050',
        postalCodeStatus: PostalCodeStatus.OFFICIAL,
      },
    });
    place = {
      cityId: city.id,
      districtId: district.id,
      neighborhoodId: neighborhood.id,
    };
    await ensureTestBoundaries(prisma, place);

    const noPostal = await prisma.neighborhood.create({
      data: {
        districtId: district.id,
        name: 'Bosna',
        sourceId: TEST_CATALOG_SOURCE_ID,
      },
    });
    noPostalNeighborhoodId = noPostal.id;
    const villageRow = await prisma.neighborhood.create({
      data: {
        districtId: district.id,
        name: 'Ketenli',
        sourceId: TEST_CATALOG_SOURCE_ID,
        settlementType: SettlementType.VILLAGE,
      },
    });
    village = { ...place, neighborhoodId: villageRow.id };

    // Rows without sourceId stand for test-made data under a real city.
    const hiddenDistrict = await prisma.district.create({
      data: { cityId: city.id, name: 'Selcuklu' },
    });
    hiddenDistrictId = hiddenDistrict.id;
    const hiddenNeighborhood = await prisma.neighborhood.create({
      data: { districtId: district.id, name: `${placePrefix} Test Mahalle` },
    });
    hiddenNeighborhoodId = hiddenNeighborhood.id;

    const plateCity =
      (await prisma.city.findFirst({ where: { code: '42' } })) ??
      (await prisma.city.create({
        data: { name: `${placePrefix} Plaka ${stamp}`, code: '42' },
      }));
    await prisma.city.update({
      where: { id: plateCity.id },
      data: { sourceId: TEST_CATALOG_SOURCE_ID },
    });
    const plateDistrict = await prisma.district.create({
      data: {
        cityId: plateCity.id,
        name: `${placePrefix} Meram ${stamp}`,
        sourceId: TEST_CATALOG_SOURCE_ID,
      },
    });
    const plateNeighborhood = await prisma.neighborhood.create({
      data: {
        districtId: plateDistrict.id,
        name: `${placePrefix} Havzan ${stamp}`,
        sourceId: TEST_CATALOG_SOURCE_ID,
      },
    });
    coded = {
      cityId: plateCity.id,
      districtId: plateDistrict.id,
      neighborhoodId: plateNeighborhood.id,
      cityName: plateCity.name,
    };

    const otherCity = await prisma.city.create({
      data: { name: `${placePrefix} TestSehir ${stamp}` },
    });
    const otherDistrict = await prisma.district.create({
      data: { cityId: otherCity.id, name: 'Merkez' },
    });
    const otherNeighborhood = await prisma.neighborhood.create({
      data: { districtId: otherDistrict.id, name: 'Yeni' },
    });
    foreign = {
      cityId: otherCity.id,
      districtId: otherDistrict.id,
      neighborhoodId: otherNeighborhood.id,
    };
  }

  function http() {
    return request(app.getHttpServer());
  }

  function auth(token: string) {
    return { Authorization: `Bearer ${token}` };
  }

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

  async function agent() {
    const user = await account(Role.AGENT);
    const profile = await prisma.agentProfile.create({
      data: {
        userId: user.userId,
        slug: unique(prefix),
        companyName: 'Faz52A Emlak',
        phone: '+905551110000',
        email: user.email,
        taxNumber: '1234567890',
        city: 'Konya',
        district: 'Selçuklu',
        address: 'Ofis adresi 1',
      },
    });
    return { ...user, profileId: profile.id, base: '/api/v1/properties' };
  }

  async function developer(type: DeveloperProfileType) {
    const user = await account(
      type === DeveloperProfileType.CONTRACTOR
        ? Role.CONTRACTOR
        : Role.CONSTRUCTION_COMPANY,
    );
    const profile = await prisma.developerProfile.create({
      data: {
        userId: user.userId,
        profileType: type,
        slug: unique(prefix),
        displayName: 'Faz52A Yapı',
        legalName: 'Faz52A Yapı Ltd',
        phone: '+905551110000',
        email: user.email,
        taxNumber: '12345678901',
        contractorLicenseNumber: 'YB-42/1001',
        city: 'Konya',
        district: 'Selçuklu',
        address: 'Ofis adresi 1',
      },
    });
    return {
      ...user,
      profileId: profile.id,
      base: '/api/v1/developer-properties',
    };
  }

  async function individual() {
    return { ...(await account(Role.USER)), base: '/api/v1/user-properties' };
  }

  const listingBody = (extra: Record<string, unknown> = {}) => ({
    title: 'Faz52A satılık daire',
    description: 'Yapılandırılmış adres testi için geniş ve aydınlık daire.',
    listingType: 'SALE',
    propertyType: 'APARTMENT',
    price: '1500000',
    grossAreaM2: '120',
    rooms: 3,
    livingRooms: 1,
    ...place,
    addressKind: 'BUILDING',
    street: 'Örnek Sokak',
    buildingNo: '24/B',
    buildingName: 'Yuva Apartmanı',
    ...extra,
  });

  async function createListing(
    owner: { token: string; base: string },
    extra: Record<string, unknown> = {},
  ) {
    return http()
      .post(owner.base)
      .set(auth(owner.token))
      .send(listingBody(extra));
  }

  async function publish(owner: { token: string; base: string }, id: string) {
    const image = await http()
      .post(`${owner.base}/${id}/images`)
      .set(auth(owner.token))
      .attach('file', jpeg, { filename: 'a.jpg', contentType: 'image/jpeg' });
    expect(image.status).toBe(201);
    // Strict mode: the owner confirms the location before publishing. Some
    // records here are incomplete on purpose; their publish must still fail.
    await confirmTestLocation(
      app.getHttpServer(),
      prisma,
      owner.base,
      id,
      owner.token,
      { allowFailure: true },
    );
    return http().post(`${owner.base}/${id}/publish`).set(auth(owner.token));
  }

  async function publishedListing(
    owner: { token: string; base: string },
    extra: Record<string, unknown> = {},
  ) {
    const created = await createListing(owner, extra);
    expect(created.status).toBe(201);
    const id = text(data(created).id);
    expect((await publish(owner, id)).status).toBe(201);
    return id;
  }

  const projectBody = (extra: Record<string, unknown> = {}) => ({
    name: 'Faz52A Park Evleri',
    projectType: 'RESIDENTIAL_PROJECT',
    description: 'Sosyal tesisli, yeşil alanlı yeni konut projesi.',
    constructionStatus: 'UNDER_CONSTRUCTION',
    blockCount: 3,
    ...place,
    addressKind: 'BUILDING',
    street: 'Örnek Caddesi',
    buildingNo: '15',
    siteName: 'Yuva Sitesi',
    ...extra,
  });

  async function publishedProject(
    token: string,
    extra: Record<string, unknown> = {},
  ) {
    const draft = await http()
      .post('/api/v1/projects')
      .set(auth(token))
      .send(projectBody(extra));
    expect(draft.status).toBe(201);
    const id = text(data(draft).id);
    const unit = await http()
      .post(`/api/v1/projects/${id}/unit-types`)
      .set(auth(token))
      .send({
        name: '2+1 Daire',
        rooms: 2,
        livingRooms: 1,
        grossAreaMinM2: '95',
        grossAreaMaxM2: '110',
        totalUnits: 20,
        availableUnits: 8,
        minPrice: '1000000',
        maxPrice: '1400000',
      });
    expect(unit.status).toBe(201);
    const image = await http()
      .post(`/api/v1/projects/${id}/images`)
      .set(auth(token))
      .attach('file', jpeg, { filename: 'p.jpg', contentType: 'image/jpeg' });
    expect(image.status).toBe(201);
    await confirmTestLocation(
      app.getHttpServer(),
      prisma,
      '/api/v1/projects',
      id,
      token,
      { target: 'project' },
    );
    const published = await http()
      .post(`/api/v1/projects/${id}/publish`)
      .set(auth(token));
    expect(published.status).toBe(201);
    return id;
  }

  describe('location catalog', () => {
    it('lists only catalog cities, districts and neighborhoods', async () => {
      const cities = await http().get('/api/v1/locations/cities');
      expect(cities.status).toBe(200);
      const cityIds = rows(cities).map((row) => row.id);
      expect(cityIds).toContain(coded.cityId);
      expect(cityIds).not.toContain(foreign.cityId);
      // A catalog row without plate code is not offered as a city choice.
      expect(cityIds).not.toContain(place.cityId);

      const districts = await http().get(
        `/api/v1/locations/cities/${place.cityId}/districts`,
      );
      expect(districts.status).toBe(200);
      const districtIds = rows(districts).map((row) => row.id);
      expect(districtIds).toEqual([place.districtId]);
      expect(districtIds).not.toContain(hiddenDistrictId);

      expect(
        (
          await http().get(
            `/api/v1/locations/cities/${foreign.cityId}/districts`,
          )
        ).status,
      ).toBe(404);
      expect(
        (
          await http().get(
            `/api/v1/locations/districts/${hiddenDistrictId}/neighborhoods`,
          )
        ).status,
      ).toBe(404);
    });

    it('returns settlement type and postal codes additively', async () => {
      const response = await http().get(
        `/api/v1/locations/districts/${place.districtId}/neighborhoods`,
      );
      expect(response.status).toBe(200);
      const list = rows(response);
      expect(list.map((row) => row.id)).not.toContain(hiddenNeighborhoodId);
      expect(list).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            id: place.neighborhoodId,
            name: 'Yazır',
            districtId: place.districtId,
            settlementType: 'NEIGHBORHOOD',
            postalCode: '42050',
            postalCodeStatus: 'OFFICIAL',
          }),
          expect.objectContaining({
            id: noPostalNeighborhoodId,
            postalCode: null,
            postalCodeStatus: null,
          }),
          expect.objectContaining({
            id: village.neighborhoodId,
            settlementType: 'VILLAGE',
          }),
        ]),
      );
    });

    it('rejects non-catalog and mismatched location ids on write', async () => {
      const owner = await individual();
      const testCatalog = await createListing(owner, {
        ...place,
        neighborhoodId: hiddenNeighborhoodId,
      });
      expect(testCatalog.status).toBe(400);
      const foreignPlace = await createListing(owner, foreign);
      expect(foreignPlace.status).toBe(400);
      const mismatch = await createListing(owner, {
        ...place,
        districtId: coded.districtId,
      });
      expect(mismatch.status).toBe(400);
      const legacyForeign = await http()
        .post(owner.base)
        .set(auth(owner.token))
        .send({
          title: 'Faz52A legacy test',
          ...foreign,
          address: 'Eski adres metni 1',
        });
      expect(legacyForeign.status).toBe(400);
    });
  });

  describe('listing addresses', () => {
    it('lets every listing role save a structured address and generates address', async () => {
      const owners = [
        await individual(),
        await agent(),
        await developer(DeveloperProfileType.CONTRACTOR),
        await developer(DeveloperProfileType.CONSTRUCTION_COMPANY),
      ];
      for (const owner of owners) {
        const created = await createListing(owner, { postalCode: '42050' });
        expect(created.status).toBe(201);
        const body = data(created);
        expect(body.address).toMatch(
          /^Yazır Mahallesi, Örnek Sokak, Yuva Apartmanı, No: 24\/B, 42050 Selçuklu\/Faz52A Konya /,
        );
        expect(body.addressKind).toBe('BUILDING');
        expect(body.addressFingerprint).toMatch(/^[0-9a-f]{64}$/);
        const row = await prisma.property.findUniqueOrThrow({
          where: { id: text(body.id) },
        });
        expect(row).toMatchObject({
          addressKind: 'BUILDING',
          street: 'Örnek Sokak',
          buildingNo: '24/B',
          buildingName: 'Yuva Apartmanı',
          postalCode: '42050',
          address: body.address,
          addressFingerprint: body.addressFingerprint,
          latitude: null,
          longitude: null,
        });
        expect((await publish(owner, text(body.id))).status).toBe(201);
      }
    });

    it('stores land with ada/parsel and refuses a building kind for land', async () => {
      const owner = await individual();
      const land = await createListing(owner, {
        propertyType: 'LAND',
        addressKind: 'PARCEL',
        street: null,
        buildingNo: null,
        buildingName: null,
        cadastralBlock: '125',
        parcelNumber: '8',
      });
      expect(land.status).toBe(201);
      expect(data(land).address).toMatch(
        /^Yazır Mahallesi, Ada: 125, Parsel: 8, Selçuklu\//,
      );
      expect((await publish(owner, text(data(land).id))).status).toBe(201);

      const wrongKind = await createListing(owner, { propertyType: 'LAND' });
      expect(wrongKind.status).toBe(400);

      const noAda = await createListing(owner, {
        propertyType: 'LAND',
        addressKind: 'PARCEL',
        street: null,
        buildingNo: null,
        buildingName: null,
        parcelNumber: '8',
      });
      expect(noAda.status).toBe(201);
      const blocked = await publish(owner, text(data(noAda).id));
      expect(blocked.status).toBe(400);
      expect(JSON.stringify(blocked.body)).toContain('Ada is required');
    });

    it('supports village addresses', async () => {
      const owner = await individual();
      const created = await createListing(owner, {
        ...village,
        propertyType: 'LAND',
        addressKind: 'PARCEL',
        street: null,
        buildingNo: null,
        buildingName: null,
        cadastralBlock: '0',
        parcelNumber: '7',
      });
      expect(created.status).toBe(201);
      expect(data(created).address).toMatch(
        /^Ketenli Köyü, Ada: 0, Parsel: 7, /,
      );
    });

    it('keeps incomplete structured drafts and blocks their publish', async () => {
      const owner = await individual();
      const draft = await http()
        .post(owner.base)
        .set(auth(owner.token))
        .send({
          title: 'Faz52A eksik adres',
          ...place,
          addressKind: 'BUILDING',
        });
      expect(draft.status).toBe(201);
      expect(data(draft).address).toBe(
        'Yazır Mahallesi, ' + 'Selçuklu/' + (await cityName(place.cityId)),
      );
      const blocked = await publish(owner, text(data(draft).id));
      expect(blocked.status).toBe(400);

      const empty = await http().post(owner.base).set(auth(owner.token)).send({
        title: 'Faz52A konumsuz taslak',
        addressKind: 'BUILDING',
        street: 'A Sokak',
      });
      expect(empty.status).toBe(201);
      expect(data(empty).address).toBeNull();
      expect(data(empty).addressFingerprint).toBeNull();
    });

    it('validates unnumbered, site and postal code rules', async () => {
      const owner = await individual();
      const unnumbered = await createListing(owner, {
        propertyType: 'HOUSE',
        addressKind: 'UNNUMBERED',
        street: null,
        buildingNo: null,
        buildingName: null,
        addressNote: 'Köy çıkışında, su deposunun karşısındaki tek katlı ev',
      });
      expect(unnumbered.status).toBe(201);
      expect((await publish(owner, text(data(unnumbered).id))).status).toBe(
        201,
      );

      expect(
        (
          await createListing(owner, {
            addressKind: 'UNNUMBERED',
            buildingNo: '5',
          })
        ).status,
      ).toBe(400);
      expect((await createListing(owner, { buildingNo: '0' })).status).toBe(
        400,
      );
      expect(
        (await createListing(owner, { buildingNo: 'bilinmiyor' })).status,
      ).toBe(400);
      expect(
        (await createListing(owner, { siteName: 'Yuva Sitesi' })).status,
      ).toBe(400);

      const siteDraft = await createListing(owner, { inSite: true });
      expect(siteDraft.status).toBe(201);
      const siteBlocked = await publish(owner, text(data(siteDraft).id));
      expect(siteBlocked.status).toBe(400);
      expect(JSON.stringify(siteBlocked.body)).toContain(
        'Site name is required',
      );

      const inSite = await createListing(owner, {
        inSite: true,
        siteName: 'Yuva Sitesi',
        blockName: 'B',
      });
      expect(inSite.status).toBe(201);
      expect(data(inSite).address).toContain(
        'Yuva Sitesi, B Blok, Yuva Apartmanı, No: 24/B',
      );

      const leaveSite = await http()
        .patch(`${owner.base}/${text(data(inSite).id)}`)
        .set(auth(owner.token))
        .send({ inSite: false });
      expect(leaveSite.status).toBe(200);
      expect(data(leaveSite).siteName).toBeNull();
      expect(data(leaveSite).blockName).toBeNull();
      expect(data(leaveSite).address).not.toContain('Yuva Sitesi');

      const otherCityPostal = await createListing(owner, {
        ...coded,
        cityName: undefined,
        postalCode: '06100',
      });
      expect(otherCityPostal.status).toBe(400);
      const ownCityPostal = await createListing(owner, {
        cityId: coded.cityId,
        districtId: coded.districtId,
        neighborhoodId: coded.neighborhoodId,
        postalCode: '42100',
      });
      expect(ownCityPostal.status).toBe(201);
      expect((await createListing(owner, { postalCode: '4205' })).status).toBe(
        400,
      );
      expect(
        (await createListing(owner, { street: '<script>alert(1)</script>' }))
          .status,
      ).toBe(400);
      expect(
        (await createListing(owner, { addressFingerprint: 'a'.repeat(64) }))
          .status,
      ).toBe(400);
    });

    it('patches partially and keeps the fingerprint for non-address edits', async () => {
      const owner = await individual();
      const id = await publishedListing(owner);
      const before = await prisma.property.findUniqueOrThrow({ where: { id } });

      const price = await http()
        .patch(`${owner.base}/${id}`)
        .set(auth(owner.token))
        .send({
          price: '1600000',
          description: 'Fiyatı güncellenen geniş ve aydınlık daire.',
        });
      expect(price.status).toBe(200);
      const afterPrice = await prisma.property.findUniqueOrThrow({
        where: { id },
      });
      expect(afterPrice.addressFingerprint).toBe(before.addressFingerprint);
      expect(afterPrice.address).toBe(before.address);
      expect(afterPrice.street).toBe(before.street);

      // Strict mode: a published listing changes its address only together
      // with a location confirmation (atomic address + pin).
      const direct = await http()
        .patch(`${owner.base}/${id}`)
        .set(auth(owner.token))
        .send({ buildingNo: '26' });
      expect(direct.status).toBe(400);
      expect(data(direct).code).toBe('LOCATION_CONFIRMATION_REQUIRED');
      const number = await http()
        .put(`${owner.base}/${id}/location`)
        .set(auth(owner.token))
        .send({
          addressFingerprint: before.addressFingerprint,
          latitude: 37.87,
          longitude: 32.49,
          address: { buildingNo: '26' },
        });
      expect(number.status).toBe(200);
      expect(data(number).street).toBe('Örnek Sokak');
      expect(data(number).address).toContain('No: 26');
      expect(data(number).addressFingerprint).not.toBe(
        before.addressFingerprint,
      );

      const note = await http()
        .patch(`${owner.base}/${id}`)
        .set(auth(owner.token))
        .send({ addressNote: 'Zil paneli sol tarafta' });
      expect(note.status).toBe(200);
      expect(data(note).addressFingerprint).toBe(
        data(number).addressFingerprint,
      );

      const freeText = await http()
        .patch(`${owner.base}/${id}`)
        .set(auth(owner.token))
        .send({ address: 'Elle yazılmış başka adres 5' });
      expect(freeText.status).toBe(400);

      const removeStreet = await http()
        .patch(`${owner.base}/${id}`)
        .set(auth(owner.token))
        .send({ street: null });
      expect(removeStreet.status).toBe(400);

      const kept = await prisma.property.findUniqueOrThrow({ where: { id } });
      expect(kept.street).toBe('Örnek Sokak');
      expect(kept.buildingNo).toBe('26');
    });

    it("does not let another user change a listing's address", async () => {
      const owner = await individual();
      const other = await individual();
      const otherAgent = await agent();
      const id = await publishedListing(owner);
      const before = await prisma.property.findUniqueOrThrow({ where: { id } });

      const byUser = await http()
        .patch(`${other.base}/${id}`)
        .set(auth(other.token))
        .send({ street: 'Başka Sokak' });
      expect([403, 404]).toContain(byUser.status);
      const byAgent = await http()
        .patch(`${otherAgent.base}/${id}`)
        .set(auth(otherAgent.token))
        .send({ street: 'Başka Sokak' });
      expect([403, 404]).toContain(byAgent.status);

      const after = await prisma.property.findUniqueOrThrow({ where: { id } });
      expect(after.street).toBe(before.street);
      expect(after.addressFingerprint).toBe(before.addressFingerprint);
    });

    it('keeps the legacy free-text address contract', async () => {
      const owner = await individual();
      const created = await http()
        .post(owner.base)
        .set(auth(owner.token))
        .send({
          ...listingBody(),
          addressKind: undefined,
          street: undefined,
          buildingNo: undefined,
          buildingName: undefined,
          address: 'Yazır Mahallesi Eski Usul Adres 10',
        });
      expect(created.status).toBe(201);
      expect(data(created).address).toBe('Yazır Mahallesi Eski Usul Adres 10');
      expect(data(created).addressKind).toBeNull();
      expect(data(created).addressFingerprint).toBeNull();
      const id = text(data(created).id);
      // Strict (default): a free-text listing cannot be published.
      expect((await publish(owner, id)).status).toBe(400);

      // The legacy contract itself is only kept in legacy mode.
      const previousMode = process.env.LOCATION_PUBLISH_MODE;
      process.env.LOCATION_PUBLISH_MODE = 'legacy';
      try {
        expect((await publish(owner, id)).status).toBe(201);

        const edited = await http()
          .patch(`${owner.base}/${id}`)
          .set(auth(owner.token))
          .send({ address: 'Yazır Mahallesi Yeni Usul Adres 12' });
        expect(edited.status).toBe(200);
        expect(data(edited).address).toBe('Yazır Mahallesi Yeni Usul Adres 12');

        const implicit = await http()
          .patch(`${owner.base}/${id}`)
          .set(auth(owner.token))
          .send({ street: 'Örnek Sokak' });
        expect(implicit.status).toBe(400);

        const upgrade = await http()
          .patch(`${owner.base}/${id}`)
          .set(auth(owner.token))
          .send({
            addressKind: 'BUILDING',
            street: 'Örnek Sokak',
            buildingNo: '3',
          });
        expect(upgrade.status).toBe(200);
        expect(data(upgrade).address).toMatch(
          /^Yazır Mahallesi, Örnek Sokak, No: 3, /,
        );
        expect(data(upgrade).addressFingerprint).toMatch(/^[0-9a-f]{64}$/);
      } finally {
        if (previousMode === undefined)
          delete process.env.LOCATION_PUBLISH_MODE;
        else process.env.LOCATION_PUBLISH_MODE = previousMode;
      }
    });
  });

  describe('project addresses', () => {
    it('lets both developer types save structured project addresses', async () => {
      for (const type of [
        DeveloperProfileType.CONTRACTOR,
        DeveloperProfileType.CONSTRUCTION_COMPANY,
      ]) {
        const dev = await developer(type);
        const created = await http()
          .post('/api/v1/projects')
          .set(auth(dev.token))
          .send(
            projectBody({
              postalCode: '42050',
              addressNote: 'Ana giriş doğu kapısı',
            }),
          );
        expect(created.status).toBe(201);
        const body = data(created);
        expect(body.address).toMatch(
          /^Yazır Mahallesi, Örnek Caddesi, Yuva Sitesi, No: 15, 42050 Selçuklu\//,
        );
        expect(body.addressFingerprint).toMatch(/^[0-9a-f]{64}$/);
        expect(body.blockCount).toBe(3);
        const row = await prisma.project.findUniqueOrThrow({
          where: { id: text(body.id) },
        });
        expect(row).toMatchObject({
          addressKind: 'BUILDING',
          street: 'Örnek Caddesi',
          buildingNo: '15',
          siteName: 'Yuva Sitesi',
          addressNote: 'Ana giriş doğu kapısı',
          latitude: null,
          longitude: null,
        });
      }
    });

    it('supports unnumbered projects and incomplete drafts', async () => {
      const dev = await developer(DeveloperProfileType.CONTRACTOR);
      const id = await publishedProject(dev.token, {
        addressKind: 'UNNUMBERED',
        street: null,
        buildingNo: null,
        cadastralBlock: '1200',
        parcelNumber: '4',
      });
      const row = await prisma.project.findUniqueOrThrow({ where: { id } });
      expect(row.address).toMatch(/Yuva Sitesi, Ada: 1200, Parsel: 4, /);

      const draft = await http()
        .post('/api/v1/projects')
        .set(auth(dev.token))
        .send({
          name: 'Faz52A taslak proje',
          ...place,
          addressKind: 'UNNUMBERED',
        });
      expect(draft.status).toBe(201);
      const missing = await http()
        .get(`/api/v1/projects/me/${text(data(draft).id)}`)
        .set(auth(dev.token));
      expect(missing.status).toBe(200);
      expect(data(missing).publicationProblems).toEqual(
        expect.arrayContaining(['addressNote']),
      );

      expect(
        (
          await http()
            .post('/api/v1/projects')
            .set(auth(dev.token))
            .send(projectBody({ addressKind: 'PARCEL' }))
        ).status,
      ).toBe(400);
      expect(
        (
          await http()
            .post('/api/v1/projects')
            .set(auth(dev.token))
            .send(projectBody({ buildingName: 'X' }))
        ).status,
      ).toBe(400);
      expect(
        (
          await http()
            .post('/api/v1/projects')
            .set(auth(dev.token))
            .send(projectBody(foreign))
        ).status,
      ).toBe(400);
    });

    it('protects other developers and never rewrites linked listings', async () => {
      const dev = await developer(DeveloperProfileType.CONSTRUCTION_COMPANY);
      const other = await developer(DeveloperProfileType.CONTRACTOR);
      const projectId = await publishedProject(dev.token);

      const foreignPatch = await http()
        .patch(`/api/v1/projects/${projectId}`)
        .set(auth(other.token))
        .send({ street: 'Başka Caddesi' });
      expect([403, 404]).toContain(foreignPatch.status);

      // A listing inside the 3-block project needs its block.
      const linked = await createListing(dev, {
        projectId,
        inSite: true,
        siteName: 'Yuva Sitesi',
        street: 'Örnek Caddesi',
        buildingNo: '15',
        buildingName: null,
      });
      expect(linked.status).toBe(201);
      const linkedId = text(data(linked).id);
      const noBlock = await publish(dev, linkedId);
      expect(noBlock.status).toBe(400);
      expect(JSON.stringify(noBlock.body)).toContain('Block is required');
      const withBlock = await http()
        .patch(`${dev.base}/${linkedId}`)
        .set(auth(dev.token))
        .send({ blockName: 'A' });
      expect(withBlock.status).toBe(200);
      await confirmTestLocation(
        app.getHttpServer(),
        prisma,
        dev.base,
        linkedId,
        dev.token,
      );
      expect(
        (
          await http()
            .post(`${dev.base}/${linkedId}/publish`)
            .set(auth(dev.token))
        ).status,
      ).toBe(201);
      const listingBefore = await prisma.property.findUniqueOrThrow({
        where: { id: linkedId },
      });
      const projectBefore = await prisma.project.findUniqueOrThrow({
        where: { id: projectId },
      });
      expect(listingBefore.addressFingerprint).not.toBe(
        projectBefore.addressFingerprint,
      );

      // Strict mode: the published project moves only with a confirmation.
      const direct = await http()
        .patch(`/api/v1/projects/${projectId}`)
        .set(auth(dev.token))
        .send({ street: 'Yeni Caddesi', buildingNo: '17' });
      expect(direct.status).toBe(400);
      expect(data(direct).code).toBe('LOCATION_CONFIRMATION_REQUIRED');
      const moved = await http()
        .put(`/api/v1/projects/${projectId}/location`)
        .set(auth(dev.token))
        .send({
          addressFingerprint: projectBefore.addressFingerprint,
          latitude: 37.87,
          longitude: 32.49,
          address: { street: 'Yeni Caddesi', buildingNo: '17' },
        });
      expect(moved.status).toBe(200);
      expect(data(moved).address).toContain('Yeni Caddesi');

      const listingAfter = await prisma.property.findUniqueOrThrow({
        where: { id: linkedId },
      });
      expect(listingAfter.address).toBe(listingBefore.address);
      expect(listingAfter.street).toBe('Örnek Caddesi');
      expect(listingAfter.addressFingerprint).toBe(
        listingBefore.addressFingerprint,
      );
    });
  });

  describe('public address visibility', () => {
    it('shows structured address of public records without note or fingerprint', async () => {
      const owner = await individual();
      const id = await publishedListing(owner, {
        addressNote: 'Zil 3, kapı kodu yok',
      });
      const detail = await http().get(`/api/v1/properties/${id}`);
      expect(detail.status).toBe(200);
      expect(data(detail)).toMatchObject({
        addressKind: 'BUILDING',
        street: 'Örnek Sokak',
        buildingNo: '24/B',
      });
      expect(data(detail)).not.toHaveProperty('addressNote');
      expect(data(detail)).not.toHaveProperty('addressFingerprint');

      const dev = await developer(DeveloperProfileType.CONTRACTOR);
      const projectId = await publishedProject(dev.token, {
        addressNote: 'Satış ofisi girişte',
      });
      const project = await http().get(`/api/v1/projects/${projectId}`);
      expect(project.status).toBe(200);
      expect(data(project)).toMatchObject({
        street: 'Örnek Caddesi',
        siteName: 'Yuva Sitesi',
      });
      expect(data(project)).not.toHaveProperty('addressNote');
      expect(data(project)).not.toHaveProperty('addressFingerprint');

      const owned = await http()
        .get(`/api/v1/user-properties/me/${id}`)
        .set(auth(owner.token));
      expect(data(owned).addressNote).toBe('Zil 3, kapı kodu yok');
    });

    it('hides addresses of draft, inactive, deleted and blocked listings', async () => {
      const owner = await individual();
      const draft = await createListing(owner);
      const draftId = text(data(draft).id);
      const inactive = await publishedListing(owner);
      const deleted = await publishedListing(owner);
      const blocked = await publishedListing(owner);
      await prisma.property.update({
        where: { id: inactive },
        data: { status: 'INACTIVE' },
      });
      await prisma.property.update({
        where: { id: deleted },
        data: { deletedAt: new Date() },
      });
      await prisma.property.update({
        where: { id: blocked },
        data: { moderationStatus: 'BLOCKED', moderationReason: 'test' },
      });

      for (const id of [draftId, inactive, deleted, blocked]) {
        const response = await http().get(`/api/v1/properties/${id}`);
        expect(response.status).toBe(404);
        expect(JSON.stringify(response.body)).not.toContain('Örnek Sokak');
      }
    });

    it('hides records of inactive users and suspended profiles', async () => {
      const owner = await individual();
      const ownerListing = await publishedListing(owner);
      await prisma.user.update({
        where: { id: owner.userId },
        data: { isActive: false },
      });

      const seller = await agent();
      const agentListing = await publishedListing(seller);
      await prisma.agentProfile.update({
        where: { id: seller.profileId },
        data: { isActive: false },
      });

      const dev = await developer(DeveloperProfileType.CONTRACTOR);
      const projectId = await publishedProject(dev.token);
      await prisma.developerProfile.update({
        where: { id: dev.profileId },
        data: { isActive: false },
      });

      expect(
        (await http().get(`/api/v1/properties/${ownerListing}`)).status,
      ).toBe(404);
      expect(
        (await http().get(`/api/v1/properties/${agentListing}`)).status,
      ).toBe(404);
      expect((await http().get(`/api/v1/projects/${projectId}`)).status).toBe(
        404,
      );
    });
  });

  async function cityName(id: string) {
    return (await prisma.city.findUniqueOrThrow({ where: { id } })).name;
  }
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

function rows(response: Response) {
  const body: unknown = response.body;
  return Array.isArray(body) ? body.map((item) => nested(item)) : [];
}

function text(value: unknown) {
  return typeof value === 'string' ? value : '';
}
