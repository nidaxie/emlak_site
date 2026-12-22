import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'crypto';
import request, { type Response } from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { PrismaService } from '../src/database/prisma/prisma.service';
import {
  AgentDocumentType,
  AuditAction,
  FileCategory,
  FileVisibility,
  Role,
} from '../src/generated/prisma/enums';
import { TEST_CATALOG_SOURCE_ID } from './catalog-fixture';
import { TEST_STRUCTURED_ADDRESS } from './strict-location';

const password = 'password123';

describe('Admin audit logs (e2e)', () => {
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
        where: { email: { startsWith: 'faz361-' } },
        select: { id: true },
      });
      const ids = users.map((user) => user.id);

      if (ids.length > 0) {
        await prisma.property.deleteMany({
          where: { ownerUserId: { in: ids } },
        });
        await prisma.agentApplication.deleteMany({
          where: { userId: { in: ids } },
        });
        await prisma.storedFile.deleteMany({
          where: { storageKey: { startsWith: 'faz361-' } },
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

  async function createAccount(
    role: Role = Role.USER,
    name = { firstName: 'Faz361Denetci', lastName: 'Kaydi' },
  ) {
    sequence += 1;
    const email = `faz361-${Date.now()}-${sequence}@example.com`;
    const registered = await http().post('/api/v1/auth/register').send({
      email,
      password,
      firstName: name.firstName,
      lastName: name.lastName,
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

  async function place() {
    const city = await prisma.city.upsert({
      where: { name: `Faz361 Sehir ${sequence}` },
      update: { sourceId: TEST_CATALOG_SOURCE_ID },
      create: {
        name: `Faz361 Sehir ${sequence}`,
        sourceId: TEST_CATALOG_SOURCE_ID,
      },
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
      where: { districtId_name: { districtId: district.id, name: 'Yeni' } },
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

  it('keeps audit reads admin-only and audit rows immutable', async () => {
    const admin = await createAccount(Role.ADMIN);
    const user = await createAccount(Role.USER, {
      firstName: 'Faz361Kullanici',
      lastName: 'Kaydi',
    });
    const agent = await createAccount(Role.AGENT, {
      firstName: 'Faz361Emlakci',
      lastName: 'Kaydi',
    });
    const inactive = await createAccount(Role.ADMIN, {
      firstName: 'Faz361Pasif',
      lastName: 'Yonetici',
    });
    await prisma.user.update({
      where: { id: inactive.userId },
      data: { isActive: false },
    });
    const missingId = randomUUID();

    expect((await http().get('/api/v1/admin/audit-logs')).status).toBe(401);
    expect((await http().get('/api/v1/admin/audit-logs/summary')).status).toBe(
      401,
    );
    expect(
      (await http().get(`/api/v1/admin/audit-logs/${missingId}`)).status,
    ).toBe(401);
    for (const token of [user.token, agent.token]) {
      expect(
        (await http().get('/api/v1/admin/audit-logs').set(auth(token))).status,
      ).toBe(403);
      expect(
        (await http().get('/api/v1/admin/audit-logs/summary').set(auth(token)))
          .status,
      ).toBe(403);
    }
    expect(
      (await http().get('/api/v1/admin/audit-logs').set(auth(inactive.token)))
        .status,
    ).toBe(401);
    expect(
      (
        await http()
          .get(`/api/v1/admin/audit-logs/${missingId}`)
          .set(auth(admin.token))
      ).status,
    ).toBe(404);
    expect(
      (
        await http()
          .patch(`/api/v1/admin/audit-logs/${missingId}`)
          .set(auth(admin.token))
          .send({ reason: 'degistirilemez' })
      ).status,
    ).toBe(404);
    expect(
      (
        await http()
          .delete(`/api/v1/admin/audit-logs/${missingId}`)
          .set(auth(admin.token))
      ).status,
    ).toBe(404);

    const row = await prisma.auditLog.create({
      data: {
        actorUserId: admin.userId,
        action: AuditAction.USER_ACTIVATED,
        entityType: 'USER',
        entityId: missingId,
      },
    });
    await expect(
      prisma.auditLog.update({
        where: { id: row.id },
        data: { entityType: 'PROPERTY' },
      }),
    ).rejects.toThrow(/immutable/i);
    await expect(
      prisma.auditLog.delete({ where: { id: row.id } }),
    ).rejects.toThrow(/immutable/i);
  });

  it('resolves current actor and target data, related history, filters, and summary', async () => {
    const admin = await createAccount(Role.ADMIN);
    const owner = await createAccount(Role.USER, {
      firstName: 'Faz361Sahip',
      lastName: 'Kaydi',
    });
    const before = responseData(
      await http()
        .get('/api/v1/admin/audit-logs/summary')
        .set(auth(admin.token)),
    );
    const beforeTotal = numberOf(before.total);
    const created = await http()
      .post('/api/v1/user-properties')
      .set(auth(owner.token))
      .send({
        title: 'Faz361 Manzara Daire',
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
        ...(await place()),
      });
    expect(created.status).toBe(201);
    const propertyId = text(responseData(created).id);
    const other = await http()
      .post('/api/v1/user-properties')
      .set(auth(owner.token))
      .send({
        title: 'Faz361 Diger Daire',
        description: 'Genis ve aydinlik bir daire. Okula yakin.',
        listingType: 'SALE',
        propertyType: 'APARTMENT',
        price: '2500000.50',
        grossAreaM2: '120.00',
        rooms: 2,
        livingRooms: 1,
        ...TEST_STRUCTURED_ADDRESS,
        ...(await place()),
      });
    expect(other.status).toBe(201);
    const otherPropertyId = text(responseData(other).id);
    const blocked = await http()
      .patch(`/api/v1/admin/properties/${propertyId}/moderation`)
      .set(auth(admin.token))
      .send({
        moderationStatus: 'BLOCKED',
        reason: 'Faz361 yayin engeli',
      });
    expect(blocked.status).toBe(200);
    const removed = await http()
      .delete(`/api/v1/admin/properties/${propertyId}`)
      .set(auth(admin.token))
      .send({ reason: 'Faz361 ilan kaldirildi' });
    expect(removed.status).toBe(200);
    const deactivated = await http()
      .patch(`/api/v1/admin/users/${owner.userId}/status`)
      .set(auth(admin.token))
      .send({ isActive: false });
    expect(deactivated.status).toBe(200);

    const imageFile = await prisma.storedFile.create({
      data: {
        storageKey: `faz361-image-${randomUUID()}`,
        originalName: 'foto.jpg',
        mimeType: 'image/jpeg',
        sizeBytes: 12,
        visibility: FileVisibility.PRIVATE,
        category: FileCategory.PROPERTY_IMAGE,
      },
    });
    const image = await prisma.propertyImage.create({
      data: {
        propertyId,
        fileId: imageFile.id,
        sortOrder: 0,
        isCover: false,
      },
    });
    const otherFile = await prisma.storedFile.create({
      data: {
        storageKey: `faz361-other-${randomUUID()}`,
        originalName: 'diger.jpg',
        mimeType: 'image/jpeg',
        sizeBytes: 12,
        visibility: FileVisibility.PRIVATE,
        category: FileCategory.PROPERTY_IMAGE,
      },
    });
    const otherImage = await prisma.propertyImage.create({
      data: {
        propertyId: otherPropertyId,
        fileId: otherFile.id,
        sortOrder: 0,
      },
    });
    const imageAudit = await prisma.auditLog.create({
      data: {
        actorUserId: admin.userId,
        action: AuditAction.PROPERTY_IMAGE_DELETED_BY_ADMIN,
        entityType: 'PROPERTY_IMAGE',
        entityId: image.id,
        metadata: {
          propertyId,
          reason: 'Faz361 gorsel gerekce',
          password: 'gizli-parola',
          storageKey: 'private/faz361.jpg',
          token: 'gizli-token',
          passwordHash: 'gizli-hash',
        },
      },
    });
    const otherImageAudit = await prisma.auditLog.create({
      data: {
        actorUserId: admin.userId,
        action: AuditAction.PROPERTY_IMAGE_DELETED_BY_ADMIN,
        entityType: 'PROPERTY_IMAGE',
        entityId: otherImage.id,
        metadata: { propertyId: otherPropertyId },
      },
    });
    const application = await prisma.agentApplication.create({
      data: {
        userId: owner.userId,
        companyName: 'Faz361 Firma',
        authorizedFirstName: 'Faz361Yetkili',
        authorizedLastName: 'Kaydi',
        phone: '+905551110099',
        email: owner.email,
        taxNumber: '1234567890',
        city: 'Konya',
        district: 'Selcuklu',
        address: 'Ofis adresi 1',
      },
    });
    const documentFile = await prisma.storedFile.create({
      data: {
        storageKey: `faz361-doc-${randomUUID()}`,
        originalName: 'vergi.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 20,
        visibility: FileVisibility.PRIVATE,
        category: FileCategory.AGENT_TAX_DOCUMENT,
      },
    });
    const document = await prisma.agentApplicationDocument.create({
      data: {
        applicationId: application.id,
        fileId: documentFile.id,
        documentType: AgentDocumentType.TAX_CERTIFICATE,
      },
    });
    const applicationAudit = await prisma.auditLog.create({
      data: {
        actorUserId: admin.userId,
        action: AuditAction.AGENT_APPLICATION_APPROVED,
        entityType: 'AGENT_APPLICATION',
        entityId: application.id,
      },
    });
    const documentAudit = await prisma.auditLog.create({
      data: {
        actorUserId: admin.userId,
        action: AuditAction.AGENT_DOCUMENT_UPLOADED,
        entityType: 'AGENT_APPLICATION_DOCUMENT',
        entityId: document.id,
        metadata: { documentType: 'TAX_CERTIFICATE' },
      },
    });
    const missingUserId = randomUUID();
    const missingAudit = await prisma.auditLog.create({
      data: {
        actorUserId: admin.userId,
        action: AuditAction.USER_ACTIVATED,
        entityType: 'USER',
        entityId: missingUserId,
      },
    });
    const profile = await prisma.agentProfile.create({
      data: {
        userId: admin.userId,
        slug: `faz361-${admin.userId}`,
        companyName: 'Faz361 Ofis',
        phone: '+905551110098',
        email: admin.email,
        taxNumber: '1098765432',
        city: 'Konya',
        district: 'Meram',
        address: 'Ofis adresi 2',
      },
    });
    const profileAudit = await prisma.auditLog.create({
      data: {
        actorUserId: admin.userId,
        action: AuditAction.AGENT_PROFILE_DEACTIVATED,
        entityType: 'AGENT_PROFILE',
        entityId: profile.id,
        metadata: {
          previousIsActive: true,
          nextIsActive: false,
          reason: 'Faz361 ofis gerekce',
        },
      },
    });

    const listed = responseData(
      await http()
        .get('/api/v1/admin/audit-logs')
        .query({
          entityType: 'USER',
          entityId: owner.userId,
        })
        .set(auth(admin.token)),
    );
    const userEvent = items(listed).find(
      (item) => item.action === 'USER_DEACTIVATED',
    );
    expect(userEvent?.actorUserId).toBe(admin.userId);
    expect(nested(userEvent?.actor).firstName).toBe('Faz361Denetci');
    expect(nested(userEvent?.actor).lastName).toBe('Kaydi');
    expect(nested(userEvent?.actor).role).toBe('ADMIN');
    expect(nested(userEvent?.actor).found).toBe(true);
    expect(nested(userEvent?.target).label).toBe('Faz361Sahip Kaydi');
    expect(nested(userEvent?.target).found).toBe(true);
    expect(userEvent?.reason).toBeNull();
    expect(userEvent?.changes).toEqual([
      { field: 'isActive', previous: true, next: false },
    ]);

    const direct = responseData(
      await http()
        .get('/api/v1/admin/audit-logs')
        .query({ entityType: 'PROPERTY', entityId: propertyId })
        .set(auth(admin.token)),
    );
    expect(items(direct).map((item) => item.entityType)).not.toContain(
      'PROPERTY_IMAGE',
    );
    const related = responseData(
      await http()
        .get('/api/v1/admin/audit-logs')
        .query({
          entityType: 'PROPERTY',
          entityId: propertyId,
          includeRelated: true,
          limit: 20,
        })
        .set(auth(admin.token)),
    );
    const relatedIds = items(related).map((item) => item.id);
    expect(relatedIds).toContain(imageAudit.id);
    expect(relatedIds).not.toContain(otherImageAudit.id);
    expect(new Set(relatedIds).size).toBe(relatedIds.length);
    expect(
      items(related).some(
        (item) => item.action === 'PROPERTY_MODERATION_BLOCKED',
      ),
    ).toBe(true);
    expect(
      items(related).some(
        (item) => item.action === 'PROPERTY_DELETED_BY_ADMIN',
      ),
    ).toBe(true);
    const propertyEvent = items(related).find(
      (item) => item.action === 'PROPERTY_DELETED_BY_ADMIN',
    );
    expect(nested(propertyEvent?.target).found).toBe(true);
    expect(nested(propertyEvent?.target).deleted).toBe(true);
    expect(nested(propertyEvent?.target).label).toBe('Faz361 Manzara Daire');
    const page = responseData(
      await http()
        .get('/api/v1/admin/audit-logs')
        .query({
          entityType: 'PROPERTY',
          entityId: propertyId,
          includeRelated: true,
          page: 1,
          limit: 1,
        })
        .set(auth(admin.token)),
    );
    const nextPage = responseData(
      await http()
        .get('/api/v1/admin/audit-logs')
        .query({
          entityType: 'PROPERTY',
          entityId: propertyId,
          includeRelated: true,
          page: 2,
          limit: 1,
        })
        .set(auth(admin.token)),
    );
    expect(numberOf(page.total)).toBe(numberOf(related.total));
    expect(numberOf(page.total)).toBeGreaterThanOrEqual(3);
    expect(items(page)[0]?.id).not.toBe(items(nextPage)[0]?.id);

    const applicationPage = responseData(
      await http()
        .get('/api/v1/admin/audit-logs')
        .query({
          entityType: 'AGENT_APPLICATION',
          entityId: application.id,
          includeRelated: true,
        })
        .set(auth(admin.token)),
    );
    const applicationIds = items(applicationPage).map((item) => item.id);
    expect(applicationIds).toEqual(
      expect.arrayContaining([applicationAudit.id, documentAudit.id]),
    );
    expect(new Set(applicationIds).size).toBe(applicationIds.length);
    const directApplication = responseData(
      await http()
        .get('/api/v1/admin/audit-logs')
        .query({
          entityType: 'AGENT_APPLICATION',
          entityId: application.id,
        })
        .set(auth(admin.token)),
    );
    expect(items(directApplication).map((item) => item.id)).not.toContain(
      documentAudit.id,
    );
    const documentEvent = items(applicationPage).find(
      (item) => item.id === documentAudit.id,
    );
    expect(nested(documentEvent?.target).label).toBe('Faz361 Firma');
    expect(nested(documentEvent?.target).documentType).toBe('TAX_CERTIFICATE');

    const byName = responseData(
      await http()
        .get('/api/v1/admin/audit-logs')
        .query({
          search: 'Faz361Denetci Kaydi',
          entityType: 'USER',
          entityId: owner.userId,
        })
        .set(auth(admin.token)),
    );
    expect(items(byName).map((item) => item.id)).toContain(userEvent?.id);
    const byTitle = responseData(
      await http()
        .get('/api/v1/admin/audit-logs')
        .query({ search: 'Faz361 Manzara Daire', module: 'PROPERTY' })
        .set(auth(admin.token)),
    );
    expect(items(byTitle).map((item) => item.id)).toContain(imageAudit.id);
    expect(items(byTitle).map((item) => item.id)).not.toContain(
      otherImageAudit.id,
    );
    const byReason = responseData(
      await http()
        .get('/api/v1/admin/audit-logs')
        .query({ reason: 'Faz361 yayin engeli', entityId: propertyId })
        .set(auth(admin.token)),
    );
    expect(items(byReason)).toHaveLength(1);
    expect(items(byReason)[0]?.action).toBe('PROPERTY_MODERATION_BLOCKED');
    const byActor = responseData(
      await http()
        .get('/api/v1/admin/audit-logs')
        .query({
          actorUserId: admin.userId,
          action: 'AGENT_PROFILE_DEACTIVATED',
          module: 'AGENT',
        })
        .set(auth(admin.token)),
    );
    expect(items(byActor).map((item) => item.id)).toContain(profileAudit.id);
    expect(nested(items(byActor)[0]?.target).label).toBe('Faz361 Ofis');
    const future = responseData(
      await http()
        .get('/api/v1/admin/audit-logs')
        .query({
          entityId: propertyId,
          createdFrom: '2099-01-01',
          createdTo: '2099-01-02',
        })
        .set(auth(admin.token)),
    );
    expect(future.total).toBe(0);
    expect(
      (
        await http()
          .get('/api/v1/admin/audit-logs')
          .query({ createdFrom: '2026-02-02', createdTo: '2026-02-01' })
          .set(auth(admin.token))
      ).status,
    ).toBe(400);

    const detail = responseData(
      await http()
        .get(`/api/v1/admin/audit-logs/${imageAudit.id}`)
        .set(auth(admin.token)),
    );
    const serialized = JSON.stringify(detail);
    expect(detail.action).toBe('PROPERTY_IMAGE_DELETED_BY_ADMIN');
    expect(detail.reason).toBe('Faz361 gorsel gerekce');
    expect(nested(detail.related).propertyId).toBe(propertyId);
    expect(nested(nested(detail.target).property).title).toBe(
      'Faz361 Manzara Daire',
    );
    expect(serialized).not.toContain('gizli-parola');
    expect(serialized).not.toContain('private/faz361.jpg');
    expect(serialized).not.toContain('gizli-token');
    expect(serialized).not.toContain('gizli-hash');
    const missing = responseData(
      await http()
        .get(`/api/v1/admin/audit-logs/${missingAudit.id}`)
        .set(auth(admin.token)),
    );
    expect(missing.id).toBe(missingAudit.id);
    expect(nested(missing.target).found).toBe(false);
    expect(nested(missing.actor).found).toBe(true);
    expect(missing.reason).toBeNull();
    expect(missing.changes).toEqual([]);

    const summary = responseData(
      await http()
        .get('/api/v1/admin/audit-logs/summary')
        .set(auth(admin.token)),
    );
    const modules = nested(summary.modules);
    const moduleSum =
      numberOf(modules.USER) +
      numberOf(modules.AGENT) +
      numberOf(modules.PROPERTY) +
      numberOf(modules.other);
    const actionSum = listOf(summary.actions).reduce(
      (sum, item) => sum + numberOf(item.count),
      0,
    );
    const actorItems = listOf(nested(summary.actors).items);
    const actorSum =
      actorItems.reduce((sum, item) => sum + numberOf(item.count), 0) +
      numberOf(nested(summary.actors).otherCount);
    expect(numberOf(summary.total)).toBe(beforeTotal + 9);
    expect(moduleSum).toBe(numberOf(summary.total));
    expect(actionSum).toBe(numberOf(summary.total));
    expect(actorSum).toBe(numberOf(summary.total));
    expect(numberOf(summary.today)).toBeLessThanOrEqual(
      numberOf(summary.last7Days),
    );
    expect(numberOf(summary.last7Days)).toBeLessThanOrEqual(
      numberOf(summary.total),
    );
    expect(summary.created).toBeNull();
    const ranged = responseData(
      await http()
        .get('/api/v1/admin/audit-logs/summary')
        .query({
          createdFrom: '2026-01-01',
          createdTo: '2026-12-31',
          bucket: 'month',
        })
        .set(auth(admin.token)),
    );
    expect(numberOf(ranged.total)).toBe(numberOf(summary.total));
    const points = listOf(nested(ranged.created).points);
    expect(points).toHaveLength(12);
    expect(points.reduce((sum, point) => sum + numberOf(point.count), 0)).toBe(
      numberOf(nested(ranged.created).total),
    );
    expect(
      (
        await http()
          .get('/api/v1/admin/audit-logs/summary')
          .query({
            createdFrom: '2020-01-01',
            createdTo: '2024-01-01',
            bucket: 'day',
          })
          .set(auth(admin.token))
      ).status,
    ).toBe(400);
    expect(
      (
        await http()
          .get('/api/v1/admin/audit-logs/summary')
          .query({ createdFrom: '2026-01-01' })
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

function items(body: Record<string, unknown>) {
  return Array.isArray(body.items)
    ? body.items.map((item) => nested(item))
    : [];
}

function listOf(value: unknown) {
  return Array.isArray(value) ? value.map((item) => nested(item)) : [];
}
