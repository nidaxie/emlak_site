import { BadRequestException } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import {
  ListingType,
  ModerationStatus,
  PropertySellerType,
  PropertyStatus,
  PropertyType,
} from '../../generated/prisma/enums';
import { createdAtFilter, parseCreatedBound } from '../users/admin-user-query';
import { ListAdminPropertiesQueryDto } from './dto/list-properties-query.dto';
import { publicPropertyWhere } from './property-visibility';

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const searchLimit = 120;
const namePartsLimit = 4;

export function adminPropertyWhere(
  query: ListAdminPropertiesQueryDto,
): Prisma.PropertyWhereInput {
  const createdAt = createdRange(query.createdFrom, query.createdTo);
  const price = priceRange(query.minPrice, query.maxPrice);
  const search = searchWhere(query.search);
  const visibility = visibilityWhere(query.publiclyVisible);

  return {
    AND: [
      query.deleted === 'true'
        ? { deletedAt: { not: null } }
        : { deletedAt: null },
      ...(query.status ? [{ status: query.status }] : []),
      ...(query.moderationStatus
        ? [{ moderationStatus: query.moderationStatus }]
        : []),
      ...(query.sellerType ? [{ sellerType: query.sellerType }] : []),
      ...(query.listingType ? [{ listingType: query.listingType }] : []),
      ...(query.propertyType ? [{ propertyType: query.propertyType }] : []),
      ...(query.city ? [{ city: { name: query.city } }] : []),
      ...(query.cityId ? [{ cityId: query.cityId }] : []),
      ...(query.districtId ? [{ districtId: query.districtId }] : []),
      ...(query.neighborhoodId
        ? [{ neighborhoodId: query.neighborhoodId }]
        : []),
      ...(query.ownerUserId ? [{ ownerUserId: query.ownerUserId }] : []),
      ...(query.agentUserId
        ? [{ agentProfile: { userId: query.agentUserId } }]
        : []),
      ...(query.agentProfileId
        ? [{ agentProfileId: query.agentProfileId }]
        : []),
      ...(query.developerProfileId
        ? [{ developerProfileId: query.developerProfileId }]
        : []),
      ...(query.developerUserId
        ? [{ developerProfile: { userId: query.developerUserId } }]
        : []),
      ...(query.developerProfileType
        ? [{ developerProfile: { profileType: query.developerProfileType } }]
        : []),
      ...(query.projectId ? [{ projectId: query.projectId }] : []),
      ...(createdAt ? [{ createdAt }] : []),
      ...(price ? [{ price }] : []),
      ...(visibility ? [visibility] : []),
      ...(search ? [search] : []),
    ],
  };
}

export function zeroRecord<T extends string>(keys: readonly T[]) {
  return Object.fromEntries(keys.map((key) => [key, 0])) as Record<T, number>;
}

export function fillCounts<T extends string>(
  keys: readonly T[],
  rows: Array<{ key: T; count: number }>,
) {
  const counts = zeroRecord(keys);

  for (const row of rows) {
    if (row.key in counts) {
      counts[row.key] = row.count;
    }
  }

  return counts;
}

export function statusModerationMatrix(
  rows: Array<{
    status: PropertyStatus;
    moderationStatus: ModerationStatus;
    count: number;
  }>,
) {
  const matrix = Object.fromEntries(
    Object.values(PropertyStatus).map((status) => [
      status,
      { allowed: 0, blocked: 0 },
    ]),
  ) as Record<PropertyStatus, { allowed: number; blocked: number }>;

  for (const row of rows) {
    const cell = matrix[row.status];

    if (!cell) {
      continue;
    }

    if (row.moderationStatus === ModerationStatus.BLOCKED) {
      cell.blocked += row.count;
    } else {
      cell.allowed += row.count;
    }
  }

  return matrix;
}

export function cityDistribution(
  total: number,
  rows: Array<{ id: string; name: string; count: number }>,
) {
  const sorted = [...rows].sort(
    (left, right) =>
      right.count - left.count || left.name.localeCompare(right.name),
  );
  const items = sorted.slice(0, 10);
  const listed = items.reduce((sum, row) => sum + row.count, 0);
  const grouped = sorted.reduce((sum, row) => sum + row.count, 0);

  return {
    items,
    otherCount: grouped - listed,
    blankCount: total - grouped,
    distinctCount: sorted.length,
  };
}

function createdRange(createdFrom?: string, createdTo?: string) {
  if (createdFrom && createdTo) {
    const from = parseCreatedBound(createdFrom, 'start');
    const to = parseCreatedBound(createdTo, 'end');

    if (!from || !to) {
      throw new BadRequestException('Invalid date');
    }

    if (from.getTime() > to.getTime()) {
      throw new BadRequestException('createdFrom must not be after createdTo');
    }
  }

  return createdAtFilter(createdFrom, createdTo);
}

function priceRange(minPrice?: string, maxPrice?: string) {
  if (!minPrice && !maxPrice) {
    return undefined;
  }

  const gte = minPrice ? new Prisma.Decimal(minPrice) : undefined;
  const lte = maxPrice ? new Prisma.Decimal(maxPrice) : undefined;

  if (gte && lte && gte.greaterThan(lte)) {
    throw new BadRequestException('Invalid price range');
  }

  return {
    ...(gte ? { gte } : {}),
    ...(lte ? { lte } : {}),
  };
}

function visibilityWhere(
  value?: 'true' | 'false',
): Prisma.PropertyWhereInput | undefined {
  if (!value) {
    return undefined;
  }

  if (value === 'true') {
    return publicPropertyWhere;
  }

  return {
    NOT: {
      status: PropertyStatus.ACTIVE,
      moderationStatus: ModerationStatus.ALLOWED,
      OR: publicPropertyWhere.OR,
    },
  };
}

function searchWhere(raw?: string): Prisma.PropertyWhereInput | undefined {
  const term = raw?.trim();

  if (!term) {
    return undefined;
  }

  if (term.length > searchLimit) {
    throw new BadRequestException('Search is too long');
  }

  const contains = {
    contains: term,
    mode: 'insensitive' as const,
  };
  const or: Prisma.PropertyWhereInput[] = [
    { title: contains },
    {
      ownerUser: {
        OR: [
          { email: contains },
          { firstName: contains },
          { lastName: contains },
        ],
      },
    },
    {
      agentProfile: {
        OR: [
          { companyName: contains },
          {
            user: {
              OR: [
                { email: contains },
                { firstName: contains },
                { lastName: contains },
              ],
            },
          },
        ],
      },
    },
    {
      // One top-level branch for developer owners; their full-name pairs are
      // nested here so the outer OR stays small.
      developerProfile: {
        OR: [
          { displayName: contains },
          { legalName: contains },
          {
            user: {
              OR: [
                { email: contains },
                { firstName: contains },
                { lastName: contains },
              ],
            },
          },
          ...developerNamePairs(term),
        ],
      },
    },
  ];

  if (uuidPattern.test(term)) {
    or.push({ id: term });
  }

  const parts = term.split(/\s+/).filter(Boolean).slice(0, namePartsLimit);

  if (parts.length >= 2) {
    for (let index = 1; index < parts.length; index += 1) {
      const first = parts.slice(0, index).join(' ');
      const last = parts.slice(index).join(' ');
      or.push({ ownerUser: namePair(first, last) });
      or.push({ ownerUser: namePair(last, first) });
      or.push({ agentProfile: { user: namePair(first, last) } });
      or.push({ agentProfile: { user: namePair(last, first) } });
    }
  }

  return { OR: or };
}

function developerNamePairs(term: string): Prisma.DeveloperProfileWhereInput[] {
  const parts = term.split(/\s+/).filter(Boolean).slice(0, namePartsLimit);
  const pairs: Prisma.DeveloperProfileWhereInput[] = [];

  for (let index = 1; index < parts.length; index += 1) {
    const first = parts.slice(0, index).join(' ');
    const last = parts.slice(index).join(' ');
    pairs.push({ user: namePair(first, last) });
    pairs.push({ user: namePair(last, first) });
  }

  return pairs;
}

function namePair(firstName: string, lastName: string): Prisma.UserWhereInput {
  return {
    AND: [
      { firstName: { contains: firstName, mode: 'insensitive' } },
      { lastName: { contains: lastName, mode: 'insensitive' } },
    ],
  };
}

export const propertyStatusKeys = Object.values(PropertyStatus);
export const moderationStatusKeys = Object.values(ModerationStatus);
export const sellerTypeKeys = Object.values(PropertySellerType);
export const listingTypeKeys = Object.values(ListingType);
export const propertyTypeKeys = Object.values(PropertyType);
