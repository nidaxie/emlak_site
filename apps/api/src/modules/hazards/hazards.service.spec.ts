import { NotFoundException } from '@nestjs/common';
import { HazardsService } from './hazards.service';
import { PrismaService } from '../../database/prisma/prisma.service';

describe('HazardsService', () => {
  let service: HazardsService;
  let prisma: { $queryRaw: jest.Mock };

  beforeEach(() => {
    prisma = { $queryRaw: jest.fn() };
    service = new HazardsService(prisma as unknown as PrismaService);
  });

  it('koordinat yoksa INSUFFICIENT_DATA döndürür', async () => {
    prisma.$queryRaw.mockResolvedValueOnce([
      { id: 'test-id', latitude: null, longitude: null },
    ]);

    const result = await service.getPropertyHazards('test-id');

    expect(result.status).toBe('INSUFFICIENT_DATA');
    expect(result.nearestFault).toBeNull();
    expect(result.nearbyEarthquakes).toEqual([]);
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
  });

  it('ilan bulunamazsa NotFoundException fırlatır', async () => {
    prisma.$queryRaw.mockResolvedValueOnce([]);

    await expect(service.getPropertyHazards('missing-id')).rejects.toThrow(
      NotFoundException,
    );
  });
});
