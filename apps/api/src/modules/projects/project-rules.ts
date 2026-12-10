import { BadRequestException } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import { ProjectStatus } from '../../generated/prisma/enums';
import { locationPublishMode } from '../geocoding/geocoding.config';
import {
  StoredAddress,
  structuredPublishProblems,
} from '../address/structured-address';

export const projectImageLimit = 20;
export const floorPlanLimit = 10;
export const unitTypeLimit = 50;
export const developerShowcaseLimit = 4;

export type ProjectPublishRow = {
  name: string | null;
  projectType: string | null;
  description: string | null;
  constructionStatus: string | null;
  cityId: string | null;
  districtId: string | null;
  neighborhoodId: string | null;
  address: string | null;
} & StoredAddress;

// What still blocks a project from going public. The database CHECK
// "projects_published_fields_present" enforces the column part again.
export function projectPublicationProblems(
  row: ProjectPublishRow,
  unitTypeCount: number,
  imageCount: number,
) {
  const missing: string[] = [];
  const blank = (value: string | null) => value === null || value.trim() === '';

  if (blank(row.name)) missing.push('name');
  if (blank(row.projectType)) missing.push('projectType');
  if (blank(row.description)) missing.push('description');
  if (blank(row.constructionStatus)) missing.push('constructionStatus');
  if (!row.cityId || !row.districtId || !row.neighborhoodId) {
    missing.push('location');
  }
  if (blank(row.address)) missing.push('address');
  if (row.addressKind) {
    // Structured address: report the missing parts by field name.
    for (const problem of structuredPublishProblems(row, {
      target: 'project',
      propertyType: null,
      inSite: false,
      hasLocation: !!(row.cityId && row.districtId && row.neighborhoodId),
      cityCode: null,
      projectBlockCount: null,
    })) {
      if (problem.field !== 'location' && !missing.includes(problem.field)) {
        missing.push(problem.field);
      }
    }
    if (!row.addressFingerprint && !missing.includes('address')) {
      missing.push('address');
    }
  } else if (locationPublishMode() === 'strict') {
    missing.push('addressKind');
  }
  if (unitTypeCount < 1) missing.push('unitTypes');
  if (imageCount < 1) missing.push('images');

  return missing;
}

export function assertProjectPublishable(
  row: ProjectPublishRow,
  unitTypeCount: number,
  imageCount: number,
) {
  const missing = projectPublicationProblems(row, unitTypeCount, imageCount);

  // Same convention as listing publish: 400 with what is still missing.
  if (missing.length > 0) {
    throw new BadRequestException(
      missing.map((field) => `${field} is required`),
    );
  }
}

// DRAFT -> ACTIVE happens only through publish. After that the owner toggles
// ACTIVE and INACTIVE.
export function canTransitionProject(from: ProjectStatus, to: ProjectStatus) {
  return (
    (from === ProjectStatus.ACTIVE && to === ProjectStatus.INACTIVE) ||
    (from === ProjectStatus.INACTIVE && to === ProjectStatus.ACTIVE)
  );
}

// totalUnits and startingPrice are never written by clients: they follow the
// unit types.
export function deriveProjectTotals(
  unitTypes: Array<{
    totalUnits: number;
    minPrice: Prisma.Decimal | null;
  }>,
) {
  let startingPrice: Prisma.Decimal | null = null;
  let totalUnits = 0;

  for (const unit of unitTypes) {
    totalUnits += unit.totalUnits;

    if (
      unit.minPrice !== null &&
      (startingPrice === null || unit.minPrice.lt(startingPrice))
    ) {
      startingPrice = unit.minPrice;
    }
  }

  return { totalUnits, startingPrice };
}

export type UnitTypeValues = {
  totalUnits: number;
  availableUnits: number;
  minPrice: Prisma.Decimal | null;
  maxPrice: Prisma.Decimal | null;
  grossAreaMinM2: Prisma.Decimal | null;
  grossAreaMaxM2: Prisma.Decimal | null;
  netAreaMinM2: Prisma.Decimal | null;
  netAreaMaxM2: Prisma.Decimal | null;
};

// Checked on the merged row (current values + patch) so a partial update
// cannot leave an inconsistent unit type.
export function assertUnitTypeValues(values: UnitTypeValues) {
  if (values.availableUnits > values.totalUnits) {
    throw new BadRequestException('availableUnits cannot exceed totalUnits');
  }

  assertRange(values.minPrice, values.maxPrice, 'price');
  assertRange(values.grossAreaMinM2, values.grossAreaMaxM2, 'gross area');
  assertRange(values.netAreaMinM2, values.netAreaMaxM2, 'net area');

  if (
    values.netAreaMinM2 &&
    values.grossAreaMinM2 &&
    values.netAreaMinM2.gt(values.grossAreaMinM2)
  ) {
    throw new BadRequestException('Net area cannot exceed gross area');
  }

  if (
    values.netAreaMaxM2 &&
    values.grossAreaMaxM2 &&
    values.netAreaMaxM2.gt(values.grossAreaMaxM2)
  ) {
    throw new BadRequestException('Net area cannot exceed gross area');
  }
}

function assertRange(
  min: Prisma.Decimal | null,
  max: Prisma.Decimal | null,
  label: string,
) {
  if (max && !min) {
    throw new BadRequestException(
      `Minimum ${label} is required with a maximum`,
    );
  }

  if (min && max && max.lt(min)) {
    throw new BadRequestException(`Invalid ${label} range`);
  }
}

export function parseProjectDate(value: string | null | undefined) {
  if (value === undefined) return undefined;
  if (value === null) return null;

  const date = new Date(`${value}T00:00:00.000Z`);

  if (
    Number.isNaN(date.getTime()) ||
    date.toISOString().slice(0, 10) !== value
  ) {
    throw new BadRequestException('Invalid date');
  }

  return date;
}

export function assertDateOrder(start: Date | null, delivery: Date | null) {
  if (start && delivery && delivery.getTime() < start.getTime()) {
    throw new BadRequestException('deliveryDate cannot be before startDate');
  }
}

export function formatDate(value: Date | null) {
  return value ? value.toISOString().slice(0, 10) : null;
}
