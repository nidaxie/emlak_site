import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import { Prisma, PrismaClient } from '../../generated/prisma/client';
import {
  AddressKind,
  AuditAction,
  Currency,
  ModerationStatus,
  PropertySellerType,
  FileCategory,
  PropertyStatus,
  PropertyType,
  Role,
} from '../../generated/prisma/enums';
import type { AuthUser } from '../../common/auth/auth-user';
import { UpdateLocationDto } from '../geocoding/dto/location.dto';
import { LocationAnalysisEvents } from '../spatial/location-analysis.events';
import {
  assertDirectCoordinates,
  assertLocationPublishable,
  assertPublishedAddressUnchanged,
  LocationStateRow,
  locationStateSelect,
  presentLocationState,
  publicCoordinates,
  resetLocationData,
} from '../geocoding/location-state';
import { LocationService } from '../geocoding/location.service';
import { PrismaService } from '../../database/prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import {
  assertOwnedAgentProperty,
  lockActiveAgent,
} from '../agents/active-agent';
import {
  assertOwnedDeveloperProperty,
  lockActiveDeveloper,
  readDeveloperProfileId,
} from '../developers/active-developer';
import {
  adminPropertyFileUrl,
  agentOwnedFileUrl,
  developerOwnedFileUrl,
  publicFileUrl,
  userOwnedFileUrl,
} from '../storage/public-file-url';
import {
  parseCreatedBound,
  registrationPoints,
} from '../users/admin-user-query';
import {
  adminPropertyWhere,
  cityDistribution,
  fillCounts,
  listingTypeKeys,
  moderationStatusKeys,
  propertyStatusKeys,
  propertyTypeKeys,
  sellerTypeKeys,
  statusModerationMatrix,
} from './admin-property-query';
import { PropertySummaryQueryDto } from './dto/property-summary-query.dto';
import {
  isPubliclyVisible,
  publicPropertyWhere,
  visibilityReasonsFor,
} from './property-visibility';
import { StorageService } from '../storage/storage.service';
import { agentListOrder, agentListWhere } from './agent-portfolio-query';
import { userListOrder, userListWhere } from './user-portfolio-query';
import { ListAdminPropertiesQueryDto } from './dto/list-properties-query.dto';
import { ListAgentPropertiesQueryDto } from './dto/list-properties-query.dto';
import { ListDeveloperPropertiesQueryDto } from './dto/list-properties-query.dto';
import { ListPublicPropertiesQueryDto } from './dto/list-properties-query.dto';
import { PropertyMapQueryDto } from './dto/list-properties-query.dto';
import {
  orderForMap,
  parseMapArea,
  matchingCandidates,
} from '../geocoding/map-search';
import type { PublicSellerFilter } from './dto/list-properties-query.dto';
import { SavePropertyDraftDto } from './dto/save-property-draft.dto';
import { UpdatePropertyDto } from './dto/update-property.dto';
import { assertCatalogLocation } from '../address/address-catalog';
import {
  pickStructuredInput,
  presentStructuredAddress,
  resolveStructuredAddress,
  structuredAddressSelect,
  StructuredAddressRow,
} from '../address/structured-address';
import { assertPublishable, draftColumns } from './property-publication';
import {
  assertAreaPair,
  assertFloors,
  assertRangeOrder,
  canTransition,
  canTransitionIndividual,
  formatArea,
  formatCoordinate,
  formatMoney,
  normalizeDecimal,
  parseArea,
  parseLatitude,
  parseLongitude,
  parseMoney,
} from './property-rules';

export { publicPropertyWhere };

type Tx = Parameters<Parameters<PrismaClient['$transaction']>[0]>[0];
type OwnerKind = 'agent' | 'individual' | 'developer';

const locationSelect = {
  cityId: true,
  districtId: true,
  neighborhoodId: true,
  city: { select: { name: true } },
  district: { select: { name: true } },
  neighborhood: { select: { name: true } },
} as const;

const managedSelect = {
  id: true,
  sellerType: true,
  agentProfileId: true,
  ownerUserId: true,
  developerProfileId: true,
  projectId: true,
  title: true,
  description: true,
  listingType: true,
  propertyType: true,
  status: true,
  moderationStatus: true,
  moderationReason: true,
  moderatedAt: true,
  moderatedById: true,
  price: true,
  currency: true,
  grossAreaM2: true,
  netAreaM2: true,
  rooms: true,
  livingRooms: true,
  buildingAge: true,
  floor: true,
  totalFloors: true,
  heatingType: true,
  ...locationSelect,
  address: true,
  ...structuredAddressSelect,
  ...locationStateSelect,
  latitude: true,
  longitude: true,
  isFurnished: true,
  hasBalcony: true,
  hasElevator: true,
  hasParking: true,
  inSite: true,
  createdAt: true,
  updatedAt: true,
  deletedAt: true,
} as const;

const publicSelect = {
  id: true,
  sellerType: true,
  title: true,
  description: true,
  listingType: true,
  propertyType: true,
  status: true,
  price: true,
  currency: true,
  grossAreaM2: true,
  netAreaM2: true,
  rooms: true,
  livingRooms: true,
  buildingAge: true,
  floor: true,
  totalFloors: true,
  heatingType: true,
  cityId: true,
  districtId: true,
  neighborhoodId: true,
  city: { select: { name: true } },
  district: { select: { name: true } },
  neighborhood: { select: { name: true } },
  address: true,
  ...structuredAddressSelect,
  ...locationStateSelect,
  latitude: true,
  longitude: true,
  isFurnished: true,
  hasBalcony: true,
  hasElevator: true,
  hasParking: true,
  inSite: true,
  createdAt: true,
  agentProfile: {
    select: {
      slug: true,
      companyName: true,
      phone: true,
      logoFileId: true,
    },
  },
  developerProfile: {
    select: {
      slug: true,
      displayName: true,
      profileType: true,
      phone: true,
      logoFileId: true,
    },
  },
  project: {
    select: {
      id: true,
      name: true,
      status: true,
      moderationStatus: true,
      deletedAt: true,
      developerProfile: {
        select: { isActive: true, user: { select: { isActive: true } } },
      },
    },
  },
} as const;

const coverSelect = {
  where: { deletedAt: null, isCover: true },
  take: 1,
  select: { fileId: true },
} as const;

const listCoverSelect = {
  where: { deletedAt: null },
  orderBy: [{ isCover: 'desc' as const }, { sortOrder: 'asc' as const }],
  take: 1,
  select: { fileId: true, isCover: true },
};

// Marker + preview card only: no description, address note, owner data,
// fingerprints or provider metadata.
const mapSelect = {
  id: true,
  title: true,
  listingType: true,
  propertyType: true,
  price: true,
  currency: true,
  rooms: true,
  livingRooms: true,
  grossAreaM2: true,
  projectId: true,
  latitude: true,
  longitude: true,
  addressFingerprint: true,
  locationStatus: true,
  confirmedAddressFingerprint: true,
  city: { select: { name: true } },
  district: { select: { name: true } },
  neighborhood: { select: { name: true } },
  images: listCoverSelect,
} satisfies Prisma.PropertySelect;

const gallerySelect = {
  where: { deletedAt: null },
  orderBy: { sortOrder: 'asc' as const },
  select: { id: true, sortOrder: true, isCover: true, fileId: true },
} as const;

// Listing detail only: the linked-project card also shows place and cover.
// Lists keep the smaller publicSelect.project (id and name).
const publicDetailSelect = {
  ...publicSelect,
  images: gallerySelect,
  project: {
    select: {
      ...publicSelect.project.select,
      city: { select: { name: true } },
      district: { select: { name: true } },
      images: listCoverSelect,
    },
  },
} as const;

const visibilitySelect = {
  id: true,
  status: true,
  moderationStatus: true,
  deletedAt: true,
  sellerType: true,
  ownerUser: { select: { isActive: true } },
  agentProfile: {
    select: { isActive: true, user: { select: { isActive: true } } },
  },
  developerProfile: {
    select: { isActive: true, user: { select: { isActive: true } } },
  },
} as const;

@Injectable()
export class PropertiesService {
  private readonly logger = new Logger(PropertiesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
    private readonly location: LocationService,
    // FAZ 6 Paket 2: yayın/konum onayı sonrası konumsal analiz isteği
    // (deprem). Yayın akışı analizi beklemez.
    @Optional() private readonly analysisEvents?: LocationAnalysisEvents,
  ) {}

  async create(userId: string, dto: SavePropertyDraftDto) {
    return this.saveDraft(userId, dto, 'agent');
  }

  async publish(userId: string, id: string) {
    return this.publishOwned(userId, id, 'agent');
  }

  async listMine(userId: string, query: ListAgentPropertiesQueryDto) {
    const profileId = await this.profileId(userId);
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const where = agentListWhere(profileId, query);
    const [items, total] = await Promise.all([
      this.prisma.property.findMany({
        where,
        orderBy: agentListOrder(query.sort),
        skip: (page - 1) * limit,
        take: limit,
        select: { ...managedSelect, images: listCoverSelect },
      }),
      this.prisma.property.count({ where }),
    ]);

    return {
      items: items.map(({ images, ...item }) => ({
        ...presentManaged(item),
        coverImageUrl: agentOwnedFileUrl(images[0]?.fileId),
      })),
      page,
      limit,
      total,
    };
  }

  async portfolioSummary(userId: string, query: PropertySummaryQueryDto) {
    const profileId = await this.profileId(userId);
    const owned = { agentProfileId: profileId, deletedAt: null };
    const [
      total,
      publiclyVisible,
      inactive,
      sold,
      rented,
      blocked,
      draft,
      created,
    ] = await Promise.all([
      this.prisma.property.count({ where: owned }),
      this.prisma.property.count({
        where: { AND: [owned, publicPropertyWhere] },
      }),
      this.prisma.property.count({
        where: { ...owned, status: PropertyStatus.INACTIVE },
      }),
      this.prisma.property.count({
        where: { ...owned, status: PropertyStatus.SOLD },
      }),
      this.prisma.property.count({
        where: { ...owned, status: PropertyStatus.RENTED },
      }),
      this.prisma.property.count({
        where: { ...owned, moderationStatus: ModerationStatus.BLOCKED },
      }),
      this.prisma.property.count({
        where: { ...owned, status: PropertyStatus.DRAFT },
      }),
      this.portfolioSeries(profileId, query),
    ]);

    return {
      total,
      publiclyVisible,
      inactive,
      sold,
      rented,
      blocked,
      draft,
      created,
    };
  }

  async openOwnedAgentImage(userId: string, fileId: string) {
    const profileId = await this.profileId(userId);

    return this.openOwnedImage({
      fileId,
      property: {
        deletedAt: null,
        sellerType: PropertySellerType.AGENT,
        agentProfileId: profileId,
      },
    });
  }

  async getMine(userId: string, id: string) {
    const profileId = await this.profileId(userId);
    const property = await this.prisma.property.findFirst({
      where: { id, agentProfileId: profileId, deletedAt: null },
      select: { ...managedSelect, images: gallerySelect },
    });

    if (!property) {
      throw new NotFoundException('Property not found');
    }

    return {
      ...presentManaged(property),
      images: property.images.map((image) => ({
        id: image.id,
        url: publicFileUrl(image.fileId)!,
        sortOrder: image.sortOrder,
        isCover: image.isCover,
      })),
    };
  }

  async update(userId: string, id: string, dto: UpdatePropertyDto) {
    return this.patchOwned(userId, id, dto, async (tx) => {
      const profileId = await this.lockProfile(tx, userId);
      this.assertOwner(await this.lockProperty(tx, id), profileId);
    });
  }

  updateLocation(user: AuthUser, id: string, dto: UpdateLocationDto) {
    return this.confirmLocation(user, id, dto, async (tx) => {
      const profileId = await this.lockProfile(tx, user.id);
      this.assertOwner(await this.lockProperty(tx, id), profileId);
    });
  }

  async changeStatus(userId: string, id: string, status: PropertyStatus) {
    const updated = await this.prisma.$transaction(async (tx) => {
      const profileId = await this.lockProfile(tx, userId);
      const current = this.assertOwner(
        await this.lockProperty(tx, id),
        profileId,
      );

      if (!canTransition(current.status, status)) {
        throw new ConflictException('Invalid status transition');
      }

      if (status === PropertyStatus.ACTIVE) {
        await this.assertReadyToActivate(tx, id);
      }

      return tx.property.update({
        where: { id },
        data: { status },
        select: managedSelect,
      });
    });

    this.logger.log(
      `property status propertyId=${id} userId=${userId} status=${status}`,
    );
    if (status === PropertyStatus.ACTIVE) {
      this.analysisEvents?.request('property', id, 'STATUS_ACTIVATED');
    }

    return presentManaged(updated);
  }

  async removeMine(userId: string, id: string) {
    const deleted = await this.prisma.$transaction(async (tx) => {
      const profileId = await this.lockProfile(tx, userId);
      this.assertOwner(await this.lockProperty(tx, id), profileId);

      return tx.property.update({
        where: { id },
        data: { deletedAt: new Date() },
        select: { id: true, deletedAt: true },
      });
    });

    this.logger.log(`property deleted propertyId=${id} userId=${userId}`);

    return deleted;
  }

  async createForUser(userId: string, dto: SavePropertyDraftDto) {
    return this.saveDraft(userId, dto, 'individual');
  }

  async publishForUser(userId: string, id: string) {
    return this.publishOwned(userId, id, 'individual');
  }

  async listMineForUser(userId: string, query: ListAgentPropertiesQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const where = userListWhere(userId, query);
    const [items, total] = await Promise.all([
      this.prisma.property.findMany({
        where,
        orderBy: userListOrder(query.sort),
        skip: (page - 1) * limit,
        take: limit,
        select: { ...managedSelect, images: listCoverSelect },
      }),
      this.prisma.property.count({ where }),
    ]);

    return {
      items: items.map(({ images, ...item }) => ({
        ...presentManaged(item),
        coverImageUrl: userOwnedFileUrl(images[0]?.fileId),
      })),
      page,
      limit,
      total,
    };
  }

  async userPortfolioSummary(userId: string) {
    const owned = {
      sellerType: PropertySellerType.INDIVIDUAL,
      ownerUserId: userId,
      deletedAt: null,
    };
    const [total, publiclyVisible, inactive, sold, rented, blocked, draft] =
      await Promise.all([
        this.prisma.property.count({ where: owned }),
        this.prisma.property.count({
          where: { AND: [owned, publicPropertyWhere] },
        }),
        this.prisma.property.count({
          where: { ...owned, status: PropertyStatus.INACTIVE },
        }),
        this.prisma.property.count({
          where: { ...owned, status: PropertyStatus.SOLD },
        }),
        this.prisma.property.count({
          where: { ...owned, status: PropertyStatus.RENTED },
        }),
        this.prisma.property.count({
          where: { ...owned, moderationStatus: ModerationStatus.BLOCKED },
        }),
        this.prisma.property.count({
          where: { ...owned, status: PropertyStatus.DRAFT },
        }),
      ]);

    return {
      total,
      publiclyVisible,
      inactive,
      sold,
      rented,
      blocked,
      draft,
    };
  }

  async openOwnedUserImage(userId: string, fileId: string) {
    return this.openOwnedImage({
      fileId,
      property: {
        deletedAt: null,
        sellerType: PropertySellerType.INDIVIDUAL,
        ownerUserId: userId,
      },
    });
  }

  async getMineForUser(userId: string, id: string) {
    const property = await this.prisma.property.findFirst({
      where: {
        id,
        sellerType: PropertySellerType.INDIVIDUAL,
        ownerUserId: userId,
        deletedAt: null,
      },
      select: { ...managedSelect, images: gallerySelect },
    });

    if (!property) {
      throw new NotFoundException('Property not found');
    }

    return {
      ...presentManaged(property),
      images: property.images.map((image) => ({
        id: image.id,
        url: publicFileUrl(image.fileId)!,
        sortOrder: image.sortOrder,
        isCover: image.isCover,
      })),
    };
  }

  async updateForUser(userId: string, id: string, dto: UpdatePropertyDto) {
    return this.patchOwned(userId, id, dto, async (tx) => {
      await this.lockIndividualUser(tx, userId);
      this.assertIndividualOwner(
        await this.lockIndividualProperty(tx, id),
        userId,
      );
    });
  }

  updateLocationForUser(user: AuthUser, id: string, dto: UpdateLocationDto) {
    return this.confirmLocation(user, id, dto, async (tx) => {
      await this.lockIndividualUser(tx, user.id);
      this.assertIndividualOwner(
        await this.lockIndividualProperty(tx, id),
        user.id,
      );
    });
  }

  async changeStatusForUser(
    userId: string,
    id: string,
    status: PropertyStatus,
  ) {
    const updated = await this.prisma.$transaction(async (tx) => {
      await this.lockIndividualUser(tx, userId);
      const current = this.assertIndividualOwner(
        await this.lockIndividualProperty(tx, id),
        userId,
      );

      if (!canTransitionIndividual(current.status, status)) {
        throw new ConflictException('Invalid status transition');
      }

      if (status === PropertyStatus.ACTIVE) {
        await this.assertReadyToActivate(tx, id);
      }

      return tx.property.update({
        where: { id },
        data: { status },
        select: managedSelect,
      });
    });

    this.logger.log(
      `individual property status propertyId=${id} userId=${userId} status=${status}`,
    );
    if (status === PropertyStatus.ACTIVE) {
      this.analysisEvents?.request('property', id, 'STATUS_ACTIVATED');
    }

    return presentManaged(updated);
  }

  async removeMineForUser(userId: string, id: string) {
    const deleted = await this.prisma.$transaction(async (tx) => {
      await this.lockIndividualUser(tx, userId);
      this.assertIndividualOwner(
        await this.lockIndividualProperty(tx, id),
        userId,
      );

      return tx.property.update({
        where: { id },
        data: { deletedAt: new Date() },
        select: { id: true, deletedAt: true },
      });
    });

    this.logger.log(
      `individual property deleted propertyId=${id} userId=${userId}`,
    );

    return deleted;
  }

  // Developer (CONTRACTOR / CONSTRUCTION_COMPANY) listings reuse the same
  // draft, publish, patch, status, and delete flows as agent listings.
  async createForDeveloper(userId: string, dto: SavePropertyDraftDto) {
    return this.saveDraft(userId, dto, 'developer');
  }

  async publishForDeveloper(userId: string, id: string) {
    return this.publishOwned(userId, id, 'developer');
  }

  async listMineForDeveloper(
    userId: string,
    query: ListDeveloperPropertiesQueryDto,
  ) {
    const profileId = await readDeveloperProfileId(this.prisma, userId);
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const where = agentListWhere(profileId, query, {
      sellerType: PropertySellerType.DEVELOPER,
      developerProfileId: profileId,
      ...(query.projectId ? { projectId: query.projectId } : {}),
    });
    const [items, total] = await Promise.all([
      this.prisma.property.findMany({
        where,
        orderBy: agentListOrder(query.sort),
        skip: (page - 1) * limit,
        take: limit,
        select: { ...managedSelect, images: listCoverSelect },
      }),
      this.prisma.property.count({ where }),
    ]);

    return {
      items: items.map(({ images, ...item }) => ({
        ...presentManaged(item),
        coverImageUrl: developerOwnedFileUrl(images[0]?.fileId),
      })),
      page,
      limit,
      total,
    };
  }

  async developerPortfolioSummary(userId: string) {
    const profileId = await readDeveloperProfileId(this.prisma, userId);
    const owned = {
      sellerType: PropertySellerType.DEVELOPER,
      developerProfileId: profileId,
      deletedAt: null,
    };
    const [total, publiclyVisible, inactive, sold, rented, blocked, draft] =
      await Promise.all([
        this.prisma.property.count({ where: owned }),
        this.prisma.property.count({
          where: { AND: [owned, publicPropertyWhere] },
        }),
        this.prisma.property.count({
          where: { ...owned, status: PropertyStatus.INACTIVE },
        }),
        this.prisma.property.count({
          where: { ...owned, status: PropertyStatus.SOLD },
        }),
        this.prisma.property.count({
          where: { ...owned, status: PropertyStatus.RENTED },
        }),
        this.prisma.property.count({
          where: { ...owned, moderationStatus: ModerationStatus.BLOCKED },
        }),
        this.prisma.property.count({
          where: { ...owned, status: PropertyStatus.DRAFT },
        }),
      ]);

    return { total, publiclyVisible, inactive, sold, rented, blocked, draft };
  }

  async openOwnedDeveloperImage(userId: string, fileId: string) {
    const profileId = await readDeveloperProfileId(this.prisma, userId);

    return this.openOwnedImage({
      fileId,
      property: {
        deletedAt: null,
        sellerType: PropertySellerType.DEVELOPER,
        developerProfileId: profileId,
      },
    });
  }

  async getMineForDeveloper(userId: string, id: string) {
    const profileId = await readDeveloperProfileId(this.prisma, userId);
    const property = await this.prisma.property.findFirst({
      where: {
        id,
        sellerType: PropertySellerType.DEVELOPER,
        developerProfileId: profileId,
        deletedAt: null,
      },
      select: { ...managedSelect, images: gallerySelect },
    });

    if (!property) {
      throw new NotFoundException('Property not found');
    }

    return {
      ...presentManaged(property),
      images: property.images.map((image) => ({
        id: image.id,
        url: publicFileUrl(image.fileId)!,
        sortOrder: image.sortOrder,
        isCover: image.isCover,
      })),
    };
  }

  async updateForDeveloper(userId: string, id: string, dto: UpdatePropertyDto) {
    return this.patchOwned(
      userId,
      id,
      dto,
      async (tx) => {
        const profileId = await lockActiveDeveloper(tx, userId);
        assertOwnedDeveloperProperty(
          await this.lockProperty(tx, id),
          profileId,
        );

        return profileId;
      },
      'developer',
    );
  }

  async changeStatusForDeveloper(
    userId: string,
    id: string,
    status: PropertyStatus,
  ) {
    const updated = await this.prisma.$transaction(async (tx) => {
      const profileId = await lockActiveDeveloper(tx, userId);
      const current = assertOwnedDeveloperProperty(
        await this.lockProperty(tx, id),
        profileId,
      );

      if (!canTransition(current.status, status)) {
        throw new ConflictException('Invalid status transition');
      }

      if (status === PropertyStatus.ACTIVE) {
        await this.assertReadyToActivate(tx, id);
      }

      return tx.property.update({
        where: { id },
        data: { status },
        select: managedSelect,
      });
    });

    this.logger.log(
      `developer property status propertyId=${id} userId=${userId} status=${status}`,
    );
    if (status === PropertyStatus.ACTIVE) {
      this.analysisEvents?.request('property', id, 'STATUS_ACTIVATED');
    }

    return presentManaged(updated);
  }

  async removeMineForDeveloper(userId: string, id: string) {
    const deleted = await this.prisma.$transaction(async (tx) => {
      const profileId = await lockActiveDeveloper(tx, userId);
      assertOwnedDeveloperProperty(await this.lockProperty(tx, id), profileId);

      return tx.property.update({
        where: { id },
        data: { deletedAt: new Date() },
        select: { id: true, deletedAt: true },
      });
    });

    this.logger.log(
      `developer property deleted propertyId=${id} userId=${userId}`,
    );

    return deleted;
  }

  async listPublicForDeveloper(
    slug: string,
    query: ListPublicPropertiesQueryDto,
    userId?: string,
  ) {
    const profile = await this.prisma.developerProfile.findFirst({
      where: { slug, isActive: true, user: { isActive: true } },
      select: { id: true },
    });

    if (!profile) {
      throw new NotFoundException('Developer profile not found');
    }

    return this.listPublic(query, { userId, developerProfileId: profile.id });
  }

  async listPublic(
    query: ListPublicPropertiesQueryDto,
    scope: {
      userId?: string;
      agentProfileId?: string;
      developerProfileId?: string;
      projectId?: string;
    } = {},
  ) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const where = publicListWhere(query, scope);
    const [items, total] = await Promise.all([
      this.prisma.property.findMany({
        where,
        orderBy: orderBy(query.sort ?? 'newest'),
        skip: (page - 1) * limit,
        take: limit,
        select: { ...publicSelect, images: coverSelect },
      }),
      this.prisma.property.count({ where }),
    ]);

    const favoriteIds = await this.favoriteIds(
      scope.userId,
      items.map((item) => item.id),
    );

    return {
      items: items.map((item) =>
        presentPublic(item, false, favoriteIds.has(item.id)),
      ),
      page,
      limit,
      total,
    };
  }

  /**
   * Public map search (PAKET 3): same filters as listPublic, restricted to
   * records with a location confirmed for their current address inside the
   * requested area. Returns only what a marker and its preview card need.
   */
  async mapPublic(query: PropertyMapQueryDto) {
    const area = parseMapArea(query);
    const filter = publicListWhere(query);
    const { distance, truncated } = await matchingCandidates(
      this.prisma,
      'properties',
      area,
      async (ids) =>
        (
          await this.prisma.property.findMany({
            where: { AND: [filter, { id: { in: ids } }] },
            select: { id: true },
          })
        ).map((row) => row.id),
    );
    const where: Prisma.PropertyWhereInput = {
      AND: [filter, { id: { in: [...distance.keys()] } }],
    };
    const byDistance = !!area.circle && query.mapSort !== 'relevance';
    const [rows, total] = await Promise.all([
      this.prisma.property.findMany({
        where,
        orderBy: orderBy(query.sort ?? 'newest'),
        // Radius search is ordered by distance after the read.
        ...(byDistance ? {} : { take: area.limit }),
        select: mapSelect,
      }),
      this.prisma.property.count({ where }),
    ]);
    const ordered = orderForMap(rows, distance, byDistance).slice(
      0,
      area.limit,
    );
    const items = ordered.flatMap((row) => {
      const point = publicCoordinates(row);
      if (point.latitude === null || point.longitude === null) return [];
      return [
        {
          id: row.id,
          title: row.title,
          listingType: row.listingType,
          propertyType: row.propertyType,
          price: formatMoney(row.price),
          currency: row.currency,
          latitude: point.latitude,
          longitude: point.longitude,
          rooms: row.rooms,
          livingRooms: row.livingRooms,
          grossAreaM2: formatMoney(row.grossAreaM2),
          city: row.city?.name ?? null,
          district: row.district?.name ?? null,
          neighborhood: row.neighborhood?.name ?? null,
          projectId: row.projectId,
          coverImageUrl: publicFileUrl(
            (row.images.find((image) => image.isCover) ?? row.images[0])
              ?.fileId,
          ),
          distanceM: distance.get(row.id) ?? null,
        },
      ];
    });
    return {
      items,
      total,
      returned: items.length,
      limit: area.limit,
      // More records match than are returned (marker limit or candidate cap).
      limited: total > items.length || truncated,
      totalIsLowerBound: truncated,
    };
  }

  async listPublicForAgent(
    slug: string,
    query: ListPublicPropertiesQueryDto,
    userId?: string,
  ) {
    const profile = await this.prisma.agentProfile.findFirst({
      where: { slug, isActive: true, user: { isActive: true } },
      select: { id: true },
    });

    if (!profile) {
      throw new NotFoundException('Agent profile not found');
    }

    return this.listPublic(query, { userId, agentProfileId: profile.id });
  }

  async getPublic(id: string, userId?: string) {
    const property = await this.prisma.property.findFirst({
      where: { id, ...publicPropertyWhere },
      select: publicDetailSelect,
    });

    if (!property) {
      throw new NotFoundException('Property not found');
    }

    const favoriteIds = await this.favoriteIds(userId, [property.id]);

    return presentPublic(property, true, favoriteIds.has(property.id));
  }

  async presentPublicCards(propertyIds: string[], userId?: string) {
    if (propertyIds.length === 0) {
      return [];
    }

    const items = await this.prisma.property.findMany({
      where: { id: { in: propertyIds }, ...publicPropertyWhere },
      select: { ...publicSelect, images: coverSelect },
    });
    const favoriteIds = await this.favoriteIds(
      userId,
      items.map((item) => item.id),
    );
    const byId = new Map(
      items.map((item) => [
        item.id,
        presentPublic(item, false, favoriteIds.has(item.id)),
      ]),
    );

    return propertyIds.flatMap((id) => {
      const card = byId.get(id);

      return card ? [card] : [];
    });
  }

  async assertPublic(propertyId: string) {
    const property = await this.prisma.property.findFirst({
      where: { id: propertyId, ...publicPropertyWhere },
      select: { id: true },
    });

    if (!property) {
      throw new NotFoundException('Property not found');
    }
  }

  async listFavorites(userId: string, page: number, limit: number) {
    const where = { userId, property: publicPropertyWhere };
    const [favorites, total] = await Promise.all([
      this.prisma.favorite.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
        select: { propertyId: true },
      }),
      this.prisma.favorite.count({ where }),
    ]);
    const items = await this.publicCards(
      favorites.map((favorite) => favorite.propertyId),
    );

    return { items, page, limit, total };
  }

  async listForAdmin(query: ListAdminPropertiesQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const where = adminPropertyWhere(query);
    const [items, total] = await Promise.all([
      this.prisma.property.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
        select: {
          ...managedSelect,
          images: listCoverSelect,
          _count: {
            select: { images: { where: { deletedAt: null } } },
          },
          agentProfile: {
            select: {
              id: true,
              slug: true,
              companyName: true,
              isActive: true,
              user: {
                select: {
                  id: true,
                  isActive: true,
                  role: true,
                  firstName: true,
                  lastName: true,
                },
              },
            },
          },
          ownerUser: {
            select: {
              id: true,
              role: true,
              isActive: true,
              firstName: true,
              lastName: true,
            },
          },
          developerProfile: { select: adminDeveloperSelect },
          project: { select: { id: true, name: true, deletedAt: true } },
        },
      }),
      this.prisma.property.count({ where }),
    ]);

    return {
      items: items.map((item) => presentAdmin(item, false)),
      page,
      limit,
      total,
    };
  }

  async getForAdmin(id: string) {
    const property = await this.prisma.property.findUnique({
      where: { id },
      select: {
        ...managedSelect,
        images: gallerySelect,
        _count: {
          select: {
            images: { where: { deletedAt: null } },
            favorites: true,
          },
        },
        agentProfile: {
          select: {
            id: true,
            slug: true,
            companyName: true,
            phone: true,
            email: true,
            city: true,
            district: true,
            isActive: true,
            user: {
              select: {
                id: true,
                email: true,
                firstName: true,
                lastName: true,
                role: true,
                isActive: true,
              },
            },
          },
        },
        ownerUser: {
          select: {
            id: true,
            email: true,
            firstName: true,
            lastName: true,
            role: true,
            isActive: true,
          },
        },
        developerProfile: { select: adminDeveloperSelect },
        project: { select: { id: true, name: true, deletedAt: true } },
      },
    });

    if (!property) {
      throw new NotFoundException('Property not found');
    }

    const managementEvents = await this.managementEvents(id);

    return {
      ...presentAdmin(property, true),
      images: property.images.map((image) => ({
        id: image.id,
        fileId: image.fileId,
        url: publicFileUrl(image.fileId)!,
        adminUrl: adminPropertyFileUrl(property.id, image.fileId),
        sortOrder: image.sortOrder,
        isCover: image.isCover,
      })),
      favoriteCount: property._count.favorites,
      managementEvents,
    };
  }

  async summary(query: PropertySummaryQueryDto) {
    const created = await this.createdSeries(query);
    const alive = { deletedAt: null };
    const [
      total,
      publiclyVisible,
      deleted,
      statusRows,
      moderationRows,
      sellerRows,
      listingRows,
      typeRows,
      crossRows,
      cityRows,
    ] = await Promise.all([
      this.prisma.property.count({ where: alive }),
      this.prisma.property.count({ where: publicPropertyWhere }),
      this.prisma.property.count({ where: { deletedAt: { not: null } } }),
      this.prisma.property.groupBy({
        by: ['status'],
        where: alive,
        _count: { _all: true },
      }),
      this.prisma.property.groupBy({
        by: ['moderationStatus'],
        where: alive,
        _count: { _all: true },
      }),
      this.prisma.property.groupBy({
        by: ['sellerType'],
        where: alive,
        _count: { _all: true },
      }),
      this.prisma.property.groupBy({
        by: ['listingType'],
        where: alive,
        _count: { _all: true },
      }),
      this.prisma.property.groupBy({
        by: ['propertyType'],
        where: alive,
        _count: { _all: true },
      }),
      this.prisma.property.groupBy({
        by: ['status', 'moderationStatus'],
        where: alive,
        _count: { _all: true },
      }),
      this.prisma.property.groupBy({
        by: ['cityId'],
        where: alive,
        _count: { _all: true },
      }),
    ]);
    const cities = await this.prisma.city.findMany({
      where: {
        id: {
          in: cityRows.flatMap((row) => (row.cityId ? [row.cityId] : [])),
        },
      },
      select: { id: true, name: true },
    });
    const cityName = new Map(cities.map((city) => [city.id, city.name]));

    return {
      total,
      publiclyVisible,
      deleted,
      statuses: fillCounts(
        propertyStatusKeys,
        statusRows.map((row) => ({ key: row.status, count: row._count._all })),
      ),
      moderation: fillCounts(
        moderationStatusKeys,
        moderationRows.map((row) => ({
          key: row.moderationStatus,
          count: row._count._all,
        })),
      ),
      sellerTypes: fillCounts(
        sellerTypeKeys,
        sellerRows.map((row) => ({
          key: row.sellerType,
          count: row._count._all,
        })),
      ),
      listingTypes: fillCounts(
        listingTypeKeys,
        listingRows.flatMap((row) =>
          row.listingType
            ? [{ key: row.listingType, count: row._count._all }]
            : [],
        ),
      ),
      propertyTypes: fillCounts(
        propertyTypeKeys,
        typeRows.flatMap((row) =>
          row.propertyType
            ? [{ key: row.propertyType, count: row._count._all }]
            : [],
        ),
      ),
      statusModeration: statusModerationMatrix(
        crossRows.map((row) => ({
          status: row.status,
          moderationStatus: row.moderationStatus,
          count: row._count._all,
        })),
      ),
      cities: cityDistribution(
        total,
        cityRows.flatMap((row) =>
          row.cityId
            ? [
                {
                  id: row.cityId,
                  name: cityName.get(row.cityId) ?? '',
                  count: row._count._all,
                },
              ]
            : [],
        ),
      ),
      created,
    };
  }

  async moderate(
    adminId: string,
    id: string,
    moderationStatus: ModerationStatus,
    reason: string,
  ) {
    const trimmedReason = reason.trim();
    const updated = await this.prisma.$transaction(async (tx) => {
      const current = await this.lockProperty(tx, id);

      if (!current || current.deletedAt !== null) {
        throw new NotFoundException('Property not found');
      }

      await this.lockActiveAdmin(tx, adminId);

      if (current.moderationStatus !== moderationStatus) {
        await tx.property.update({
          where: { id },
          data: {
            moderationStatus,
            moderationReason: trimmedReason,
            moderatedAt: new Date(),
            moderatedById: adminId,
          },
        });
        await this.audit.record(tx, {
          actorUserId: adminId,
          action:
            moderationStatus === ModerationStatus.BLOCKED
              ? AuditAction.PROPERTY_MODERATION_BLOCKED
              : AuditAction.PROPERTY_MODERATION_ALLOWED,
          entityType: 'PROPERTY',
          entityId: id,
          metadata: {
            previousModerationStatus: current.moderationStatus,
            nextModerationStatus: moderationStatus,
            reason: trimmedReason,
            propertyStatus: current.status,
            sellerType: current.sellerType,
            ...(current.ownerUserId
              ? { ownerUserId: current.ownerUserId }
              : {}),
            ...(current.agentProfileId
              ? { agentProfileId: current.agentProfileId }
              : {}),
            ...(current.developerProfileId
              ? { developerProfileId: current.developerProfileId }
              : {}),
          },
        });
      }

      return tx.property.findUniqueOrThrow({
        where: { id },
        select: visibilitySelect,
      });
    });

    this.logger.log(
      `property moderation propertyId=${id} adminId=${adminId} moderationStatus=${updated.moderationStatus}`,
    );

    return {
      id: updated.id,
      status: updated.status,
      moderationStatus: updated.moderationStatus,
      publiclyVisible: isPubliclyVisible(updated),
    };
  }

  deactivate(adminId: string, id: string, reason: string) {
    return this.moderate(adminId, id, ModerationStatus.BLOCKED, reason);
  }

  async removeForAdmin(adminId: string, id: string, reason: string) {
    const deleted = await this.prisma.$transaction(async (tx) => {
      const current = await this.lockProperty(tx, id);

      if (!current || current.deletedAt !== null) {
        throw new NotFoundException('Property not found');
      }

      const property = await tx.property.update({
        where: { id },
        data: { deletedAt: new Date() },
        select: { id: true, deletedAt: true, agentProfileId: true },
      });
      await this.audit.record(tx, {
        actorUserId: adminId,
        action: AuditAction.PROPERTY_DELETED_BY_ADMIN,
        entityType: 'PROPERTY',
        entityId: id,
        metadata: { reason },
      });

      return property;
    });

    this.logger.log(`property deleted propertyId=${id} adminId=${adminId}`);

    return { id: deleted.id, deletedAt: deleted.deletedAt };
  }

  private async saveDraft(
    userId: string,
    dto: SavePropertyDraftDto,
    kind: OwnerKind,
  ) {
    assertProjectUsage(kind, dto.projectId);
    const data = draftColumns(dto);
    const saved = await this.prisma.$transaction(async (tx) => {
      const owner =
        kind === 'agent'
          ? {
              agentProfileId: await this.lockProfile(tx, userId),
              ownerUserId: null,
              developerProfileId: null,
            }
          : kind === 'developer'
            ? {
                agentProfileId: null,
                ownerUserId: null,
                developerProfileId: await lockActiveDeveloper(tx, userId),
              }
            : {
                agentProfileId: null,
                ownerUserId: userId,
                developerProfileId: null,
              };
      if (kind === 'individual') await this.lockIndividualUser(tx, userId);
      await this.applyDraftLocation(tx, data, dto);

      if (kind === 'developer' && dto.projectId !== undefined) {
        data.projectId = await this.ownedProjectId(
          tx,
          owner.developerProfileId!,
          dto.projectId,
        );
      }

      const ownerWhere =
        kind === 'agent'
          ? { agentProfileId: owner.agentProfileId }
          : kind === 'developer'
            ? { developerProfileId: owner.developerProfileId }
            : { ownerUserId: userId };
      const existing = dto.clientRequestId
        ? await tx.property.findFirst({
            where: {
              clientRequestId: dto.clientRequestId,
              deletedAt: null,
              ...ownerWhere,
            },
            select: { id: true, status: true },
          })
        : null;

      if (existing && existing.status !== PropertyStatus.DRAFT) {
        return tx.property.findUniqueOrThrow({
          where: { id: existing.id },
          select: managedSelect,
        });
      }

      // Drafts may hold an incomplete structured address; completeness is
      // checked on publish.
      const stored = existing
        ? await tx.property.findUniqueOrThrow({
            where: { id: existing.id },
            select: {
              ...structuredAddressSelect,
              cityId: true,
              districtId: true,
              neighborhoodId: true,
              propertyType: true,
              inSite: true,
              projectId: true,
              latitude: true,
              longitude: true,
            },
          })
        : null;
      const nextProjectId =
        data.projectId !== undefined
          ? (data.projectId as string | null)
          : (stored?.projectId ?? null);
      const addressData = await resolveStructuredAddress(tx, {
        target: 'property',
        current: stored,
        input: pickStructuredInput('property', dto),
        addressGiven: dto.address !== undefined,
        location: {
          cityId: dto.cityId ?? stored?.cityId ?? null,
          districtId: dto.districtId ?? stored?.districtId ?? null,
          neighborhoodId: dto.neighborhoodId ?? stored?.neighborhoodId ?? null,
        },
        contextChanged: true,
        propertyType: dto.propertyType ?? stored?.propertyType ?? null,
        inSite: dto.inSite ?? stored?.inSite ?? false,
        projectBlockCount: await projectBlockCount(tx, nextProjectId),
        requireComplete: false,
      });
      if (addressData) Object.assign(data, addressData);
      Object.assign(
        data,
        await locationAfterAddressChange(tx, data, stored, addressData),
      );

      if (existing) {
        return tx.property.update({
          where: { id: existing.id },
          data,
          select: managedSelect,
        });
      }

      try {
        return await tx.property.create({
          data: {
            ...data,
            sellerType:
              kind === 'agent'
                ? PropertySellerType.AGENT
                : kind === 'developer'
                  ? PropertySellerType.DEVELOPER
                  : PropertySellerType.INDIVIDUAL,
            ownerUserId: owner.ownerUserId,
            agentProfileId: owner.agentProfileId,
            developerProfileId: owner.developerProfileId,
            status: PropertyStatus.DRAFT,
            currency: Currency.TRY,
            clientRequestId: dto.clientRequestId ?? null,
          } as Prisma.PropertyUncheckedCreateInput,
          select: managedSelect,
        });
      } catch (error) {
        if (!dto.clientRequestId || !isUniqueViolation(error)) throw error;
        const raced = await tx.property.findFirst({
          where: {
            clientRequestId: dto.clientRequestId,
            deletedAt: null,
            ...ownerWhere,
          },
          select: managedSelect,
        });
        if (!raced) throw error;
        return raced;
      }
    });

    this.logger.log(
      `property draft saved propertyId=${saved.id} userId=${userId}`,
    );
    return presentManaged(saved);
  }

  updateLocationForDeveloper(
    user: AuthUser,
    id: string,
    dto: UpdateLocationDto,
  ) {
    return this.confirmLocation(user, id, dto, async (tx) => {
      const profileId = await lockActiveDeveloper(tx, user.id);
      assertOwnedDeveloperProperty(await this.lockProperty(tx, id), profileId);
    });
  }

  // Location confirmation (candidate or manual pin). Provider calls run
  // before the transaction; inside it the row is locked, ownership and the
  // address fingerprint are re-checked, and address + location are written
  // in one update.
  private async confirmLocation(
    user: AuthUser,
    id: string,
    dto: UpdateLocationDto,
    authorize: (tx: Tx) => Promise<void>,
  ) {
    const prepared = await this.location.prepareConfirmation(
      user,
      'property',
      id,
      dto,
    );
    const check = await this.prisma.$transaction(async (tx) => {
      await authorize(tx);
      return this.location.applyConfirmation(tx, 'property', id, dto, prepared);
    });
    const row = await this.prisma.property.findUniqueOrThrow({
      where: { id },
      select: managedSelect,
    });
    this.logger.log(
      `property location confirmed propertyId=${id} userId=${user.id}`,
    );
    this.analysisEvents?.request('property', id, 'LOCATION_CONFIRMED');
    return { ...presentManaged(row), locationCheck: check };
  }

  private async publishOwned(userId: string, id: string, kind: OwnerKind) {
    const published = await this.prisma.$transaction(async (tx) => {
      if (kind === 'agent') {
        const profileId = await this.lockProfile(tx, userId);
        this.assertOwner(await this.lockProperty(tx, id), profileId);
      } else if (kind === 'developer') {
        const profileId = await lockActiveDeveloper(tx, userId);
        assertOwnedDeveloperProperty(
          await this.lockProperty(tx, id),
          profileId,
        );
      } else {
        await this.lockIndividualUser(tx, userId);
        this.assertIndividualOwner(
          await this.lockIndividualProperty(tx, id),
          userId,
        );
      }

      const current = await tx.property.findUniqueOrThrow({
        where: { id },
        select: { status: true },
      });

      if (current.status === PropertyStatus.ACTIVE) {
        return tx.property.findUniqueOrThrow({
          where: { id },
          select: managedSelect,
        });
      }

      if (current.status !== PropertyStatus.DRAFT) {
        throw new ConflictException('Invalid status transition');
      }

      await this.assertReadyToActivate(tx, id);

      return tx.property.update({
        where: { id },
        data: { status: PropertyStatus.ACTIVE },
        select: managedSelect,
      });
    });

    this.logger.log(`property published propertyId=${id} userId=${userId}`);
    this.analysisEvents?.request('property', id, 'PUBLISHED');
    return presentManaged(published);
  }

  private async assertReadyToActivate(tx: Tx, id: string) {
    const row = await tx.property.findUniqueOrThrow({
      where: { id },
      select: {
        propertyType: true,
        title: true,
        description: true,
        listingType: true,
        price: true,
        grossAreaM2: true,
        netAreaM2: true,
        rooms: true,
        livingRooms: true,
        floor: true,
        totalFloors: true,
        heatingType: true,
        cityId: true,
        districtId: true,
        neighborhoodId: true,
        address: true,
        inSite: true,
        projectId: true,
        ...structuredAddressSelect,
        ...locationStateSelect,
        latitude: true,
        longitude: true,
      },
    });

    if (row.propertyType === PropertyType.LAND) {
      await tx.property.update({ where: { id }, data: landRecord });
      Object.assign(row, landRecord);
    }

    if (row.cityId && row.districtId && row.neighborhoodId) {
      await assertLocation(tx, row.cityId, row.districtId, row.neighborhoodId);
    }

    const images = await tx.propertyImage.findMany({
      where: { propertyId: id, deletedAt: null },
      select: { isCover: true },
    });
    const { projectId, ...publishRow } = row;
    assertPublishable({ ...publishRow, structured: row }, images, {
      projectBlockCount: await projectBlockCount(tx, projectId),
    });
    // Strict mode (Paket 2): a confirmed location for the current address.
    assertLocationPublishable(row);
  }

  private async applyDraftLocation(
    tx: Tx,
    data: Prisma.PropertyUncheckedUpdateInput,
    dto: SavePropertyDraftDto,
  ) {
    const ids = [dto.cityId, dto.districtId, dto.neighborhoodId];
    const provided = ids.filter((value) => value !== undefined);

    if (provided.length === 0) return;

    if (!dto.cityId || !dto.districtId || !dto.neighborhoodId) {
      throw new BadRequestException('Location fields must be updated together');
    }

    await assertLocation(tx, dto.cityId, dto.districtId, dto.neighborhoodId);
    data.cityId = dto.cityId;
    data.districtId = dto.districtId;
    data.neighborhoodId = dto.neighborhoodId;
  }

  private async patchOwned(
    userId: string,
    id: string,
    dto: UpdatePropertyDto,
    authorize: (tx: Tx) => Promise<string | void>,
    kind: OwnerKind = 'agent',
  ) {
    assertProjectUsage(kind, dto.projectId);
    const data: Prisma.PropertyUncheckedUpdateInput = buildPatch(dto);
    const locationIds = [dto.cityId, dto.districtId, dto.neighborhoodId];
    const providedLocations = locationIds.filter(
      (value) => value !== undefined,
    );

    if (providedLocations.length > 0 && providedLocations.length < 3) {
      throw new BadRequestException('Location fields must be updated together');
    }

    const structuredInput = pickStructuredInput('property', dto);

    if (
      Object.keys(data).length === 0 &&
      providedLocations.length === 0 &&
      dto.projectId === undefined &&
      Object.keys(structuredInput).length === 0
    ) {
      throw new BadRequestException('No fields to update');
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const ownerProfileId = await authorize(tx);

      if (kind === 'developer' && dto.projectId !== undefined) {
        data.projectId = await this.ownedProjectId(
          tx,
          ownerProfileId as string,
          dto.projectId,
        );
      }

      if (dto.cityId && dto.districtId && dto.neighborhoodId) {
        await assertLocation(
          tx,
          dto.cityId,
          dto.districtId,
          dto.neighborhoodId,
        );
        Object.assign(data, {
          cityId: dto.cityId,
          districtId: dto.districtId,
          neighborhoodId: dto.neighborhoodId,
        });
      }
      const current = await tx.property.findUniqueOrThrow({
        where: { id },
        select: {
          propertyType: true,
          grossAreaM2: true,
          netAreaM2: true,
          floor: true,
          totalFloors: true,
          status: true,
          inSite: true,
          projectId: true,
          cityId: true,
          districtId: true,
          neighborhoodId: true,
          latitude: true,
          longitude: true,
          ...structuredAddressSelect,
        },
      });
      const nextType = data.propertyType ?? current.propertyType;
      const nextProjectId =
        data.projectId !== undefined
          ? (data.projectId as string | null)
          : current.projectId;
      // Only address-relevant changes recompute address/fingerprint; a
      // price or description PATCH leaves them as they are.
      const addressData = await resolveStructuredAddress(tx, {
        target: 'property',
        current,
        input: structuredInput,
        addressGiven: dto.address !== undefined,
        location: {
          cityId: dto.cityId ?? current.cityId,
          districtId: dto.districtId ?? current.districtId,
          neighborhoodId: dto.neighborhoodId ?? current.neighborhoodId,
        },
        contextChanged:
          providedLocations.length > 0 ||
          dto.propertyType !== undefined ||
          dto.inSite !== undefined ||
          dto.projectId !== undefined,
        propertyType: nextType as PropertyType | null,
        inSite: dto.inSite ?? current.inSite,
        projectBlockCount: await projectBlockCount(tx, nextProjectId),
        requireComplete: current.status !== PropertyStatus.DRAFT,
      });
      if (addressData) Object.assign(data, addressData);
      assertPublishedAddressUnchanged(
        current.status === PropertyStatus.ACTIVE,
        current.addressKind
          ? !!addressData &&
              addressData.addressFingerprint !== current.addressFingerprint
          : !!addressData ||
              dto.address !== undefined ||
              providedLocations.length > 0,
      );
      Object.assign(
        data,
        await locationAfterAddressChange(tx, data, current, addressData),
      );

      if (nextType === PropertyType.LAND) {
        Object.assign(data, landRecord);
      }

      const grossAreaM2 = data.grossAreaM2 ?? current.grossAreaM2;
      const netAreaM2 =
        data.netAreaM2 === undefined ? current.netAreaM2 : data.netAreaM2;
      const floor = data.floor === undefined ? current.floor : data.floor;
      const totalFloors =
        data.totalFloors === undefined ? current.totalFloors : data.totalFloors;
      if (grossAreaM2 instanceof Prisma.Decimal) {
        assertAreaPair(
          grossAreaM2,
          netAreaM2 instanceof Prisma.Decimal ? netAreaM2 : null,
        );
      } else if (netAreaM2 instanceof Prisma.Decimal) {
        throw new BadRequestException('Net area cannot exceed gross area');
      }
      assertFloors(
        typeof floor === 'number' ? floor : null,
        typeof totalFloors === 'number' ? totalFloors : null,
      );

      return tx.property.update({
        where: { id },
        data,
        select: managedSelect,
      });
    });

    this.logger.log(`property updated propertyId=${id} userId=${userId}`);

    return presentManaged(updated);
  }

  private async openOwnedImage(where: {
    fileId: string;
    property: Prisma.PropertyWhereInput;
  }) {
    const image = await this.prisma.propertyImage.findFirst({
      where: {
        fileId: where.fileId,
        deletedAt: null,
        property: where.property,
        file: {
          deletedAt: null,
          category: FileCategory.PROPERTY_IMAGE,
        },
      },
      select: {
        file: {
          select: {
            storageKey: true,
            mimeType: true,
            originalName: true,
          },
        },
      },
    });

    if (!image) {
      throw new NotFoundException('File not found');
    }

    return {
      stream: await this.storage.open(image.file.storageKey),
      mimeType: image.file.mimeType,
      originalName: image.file.originalName,
    };
  }

  private async profileId(userId: string) {
    const profile = await this.prisma.agentProfile.findUnique({
      where: { userId },
      select: { id: true, user: { select: { role: true, isActive: true } } },
    });

    if (!profile || profile.user.role !== Role.AGENT) {
      throw new ForbiddenException('Agent profile not found');
    }

    if (!profile.user.isActive) {
      throw new UnauthorizedException('Unauthorized');
    }

    return profile.id;
  }

  private lockProfile(tx: Tx, userId: string) {
    return lockActiveAgent(tx, userId);
  }

  private async lockIndividualUser(tx: Tx, userId: string) {
    const rows = await tx.$queryRaw<
      Array<{ id: string; userActive: boolean; role: string }>
    >`
      SELECT id, "isActive" AS "userActive", role::text AS role
      FROM users
      WHERE id = ${userId}::uuid
      FOR UPDATE
    `;
    const row = rows[0];

    if (!row || row.role !== Role.USER) {
      throw new ForbiddenException('Forbidden');
    }

    if (!row.userActive) {
      throw new UnauthorizedException('Unauthorized');
    }
  }

  private async lockIndividualProperty(tx: Tx, id: string) {
    const rows = await tx.$queryRaw<
      Array<{
        id: string;
        status: PropertyStatus;
        sellerType: string;
        ownerUserId: string | null;
        deletedAt: Date | null;
      }>
    >`
      SELECT id,
             status::text AS status,
             "sellerType"::text AS "sellerType",
             "ownerUserId",
             "deletedAt"
      FROM properties
      WHERE id = ${id}::uuid
      FOR UPDATE
    `;

    return rows[0] ?? null;
  }

  private assertIndividualOwner(
    row: {
      status: PropertyStatus;
      sellerType: string;
      ownerUserId: string | null;
      deletedAt: Date | null;
    } | null,
    userId: string,
  ) {
    if (
      !row ||
      row.deletedAt !== null ||
      row.sellerType !== PropertySellerType.INDIVIDUAL ||
      row.ownerUserId !== userId
    ) {
      throw new NotFoundException('Property not found');
    }

    return row;
  }

  private async portfolioSeries(
    profileId: string,
    query: PropertySummaryQueryDto,
  ) {
    if (!query.createdFrom && !query.createdTo && !query.bucket) {
      return null;
    }

    if (!query.createdFrom || !query.createdTo || !query.bucket) {
      throw new BadRequestException(
        'createdFrom, createdTo, and bucket are required together',
      );
    }

    const from = parseCreatedBound(query.createdFrom, 'start');
    const to = parseCreatedBound(query.createdTo, 'end');

    if (!from || !to) {
      throw new BadRequestException('Invalid date');
    }

    if (from.getTime() > to.getTime()) {
      throw new BadRequestException('createdFrom must not be after createdTo');
    }

    const bucket = query.bucket;
    const rows = await this.prisma.$queryRaw<
      Array<{ bucket: string; count: number }>
    >`
      SELECT to_char(
               date_trunc(${bucket}::text, "createdAt"),
               'YYYY-MM-DD"T"HH24:MI:SS"Z"'
             ) AS bucket,
             COUNT(*)::int AS count
      FROM properties
      WHERE "deletedAt" IS NULL
        AND "agentProfileId" = CAST(${profileId} AS uuid)
        AND "createdAt" >= ${from}
        AND "createdAt" <= ${to}
      GROUP BY 1
      ORDER BY 1
    `;
    const points = registrationPoints(from, to, bucket, rows);

    if (!points) {
      throw new BadRequestException(
        bucket === 'day'
          ? 'Day range cannot exceed 366 days'
          : 'Month range cannot exceed 36 months',
      );
    }

    return {
      from: from.toISOString(),
      to: to.toISOString(),
      bucket,
      total: points.reduce((sum, point) => sum + point.count, 0),
      points,
    };
  }

  private async createdSeries(query: PropertySummaryQueryDto) {
    if (!query.createdFrom && !query.createdTo && !query.bucket) {
      return null;
    }

    if (!query.createdFrom || !query.createdTo || !query.bucket) {
      throw new BadRequestException(
        'createdFrom, createdTo, and bucket are required together',
      );
    }

    const from = parseCreatedBound(query.createdFrom, 'start');
    const to = parseCreatedBound(query.createdTo, 'end');

    if (!from || !to) {
      throw new BadRequestException('Invalid date');
    }

    if (from.getTime() > to.getTime()) {
      throw new BadRequestException('createdFrom must not be after createdTo');
    }

    const bucket = query.bucket;
    const rows = await this.prisma.$queryRaw<
      Array<{ bucket: string; count: number }>
    >`
      SELECT to_char(
               date_trunc(${bucket}::text, "createdAt"),
               'YYYY-MM-DD"T"HH24:MI:SS"Z"'
             ) AS bucket,
             COUNT(*)::int AS count
      FROM properties
      WHERE "deletedAt" IS NULL
        AND "createdAt" >= ${from}
        AND "createdAt" <= ${to}
      GROUP BY 1
      ORDER BY 1
    `;
    const points = registrationPoints(from, to, bucket, rows);

    if (!points) {
      throw new BadRequestException(
        bucket === 'day'
          ? 'Day range cannot exceed 366 days'
          : 'Month range cannot exceed 36 months',
      );
    }

    return {
      from: from.toISOString(),
      to: to.toISOString(),
      bucket,
      total: points.reduce((sum, point) => sum + point.count, 0),
      points,
    };
  }

  private async managementEvents(propertyId: string) {
    const where = {
      OR: [
        {
          entityType: 'PROPERTY',
          entityId: propertyId,
          action: {
            in: [
              AuditAction.PROPERTY_MODERATION_BLOCKED,
              AuditAction.PROPERTY_MODERATION_ALLOWED,
              AuditAction.PROPERTY_DELETED_BY_ADMIN,
              AuditAction.PROPERTY_DEACTIVATED_BY_ADMIN,
            ],
          },
        },
        {
          entityType: 'PROPERTY_IMAGE',
          action: AuditAction.PROPERTY_IMAGE_DELETED_BY_ADMIN,
          metadata: {
            path: ['propertyId'],
            equals: propertyId,
          },
        },
      ],
    };
    const [items, total] = await Promise.all([
      this.prisma.auditLog.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 10,
        select: {
          id: true,
          actorUserId: true,
          action: true,
          entityType: true,
          entityId: true,
          metadata: true,
          createdAt: true,
        },
      }),
      this.prisma.auditLog.count({ where }),
    ]);

    return { items, page: 1, limit: 10, total };
  }

  private async lockActiveAdmin(tx: Tx, actorUserId: string) {
    const actors = await tx.$queryRaw<
      Array<{ id: string; role: string; isActive: boolean }>
    >`
      SELECT id, role::text AS role, "isActive"
      FROM users
      WHERE id = ${actorUserId}::uuid
      FOR SHARE
    `;
    const actor = actors[0];

    if (!actor || !actor.isActive || actor.role !== Role.ADMIN) {
      throw new ForbiddenException('Forbidden');
    }
  }

  private async lockProperty(tx: Tx, id: string) {
    const rows = await tx.$queryRaw<
      Array<{
        id: string;
        status: PropertyStatus;
        moderationStatus: ModerationStatus;
        sellerType: string;
        ownerUserId: string | null;
        agentProfileId: string | null;
        developerProfileId: string | null;
        deletedAt: Date | null;
      }>
    >`
      SELECT id,
             status::text AS status,
             "moderationStatus"::text AS "moderationStatus",
             "sellerType"::text AS "sellerType",
             "ownerUserId",
             "agentProfileId",
             "developerProfileId",
             "deletedAt"
      FROM properties
      WHERE id = ${id}::uuid
      FOR UPDATE
    `;

    return rows[0] ?? null;
  }

  private assertOwner(
    row: {
      status: PropertyStatus;
      sellerType: string;
      agentProfileId: string | null;
      deletedAt: Date | null;
    } | null,
    profileId: string,
  ) {
    return assertOwnedAgentProperty(row, profileId);
  }

  // A developer listing may only point at a live project of the same profile.
  // The composite foreign key enforces the same rule in the database.
  private async ownedProjectId(
    tx: Tx,
    developerProfileId: string,
    projectId: string | null,
  ) {
    if (projectId === null) {
      return null;
    }

    const project = await tx.project.findFirst({
      where: { id: projectId, developerProfileId, deletedAt: null },
      select: { id: true },
    });

    if (!project) {
      throw new NotFoundException('Project not found');
    }

    return project.id;
  }

  private async favoriteIds(userId: string | undefined, propertyIds: string[]) {
    if (!userId || propertyIds.length === 0) {
      return new Set<string>();
    }

    const rows = await this.prisma.favorite.findMany({
      where: { userId, propertyId: { in: propertyIds } },
      select: { propertyId: true },
    });

    return new Set(rows.map((row) => row.propertyId));
  }

  private async publicCards(propertyIds: string[]) {
    if (propertyIds.length === 0) {
      return [];
    }

    const items = await this.prisma.property.findMany({
      where: { id: { in: propertyIds }, ...publicPropertyWhere },
      select: { ...publicSelect, images: coverSelect },
    });
    const byId = new Map(
      items.map((item) => [item.id, presentPublic(item, false, true)]),
    );

    return propertyIds.flatMap((id) => {
      const card = byId.get(id);
      return card ? [card] : [];
    });
  }
}

const landRecord = {
  rooms: 0,
  livingRooms: 0,
  floor: null,
  totalFloors: null,
  heatingType: null,
  hasElevator: false,
};

const adminDeveloperSelect = {
  id: true,
  slug: true,
  displayName: true,
  profileType: true,
  isActive: true,
  user: {
    select: {
      id: true,
      email: true,
      firstName: true,
      lastName: true,
      role: true,
      isActive: true,
    },
  },
} as const;

function assertProjectUsage(
  kind: OwnerKind,
  projectId: string | null | undefined,
) {
  if (kind !== 'developer' && projectId !== undefined) {
    throw new BadRequestException(
      'projectId is only used for developer listings',
    );
  }
}

function sellerFilterWhere(
  filter: PublicSellerFilter | undefined,
): Prisma.PropertyWhereInput {
  if (filter === 'INDIVIDUAL') {
    return { sellerType: PropertySellerType.INDIVIDUAL };
  }

  if (filter === 'AGENT') {
    return { sellerType: PropertySellerType.AGENT };
  }

  if (filter === 'CONTRACTOR' || filter === 'CONSTRUCTION_COMPANY') {
    return {
      sellerType: PropertySellerType.DEVELOPER,
      developerProfile: { profileType: filter },
    };
  }

  return {};
}

function buildPatch(dto: UpdatePropertyDto) {
  return {
    ...(dto.title !== undefined ? { title: dto.title } : {}),
    ...(dto.description !== undefined ? { description: dto.description } : {}),
    ...(dto.listingType !== undefined ? { listingType: dto.listingType } : {}),
    ...(dto.propertyType !== undefined
      ? { propertyType: dto.propertyType }
      : {}),
    ...(dto.price !== undefined ? { price: parseMoney(dto.price) } : {}),
    ...(dto.grossAreaM2 !== undefined
      ? { grossAreaM2: parseArea(dto.grossAreaM2) }
      : {}),
    ...(dto.netAreaM2 !== undefined
      ? { netAreaM2: parseArea(dto.netAreaM2) }
      : {}),
    ...(dto.rooms !== undefined ? { rooms: dto.rooms } : {}),
    ...(dto.livingRooms !== undefined ? { livingRooms: dto.livingRooms } : {}),
    ...(dto.buildingAge !== undefined ? { buildingAge: dto.buildingAge } : {}),
    ...(dto.floor !== undefined ? { floor: dto.floor } : {}),
    ...(dto.totalFloors !== undefined ? { totalFloors: dto.totalFloors } : {}),
    ...(dto.heatingType !== undefined ? { heatingType: dto.heatingType } : {}),
    ...(dto.address !== undefined ? { address: dto.address } : {}),
    ...(dto.latitude !== undefined
      ? { latitude: parseLatitude(dto.latitude) }
      : {}),
    ...(dto.longitude !== undefined
      ? { longitude: parseLongitude(dto.longitude) }
      : {}),
    ...(dto.isFurnished !== undefined ? { isFurnished: dto.isFurnished } : {}),
    ...(dto.hasBalcony !== undefined ? { hasBalcony: dto.hasBalcony } : {}),
    ...(dto.hasElevator !== undefined ? { hasElevator: dto.hasElevator } : {}),
    ...(dto.hasParking !== undefined ? { hasParking: dto.hasParking } : {}),
    ...(dto.inSite !== undefined ? { inSite: dto.inSite } : {}),
  };
}

function orderBy(sort: 'newest' | 'oldest' | 'price_asc' | 'price_desc') {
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

function queryDecimal(value: string | undefined) {
  if (value === undefined) {
    return undefined;
  }

  const normalized = normalizeDecimal(value, 2);

  if (typeof normalized !== 'string') {
    throw new BadRequestException('Invalid price range');
  }

  return new Prisma.Decimal(normalized);
}

type PlaceName = { name: string };

type Located = {
  cityId: string | null;
  districtId: string | null;
  neighborhoodId: string | null;
  city: PlaceName | null;
  district: PlaceName | null;
  neighborhood: PlaceName | null;
};

function presentManaged(
  row: Located &
    StructuredAddressRow & {
      id: string;
      sellerType: string;
      agentProfileId: string | null;
      developerProfileId?: string | null;
      projectId?: string | null;
      title: string | null;
      description: string | null;
      listingType: string | null;
      propertyType: string | null;
      status: string;
      moderationStatus: string;
      moderationReason: string | null;
      moderatedAt: Date | null;
      price: Prisma.Decimal | null;
      currency: string;
      grossAreaM2: Prisma.Decimal | null;
      netAreaM2: Prisma.Decimal | null;
      rooms: number | null;
      livingRooms: number | null;
      buildingAge: number | null;
      floor: number | null;
      totalFloors: number | null;
      heatingType: string | null;
      address: string | null;
      latitude: Prisma.Decimal | null;
      longitude: Prisma.Decimal | null;
      isFurnished: boolean;
      hasBalcony: boolean;
      hasElevator: boolean;
      hasParking: boolean;
      inSite: boolean;
      createdAt: Date;
      updatedAt: Date;
      deletedAt: Date | null;
    },
) {
  return {
    ...presentFields(row),
    sellerType: row.sellerType,
    agentProfileId: row.agentProfileId,
    ...(row.sellerType === PropertySellerType.DEVELOPER
      ? {
          developerProfileId: row.developerProfileId ?? null,
          projectId: row.projectId ?? null,
        }
      : {}),
    moderationStatus: row.moderationStatus,
    moderationReason: row.moderationReason,
    moderatedAt: row.moderatedAt,
    updatedAt: row.updatedAt,
    deletedAt: row.deletedAt,
  };
}

function presentPublic(
  row: Located &
    StructuredAddressRow & {
      id: string;
      sellerType: PropertySellerType;
      title: string | null;
      description: string | null;
      listingType: string | null;
      propertyType: string | null;
      status: string;
      price: Prisma.Decimal | null;
      currency: string;
      grossAreaM2: Prisma.Decimal | null;
      netAreaM2: Prisma.Decimal | null;
      rooms: number | null;
      livingRooms: number | null;
      buildingAge: number | null;
      floor: number | null;
      totalFloors: number | null;
      heatingType: string | null;
      address: string | null;
      latitude: Prisma.Decimal | null;
      longitude: Prisma.Decimal | null;
      isFurnished: boolean;
      hasBalcony: boolean;
      hasElevator: boolean;
      hasParking: boolean;
      inSite: boolean;
      createdAt: Date;
      images?: Array<{
        id?: string;
        sortOrder?: number;
        isCover?: boolean;
        fileId: string;
      }>;
      agentProfile: {
        slug: string;
        companyName: string;
        phone: string;
        logoFileId: string | null;
      } | null;
      developerProfile?: {
        slug: string;
        displayName: string;
        profileType: string;
        phone: string;
        logoFileId: string | null;
      } | null;
      project?: {
        id: string;
        name: string | null;
        status: string;
        moderationStatus: string;
        deletedAt: Date | null;
        developerProfile: {
          isActive: boolean;
          user: { isActive: boolean };
        };
        city?: { name: string } | null;
        district?: { name: string } | null;
        images?: Array<{ fileId: string }>;
      } | null;
    },
  detail: boolean,
  isFavorite: boolean,
) {
  const images = row.images ?? [];
  const cover = images.find((image) => image.isCover) ?? images[0];

  if (row.sellerType === PropertySellerType.DEVELOPER && row.developerProfile) {
    const developer = row.developerProfile;

    return {
      ...presentFields(row, 'public'),
      sellerType: PropertySellerType.DEVELOPER,
      sellerProfileType: developer.profileType,
      sellerName: developer.displayName,
      coverImageUrl: publicFileUrl(cover?.fileId),
      isFavorite,
      ...(detail
        ? {
            sellerDisplayName: developer.displayName,
            images: images.map((image) => ({
              id: image.id,
              url: publicFileUrl(image.fileId),
              sortOrder: image.sortOrder,
              isCover: image.isCover,
            })),
          }
        : {}),
      agent: null,
      developer: detail
        ? {
            slug: developer.slug,
            displayName: developer.displayName,
            profileType: developer.profileType,
            phone: developer.phone,
            logoUrl: publicFileUrl(developer.logoFileId),
          }
        : {
            slug: developer.slug,
            displayName: developer.displayName,
            profileType: developer.profileType,
          },
      project: publicProjectSummary(row.project ?? null, detail),
    };
  }

  const individual =
    row.sellerType === PropertySellerType.INDIVIDUAL || !row.agentProfile;
  const agent = row.agentProfile;

  return {
    ...presentFields(row, 'public'),
    sellerType: individual
      ? PropertySellerType.INDIVIDUAL
      : PropertySellerType.AGENT,
    sellerName: individual ? 'Bireysel' : agent!.companyName,
    coverImageUrl: publicFileUrl(cover?.fileId),
    isFavorite,
    ...(detail
      ? {
          sellerDisplayName: individual
            ? 'Bireysel İlan Sahibi'
            : agent!.companyName,
          images: images.map((image) => ({
            id: image.id,
            url: publicFileUrl(image.fileId),
            sortOrder: image.sortOrder,
            isCover: image.isCover,
          })),
        }
      : {}),
    agent: individual
      ? null
      : detail
        ? {
            slug: agent!.slug,
            companyName: agent!.companyName,
            phone: agent!.phone,
            logoUrl: publicFileUrl(agent!.logoFileId),
          }
        : {
            slug: agent!.slug,
            companyName: agent!.companyName,
          },
  };
}

function presentAdmin(
  row: Located &
    StructuredAddressRow & {
      id: string;
      sellerType: string;
      agentProfileId: string | null;
      title: string | null;
      description: string | null;
      listingType: string | null;
      propertyType: string | null;
      status: string;
      moderationStatus: string;
      moderationReason: string | null;
      moderatedAt: Date | null;
      moderatedById: string | null;
      price: Prisma.Decimal | null;
      currency: string;
      grossAreaM2: Prisma.Decimal | null;
      netAreaM2: Prisma.Decimal | null;
      rooms: number | null;
      livingRooms: number | null;
      buildingAge: number | null;
      floor: number | null;
      totalFloors: number | null;
      heatingType: string | null;
      address: string | null;
      latitude: Prisma.Decimal | null;
      longitude: Prisma.Decimal | null;
      isFurnished: boolean;
      hasBalcony: boolean;
      hasElevator: boolean;
      hasParking: boolean;
      inSite: boolean;
      createdAt: Date;
      updatedAt: Date;
      deletedAt: Date | null;
      images?: Array<{ fileId: string; isCover?: boolean }>;
      _count?: { images: number };
      agentProfile: {
        id: string;
        slug: string;
        companyName: string;
        isActive: boolean;
        phone?: string;
        email?: string;
        city?: string;
        district?: string;
        user?: {
          id: string;
          email?: string | null;
          firstName?: string | null;
          lastName?: string | null;
          role: string;
          isActive: boolean;
        };
      } | null;
      ownerUser: {
        id: string;
        role: string;
        isActive: boolean;
        email?: string | null;
        firstName?: string | null;
        lastName?: string | null;
      } | null;
      developerProfile?: {
        id: string;
        slug: string;
        displayName: string;
        profileType: string;
        isActive: boolean;
        user: {
          id: string;
          email: string;
          firstName: string | null;
          lastName: string | null;
          role: string;
          isActive: boolean;
        };
      } | null;
      project?: {
        id: string;
        name: string | null;
        deletedAt: Date | null;
      } | null;
    },
  detail: boolean,
) {
  const owner = row.ownerUser;
  const images = row.images ?? [];
  const cover = images.find((image) => image.isCover) ?? images[0];
  const reasons = visibilityReasonsFor({
    deletedAt: row.deletedAt,
    status: row.status,
    moderationStatus: row.moderationStatus,
    sellerType: row.sellerType,
    ownerUser: row.ownerUser,
    agentProfile: row.agentProfile
      ? {
          isActive: row.agentProfile.isActive,
          user: row.agentProfile.user
            ? { isActive: row.agentProfile.user.isActive }
            : null,
        }
      : null,
    developerProfile: row.developerProfile
      ? {
          isActive: row.developerProfile.isActive,
          user: { isActive: row.developerProfile.user.isActive },
        }
      : null,
  });
  const agent = row.agentProfile;
  const developer = row.developerProfile;

  return {
    ...presentManaged(row),
    moderatedById: detail ? row.moderatedById : undefined,
    publiclyVisible: reasons.length === 0,
    visibilityReasons: reasons,
    coverImage: cover
      ? {
          fileId: cover.fileId,
          url: adminPropertyFileUrl(row.id, cover.fileId),
        }
      : null,
    imageCount: row._count?.images ?? images.length,
    agent: agent
      ? {
          ...agent,
          user: agent.user
            ? {
                id: agent.user.id,
                role: agent.user.role,
                isActive: agent.user.isActive,
                firstName: agent.user.firstName,
                lastName: agent.user.lastName,
                ...(detail && agent.user.email
                  ? { email: agent.user.email }
                  : {}),
              }
            : agent.user,
        }
      : null,
    owner: owner
      ? {
          id: owner.id,
          role: owner.role,
          isActive: owner.isActive,
          firstName: owner.firstName,
          lastName: owner.lastName,
          ...(detail && owner.email ? { email: owner.email } : {}),
        }
      : null,
    ...(developer
      ? {
          developer: {
            id: developer.id,
            slug: developer.slug,
            displayName: developer.displayName,
            profileType: developer.profileType,
            isActive: developer.isActive,
            user: {
              id: developer.user.id,
              role: developer.user.role,
              isActive: developer.user.isActive,
              firstName: developer.user.firstName,
              lastName: developer.user.lastName,
              ...(detail ? { email: developer.user.email } : {}),
            },
          },
          project: row.project
            ? {
                id: row.project.id,
                name: row.project.name,
                deleted: row.project.deletedAt !== null,
              }
            : null,
        }
      : {}),
  };
}

// Shown on a public developer listing only while the linked project itself is
// publicly visible.
function publicProjectSummary(
  project: {
    id: string;
    name: string | null;
    status: string;
    moderationStatus: string;
    deletedAt: Date | null;
    developerProfile: { isActive: boolean; user: { isActive: boolean } };
    city?: { name: string } | null;
    district?: { name: string } | null;
    images?: Array<{ fileId: string }>;
  } | null,
  detail: boolean,
) {
  if (
    !project ||
    project.deletedAt !== null ||
    project.status !== 'ACTIVE' ||
    project.moderationStatus !== ModerationStatus.ALLOWED ||
    !project.developerProfile.isActive ||
    !project.developerProfile.user.isActive
  ) {
    return null;
  }

  return {
    id: project.id,
    name: project.name,
    ...(detail
      ? {
          city: project.city?.name ?? null,
          district: project.district?.name ?? null,
          coverImageUrl: publicFileUrl(project.images?.[0]?.fileId),
        }
      : {}),
  };
}

function presentFields(
  row: Located &
    StructuredAddressRow &
    LocationStateRow & {
      id: string;
      title: string | null;
      description: string | null;
      listingType: string | null;
      propertyType: string | null;
      status: string;
      price: Prisma.Decimal | null;
      currency: string;
      grossAreaM2: Prisma.Decimal | null;
      netAreaM2: Prisma.Decimal | null;
      rooms: number | null;
      livingRooms: number | null;
      buildingAge: number | null;
      floor: number | null;
      totalFloors: number | null;
      heatingType: string | null;
      address: string | null;
      latitude: Prisma.Decimal | null;
      longitude: Prisma.Decimal | null;
      isFurnished: boolean;
      hasBalcony: boolean;
      hasElevator: boolean;
      hasParking: boolean;
      inSite: boolean;
      createdAt: Date;
    },
  audience: 'owner' | 'public' = 'owner',
) {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    listingType: row.listingType,
    propertyType: row.propertyType,
    status: row.status,
    price: formatMoney(row.price),
    currency: row.currency,
    grossAreaM2: formatArea(row.grossAreaM2),
    netAreaM2: formatArea(row.netAreaM2),
    rooms: row.rooms,
    livingRooms: row.livingRooms,
    buildingAge: row.buildingAge,
    floor: row.floor,
    totalFloors: row.totalFloors,
    heatingType: row.heatingType,
    cityId: row.cityId,
    districtId: row.districtId,
    neighborhoodId: row.neighborhoodId,
    city: row.city?.name ?? null,
    district: row.district?.name ?? null,
    neighborhood: row.neighborhood?.name ?? null,
    address: row.address,
    ...presentStructuredAddress(row, audience),
    ...(audience === 'public'
      ? publicCoordinates(row)
      : {
          latitude: formatCoordinate(row.latitude),
          longitude: formatCoordinate(row.longitude),
          ...presentLocationState(row),
        }),
    isFurnished: row.isFurnished,
    hasBalcony: row.hasBalcony,
    hasElevator: row.hasElevator,
    hasParking: row.hasParking,
    inSite: row.inSite,
    createdAt: row.createdAt,
  };
}

// Hierarchy + catalog membership (test/hand-made location rows are refused).
async function assertLocation(
  tx: Tx,
  cityId: string,
  districtId: string,
  neighborhoodId: string,
) {
  await assertCatalogLocation(tx, cityId, districtId, neighborhoodId);
}

// Coordinates and confirmation after a draft save / PATCH. When the
// fingerprint of a structured address changes, the confirmation and the old
// point go (unless the same request sends new coordinates, which stay
// unconfirmed). Direct coordinate writes are validated and never confirmed.
async function locationAfterAddressChange(
  tx: Tx,
  data: Prisma.PropertyUncheckedUpdateInput,
  current: {
    addressKind: AddressKind | null;
    addressFingerprint: string | null;
    latitude: Prisma.Decimal | null;
    longitude: Prisma.Decimal | null;
  } | null,
  addressData: Record<string, unknown> | null,
) {
  const coordinates = await assertDirectCoordinates(tx, data, current);
  const fingerprintChanged =
    !!current?.addressKind &&
    !!addressData &&
    addressData.addressFingerprint !== current.addressFingerprint;
  if (!fingerprintChanged) return coordinates;
  return resetLocationData(
    data.latitude === undefined && data.longitude === undefined,
  );
}

async function projectBlockCount(tx: Tx, projectId: string | null) {
  if (!projectId) return null;
  const project = await tx.project.findUnique({
    where: { id: projectId },
    select: { blockCount: true },
  });
  return project?.blockCount ?? null;
}

function isUniqueViolation(error: unknown) {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === 'P2002'
  );
}

/**
 * Public list predicate shared by the list and the map search (PAKET 3), so
 * both apply exactly the same filters.
 */
export function publicListWhere(
  query: ListPublicPropertiesQueryDto,
  scope: {
    agentProfileId?: string;
    developerProfileId?: string;
    projectId?: string;
  } = {},
) {
  const minPrice = queryDecimal(query.minPrice);
  const maxPrice = queryDecimal(query.maxPrice);
  const minArea = queryDecimal(query.minArea);
  const maxArea = queryDecimal(query.maxArea);
  assertRangeOrder(minPrice, maxPrice, 'Invalid price range');
  assertRangeOrder(minArea, maxArea, 'Invalid area range');

  const title = query.search?.trim();
  return {
    ...publicPropertyWhere,
    ...(scope.agentProfileId ? { agentProfileId: scope.agentProfileId } : {}),
    ...(scope.developerProfileId
      ? { developerProfileId: scope.developerProfileId }
      : {}),
    ...(scope.projectId ? { projectId: scope.projectId } : {}),
    ...sellerFilterWhere(query.sellerType),
    ...(title
      ? { title: { contains: title, mode: 'insensitive' as const } }
      : {}),
    ...(query.listingType ? { listingType: query.listingType } : {}),
    ...(query.propertyType ? { propertyType: query.propertyType } : {}),
    ...(query.city ? { city: { name: query.city } } : {}),
    ...(query.district ? { district: { name: query.district } } : {}),
    ...(query.neighborhood
      ? { neighborhood: { name: query.neighborhood } }
      : {}),
    ...(query.rooms !== undefined ? { rooms: query.rooms } : {}),
    ...(query.livingRooms !== undefined
      ? { livingRooms: query.livingRooms }
      : {}),
    ...(minPrice || maxPrice
      ? {
          price: {
            ...(minPrice ? { gte: minPrice } : {}),
            ...(maxPrice ? { lte: maxPrice } : {}),
          },
        }
      : {}),
    ...(minArea || maxArea
      ? {
          grossAreaM2: {
            ...(minArea ? { gte: minArea } : {}),
            ...(maxArea ? { lte: maxArea } : {}),
          },
        }
      : {}),
  } satisfies Prisma.PropertyWhereInput;
}
