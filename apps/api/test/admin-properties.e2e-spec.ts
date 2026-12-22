import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'crypto';
import request, { type Response } from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { PrismaService } from '../src/database/prisma/prisma.service';
import { AuditService } from '../src/modules/audit/audit.service';
import { Role } from '../src/generated/prisma/enums';
import { TEST_CATALOG_SOURCE_ID } from './catalog-fixture';
import {
  confirmTestLocation,
  TEST_STRUCTURED_ADDRESS,
} from './strict-location';

const password = 'password123';
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

describe('Admin properties (e2e)', () => {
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
  });

  afterAll(async () => {
    if (prisma) {
      const users = await prisma.user.findMany({
        where: { email: { startsWith: 'faz351-' } },
        select: { id: true },
      });
      const ids = users.map((user) => user.id);

      if (ids.length > 0) {
        await prisma.property.deleteMany({
          where: {
            OR: [
              { ownerUserId: { in: ids } },
              { agentProfile: { userId: { in: ids } } },
            ],
          },
        });
        await prisma.user.deleteMany({ where: { id: { in: ids } } });
      }
    }

    await app?.close();
  });

  function http() {
    return request(app.getHttpServer());
  }

  function auth(token: string) {
    return { Authorization: `Bearer ${token}`, Origin: origin };
  }

  async function createAccount(role: Role = Role.USER) {
    sequence += 1;
    const email = `faz351-${Date.now()}-${sequence}@example.com`;
    const registered = await http()
      .post('/api/v1/auth/register')
      .send({
        email,
        password,
        firstName: sequence % 2 === 0 ? 'Ayse' : 'Mehmet',
        lastName: 'Yilmaz',
      });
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

    return {
      email,
      token: text(body.accessToken),
      userId: text(nested(body.user).id),
    };
  }

  async function createAgent() {
    const account = await createAccount(Role.AGENT);
    const profile = await prisma.agentProfile.create({
      data: {
        userId: account.userId,
        slug: `faz351-${account.userId}`,
        companyName: `Faz351 Emlak ${sequence}`,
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

  async function place(cityName: string) {
    const city = await prisma.city.upsert({
      where: { name: cityName },
      update: { sourceId: TEST_CATALOG_SOURCE_ID },
      create: { name: cityName, sourceId: TEST_CATALOG_SOURCE_ID },
    });
    const district = await prisma.district.upsert({
      where: { cityId_name: { cityId: city.id, name: 'Merkez' } },
      update: { sourceId: TEST_CATALOG_SOURCE_ID },
      create: {
        cityId: city.id,
        name: 'Merkez',
        sourceId: TEST_CATALOG_SOURCE_ID,
      },
    });
    const neighborhood = await prisma.neighborhood.upsert({
      where: {
        districtId_name: { districtId: district.id, name: 'Yeni' },
      },
      update: { sourceId: TEST_CATALOG_SOURCE_ID },
      create: {
        districtId: district.id,
        name: 'Yeni',
        sourceId: TEST_CATALOG_SOURCE_ID,
      },
    });

    return {
      cityId: city.id,
      districtId: district.id,
      neighborhoodId: neighborhood.id,
    };
  }

  function propertyBody(
    ids: { cityId: string; districtId: string; neighborhoodId: string },
    title: string,
  ) {
    return {
      title,
      description: 'Genis ve aydinlik bir daire. Okula yakin.',
      listingType: 'SALE',
      propertyType: 'APARTMENT',
      price: '2500000.50',
      grossAreaM2: '120.00',
      netAreaM2: '100.00',
      rooms: 3,
      livingRooms: 1,
      buildingAge: 4,
      floor: 2,
      totalFloors: 5,
      heatingType: 'COMBI',
      ...TEST_STRUCTURED_ADDRESS,
      ...ids,
    };
  }

  async function postIndividual(
    token: string,
    cityName: string,
    title: string,
  ) {
    const created = await http()
      .post('/api/v1/user-properties')
      .set(auth(token))
      .send(propertyBody(await place(cityName), title));
    expect(created.status).toBe(201);
    const id = text(responseData(created).id);
    const image = await http()
      .post(`/api/v1/user-properties/${id}/images`)
      .set(auth(token))
      .attach('file', png, { filename: 'cover.png', contentType: 'image/png' });
    expect(image.status).toBe(201);
    await confirmTestLocation(
      app.getHttpServer(),
      prisma,
      '/api/v1/user-properties',
      id,
      token,
      { point: { latitude: 37.87, longitude: 32.49 } },
    );
    const published = await http()
      .post(`/api/v1/user-properties/${id}/publish`)
      .set(auth(token));
    expect(published.status).toBe(201);

    return id;
  }

  async function postAgent(token: string, cityName: string, title: string) {
    const created = await http()
      .post('/api/v1/properties')
      .set(auth(token))
      .send(propertyBody(await place(cityName), title));
    expect(created.status).toBe(201);
    const id = text(responseData(created).id);
    const image = await http()
      .post(`/api/v1/properties/${id}/images`)
      .set(auth(token))
      .attach('file', png, { filename: 'cover.png', contentType: 'image/png' });
    expect(image.status).toBe(201);
    await confirmTestLocation(
      app.getHttpServer(),
      prisma,
      '/api/v1/properties',
      id,
      token,
      { point: { latitude: 37.87, longitude: 32.49 } },
    );
    const published = await http()
      .post(`/api/v1/properties/${id}/publish`)
      .set(auth(token));
    expect(published.status).toBe(201);

    return id;
  }

  it('rejects anonymous, user, and agent access to admin property routes', async () => {
    const user = await createAccount();
    const agent = await createAgent();
    const id = randomUUID();

    expect((await http().get('/api/v1/admin/properties')).status).toBe(401);
    expect((await http().get('/api/v1/admin/properties/summary')).status).toBe(
      401,
    );
    expect((await http().get(`/api/v1/admin/properties/${id}`)).status).toBe(
      401,
    );
    expect(
      (
        await http()
          .patch(`/api/v1/admin/properties/${id}/moderation`)
          .send({ moderationStatus: 'BLOCKED', reason: 'Yayin engeli' })
      ).status,
    ).toBe(401);
    expect(
      (await http().get(`/api/v1/admin/properties/${id}/files/${randomUUID()}`))
        .status,
    ).toBe(401);
    expect(
      (
        await http()
          .delete(`/api/v1/admin/properties/${id}`)
          .send({ reason: 'Silme gerekcesi' })
      ).status,
    ).toBe(401);

    for (const token of [user.token, agent.token]) {
      expect(
        (await http().get('/api/v1/admin/properties').set(auth(token))).status,
      ).toBe(403);
      expect(
        (
          await http()
            .patch(`/api/v1/admin/properties/${id}/moderation`)
            .set(auth(token))
            .send({ moderationStatus: 'BLOCKED', reason: 'Yayin engeli' })
        ).status,
      ).toBe(403);
    }
  });

  it('blocks an active individual listing without changing its status', async () => {
    const admin = await createAccount(Role.ADMIN);
    const owner = await createAccount();
    const fan = await createAccount();
    const city = `Faz351-${randomUUID()}`;
    const title = `Faz351 daire ${randomUUID()}`;
    const id = await postIndividual(owner.token, city, title);
    const uploaded = await http()
      .post(`/api/v1/user-properties/${id}/images`)
      .set(auth(owner.token))
      .attach('file', png, { filename: 'cover.png', contentType: 'image/png' });
    expect(uploaded.status).toBe(201);
    const image = await prisma.propertyImage.findFirstOrThrow({
      where: { propertyId: id, deletedAt: null },
      select: { fileId: true },
    });
    const fileId = image.fileId;
    const favorite = await http()
      .post(`/api/v1/favorites/${id}`)
      .set(auth(fan.token));
    expect(favorite.status).toBe(200);

    const blocked = await http()
      .patch(`/api/v1/admin/properties/${id}/moderation`)
      .set(auth(admin.token))
      .send({
        moderationStatus: 'BLOCKED',
        reason: '  Ilan icerigi kurallara uygun degil  ',
      });
    const stored = await prisma.property.findUniqueOrThrow({ where: { id } });
    const audits = await prisma.auditLog.findMany({
      where: { entityId: id, action: 'PROPERTY_MODERATION_BLOCKED' },
    });
    const publicDetail = await http().get(`/api/v1/properties/${id}`);
    const publicList = await http().get('/api/v1/properties').query({ city });
    const publicFile = await http().get(`/api/v1/files/${fileId}`);
    const adminFile = await http()
      .get(`/api/v1/admin/properties/${id}/files/${fileId}`)
      .set(auth(admin.token));
    const ownerFile = await http()
      .get(`/api/v1/user-properties/me/files/${fileId}`)
      .set(auth(owner.token));
    const hiddenFavorite = await http()
      .get('/api/v1/favorites')
      .set(auth(fan.token));
    const favoriteRow = await prisma.favorite.findUnique({
      where: { userId_propertyId: { userId: fan.userId, propertyId: id } },
    });
    const removedFavorite = await http()
      .delete(`/api/v1/favorites/${id}`)
      .set(auth(fan.token));

    expect(blocked.status).toBe(200);
    expect(responseData(blocked)).toMatchObject({
      id,
      status: 'ACTIVE',
      moderationStatus: 'BLOCKED',
      publiclyVisible: false,
    });
    expect(stored.status).toBe('ACTIVE');
    expect(stored.moderationStatus).toBe('BLOCKED');
    expect(stored.moderationReason).toBe('Ilan icerigi kurallara uygun degil');
    expect(stored.moderatedById).toBe(admin.userId);
    expect(audits).toHaveLength(1);
    expect(nested(audits[0]?.metadata).reason).toBe(
      'Ilan icerigi kurallara uygun degil',
    );
    expect(publicDetail.status).toBe(404);
    expect(idsOf(publicList)).not.toContain(id);
    expect(publicFile.status).toBe(404);
    expect(adminFile.status).toBe(200);
    expect(adminFile.headers['cache-control']).toBe('private, no-store');
    expect(adminFile.headers['x-content-type-options']).toBe('nosniff');
    expect(adminFile.headers['content-type']).toContain('image/png');
    expect(ownerFile.status).toBe(200);
    expect(idsOf(hiddenFavorite)).not.toContain(id);
    expect(favoriteRow).not.toBeNull();
    expect(removedFavorite.status).toBe(200);

    const paused = await http()
      .patch(`/api/v1/user-properties/${id}/status`)
      .set(auth(owner.token))
      .send({ status: 'INACTIVE' });
    const reactivated = await http()
      .patch(`/api/v1/user-properties/${id}/status`)
      .set(auth(owner.token))
      .send({ status: 'ACTIVE' });
    const edited = await http()
      .patch(`/api/v1/user-properties/${id}`)
      .set(auth(owner.token))
      .send({ title: 'Yeni sahip basligi' });
    const injected = await http()
      .patch(`/api/v1/user-properties/${id}`)
      .set(auth(owner.token))
      .send({
        title: 'Yeni sahip basligi',
        moderationStatus: 'ALLOWED',
      });
    const afterOwner = await prisma.property.findUniqueOrThrow({
      where: { id },
    });

    expect(paused.status).toBe(200);
    expect(reactivated.status).toBe(200);
    expect(edited.status).toBe(200);
    expect(injected.status).toBe(400);
    expect(afterOwner.status).toBe('ACTIVE');
    expect(afterOwner.moderationStatus).toBe('BLOCKED');
    expect(afterOwner.title).toBe('Yeni sahip basligi');
    expect((await http().get(`/api/v1/properties/${id}`)).status).toBe(404);
  });

  it('does not publish a listing when the block is removed but another rule still fails', async () => {
    const admin = await createAccount(Role.ADMIN);
    const owner = await createAccount();
    const city = `Faz351-${randomUUID()}`;
    const id = await postIndividual(owner.token, city, `Pasif ${randomUUID()}`);
    await http()
      .patch(`/api/v1/user-properties/${id}/status`)
      .set(auth(owner.token))
      .send({ status: 'INACTIVE' });
    await http()
      .patch(`/api/v1/admin/properties/${id}/moderation`)
      .set(auth(admin.token))
      .send({ moderationStatus: 'BLOCKED', reason: 'Inceleme bekleniyor' });
    const before = await prisma.auditLog.count({
      where: { entityId: id, action: 'PROPERTY_MODERATION_BLOCKED' },
    });
    const noop = await http()
      .patch(`/api/v1/admin/properties/${id}/moderation`)
      .set(auth(admin.token))
      .send({ moderationStatus: 'BLOCKED', reason: 'Baska bir gerekce' });
    const afterNoop = await prisma.property.findUniqueOrThrow({
      where: { id },
    });
    const opened = await http()
      .patch(`/api/v1/admin/properties/${id}/moderation`)
      .set(auth(admin.token))
      .send({ moderationStatus: 'ALLOWED', reason: 'Engel kaldirildi' });
    const stored = await prisma.property.findUniqueOrThrow({ where: { id } });

    expect(noop.status).toBe(200);
    expect(afterNoop.moderationReason).toBe('Inceleme bekleniyor');
    expect(
      await prisma.auditLog.count({
        where: { entityId: id, action: 'PROPERTY_MODERATION_BLOCKED' },
      }),
    ).toBe(before);
    expect(opened.status).toBe(200);
    expect(responseData(opened)).toMatchObject({
      status: 'INACTIVE',
      moderationStatus: 'ALLOWED',
      publiclyVisible: false,
    });
    expect(stored.status).toBe('INACTIVE');
    expect((await http().get(`/api/v1/properties/${id}`)).status).toBe(404);

    await prisma.property.update({
      where: { id },
      data: { status: 'SOLD' },
    });
    const sold = await http()
      .patch(`/api/v1/admin/properties/${id}/deactivate`)
      .set(auth(admin.token))
      .send({ reason: 'Eski pasife alma cagrisi' });
    const soldRow = await prisma.property.findUniqueOrThrow({ where: { id } });

    expect(sold.status).toBe(200);
    expect(soldRow.status).toBe('SOLD');
    expect(soldRow.moderationStatus).toBe('BLOCKED');
  });

  it('keeps a professional listing private while the agent or user is not active', async () => {
    const admin = await createAccount(Role.ADMIN);
    const agent = await createAgent();
    const city = `Faz351-${randomUUID()}`;
    const id = await postAgent(agent.token, city, `Ofis ${randomUUID()}`);
    const before = await http()
      .get(`/api/v1/admin/agents/${agent.profileId}`)
      .set(auth(admin.token));
    const blocked = await http()
      .patch(`/api/v1/admin/properties/${id}/moderation`)
      .set(auth(admin.token))
      .send({ moderationStatus: 'BLOCKED', reason: 'Profesyonel ilan engeli' });
    const during = await http()
      .get(`/api/v1/admin/agents/${agent.profileId}`)
      .set(auth(admin.token));
    const opened = await http()
      .patch(`/api/v1/admin/properties/${id}/moderation`)
      .set(auth(admin.token))
      .send({ moderationStatus: 'ALLOWED', reason: 'Engel kaldirildi' });
    await http()
      .patch(`/api/v1/admin/agents/${agent.profileId}/status`)
      .set(auth(admin.token))
      .send({ isActive: false, reason: 'Profil askida' });
    const suspended = await http().get(`/api/v1/properties/${id}`);
    await http()
      .patch(`/api/v1/admin/agents/${agent.profileId}/status`)
      .set(auth(admin.token))
      .send({ isActive: true, reason: 'Profil acildi' });
    const userStatus = await http()
      .patch(`/api/v1/admin/users/${agent.userId}/status`)
      .set(auth(admin.token))
      .send({ isActive: false });
    expect(userStatus.status).toBe(200);
    const inactiveUser = await http().get(`/api/v1/properties/${id}`);
    const detail = await http()
      .get(`/api/v1/admin/properties/${id}`)
      .set(auth(admin.token));

    expect(blocked.status).toBe(200);
    expect(numberOf(nested(responseData(before).listingSummary).active)).toBe(
      numberOf(nested(responseData(during).listingSummary).active),
    );
    expect(
      numberOf(nested(responseData(during).listingSummary).publiclyVisible),
    ).toBe(
      numberOf(nested(responseData(before).listingSummary).publiclyVisible) - 1,
    );
    expect(opened.status).toBe(200);
    expect(responseData(opened).publiclyVisible).toBe(true);
    expect(suspended.status).toBe(404);
    expect(inactiveUser.status).toBe(404);
    expect(responseData(detail).visibilityReasons).toEqual(
      expect.arrayContaining(['AGENT_ACCOUNT_INACTIVE']),
    );
    expect(responseData(detail).publiclyVisible).toBe(false);
  });

  it('does not moderate or restore a deleted listing and scopes private files', async () => {
    const admin = await createAccount(Role.ADMIN);
    const owner = await createAccount();
    const other = await createAccount();
    const city = `Faz351-${randomUUID()}`;
    const id = await postIndividual(
      owner.token,
      city,
      `Silinecek ${randomUUID()}`,
    );
    const otherId = await postIndividual(
      other.token,
      city,
      `Diger ${randomUUID()}`,
    );
    const uploaded = await http()
      .post(`/api/v1/user-properties/${id}/images`)
      .set(auth(owner.token))
      .attach('file', png, { filename: 'one.png', contentType: 'image/png' });
    expect(uploaded.status).toBe(201);
    const image = await prisma.propertyImage.findFirstOrThrow({
      where: { propertyId: id, deletedAt: null },
      select: { fileId: true },
    });
    const fileId = image.fileId;
    const removed = await http()
      .delete(`/api/v1/admin/properties/${id}`)
      .set(auth(admin.token))
      .send({ reason: 'Ilan kaldirildi' });
    const stored = await prisma.property.findUniqueOrThrow({ where: { id } });
    const moderation = await http()
      .patch(`/api/v1/admin/properties/${id}/moderation`)
      .set(auth(admin.token))
      .send({ moderationStatus: 'ALLOWED', reason: 'Geri acilmasin' });
    const file = await http()
      .get(`/api/v1/admin/properties/${id}/files/${fileId}`)
      .set(auth(admin.token));
    const wrongProperty = await http()
      .get(`/api/v1/admin/properties/${otherId}/files/${fileId}`)
      .set(auth(admin.token));
    const missingFile = await http()
      .get(`/api/v1/admin/properties/${otherId}/files/${randomUUID()}`)
      .set(auth(admin.token));

    expect(removed.status).toBe(200);
    expect(stored.deletedAt).toEqual(expect.any(Date));
    expect(stored.moderationStatus).toBe('ALLOWED');
    expect(moderation.status).toBe(404);
    expect(stored.deletedAt).toEqual(
      (await prisma.property.findUniqueOrThrow({ where: { id } })).deletedAt,
    );
    expect(file.status).toBe(404);
    expect(wrongProperty.status).toBe(404);
    expect(missingFile.status).toBe(404);
    expect(
      (
        await http()
          .get('/api/v1/admin/properties')
          .query({ ownerUserId: owner.userId })
          .set(auth(admin.token))
      ).body,
    ).toMatchObject({ total: 0 });
  });

  it('rolls a moderation change back when the audit write fails', async () => {
    const admin = await createAccount(Role.ADMIN);
    const owner = await createAccount();
    const id = await postIndividual(
      owner.token,
      `Faz351-${randomUUID()}`,
      `Rollback ${randomUUID()}`,
    );
    const audit = app.get(AuditService);
    const spy = jest
      .spyOn(audit, 'record')
      .mockRejectedValueOnce(new Error('audit failed'));

    try {
      const response = await http()
        .patch(`/api/v1/admin/properties/${id}/moderation`)
        .set(auth(admin.token))
        .send({ moderationStatus: 'BLOCKED', reason: 'Denetim kaydi' });
      const stored = await prisma.property.findUniqueOrThrow({ where: { id } });

      expect(response.status).toBeGreaterThanOrEqual(500);
      expect(stored.moderationStatus).toBe('ALLOWED');
      expect(stored.moderatedAt).toBeNull();
      expect(
        await prisma.auditLog.count({
          where: { entityId: id, action: 'PROPERTY_MODERATION_BLOCKED' },
        }),
      ).toBe(0);
    } finally {
      spy.mockRestore();
    }
  });

  it('serializes concurrent moderation so only real transitions are audited', async () => {
    const admin = await createAccount(Role.ADMIN);
    const owner = await createAccount();
    const id = await postIndividual(
      owner.token,
      `Faz351-${randomUUID()}`,
      `Yaris ${randomUUID()}`,
    );
    const [first, second] = await Promise.all([
      http()
        .patch(`/api/v1/admin/properties/${id}/moderation`)
        .set(auth(admin.token))
        .send({ moderationStatus: 'BLOCKED', reason: 'Ilk engel' }),
      http()
        .patch(`/api/v1/admin/properties/${id}/moderation`)
        .set(auth(admin.token))
        .send({ moderationStatus: 'BLOCKED', reason: 'Ikinci engel' }),
    ]);
    const blockedAudits = await prisma.auditLog.findMany({
      where: { entityId: id, action: 'PROPERTY_MODERATION_BLOCKED' },
    });
    const [unblock, block] = await Promise.all([
      http()
        .patch(`/api/v1/admin/properties/${id}/moderation`)
        .set(auth(admin.token))
        .send({ moderationStatus: 'ALLOWED', reason: 'Engel kalksin' }),
      http()
        .patch(`/api/v1/admin/properties/${id}/moderation`)
        .set(auth(admin.token))
        .send({ moderationStatus: 'BLOCKED', reason: 'Engel sursun' }),
    ]);
    const stored = await prisma.property.findUniqueOrThrow({ where: { id } });
    const trail = await prisma.auditLog.findMany({
      where: {
        entityId: id,
        action: {
          in: ['PROPERTY_MODERATION_BLOCKED', 'PROPERTY_MODERATION_ALLOWED'],
        },
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });

    expect([first.status, second.status]).toEqual([200, 200]);
    expect(blockedAudits).toHaveLength(1);
    expect([unblock.status, block.status]).toEqual([200, 200]);
    const unused = [...trail];
    let previous = 'ALLOWED';

    while (unused.length > 0) {
      const index = unused.findIndex(
        (audit) => nested(audit.metadata).previousModerationStatus === previous,
      );

      expect(index).toBeGreaterThanOrEqual(0);
      previous = text(nested(unused[index]?.metadata).nextModerationStatus);
      unused.splice(index, 1);
    }

    expect(stored.moderationStatus).toBe(previous);
  });

  it('returns global summary totals that match the database', async () => {
    const admin = await createAccount(Role.ADMIN);
    const owner = await createAccount();
    const city = `Faz351-${randomUUID()}`;
    const title = `Arama ${randomUUID()}`;
    const before = await http()
      .get('/api/v1/admin/properties/summary')
      .set(auth(admin.token));
    const id = await postIndividual(owner.token, city, title);
    await http()
      .patch(`/api/v1/admin/properties/${id}/moderation`)
      .set(auth(admin.token))
      .send({ moderationStatus: 'BLOCKED', reason: 'Sayaca dahil' });
    const summary = await http()
      .get('/api/v1/admin/properties/summary')
      .query({
        createdFrom: '2099-01-01',
        createdTo: '2099-01-02',
        bucket: 'day',
      })
      .set(auth(admin.token));
    const body = responseData(summary);
    const statuses = nested(body.statuses);
    const moderation = nested(body.moderation);
    const sellers = nested(body.sellerTypes);
    const listings = nested(body.listingTypes);
    const types = nested(body.propertyTypes);
    const statusSum = ['DRAFT', 'ACTIVE', 'INACTIVE', 'SOLD', 'RENTED'].reduce(
      (sum, key) => sum + numberOf(statuses[key]),
      0,
    );
    const alive = await prisma.property.count({ where: { deletedAt: null } });
    const listed = await http()
      .get('/api/v1/admin/properties')
      .query({ ownerUserId: owner.userId, search: title, limit: 1 })
      .set(auth(admin.token));
    const page = await http()
      .get('/api/v1/admin/properties')
      .query({ ownerUserId: owner.userId, limit: 1, page: 1 })
      .set(auth(admin.token));
    const nextPage = await http()
      .get('/api/v1/admin/properties')
      .query({ ownerUserId: owner.userId, limit: 1, page: 2 })
      .set(auth(admin.token));

    expect(summary.status).toBe(200);
    expect(numberOf(body.total)).toBe(alive);
    expect(numberOf(body.total)).toBe(numberOf(responseData(before).total) + 1);
    expect(statusSum).toBe(numberOf(body.total));
    expect(numberOf(moderation.ALLOWED) + numberOf(moderation.BLOCKED)).toBe(
      numberOf(body.total),
    );
    expect(Object.keys(sellers).sort()).toEqual([
      'AGENT',
      'DEVELOPER',
      'INDIVIDUAL',
    ]);
    expect(
      numberOf(sellers.INDIVIDUAL) +
        numberOf(sellers.AGENT) +
        numberOf(sellers.DEVELOPER),
    ).toBe(numberOf(body.total));
    expect(numberOf(listings.SALE) + numberOf(listings.RENT)).toBe(
      numberOf(body.total),
    );
    expect(
      ['APARTMENT', 'HOUSE', 'VILLA', 'LAND', 'WORKPLACE'].reduce(
        (sum, key) => sum + numberOf(types[key]),
        0,
      ),
    ).toBe(numberOf(body.total));
    expect(numberOf(body.publiclyVisible)).toBeLessThan(numberOf(body.total));
    expect(numberOf(nested(body.created).total)).toBe(0);
    expect(nested(body.created).points).toEqual(
      expect.arrayContaining([expect.objectContaining({ count: 0 })]),
    );
    expect(idsOf(listed)).toEqual([id]);
    expect(responseData(listed).total).toBe(1);
    expect(idsOf(page)).not.toEqual(idsOf(nextPage));
    expect(
      (
        await http()
          .get('/api/v1/admin/properties/summary')
          .query({ createdFrom: '2026-01-01', bucket: 'day' })
          .set(auth(admin.token))
      ).status,
    ).toBe(400);
    expect(
      (
        await http()
          .get('/api/v1/admin/properties')
          .query({ minPrice: '50', maxPrice: '10' })
          .set(auth(admin.token))
      ).status,
    ).toBe(400);
  });
});

function responseData(response: Response): Record<string, unknown> {
  const body = nested(response.body);
  return nested(body.data ?? body);
}

function nested(value: unknown) {
  return value && typeof value === 'object'
    ? (value as Record<string, unknown>)
    : {};
}

function text(value: unknown) {
  return typeof value === 'string' ? value : '';
}

function numberOf(value: unknown) {
  return typeof value === 'number' ? value : Number.NaN;
}

function idsOf(response: Response) {
  const body: unknown = response.body;
  const data = responseData(response);
  const fromData = nested(data).items;
  const fromBody = nested(body).items;
  const items = Array.isArray(fromData)
    ? fromData
    : Array.isArray(fromBody)
      ? fromBody
      : [];

  return items.map((item) => text(nested(item).id));
}
