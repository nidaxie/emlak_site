import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../database/prisma/prisma.service';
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
}
