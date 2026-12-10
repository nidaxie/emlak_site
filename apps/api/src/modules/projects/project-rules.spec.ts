import { BadRequestException } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import { ModerationStatus, ProjectStatus } from '../../generated/prisma/enums';
import {
  assertDateOrder,
  assertProjectPublishable,
  assertUnitTypeValues,
  canTransitionProject,
  deriveProjectTotals,
  parseProjectDate,
  projectPublicationProblems,
} from './project-rules';
import {
  isProjectPubliclyVisible,
  projectVisibilityReason,
  projectVisibilityReasons,
  publicProjectWhere,
} from './project-visibility';

const decimal = (value: string) => new Prisma.Decimal(value);

const complete = {
  name: 'Yuva Park',
  projectType: 'RESIDENTIAL_PROJECT',
  description: 'Bahçeli, sosyal tesisli konut projesi.',
  constructionStatus: 'UNDER_CONSTRUCTION',
  cityId: 'c',
  districtId: 'd',
  neighborhoodId: 'n',
  address: 'Moda Cad. 1',
};

const unit = {
  totalUnits: 10,
  availableUnits: 4,
  minPrice: decimal('1000000.00'),
  maxPrice: decimal('1500000.00'),
  grossAreaMinM2: decimal('90.00'),
  grossAreaMaxM2: decimal('110.00'),
  netAreaMinM2: decimal('80.00'),
  netAreaMaxM2: decimal('100.00'),
};

describe('project rules', () => {
  // `complete` is a legacy (free-text) project: these cases pin legacy mode.
  // Strict mode (the default since Paket 2) also wants a structured address.
  const previousMode = process.env.LOCATION_PUBLISH_MODE;
  beforeAll(() => {
    process.env.LOCATION_PUBLISH_MODE = 'legacy';
  });
  afterAll(() => {
    if (previousMode === undefined) delete process.env.LOCATION_PUBLISH_MODE;
    else process.env.LOCATION_PUBLISH_MODE = previousMode;
  });

  it('wants a structured address in strict mode', () => {
    process.env.LOCATION_PUBLISH_MODE = 'strict';
    try {
      expect(projectPublicationProblems(complete, 1, 1)).toContain(
        'addressKind',
      );
    } finally {
      process.env.LOCATION_PUBLISH_MODE = 'legacy';
    }
  });

  it('lists what blocks publishing', () => {
    expect(projectPublicationProblems(complete, 1, 1)).toEqual([]);
    expect(
      projectPublicationProblems(
        { ...complete, name: ' ', neighborhoodId: null },
        0,
        0,
      ),
    ).toEqual(['name', 'location', 'unitTypes', 'images']);
    expect(() => assertProjectPublishable(complete, 0, 1)).toThrow(
      BadRequestException,
    );
    expect(() => assertProjectPublishable(complete, 1, 1)).not.toThrow();
  });

  it('allows only the active/inactive toggle after publishing', () => {
    expect(
      canTransitionProject(ProjectStatus.ACTIVE, ProjectStatus.INACTIVE),
    ).toBe(true);
    expect(
      canTransitionProject(ProjectStatus.INACTIVE, ProjectStatus.ACTIVE),
    ).toBe(true);
    expect(
      canTransitionProject(ProjectStatus.DRAFT, ProjectStatus.ACTIVE),
    ).toBe(false);
    expect(
      canTransitionProject(ProjectStatus.ACTIVE, ProjectStatus.DRAFT),
    ).toBe(false);
  });

  it('derives total units and the starting price from unit types', () => {
    expect(deriveProjectTotals([])).toEqual({
      totalUnits: 0,
      startingPrice: null,
    });
    const totals = deriveProjectTotals([
      { totalUnits: 10, minPrice: decimal('2500000.00') },
      { totalUnits: 5, minPrice: null },
      { totalUnits: 7, minPrice: decimal('1750000.50') },
    ]);
    expect(totals.totalUnits).toBe(22);
    expect(totals.startingPrice?.toFixed(2)).toBe('1750000.50');
  });

  it('keeps unit type stock, price, and area consistent', () => {
    expect(() => assertUnitTypeValues(unit)).not.toThrow();
    expect(() => assertUnitTypeValues({ ...unit, availableUnits: 11 })).toThrow(
      BadRequestException,
    );
    expect(() =>
      assertUnitTypeValues({ ...unit, maxPrice: decimal('900000.00') }),
    ).toThrow(BadRequestException);
    expect(() => assertUnitTypeValues({ ...unit, minPrice: null })).toThrow(
      BadRequestException,
    );
    expect(() =>
      assertUnitTypeValues({ ...unit, netAreaMinM2: decimal('95.00') }),
    ).toThrow(BadRequestException);
    expect(() =>
      assertUnitTypeValues({ ...unit, grossAreaMaxM2: decimal('85.00') }),
    ).toThrow(BadRequestException);
  });

  it('parses calendar dates and checks their order', () => {
    expect(parseProjectDate(undefined)).toBeUndefined();
    expect(parseProjectDate(null)).toBeNull();
    expect(parseProjectDate('2027-06-30')?.toISOString()).toBe(
      '2027-06-30T00:00:00.000Z',
    );
    expect(() => parseProjectDate('2027-02-30')).toThrow(BadRequestException);
    expect(() =>
      assertDateOrder(new Date('2027-01-01'), new Date('2026-01-01')),
    ).toThrow(BadRequestException);
    expect(() => assertDateOrder(new Date('2027-01-01'), null)).not.toThrow();
  });
});

describe('project visibility', () => {
  const row = {
    deletedAt: null,
    status: ProjectStatus.ACTIVE,
    moderationStatus: ModerationStatus.ALLOWED,
    developerProfile: { isActive: true, user: { isActive: true } },
  };

  it('uses one public predicate', () => {
    expect(publicProjectWhere).toEqual({
      status: ProjectStatus.ACTIVE,
      moderationStatus: ModerationStatus.ALLOWED,
      deletedAt: null,
      developerProfile: { isActive: true, user: { isActive: true } },
    });
  });

  it('explains why a project is hidden', () => {
    expect(isProjectPubliclyVisible(row)).toBe(true);
    expect(
      projectVisibilityReasons({
        ...row,
        status: ProjectStatus.DRAFT,
        moderationStatus: ModerationStatus.BLOCKED,
      }),
    ).toEqual([
      projectVisibilityReason.PROJECT_DRAFT,
      projectVisibilityReason.MODERATION_BLOCKED,
    ]);
    expect(
      projectVisibilityReasons({
        ...row,
        deletedAt: new Date(),
        developerProfile: { isActive: false, user: { isActive: false } },
      }),
    ).toEqual([
      projectVisibilityReason.PROJECT_DELETED,
      projectVisibilityReason.DEVELOPER_PROFILE_SUSPENDED,
      projectVisibilityReason.DEVELOPER_ACCOUNT_INACTIVE,
    ]);
    expect(
      projectVisibilityReasons({ ...row, status: ProjectStatus.INACTIVE }),
    ).toEqual([projectVisibilityReason.PROJECT_INACTIVE]);
  });
});
