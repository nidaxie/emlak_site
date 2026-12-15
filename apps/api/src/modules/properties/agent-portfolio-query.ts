import { Prisma } from '../../generated/prisma/client';
import {
  ListingType,
  ModerationStatus,
  PropertyStatus,
  PropertyType,
} from '../../generated/prisma/enums';
import { publicPropertyWhere } from './property-visibility';

export type AgentListFilter = {
  status?: PropertyStatus;
  moderationStatus?: ModerationStatus;
  publiclyVisible?: 'true' | 'false';
  listingType?: ListingType;
  propertyType?: PropertyType;
  city?: string;
  search?: string;
};

export function agentListWhere(
  profileId: string,
  query: AgentListFilter,
  owner: Prisma.PropertyWhereInput = { agentProfileId: profileId },
): Prisma.PropertyWhereInput {
  const filters: Prisma.PropertyWhereInput[] = [{ ...owner, deletedAt: null }];

  if (query.status) {
    filters.push({ status: query.status });
  }

  if (query.moderationStatus) {
    filters.push({ moderationStatus: query.moderationStatus });
  }

  if (query.publiclyVisible === 'true') {
    filters.push(publicPropertyWhere);
  }

  if (query.publiclyVisible === 'false') {
    filters.push({ NOT: publicPropertyWhere });
  }

  if (query.listingType) {
    filters.push({ listingType: query.listingType });
  }

  if (query.propertyType) {
    filters.push({ propertyType: query.propertyType });
  }

  const city = query.city?.trim();

  if (city) {
    filters.push({
      city: { name: { equals: city, mode: 'insensitive' } },
    });
  }

  const search = query.search?.trim();

  if (search) {
    filters.push({
      title: { contains: search, mode: 'insensitive' },
    });
  }

  return { AND: filters };
}

export function agentListOrder(
  sort?: 'newest' | 'oldest' | 'price_asc' | 'price_desc',
) {
  if (sort === 'oldest') {
    return [{ createdAt: 'asc' as const }, { id: 'asc' as const }];
  }

  if (sort === 'price_asc') {
    return [{ price: 'asc' as const }, { id: 'asc' as const }];
  }

  if (sort === 'price_desc') {
    return [{ price: 'desc' as const }, { id: 'desc' as const }];
  }

  return [{ createdAt: 'desc' as const }, { id: 'desc' as const }];
}
