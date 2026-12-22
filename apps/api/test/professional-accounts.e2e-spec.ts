import { INestApplication, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import request, { type Response } from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { PrismaService } from '../src/database/prisma/prisma.service';
import {
  AuditAction,
  DeveloperProfileType,
  Role,
} from '../src/generated/prisma/enums';
import { TEST_CATALOG_SOURCE_ID } from './catalog-fixture';
import {
  confirmTestLocation,
  TEST_STRUCTURED_ADDRESS,
} from './strict-location';

const password = 'password123';
const prefix = 'phase4b1-';
const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
const pdf = Buffer.from(
  '%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n',
);

describe('Professional accounts, developers, and projects (e2e)', () => {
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
    await cleanup();
  });

  afterAll(async () => {
    if (prisma) await cleanup();
    await app?.close();
  });

  // Users cascade to profiles, projects, listings, images, and favorites.
  async function cleanup() {
    await prisma.user.deleteMany({ where: { email: { startsWith: prefix } } });
  }

  function http() {
    return request(app.getHttpServer());
  }

  function unique(name: string) {
    sequence += 1;
    return `${name}${Date.now()}${sequence}`;
  }

  async function createAccount(role: Role = Role.USER) {
    const email = `${unique(prefix)}@example.com`;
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
    const body = data(loggedIn);

    return {
      email,
      token: text(body.accessToken),
      userId: text(nested(body.user).id),
    };
  }

  async function createDeveloper(
    type: DeveloperProfileType = DeveloperProfileType.CONTRACTOR,
  ) {
    const role =
      type === DeveloperProfileType.CONTRACTOR
        ? Role.CONTRACTOR
        : Role.CONSTRUCTION_COMPANY;
    const account = await createAccount(role);
    const profile = await prisma.developerProfile.create({
      data: {
        userId: account.userId,
        profileType: type,
        slug: unique(prefix),
        displayName: 'Phase Yapi',
        legalName: 'Phase Yapi Ltd',
        phone: '+905551110000',
        email: account.email,
        taxNumber: '12345678901',
        contractorLicenseNumber: 'YB-42/1001',
        city: 'Konya',
        district: 'Selcuklu',
        address: 'Ofis adresi 1',
      },
    });

    return { ...account, profileId: profile.id, slug: profile.slug };
  }

  async function ensurePlace(cityName = 'Konya') {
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

  function auth(token: string) {
    return { Authorization: `Bearer ${token}` };
  }

  async function projectDraft(
    token: string,
    extra: Record<string, unknown> = {},
  ) {
    const place = await ensurePlace(
      typeof extra.cityName === 'string' ? extra.cityName : 'Konya',
    );
    const rest = { ...extra };
    delete rest.cityName;

    return http()
      .post('/api/v1/projects')
      .set(auth(token))
      .send({
        name: 'Yazir Park Evleri',
        projectType: 'RESIDENTIAL_PROJECT',
        shortDescription: 'Bahceli site',
        description: 'Sosyal tesisli, yesil alanli yeni konut projesi.',
        ...TEST_STRUCTURED_ADDRESS,
        constructionStatus: 'UNDER_CONSTRUCTION',
        startDate: '2026-01-15',
        deliveryDate: '2027-12-31',
        blockCount: 3,
        amenities: ['SECURITY', 'GREEN_AREA'],
        ...place,
        ...rest,
      });
  }

  async function addUnit(
    token: string,
    projectId: string,
    extra: Record<string, unknown> = {},
  ) {
    return http()
      .post(`/api/v1/projects/${projectId}/unit-types`)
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
        ...extra,
      });
  }

  function uploadProjectImage(token: string, projectId: string) {
    return http()
      .post(`/api/v1/projects/${projectId}/images`)
      .set(auth(token))
      .attach('file', jpeg, { filename: 'p.jpg', contentType: 'image/jpeg' });
  }

  function confirmProject(token: string, id: string) {
    return confirmTestLocation(
      app.getHttpServer(),
      prisma,
      '/api/v1/projects',
      id,
      token,
      {
        target: 'project',
        point: { latitude: 37.87, longitude: 32.49 },
      },
    );
  }

  async function publishedProject(
    token: string,
    extra: Record<string, unknown> = {},
    unit: Record<string, unknown> = {},
  ) {
    const draft = await projectDraft(token, extra);
    expect(draft.status).toBe(201);
    const id = text(data(draft).id);
    expect((await addUnit(token, id, unit)).status).toBe(201);
    expect((await uploadProjectImage(token, id)).status).toBe(201);
    await confirmProject(token, id);
    const published = await http()
      .post(`/api/v1/projects/${id}/publish`)
      .set(auth(token));
    expect(published.status).toBe(201);

    return id;
  }

  async function developerListing(
    token: string,
    extra: Record<string, unknown> = {},
  ) {
    const place = await ensurePlace();
    const created = await http()
      .post('/api/v1/developer-properties')
      .set(auth(token))
      .send({
        title: 'Projeden 2+1 Satilik Daire',
        description: 'Proje icinde teslime hazir, genis ve aydinlik daire.',
        listingType: 'SALE',
        propertyType: 'APARTMENT',
        price: '1250000',
        grossAreaM2: '105',
        netAreaM2: '90',
        rooms: 2,
        livingRooms: 1,
        floor: 2,
        totalFloors: 8,
        heatingType: 'COMBI',
        ...TEST_STRUCTURED_ADDRESS,
        ...place,
        ...extra,
      });

    return created;
  }

  async function publishListing(token: string, id: string) {
    const image = await http()
      .post(`/api/v1/developer-properties/${id}/images`)
      .set(auth(token))
      .attach('file', jpeg, { filename: 'l.jpg', contentType: 'image/jpeg' });
    expect(image.status).toBe(201);
    // Strict mode: confirm the location first (negative cases still fail).
    await confirmTestLocation(
      app.getHttpServer(),
      prisma,
      '/api/v1/developer-properties',
      id,
      token,
      {
        point: { latitude: 37.87, longitude: 32.49 },
        allowFailure: true,
      },
    );

    return http()
      .post(`/api/v1/developer-properties/${id}/publish`)
      .set(auth(token));
  }

  function applicationBody(extra: Record<string, unknown> = {}) {
    return {
      authorizedFirstName: 'Veli',
      authorizedLastName: 'Kaya',
      phone: '+905551112233',
      email: 'muteahhit@example.com',
      taxNumber: '12345678901',
      city: 'Konya',
      district: 'Selcuklu',
      address: 'Yazir Mahallesi 2',
      ...extra,
    };
  }

  function uploadDocument(token: string, documentType: string) {
    return http()
      .post('/api/v1/professional-applications/me/documents')
      .set(auth(token))
      .attach('file', pdf, {
        filename: 'belge.pdf',
        contentType: 'application/pdf',
      })
      .field('documentType', documentType);
  }

  it('runs a contractor application with type rules, documents, and one-transaction approval', async () => {
    const user = await createAccount();
    const admin = await createAccount(Role.ADMIN);
    const logSpy = jest.spyOn(Logger.prototype, 'log');

    const withCompany = await http()
      .post('/api/v1/professional-applications')
      .set(auth(user.token))
      .send(
        applicationBody({
          applicationType: 'CONTRACTOR',
          companyName: 'Firma',
          contractorLicenseNumber: 'YB-1',
        }),
      );
    const withoutLicense = await http()
      .post('/api/v1/professional-applications')
      .set(auth(user.token))
      .send(applicationBody({ applicationType: 'CONTRACTOR' }));
    const badTax = await http()
      .post('/api/v1/professional-applications')
      .set(auth(user.token))
      .send(
        applicationBody({
          applicationType: 'CONTRACTOR',
          contractorLicenseNumber: 'YB-1',
          taxNumber: '123',
        }),
      );
    expect(withCompany.status).toBe(400);
    expect(withoutLicense.status).toBe(400);
    expect(badTax.status).toBe(400);

    const created = await http()
      .post('/api/v1/professional-applications')
      .set(auth(user.token))
      .send(
        applicationBody({
          applicationType: 'CONTRACTOR',
          contractorLicenseNumber: 'YB-42/7788',
        }),
      );
    expect(created.status).toBe(201);
    expect(data(created).applicationType).toBe('CONTRACTOR');
    expect(data(created).companyName).toBeNull();
    const applicationId = text(data(created).id);

    const second = await http()
      .post('/api/v1/professional-applications')
      .set(auth(user.token))
      .send(
        applicationBody({
          applicationType: 'CONSTRUCTION_COMPANY',
          companyName: 'Ikinci Firma',
          contractorLicenseNumber: 'YB-2',
        }),
      );
    expect(second.status).toBe(409);

    const typeChange = await http()
      .patch('/api/v1/professional-applications/me')
      .set(auth(user.token))
      .send({ applicationType: 'AGENT' });
    expect(typeChange.status).toBe(400);

    expect(
      (await uploadDocument(user.token, 'AUTHORIZATION_CERTIFICATE')).status,
    ).toBe(400);
    expect(
      (await uploadDocument(user.token, 'SIGNATURE_CIRCULAR')).status,
    ).toBe(400);
    expect((await uploadDocument(user.token, 'TAX_CERTIFICATE')).status).toBe(
      201,
    );

    const partial = await http()
      .get('/api/v1/professional-applications/me')
      .set(auth(user.token));
    expect(data(partial).documentCompletion).toEqual({
      requiredCount: 2,
      completedCount: 1,
      isComplete: false,
      missingTypes: ['CONTRACTOR_AUTHORIZATION_CERTIFICATE'],
    });

    const early = await http()
      .post('/api/v1/professional-applications/me/submit')
      .set(auth(user.token));
    expect(early.status).toBe(409);

    expect(
      (await uploadDocument(user.token, 'CONTRACTOR_AUTHORIZATION_CERTIFICATE'))
        .status,
    ).toBe(201);
    const submitted = await http()
      .post('/api/v1/agent-applications/me/submit')
      .set(auth(user.token));
    expect(submitted.status).toBe(200);

    const filtered = await http()
      .get('/api/v1/admin/professional-applications')
      .query({ applicationType: 'CONTRACTOR', status: 'PENDING' })
      .set(auth(admin.token));
    expect(filtered.status).toBe(200);
    expect(ids(filtered)).toContain(applicationId);
    const agentsOnly = await http()
      .get('/api/v1/admin/agent-applications')
      .query({ applicationType: 'AGENT', status: 'PENDING' })
      .set(auth(admin.token));
    expect(ids(agentsOnly)).not.toContain(applicationId);
    const summary = await http()
      .get('/api/v1/admin/professional-applications/summary')
      .set(auth(admin.token));
    expect(summary.status).toBe(200);
    expect(nested(nested(data(summary).types).CONTRACTOR).PENDING).toEqual(
      expect.any(Number),
    );
    // The date series follows the type filter, like the status counters.
    const range = todayRange();
    const contractorSeries = await http()
      .get('/api/v1/admin/professional-applications/summary')
      .query({ applicationType: 'CONTRACTOR', ...range })
      .set(auth(admin.token));
    expect(contractorSeries.status).toBe(200);
    expect(nested(data(contractorSeries).created).total).toBe(
      await prisma.agentApplication.count({
        where: {
          applicationType: 'CONTRACTOR',
          createdAt: rangeWhere(range),
        },
      }),
    );
    expect(data(contractorSeries).total).toBe(
      await prisma.agentApplication.count({
        where: { applicationType: 'CONTRACTOR' },
      }),
    );

    const approved = await http()
      .post(`/api/v1/admin/professional-applications/${applicationId}/approve`)
      .set(auth(admin.token));
    const again = await http()
      .post(`/api/v1/admin/professional-applications/${applicationId}/approve`)
      .set(auth(admin.token));
    expect(approved.status).toBe(200);
    expect(again.status).toBe(409);

    const stored = await prisma.user.findUniqueOrThrow({
      where: { id: user.userId },
      select: { role: true, developerProfile: true, agentProfile: true },
    });
    expect(stored.role).toBe(Role.CONTRACTOR);
    expect(stored.agentProfile).toBeNull();
    expect(stored.developerProfile).toMatchObject({
      profileType: 'CONTRACTOR',
      legalName: 'Veli Kaya',
      displayName: 'Veli Kaya',
      contractorLicenseNumber: 'YB-42/7788',
      taxNumber: '12345678901',
      isActive: true,
    });
    const audits = await prisma.auditLog.findMany({
      where: {
        OR: [
          { entityId: applicationId },
          { entityId: stored.developerProfile!.id },
        ],
      },
      select: { action: true, metadata: true },
    });
    expect(audits.map((row) => row.action).sort()).toEqual(
      [
        AuditAction.AGENT_APPLICATION_APPROVED,
        AuditAction.DEVELOPER_PROFILE_CREATED,
      ].sort(),
    );
    expect(JSON.stringify(audits)).not.toContain('12345678901');

    const logText = logSpy.mock.calls.map((call) => String(call[0])).join('\n');
    logSpy.mockRestore();
    expect(logText).toContain(
      `professional application approved applicationId=${applicationId}`,
    );
    expect(logText).not.toContain('12345678901');

    // The role is read from the database on every request.
    const me = await http().get('/api/v1/developers/me').set(auth(user.token));
    expect(me.status).toBe(200);
    expect(data(me).lockedFields).toEqual(
      expect.arrayContaining(['taxNumber', 'contractorLicenseNumber']),
    );
    const detail = await http()
      .get(`/api/v1/admin/professional-applications/${applicationId}`)
      .set(auth(admin.token));
    expect(nested(data(detail).developerProfile).id).toBe(
      stored.developerProfile!.id,
    );
  });

  it('requires the signature circular for a construction company and keeps AGENT as the default type', async () => {
    const user = await createAccount();
    const admin = await createAccount(Role.ADMIN);
    const created = await http()
      .post('/api/v1/professional-applications')
      .set(auth(user.token))
      .send(
        applicationBody({
          applicationType: 'CONSTRUCTION_COMPANY',
          companyName: 'Phase Insaat A.S.',
          contractorLicenseNumber: 'YB-42/9900',
          taxNumber: '1234567890',
        }),
      );
    expect(created.status).toBe(201);
    const id = text(data(created).id);
    expect((await uploadDocument(user.token, 'TAX_CERTIFICATE')).status).toBe(
      201,
    );
    expect(
      (await uploadDocument(user.token, 'CONTRACTOR_AUTHORIZATION_CERTIFICATE'))
        .status,
    ).toBe(201);
    const early = await http()
      .post('/api/v1/professional-applications/me/submit')
      .set(auth(user.token));
    expect(early.status).toBe(409);
    expect(
      (await uploadDocument(user.token, 'SIGNATURE_CIRCULAR')).status,
    ).toBe(201);
    expect(
      (
        await http()
          .post('/api/v1/professional-applications/me/submit')
          .set(auth(user.token))
      ).status,
    ).toBe(200);
    expect(
      (
        await http()
          .post(`/api/v1/admin/professional-applications/${id}/approve`)
          .set(auth(admin.token))
      ).status,
    ).toBe(200);
    const profile = await prisma.developerProfile.findUniqueOrThrow({
      where: { userId: user.userId },
      include: { user: { select: { role: true } } },
    });
    expect(profile.profileType).toBe('CONSTRUCTION_COMPANY');
    expect(profile.legalName).toBe('Phase Insaat A.S.');
    expect(profile.user.role).toBe(Role.CONSTRUCTION_COMPANY);

    const agentUser = await createAccount();
    const legacy = await http()
      .post('/api/v1/agent-applications')
      .set(auth(agentUser.token))
      .send(applicationBody({ companyName: 'Eski Akis Emlak' }));
    expect(legacy.status).toBe(201);
    expect(data(legacy).applicationType).toBe('AGENT');
    const license = await http()
      .patch('/api/v1/agent-applications/me')
      .set(auth(agentUser.token))
      .send({ contractorLicenseNumber: 'YB-1' });
    expect(license.status).toBe(400);
  });

  it('cancels a draft safely and lets the user start another type', async () => {
    const user = await createAccount();
    const created = await http()
      .post('/api/v1/professional-applications')
      .set(auth(user.token))
      .send(applicationBody({ companyName: 'Iptal Emlak' }));
    expect(created.status).toBe(201);
    const uploaded = await uploadDocument(user.token, 'TAX_CERTIFICATE');
    expect(uploaded.status).toBe(201);
    const document = await prisma.agentApplicationDocument.findFirstOrThrow({
      where: { applicationId: text(data(created).id) },
      select: { fileId: true },
    });

    const cancelled = await http()
      .delete('/api/v1/professional-applications/me')
      .set(auth(user.token));
    expect(cancelled.status).toBe(200);
    expect(data(cancelled)).toEqual({ cancelled: true });
    const file = await prisma.storedFile.findUniqueOrThrow({
      where: { id: document.fileId },
    });
    expect(file.deletedAt).not.toBeNull();
    expect(
      await prisma.agentApplication.count({ where: { userId: user.userId } }),
    ).toBe(0);
    const twice = await http()
      .delete('/api/v1/professional-applications/me')
      .set(auth(user.token));
    expect(twice.status).toBe(404);

    const next = await http()
      .post('/api/v1/professional-applications')
      .set(auth(user.token))
      .send(
        applicationBody({
          applicationType: 'CONTRACTOR',
          contractorLicenseNumber: 'YB-3',
        }),
      );
    expect(next.status).toBe(201);
    const submittedUser = await createAccount();
    await http()
      .post('/api/v1/professional-applications')
      .set(auth(submittedUser.token))
      .send(
        applicationBody({
          applicationType: 'CONTRACTOR',
          contractorLicenseNumber: 'YB-4',
        }),
      );
    await uploadDocument(submittedUser.token, 'TAX_CERTIFICATE');
    await uploadDocument(
      submittedUser.token,
      'CONTRACTOR_AUTHORIZATION_CERTIFICATE',
    );
    await http()
      .post('/api/v1/professional-applications/me/submit')
      .set(auth(submittedUser.token));
    const pendingCancel = await http()
      .delete('/api/v1/professional-applications/me')
      .set(auth(submittedUser.token));
    expect(pendingCancel.status).toBe(409);
  });

  it('serves the developer profile with locked fields, images, public pages, and admin status', async () => {
    const developer = await createDeveloper();
    const admin = await createAccount(Role.ADMIN);
    const user = await createAccount();

    const locked = await http()
      .patch('/api/v1/developers/me')
      .set(auth(developer.token))
      .send({ taxNumber: '11111111111' });
    expect(locked.status).toBe(400);
    const updated = await http()
      .patch('/api/v1/developers/me')
      .set(auth(developer.token))
      .send({ displayName: 'Phase Yapi Vitrin', showcaseDescription: 'Kisa' });
    expect(updated.status).toBe(200);
    expect(data(updated).displayName).toBe('Phase Yapi Vitrin');
    // An explicit null clears optional texts instead of failing with 500.
    const cleared = await http()
      .patch('/api/v1/developers/me')
      .set(auth(developer.token))
      .send({ showcaseDescription: null, description: null });
    expect(cleared.status).toBe(200);
    expect(data(cleared).showcaseDescription).toBeNull();
    expect(
      (await http().get('/api/v1/developers/me').set(auth(user.token))).status,
    ).toBe(403);

    const logo = await http()
      .post('/api/v1/developers/me/logo')
      .set(auth(developer.token))
      .attach('file', jpeg, {
        filename: 'logo.jpg',
        contentType: 'image/jpeg',
      });
    expect(logo.status).toBe(201);
    const logoUrl = text(data(logo).logoUrl);
    expect((await http().get(logoUrl)).status).toBe(200);
    const badLogo = await http()
      .post('/api/v1/developers/me/logo')
      .set(auth(developer.token))
      .attach('file', pdf, {
        filename: 'x.pdf',
        contentType: 'application/pdf',
      });
    expect(badLogo.status).toBe(415);

    const publicProfile = await http().get(
      `/api/v1/developers/${developer.slug}`,
    );
    expect(publicProfile.status).toBe(200);
    expect(data(publicProfile).displayName).toBe('Phase Yapi Vitrin');
    expect(JSON.stringify(data(publicProfile))).not.toContain('12345678901');
    expect(data(publicProfile).taxNumber).toBeUndefined();
    const list = await http()
      .get('/api/v1/developers')
      .query({ profileType: 'CONTRACTOR', search: 'Phase Yapi Vitrin' });
    expect(ids(list)).toContain(developer.profileId);

    const deactivated = await http()
      .patch(`/api/v1/admin/developers/${developer.profileId}/status`)
      .set(auth(admin.token))
      .send({ isActive: false, reason: 'Belge kontrolu' });
    const repeated = await http()
      .patch(`/api/v1/admin/developers/${developer.profileId}/status`)
      .set(auth(admin.token))
      .send({ isActive: false, reason: 'Belge kontrolu' });
    expect(deactivated.status).toBe(200);
    expect(repeated.status).toBe(200);
    expect(
      (await http().get(`/api/v1/developers/${developer.slug}`)).status,
    ).toBe(404);
    expect((await http().get(logoUrl)).status).toBe(404);
    const blockedWrite = await http()
      .patch('/api/v1/developers/me')
      .set(auth(developer.token))
      .send({ displayName: 'Engelli' });
    expect(blockedWrite.status).toBe(403);
    expect(
      await prisma.auditLog.count({
        where: {
          entityId: developer.profileId,
          action: AuditAction.DEVELOPER_PROFILE_DEACTIVATED,
        },
      }),
    ).toBe(1);

    const adminList = await http()
      .get('/api/v1/admin/developers')
      .query({ isActive: 'false', profileType: 'CONTRACTOR' })
      .set(auth(admin.token));
    expect(ids(adminList)).toContain(developer.profileId);
    const adminDetail = await http()
      .get(`/api/v1/admin/developers/${developer.profileId}`)
      .set(auth(admin.token));
    expect(adminDetail.status).toBe(200);
    expect(nested(data(adminDetail).managementEvents).total).toBe(1);
    const adminSummary = await http()
      .get('/api/v1/admin/developers/summary')
      .set(auth(admin.token));
    expect(nested(data(adminSummary).types).CONTRACTOR).toBeDefined();
    expect(data(adminSummary).created).toBeNull();
    const developerSeries = await http()
      .get('/api/v1/admin/developers/summary')
      .query(todayRange())
      .set(auth(admin.token));
    expect(nested(data(developerSeries).created).total).toBe(
      await prisma.developerProfile.count({
        where: { createdAt: rangeWhere(todayRange()) },
      }),
    );
    expect(data(adminSummary).createdByType).toBeNull();
    const byType = nested(data(developerSeries).createdByType);
    for (const profileType of [
      DeveloperProfileType.CONTRACTOR,
      DeveloperProfileType.CONSTRUCTION_COMPANY,
    ]) {
      expect(nested(byType[profileType]).total).toBe(
        await prisma.developerProfile.count({
          where: { profileType, createdAt: rangeWhere(todayRange()) },
        }),
      );
    }
    expect(
      Number(nested(byType.CONTRACTOR).total) +
        Number(nested(byType.CONSTRUCTION_COMPANY).total),
    ).toBe(nested(data(developerSeries).created).total);
    // City distribution counts every profile once, by its stored city.
    const cities = nested(data(adminSummary).cities);
    const cityItems = cities.items as Array<{
      city: string;
      count: number;
      types: Record<string, number>;
    }>;
    const grouped = await prisma.developerProfile.groupBy({
      by: ['city'],
      _count: { _all: true },
    });
    const named = grouped.filter((row) => row.city.trim().length > 0);
    const blank = grouped
      .filter((row) => row.city.trim().length === 0)
      .reduce((sum, row) => sum + row._count._all, 0);
    expect(
      cityItems.reduce((sum, item) => sum + item.count, 0) +
        Number(cities.otherCount) +
        Number(cities.blankCount),
    ).toBe(await prisma.developerProfile.count());
    expect(cities.blankCount).toBe(blank);
    expect(cities.distinctCount).toBe(named.length);
    for (const item of cityItems) {
      expect(item.types.CONTRACTOR + item.types.CONSTRUCTION_COMPANY).toBe(
        item.count,
      );
      expect(item.count).toBe(
        await prisma.developerProfile.count({ where: { city: item.city } }),
      );
    }
    const developerCity = await prisma.developerProfile.findUniqueOrThrow({
      where: { id: developer.profileId },
      select: { city: true },
    });
    const ownCity = cityItems.find((item) => item.city === developerCity.city);
    if (ownCity) {
      expect(ownCity.types.CONTRACTOR).toBe(
        await prisma.developerProfile.count({
          where: { city: developerCity.city, profileType: 'CONTRACTOR' },
        }),
      );
    }
    expect(
      (await http().get('/api/v1/admin/developers').set(auth(user.token)))
        .status,
    ).toBe(403);
  });

  it('drafts, derives, publishes, filters, and moderates housing projects', async () => {
    const developer = await createDeveloper(
      DeveloperProfileType.CONSTRUCTION_COMPANY,
    );
    const other = await createDeveloper();
    const user = await createAccount();
    const admin = await createAccount(Role.ADMIN);
    const city = unique('ProjeSehir');

    expect((await projectDraft(user.token)).status).toBe(403);
    const draft = await projectDraft(developer.token, { cityName: city });
    expect(draft.status).toBe(201);
    const id = text(data(draft).id);
    expect(data(draft).status).toBe('DRAFT');
    expect(data(draft).publicationProblems).toEqual(['unitTypes', 'images']);

    const notReady = await http()
      .post(`/api/v1/projects/${id}/publish`)
      .set(auth(developer.token));
    expect(notReady.status).toBe(400);
    expect(data(notReady).message).toEqual([
      'unitTypes is required',
      'images is required',
    ]);

    const badUnit = await addUnit(developer.token, id, {
      availableUnits: 30,
    });
    expect(badUnit.status).toBe(400);
    const totalsInput = await http()
      .patch(`/api/v1/projects/${id}`)
      .set(auth(developer.token))
      .send({ totalUnits: 999 });
    expect(totalsInput.status).toBe(400);

    expect((await addUnit(developer.token, id)).status).toBe(201);
    const second = await addUnit(developer.token, id, {
      name: '3+1 Daire',
      rooms: 3,
      totalUnits: 10,
      availableUnits: 2,
      minPrice: '3000000',
      maxPrice: '3500000',
    });
    expect(second.status).toBe(201);
    expect(data(second).totalUnits).toBe(30);
    expect(data(second).startingPrice).toBe('1000000.00');
    const unitTypes = data(second).unitTypes as Array<Record<string, unknown>>;
    const cheapUnit = text(unitTypes[0].id);

    const repriced = await http()
      .patch(`/api/v1/projects/${id}/unit-types/${cheapUnit}`)
      .set(auth(developer.token))
      .send({ minPrice: '1200000' });
    expect(repriced.status).toBe(200);
    expect(data(repriced).startingPrice).toBe('1200000.00');

    const otherEdit = await http()
      .patch(`/api/v1/projects/${id}`)
      .set(auth(other.token))
      .send({ name: 'Baskasinin Projesi' });
    expect(otherEdit.status).toBe(404);

    const image = await uploadProjectImage(developer.token, id);
    expect(image.status).toBe(201);
    expect(nested(data(image)).isCover).toBe(true);
    const plan = await http()
      .post(`/api/v1/projects/${id}/unit-types/${cheapUnit}/floor-plans`)
      .set(auth(developer.token))
      .attach('file', jpeg, {
        filename: 'plan.jpg',
        contentType: 'image/jpeg',
      });
    expect(plan.status).toBe(201);
    const imageFileId = text(data(image).url).split('/').pop()!;
    const planFileId = text(data(plan).url).split('/').pop()!;

    // Drafts stay private, including their files.
    expect((await http().get(`/api/v1/projects/${id}`)).status).toBe(404);
    expect((await http().get(`/api/v1/files/${imageFileId}`)).status).toBe(404);
    expect(
      (
        await http()
          .get(`/api/v1/projects/me/files/${planFileId}`)
          .set(auth(developer.token))
      ).status,
    ).toBe(200);
    expect(
      (
        await http()
          .get(`/api/v1/projects/me/files/${planFileId}`)
          .set(auth(other.token))
      ).status,
    ).toBe(404);

    await confirmProject(developer.token, id);
    const published = await http()
      .post(`/api/v1/projects/${id}/publish`)
      .set(auth(developer.token));
    expect(published.status).toBe(201);
    expect(data(published).status).toBe('ACTIVE');
    const publishedAt = data(published).publishedAt;
    const republished = await http()
      .post(`/api/v1/projects/${id}/publish`)
      .set(auth(developer.token));
    expect(republished.status).toBe(201);
    expect(data(republished).publishedAt).toBe(publishedAt);

    expect((await http().get(`/api/v1/files/${imageFileId}`)).status).toBe(200);
    expect((await http().get(`/api/v1/files/${planFileId}`)).status).toBe(200);
    const detail = await http().get(`/api/v1/projects/${id}`);
    expect(detail.status).toBe(200);
    expect(nested(data(detail).developer).profileType).toBe(
      'CONSTRUCTION_COMPANY',
    );
    expect((data(detail).unitTypes as unknown[]).length).toBe(2);

    // rooms and price must match on the same unit type.
    const sameUnit = await http()
      .get('/api/v1/projects')
      .query({ city, rooms: 2, minPrice: '3000000' });
    const matchUnit = await http()
      .get('/api/v1/projects')
      .query({ city, rooms: 3, minPrice: '3000000' });
    const cheapMatch = await http()
      .get('/api/v1/projects')
      .query({ city, rooms: 2, maxPrice: '1300000' });
    expect(ids(sameUnit)).not.toContain(id);
    expect(ids(matchUnit)).toContain(id);
    expect(ids(cheapMatch)).toContain(id);
    const typed = await http()
      .get('/api/v1/projects')
      .query({ city, developerType: 'CONTRACTOR' });
    expect(ids(typed)).not.toContain(id);

    const unpriced = await publishedProject(
      developer.token,
      { cityName: city, name: 'Fiyatsiz Proje' },
      { minPrice: null, maxPrice: null },
    );
    const sorted = await http()
      .get('/api/v1/projects')
      .query({ city, sort: 'price_asc' });
    expect(ids(sorted)).toEqual([id, unpriced]);
    const sortedDesc = await http()
      .get('/api/v1/projects')
      .query({ city, sort: 'price_desc' });
    expect(ids(sortedDesc)).toEqual([id, unpriced]);
    const oldest = await http()
      .get('/api/v1/projects')
      .query({ city, sort: 'oldest' });
    expect(ids(oldest)).toEqual([id, unpriced]);
    const newestFirst = await http().get('/api/v1/projects').query({ city });
    expect(ids(newestFirst)).toEqual([unpriced, id]);

    // Amenities must all be declared; unknown values are rejected.
    const bothAmenities = await http()
      .get('/api/v1/projects')
      .query({ city, amenities: 'SECURITY,GREEN_AREA' });
    expect(ids(bothAmenities).sort()).toEqual([id, unpriced].sort());
    const missingAmenity = await http()
      .get('/api/v1/projects')
      .query({ city, amenities: 'SECURITY,GYM' });
    expect(ids(missingAmenity)).toEqual([]);
    expect(
      (
        await http()
          .get('/api/v1/projects')
          .query({ city, amenities: 'HELIPAD' })
      ).status,
    ).toBe(400);

    // Neighborhood is matched by name and needs a district.
    const hood = await http()
      .get('/api/v1/projects')
      .query({ city, district: 'Selcuklu', neighborhood: 'yazir' });
    expect(ids(hood).sort()).toEqual([id, unpriced].sort());
    const otherHood = await http()
      .get('/api/v1/projects')
      .query({ city, district: 'Selcuklu', neighborhood: 'Bosna' });
    expect(ids(otherHood)).toEqual([]);
    expect(
      (
        await http()
          .get('/api/v1/projects')
          .query({ city, neighborhood: 'Yazir' })
      ).status,
    ).toBe(400);

    // Public statistics count live projects and the completed ones among them.
    await prisma.project.update({
      where: { id: unpriced },
      data: { constructionStatus: 'COMPLETED' },
    });
    const publicProfile = await http().get(
      `/api/v1/developers/${developer.slug}`,
    );
    expect(publicProfile.status).toBe(200);
    expect(data(publicProfile).statistics).toEqual({
      activeProjects: 2,
      completedProjects: 1,
      publishedProperties: 0,
    });
    expect(data(publicProfile).taxNumber).toBeUndefined();
    expect(data(publicProfile).contractorLicenseNumber).toBeUndefined();
    expect(data(publicProfile).legalName).toBeUndefined();
    await prisma.project.update({
      where: { id: unpriced },
      data: { constructionStatus: 'UNDER_CONSTRUCTION' },
    });

    const lastImage = await http()
      .delete(`/api/v1/projects/${id}/images/${text(data(image).id)}`)
      .set(auth(developer.token));
    expect(lastImage.status).toBe(409);

    const inactive = await http()
      .patch(`/api/v1/projects/${id}/status`)
      .set(auth(developer.token))
      .send({ status: 'INACTIVE' });
    expect(inactive.status).toBe(200);
    expect((await http().get(`/api/v1/projects/${id}`)).status).toBe(404);
    const toDraft = await http()
      .patch(`/api/v1/projects/${id}/status`)
      .set(auth(developer.token))
      .send({ status: 'DRAFT' });
    expect(toDraft.status).toBe(400);
    expect(
      (
        await http()
          .patch(`/api/v1/projects/${id}/status`)
          .set(auth(developer.token))
          .send({ status: 'ACTIVE' })
      ).status,
    ).toBe(200);

    const blocked = await http()
      .patch(`/api/v1/admin/projects/${id}/moderation`)
      .set(auth(admin.token))
      .send({ moderationStatus: 'BLOCKED', reason: 'Yaniltici gorsel' });
    const blockedAgain = await http()
      .patch(`/api/v1/admin/projects/${id}/moderation`)
      .set(auth(admin.token))
      .send({ moderationStatus: 'BLOCKED', reason: 'Yaniltici gorsel' });
    expect(blocked.status).toBe(200);
    expect(data(blocked).publiclyVisible).toBe(false);
    expect(blockedAgain.status).toBe(200);
    expect(
      await prisma.auditLog.count({
        where: { entityId: id, action: AuditAction.PROJECT_MODERATION_BLOCKED },
      }),
    ).toBe(1);
    expect((await http().get(`/api/v1/projects/${id}`)).status).toBe(404);
    const mine = await http()
      .get(`/api/v1/projects/me/${id}`)
      .set(auth(developer.token));
    expect(data(mine).visibilityReasons).toEqual(['MODERATION_BLOCKED']);
    const allowed = await http()
      .patch(`/api/v1/admin/projects/${id}/moderation`)
      .set(auth(admin.token))
      .send({ moderationStatus: 'ALLOWED', reason: 'Duzeltildi' });
    expect(data(allowed).publiclyVisible).toBe(true);

    const adminList = await http()
      .get('/api/v1/admin/projects')
      .query({ developerProfileId: developer.profileId })
      .set(auth(admin.token));
    expect(ids(adminList).sort()).toEqual([id, unpriced].sort());

    // Owner list: city/district filters, creation-date sort, construction split.
    const elsewhere = await projectDraft(developer.token, {
      cityName: unique('DigerSehir'),
      constructionStatus: 'COMPLETED',
    });
    expect(elsewhere.status).toBe(201);
    const elsewhereId = text(data(elsewhere).id);
    const byCity = await http()
      .get('/api/v1/projects/me')
      .query({ cityId: text(data(draft).cityId), sort: 'oldest' })
      .set(auth(developer.token));
    expect(byCity.status).toBe(200);
    expect(ids(byCity)).toEqual([id, unpriced]);
    const byDistrict = await http()
      .get('/api/v1/projects/me')
      .query({ districtId: text(data(elsewhere).districtId) })
      .set(auth(developer.token));
    expect(ids(byDistrict)).toEqual([elsewhereId]);
    const newest = await http()
      .get('/api/v1/projects/me')
      .query({ sort: 'newest' })
      .set(auth(developer.token));
    expect(ids(newest)[0]).toBe(elsewhereId);
    const badSort = await http()
      .get('/api/v1/projects/me')
      .query({ sort: 'price_asc' })
      .set(auth(developer.token));
    expect(badSort.status).toBe(400);
    const otherCity = await http()
      .get('/api/v1/projects/me')
      .query({ cityId: text(data(draft).cityId) })
      .set(auth(other.token));
    expect(ids(otherCity)).toEqual([]);
    const ownerSummary = await http()
      .get('/api/v1/projects/me/summary')
      .set(auth(developer.token));
    expect(ownerSummary.status).toBe(200);
    expect(data(ownerSummary).construction).toEqual({
      PLANNED: 0,
      UNDER_CONSTRUCTION: 2,
      COMPLETED: 1,
      UNSET: 0,
    });
    expect(data(ownerSummary).total).toBe(3);
    const adminDetail = await http()
      .get(`/api/v1/admin/projects/${id}`)
      .set(auth(admin.token));
    expect(nested(data(adminDetail).managementEvents).total).toBe(2);
    const adminSummary = await http()
      .get('/api/v1/admin/projects/summary')
      .set(auth(admin.token));
    expect(nested(data(adminSummary).statuses).ACTIVE).toBeGreaterThanOrEqual(
      2,
    );
    const projectSeries = await http()
      .get('/api/v1/admin/projects/summary')
      .query(todayRange())
      .set(auth(admin.token));
    // Soft-deleted projects still count as created in the period.
    expect(nested(data(projectSeries).created).total).toBe(
      await prisma.project.count({
        where: { createdAt: rangeWhere(todayRange()) },
      }),
    );

    // The account behind the project switches public visibility off too.
    await prisma.user.update({
      where: { id: developer.userId },
      data: { isActive: false },
    });
    expect((await http().get(`/api/v1/projects/${id}`)).status).toBe(404);
    await prisma.user.update({
      where: { id: developer.userId },
      data: { isActive: true },
    });
  });

  it('keeps new roles through token refresh, enforces RBAC, and allows one open application across types', async () => {
    for (const type of [
      DeveloperProfileType.CONTRACTOR,
      DeveloperProfileType.CONSTRUCTION_COMPANY,
    ]) {
      const developer = await createDeveloper(type);
      const login = await http()
        .post('/api/v1/auth/login')
        .set('Origin', origin)
        .send({ email: developer.email, password });
      expect(nested(data(login).user).role).toBe(type);
      const cookie = setCookies(login);
      const refreshed = await http()
        .post('/api/v1/auth/refresh')
        .set('Origin', origin)
        .set('Cookie', cookie);
      expect(refreshed.status).toBe(200);
      const token = text(data(refreshed).accessToken);
      expect(
        (await http().get('/api/v1/developers/me').set(auth(token))).status,
      ).toBe(200);
      expect(
        (await http().get('/api/v1/projects/me').set(auth(token))).status,
      ).toBe(200);
      expect(
        (await http().get('/api/v1/developer-properties/me').set(auth(token)))
          .status,
      ).toBe(200);
      for (const forbidden of [
        '/api/v1/admin/users',
        '/api/v1/admin/projects',
        '/api/v1/agents/me',
      ]) {
        expect((await http().get(forbidden).set(auth(token))).status).toBe(403);
      }
      expect(
        (
          await http()
            .post('/api/v1/professional-applications')
            .set(auth(token))
            .send(applicationBody({ applicationType: 'AGENT' }))
        ).status,
      ).toBe(403);
    }

    const user = await createAccount();
    const agent = await createAccount(Role.AGENT);
    for (const token of [user.token, agent.token]) {
      for (const path of [
        '/api/v1/developers/me',
        '/api/v1/projects/me',
        '/api/v1/developer-properties/me',
      ]) {
        expect((await http().get(path).set(auth(token))).status).toBe(403);
      }
    }

    // Two different types at once: the one-open-application rule wins.
    const racer = await createAccount();
    const race = await Promise.all([
      http()
        .post('/api/v1/professional-applications')
        .set(auth(racer.token))
        .send(
          applicationBody({
            applicationType: 'CONTRACTOR',
            contractorLicenseNumber: 'YB-42/1',
          }),
        ),
      http()
        .post('/api/v1/professional-applications')
        .set(auth(racer.token))
        .send(
          applicationBody({
            applicationType: 'CONSTRUCTION_COMPANY',
            companyName: 'Yarış İnşaat',
            contractorLicenseNumber: 'YB-42/2',
          }),
        ),
    ]);
    expect(race.map((response) => response.status).sort()).toEqual([201, 409]);
    expect(
      await prisma.agentApplication.count({ where: { userId: racer.userId } }),
    ).toBe(1);
  });

  it('shows the linked project card fields on the public listing detail only while the project is public', async () => {
    const developer = await createDeveloper();
    const other = await createDeveloper();
    const first = await publishedProject(developer.token);
    const second = await publishedProject(developer.token, {
      name: 'Ikinci Etap Evleri',
      cityName: 'Ankara',
    });
    const foreign = await publishedProject(other.token);

    const created = await developerListing(developer.token, {
      projectId: first,
    });
    expect(created.status).toBe(201);
    const listingId = text(data(created).id);
    expect((await publishListing(developer.token, listingId)).status).toBe(201);

    const linked = async () => {
      const response = await http().get(`/api/v1/properties/${listingId}`);
      expect(response.status).toBe(200);
      return data(response).project;
    };
    const patchLink = (projectId: string | null) =>
      http()
        .patch(`/api/v1/developer-properties/${listingId}`)
        .set(auth(developer.token))
        .send({ projectId });

    // Linked: exactly the public card fields, and the cover file opens.
    const card = nested(await linked());
    expect(card).toEqual({
      id: first,
      name: 'Yazir Park Evleri',
      city: 'Konya',
      district: 'Selcuklu',
      coverImageUrl: expect.stringMatching(/^\/api\/v1\/files\//) as unknown,
    });
    expect((await http().get(text(card.coverImageUrl))).status).toBe(200);
    expect((await http().get(`/api/v1/projects/${first}`)).status).toBe(200);

    // The list response keeps its previous shape.
    const listed = await http().get(
      `/api/v1/developers/${developer.slug}/properties`,
    );
    expect(listItems(listed)[0].project).toEqual({
      id: first,
      name: 'Yazir Park Evleri',
    });

    // Changed link; another profile's project is still refused.
    expect((await patchLink(second)).status).toBe(200);
    expect(await linked()).toMatchObject({
      id: second,
      name: 'Ikinci Etap Evleri',
      city: 'Ankara',
    });
    expect((await patchLink(foreign)).status).toBe(404);
    expect(nested(await linked()).id).toBe(second);

    // No usable image: the card stays, without a cover.
    await prisma.projectImage.updateMany({
      where: { projectId: second },
      data: { deletedAt: new Date() },
    });
    expect(await linked()).toMatchObject({ id: second, coverImageUrl: null });

    // Unpublished, blocked, and deleted projects leak nothing.
    for (const hidden of [
      { status: 'INACTIVE' },
      { status: 'DRAFT' },
      { moderationStatus: 'BLOCKED' },
      { deletedAt: new Date() },
    ] as const) {
      await prisma.project.update({ where: { id: second }, data: hidden });
      expect(await linked()).toBeNull();
      await prisma.project.update({
        where: { id: second },
        data: {
          status: 'ACTIVE',
          moderationStatus: 'ALLOWED',
          deletedAt: null,
        },
      });
      expect(nested(await linked()).id).toBe(second);
    }

    // Removed link.
    expect((await patchLink(null)).status).toBe(200);
    expect(await linked()).toBeNull();
  });

  it('keeps developer listings on the Property flows with a same-profile project link', async () => {
    const developer = await createDeveloper();
    const other = await createDeveloper();
    const agent = await createAccount(Role.AGENT);
    const user = await createAccount();
    const projectId = await publishedProject(developer.token);
    const otherProject = await publishedProject(other.token);

    const foreign = await developerListing(developer.token, {
      projectId: otherProject,
    });
    expect(foreign.status).toBe(404);
    const userWithProject = await http()
      .post('/api/v1/user-properties')
      .set(auth(user.token))
      .send({ title: 'Bireysel ilan basligi', projectId });
    expect(userWithProject.status).toBe(400);
    expect(
      (
        await http()
          .post('/api/v1/developer-properties')
          .set(auth(agent.token))
          .send({ title: 'Emlakci deneme' })
      ).status,
    ).toBe(403);

    const created = await developerListing(developer.token, { projectId });
    expect(created.status).toBe(201);
    const listingId = text(data(created).id);
    expect(data(created).sellerType).toBe('DEVELOPER');
    expect(data(created).projectId).toBe(projectId);
    const published = await publishListing(developer.token, listingId);
    expect(published.status).toBe(201);
    expect(data(published).status).toBe('ACTIVE');

    const detail = await http().get(`/api/v1/properties/${listingId}`);
    expect(detail.status).toBe(200);
    expect(data(detail).sellerType).toBe('DEVELOPER');
    expect(data(detail).sellerProfileType).toBe('CONTRACTOR');
    expect(nested(data(detail).developer).slug).toBe(developer.slug);
    expect(nested(data(detail).project).id).toBe(projectId);
    expect(data(detail).agent).toBeNull();

    // A hidden project hides only the link: the listing itself stays public.
    const projectAdmin = await createAccount(Role.ADMIN);
    const listingProject = async () => {
      const response = await http().get(`/api/v1/properties/${listingId}`);
      expect(response.status).toBe(200);
      return data(response).project;
    };
    expect(
      (
        await http()
          .patch(`/api/v1/projects/${projectId}/status`)
          .set(auth(developer.token))
          .send({ status: 'INACTIVE' })
      ).status,
    ).toBe(200);
    expect(await listingProject()).toBeNull();
    expect(
      (
        await http()
          .patch(`/api/v1/projects/${projectId}/status`)
          .set(auth(developer.token))
          .send({ status: 'ACTIVE' })
      ).status,
    ).toBe(200);
    expect(nested(await listingProject()).id).toBe(projectId);
    const moderate = (moderationStatus: string) =>
      http()
        .patch(`/api/v1/admin/projects/${projectId}/moderation`)
        .set(auth(projectAdmin.token))
        .send({ moderationStatus, reason: 'Kabul kontrolu' });
    expect((await moderate('BLOCKED')).status).toBe(200);
    expect(await listingProject()).toBeNull();
    expect(
      (await prisma.property.findUniqueOrThrow({ where: { id: listingId } }))
        .projectId,
    ).toBe(projectId);
    expect((await moderate('ALLOWED')).status).toBe(200);
    expect(nested(await listingProject()).id).toBe(projectId);

    const contractors = await http()
      .get('/api/v1/properties')
      .query({ sellerType: 'CONTRACTOR', search: 'Projeden 2+1' });
    const companies = await http()
      .get('/api/v1/properties')
      .query({ sellerType: 'CONSTRUCTION_COMPANY', search: 'Projeden 2+1' });
    expect(ids(contractors)).toContain(listingId);
    expect(ids(companies)).not.toContain(listingId);
    const projectListings = await http().get(
      `/api/v1/projects/${projectId}/properties`,
    );
    expect(ids(projectListings)).toEqual([listingId]);
    const profileListings = await http().get(
      `/api/v1/developers/${developer.slug}/properties`,
    );
    expect(ids(profileListings)).toEqual([listingId]);

    const otherPatch = await http()
      .patch(`/api/v1/developer-properties/${listingId}`)
      .set(auth(other.token))
      .send({ title: 'Baskasi duzenledi' });
    expect(otherPatch.status).toBe(404);
    const unlink = await http()
      .patch(`/api/v1/developer-properties/${listingId}`)
      .set(auth(developer.token))
      .send({ projectId: null });
    expect(unlink.status).toBe(200);
    expect(data(unlink).projectId).toBeNull();
    const relink = await http()
      .patch(`/api/v1/developer-properties/${listingId}`)
      .set(auth(developer.token))
      .send({ projectId });
    expect(data(relink).projectId).toBe(projectId);

    // Showcases: properties and projects, at most four each.
    const tooMany = await http()
      .put('/api/v1/developers/me/showcase/projects')
      .set(auth(developer.token))
      .send({
        projectIds: [
          projectId,
          otherProject,
          projectId,
          otherProject,
          projectId,
        ],
      });
    expect(tooMany.status).toBe(400);
    const foreignShowcase = await http()
      .put('/api/v1/developers/me/showcase/projects')
      .set(auth(developer.token))
      .send({ projectIds: [otherProject] });
    expect(foreignShowcase.status).toBe(404);
    expect(
      (
        await http()
          .put('/api/v1/developers/me/showcase/projects')
          .set(auth(developer.token))
          .send({ projectIds: [projectId] })
      ).status,
    ).toBe(200);
    expect(
      (
        await http()
          .put('/api/v1/developers/me/showcase/properties')
          .set(auth(developer.token))
          .send({ propertyIds: [listingId] })
      ).status,
    ).toBe(200);
    const showcase = await http().get(
      `/api/v1/developers/${developer.slug}/showcase`,
    );
    expect(showcase.status).toBe(200);
    expect((data(showcase).projects as unknown[]).length).toBe(1);
    expect((data(showcase).properties as unknown[]).length).toBe(1);

    // Favorites follow the public predicate.
    const favorite = await http()
      .post(`/api/v1/favorites/projects/${projectId}`)
      .set(auth(user.token));
    expect(favorite.status).toBe(200);
    const favorites = await http()
      .get('/api/v1/favorites/projects')
      .set(auth(user.token));
    expect(ids(favorites)).toEqual([projectId]);
    const draftProject = await projectDraft(developer.token);
    expect(
      (
        await http()
          .post(`/api/v1/favorites/projects/${text(data(draftProject).id)}`)
          .set(auth(user.token))
      ).status,
    ).toBe(404);

    // Owner soft delete unlinks listings and clears the project showcase.
    const removed = await http()
      .delete(`/api/v1/projects/${projectId}`)
      .set(auth(developer.token));
    expect(removed.status).toBe(200);
    expect(data(removed).unlinkedProperties).toBe(1);
    const listing = await prisma.property.findUniqueOrThrow({
      where: { id: listingId },
    });
    expect(listing.projectId).toBeNull();
    expect(listing.deletedAt).toBeNull();
    expect(
      await prisma.developerShowcaseProject.count({ where: { projectId } }),
    ).toBe(0);
    expect(
      data(await http().get('/api/v1/favorites/projects').set(auth(user.token)))
        .total,
    ).toBe(0);

    const admin = await createAccount(Role.ADMIN);
    const adminDelete = await http()
      .delete(`/api/v1/admin/projects/${otherProject}`)
      .set(auth(admin.token))
      .send({ reason: 'Sahte proje' });
    expect(adminDelete.status).toBe(200);
    expect(
      await prisma.auditLog.count({
        where: {
          entityId: otherProject,
          action: AuditAction.PROJECT_DELETED_BY_ADMIN,
        },
      }),
    ).toBe(1);

    const adminProperties = await http()
      .get('/api/v1/admin/properties')
      .query({
        sellerType: 'DEVELOPER',
        developerProfileId: developer.profileId,
      })
      .set(auth(admin.token));
    expect(ids(adminProperties)).toEqual([listingId]);
    expect(nested(listItems(adminProperties)[0].developer).profileType).toBe(
      'CONTRACTOR',
    );
    const users = await http()
      .get('/api/v1/admin/users')
      .query({ role: 'CONTRACTOR', email: developer.email })
      .set(auth(admin.token));
    expect(ids(users)).toEqual([developer.userId]);
    const usersSummary = await http()
      .get('/api/v1/admin/users/summary')
      .set(auth(admin.token));
    expect(nested(data(usersSummary).roles).CONTRACTOR).toBeDefined();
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

function listItems(response: Response) {
  const value = data(response).items;
  return Array.isArray(value) ? value.map((item) => nested(item)) : [];
}

function ids(response: Response) {
  return listItems(response).map((item) => text(item.id));
}

function text(value: unknown) {
  return typeof value === 'string' ? value : '';
}

function todayRange() {
  const day = new Date().toISOString().slice(0, 10);
  return { createdFrom: day, createdTo: day, bucket: 'day' as const };
}

function rangeWhere(range: { createdFrom: string; createdTo: string }) {
  return {
    gte: new Date(`${range.createdFrom}T00:00:00.000Z`),
    lte: new Date(`${range.createdTo}T23:59:59.999Z`),
  };
}

function setCookies(response: Response) {
  const raw: unknown = response.headers['set-cookie'];
  const lines = Array.isArray(raw)
    ? raw.filter((line): line is string => typeof line === 'string')
    : typeof raw === 'string'
      ? [raw]
      : [];

  return lines.map((line) => line.split(';')[0]).join('; ');
}
