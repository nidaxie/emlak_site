import { ServiceUnavailableException } from '@nestjs/common';
import { PrismaService } from '../database/prisma/prisma.service';
import { HealthService } from './health.service';

describe('HealthService', () => {
  const prisma = {
    $queryRaw: jest.fn(),
  };

  const service = new HealthService(prisma as unknown as PrismaService);

  beforeEach(() => {
    jest.resetAllMocks();
  });

  it('returns ok when the database and PostGIS are reachable', async () => {
    prisma.$queryRaw
      .mockResolvedValueOnce([{ ok: 1 }])
      .mockResolvedValueOnce([{ extname: 'postgis' }]);

    await expect(service.check()).resolves.toEqual({
      status: 'ok',
      checks: {
        database: 'up',
        postgis: 'up',
      },
    });
  });

  it('reports unavailable when the database connection fails', async () => {
    prisma.$queryRaw.mockRejectedValueOnce(new Error('connect ECONNREFUSED'));

    await expect(service.check()).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
  });

  it('reports unavailable when PostGIS is missing', async () => {
    prisma.$queryRaw
      .mockResolvedValueOnce([{ ok: 1 }])
      .mockResolvedValueOnce([]);

    await expect(service.check()).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
  });

  describe('ready', () => {
    const live = () =>
      prisma.$queryRaw
        .mockResolvedValueOnce([{ ok: 1 }])
        .mockResolvedValueOnce([{ extname: 'postgis' }]);

    it('is ok when country, province and district boundaries cover the catalog', async () => {
      live().mockResolvedValueOnce([
        { country: true, cities: true, districts: true },
      ]);
      await expect(service.ready()).resolves.toEqual({
        status: 'ok',
        checks: { database: 'up', postgis: 'up', locationBoundaries: 'up' },
      });
    });

    it.each([
      [
        'district data missing',
        { country: true, cities: true, districts: false },
      ],
      [
        'province data missing',
        { country: true, cities: false, districts: true },
      ],
      [
        'country data missing',
        { country: false, cities: true, districts: true },
      ],
    ])('is degraded, not failed, when %s', async (_name, row) => {
      live().mockResolvedValueOnce([row]);
      await expect(service.ready()).resolves.toEqual({
        status: 'degraded',
        checks: { database: 'up', postgis: 'up', locationBoundaries: 'down' },
      });
    });

    it('is degraded when the boundary query fails', async () => {
      live().mockRejectedValueOnce(new Error('relation does not exist'));
      await expect(service.ready()).resolves.toMatchObject({
        status: 'degraded',
        checks: { locationBoundaries: 'down' },
      });
    });
  });
});
