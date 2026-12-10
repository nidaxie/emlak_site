import { BadRequestException } from '@nestjs/common';
import type { PrismaClient } from '../../generated/prisma/client';
import type {
  PostalCodeStatus,
  SettlementType,
} from '../../generated/prisma/enums';

type Db = Pick<PrismaClient, 'neighborhood'>;

export const productPlateCodes = Array.from({ length: 81 }, (_, index) =>
  String(index + 1).padStart(2, '0'),
);

// A location row is part of the catalog only when it was matched to the
// trusted dataset (sourceId set by prisma/sync-location-catalog.mjs).
// Rows created by tests or by hand have sourceId NULL.
export const catalogCityWhere = {
  sourceId: { not: null },
  code: { in: productPlateCodes },
} as const;
export const catalogDistrictWhere = { sourceId: { not: null } } as const;
export const catalogNeighborhoodWhere = { sourceId: { not: null } } as const;

export type CatalogLocation = {
  cityId: string;
  districtId: string;
  neighborhoodId: string;
  city: string;
  cityCode: string | null;
  district: string;
  neighborhood: string;
  settlementType: SettlementType;
  postalCode: string | null;
  postalCodeStatus: PostalCodeStatus | null;
};

// Shared by listings and projects. Checks the hierarchy (neighborhood belongs
// to district belongs to city) and that every level is a catalog row.
export async function assertCatalogLocation(
  db: Db,
  cityId: string,
  districtId: string,
  neighborhoodId: string,
): Promise<CatalogLocation> {
  const row = await db.neighborhood.findUnique({
    where: { id: neighborhoodId },
    select: {
      name: true,
      districtId: true,
      sourceId: true,
      settlementType: true,
      postalCode: true,
      postalCodeStatus: true,
      district: {
        select: {
          name: true,
          cityId: true,
          sourceId: true,
          city: { select: { name: true, code: true, sourceId: true } },
        },
      },
    },
  });

  if (
    !row ||
    row.districtId !== districtId ||
    row.district.cityId !== cityId ||
    row.sourceId === null ||
    row.district.sourceId === null ||
    row.district.city.sourceId === null
  ) {
    throw new BadRequestException('Invalid location');
  }

  return {
    cityId,
    districtId,
    neighborhoodId,
    city: row.district.city.name,
    cityCode: row.district.city.code,
    district: row.district.name,
    neighborhood: row.name,
    settlementType: row.settlementType,
    postalCode: row.postalCode,
    postalCodeStatus: row.postalCodeStatus,
  };
}
