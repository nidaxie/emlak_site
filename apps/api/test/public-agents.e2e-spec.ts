import { INestApplication } from '@nestjs/common';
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
const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const pdf = Buffer.from('%PDF-1.4\n');

describe('Public agents (e2e)', () => {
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

  afterAll(async () => {
    if (prisma) await removePhaseUsers();
    await app?.close();
  });

  async function removePhaseUsers() {
    await prisma.user.deleteMany({
      where: { email: { startsWith: 'phase423-' } },
    });
  }

  function nextEmail() {
    sequence += 1;
    return `phase423-${Date.now()}-${sequence}@example.com`;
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

    return { email, token: text(body.accessToken), userId: text(user.id) };
  }

  async function createAgent(companyName = 'Faz423 Emlak', city = 'Konya') {
    const account = await createAccount(Role.AGENT);
    const profile = await prisma.agentProfile.create({
      data: {
        userId: account.userId,
        slug: `faz423-${account.userId}`,
        companyName,
        phone: '+905551110000',
        email: `office-${account.userId}@example.com`,
        taxNumber: '1234567890',
        city,
        district: 'Selcuklu',
        address: 'Ofis adresi 1',
        description: 'Detayli firma aciklamasi yeterince uzun bir metin.',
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
      hasBalcony: true,
      ...extra,
      ...(extra.propertyType === 'LAND' ? TEST_PARCEL_ADDRESS : {}),
    };
  }

  async function ensurePlace(cityName: string) {
    const city = await prisma.city.upsert({
      where: { name: cityName },
      update: { sourceId: TEST_CATALOG_SOURCE_ID },
      create: { name: cityName, sourceId: TEST_CATALOG_SOURCE_ID },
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
      where: {
        districtId_name: { districtId: district.id, name: 'Yazir' },
      },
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

  async function publishProperty(
    token: string,
    cityName: string,
    extra: Record<string, unknown> = {},
  ) {
    const place = await ensurePlace(cityName);
    const created = await http()
      .post('/api/v1/properties')
      .set('Authorization', `Bearer ${token}`)
      .send({ ...propertyBody(extra), ...place });
    expect(created.status).toBe(201);
    const id = text(responseData(created).id);
    const image = await http()
      .post(`/api/v1/properties/${id}/images`)
      .set('Authorization', `Bearer ${token}`)
      .attach('file', jpeg, {
        filename: 'cover.jpg',
        contentType: 'image/jpeg',
      });
    expect(image.status).toBe(201);
    await confirmTestLocation(
      app.getHttpServer(),
      prisma,
      '/api/v1/properties',
      id,
      token,
      {
        point: { latitude: 37.87, longitude: 32.49 },
      },
    );
    const published = await http()
      .post(`/api/v1/properties/${id}/publish`)
      .set('Authorization', `Bearer ${token}`);
    expect(published.status).toBe(201);

    return id;
  }

  it('lists only publicly visible firms and keeps private fields out', async () => {
    const token = label('Liste');
    const visible = await createAgent(`${token} Alfa`, 'konya');
    const quiet = await createAgent(`${token} Sessiz`, 'konya');
    const suspended = await createAgent(`${token} Askida`, 'konya');
    const inactiveUser = await createAgent(`${token} Pasif`, 'konya');
    const otherCity = await createAgent(`${token} Ankara`, 'Ankara');
    await prisma.agentProfile.update({
      where: { id: suspended.profileId },
      data: { isActive: false },
    });
    await prisma.user.update({
      where: { id: inactiveUser.userId },
      data: { isActive: false },
    });
    await prisma.city.upsert({
      where: { name: 'Konya' },
      update: { sourceId: TEST_CATALOG_SOURCE_ID },
      create: { name: 'Konya', sourceId: TEST_CATALOG_SOURCE_ID },
    });
    const city = await prisma.city.findFirstOrThrow({
      where: { name: { equals: 'Konya', mode: 'insensitive' } },
    });
    await prisma.district.upsert({
      where: { cityId_name: { cityId: city.id, name: 'Selcuklu' } },
      update: { sourceId: TEST_CATALOG_SOURCE_ID },
      create: {
        cityId: city.id,
        name: 'Selcuklu',
        sourceId: TEST_CATALOG_SOURCE_ID,
      },
    });

    const anonymous = await http()
      .get('/api/v1/agents')
      .query({ search: token });
    const byCity = await http()
      .get('/api/v1/agents')
      .query({ search: token, city: 'Konya' });
    const byDistrict = await http().get('/api/v1/agents').query({
      search: token,
      city: 'konya',
      district: 'selcuklu',
    });
    const wrongDistrict = await http().get('/api/v1/agents').query({
      search: token,
      city: 'Konya',
      district: 'BuIlceYok423',
    });
    const districtOnly = await http()
      .get('/api/v1/agents')
      .query({ district: 'Selcuklu' });
    const badLimit = await http().get('/api/v1/agents').query({ limit: 101 });
    const names = listItems(anonymous).map((item) => text(item.companyName));
    const card = listItems(anonymous)[0] ?? {};

    expect(anonymous.status).toBe(200);
    expect(names).toEqual(
      expect.arrayContaining([
        `${token} Alfa`,
        `${token} Sessiz`,
        `${token} Ankara`,
      ]),
    );
    expect(names).not.toContain(`${token} Askida`);
    expect(names).not.toContain(`${token} Pasif`);
    expect(idsOf(byCity)).toEqual(
      expect.arrayContaining([visible.profileId, quiet.profileId]),
    );
    expect(idsOf(byCity)).not.toContain(otherCity.profileId);
    expect(idsOf(byDistrict)).toContain(visible.profileId);
    expect(wrongDistrict.status).toBe(200);
    expect(listItems(wrongDistrict)).toHaveLength(0);
    expect(numberOf(responseData(wrongDistrict).total)).toBe(0);
    expect(districtOnly.status).toBe(400);
    expect(badLimit.status).toBe(400);
    expect(card.taxNumber).toBeUndefined();
    expect(card.phone).toBeUndefined();
    expect(card.email).toBeUndefined();
    expect(card.address).toBeUndefined();
    expect(card.statistics).toBeUndefined();
    expect(card.published).toBeUndefined();
    expect(card.logoFileId).toBeUndefined();
    expect(card.coverFileId).toBeUndefined();
    expect(JSON.stringify(card)).not.toContain('storageKey');
    expect(text(card.summary)).toContain('Detayli firma');
  });

  it('sorts and paginates the public firm list deterministically', async () => {
    const token = label('Sira');
    const older = await createAgent(`Aaa ${token}`);
    const newer = await createAgent(`Zzz ${token}`);
    const busy = await createAgent(`Mmm ${token}`);
    await prisma.agentProfile.update({
      where: { id: older.profileId },
      data: { createdAt: new Date('2020-01-01T00:00:00.000Z') },
    });
    await prisma.agentProfile.update({
      where: { id: newer.profileId },
      data: { createdAt: new Date('2024-01-01T00:00:00.000Z') },
    });
    const city = label('SiraSehir');
    await publishProperty(busy.token, city, { title: `${token} bir` });
    await publishProperty(busy.token, city, { title: `${token} iki` });

    const newest = await http()
      .get('/api/v1/agents')
      .query({ search: token, sort: 'newest', limit: 10 });
    const byName = await http()
      .get('/api/v1/agents')
      .query({ search: token, sort: 'name_asc', limit: 10 });
    const byListings = await http()
      .get('/api/v1/agents')
      .query({ search: token, sort: 'listings', limit: 10 });
    const first = await http()
      .get('/api/v1/agents')
      .query({ search: token, sort: 'name_asc', page: 1, limit: 2 });
    const second = await http()
      .get('/api/v1/agents')
      .query({ search: token, sort: 'name_asc', page: 2, limit: 2 });

    expect(idsOf(newest)[0]).toBe(busy.profileId);
    expect(idsOf(byName)).toEqual([
      older.profileId,
      busy.profileId,
      newer.profileId,
    ]);
    expect(idsOf(byListings)[0]).toBe(busy.profileId);
    expect(numberOf(responseData(first).total)).toBe(3);
    expect(numberOf(responseData(second).total)).toBe(3);
    expect(idsOf(first).some((id) => idsOf(second).includes(id))).toBe(false);
    expect([...idsOf(first), ...idsOf(second)]).toEqual([
      older.profileId,
      busy.profileId,
      newer.profileId,
    ]);
  });

  it('manages a cover independently of the logo and hides it when the firm is suspended', async () => {
    const owner = await createAgent(label('Kapak'));
    const other = await createAgent(label('Baska'));
    const user = await createAccount();
    const admin = await createAccount(Role.ADMIN);
    const logo = await http()
      .post('/api/v1/agents/me/logo')
      .set('Authorization', `Bearer ${owner.token}`)
      .attach('file', png, { filename: 'logo.png', contentType: 'image/png' });
    const cover = await http()
      .post('/api/v1/agents/me/cover')
      .set('Authorization', `Bearer ${owner.token}`)
      .attach('file', jpeg, {
        filename: 'cover.jpg',
        contentType: 'image/jpeg',
      });
    const rejected = await http()
      .post('/api/v1/agents/me/cover')
      .set('Authorization', `Bearer ${owner.token}`)
      .attach('file', pdf, {
        filename: 'cover.pdf',
        contentType: 'application/pdf',
      });
    const oversized = await http()
      .post('/api/v1/agents/me/cover')
      .set('Authorization', `Bearer ${owner.token}`)
      .attach('file', Buffer.concat([jpeg, Buffer.alloc(5 * 1024 * 1024)]), {
        filename: 'big.jpg',
        contentType: 'image/jpeg',
      });
    const userAttempt = await http()
      .post('/api/v1/agents/me/cover')
      .set('Authorization', `Bearer ${user.token}`)
      .attach('file', jpeg, {
        filename: 'cover.jpg',
        contentType: 'image/jpeg',
      });
    const otherAttempt = await http()
      .post('/api/v1/agents/me/cover')
      .set('Authorization', `Bearer ${other.token}`)
      .attach('file', jpeg, {
        filename: 'cover.jpg',
        contentType: 'image/jpeg',
      });
    const logoUrl = text(responseData(logo).logoUrl);
    const coverUrl = text(responseData(cover).coverUrl);
    const coverId = coverUrl.split('/').pop() ?? '';
    const logoId = logoUrl.split('/').pop() ?? '';
    const stored = await prisma.agentProfile.findUniqueOrThrow({
      where: { id: owner.profileId },
      select: { logoFileId: true, coverFileId: true },
    });
    const otherStored = await prisma.agentProfile.findUniqueOrThrow({
      where: { id: other.profileId },
      select: { coverFileId: true },
    });
    const publicCover = await http().get(coverUrl);
    const privateCover = await http()
      .get(`/api/v1/agents/me/files/${coverId}`)
      .set('Authorization', `Bearer ${owner.token}`);
    const removed = await http()
      .delete('/api/v1/agents/me/cover')
      .set('Authorization', `Bearer ${owner.token}`);
    const afterDelete = await prisma.agentProfile.findUniqueOrThrow({
      where: { id: owner.profileId },
      select: { logoFileId: true, coverFileId: true },
    });
    const logoAfterDelete = await http().get(logoUrl);
    const replaced = await http()
      .post('/api/v1/agents/me/cover')
      .set('Authorization', `Bearer ${owner.token}`)
      .attach('file', jpeg, {
        filename: 'next.jpg',
        contentType: 'image/jpeg',
      });
    const replacedPublic = await http().get(
      text(responseData(replaced).coverUrl),
    );
    await http()
      .patch(`/api/v1/admin/agents/${owner.profileId}/status`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ isActive: false, reason: 'Kapak askisi' });
    const hidden = await http().get(text(responseData(replaced).coverUrl));
    const hiddenLogo = await http().get(logoUrl);
    const stillPrivate = await http()
      .get(
        `/api/v1/agents/me/files/${text(responseData(replaced).coverUrl).split('/').pop()}`,
      )
      .set('Authorization', `Bearer ${owner.token}`);

    expect(logo.status).toBe(201);
    expect(cover.status).toBe(201);
    expect(rejected.status).toBe(415);
    expect(oversized.status).toBe(413);
    expect(userAttempt.status).toBe(403);
    expect(stored.coverFileId).toBe(coverId);
    expect(stored.logoFileId).toBe(logoId);
    expect(stored.coverFileId).not.toBe(stored.logoFileId);
    expect(otherStored.coverFileId).not.toBe(coverId);
    expect(otherAttempt.status).toBe(201);
    expect(publicCover.status).toBe(200);
    expect(privateCover.status).toBe(200);
    expect(removed.status).toBe(200);
    expect(responseData(removed).coverUrl).toBeNull();
    expect(afterDelete.coverFileId).toBeNull();
    expect(afterDelete.logoFileId).toBe(logoId);
    expect((await http().get(coverUrl)).status).toBe(404);
    expect(logoAfterDelete.status).toBe(200);
    expect(replacedPublic.status).toBe(200);
    expect(hidden.status).toBe(404);
    expect(hiddenLogo.status).toBe(404);
    expect(stillPrivate.status).toBe(200);
  });

  it('calculates public statistics from current visible outcomes', async () => {
    const agent = await createAgent(label('Sayac'));
    const city = label('SayacSehir');
    const publishedId = await publishProperty(agent.token, city, {
      title: 'Yayinda daire',
    });
    const soldId = await publishProperty(agent.token, city, {
      title: 'Satilan',
    });
    const rentedId = await publishProperty(agent.token, city, {
      title: 'Kiralanan',
      listingType: 'RENT',
    });
    const inactiveId = await publishProperty(agent.token, city, {
      title: 'Pasif ilan',
    });
    const blockedId = await publishProperty(agent.token, city, {
      title: 'Engelli ilan',
    });
    const blockedSoldId = await publishProperty(agent.token, city, {
      title: 'Engelli satildi',
    });
    const deletedId = await publishProperty(agent.token, city, {
      title: 'Silinen ilan',
    });
    const draft = await http()
      .post('/api/v1/properties')
      .set('Authorization', `Bearer ${agent.token}`)
      .send({ ...(await ensurePlace(city)), title: 'Taslak ilan' });
    const admin = await createAccount(Role.ADMIN);
    const auth = { Authorization: `Bearer ${agent.token}` };
    expect(
      (
        await http()
          .patch(`/api/v1/properties/${soldId}/status`)
          .set(auth)
          .send({ status: 'SOLD' })
      ).status,
    ).toBe(200);
    expect(
      (
        await http()
          .patch(`/api/v1/properties/${rentedId}/status`)
          .set(auth)
          .send({ status: 'RENTED' })
      ).status,
    ).toBe(200);
    expect(
      (
        await http()
          .patch(`/api/v1/properties/${inactiveId}/status`)
          .set(auth)
          .send({ status: 'INACTIVE' })
      ).status,
    ).toBe(200);
    expect(
      (
        await http()
          .patch(`/api/v1/admin/properties/${blockedId}/moderation`)
          .set('Authorization', `Bearer ${admin.token}`)
          .send({ moderationStatus: 'BLOCKED', reason: 'Engelli ilan' })
      ).status,
    ).toBe(200);
    expect(
      (
        await http()
          .patch(`/api/v1/properties/${blockedSoldId}/status`)
          .set(auth)
          .send({ status: 'SOLD' })
      ).status,
    ).toBe(200);
    expect(
      (
        await http()
          .patch(`/api/v1/admin/properties/${blockedSoldId}/moderation`)
          .set('Authorization', `Bearer ${admin.token}`)
          .send({ moderationStatus: 'BLOCKED', reason: 'Engelli satis' })
      ).status,
    ).toBe(200);
    expect(
      (await http().delete(`/api/v1/properties/${deletedId}`).set(auth)).status,
    ).toBe(200);
    expect(draft.status).toBe(201);

    const detail = await http().get(`/api/v1/agents/${agent.slug}`);
    const statistics = nested(responseData(detail).statistics);
    const portfolio = await http()
      .get('/api/v1/properties/me/summary')
      .set(auth);

    expect(detail.status).toBe(200);
    expect(statistics).toEqual({
      published: 1,
      sold: 1,
      rented: 1,
      portfolio: 3,
    });
    expect(responseData(detail).taxNumber).toBeUndefined();
    expect(responseData(detail).showWhatsapp).toBe(false);
    expect(text(responseData(detail).address)).toBe('Ofis adresi 1');
    expect(numberOf(responseData(portfolio).total)).toBeGreaterThan(
      numberOf(statistics.portfolio),
    );
    expect(numberOf(responseData(portfolio).sold)).toBe(2);

    expect(
      (
        await http()
          .patch(`/api/v1/properties/${soldId}/status`)
          .set(auth)
          .send({ status: 'ACTIVE' })
      ).status,
    ).toBe(200);
    const again = nested(
      responseData(await http().get(`/api/v1/agents/${agent.slug}`)).statistics,
    );
    expect(again).toEqual({
      published: 2,
      sold: 0,
      rented: 1,
      portfolio: 3,
    });
    expect(publishedId).toBeTruthy();
  });

  it('keeps at most four owned public showcase listings', async () => {
    const agent = await createAgent(label('Vitrin'));
    const other = await createAgent(label('VitrinBaska'));
    const city = label('VitrinSehir');
    const ids: string[] = [];
    for (let index = 0; index < 5; index += 1) {
      ids.push(
        await publishProperty(agent.token, city, { title: `Vitrin ${index}` }),
      );
    }
    const foreign = await publishProperty(other.token, city, {
      title: 'Baska firma',
    });
    const draft = await http()
      .post('/api/v1/properties')
      .set('Authorization', `Bearer ${agent.token}`)
      .send({ ...(await ensurePlace(city)), title: 'Taslak vitrin' });
    const draftId = text(responseData(draft).id);
    const auth = { Authorization: `Bearer ${agent.token}` };
    const selected = await http()
      .put('/api/v1/agents/me/showcase')
      .set(auth)
      .send({ propertyIds: ids.slice(0, 4) });
    const fifth = await http()
      .put('/api/v1/agents/me/showcase')
      .set(auth)
      .send({ propertyIds: ids });
    const duplicate = await http()
      .put('/api/v1/agents/me/showcase')
      .set(auth)
      .send({ propertyIds: [ids[0], ids[0]] });
    const foreignAttempt = await http()
      .put('/api/v1/agents/me/showcase')
      .set(auth)
      .send({ propertyIds: [foreign] });
    const draftAttempt = await http()
      .put('/api/v1/agents/me/showcase')
      .set(auth)
      .send({ propertyIds: [draftId] });
    const user = await createAccount();
    const userAttempt = await http()
      .put('/api/v1/agents/me/showcase')
      .set('Authorization', `Bearer ${user.token}`)
      .send({ propertyIds: [] });
    const reordered = await http()
      .put('/api/v1/agents/me/showcase')
      .set(auth)
      .send({ propertyIds: [ids[2], ids[0], ids[3]] });
    const [firstRace, secondRace] = await Promise.all([
      http()
        .put('/api/v1/agents/me/showcase')
        .set(auth)
        .send({ propertyIds: ids.slice(0, 4) }),
      http()
        .put('/api/v1/agents/me/showcase')
        .set(auth)
        .send({ propertyIds: ids.slice(1, 5) }),
    ]);
    const stored = await prisma.agentShowcaseProperty.findMany({
      where: { agentProfileId: agent.profileId },
    });
    await http()
      .put('/api/v1/agents/me/showcase')
      .set(auth)
      .send({ propertyIds: [ids[0], ids[1]] });
    await http()
      .patch(`/api/v1/properties/${ids[0]}/status`)
      .set(auth)
      .send({ status: 'INACTIVE' });
    const publicShowcase = await http().get(
      `/api/v1/agents/${agent.slug}/showcase`,
    );
    const owned = await http().get('/api/v1/agents/me/showcase').set(auth);
    const hidden = listItems(owned).find((item) => item.propertyId === ids[0]);
    await http().delete(`/api/v1/properties/${ids[1]}`).set(auth);
    const afterDelete = await http().get(
      `/api/v1/agents/${agent.slug}/showcase`,
    );

    expect(selected.status).toBe(200);
    expect(fifth.status).toBe(400);
    expect(duplicate.status).toBe(400);
    expect(foreignAttempt.status).toBe(404);
    expect(draftAttempt.status).toBe(404);
    expect(userAttempt.status).toBe(403);
    expect(reordered.status).toBe(200);
    expect(listItems(reordered).map((item) => item.propertyId)).toEqual([
      ids[2],
      ids[0],
      ids[3],
    ]);
    expect(firstRace.status).toBe(200);
    expect(secondRace.status).toBe(200);
    expect(stored.length).toBeLessThanOrEqual(4);
    expect(idsOf(publicShowcase)).not.toContain(ids[0]);
    expect(hidden?.publiclyVisible).toBe(false);
    expect(idsOf(afterDelete)).not.toContain(ids[1]);
    expect(
      listItems(publicShowcase).every(
        (item) => item.sellerName !== 'Baska firma',
      ),
    ).toBe(true);
  });

  it('filters one firm portfolio without private listings', async () => {
    const agent = await createAgent(label('Portfoy'));
    const other = await createAgent(label('PortfoyBaska'));
    const city = label('PortfoySehir');
    const match = await publishProperty(agent.token, city, {
      title: 'Bahceli villa',
      listingType: 'SALE',
      propertyType: 'VILLA',
      price: 5000000,
    });
    await publishProperty(agent.token, city, {
      title: 'Kucuk daire',
      listingType: 'RENT',
      propertyType: 'APARTMENT',
      price: 25000,
    });
    const hidden = await publishProperty(agent.token, city, {
      title: 'Bahceli gizli',
    });
    await http()
      .patch(`/api/v1/properties/${hidden}/status`)
      .set('Authorization', `Bearer ${agent.token}`)
      .send({ status: 'SOLD' });
    const foreign = await publishProperty(other.token, city, {
      title: 'Bahceli villa',
    });
    const visitor = await createAccount();
    await http()
      .post(`/api/v1/favorites/${match}`)
      .set('Authorization', `Bearer ${visitor.token}`);
    const found = await http()
      .get(`/api/v1/agents/${agent.slug}/properties`)
      .query({
        search: 'bahceli',
        listingType: 'SALE',
        propertyType: 'VILLA',
        minPrice: '1000000',
        maxPrice: '9000000',
        sort: 'newest',
      });
    const favorite = await http()
      .get(`/api/v1/agents/${agent.slug}/properties`)
      .set('Authorization', `Bearer ${visitor.token}`)
      .query({ search: 'bahceli' });
    const anonymous = await http()
      .get(`/api/v1/agents/${agent.slug}/properties`)
      .query({ search: 'bahceli' });

    expect(found.status).toBe(200);
    expect(idsOf(found)).toEqual([match]);
    expect(idsOf(found)).not.toContain(foreign);
    expect(idsOf(found)).not.toContain(hidden);
    expect(listItems(favorite)[0]?.isFavorite).toBe(true);
    expect(listItems(anonymous)[0]?.isFavorite).toBe(false);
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
  if (!Array.isArray(value)) return [];
  return value.map((item) => nested(item));
}

function idsOf(response: Response) {
  return listItems(response).map((item) => text(item.id));
}

function text(value: unknown) {
  return typeof value === 'string' ? value : '';
}

function numberOf(value: unknown) {
  return typeof value === 'number' ? value : Number(value);
}
