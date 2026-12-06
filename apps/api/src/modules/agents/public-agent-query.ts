import { Prisma } from '../../generated/prisma/client';
import {
  ModerationStatus,
  PropertySellerType,
  PropertyStatus,
} from '../../generated/prisma/enums';
import { publicPropertyWhere } from '../properties/property-visibility';

export const showcaseDescriptionMax = 180;
export const showcaseLimit = 4;
export const publicAgentPageLimit = 12;

export const publicAgentSorts = [
  'newest',
  'name_asc',
  'name_desc',
  'listings',
] as const;

export type PublicAgentSort = (typeof publicAgentSorts)[number];

export function escapeLike(value: string) {
  return value.replace(/[\\%_]/g, (character) => `\\${character}`);
}

export function cardSummary(
  showcaseDescription: string | null | undefined,
  description: string | null | undefined,
) {
  const showcase = showcaseDescription?.trim();

  if (showcase) {
    return showcase.slice(0, showcaseDescriptionMax);
  }

  const detail = description?.trim();

  if (!detail) {
    return null;
  }

  return detail.slice(0, showcaseDescriptionMax);
}

export function publicAgentFilterSql(input: {
  search: string | null;
  city: string | null;
  district: string | null;
}) {
  const parts = [
    Prisma.sql`p."isActive" = true`,
    Prisma.sql`u."isActive" = true`,
  ];

  if (input.search) {
    parts.push(
      Prisma.sql`p."companyName" ILIKE ${`%${escapeLike(input.search)}%`} ESCAPE '\\'`,
    );
  }

  if (input.city) {
    parts.push(Prisma.sql`lower(p.city) = lower(${input.city})`);
  }

  if (input.district) {
    parts.push(Prisma.sql`lower(p.district) = lower(${input.district})`);
  }

  return Prisma.join(parts, ' AND ');
}

export function publicAgentOrderSql(sort: PublicAgentSort) {
  if (sort === 'name_asc') {
    return Prisma.sql`p."companyName" ASC, p.id ASC`;
  }

  if (sort === 'name_desc') {
    return Prisma.sql`p."companyName" DESC, p.id DESC`;
  }

  if (sort === 'listings') {
    return Prisma.sql`COALESCE(pub.published, 0) DESC, p."createdAt" DESC, p.id DESC`;
  }

  return Prisma.sql`p."createdAt" DESC, p.id DESC`;
}

const professional = {
  sellerType: PropertySellerType.AGENT,
  deletedAt: null,
  moderationStatus: ModerationStatus.ALLOWED,
} satisfies Prisma.PropertyWhereInput;

export function publicAgentStatisticsWhere(profileId: string) {
  return {
    published: {
      ...publicPropertyWhere,
      ...professional,
      agentProfileId: profileId,
    },
    sold: {
      ...professional,
      agentProfileId: profileId,
      status: PropertyStatus.SOLD,
    },
    rented: {
      ...professional,
      agentProfileId: profileId,
      status: PropertyStatus.RENTED,
    },
  };
}
