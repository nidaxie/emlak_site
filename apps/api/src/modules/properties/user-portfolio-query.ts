import { Prisma } from '../../generated/prisma/client';
import { PropertySellerType } from '../../generated/prisma/enums';
import { agentListOrder, type AgentListFilter } from './agent-portfolio-query';
import { publicPropertyWhere } from './property-visibility';

export function userListWhere(
  userId: string,
  query: AgentListFilter,
): Prisma.PropertyWhereInput {
  const filters: Prisma.PropertyWhereInput[] = [
    {
      sellerType: PropertySellerType.INDIVIDUAL,
      ownerUserId: userId,
      deletedAt: null,
    },
  ];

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

export { agentListOrder as userListOrder };
