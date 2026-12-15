import { BadRequestException } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import {
  HeatingType,
  ListingType,
  PropertyType,
} from '../../generated/prisma/enums';
import { MAX_STANDARD_ADDRESS_LENGTH } from '../address/address-format';
import { locationPublishMode } from '../geocoding/geocoding.config';
import {
  StoredAddress,
  structuredPublishProblems,
} from '../address/structured-address';
import { SavePropertyDraftDto } from './dto/save-property-draft.dto';
import {
  assertAreaPair,
  assertFloors,
  parseArea,
  parseLatitude,
  parseLongitude,
  parseMoney,
} from './property-rules';

const landRecord = {
  rooms: 0,
  livingRooms: 0,
  floor: null,
  totalFloors: null,
  heatingType: null,
  hasElevator: false,
};

export function draftColumns(dto: SavePropertyDraftDto) {
  const data: Prisma.PropertyUncheckedUpdateInput = {};

  if (dto.title !== undefined) data.title = dto.title;
  if (dto.description !== undefined) data.description = dto.description;
  if (dto.listingType !== undefined) data.listingType = dto.listingType;
  if (dto.propertyType !== undefined) data.propertyType = dto.propertyType;
  if (dto.price !== undefined) data.price = parseMoney(dto.price);
  if (dto.grossAreaM2 !== undefined)
    data.grossAreaM2 = parseArea(dto.grossAreaM2);
  if (dto.netAreaM2 !== undefined) data.netAreaM2 = parseArea(dto.netAreaM2);
  if (dto.rooms !== undefined) data.rooms = dto.rooms;
  if (dto.livingRooms !== undefined) data.livingRooms = dto.livingRooms;
  if (dto.buildingAge !== undefined) data.buildingAge = dto.buildingAge;
  if (dto.floor !== undefined) data.floor = dto.floor;
  if (dto.totalFloors !== undefined) data.totalFloors = dto.totalFloors;
  if (dto.heatingType !== undefined) data.heatingType = dto.heatingType;
  if (dto.address !== undefined) data.address = dto.address;
  if (dto.latitude !== undefined) data.latitude = parseLatitude(dto.latitude);
  if (dto.longitude !== undefined)
    data.longitude = parseLongitude(dto.longitude);
  if (dto.isFurnished !== undefined) data.isFurnished = dto.isFurnished;
  if (dto.hasBalcony !== undefined) data.hasBalcony = dto.hasBalcony;
  if (dto.hasElevator !== undefined) data.hasElevator = dto.hasElevator;
  if (dto.hasParking !== undefined) data.hasParking = dto.hasParking;
  if (dto.inSite !== undefined) data.inSite = dto.inSite;
  if (dto.propertyType === PropertyType.LAND) Object.assign(data, landRecord);

  const gross = data.grossAreaM2;
  const net = data.netAreaM2;

  if (gross instanceof Prisma.Decimal) {
    assertAreaPair(gross, net instanceof Prisma.Decimal ? net : null);
  }

  const floor = typeof data.floor === 'number' ? data.floor : null;
  const totalFloors =
    typeof data.totalFloors === 'number' ? data.totalFloors : null;
  assertFloors(floor, totalFloors);

  return data;
}

export type PublishRow = {
  title: string | null;
  description: string | null;
  listingType: ListingType | null;
  propertyType: PropertyType | null;
  price: Prisma.Decimal | null;
  grossAreaM2: Prisma.Decimal | null;
  netAreaM2: Prisma.Decimal | null;
  rooms: number | null;
  livingRooms: number | null;
  floor: number | null;
  totalFloors: number | null;
  heatingType: HeatingType | null;
  cityId: string | null;
  districtId: string | null;
  neighborhoodId: string | null;
  address: string | null;
  // Structured address (FAZ 5.2A). Absent/NULL addressKind = legacy address.
  inSite?: boolean;
  structured?: StoredAddress;
};

export type PublishContext = {
  // Block count of the linked project, for the multi-block site rule.
  projectBlockCount?: number | null;
};

export function publicationProblems(
  row: PublishRow,
  images: Array<{ isCover: boolean }>,
  context: PublishContext = {},
) {
  const problems: string[] = [];
  const title = row.title?.trim() ?? '';
  const description = row.description?.trim() ?? '';
  const address = row.address?.trim() ?? '';

  if (title.length < 5 || title.length > 160) {
    problems.push('Title must be between 5 and 160 characters');
  }

  if (description.length < 20 || description.length > 5000) {
    problems.push('Description must be between 20 and 5000 characters');
  }

  if (!row.listingType) problems.push('Listing type is required');
  if (!row.propertyType) problems.push('Property type is required');

  if (!row.price || row.price.lte(0)) {
    problems.push('Price must be greater than zero');
  }

  if (!row.grossAreaM2 || row.grossAreaM2.lte(0)) {
    problems.push('Area must be greater than zero');
  } else if (row.netAreaM2 && row.netAreaM2.gt(row.grossAreaM2)) {
    problems.push('Net area cannot exceed gross area');
  }

  const land = row.propertyType === PropertyType.LAND;

  if (!land && (row.rooms === null || row.livingRooms === null)) {
    problems.push('Rooms are required');
  }

  if (
    !land &&
    row.floor !== null &&
    row.totalFloors !== null &&
    row.floor > row.totalFloors
  ) {
    problems.push('Floor cannot exceed total floors');
  }

  if (!row.cityId || !row.districtId || !row.neighborhoodId) {
    problems.push('Location is required');
  }

  const structured = row.structured?.addressKind ? row.structured : null;

  if (structured) {
    // `address` is generated; the location itself was checked against the
    // catalog by the caller.
    for (const problem of structuredPublishProblems(structured, {
      target: 'property',
      propertyType: row.propertyType,
      inSite: row.inSite ?? false,
      hasLocation: !!(row.cityId && row.districtId && row.neighborhoodId),
      cityCode: null,
      projectBlockCount: context.projectBlockCount ?? null,
    })) {
      if (problem.field !== 'location') problems.push(problem.message);
    }
    if (
      address.length < 5 ||
      address.length > MAX_STANDARD_ADDRESS_LENGTH ||
      !structured.addressFingerprint
    ) {
      problems.push('Structured address is incomplete');
    }
  } else {
    if (address.length < 5 || address.length > 300) {
      problems.push('Address must be between 5 and 300 characters');
    }
    if (locationPublishMode() === 'strict') {
      problems.push('Structured address is required');
    }
  }

  if (images.length < 1) {
    problems.push('At least one photo is required');
  }

  if (images.filter((image) => image.isCover).length !== 1) {
    problems.push('Exactly one cover photo is required');
  }

  return problems;
}

export function assertPublishable(
  row: PublishRow,
  images: Array<{ isCover: boolean }>,
  context: PublishContext = {},
) {
  const problems = publicationProblems(row, images, context);

  if (problems.length > 0) {
    throw new BadRequestException(problems[0]);
  }
}
