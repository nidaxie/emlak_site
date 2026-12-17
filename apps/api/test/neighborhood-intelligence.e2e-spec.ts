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

// Güvenli Muhit boundary map (recovered GET /neighborhood-intelligence/boundaries).
// Rows are created under the pilot city/districts in emlak_test only and are
// removed afterwards; districts are deleted only if this spec created them.
const password = 'password123';
const prefix = 'gm-e2e-';
const BOUNDARY_NAME = 'GmE2E Sinirli';
const MISSING_NAME = 'GmE2E Sinirsiz';

describe('Neighborhood intelligence boundaries (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let origin = '';
  let sequence = 0;
  const createdDistrictIds: string[] = [];
  const neighborhoodIds: string[] = [];
  let withBoundaryId = '';
  let missingId = '';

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

    const city = await prisma.city.upsert({
      where: { name: 'Konya' },
      update: {},
      create: { name: 'Konya', sourceId: TEST_CATALOG_SOURCE_ID },
    });
    const district = async (name: string) => {
      const existing = await prisma.district.findUnique({
        where: { cityId_name: { cityId: city.id, name } },
      });
      if (existing) return existing;
      const created = await prisma.district.create({
        data: { cityId: city.id, name, sourceId: TEST_CATALOG_SOURCE_ID },
      });
      createdDistrictIds.push(created.id);
      return created;
    };
    const karatay = await district('Karatay');
    const meram = await district('Meram');

    const withBoundary = await prisma.neighborhood.upsert({
      where: {
        districtId_name: { districtId: karatay.id, name: BOUNDARY_NAME },
      },
      update: {},
      create: {
        districtId: karatay.id,
        name: BOUNDARY_NAME,
        sourceId: TEST_CATALOG_SOURCE_ID,
      },
    });
    const missing = await prisma.neighborhood.upsert({
      where: { districtId_name: { districtId: meram.id, name: MISSING_NAME } },
      update: {},
      create: {
        districtId: meram.id,
        name: MISSING_NAME,
        sourceId: TEST_CATALOG_SOURCE_ID,
      },
    });
    withBoundaryId = withBoundary.id;
    missingId = missing.id;
    neighborhoodIds.push(withBoundaryId, missingId);

    await prisma.$executeRawUnsafe(
      `INSERT INTO neighborhood_boundaries ("neighborhoodId", "osmFeatureId", "updatedAt", geometry)
       VALUES ($1::uuid, $2, now(), ST_Multi(ST_MakeEnvelope(32.50, 37.85, 32.51, 37.86, 4326)))
       ON CONFLICT ("neighborhoodId") DO NOTHING`,
      withBoundaryId,
      `${prefix}relation/1`,
    );
    await prisma.neighborhoodAnalysis.deleteMany({
      where: { neighborhoodId: { in: neighborhoodIds } },
    });
    await prisma.neighborhoodAnalysis.create({
      data: {
        neighborhoodId: withBoundaryId,
        overallScore: 72.5,
        dataCoverage: 40,
        methodologyVersion: 'e2e-fixture',
        indicators: {},
      },
    });
  });

  afterAll(async () => {
    if (prisma) {
      await prisma.neighborhoodAnalysis.deleteMany({
        where: { neighborhoodId: { in: neighborhoodIds } },
      });
      await prisma.$executeRawUnsafe(
        `DELETE FROM neighborhood_boundaries WHERE "osmFeatureId" LIKE $1`,
        `${prefix}%`,
      );
      await prisma.neighborhood.deleteMany({
        where: { id: { in: neighborhoodIds } },
      });
      for (const id of createdDistrictIds) {
        const left = await prisma.neighborhood.count({
          where: { districtId: id },
        });
        if (left === 0) await prisma.district.delete({ where: { id } });
      }
      await prisma.user.deleteMany({
        where: { email: { startsWith: prefix } },
      });
    }
    await app?.close();
  });

  function http() {
    return request(app.getHttpServer());
  }

  async function login(role: Role) {
    sequence += 1;
    const email = `${prefix}${Date.now()}-${sequence}@example.com`;
    const registered = await http().post('/api/v1/auth/register').send({
      email,
      password,
      firstName: 'Guvenli',
      lastName: 'Muhit',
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
    return text(responseData(loggedIn).accessToken);
  }

  const path = '/api/v1/neighborhood-intelligence/boundaries';

  it('rejects anonymous and non-admin users', async () => {
    expect((await http().get(path)).status).toBe(401);
    const userToken = await login(Role.USER);
    const asUser = await http()
      .get(path)
      .set({ Authorization: `Bearer ${userToken}`, Origin: origin });
    expect(asUser.status).toBe(403);
  });

  it('returns pilot polygons, missing boundaries and stored analysis without inventing scores', async () => {
    const token = await login(Role.ADMIN);
    const response = await http()
      .get(path)
      .set({ Authorization: `Bearer ${token}`, Origin: origin });
    expect(response.status).toBe(200);
    const body = responseData(response);
    expect(body.type).toBe('FeatureCollection');

    const features = list(body.features);
    const feature = features.find(
      (item) => nested(item.properties).id === withBoundaryId,
    );
    expect(feature).toBeDefined();
    const props = nested(feature?.properties);
    expect(props.neighborhoodName).toBe(BOUNDARY_NAME);
    expect(props.districtName).toBe('Karatay');
    expect(props.overallScore).toBe(72.5);
    expect(nested(feature?.geometry).type).toBe('MultiPolygon');
    expect(
      features.some((item) => nested(item.properties).id === missingId),
    ).toBe(false);

    const neighborhoods = list(body.neighborhoods);
    const missing = neighborhoods.find((item) => item.id === missingId);
    expect(missing).toMatchObject({
      name: MISSING_NAME,
      districtName: 'Meram',
      hasBoundary: false,
      analysis: null,
    });
    const scored = neighborhoods.find((item) => item.id === withBoundaryId);
    expect(nested(scored?.analysis)).toMatchObject({
      overallScore: 72.5,
      dataCoverage: 40,
      methodologyVersion: 'e2e-fixture',
    });

    const coverage = nested(body.coverage);
    expect(coverage.totalNeighborhoods).toBe(neighborhoods.length);
    expect(coverage.boundaryCount).toBe(features.length);
    expect(coverage.missingBoundaryCount).toBe(
      neighborhoods.length - features.length,
    );
    const districts = list(coverage.districts);
    expect(districts.map((item) => item.districtName)).toEqual([
      'Karatay',
      'Meram',
      'Selçuklu',
    ]);
    expect(districts.reduce((sum, item) => sum + Number(item.total), 0)).toBe(
      neighborhoods.length,
    );
  });
});

function responseData(response: Response) {
  return nested(response.body).data
    ? nested(nested(response.body).data)
    : nested(response.body);
}

function nested(value: unknown) {
  return value && typeof value === 'object'
    ? (value as Record<string, unknown>)
    : {};
}

function list(value: unknown) {
  return Array.isArray(value) ? value.map((item) => nested(item)) : [];
}

function text(value: unknown) {
  return typeof value === 'string' ? value : '';
}
