import { BadRequestException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ModerationStatus, PropertyStatus } from '../../generated/prisma/enums';
import {
  adminPropertyWhere,
  cityDistribution,
  fillCounts,
  statusModerationMatrix,
} from './admin-property-query';
import { ListAdminPropertiesQueryDto } from './dto/list-properties-query.dto';
import { UpdatePropertyModerationDto } from './dto/update-property-moderation.dto';
import { UpdatePropertyDto } from './dto/update-property.dto';

function query(
  value: Partial<ListAdminPropertiesQueryDto>,
): ListAdminPropertiesQueryDto {
  return plainToInstance(ListAdminPropertiesQueryDto, value);
}

describe('admin property query', () => {
  it('combines filters with AND and keeps deleted listings out by default', () => {
    const where = adminPropertyWhere(
      query({
        status: PropertyStatus.ACTIVE,
        moderationStatus: ModerationStatus.BLOCKED,
        sellerType: 'AGENT',
        ownerUserId: '11111111-1111-4111-8111-111111111111',
      }),
    );

    expect(where.AND).toEqual(
      expect.arrayContaining([
        { deletedAt: null },
        { status: PropertyStatus.ACTIVE },
        { moderationStatus: ModerationStatus.BLOCKED },
        { sellerType: 'AGENT' },
        { ownerUserId: '11111111-1111-4111-8111-111111111111' },
      ]),
    );
  });

  it('searches a reversed full name without an unbounded term split', () => {
    const where = adminPropertyWhere(query({ search: 'Yilmaz Ayse' }));
    const or = (where.AND as Array<{ OR?: unknown[] }>).find((item) => item.OR);

    expect(or?.OR?.length).toBeLessThanOrEqual(8);
    expect(JSON.stringify(or)).toContain('Yilmaz');
    expect(JSON.stringify(or)).toContain('Ayse');
  });

  it('rejects a reversed price range', () => {
    expect(() =>
      adminPropertyWhere(query({ minPrice: '20.00', maxPrice: '10.00' })),
    ).toThrow(BadRequestException);
  });

  it('rejects a reversed creation range', () => {
    expect(() =>
      adminPropertyWhere(
        query({ createdFrom: '2026-02-02', createdTo: '2026-02-01' }),
      ),
    ).toThrow(BadRequestException);
  });

  it('keeps deleted listings in their own filter', () => {
    const where = adminPropertyWhere(query({ deleted: 'true' }));

    expect(where.AND).toEqual(
      expect.arrayContaining([{ deletedAt: { not: null } }]),
    );
  });

  it('fills missing categories with zero and keeps the status matrix complete', () => {
    expect(
      fillCounts(['ACTIVE', 'INACTIVE'] as const, [
        { key: 'ACTIVE', count: 2 },
      ]),
    ).toEqual({ ACTIVE: 2, INACTIVE: 0 });
    expect(
      statusModerationMatrix([
        {
          status: PropertyStatus.ACTIVE,
          moderationStatus: ModerationStatus.BLOCKED,
          count: 3,
        },
      ]).INACTIVE,
    ).toEqual({ allowed: 0, blocked: 0 });
    expect(
      cityDistribution(5, [
        { id: 'a', name: 'Konya', count: 4 },
        { id: 'b', name: 'Ankara', count: 1 },
      ]).otherCount,
    ).toBe(0);
  });
});

describe('property moderation dto', () => {
  it('trims the reason and rejects a short one', async () => {
    const accepted = plainToInstance(UpdatePropertyModerationDto, {
      moderationStatus: ModerationStatus.BLOCKED,
      reason: '  abc  ',
    });
    const rejected = plainToInstance(UpdatePropertyModerationDto, {
      moderationStatus: 'HIDDEN',
      reason: '  no ',
    });

    expect(accepted.reason).toBe('abc');
    expect(await validate(accepted)).toHaveLength(0);
    expect(await validate(rejected)).not.toHaveLength(0);
  });

  it('rejects moderation fields on an owner update', async () => {
    const dto = plainToInstance(UpdatePropertyDto, {
      title: 'Yeni baslik',
      moderationStatus: ModerationStatus.ALLOWED,
      moderatedById: '11111111-1111-4111-8111-111111111111',
    });
    const errors = await validate(dto, {
      whitelist: true,
      forbidNonWhitelisted: true,
    });

    expect(errors.map((error) => error.property)).toEqual(
      expect.arrayContaining(['moderationStatus', 'moderatedById']),
    );
  });
});
