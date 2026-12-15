import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../database/prisma/prisma.service';
import { Prisma } from '../../generated/prisma/client';
import {
  catalogCityWhere,
  catalogDistrictWhere,
  catalogNeighborhoodWhere,
} from '../address/address-catalog';

// Public catalog: only rows matched to the trusted dataset (sourceId set).
// Rows created by tests or by hand never appear here and are rejected by the
// listing/project address validation as well.
@Injectable()
export class LocationsService {
  constructor(private readonly prisma: PrismaService) {}

  cities() {
    return this.prisma.city.findMany({
      where: catalogCityWhere,
      orderBy: { name: 'asc' },
      select: { id: true, name: true, code: true },
    });
  }

  async districts(cityId: string) {
    const city = await this.prisma.city.findFirst({
      where: { id: cityId, sourceId: { not: null } },
      select: { id: true },
    });

    if (!city) {
      throw new NotFoundException('City not found');
    }

    return this.prisma.district.findMany({
      where: { cityId, ...catalogDistrictWhere },
      orderBy: { name: 'asc' },
      select: { id: true, cityId: true, name: true },
    });
  }

  async neighborhoods(districtId: string) {
    const district = await this.prisma.district.findFirst({
      where: { id: districtId, ...catalogDistrictWhere },
      select: { id: true },
    });

    if (!district) {
      throw new NotFoundException('District not found');
    }

    // settlementType / postalCode / postalCodeStatus are additive fields.
    // postalCode is a suggestion only: ESTIMATED / DERIVED codes are not
    // official and the client must say so; null means no reliable code.
    return this.prisma.neighborhood.findMany({
      where: { districtId, ...catalogNeighborhoodWhere },
      orderBy: { name: 'asc' },
      select: {
        id: true,
        districtId: true,
        name: true,
        settlementType: true,
        postalCode: true,
        postalCodeStatus: true,
      },
    });
  }

  /**
   * Bounding box of the active province (ADM1) or district (ADM2) polygon
   * matched to the catalog row with this name. Neighbourhoods have no
   * boundary data, so the caller falls back to the district. Returns
   * level null when nothing is loaded for the name.
   */
  async areaBounds(city?: string, district?: string) {
    const cityName = typeof city === 'string' ? city.trim().slice(0, 100) : '';
    const districtName =
      typeof district === 'string' ? district.trim().slice(0, 100) : '';
    if (!cityName) return { level: null };
    const box = async (level: 'ADM1' | 'ADM2') => {
      const rows = await this.prisma.$queryRaw<
        Array<{ w: number; s: number; e: number; n: number }>
      >`
        SELECT ST_XMin(x) AS w, ST_YMin(x) AS s, ST_XMax(x) AS e, ST_YMax(x) AS n
          FROM (
            SELECT ST_Extent(b.geom)::box2d AS x
              FROM admin_boundaries b
              JOIN cities c ON c.id = b."cityId" AND c.name = ${cityName}
                   AND c."sourceId" IS NOT NULL
              ${
                level === 'ADM2'
                  ? Prisma.sql`JOIN districts d ON d.id = b."districtId" AND d.name = ${districtName}`
                  : Prisma.empty
              }
             WHERE b."isActive" AND b.level = ${level} AND b."matchStatus" = 'MATCHED'
          ) q
         WHERE x IS NOT NULL
      `;
      const r = rows[0];
      return r
        ? {
            west: Number(r.w),
            south: Number(r.s),
            east: Number(r.e),
            north: Number(r.n),
          }
        : null;
    };
    if (districtName) {
      const d = await box('ADM2');
      if (d) return { level: 'DISTRICT' as const, ...d };
    }
    const c = await box('ADM1');
    return c ? { level: 'CITY' as const, ...c } : { level: null };
  }
}
