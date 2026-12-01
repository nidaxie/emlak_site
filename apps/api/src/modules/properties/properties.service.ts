import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { Prisma, PrismaClient } from '../../generated/prisma/client';
import {
  AuditAction,
  Currency,
  ModerationStatus,
  PropertySellerType,
  FileCategory,
  PropertyStatus,
  PropertyType,
  Role,
} from '../../generated/prisma/enums';
import { PrismaService } from '../../database/prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import {
  assertOwnedAgentProperty,
  lockActiveAgent,
} from '../agents/active-agent';
import {
  adminPropertyFileUrl,
  agentOwnedFileUrl,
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
import { ListAdminPropertiesQueryDto } from './dto/list-properties-query.dto';
import { ListMyPropertiesQueryDto } from './dto/list-properties-query.dto';
import { ListPublicPropertiesQueryDto } from './dto/list-properties-query.dto';
import { CreatePropertyDto } from './dto/create-property.dto';
import { UpdatePropertyDto } from './dto/update-property.dto';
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

const gallerySelect = {
  where: { deletedAt: null },
  orderBy: { sortOrder: 'asc' as const },
  select: { id: true, sortOrder: true, isCover: true, fileId: true },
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
} as const;

@Injectable()
export class PropertiesService {
  private readonly logger = new Logger(PropertiesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
  ) {}

  async create(userId: string, dto: CreatePropertyDto) {
    const data = propertyData(dto);
    const created = await this.prisma.$transaction(async (tx) => {
      const agentProfileId = await this.lockProfile(tx, userId);
      await assertLocation(tx, dto.cityId, dto.districtId, dto.neighborhoodId);

      return tx.property.create({
        data: {
          ...data,
          sellerType: PropertySellerType.AGENT,
          ownerUserId: null,
          agentProfileId,
          status: PropertyStatus.ACTIVE,
          currency: Currency.TRY,
        },
        select: managedSelect,
      });
    });

    this.logger.log(
      `property created propertyId=${created.id} userId=${userId}`,
    );

    return presentManaged(created);
  }

  async listMine(userId: string, query: ListMyPropertiesQueryDto) {
    const profileId = await this.profileId(userId);
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const where = {
      agentProfileId: profileId,
      deletedAt: null,
      ...(query.status ? { status: query.status } : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.property.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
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

      return tx.property.update({
        where: { id },
        data: { status },
        select: managedSelect,
      });
    });

    this.logger.log(
      `property status propertyId=${id} userId=${userId} status=${status}`,
    );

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

  async createForUser(userId: string, dto: CreatePropertyDto) {
    const data = propertyData(dto);
    const created = await this.prisma.$transaction(async (tx) => {
      await this.lockIndividualUser(tx, userId);
      await assertLocation(tx, dto.cityId, dto.districtId, dto.neighborhoodId);

      return tx.property.create({
        data: {
          ...data,
          sellerType: PropertySellerType.INDIVIDUAL,
          ownerUserId: userId,
          agentProfileId: null,
          status: PropertyStatus.ACTIVE,
          currency: Currency.TRY,
        },
        select: managedSelect,
      });
    });

    this.logger.log(
      `individual property created propertyId=${created.id} userId=${userId}`,
    );

    return presentManaged(created);
  }

  async listMineForUser(userId: string, query: ListMyPropertiesQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const where = {
      sellerType: PropertySellerType.INDIVIDUAL,
      ownerUserId: userId,
      deletedAt: null,
      ...(query.status ? { status: query.status } : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.property.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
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

      return tx.property.update({
        where: { id },
        data: { status },
        select: managedSelect,
      });
    });

    this.logger.log(
      `individual property status propertyId=${id} userId=${userId} status=${status}`,
    );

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

  async listPublic(
    query: ListPublicPropertiesQueryDto,
    scope: { userId?: string; agentProfileId?: string } = {},
  ) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const minPrice = queryDecimal(query.minPrice);
    const maxPrice = queryDecimal(query.maxPrice);
    const minArea = queryDecimal(query.minArea);
    const maxArea = queryDecimal(query.maxArea);
    assertRangeOrder(minPrice, maxPrice, 'Invalid price range');
    assertRangeOrder(minArea, maxArea, 'Invalid area range');

    const where = {
      ...publicPropertyWhere,
      ...(scope.agentProfileId ? { agentProfileId: scope.agentProfileId } : {}),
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
    };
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
      select: { ...publicSelect, images: gallerySelect },
    });

    if (!property) {
      throw new NotFoundException('Property not found');
    }

    const favoriteIds = await this.favoriteIds(userId, [property.id]);

    return presentPublic(property, true, favoriteIds.has(property.id));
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
      where: { id: { in: cityRows.map((row) => row.cityId) } },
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
        listingRows.map((row) => ({
          key: row.listingType,
          count: row._count._all,
        })),
      ),
      propertyTypes: fillCounts(
        propertyTypeKeys,
        typeRows.map((row) => ({
          key: row.propertyType,
          count: row._count._all,
        })),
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
        cityRows.map((row) => ({
          id: row.cityId,
          name: cityName.get(row.cityId) ?? '',
          count: row._count._all,
        })),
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

  private async patchOwned(
    userId: string,
    id: string,
    dto: UpdatePropertyDto,
    authorize: (tx: Tx) => Promise<void>,
  ) {
    const data = buildPatch(dto);
    const locationIds = [dto.cityId, dto.districtId, dto.neighborhoodId];
    const providedLocations = locationIds.filter(
      (value) => value !== undefined,
    );

    if (providedLocations.length > 0 && providedLocations.length < 3) {
      throw new BadRequestException('Location fields must be updated together');
    }

    if (Object.keys(data).length === 0 && providedLocations.length === 0) {
      throw new BadRequestException('No fields to update');
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      await authorize(tx);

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
        },
      });
      const nextType = data.propertyType ?? current.propertyType;

      if (nextType === PropertyType.LAND) {
        Object.assign(data, landRecord);
      }

      const grossAreaM2 = data.grossAreaM2 ?? current.grossAreaM2;
      const netAreaM2 =
        data.netAreaM2 === undefined ? current.netAreaM2 : data.netAreaM2;
      const floor = data.floor === undefined ? current.floor : data.floor;
      const totalFloors =
        data.totalFloors === undefined ? current.totalFloors : data.totalFloors;
      assertAreaPair(grossAreaM2, netAreaM2);
      assertFloors(floor, totalFloors);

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
        deletedAt: Date | null;
      }>
    >`
      SELECT id,
             status::text AS status,
             "moderationStatus"::text AS "moderationStatus",
             "sellerType"::text AS "sellerType",
             "ownerUserId",
             "agentProfileId",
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

function propertyData(dto: CreatePropertyDto) {
  const land = dto.propertyType === PropertyType.LAND;
  const grossAreaM2 = parseArea(dto.grossAreaM2);
  const netAreaM2 = dto.netAreaM2 ? parseArea(dto.netAreaM2) : null;
  const floor = land ? null : (dto.floor ?? null);
  const totalFloors = land ? null : (dto.totalFloors ?? null);
  assertAreaPair(grossAreaM2, netAreaM2);
  assertFloors(floor, totalFloors);

  return {
    title: dto.title,
    description: dto.description,
    listingType: dto.listingType,
    propertyType: dto.propertyType,
    price: parseMoney(dto.price),
    grossAreaM2,
    netAreaM2,
    rooms: land ? 0 : dto.rooms,
    livingRooms: land ? 0 : dto.livingRooms,
    buildingAge: dto.buildingAge ?? null,
    floor,
    totalFloors,
    heatingType: land ? null : (dto.heatingType ?? null),
    cityId: dto.cityId,
    districtId: dto.districtId,
    neighborhoodId: dto.neighborhoodId,
    address: dto.address,
    ...(dto.latitude !== undefined
      ? { latitude: parseLatitude(dto.latitude) }
      : {}),
    ...(dto.longitude !== undefined
      ? { longitude: parseLongitude(dto.longitude) }
      : {}),
    isFurnished: dto.isFurnished ?? false,
    hasBalcony: dto.hasBalcony ?? false,
    hasElevator: land ? false : (dto.hasElevator ?? false),
    hasParking: dto.hasParking ?? false,
    inSite: dto.inSite ?? false,
  };
}

const landRecord = {
  rooms: 0,
  livingRooms: 0,
  floor: null,
  totalFloors: null,
  heatingType: null,
  hasElevator: false,
};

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

function orderBy(sort: 'newest' | 'price_asc' | 'price_desc') {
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
  cityId: string;
  districtId: string;
  neighborhoodId: string;
  city: PlaceName;
  district: PlaceName;
  neighborhood: PlaceName;
};

function presentManaged(
  row: Located & {
    id: string;
    sellerType: string;
    agentProfileId: string | null;
    title: string;
    description: string;
    listingType: string;
    propertyType: string;
    status: string;
    moderationStatus: string;
    moderationReason: string | null;
    moderatedAt: Date | null;
    price: Prisma.Decimal;
    currency: string;
    grossAreaM2: Prisma.Decimal;
    netAreaM2: Prisma.Decimal | null;
    rooms: number;
    livingRooms: number;
    buildingAge: number | null;
    floor: number | null;
    totalFloors: number | null;
    heatingType: string | null;
    address: string;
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
    moderationStatus: row.moderationStatus,
    moderationReason: row.moderationReason,
    moderatedAt: row.moderatedAt,
    updatedAt: row.updatedAt,
    deletedAt: row.deletedAt,
  };
}

function presentPublic(
  row: Located & {
    id: string;
    sellerType: PropertySellerType;
    title: string;
    description: string;
    listingType: string;
    propertyType: string;
    status: string;
    price: Prisma.Decimal;
    currency: string;
    grossAreaM2: Prisma.Decimal;
    netAreaM2: Prisma.Decimal | null;
    rooms: number;
    livingRooms: number;
    buildingAge: number | null;
    floor: number | null;
    totalFloors: number | null;
    heatingType: string | null;
    address: string;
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
  },
  detail: boolean,
  isFavorite: boolean,
) {
  const images = row.images ?? [];
  const cover = images.find((image) => image.isCover) ?? images[0];
  const individual =
    row.sellerType === PropertySellerType.INDIVIDUAL || !row.agentProfile;
  const agent = row.agentProfile;

  return {
    ...presentFields(row),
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
  row: Located & {
    id: string;
    sellerType: string;
    agentProfileId: string | null;
    title: string;
    description: string;
    listingType: string;
    propertyType: string;
    status: string;
    moderationStatus: string;
    moderationReason: string | null;
    moderatedAt: Date | null;
    moderatedById: string | null;
    price: Prisma.Decimal;
    currency: string;
    grossAreaM2: Prisma.Decimal;
    netAreaM2: Prisma.Decimal | null;
    rooms: number;
    livingRooms: number;
    buildingAge: number | null;
    floor: number | null;
    totalFloors: number | null;
    heatingType: string | null;
    address: string;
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
  });
  const agent = row.agentProfile;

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
  };
}

function presentFields(
  row: Located & {
    id: string;
    title: string;
    description: string;
    listingType: string;
    propertyType: string;
    status: string;
    price: Prisma.Decimal;
    currency: string;
    grossAreaM2: Prisma.Decimal;
    netAreaM2: Prisma.Decimal | null;
    rooms: number;
    livingRooms: number;
    buildingAge: number | null;
    floor: number | null;
    totalFloors: number | null;
    heatingType: string | null;
    address: string;
    latitude: Prisma.Decimal | null;
    longitude: Prisma.Decimal | null;
    isFurnished: boolean;
    hasBalcony: boolean;
    hasElevator: boolean;
    hasParking: boolean;
    inSite: boolean;
    createdAt: Date;
  },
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
    city: row.city.name,
    district: row.district.name,
    neighborhood: row.neighborhood.name,
    address: row.address,
    latitude: formatCoordinate(row.latitude),
    longitude: formatCoordinate(row.longitude),
    isFurnished: row.isFurnished,
    hasBalcony: row.hasBalcony,
    hasElevator: row.hasElevator,
    hasParking: row.hasParking,
    inSite: row.inSite,
    createdAt: row.createdAt,
  };
}

async function assertLocation(
  tx: Tx,
  cityId: string,
  districtId: string,
  neighborhoodId: string,
) {
  const neighborhood = await tx.neighborhood.findUnique({
    where: { id: neighborhoodId },
    select: { districtId: true, district: { select: { cityId: true } } },
  });

  if (
    !neighborhood ||
    neighborhood.districtId !== districtId ||
    neighborhood.district.cityId !== cityId
  ) {
    throw new BadRequestException('Invalid location');
  }
}
