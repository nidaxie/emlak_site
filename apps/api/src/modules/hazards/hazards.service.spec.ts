import { NotFoundException } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import { Role } from '../../generated/prisma/enums';
import { HazardsService } from './hazards.service';
import { PrismaService } from '../../database/prisma/prisma.service';
import { LocationSubjectService } from '../spatial/location-subject.service';

type Row = Record<string, unknown>;

function propertyRow(extra: Row = {}): Row {
  return {
    id: 'p1',
    status: 'ACTIVE',
    moderationStatus: 'ALLOWED',
    deletedAt: null,
    sellerType: 'INDIVIDUAL',
    latitude: new Prisma.Decimal('37.870000'),
    longitude: new Prisma.Decimal('32.490000'),
    locationStatus: 'CONFIRMED',
    addressFingerprint: 'fp',
    confirmedAddressFingerprint: 'fp',
    neighborhoodId: null,
    ownerUser: { id: 'owner', isActive: true },
    agentProfile: null,
    developerProfile: null,
    ...extra,
  };
}

describe('HazardsService', () => {
  let service: HazardsService;
  let prisma: {
    $queryRaw: jest.Mock;
    property: { findUnique: jest.Mock };
  };

  beforeEach(() => {
    prisma = {
      $queryRaw: jest.fn().mockResolvedValue([]),
      property: { findUnique: jest.fn() },
    };
    const subjects = new LocationSubjectService(
      prisma as unknown as PrismaService,
    );
    service = new HazardsService(prisma as unknown as PrismaService, subjects);
  });

  it('doğrulanmamış konumda analiz yapmaz (INSUFFICIENT_DATA)', async () => {
    prisma.property.findUnique.mockResolvedValueOnce(
      propertyRow({ locationStatus: 'GEOCODED' }),
    );

    const result = await service.getPropertyHazards('p1');

    expect(result.status).toBe('INSUFFICIENT_DATA');
    expect(result.nearestFault).toBeNull();
    expect(result.nearbyEarthquakes).toEqual([]);
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
  });

  it('ilan bulunamazsa NotFoundException fırlatır', async () => {
    prisma.property.findUnique.mockResolvedValueOnce(null);

    await expect(service.getPropertyHazards('missing-id')).rejects.toThrow(
      NotFoundException,
    );
  });

  it.each([
    ['taslak', { status: 'DRAFT' }],
    ['pasif', { status: 'INACTIVE' }],
    ['silinmiş', { deletedAt: new Date() }],
    ['moderasyonla engellenmiş', { moderationStatus: 'BLOCKED' }],
    ['hesabı askıda', { ownerUser: { id: 'owner', isActive: false } }],
  ])('%s ilanı anonim kullanıcıya 404 döndürür', async (_label, extra) => {
    prisma.property.findUnique.mockResolvedValueOnce(propertyRow(extra));

    await expect(service.getPropertyHazards('p1')).rejects.toThrow(
      NotFoundException,
    );
    await expect(
      service.getPropertyHazards('p1', { id: 'other', role: Role.USER }),
    ).rejects.toThrow(NotFoundException);
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
  });

  it('kamuya açık olmayan ilanı sahibine ve ADMIN e gösterir', async () => {
    prisma.property.findUnique.mockResolvedValue(
      propertyRow({ status: 'DRAFT' }),
    );

    const owner = await service.getPropertyHazards('p1', {
      id: 'owner',
      role: Role.USER,
    });
    const admin = await service.getPropertyHazards('p1', {
      id: 'admin',
      role: Role.ADMIN,
    });

    expect(owner.status).toBeDefined();
    expect(admin.status).toBeDefined();
    expect(prisma.$queryRaw).toHaveBeenCalled();
  });
});
