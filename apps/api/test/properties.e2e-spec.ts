import { INestApplication, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import request, { type Response } from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { PrismaService } from '../src/database/prisma/prisma.service';
import { Role } from '../src/generated/prisma/enums';
import { TEST_CATALOG_SOURCE_ID } from './catalog-fixture';
import {
  confirmTestLocation,
  TEST_PARCEL_ADDRESS,
  TEST_STRUCTURED_ADDRESS,
} from './strict-location';

const password = 'password123';
const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);

describe('Properties (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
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
    origin = app
      .get(ConfigService)
      .getOrThrow<string>('CORS_ORIGIN')
      .split(',')[0]
      .trim();
    await removePhaseUsers();
  });

  async function removePhaseUsers() {
    const users = await prisma.user.findMany({
      where: { email: { startsWith: 'phase4-' } },
      select: { id: true },
    });
    const ids = users.map((user) => user.id);

    if (ids.length) {
      await prisma.favorite.deleteMany({
        where: { property: { ownerUserId: { in: ids } } },
      });
      await prisma.propertyImage.deleteMany({
        where: { property: { ownerUserId: { in: ids } } },
      });
      await prisma.property.deleteMany({
        where: { ownerUserId: { in: ids } },
      });
    }

    await prisma.user.deleteMany({
      where: { email: { startsWith: 'phase4-' } },
    });
  }

  afterAll(async () => {
    if (prisma) await removePhaseUsers();

    await app?.close();
  });

  function nextEmail() {
    sequence += 1;
    return `phase4-${Date.now()}-${sequence}@example.com`;
  }

  function label(name: string) {
    sequence += 1;
    return `${name} ${Date.now()}-${sequence}`;
  }

  function http() {
    return request(app.getHttpServer());
  }

  async function createAccount(role: Role = Role.USER) {
    const email = nextEmail();
    const registered = await http()
      .post('/api/v1/auth/register')
      .send({ email, password });
    expect(registered.status).toBe(201);

    if (role !== Role.USER) {
      await prisma.user.update({ where: { email }, data: { role } });
    }

    const loggedIn = await http()
      .post('/api/v1/auth/login')
      .set('Origin', origin)
      .send({ email, password });
    expect(loggedIn.status).toBe(200);
    const body = responseData(loggedIn);
    const user = nested(body.user);

    return {
      email,
      token: text(body.accessToken),
      userId: text(user.id),
    };
  }

  async function createAgent() {
    const account = await createAccount(Role.AGENT);
    const profile = await prisma.agentProfile.create({
      data: {
        userId: account.userId,
        slug: `phase4-${account.userId}`,
        companyName: 'Phase4 Emlak',
        phone: '+905551110000',
        email: account.email,
        taxNumber: '1234567890',
        city: 'Konya',
        district: 'Selcuklu',
        address: 'Ofis adresi 1',
      },
    });

    return { ...account, profileId: profile.id, slug: profile.slug };
  }

  function propertyBody(extra: Record<string, unknown> = {}) {
    return {
      title: 'Selcukluda 3+1 Satilik Daire',
      description: 'Genis ve aydinlik bir daire. Okula yakin.',
      listingType: 'SALE',
      propertyType: 'APARTMENT',
      price: 4250000.5,
      grossAreaM2: 145,
      netAreaM2: 125,
      rooms: 3,
      livingRooms: 1,
      buildingAge: 5,
      floor: 4,
      totalFloors: 8,
      heatingType: 'COMBI',
      ...TEST_STRUCTURED_ADDRESS,
      siteName: 'Test Sitesi',
      hasBalcony: true,
      hasElevator: true,
      hasParking: true,
      isFurnished: false,
      inSite: true,
      ...extra,
    };
  }

  async function ensurePlace(extra: Record<string, unknown> = {}) {
    const cityName = typeof extra.city === 'string' ? extra.city : 'Konya';
    const districtName =
      typeof extra.district === 'string' ? extra.district : 'Selcuklu';
    const neighborhoodName =
      typeof extra.neighborhood === 'string' ? extra.neighborhood : 'Yazir';
    const city = await prisma.city.upsert({
      where: { name: cityName },
      update: { sourceId: TEST_CATALOG_SOURCE_ID },
      create: { name: cityName, sourceId: TEST_CATALOG_SOURCE_ID },
    });
    const district = await prisma.district.upsert({
      where: { cityId_name: { cityId: city.id, name: districtName } },
      update: { sourceId: TEST_CATALOG_SOURCE_ID },
      create: {
        cityId: city.id,
        name: districtName,
        sourceId: TEST_CATALOG_SOURCE_ID,
      },
    });
    const neighborhood = await prisma.neighborhood.upsert({
      where: {
        districtId_name: { districtId: district.id, name: neighborhoodName },
      },
      update: { sourceId: TEST_CATALOG_SOURCE_ID },
      create: {
        districtId: district.id,
        name: neighborhoodName,
        sourceId: TEST_CATALOG_SOURCE_ID,
      },
    });

    return {
      cityId: city.id,
      districtId: district.id,
      neighborhoodId: neighborhood.id,
    };
  }

  async function createDraft(
    token: string,
    extra: Record<string, unknown> = {},
  ) {
    const place = await ensurePlace(extra);
    const rest = { ...extra };
    delete rest.city;
    delete rest.district;
    delete rest.neighborhood;

    const created = await http()
      .post('/api/v1/properties')
      .set('Authorization', `Bearer ${token}`)
      .send({
        ...propertyBody(),
        ...rest,
        ...(rest.propertyType === 'LAND' ? TEST_PARCEL_ADDRESS : {}),
        ...place,
      });
    // Strict mode: the owner confirms the location on the map before publish.
    if (created.status === 201)
      await confirm(token, text(responseData(created).id));
    return created;
  }

  function confirm(token: string, id: string) {
    return confirmTestLocation(
      app.getHttpServer(),
      prisma,
      '/api/v1/properties',
      id,
      token,
      {
        point: { latitude: 37.87, longitude: 32.49 },
      },
    );
  }

  async function postProperty(
    token: string,
    extra: Record<string, unknown> = {},
  ) {
    const created = await createDraft(token, extra);

    if (created.status !== 201) return created;

    const id = text(responseData(created).id);
    const image = await http()
      .post(`/api/v1/properties/${id}/images`)
      .set('Authorization', `Bearer ${token}`)
      .attach('file', jpeg, {
        filename: 'cover.jpg',
        contentType: 'image/jpeg',
      });

    if (image.status !== 201) return image;

    return http()
      .post(`/api/v1/properties/${id}/publish`)
      .set('Authorization', `Bearer ${token}`);
  }

  it('lets an active agent create a listing and blocks everyone else', async () => {
    const agent = await createAgent();
    const user = await createAccount();
    const admin = await createAccount(Role.ADMIN);
    const inactiveAgent = await createAgent();
    const inactiveProfile = await createAgent();
    const city = label('CreateCity');
    const logSpy = jest.spyOn(Logger.prototype, 'log');
    const created = await postProperty(agent.token, { city });
    const body = responseData(created);
    const stored = await prisma.property.findUniqueOrThrow({
      where: { id: text(body.id) },
    });
    const userAttempt = await postProperty(user.token, { city });
    const adminAttempt = await postProperty(admin.token, { city });
    const spoof = await postProperty(agent.token, {
      city,
      agentProfileId: inactiveAgent.profileId,
    });
    const invalid = await postProperty(agent.token, {
      city,
      price: 0,
      latitude: 95,
      netAreaM2: 500,
    });
    await prisma.user.update({
      where: { id: inactiveAgent.userId },
      data: { isActive: false },
    });
    const inactiveUserAttempt = await postProperty(inactiveAgent.token, {
      city,
    });
    await prisma.agentProfile.update({
      where: { id: inactiveProfile.profileId },
      data: { isActive: false },
    });
    const inactiveProfileAttempt = await postProperty(inactiveProfile.token, {
      city,
    });
    const logText = logSpy.mock.calls.map((call) => String(call[0])).join('\n');

    expect(created.status).toBe(201);
    expect(body).toMatchObject({
      status: 'ACTIVE',
      currency: 'TRY',
      price: '4250000.50',
      grossAreaM2: '145.00',
      netAreaM2: '125.00',
      latitude: '37.870000',
      longitude: '32.490000',
      rooms: 3,
      livingRooms: 1,
      agentProfileId: agent.profileId,
      city,
    });
    expect(stored.price?.toFixed(2)).toBe('4250000.50');
    expect(stored.agentProfileId).toBe(agent.profileId);
    expect(userAttempt.status).toBe(403);
    expect(adminAttempt.status).toBe(403);
    expect(spoof.status).toBe(400);
    expect(invalid.status).toBe(400);
    expect(inactiveUserAttempt.status).toBe(401);
    expect(inactiveProfileAttempt.status).toBe(403);
    expect(responseData(inactiveProfileAttempt).message).toBe(
      'Agent profile is inactive',
    );
    expect(
      await prisma.property.count({
        where: { agentProfileId: inactiveAgent.profileId },
      }),
    ).toBe(0);
    expect(logText).toContain(
      `property draft saved propertyId=${text(body.id)} userId=${agent.userId}`,
    );
    expect(logText).not.toContain('Yazir Mahallesi 1');
    logSpy.mockRestore();
  });

  it('updates and deletes only the owning agent listing', async () => {
    const owner = await createAgent();
    const other = await createAgent();
    const created = await postProperty(owner.token, { city: label('Own') });
    const id = text(responseData(created).id);
    const updated = await http()
      .patch(`/api/v1/properties/${id}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ title: 'Yeni baslik burada', price: 10.5 });
    const forbiddenField = await http()
      .patch(`/api/v1/properties/${id}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ agentProfileId: other.profileId, status: 'SOLD' });
    const crossUpdate = await http()
      .patch(`/api/v1/properties/${id}`)
      .set('Authorization', `Bearer ${other.token}`)
      .send({ title: 'Baska emlakci' });
    const crossRead = await http()
      .get(`/api/v1/properties/me/${id}`)
      .set('Authorization', `Bearer ${other.token}`);
    const crossDelete = await http()
      .delete(`/api/v1/properties/${id}`)
      .set('Authorization', `Bearer ${other.token}`);
    const mine = await http()
      .get('/api/v1/properties/me')
      .query({ status: 'ACTIVE' })
      .set('Authorization', `Bearer ${owner.token}`);
    const removed = await http()
      .delete(`/api/v1/properties/${id}`)
      .set('Authorization', `Bearer ${owner.token}`);
    const after = await prisma.property.findUniqueOrThrow({ where: { id } });
    const mineAfter = await http()
      .get('/api/v1/properties/me')
      .set('Authorization', `Bearer ${owner.token}`);

    expect(updated.status).toBe(200);
    expect(responseData(updated)).toMatchObject({
      title: 'Yeni baslik burada',
      price: '10.50',
      agentProfileId: owner.profileId,
    });
    expect(forbiddenField.status).toBe(400);
    expect(crossUpdate.status).toBe(404);
    expect(crossRead.status).toBe(404);
    expect(crossDelete.status).toBe(404);
    expect(listItems(mine).some((item) => item.id === id)).toBe(true);
    expect(removed.status).toBe(200);
    expect(responseData(removed).id).toBe(id);
    expect(after.deletedAt).toEqual(expect.any(Date));
    expect(after.agentProfileId).toBe(owner.profileId);
    expect(listItems(mineAfter).some((item) => item.id === id)).toBe(false);
    expect((await http().get(`/api/v1/properties/${id}`)).status).toBe(404);
  });

  it('hides inactive, sold, rented, deleted, and inactive owner listings', async () => {
    const agent = await createAgent();
    const hiddenProfile = await createAgent();
    const hiddenUser = await createAgent();
    const city = label('Visible');
    const active = await postProperty(agent.token, {
      city,
      title: 'Aktif ilan burada',
    });
    const inactive = await postProperty(agent.token, {
      city,
      title: 'Pasif ilan burada',
    });
    const sold = await postProperty(agent.token, {
      city,
      title: 'Satilan ilan burada',
    });
    const rented = await postProperty(agent.token, {
      city,
      title: 'Kiralanan ilan burada',
    });
    const deleted = await postProperty(agent.token, {
      city,
      title: 'Silinen ilan burada',
    });
    const profileHidden = await postProperty(hiddenProfile.token, {
      city,
      title: 'Profil pasif ilan',
    });
    const userHidden = await postProperty(hiddenUser.token, {
      city,
      title: 'Hesap pasif ilan',
    });
    const activeId = text(responseData(active).id);
    const inactiveId = text(responseData(inactive).id);
    const soldId = text(responseData(sold).id);
    const rentedId = text(responseData(rented).id);
    const deletedId = text(responseData(deleted).id);
    const profileHiddenId = text(responseData(profileHidden).id);
    const userHiddenId = text(responseData(userHidden).id);

    expect(
      (
        await http()
          .patch(`/api/v1/properties/${inactiveId}/status`)
          .set('Authorization', `Bearer ${agent.token}`)
          .send({ status: 'INACTIVE' })
      ).status,
    ).toBe(200);
    expect(
      (
        await http()
          .patch(`/api/v1/properties/${soldId}/status`)
          .set('Authorization', `Bearer ${agent.token}`)
          .send({ status: 'SOLD' })
      ).status,
    ).toBe(200);
    expect(
      (
        await http()
          .patch(`/api/v1/properties/${rentedId}/status`)
          .set('Authorization', `Bearer ${agent.token}`)
          .send({ status: 'RENTED' })
      ).status,
    ).toBe(200);
    expect(
      (
        await http()
          .delete(`/api/v1/properties/${deletedId}`)
          .set('Authorization', `Bearer ${agent.token}`)
      ).status,
    ).toBe(200);
    await prisma.agentProfile.update({
      where: { id: hiddenProfile.profileId },
      data: { isActive: false },
    });
    await prisma.user.update({
      where: { id: hiddenUser.userId },
      data: { isActive: false },
    });

    const list = await http().get('/api/v1/properties').query({ city });
    const ids = listItems(list).map((item) => item.id);
    const detail = await http().get(`/api/v1/properties/${activeId}`);
    const detailBody = responseData(detail);

    expect(list.status).toBe(200);
    expect(ids).toEqual([activeId]);
    expect(detail.status).toBe(200);
    expect(nested(detailBody.agent)).toMatchObject({
      slug: agent.slug,
      companyName: 'Phase4 Emlak',
      phone: '+905551110000',
      logoUrl: null,
    });
    expect(detailBody.passwordHash).toBeUndefined();
    expect(detailBody.agentProfileId).toBeUndefined();
    for (const hiddenId of [
      inactiveId,
      soldId,
      rentedId,
      deletedId,
      profileHiddenId,
      userHiddenId,
    ]) {
      expect((await http().get(`/api/v1/properties/${hiddenId}`)).status).toBe(
        404,
      );
    }
  });

  it('filters, sorts, and paginates the public list', async () => {
    const agent = await createAgent();
    const city = label('Filtertown');
    const apartment = await postProperty(agent.token, {
      city,
      district: 'Merkez',
      neighborhood: 'Bir',
      listingType: 'SALE',
      propertyType: 'APARTMENT',
      price: 1000000,
      grossAreaM2: 120,
      netAreaM2: 100,
      rooms: 3,
      livingRooms: 1,
    });
    const house = await postProperty(agent.token, {
      city,
      district: 'Merkez',
      neighborhood: 'Iki',
      listingType: 'RENT',
      propertyType: 'HOUSE',
      price: 20000,
      grossAreaM2: 80,
      netAreaM2: 70,
      rooms: 2,
      livingRooms: 1,
    });
    const land = await postProperty(agent.token, {
      city,
      district: 'Kirsal',
      neighborhood: 'Bir',
      listingType: 'SALE',
      propertyType: 'LAND',
      price: 500000,
      grossAreaM2: 400,
      rooms: 0,
      livingRooms: 0,
    });
    const apartmentId = text(responseData(apartment).id);
    const houseId = text(responseData(house).id);
    const landId = text(responseData(land).id);
    const sale = await http()
      .get('/api/v1/properties')
      .query({ city, listingType: 'SALE' });
    const houses = await http()
      .get('/api/v1/properties')
      .query({ city, propertyType: 'HOUSE' });
    const district = await http()
      .get('/api/v1/properties')
      .query({ city, district: 'Merkez' });
    const neighborhood = await http()
      .get('/api/v1/properties')
      .query({ city, neighborhood: 'Bir' });
    const price = await http()
      .get('/api/v1/properties')
      .query({ city, minPrice: 100000, maxPrice: 600000 });
    const rooms = await http()
      .get('/api/v1/properties')
      .query({ city, rooms: 3, livingRooms: 1 });
    const area = await http()
      .get('/api/v1/properties')
      .query({ city, minArea: 100, maxArea: 150 });
    const sorted = await http()
      .get('/api/v1/properties')
      .query({ city, sort: 'price_asc' });
    const badSort = await http()
      .get('/api/v1/properties')
      .query({ city, sort: 'price;drop' });
    const page = await http()
      .get('/api/v1/properties')
      .query({ city, sort: 'price_asc', page: 1, limit: 1 });
    const nextPage = await http()
      .get('/api/v1/properties')
      .query({ city, sort: 'price_asc', page: 2, limit: 1 });

    expect(idsOf(sale)).toEqual(expect.arrayContaining([apartmentId, landId]));
    expect(idsOf(sale)).not.toContain(houseId);
    expect(idsOf(houses)).toEqual([houseId]);
    expect(idsOf(district).sort()).toEqual([apartmentId, houseId].sort());
    expect(idsOf(neighborhood).sort()).toEqual([apartmentId, landId].sort());
    expect(idsOf(price)).toEqual([landId]);
    expect(idsOf(rooms)).toEqual([apartmentId]);
    expect(idsOf(area)).toEqual([apartmentId]);
    expect(idsOf(sorted)).toEqual([houseId, landId, apartmentId]);
    expect(badSort.status).toBe(400);
    expect(page.status).toBe(200);
    expect(listItems(page)).toHaveLength(1);
    expect(responseData(page).total).toBe(3);
    expect(responseData(page).limit).toBe(1);
    expect(idsOf(page)[0]).not.toBe(idsOf(nextPage)[0]);
  });

  it('enforces status transitions and serializes concurrent changes', async () => {
    const agent = await createAgent();
    const city = label('Status');
    const created = await postProperty(agent.token, { city });
    const id = text(responseData(created).id);
    const sold = await http()
      .patch(`/api/v1/properties/${id}/status`)
      .set('Authorization', `Bearer ${agent.token}`)
      .send({ status: 'SOLD' });

    expect(sold.status).toBe(200);
    expect(responseData(sold).status).toBe('SOLD');
    expect(
      idsOf(await http().get('/api/v1/properties').query({ city })),
    ).not.toContain(id);

    const invalid = await http()
      .patch(`/api/v1/properties/${id}/status`)
      .set('Authorization', `Bearer ${agent.token}`)
      .send({ status: 'RENTED' });
    const relisted = await http()
      .patch(`/api/v1/properties/${id}/status`)
      .set('Authorization', `Bearer ${agent.token}`)
      .send({ status: 'ACTIVE' });
    const same = await http()
      .patch(`/api/v1/properties/${id}/status`)
      .set('Authorization', `Bearer ${agent.token}`)
      .send({ status: 'ACTIVE' });
    const raceTarget = await postProperty(agent.token, { city: label('Race') });
    const raceId = text(responseData(raceTarget).id);
    const race = await Promise.all([
      http()
        .patch(`/api/v1/properties/${raceId}/status`)
        .set('Authorization', `Bearer ${agent.token}`)
        .send({ status: 'SOLD' }),
      http()
        .patch(`/api/v1/properties/${raceId}/status`)
        .set('Authorization', `Bearer ${agent.token}`)
        .send({ status: 'INACTIVE' }),
    ]);
    const stored = await prisma.property.findUniqueOrThrow({
      where: { id: raceId },
    });

    expect(invalid.status).toBe(409);
    expect(responseData(invalid).message).toBe('Invalid status transition');
    expect(relisted.status).toBe(200);
    expect(
      idsOf(await http().get('/api/v1/properties').query({ city })),
    ).toContain(id);
    expect(same.status).toBe(409);
    expect(race.map((response) => response.status).sort()).toEqual([200, 409]);
    expect(['SOLD', 'INACTIVE']).toContain(stored.status);
  });

  it('lets an admin review, deactivate, and soft-delete any listing', async () => {
    const admin = await createAccount(Role.ADMIN);
    const agent = await createAgent();
    const user = await createAccount();
    const city = label('AdminCity');
    const created = await postProperty(agent.token, { city });
    const id = text(responseData(created).id);
    const userList = await http()
      .get('/api/v1/admin/properties')
      .set('Authorization', `Bearer ${user.token}`);
    const agentList = await http()
      .get('/api/v1/admin/properties')
      .set('Authorization', `Bearer ${agent.token}`);
    const adminList = await http()
      .get('/api/v1/admin/properties')
      .query({ city, status: 'ACTIVE' })
      .set('Authorization', `Bearer ${admin.token}`);
    const detail = await http()
      .get(`/api/v1/admin/properties/${id}`)
      .set('Authorization', `Bearer ${admin.token}`);
    const storedUser = await prisma.user.findUniqueOrThrow({
      where: { id: agent.userId },
    });
    const deactivated = await http()
      .patch(`/api/v1/admin/properties/${id}/deactivate`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ reason: 'Ilan kurali ihlali' });
    const again = await http()
      .patch(`/api/v1/admin/properties/${id}/deactivate`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ reason: 'Ilan kurali ihlali' });
    const removed = await http()
      .delete(`/api/v1/admin/properties/${id}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ reason: 'Ilan kurali ihlali' });
    const deletedList = await http()
      .get('/api/v1/admin/properties')
      .query({ city, deleted: 'true' })
      .set('Authorization', `Bearer ${admin.token}`);
    const secondDelete = await http()
      .delete(`/api/v1/admin/properties/${id}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ reason: 'Ilan kurali ihlali' });
    const profile = await prisma.agentProfile.findUniqueOrThrow({
      where: { id: agent.profileId },
    });
    const account = await prisma.user.findUniqueOrThrow({
      where: { id: agent.userId },
    });

    expect(userList.status).toBe(403);
    expect(agentList.status).toBe(403);
    expect(idsOf(adminList)).toContain(id);
    expect(detail.status).toBe(200);
    expect(nested(responseData(detail).agent).slug).toBe(agent.slug);
    expect(nested(nested(responseData(detail).agent).user).passwordHash).toBe(
      undefined,
    );
    expect(JSON.stringify(responseData(detail))).not.toContain(
      storedUser.passwordHash,
    );
    expect(deactivated.status).toBe(200);
    expect(responseData(deactivated).status).toBe('ACTIVE');
    expect(responseData(deactivated).moderationStatus).toBe('BLOCKED');
    expect(
      idsOf(await http().get('/api/v1/properties').query({ city })),
    ).not.toContain(id);
    expect(again.status).toBe(200);
    expect(removed.status).toBe(200);
    expect(idsOf(deletedList)).toEqual([id]);
    expect((await http().get(`/api/v1/properties/${id}`)).status).toBe(404);
    expect(secondDelete.status).toBe(404);
    expect(profile.id).toBe(agent.profileId);
    expect(account.role).toBe('AGENT');
    expect(account.isActive).toBe(true);
  });

  it('blocks suspended professional writes and resumes the same profile', async () => {
    const agent = await createAgent();
    const admin = await createAccount(Role.ADMIN);
    const city = label('Suspended');
    const created = await postProperty(agent.token, { city });
    const id = text(responseData(created).id);
    const uploaded = await http()
      .post(`/api/v1/properties/${id}/images`)
      .set('Authorization', `Bearer ${agent.token}`)
      .attach('file', jpeg, { filename: 'one.jpg', contentType: 'image/jpeg' });
    const imageId = text(responseData(uploaded).id);
    const suspended = await http()
      .patch(`/api/v1/admin/agents/${agent.profileId}/status`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ isActive: false, reason: 'Yonetim gerekcesi' });
    const profile = await http()
      .get('/api/v1/agents/me')
      .set('Authorization', `Bearer ${agent.token}`);
    const mine = await http()
      .get('/api/v1/properties/me')
      .set('Authorization', `Bearer ${agent.token}`);
    const createDenied = await postProperty(agent.token, { city });
    const updateDenied = await http()
      .patch(`/api/v1/properties/${id}`)
      .set('Authorization', `Bearer ${agent.token}`)
      .send({ title: 'Askida guncelleme' });
    const statusDenied = await http()
      .patch(`/api/v1/properties/${id}/status`)
      .set('Authorization', `Bearer ${agent.token}`)
      .send({ status: 'INACTIVE' });
    const deleteDenied = await http()
      .delete(`/api/v1/properties/${id}`)
      .set('Authorization', `Bearer ${agent.token}`);
    const uploadDenied = await http()
      .post(`/api/v1/properties/${id}/images`)
      .set('Authorization', `Bearer ${agent.token}`)
      .attach('file', jpeg, {
        filename: 'two.jpg',
        contentType: 'image/jpeg',
      });
    const coverDenied = await http()
      .patch(`/api/v1/properties/${id}/images/${imageId}/cover`)
      .set('Authorization', `Bearer ${agent.token}`);
    const orderDenied = await http()
      .patch(`/api/v1/properties/${id}/images/order`)
      .set('Authorization', `Bearer ${agent.token}`)
      .send({ imageIds: [imageId] });
    const imageDeleteDenied = await http()
      .delete(`/api/v1/properties/${id}/images/${imageId}`)
      .set('Authorization', `Bearer ${agent.token}`);
    const profileDenied = await http()
      .patch('/api/v1/agents/me')
      .set('Authorization', `Bearer ${agent.token}`)
      .send({ companyName: 'Askida Firma' });
    const logoDenied = await http()
      .post('/api/v1/agents/me/logo')
      .set('Authorization', `Bearer ${agent.token}`)
      .attach('file', jpeg, {
        filename: 'logo.jpg',
        contentType: 'image/jpeg',
      });
    const publicList = await http().get('/api/v1/properties').query({ city });
    const publicDetail = await http().get(`/api/v1/properties/${id}`);
    const publicAgent = await http().get(`/api/v1/agents/${agent.slug}`);
    const storedWhileSuspended = await prisma.property.findUniqueOrThrow({
      where: { id },
    });
    const restored = await http()
      .patch(`/api/v1/admin/agents/${agent.profileId}/status`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ isActive: true, reason: 'Yonetim gerekcesi' });
    const updated = await http()
      .patch(`/api/v1/properties/${id}`)
      .set('Authorization', `Bearer ${agent.token}`)
      .send({ title: 'Profil tekrar aktif' });
    const uploadedAgain = await http()
      .post(`/api/v1/properties/${id}/images`)
      .set('Authorization', `Bearer ${agent.token}`)
      .attach('file', jpeg, {
        filename: 'three.jpg',
        contentType: 'image/jpeg',
      });
    const account = await prisma.user.findUniqueOrThrow({
      where: { id: agent.userId },
    });
    const sameProfile = await prisma.agentProfile.findUniqueOrThrow({
      where: { id: agent.profileId },
    });
    const audits = await prisma.auditLog.findMany({
      where: { entityId: agent.profileId, entityType: 'AGENT_PROFILE' },
      orderBy: { createdAt: 'asc' },
    });

    expect(uploaded.status).toBe(201);
    expect(suspended.status).toBe(200);
    expect(responseData(suspended).isActive).toBe(false);
    expect(profile.status).toBe(200);
    expect(responseData(profile).isActive).toBe(false);
    expect(responseData(profile).id).toBe(agent.profileId);
    expect(listItems(mine).some((item) => item.id === id)).toBe(true);
    for (const denied of [
      createDenied,
      updateDenied,
      statusDenied,
      deleteDenied,
      uploadDenied,
      coverDenied,
      orderDenied,
      imageDeleteDenied,
      profileDenied,
      logoDenied,
    ]) {
      expect(denied.status).toBe(403);
      expect(responseData(denied).message).toBe('Agent profile is inactive');
    }
    expect(idsOf(publicList)).not.toContain(id);
    expect(publicDetail.status).toBe(404);
    expect(publicAgent.status).toBe(404);
    expect(storedWhileSuspended.status).toBe('ACTIVE');
    expect(storedWhileSuspended.deletedAt).toBeNull();
    expect(storedWhileSuspended.agentProfileId).toBe(agent.profileId);
    expect(restored.status).toBe(200);
    expect(responseData(restored).isActive).toBe(true);
    expect(updated.status).toBe(200);
    expect(responseData(updated).title).toBe('Profil tekrar aktif');
    expect(uploadedAgain.status).toBe(201);
    expect(account.role).toBe('AGENT');
    expect(sameProfile.id).toBe(agent.profileId);
    expect(sameProfile.isActive).toBe(true);
    expect(audits.map((row) => row.action)).toEqual([
      'AGENT_PROFILE_DEACTIVATED',
      'AGENT_PROFILE_ACTIVATED',
    ]);
    expect(audits.every((row) => row.actorUserId === admin.userId)).toBe(true);
  });

  it('serves the current logo only to its owner and keeps a suspended logo private', async () => {
    const owner = await createAgent();
    const other = await createAgent();
    const user = await createAccount();
    const admin = await createAccount(Role.ADMIN);
    const uploaded = await http()
      .post('/api/v1/agents/me/logo')
      .set('Authorization', `Bearer ${owner.token}`)
      .attach('file', jpeg, {
        filename: 'logo.jpg',
        contentType: 'image/jpeg',
      });
    const publicUrl = text(responseData(uploaded).logoUrl);
    const fileId = publicUrl.split('/').pop();
    const mine = await http()
      .get('/api/v1/agents/me')
      .set('Authorization', `Bearer ${owner.token}`);
    const owned = await http()
      .get(`/api/v1/agents/me/files/${fileId}`)
      .set('Authorization', `Bearer ${owner.token}`);
    const anonymous = await http().get(`/api/v1/agents/me/files/${fileId}`);
    const asUser = await http()
      .get(`/api/v1/agents/me/files/${fileId}`)
      .set('Authorization', `Bearer ${user.token}`);
    const asOther = await http()
      .get(`/api/v1/agents/me/files/${fileId}`)
      .set('Authorization', `Bearer ${other.token}`);
    const invalid = await http()
      .get(`/api/v1/agents/me/files/${other.profileId}`)
      .set('Authorization', `Bearer ${owner.token}`);
    const malformed = await http()
      .get('/api/v1/agents/me/files/not-a-uuid')
      .set('Authorization', `Bearer ${owner.token}`);
    const publicFile = await http().get(publicUrl);
    const suspended = await http()
      .patch(`/api/v1/admin/agents/${owner.profileId}/status`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ isActive: false, reason: 'Yonetim gerekcesi' });
    const ownedWhileSuspended = await http()
      .get(`/api/v1/agents/me/files/${fileId}`)
      .set('Authorization', `Bearer ${owner.token}`);
    const publicWhileSuspended = await http().get(publicUrl);
    const uploadDenied = await http()
      .post('/api/v1/agents/me/logo')
      .set('Authorization', `Bearer ${owner.token}`)
      .attach('file', jpeg, {
        filename: 'logo.jpg',
        contentType: 'image/jpeg',
      });
    const restored = await http()
      .patch(`/api/v1/admin/agents/${owner.profileId}/status`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ isActive: true, reason: 'Yonetim gerekcesi' });

    expect(uploaded.status).toBe(201);
    expect(publicUrl).toMatch(/^\/api\/v1\/files\//);
    expect(mine.status).toBe(200);
    expect(responseData(mine).logoUrl).toBe(
      `/api/v1/agents/me/files/${fileId}`,
    );
    expect(owned.status).toBe(200);
    expect(owned.headers['cache-control']).toBe('private, no-store');
    expect(owned.headers['content-type']).toMatch(/image\/jpeg/);
    expect(anonymous.status).toBe(401);
    expect(asUser.status).toBe(403);
    expect(asOther.status).toBe(404);
    expect(invalid.status).toBe(404);
    expect(malformed.status).toBe(400);
    expect(publicFile.status).toBe(200);
    expect(suspended.status).toBe(200);
    expect(ownedWhileSuspended.status).toBe(200);
    expect(publicWhileSuspended.status).toBe(404);
    expect(uploadDenied.status).toBe(403);
    expect(restored.status).toBe(200);
    expect((await http().get(publicUrl)).status).toBe(200);
  });

  it('rejects a missing profile, a user-owned profile, and another agent images', async () => {
    const owner = await createAgent();
    const other = await createAgent();
    const user = await createAccount();
    const bare = await createAccount(Role.AGENT);
    const created = await createDraft(owner.token, { city: label('Cross') });
    const id = text(responseData(created).id);
    const uploaded = await http()
      .post(`/api/v1/properties/${id}/images`)
      .set('Authorization', `Bearer ${owner.token}`)
      .attach('file', jpeg, {
        filename: 'owner.jpg',
        contentType: 'image/jpeg',
      });
    const imageId = text(responseData(uploaded).id);
    const crossUpload = await http()
      .post(`/api/v1/properties/${id}/images`)
      .set('Authorization', `Bearer ${other.token}`)
      .attach('file', jpeg, {
        filename: 'other.jpg',
        contentType: 'image/jpeg',
      });
    const crossCover = await http()
      .patch(`/api/v1/properties/${id}/images/${imageId}/cover`)
      .set('Authorization', `Bearer ${other.token}`);
    const crossOrder = await http()
      .patch(`/api/v1/properties/${id}/images/order`)
      .set('Authorization', `Bearer ${other.token}`)
      .send({ imageIds: [imageId] });
    const crossDelete = await http()
      .delete(`/api/v1/properties/${id}/images/${imageId}`)
      .set('Authorization', `Bearer ${other.token}`);
    const bareCreate = await postProperty(bare.token, { city: label('Bare') });
    const bareProfile = await http()
      .patch('/api/v1/agents/me')
      .set('Authorization', `Bearer ${bare.token}`)
      .send({ companyName: 'Profil Yok' });
    await prisma.agentProfile.create({
      data: {
        userId: user.userId,
        slug: `phase4-user-${user.userId}`,
        companyName: 'User Profil',
        phone: '+905551110001',
        email: user.email,
        taxNumber: '2234567890',
        city: 'Konya',
        district: 'Selcuklu',
        address: 'Ofis adresi 2',
      },
    });
    const userCreate = await postProperty(user.token, { city: label('User') });
    const userImage = await http()
      .post(`/api/v1/properties/${id}/images`)
      .set('Authorization', `Bearer ${user.token}`)
      .attach('file', jpeg, {
        filename: 'user.jpg',
        contentType: 'image/jpeg',
      });
    const ownUpdate = await http()
      .patch(`/api/v1/properties/${id}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ title: 'Kendi ilani guncel' });
    const stored = await prisma.property.findUniqueOrThrow({ where: { id } });

    expect(uploaded.status).toBe(201);
    for (const denied of [crossUpload, crossCover, crossOrder, crossDelete]) {
      expect(denied.status).toBe(404);
      expect(responseData(denied).message).toBe('Property not found');
    }
    expect(bareCreate.status).toBe(403);
    expect(responseData(bareCreate).message).toBe('Agent profile not found');
    expect(bareProfile.status).toBe(403);
    expect(responseData(bareProfile).message).toBe('Agent profile not found');
    expect(userCreate.status).toBe(403);
    expect(responseData(userCreate).message).toBe('Forbidden');
    expect(userImage.status).toBe(403);
    expect(responseData(userImage).message).toBe('Forbidden');
    expect(ownUpdate.status).toBe(200);
    expect(stored.agentProfileId).toBe(owner.profileId);
    expect(stored.title).toBe('Kendi ilani guncel');
    expect(
      await prisma.propertyImage.count({
        where: { propertyId: id, deletedAt: null },
      }),
    ).toBe(1);
  });

  it('runs the owner listing lifecycle and keeps another agent out', async () => {
    const owner = await createAgent();
    const other = await createAgent();
    const city = label('Lifecycle');
    const created = await createDraft(owner.token, {
      city,
      title: 'Lifecycle ilan burada',
    });
    const otherCreated = await postProperty(other.token, {
      city,
      title: 'Baska emlakci ilani burada',
    });
    const id = text(responseData(created).id);
    const otherId = text(responseData(otherCreated).id);
    const stored = await prisma.property.findUniqueOrThrow({ where: { id } });
    const mine = await http()
      .get('/api/v1/properties/me')
      .query({ status: 'DRAFT' })
      .set('Authorization', `Bearer ${owner.token}`);
    const detail = await http()
      .get(`/api/v1/properties/me/${id}`)
      .set('Authorization', `Bearer ${owner.token}`);
    const foreignDetail = await http()
      .get(`/api/v1/properties/me/${id}`)
      .set('Authorization', `Bearer ${other.token}`);
    const updated = await http()
      .patch(`/api/v1/properties/${id}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ title: 'Lifecycle guncel baslik' });
    const crossStatus = await http()
      .patch(`/api/v1/properties/${id}/status`)
      .set('Authorization', `Bearer ${other.token}`)
      .send({ status: 'INACTIVE' });
    const first = await http()
      .post(`/api/v1/properties/${id}/images`)
      .set('Authorization', `Bearer ${owner.token}`)
      .attach('file', jpeg, { filename: 'one.jpg', contentType: 'image/jpeg' });
    const second = await http()
      .post(`/api/v1/properties/${id}/images`)
      .set('Authorization', `Bearer ${owner.token}`)
      .attach('file', jpeg, { filename: 'two.jpg', contentType: 'image/jpeg' });
    const firstId = text(responseData(first).id);
    const secondId = text(responseData(second).id);
    const duplicateOrder = await http()
      .patch(`/api/v1/properties/${id}/images/order`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ imageIds: [firstId, firstId] });
    const partialOrder = await http()
      .patch(`/api/v1/properties/${id}/images/order`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ imageIds: [firstId] });
    const ordered = await http()
      .patch(`/api/v1/properties/${id}/images/order`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ imageIds: [secondId, firstId] });
    const cover = await http()
      .patch(`/api/v1/properties/${id}/images/${secondId}/cover`)
      .set('Authorization', `Bearer ${owner.token}`);
    const covers = await prisma.propertyImage.findMany({
      where: { propertyId: id, deletedAt: null },
      orderBy: { sortOrder: 'asc' },
    });
    const published = await http()
      .post(`/api/v1/properties/${id}/publish`)
      .set('Authorization', `Bearer ${owner.token}`);
    const hidden = await http()
      .patch(`/api/v1/properties/${id}/status`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ status: 'INACTIVE' });
    const hiddenPublic = await http().get(`/api/v1/properties/${id}`);
    const hiddenList = await http().get('/api/v1/properties').query({ city });
    const shown = await http()
      .patch(`/api/v1/properties/${id}/status`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ status: 'ACTIVE' });
    const shownPublic = await http().get(`/api/v1/properties/${id}`);
    const shownList = await http().get('/api/v1/properties').query({ city });
    const removedImage = await http()
      .delete(`/api/v1/properties/${id}/images/${secondId}`)
      .set('Authorization', `Bearer ${owner.token}`);
    const deleted = await http()
      .delete(`/api/v1/properties/${id}`)
      .set('Authorization', `Bearer ${owner.token}`);
    const deletedRead = await http()
      .get(`/api/v1/properties/me/${id}`)
      .set('Authorization', `Bearer ${owner.token}`);
    const deletedStatus = await http()
      .patch(`/api/v1/properties/${id}/status`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ status: 'INACTIVE' });
    const deletedImage = await http()
      .post(`/api/v1/properties/${id}/images`)
      .set('Authorization', `Bearer ${owner.token}`)
      .attach('file', jpeg, {
        filename: 'late.jpg',
        contentType: 'image/jpeg',
      });
    const deletedPublic = await http().get(`/api/v1/properties/${id}`);
    const deletedList = await http()
      .get('/api/v1/properties/me')
      .set('Authorization', `Bearer ${owner.token}`);
    const kept = await postProperty(owner.token, {
      city,
      title: 'Askida okunacak ilan',
    });
    const keptId = text(responseData(kept).id);
    await prisma.agentProfile.update({
      where: { id: owner.profileId },
      data: { isActive: false },
    });
    const suspendedList = await http()
      .get('/api/v1/properties/me')
      .set('Authorization', `Bearer ${owner.token}`);
    const suspendedDetail = await http()
      .get(`/api/v1/properties/me/${keptId}`)
      .set('Authorization', `Bearer ${owner.token}`);
    const suspendedUpdate = await http()
      .patch(`/api/v1/properties/${keptId}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ title: 'Askida yazilamaz' });
    const images = await prisma.propertyImage.findMany({
      where: { propertyId: id },
      orderBy: { sortOrder: 'asc' },
      include: { file: true },
    });
    const row = await prisma.property.findUniqueOrThrow({ where: { id } });
    const publicBody = responseData(shownPublic);

    expect(stored.sellerType).toBe('AGENT');
    expect(stored.ownerUserId).toBeNull();
    expect(stored.agentProfileId).toBe(owner.profileId);
    expect(stored.status).toBe('DRAFT');
    expect(published.status).toBe(201);
    expect(idsOf(mine)).toEqual(expect.arrayContaining([id]));
    expect(idsOf(mine)).not.toContain(otherId);
    expect(detail.status).toBe(200);
    expect(responseData(detail).sellerType).toBe('AGENT');
    expect(foreignDetail.status).toBe(404);
    expect(updated.status).toBe(200);
    expect(responseData(updated).agentProfileId).toBe(owner.profileId);
    expect(crossStatus.status).toBe(404);
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect(responseData(first).isCover).toBe(true);
    expect(responseData(second).isCover).toBe(false);
    expect(duplicateOrder.status).toBe(400);
    expect(partialOrder.status).toBe(400);
    expect(ordered.status).toBe(200);
    expect(cover.status).toBe(200);
    expect(covers.map((image) => image.id)).toEqual([secondId, firstId]);
    expect(
      covers.filter((image) => image.isCover).map((image) => image.id),
    ).toEqual([secondId]);
    expect(hidden.status).toBe(200);
    expect(hiddenPublic.status).toBe(404);
    expect(idsOf(hiddenList)).not.toContain(id);
    expect(shown.status).toBe(200);
    expect(shownPublic.status).toBe(200);
    expect(idsOf(shownList)).toContain(id);
    expect(publicBody.sellerType).toBe('AGENT');
    expect(publicBody.sellerName).toBe('Phase4 Emlak');
    expect(nested(publicBody.agent).companyName).toBe('Phase4 Emlak');
    expect(removedImage.status).toBe(200);
    expect(images.filter((image) => image.deletedAt === null)).toEqual([
      expect.objectContaining({ id: firstId, isCover: true, sortOrder: 1 }),
    ]);
    expect(images.find((image) => image.id === secondId)?.deletedAt).toEqual(
      expect.any(Date),
    );
    expect(
      images.find((image) => image.id === secondId)?.file.deletedAt,
    ).toEqual(expect.any(Date));

    expect(deleted.status).toBe(200);
    expect(row.deletedAt).toEqual(expect.any(Date));
    expect(row.agentProfileId).toBe(owner.profileId);
    expect(deletedRead.status).toBe(404);
    expect(deletedStatus.status).toBe(404);
    expect(deletedImage.status).toBe(404);
    expect(deletedPublic.status).toBe(404);
    expect(idsOf(deletedList)).not.toContain(id);
    expect(suspendedList.status).toBe(200);
    expect(idsOf(suspendedList)).toContain(keptId);
    expect(suspendedDetail.status).toBe(200);
    expect(responseData(suspendedDetail).id).toBe(keptId);
    expect(suspendedUpdate.status).toBe(403);
    expect(responseData(suspendedUpdate).message).toBe(
      'Agent profile is inactive',
    );
  });

  it('stores land listings without room or floor values', async () => {
    const agent = await createAgent();
    const created = await postProperty(agent.token, {
      title: `${label('Arsa')} Konut Degil`,
      propertyType: 'LAND',
      rooms: 4,
      livingRooms: 2,
      floor: 2,
      totalFloors: 5,
      heatingType: 'COMBI',
      hasElevator: true,
    });
    const id = text(responseData(created).id);
    const stored = await prisma.property.findUniqueOrThrow({ where: { id } });

    expect(created.status).toBe(201);
    expect(stored.propertyType).toBe('LAND');
    expect(stored.rooms).toBe(0);
    expect(stored.livingRooms).toBe(0);
    expect(stored.floor).toBeNull();
    expect(stored.totalFloors).toBeNull();
    expect(stored.heatingType).toBeNull();
    expect(stored.hasElevator).toBe(false);
  });

  it('returns the live cover, otherwise the first live image, on the agent list', async () => {
    const owner = await createAgent();
    const created = await createDraft(owner.token, {
      title: 'Kapak secimi ilani',
    });
    const id = text(responseData(created).id);
    const listed = () =>
      http()
        .get('/api/v1/properties/me')
        .set('Authorization', `Bearer ${owner.token}`);
    const coverOf = async () => {
      const response = await listed();
      expect(response.status).toBe(200);
      return listItems(response).find((item) => item.id === id);
    };

    const bare = await coverOf();
    expect(bare?.coverImageUrl).toBeNull();
    expect(bare).not.toHaveProperty('images');

    const first = await http()
      .post(`/api/v1/properties/${id}/images`)
      .set('Authorization', `Bearer ${owner.token}`)
      .attach('file', jpeg, { filename: 'one.jpg', contentType: 'image/jpeg' });
    const second = await http()
      .post(`/api/v1/properties/${id}/images`)
      .set('Authorization', `Bearer ${owner.token}`)
      .attach('file', jpeg, {
        filename: 'two.jpg',
        contentType: 'image/jpeg',
      });
    const firstUrl = text(responseData(first).url);
    const secondUrl = text(responseData(second).url);

    expect(first.status).toBe(201);
    expect(responseData(first).isCover).toBe(true);
    expect(second.status).toBe(201);
    expect((await coverOf())?.coverImageUrl).toBe(ownedAgentFileUrl(firstUrl));

    await prisma.propertyImage.updateMany({
      where: { propertyId: id, deletedAt: null },
      data: { isCover: false },
    });
    expect((await coverOf())?.coverImageUrl).toBe(ownedAgentFileUrl(firstUrl));

    await prisma.propertyImage.update({
      where: { id: text(responseData(first).id) },
      data: { deletedAt: new Date(), isCover: true },
    });
    expect((await coverOf())?.coverImageUrl).toBe(ownedAgentFileUrl(secondUrl));

    await prisma.propertyImage.update({
      where: { id: text(responseData(second).id) },
      data: { deletedAt: new Date() },
    });
    expect((await coverOf())?.coverImageUrl).toBeNull();
  });

  it('lets the owner read a property image that the public file route hides', async () => {
    const owner = await createAgent();
    const other = await createAgent();
    const user = await createAccount();
    const created = await postProperty(owner.token, {
      title: 'Sahip dosya erisimi',
    });
    const id = text(responseData(created).id);
    const uploaded = await http()
      .post(`/api/v1/properties/${id}/images`)
      .set('Authorization', `Bearer ${owner.token}`)
      .attach('file', jpeg, {
        filename: 'cover.jpg',
        contentType: 'image/jpeg',
      });
    const publicUrl = text(responseData(uploaded).url);
    const fileId = publicUrl.split('/').pop();
    const ownedUrl = `/api/v1/properties/me/files/${fileId}`;
    const readOwned = () =>
      http().get(ownedUrl).set('Authorization', `Bearer ${owner.token}`);
    const readPublic = () => http().get(publicUrl);

    expect(uploaded.status).toBe(201);
    const activeOwned = await readOwned();
    const activePublic = await readPublic();
    expect(activeOwned.status).toBe(200);
    expect(activeOwned.headers['content-type']).toContain('image/jpeg');
    expect(activeOwned.headers['cache-control']).toBe('private, no-store');
    expect(activePublic.status).toBe(200);

    await prisma.agentProfile.update({
      where: { id: owner.profileId },
      data: { isActive: false },
    });
    expect((await readOwned()).status).toBe(200);
    expect((await readPublic()).status).toBe(404);
    await prisma.agentProfile.update({
      where: { id: owner.profileId },
      data: { isActive: true },
    });

    for (const status of ['INACTIVE', 'SOLD', 'RENTED'] as const) {
      if (status !== 'INACTIVE') {
        const restored = await http()
          .patch(`/api/v1/properties/${id}/status`)
          .set('Authorization', `Bearer ${owner.token}`)
          .send({ status: 'ACTIVE' });
        expect(restored.status).toBe(200);
      }
      const changed = await http()
        .patch(`/api/v1/properties/${id}/status`)
        .set('Authorization', `Bearer ${owner.token}`)
        .send({ status });
      expect(changed.status).toBe(200);
      expect((await readOwned()).status).toBe(200);
      expect((await readPublic()).status).toBe(404);
    }

    const stranger = await http()
      .get(ownedUrl)
      .set('Authorization', `Bearer ${other.token}`);
    const member = await http()
      .get(ownedUrl)
      .set('Authorization', `Bearer ${user.token}`);
    const anonymous = await http().get(ownedUrl);
    expect(stranger.status).toBe(404);
    expect(responseData(stranger).message).toBe('File not found');
    expect(member.status).toBe(403);
    expect(anonymous.status).toBe(401);

    const removedImage = await http()
      .delete(
        `/api/v1/properties/${id}/images/${text(responseData(uploaded).id)}`,
      )
      .set('Authorization', `Bearer ${owner.token}`);
    expect(removedImage.status).toBe(200);
    expect((await readOwned()).status).toBe(404);
    expect((await readPublic()).status).toBe(404);

    const second = await postProperty(owner.token, {
      title: 'Silinen ilan dosyasi',
    });
    const secondId = text(responseData(second).id);
    const secondUpload = await http()
      .post(`/api/v1/properties/${secondId}/images`)
      .set('Authorization', `Bearer ${owner.token}`)
      .attach('file', jpeg, {
        filename: 'gone.jpg',
        contentType: 'image/jpeg',
      });
    const secondFileId = text(responseData(secondUpload).url).split('/').pop();
    const removedProperty = await http()
      .delete(`/api/v1/properties/${secondId}`)
      .set('Authorization', `Bearer ${owner.token}`);
    const hidden = await http()
      .get(`/api/v1/properties/me/files/${secondFileId}`)
      .set('Authorization', `Bearer ${owner.token}`);
    expect(removedProperty.status).toBe(200);
    expect(hidden.status).toBe(404);
    expect(responseData(hidden).message).toBe('File not found');
  });

  it('summarizes and filters only the authenticated agent portfolio', async () => {
    const owner = await createAgent();
    const other = await createAgent();
    const admin = await createAccount(Role.ADMIN);
    const user = await createAccount();
    const liveTitle = label('Canli');
    const sold = await postProperty(owner.token, {
      title: label('Satilan'),
      price: 10,
    });
    const blocked = await postProperty(owner.token, {
      title: label('Engelli'),
      price: 20,
    });
    const rented = await postProperty(owner.token, {
      title: label('Kiralanan'),
      price: 30,
    });
    const live = await postProperty(owner.token, {
      title: liveTitle,
      price: 40,
    });
    const soldId = text(responseData(sold).id);
    const blockedId = text(responseData(blocked).id);
    const rentedId = text(responseData(rented).id);
    const liveId = text(responseData(live).id);
    const soldStatus = await http()
      .patch(`/api/v1/properties/${soldId}/status`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ status: 'SOLD' });
    const rentedStatus = await http()
      .patch(`/api/v1/properties/${rentedId}/status`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ status: 'RENTED' });
    const blockedStatus = await http()
      .patch(`/api/v1/admin/properties/${blockedId}/deactivate`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ reason: 'Yayin kurali ihlali' });
    const summary = await http()
      .get('/api/v1/properties/me/summary')
      .set('Authorization', `Bearer ${owner.token}`);
    const today = new Date().toISOString().slice(0, 10);
    const ranged = await http()
      .get('/api/v1/properties/me/summary')
      .query({ createdFrom: today, createdTo: today, bucket: 'day' })
      .set('Authorization', `Bearer ${owner.token}`);
    const otherSummary = await http()
      .get('/api/v1/properties/me/summary')
      .set('Authorization', `Bearer ${other.token}`);
    const userSummary = await http()
      .get('/api/v1/properties/me/summary')
      .set('Authorization', `Bearer ${user.token}`);
    const visible = await http()
      .get('/api/v1/properties/me')
      .query({ publiclyVisible: 'true' })
      .set('Authorization', `Bearer ${owner.token}`);
    const blockedList = await http()
      .get('/api/v1/properties/me')
      .query({ moderationStatus: 'BLOCKED' })
      .set('Authorization', `Bearer ${owner.token}`);
    const found = await http()
      .get('/api/v1/properties/me')
      .query({ search: liveTitle, sort: 'price_asc' })
      .set('Authorization', `Bearer ${owner.token}`);
    const ordered = await http()
      .get('/api/v1/properties/me')
      .query({ sort: 'price_asc', limit: 1, page: 2 })
      .set('Authorization', `Bearer ${owner.token}`);
    const foreign = await http()
      .get('/api/v1/properties/me')
      .query({ agentProfileId: other.profileId })
      .set('Authorization', `Bearer ${owner.token}`);
    const crossRead = await http()
      .get(`/api/v1/properties/me/${liveId}`)
      .set('Authorization', `Bearer ${other.token}`);
    const crossStatus = await http()
      .patch(`/api/v1/properties/${liveId}/status`)
      .set('Authorization', `Bearer ${other.token}`)
      .send({ status: 'INACTIVE' });
    const hideBlocked = await http()
      .patch(`/api/v1/properties/${blockedId}/status`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ status: 'INACTIVE' });
    const republish = await http()
      .patch(`/api/v1/properties/${blockedId}/status`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ status: 'ACTIVE' });
    const stillHidden = await http()
      .get('/api/v1/properties/me')
      .query({ publiclyVisible: 'true' })
      .set('Authorization', `Bearer ${owner.token}`);

    expect(soldStatus.status).toBe(200);
    expect(rentedStatus.status).toBe(200);
    expect(blockedStatus.status).toBe(200);
    expect(responseData(summary)).toMatchObject({
      total: 4,
      publiclyVisible: 1,
      inactive: 0,
      sold: 1,
      rented: 1,
      blocked: 1,
      created: null,
    });
    expect(responseData(ranged)).toMatchObject({
      total: 4,
      publiclyVisible: 1,
      blocked: 1,
    });
    expect(nested(responseData(ranged).created).total).toBe(4);
    expect(Array.isArray(nested(responseData(ranged).created).points)).toBe(
      true,
    );
    expect(responseData(otherSummary).total).toBe(0);
    expect(userSummary.status).toBe(403);
    expect(idsOf(visible)).toEqual([liveId]);
    expect(idsOf(blockedList)).toEqual([blockedId]);
    expect(responseData(blockedList).total).toBe(1);
    expect(text(listItems(blockedList)[0].moderationReason)).toBe(
      'Yayin kurali ihlali',
    );
    expect(idsOf(found)).toEqual([liveId]);
    expect(idsOf(ordered)).toEqual([blockedId]);
    expect(foreign.status).toBe(400);
    expect(crossRead.status).toBe(404);
    expect(crossStatus.status).toBe(404);
    expect(hideBlocked.status).toBe(200);
    expect(republish.status).toBe(200);
    expect(responseData(republish).status).toBe('ACTIVE');
    expect(responseData(republish).moderationStatus).toBe('BLOCKED');
    expect(idsOf(stillHidden)).toEqual([liveId]);
  });

  it('publishes a private draft only after a photo and keeps retries on the same row', async () => {
    const agent = await createAgent();
    const other = await createAgent();
    const user = await createAccount();
    const city = label('DraftGate');
    const requestId = crypto.randomUUID();
    const imageKey = crypto.randomUUID();
    const place = await ensurePlace({ city });
    const incomplete = await http()
      .post('/api/v1/properties')
      .set('Authorization', `Bearer ${agent.token}`)
      .send({ clientRequestId: requestId, listingType: 'SALE' });
    const again = await http()
      .post('/api/v1/properties')
      .set('Authorization', `Bearer ${agent.token}`)
      .send({
        clientRequestId: requestId,
        ...propertyBody(),
        ...place,
        title: 'Taslak ilan basligi',
      });
    const id = text(responseData(incomplete).id);
    const denied = await http()
      .post(`/api/v1/properties/${id}/publish`)
      .set('Authorization', `Bearer ${agent.token}`);
    const hidden = await http().get(`/api/v1/properties/${id}`);
    const foreign = await http()
      .get(`/api/v1/properties/me/${id}`)
      .set('Authorization', `Bearer ${other.token}`);
    const foreignImage = await http()
      .post(`/api/v1/properties/${id}/images`)
      .set('Authorization', `Bearer ${other.token}`)
      .attach('file', jpeg, { filename: 'x.jpg', contentType: 'image/jpeg' });
    const bypass = await http()
      .patch(`/api/v1/properties/${id}/status`)
      .set('Authorization', `Bearer ${agent.token}`)
      .send({ status: 'ACTIVE' });
    const image = await http()
      .post(`/api/v1/properties/${id}/images`)
      .set('Authorization', `Bearer ${agent.token}`)
      .field('clientImageId', imageKey)
      .attach('file', jpeg, {
        filename: 'cover.jpg',
        contentType: 'image/jpeg',
      });
    const replay = await http()
      .post(`/api/v1/properties/${id}/images`)
      .set('Authorization', `Bearer ${agent.token}`)
      .field('clientImageId', imageKey)
      .attach('file', jpeg, {
        filename: 'cover.jpg',
        contentType: 'image/jpeg',
      });
    const fileId = text(responseData(image).url).split('/').pop();
    const privateFile = await http().get(`/api/v1/files/${fileId}`);
    const storedImages = await prisma.propertyImage.count({
      where: { propertyId: id, deletedAt: null },
    });
    await confirm(agent.token, id);
    const published = await http()
      .post(`/api/v1/properties/${id}/publish`)
      .set('Authorization', `Bearer ${agent.token}`);
    const visible = await http().get(`/api/v1/properties/${id}`);
    const lastPhoto = await http()
      .delete(`/api/v1/properties/${id}/images/${text(responseData(image).id)}`)
      .set('Authorization', `Bearer ${agent.token}`);
    expect(incomplete.status).toBe(201);
    expect(responseData(incomplete).status).toBe('DRAFT');
    expect(again.status).toBe(201);
    expect(text(responseData(again).id)).toBe(id);
    expect(text(responseData(again).title)).toBe('Taslak ilan basligi');
    expect(
      await prisma.property.count({ where: { clientRequestId: requestId } }),
    ).toBe(1);
    expect(denied.status).toBe(400);
    expect(hidden.status).toBe(404);
    expect(foreign.status).toBe(404);
    expect(foreignImage.status).toBe(404);
    expect(bypass.status).toBe(409);
    expect(image.status).toBe(201);
    expect(responseData(image).isCover).toBe(true);
    expect(replay.status).toBe(201);
    expect(text(responseData(replay).id)).toBe(text(responseData(image).id));
    expect(storedImages).toBe(1);
    expect(privateFile.status).toBe(404);
    expect(published.status).toBe(201);
    expect(responseData(published).status).toBe('ACTIVE');
    expect(visible.status).toBe(200);
    expect(lastPhoto.status).toBe(409);
    const owned = await http()
      .post('/api/v1/user-properties')
      .set('Authorization', `Bearer ${user.token}`)
      .send({
        ...propertyBody(),
        ...place,
        title: 'Bireysel taslak ilani',
      });
    expect(owned.status).toBe(201);
    expect(responseData(owned).status).toBe('DRAFT');
    const userId = text(responseData(owned).id);
    expect(
      (
        await http()
          .get(`/api/v1/properties/me/${userId}`)
          .set('Authorization', `Bearer ${agent.token}`)
      ).status,
    ).toBe(404);
    expect((await http().get(`/api/v1/properties/${userId}`)).status).toBe(404);
    await prisma.propertyImage.deleteMany({
      where: { property: { ownerUserId: user.userId } },
    });
    await prisma.property.deleteMany({ where: { ownerUserId: user.userId } });
  });

  it('keeps a draft when one upload fails and does not publish without a photo', async () => {
    const agent = await createAgent();
    const place = await ensurePlace({ city: label('PartialPhoto') });
    const requestId = crypto.randomUUID();
    const goodKey = crypto.randomUUID();
    const created = await http()
      .post('/api/v1/properties')
      .set('Authorization', `Bearer ${agent.token}`)
      .send({
        clientRequestId: requestId,
        ...propertyBody(),
        ...place,
        title: 'Kismi fotograf ilani',
      });
    const id = text(responseData(created).id);
    await confirm(agent.token, id);
    const good = await http()
      .post(`/api/v1/properties/${id}/images`)
      .set('Authorization', `Bearer ${agent.token}`)
      .field('clientImageId', goodKey)
      .attach('file', jpeg, {
        filename: 'kept.jpg',
        contentType: 'image/jpeg',
      });
    const bad = await http()
      .post(`/api/v1/properties/${id}/images`)
      .set('Authorization', `Bearer ${agent.token}`)
      .field('clientImageId', crypto.randomUUID())
      .attach('file', Buffer.from('not-an-image'), {
        filename: 'broken.txt',
        contentType: 'text/plain',
      });
    const replay = await http()
      .post(`/api/v1/properties/${id}/images`)
      .set('Authorization', `Bearer ${agent.token}`)
      .field('clientImageId', goodKey)
      .attach('file', jpeg, {
        filename: 'kept.jpg',
        contentType: 'image/jpeg',
      });
    const imageId = text(responseData(good).id);
    const before = await prisma.property.findUniqueOrThrow({
      where: { id },
      select: { status: true },
    });
    const liveBefore = await prisma.propertyImage.count({
      where: { propertyId: id, deletedAt: null },
    });
    const [published, removed] = await Promise.all([
      http()
        .post(`/api/v1/properties/${id}/publish`)
        .set('Authorization', `Bearer ${agent.token}`),
      http()
        .delete(`/api/v1/properties/${id}/images/${imageId}`)
        .set('Authorization', `Bearer ${agent.token}`),
    ]);
    const after = await prisma.property.findUniqueOrThrow({
      where: { id },
      select: { status: true },
    });
    const liveAfter = await prisma.propertyImage.count({
      where: { propertyId: id, deletedAt: null },
    });
    expect(created.status).toBe(201);
    expect(good.status).toBe(201);
    expect(bad.status).toBe(415);
    expect(replay.status).toBe(201);
    expect(text(responseData(replay).id)).toBe(imageId);
    expect(before.status).toBe('DRAFT');
    expect(liveBefore).toBe(1);
    if (liveAfter === 0) expect(after.status).not.toBe('ACTIVE');
    if (after.status === 'ACTIVE') expect(liveAfter).toBeGreaterThan(0);
    expect([200, 201, 400, 409]).toContain(published.status);
    expect([200, 204, 409]).toContain(removed.status);
    expect(
      await prisma.property.count({ where: { clientRequestId: requestId } }),
    ).toBe(1);

    if (after.status !== 'ACTIVE') {
      const restored = await http()
        .post(`/api/v1/properties/${id}/images`)
        .set('Authorization', `Bearer ${agent.token}`)
        .field('clientImageId', crypto.randomUUID())
        .attach('file', jpeg, {
          filename: 'again.jpg',
          contentType: 'image/jpeg',
        });
      const firstPublish = await http()
        .post(`/api/v1/properties/${id}/publish`)
        .set('Authorization', `Bearer ${agent.token}`);
      expect(restored.status).toBe(201);
      expect(firstPublish.status).toBe(201);
    }

    const repeated = await http()
      .post(`/api/v1/properties/${id}/publish`)
      .set('Authorization', `Bearer ${agent.token}`);
    const parked = await http()
      .patch(`/api/v1/properties/${id}/status`)
      .set('Authorization', `Bearer ${agent.token}`)
      .send({ status: 'INACTIVE' });
    const currentImage = await prisma.propertyImage.findFirstOrThrow({
      where: { propertyId: id, deletedAt: null },
      select: { id: true },
    });
    const [reactivated, deleted] = await Promise.all([
      http()
        .patch(`/api/v1/properties/${id}/status`)
        .set('Authorization', `Bearer ${agent.token}`)
        .send({ status: 'ACTIVE' }),
      http()
        .delete(`/api/v1/properties/${id}/images/${currentImage.id}`)
        .set('Authorization', `Bearer ${agent.token}`),
    ]);
    const finalRow = await prisma.property.findUniqueOrThrow({
      where: { id },
      select: { status: true },
    });
    const finalImages = await prisma.propertyImage.count({
      where: { propertyId: id, deletedAt: null },
    });
    expect(repeated.status).toBe(201);
    expect(responseData(repeated).status).toBe('ACTIVE');
    expect(parked.status).toBe(200);
    expect([200, 400, 409]).toContain(reactivated.status);
    expect([200, 204, 409]).toContain(deleted.status);
    if (finalRow.status === 'ACTIVE') expect(finalImages).toBeGreaterThan(0);
  });
});

function responseData(response: Response) {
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

function listItems(response: Response) {
  const value = responseData(response).items;

  if (!Array.isArray(value)) {
    return [];
  }

  return value.map((item) => nested(item));
}

function idsOf(response: Response) {
  return listItems(response).map((item) => text(item.id));
}

function text(value: unknown) {
  return typeof value === 'string' ? value : '';
}

function ownedAgentFileUrl(publicUrl: string) {
  return `/api/v1/properties/me/files/${publicUrl.split('/').pop()}`;
}
