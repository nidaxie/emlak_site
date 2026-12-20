import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { LocationAnalysisEvents } from '../spatial/location-analysis.events';
import {
  orderForMap,
  parseMapArea,
  matchingCandidates,
} from '../geocoding/map-search';
import { Prisma, PrismaClient } from '../../generated/prisma/client';
import {
  AddressKind,
  AuditAction,
  FileCategory,
  ModerationStatus,
  ProjectStatus,
  Role,
} from '../../generated/prisma/enums';
import type { AuthUser } from '../../common/auth/auth-user';
import { UpdateLocationDto } from '../geocoding/dto/location.dto';
import {
  assertDirectCoordinates,
  assertLocationPublishable,
  assertPublishedAddressUnchanged,
  locationStateSelect,
  LocationStateRow,
  presentLocationState,
  publicCoordinates,
  resetLocationData,
} from '../geocoding/location-state';
import { LocationService } from '../geocoding/location.service';
import { PrismaService } from '../../database/prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { cardSummary } from '../agents/public-agent-query';
import {
  lockActiveDeveloper,
  readDeveloperProfileId,
} from '../developers/active-developer';
import {
  formatArea,
  formatCoordinate,
  formatMoney,
  parseArea,
  parseLatitude,
  parseLongitude,
  parseMoney,
} from '../properties/property-rules';
import { ListPublicPropertiesQueryDto } from '../properties/dto/list-properties-query.dto';
import { PropertiesService } from '../properties/properties.service';
import {
  adminProjectFileUrl,
  developerProjectFileUrl,
  publicFileUrl,
} from '../storage/public-file-url';
import { StorageService } from '../storage/storage.service';
import {
  ListAdminProjectsQueryDto,
  ListOwnProjectsQueryDto,
  ListPublicProjectsQueryDto,
  ProjectMapQueryDto,
} from './dto/list-projects-query.dto';
import { SaveProjectDraftDto, UpdateProjectDto } from './dto/save-project.dto';
import { CreateUnitTypeDto, UpdateUnitTypeDto } from './dto/unit-type.dto';
import {
  assertDateOrder,
  assertProjectPublishable,
  assertUnitTypeValues,
  canTransitionProject,
  deriveProjectTotals,
  floorPlanLimit,
  formatDate,
  parseProjectDate,
  projectImageLimit,
  projectPublicationProblems,
  unitTypeLimit,
} from './project-rules';
import {
  isProjectPubliclyVisible,
  projectVisibilityReasons,
  publicProjectWhere,
} from './project-visibility';
import { createdSeries } from '../agents/created-series';
import { assertCatalogLocation } from '../address/address-catalog';
import {
  pickStructuredInput,
  presentStructuredAddress,
  projectStructuredAddressSelect,
  resolveStructuredAddress,
} from '../address/structured-address';
import { AgentSummaryQueryDto } from '../agents/dto/agent-summary-query.dto';

type Tx = Parameters<Parameters<PrismaClient['$transaction']>[0]>[0];
type UploadedImage = { buffer: Buffer; originalname?: string };

const managementEventLimit = 10;

const locationSelect = {
  cityId: true,
  districtId: true,
  neighborhoodId: true,
  city: { select: { name: true } },
  district: { select: { name: true } },
  neighborhood: { select: { name: true } },
} as const;

const projectFieldsSelect = {
  id: true,
  developerProfileId: true,
  name: true,
  projectType: true,
  shortDescription: true,
  description: true,
  ...locationSelect,
  address: true,
  ...projectStructuredAddressSelect,
  ...locationStateSelect,
  latitude: true,
  longitude: true,
  status: true,
  constructionStatus: true,
  moderationStatus: true,
  moderationReason: true,
  moderatedAt: true,
  startDate: true,
  deliveryDate: true,
  blockCount: true,
  totalUnits: true,
  startingPrice: true,
  currency: true,
  amenities: true,
  publishedAt: true,
  createdAt: true,
  updatedAt: true,
  deletedAt: true,
} as const;

const imageSelect = {
  where: { deletedAt: null },
  orderBy: [{ sortOrder: 'asc' as const }, { id: 'asc' as const }],
  select: { id: true, fileId: true, sortOrder: true, isCover: true },
};

const coverSelect = {
  where: { deletedAt: null },
  orderBy: [{ isCover: 'desc' as const }, { sortOrder: 'asc' as const }],
  take: 1,
  select: { fileId: true },
};

const unitTypeSelect = {
  orderBy: [{ sortOrder: 'asc' as const }, { id: 'asc' as const }],
  select: {
    id: true,
    name: true,
    rooms: true,
    livingRooms: true,
    grossAreaMinM2: true,
    grossAreaMaxM2: true,
    netAreaMinM2: true,
    netAreaMaxM2: true,
    totalUnits: true,
    availableUnits: true,
    minPrice: true,
    maxPrice: true,
    currency: true,
    description: true,
    sortOrder: true,
    floorPlans: {
      where: { deletedAt: null },
      orderBy: [{ sortOrder: 'asc' as const }, { id: 'asc' as const }],
      select: { id: true, fileId: true, sortOrder: true },
    },
  },
};

const developerVisibilitySelect = {
  select: {
    isActive: true,
    user: { select: { isActive: true } },
  },
} as const;

const publicDeveloperSelect = {
  select: {
    slug: true,
    displayName: true,
    profileType: true,
    logoFileId: true,
  },
} as const;

@Injectable()
export class ProjectsService {
  private readonly logger = new Logger(ProjectsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly audit: AuditService,
    private readonly properties: PropertiesService,
    private readonly location: LocationService,
    // FAZ 6 Paket 2: yayın/konum onayı sonrası konumsal analiz isteği.
    @Optional() private readonly analysisEvents?: LocationAnalysisEvents,
  ) {}

  // ---------------------------------------------------------------- owner --

  async createDraft(userId: string, dto: SaveProjectDraftDto) {
    const data = projectColumns(dto);
    const saved = await this.prisma.$transaction(async (tx) => {
      const profileId = await lockActiveDeveloper(tx, userId);
      await applyLocation(tx, data, dto);
      assertDateOrder(
        (data.startDate as Date | null | undefined) ?? null,
        (data.deliveryDate as Date | null | undefined) ?? null,
      );
      assertCoordinatePair(data, null);
      const coordinateReset = await assertDirectCoordinates(tx, data, null);

      if (dto.clientRequestId) {
        const existing = await tx.project.findFirst({
          where: {
            developerProfileId: profileId,
            clientRequestId: dto.clientRequestId,
            deletedAt: null,
          },
          select: {
            id: true,
            status: true,
            cityId: true,
            districtId: true,
            neighborhoodId: true,
            latitude: true,
            longitude: true,
            ...projectStructuredAddressSelect,
          },
        });

        if (existing && existing.status !== ProjectStatus.DRAFT) {
          return existing.id;
        }

        await applyProjectAddress(tx, data, dto, existing, false);
        Object.assign(
          data,
          locationAfterAddressChange(data, existing, coordinateReset),
        );

        if (existing) {
          await tx.project.update({ where: { id: existing.id }, data });
          return existing.id;
        }
      }

      if (!dto.clientRequestId) {
        await applyProjectAddress(tx, data, dto, null, false);
      }

      try {
        const created = await tx.project.create({
          data: {
            ...(data as Prisma.ProjectUncheckedCreateInput),
            developerProfileId: profileId,
            status: ProjectStatus.DRAFT,
            clientRequestId: dto.clientRequestId ?? null,
          },
          select: { id: true },
        });

        return created.id;
      } catch (error) {
        if (!dto.clientRequestId || !isUniqueViolation(error)) throw error;
        const raced = await tx.project.findFirst({
          where: {
            developerProfileId: profileId,
            clientRequestId: dto.clientRequestId,
            deletedAt: null,
          },
          select: { id: true },
        });
        if (!raced) throw error;
        return raced.id;
      }
    });

    this.logger.log(`project draft saved projectId=${saved} userId=${userId}`);

    return this.presentOwned(saved);
  }

  async listMine(userId: string, query: ListOwnProjectsQueryDto) {
    const profileId = await readDeveloperProfileId(this.prisma, userId);
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const where: Prisma.ProjectWhereInput = {
      developerProfileId: profileId,
      deletedAt: null,
      ...(query.status ? { status: query.status } : {}),
      ...(query.moderationStatus
        ? { moderationStatus: query.moderationStatus }
        : {}),
      ...(query.constructionStatus
        ? { constructionStatus: query.constructionStatus }
        : {}),
      ...(query.cityId ? { cityId: query.cityId } : {}),
      ...(query.districtId ? { districtId: query.districtId } : {}),
      ...(query.search
        ? { name: { contains: query.search, mode: 'insensitive' } }
        : {}),
    };
    const direction = query.sort === 'oldest' ? 'asc' : 'desc';
    const [rows, total] = await Promise.all([
      this.prisma.project.findMany({
        where,
        orderBy: [{ createdAt: direction }, { id: direction }],
        skip: (page - 1) * limit,
        take: limit,
        select: {
          ...projectFieldsSelect,
          images: coverSelect,
          developerProfile: developerVisibilitySelect,
          _count: {
            select: {
              unitTypes: true,
              images: { where: { deletedAt: null } },
              properties: { where: { deletedAt: null } },
            },
          },
        },
      }),
      this.prisma.project.count({ where }),
    ]);

    return {
      items: rows.map((row) => ({
        ...presentFields(row),
        coverImageUrl: developerProjectFileUrl(row.images[0]?.fileId),
        unitTypeCount: row._count.unitTypes,
        imageCount: row._count.images,
        propertyCount: row._count.properties,
        publiclyVisible: isProjectPubliclyVisible(row),
        visibilityReasons: projectVisibilityReasons(row),
      })),
      page,
      limit,
      total,
    };
  }

  async summaryMine(userId: string) {
    const profileId = await readDeveloperProfileId(this.prisma, userId);
    const owned = { developerProfileId: profileId, deletedAt: null };
    const [
      total,
      publiclyVisible,
      draft,
      active,
      inactive,
      blocked,
      constructionRows,
    ] = await Promise.all([
      this.prisma.project.count({ where: owned }),
      this.prisma.project.count({
        where: { AND: [owned, publicProjectWhere] },
      }),
      this.prisma.project.count({
        where: { ...owned, status: ProjectStatus.DRAFT },
      }),
      this.prisma.project.count({
        where: { ...owned, status: ProjectStatus.ACTIVE },
      }),
      this.prisma.project.count({
        where: { ...owned, status: ProjectStatus.INACTIVE },
      }),
      this.prisma.project.count({
        where: { ...owned, moderationStatus: ModerationStatus.BLOCKED },
      }),
      this.prisma.project.groupBy({
        by: ['constructionStatus'],
        where: owned,
        _count: { _all: true },
      }),
    ]);
    const construction = fill(
      ['PLANNED', 'UNDER_CONSTRUCTION', 'COMPLETED', 'UNSET'],
      constructionRows.map((row) => [
        row.constructionStatus ?? 'UNSET',
        row._count._all,
      ]),
    );

    return {
      total,
      publiclyVisible,
      draft,
      active,
      inactive,
      blocked,
      construction,
    };
  }

  async getMine(userId: string, id: string) {
    const profileId = await readDeveloperProfileId(this.prisma, userId);
    await this.findOwned(profileId, id);

    return this.presentOwned(id);
  }

  async update(userId: string, id: string, dto: UpdateProjectDto) {
    const data = projectColumns(dto);
    const locationGiven = [dto.cityId, dto.districtId, dto.neighborhoodId].some(
      (value) => value !== undefined,
    );
    const structuredGiven =
      Object.keys(pickStructuredInput('project', dto)).length > 0;

    if (Object.keys(data).length === 0 && !locationGiven && !structuredGiven) {
      throw new BadRequestException('No fields to update');
    }

    await this.prisma.$transaction(async (tx) => {
      const profileId = await lockActiveDeveloper(tx, userId);
      await this.lockOwned(tx, profileId, id);
      await applyLocation(tx, data, dto);
      const current = await tx.project.findUniqueOrThrow({
        where: { id },
        select: {
          startDate: true,
          deliveryDate: true,
          latitude: true,
          longitude: true,
          status: true,
          cityId: true,
          districtId: true,
          neighborhoodId: true,
          ...projectStructuredAddressSelect,
        },
      });
      // applyProjectAddress writes into `data`; keep the stored values.
      await applyProjectAddress(
        tx,
        data,
        dto,
        current,
        current.status !== ProjectStatus.DRAFT,
      );
      assertDateOrder(
        data.startDate === undefined
          ? current.startDate
          : (data.startDate as Date | null),
        data.deliveryDate === undefined
          ? current.deliveryDate
          : (data.deliveryDate as Date | null),
      );
      assertCoordinatePair(data, current);
      assertPublishedAddressUnchanged(
        current.status === ProjectStatus.ACTIVE,
        current.addressKind
          ? data.addressFingerprint !== undefined &&
              data.addressFingerprint !== current.addressFingerprint
          : data.addressKind !== undefined ||
              dto.address !== undefined ||
              [dto.cityId, dto.districtId, dto.neighborhoodId].some(
                (value) => value !== undefined,
              ),
      );
      Object.assign(
        data,
        locationAfterAddressChange(
          data,
          current,
          await assertDirectCoordinates(tx, data, current),
        ),
      );
      await tx.project.update({ where: { id }, data });
    });

    this.logger.log(`project updated projectId=${id} userId=${userId}`);

    return this.presentOwned(id);
  }

  // Confirms the project location (candidate or manual pin), see
  // PropertiesService.confirmLocation.
  async updateLocation(user: AuthUser, id: string, dto: UpdateLocationDto) {
    const prepared = await this.location.prepareConfirmation(
      user,
      'project',
      id,
      dto,
    );
    const check = await this.prisma.$transaction(async (tx) => {
      const profileId = await lockActiveDeveloper(tx, user.id);
      await this.lockOwned(tx, profileId, id);
      return this.location.applyConfirmation(tx, 'project', id, dto, prepared);
    });
    this.logger.log(
      `project location confirmed projectId=${id} userId=${user.id}`,
    );
    this.analysisEvents?.request('project', id, 'LOCATION_CONFIRMED');
    return { ...(await this.presentOwned(id)), locationCheck: check };
  }

  async publish(userId: string, id: string) {
    await this.prisma.$transaction(async (tx) => {
      const profileId = await lockActiveDeveloper(tx, userId);
      const current = await this.lockOwned(tx, profileId, id);

      if (current.status === ProjectStatus.ACTIVE) {
        return;
      }

      if (current.status !== ProjectStatus.DRAFT) {
        throw new ConflictException('Invalid status transition');
      }

      await this.assertReadyToPublish(tx, id);
      await tx.project.update({
        where: { id },
        data: { status: ProjectStatus.ACTIVE, publishedAt: new Date() },
      });
    });

    this.logger.log(`project published projectId=${id} userId=${userId}`);
    this.analysisEvents?.request('project', id, 'PUBLISHED');

    return this.presentOwned(id);
  }

  async changeStatus(userId: string, id: string, status: ProjectStatus) {
    await this.prisma.$transaction(async (tx) => {
      const profileId = await lockActiveDeveloper(tx, userId);
      const current = await this.lockOwned(tx, profileId, id);

      if (current.status === status) {
        return;
      }

      if (!canTransitionProject(current.status, status)) {
        throw new ConflictException('Invalid status transition');
      }

      if (status === ProjectStatus.ACTIVE) {
        await this.assertReadyToPublish(tx, id);
      }

      await tx.project.update({ where: { id }, data: { status } });
    });

    this.logger.log(
      `project status projectId=${id} userId=${userId} status=${status}`,
    );
    if (status === ProjectStatus.ACTIVE) {
      this.analysisEvents?.request('project', id, 'STATUS_ACTIVATED');
    }

    return this.presentOwned(id);
  }

  async remove(userId: string, id: string) {
    const deleted = await this.prisma.$transaction(async (tx) => {
      const profileId = await lockActiveDeveloper(tx, userId);
      await this.lockOwned(tx, profileId, id);

      return this.softDelete(tx, id);
    });

    this.logger.log(`project deleted projectId=${id} userId=${userId}`);

    return deleted;
  }

  async addUnitType(userId: string, projectId: string, dto: CreateUnitTypeDto) {
    await this.prisma.$transaction(async (tx) => {
      const profileId = await lockActiveDeveloper(tx, userId);
      await this.lockOwned(tx, profileId, projectId);
      const count = await tx.projectUnitType.count({ where: { projectId } });

      if (count >= unitTypeLimit) {
        throw new ConflictException('Unit type limit reached');
      }

      const values = unitTypeColumns(dto);
      assertUnitTypeValues(mergeUnitType(null, values));
      await tx.projectUnitType.create({
        data: {
          ...(values as Prisma.ProjectUnitTypeUncheckedCreateInput),
          projectId,
          sortOrder: count,
        },
      });
      await this.recomputeTotals(tx, projectId);
    });

    return this.presentOwned(projectId);
  }

  async updateUnitType(
    userId: string,
    projectId: string,
    unitTypeId: string,
    dto: UpdateUnitTypeDto,
  ) {
    const values = unitTypeColumns(dto);

    if (Object.keys(values).length === 0) {
      throw new BadRequestException('No fields to update');
    }

    await this.prisma.$transaction(async (tx) => {
      const profileId = await lockActiveDeveloper(tx, userId);
      await this.lockOwned(tx, profileId, projectId);
      const current = await tx.projectUnitType.findFirst({
        where: { id: unitTypeId, projectId },
      });

      if (!current) {
        throw new NotFoundException('Unit type not found');
      }

      assertUnitTypeValues(mergeUnitType(current, values));
      await tx.projectUnitType.update({
        where: { id: unitTypeId },
        data: values,
      });
      await this.recomputeTotals(tx, projectId);
    });

    return this.presentOwned(projectId);
  }

  async removeUnitType(userId: string, projectId: string, unitTypeId: string) {
    const storageKeys = await this.prisma.$transaction(async (tx) => {
      const profileId = await lockActiveDeveloper(tx, userId);
      const project = await this.lockOwned(tx, profileId, projectId);
      const unit = await tx.projectUnitType.findFirst({
        where: { id: unitTypeId, projectId },
        select: {
          id: true,
          floorPlans: {
            where: { deletedAt: null },
            select: { fileId: true, file: { select: { storageKey: true } } },
          },
        },
      });

      if (!unit) {
        throw new NotFoundException('Unit type not found');
      }

      const remaining = await tx.projectUnitType.count({
        where: { projectId },
      });

      if (project.status !== ProjectStatus.DRAFT && remaining <= 1) {
        throw new ConflictException(
          'Add another unit type or deactivate the project before deleting the last unit type',
        );
      }

      const fileIds = unit.floorPlans.map((plan) => plan.fileId);
      await tx.projectFloorPlan.deleteMany({ where: { unitTypeId } });

      if (fileIds.length > 0) {
        await tx.storedFile.updateMany({
          where: { id: { in: fileIds } },
          data: { deletedAt: new Date() },
        });
      }

      await tx.projectUnitType.delete({ where: { id: unitTypeId } });
      await this.renumberUnitTypes(tx, projectId);
      await this.recomputeTotals(tx, projectId);

      return unit.floorPlans.map((plan) => plan.file.storageKey);
    });

    for (const key of storageKeys) {
      await this.storage.discard(key);
    }

    return this.presentOwned(projectId);
  }

  async orderUnitTypes(userId: string, projectId: string, ids: string[]) {
    await this.prisma.$transaction(async (tx) => {
      const profileId = await lockActiveDeveloper(tx, userId);
      await this.lockOwned(tx, profileId, projectId);
      const rows = await tx.projectUnitType.findMany({
        where: { projectId },
        select: { id: true },
      });
      assertSameSet(
        rows.map((row) => row.id),
        ids,
        'Unit type order must include every unit type once',
      );

      for (const [index, id] of ids.entries()) {
        await tx.projectUnitType.update({
          where: { id },
          data: { sortOrder: index },
        });
      }
    });

    return this.presentOwned(projectId);
  }

  async uploadImage(
    userId: string,
    projectId: string,
    file: UploadedImage | undefined,
    clientImageId?: string,
  ) {
    if (!file?.buffer) {
      throw new BadRequestException('File is required');
    }

    const imageKey = normalizeClientImageId(clientImageId);
    await this.assertOwnedForUpload(userId, projectId);

    if (imageKey) {
      const existing = await this.prisma.projectImage.findFirst({
        where: { projectId, clientImageId: imageKey, deletedAt: null },
        select: { id: true, fileId: true, sortOrder: true, isCover: true },
      });

      if (existing) return presentOwnedImage(existing);
    }

    const saved = await this.storage.save({
      category: FileCategory.PROJECT_IMAGE,
      ownerId: projectId,
      originalName: file.originalname ?? 'image',
      bytes: file.buffer,
    });

    try {
      const image = await this.prisma.$transaction(async (tx) => {
        const profileId = await lockActiveDeveloper(tx, userId);
        await this.lockOwned(tx, profileId, projectId);
        const count = await tx.projectImage.count({
          where: { projectId, deletedAt: null },
        });

        if (count >= projectImageLimit) {
          throw new ConflictException('Project image limit reached');
        }

        return tx.projectImage.create({
          data: {
            projectId,
            fileId: saved.id,
            sortOrder: count,
            isCover: count === 0,
            clientImageId: imageKey,
          },
          select: { id: true, fileId: true, sortOrder: true, isCover: true },
        });
      });

      return presentOwnedImage(image);
    } catch (error) {
      await this.discardSaved(saved);

      if (imageKey && isUniqueViolation(error)) {
        const raced = await this.prisma.projectImage.findFirst({
          where: { projectId, clientImageId: imageKey, deletedAt: null },
          select: { id: true, fileId: true, sortOrder: true, isCover: true },
        });
        if (raced) return presentOwnedImage(raced);
      }

      throw error;
    }
  }

  async makeCover(userId: string, projectId: string, imageId: string) {
    await this.prisma.$transaction(async (tx) => {
      const profileId = await lockActiveDeveloper(tx, userId);
      await this.lockOwned(tx, profileId, projectId);
      const image = await tx.projectImage.findFirst({
        where: { id: imageId, projectId, deletedAt: null },
        select: { id: true },
      });

      if (!image) {
        throw new NotFoundException('Project image not found');
      }

      await tx.projectImage.updateMany({
        where: { projectId, deletedAt: null, isCover: true },
        data: { isCover: false },
      });
      await tx.projectImage.update({
        where: { id: imageId },
        data: { isCover: true },
      });
    });

    return { id: imageId, isCover: true };
  }

  async orderImages(userId: string, projectId: string, ids: string[]) {
    await this.prisma.$transaction(async (tx) => {
      const profileId = await lockActiveDeveloper(tx, userId);
      await this.lockOwned(tx, profileId, projectId);
      const rows = await tx.projectImage.findMany({
        where: { projectId, deletedAt: null },
        select: { id: true },
      });
      assertSameSet(
        rows.map((row) => row.id),
        ids,
        'Image order must include every image once',
      );

      for (const [index, id] of ids.entries()) {
        await tx.projectImage.update({
          where: { id },
          data: { sortOrder: index },
        });
      }
    });

    return { imageIds: ids };
  }

  async removeImage(userId: string, projectId: string, imageId: string) {
    const storageKey = await this.prisma.$transaction(async (tx) => {
      const profileId = await lockActiveDeveloper(tx, userId);
      const project = await this.lockOwned(tx, profileId, projectId);
      const live = await tx.projectImage.count({
        where: { projectId, deletedAt: null },
      });

      if (project.status !== ProjectStatus.DRAFT && live <= 1) {
        throw new ConflictException(
          'Add another photo or deactivate the project before deleting the last photo',
        );
      }

      return this.deleteImage(tx, projectId, imageId);
    });
    await this.storage.discard(storageKey);

    return { id: imageId };
  }

  async uploadFloorPlan(
    userId: string,
    projectId: string,
    unitTypeId: string,
    file: UploadedImage | undefined,
    clientImageId?: string,
  ) {
    if (!file?.buffer) {
      throw new BadRequestException('File is required');
    }

    const imageKey = normalizeClientImageId(clientImageId);
    await this.assertOwnedForUpload(userId, projectId);
    const unit = await this.prisma.projectUnitType.findFirst({
      where: { id: unitTypeId, projectId },
      select: { id: true },
    });

    if (!unit) {
      throw new NotFoundException('Unit type not found');
    }

    if (imageKey) {
      const existing = await this.prisma.projectFloorPlan.findFirst({
        where: { unitTypeId, clientImageId: imageKey, deletedAt: null },
        select: { id: true, fileId: true, sortOrder: true },
      });

      if (existing) return presentOwnedPlan(existing);
    }

    const saved = await this.storage.save({
      category: FileCategory.PROJECT_FLOOR_PLAN,
      ownerId: projectId,
      originalName: file.originalname ?? 'floor-plan',
      bytes: file.buffer,
    });

    try {
      const plan = await this.prisma.$transaction(async (tx) => {
        const profileId = await lockActiveDeveloper(tx, userId);
        await this.lockOwned(tx, profileId, projectId);
        const owned = await tx.projectUnitType.findFirst({
          where: { id: unitTypeId, projectId },
          select: { id: true },
        });

        if (!owned) {
          throw new NotFoundException('Unit type not found');
        }

        const count = await tx.projectFloorPlan.count({
          where: { unitTypeId, deletedAt: null },
        });

        if (count >= floorPlanLimit) {
          throw new ConflictException('Floor plan limit reached');
        }

        return tx.projectFloorPlan.create({
          data: {
            unitTypeId,
            fileId: saved.id,
            sortOrder: count,
            clientImageId: imageKey,
          },
          select: { id: true, fileId: true, sortOrder: true },
        });
      });

      return presentOwnedPlan(plan);
    } catch (error) {
      await this.discardSaved(saved);
      throw error;
    }
  }

  async removeFloorPlan(
    userId: string,
    projectId: string,
    unitTypeId: string,
    planId: string,
  ) {
    const storageKey = await this.prisma.$transaction(async (tx) => {
      const profileId = await lockActiveDeveloper(tx, userId);
      await this.lockOwned(tx, profileId, projectId);
      const plan = await tx.projectFloorPlan.findFirst({
        where: {
          id: planId,
          unitTypeId,
          deletedAt: null,
          unitType: { projectId },
        },
        select: {
          id: true,
          fileId: true,
          file: { select: { storageKey: true } },
        },
      });

      if (!plan) {
        throw new NotFoundException('Floor plan not found');
      }

      await tx.projectFloorPlan.update({
        where: { id: plan.id },
        data: { deletedAt: new Date() },
      });
      await tx.storedFile.update({
        where: { id: plan.fileId },
        data: { deletedAt: new Date() },
      });
      const rest = await tx.projectFloorPlan.findMany({
        where: { unitTypeId, deletedAt: null },
        orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
        select: { id: true },
      });

      for (const [index, row] of rest.entries()) {
        await tx.projectFloorPlan.update({
          where: { id: row.id },
          data: { sortOrder: index },
        });
      }

      return plan.file.storageKey;
    });
    await this.storage.discard(storageKey);

    return { id: planId };
  }

  // Owner preview of images and floor plans, including drafts.
  async openOwnedFile(userId: string, fileId: string) {
    const profileId = await readDeveloperProfileId(this.prisma, userId);
    const project = { developerProfileId: profileId, deletedAt: null };
    const [image, plan] = await Promise.all([
      this.prisma.projectImage.findFirst({
        where: { fileId, deletedAt: null, project },
        select: { id: true },
      }),
      this.prisma.projectFloorPlan.findFirst({
        where: { fileId, deletedAt: null, unitType: { project } },
        select: { id: true },
      }),
    ]);

    if (!image && !plan) {
      throw new NotFoundException('File not found');
    }

    return this.openStored(fileId, [
      FileCategory.PROJECT_IMAGE,
      FileCategory.PROJECT_FLOOR_PLAN,
    ]);
  }

  // ---------------------------------------------------------------- public --

  async listPublic(
    query: ListPublicProjectsQueryDto,
    scope: { userId?: string; developerProfileId?: string } = {},
  ) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 12;
    const where = publicProjectListWhere(query, scope);
    const [rows, total] = await Promise.all([
      this.prisma.project.findMany({
        where,
        orderBy: publicOrder(query.sort ?? 'newest'),
        skip: (page - 1) * limit,
        take: limit,
        select: publicCardSelect,
      }),
      this.prisma.project.count({ where }),
    ]);
    const favorites = await this.favoriteIds(
      scope.userId,
      rows.map((row) => row.id),
    );

    return {
      items: rows.map((row) => presentPublicCard(row, favorites.has(row.id))),
      page,
      limit,
      total,
    };
  }

  /** Public project map search (PAKET 3); one marker per project. */
  async mapPublic(query: ProjectMapQueryDto) {
    const area = parseMapArea(query);
    const filter = publicProjectListWhere(query);
    const { distance, truncated } = await matchingCandidates(
      this.prisma,
      'projects',
      area,
      async (ids) =>
        (
          await this.prisma.project.findMany({
            where: { AND: [filter, { id: { in: ids } }] },
            select: { id: true },
          })
        ).map((row) => row.id),
    );
    const where: Prisma.ProjectWhereInput = {
      AND: [filter, { id: { in: [...distance.keys()] } }],
    };
    const byDistance = !!area.circle && query.mapSort !== 'relevance';
    const [rows, total] = await Promise.all([
      this.prisma.project.findMany({
        where,
        orderBy: publicOrder(query.sort ?? 'newest'),
        ...(byDistance ? {} : { take: area.limit }),
        select: projectMapSelect,
      }),
      this.prisma.project.count({ where }),
    ]);
    const items = orderForMap(rows, distance, byDistance)
      .slice(0, area.limit)
      .flatMap((row) => {
        const point = publicCoordinates(row);
        if (point.latitude === null || point.longitude === null) return [];
        return [
          {
            id: row.id,
            name: row.name,
            projectType: row.projectType,
            constructionStatus: row.constructionStatus,
            startingPrice: formatMoney(row.startingPrice),
            currency: row.currency,
            totalUnits: row.totalUnits,
            deliveryDate: formatDate(row.deliveryDate),
            latitude: point.latitude,
            longitude: point.longitude,
            city: row.city?.name ?? null,
            district: row.district?.name ?? null,
            neighborhood: row.neighborhood?.name ?? null,
            coverImageUrl: publicFileUrl(row.images[0]?.fileId),
            developerName: row.developerProfile.displayName,
            distanceM: distance.get(row.id) ?? null,
          },
        ];
      });
    return {
      items,
      total,
      returned: items.length,
      limit: area.limit,
      limited: total > items.length || truncated,
      totalIsLowerBound: truncated,
    };
  }

  async listPublicForDeveloperSlug(
    slug: string,
    query: ListPublicProjectsQueryDto,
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

  async getPublic(id: string, userId?: string) {
    const row = await this.prisma.project.findFirst({
      where: { id, ...publicProjectWhere },
      select: {
        ...projectFieldsSelect,
        images: imageSelect,
        unitTypes: unitTypeSelect,
        developerProfile: {
          select: {
            slug: true,
            displayName: true,
            profileType: true,
            logoFileId: true,
            phone: true,
            email: true,
            showWhatsapp: true,
            city: true,
            district: true,
          },
        },
      },
    });

    if (!row) {
      throw new NotFoundException('Project not found');
    }

    const [favorites, propertyCount] = await Promise.all([
      this.favoriteIds(userId, [row.id]),
      this.prisma.property.count({
        where: { projectId: row.id, ...this.publicPropertyScope() },
      }),
    ]);
    const developer = row.developerProfile;

    return {
      ...presentFields(row, 'public'),
      moderationReason: undefined,
      moderatedAt: undefined,
      deletedAt: undefined,
      updatedAt: undefined,
      isFavorite: favorites.has(row.id),
      coverImageUrl: publicFileUrl(
        (row.images.find((image) => image.isCover) ?? row.images[0])?.fileId,
      ),
      images: row.images.map((image) => ({
        id: image.id,
        url: publicFileUrl(image.fileId),
        sortOrder: image.sortOrder,
        isCover: image.isCover,
      })),
      unitTypes: row.unitTypes.map((unit) =>
        presentUnitType(unit, publicFileUrl),
      ),
      developer: {
        slug: developer.slug,
        displayName: developer.displayName,
        profileType: developer.profileType,
        logoUrl: publicFileUrl(developer.logoFileId),
        phone: developer.phone,
        email: developer.email,
        showWhatsapp: developer.showWhatsapp,
        city: developer.city,
        district: developer.district,
      },
      propertyCount,
    };
  }

  async listPublicProperties(
    id: string,
    query: ListPublicPropertiesQueryDto,
    userId?: string,
  ) {
    await this.assertPublic(id);

    return this.properties.listPublic(query, { userId, projectId: id });
  }

  async presentPublicCards(projectIds: string[], userId?: string) {
    if (projectIds.length === 0) {
      return [];
    }

    const rows = await this.prisma.project.findMany({
      where: { id: { in: projectIds }, ...publicProjectWhere },
      select: publicCardSelect,
    });
    const favorites = await this.favoriteIds(
      userId,
      rows.map((row) => row.id),
    );
    const byId = new Map(
      rows.map((row) => [
        row.id,
        presentPublicCard(row, favorites.has(row.id)),
      ]),
    );

    return projectIds.flatMap((id) => {
      const card = byId.get(id);
      return card ? [card] : [];
    });
  }

  async assertPublic(id: string) {
    const row = await this.prisma.project.findFirst({
      where: { id, ...publicProjectWhere },
      select: { id: true },
    });

    if (!row) {
      throw new NotFoundException('Project not found');
    }
  }

  // ------------------------------------------------------------- favorites --

  async addFavorite(userId: string, projectId: string) {
    await this.assertPublic(projectId);
    const select = { projectId: true, createdAt: true } as const;
    const existing = await this.prisma.projectFavorite.findUnique({
      where: { userId_projectId: { userId, projectId } },
      select,
    });

    if (existing) {
      return existing;
    }

    try {
      return await this.prisma.projectFavorite.create({
        data: { userId, projectId },
        select,
      });
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      const raced = await this.prisma.projectFavorite.findUnique({
        where: { userId_projectId: { userId, projectId } },
        select,
      });
      if (!raced) throw error;
      return raced;
    }
  }

  async removeFavorite(userId: string, projectId: string) {
    await this.prisma.projectFavorite.deleteMany({
      where: { userId, projectId },
    });

    return { projectId };
  }

  async listFavorites(userId: string, page = 1, limit = 20) {
    const where = { userId, project: publicProjectWhere };
    const [rows, total] = await Promise.all([
      this.prisma.projectFavorite.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
        select: { projectId: true },
      }),
      this.prisma.projectFavorite.count({ where }),
    ]);

    return {
      items: await this.presentPublicCards(
        rows.map((row) => row.projectId),
        userId,
      ),
      page,
      limit,
      total,
    };
  }

  // ----------------------------------------------------------------- admin --

  async listForAdmin(query: ListAdminProjectsQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const where = adminProjectWhere(query);
    const [rows, total] = await Promise.all([
      this.prisma.project.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
        select: {
          ...projectFieldsSelect,
          images: coverSelect,
          developerProfile: { select: adminDeveloperSelect },
          _count: {
            select: {
              unitTypes: true,
              images: { where: { deletedAt: null } },
              properties: { where: { deletedAt: null } },
              favorites: true,
            },
          },
        },
      }),
      this.prisma.project.count({ where }),
    ]);

    return {
      items: rows.map((row) => presentAdmin(row)),
      page,
      limit,
      total,
    };
  }

  async summary(query: AgentSummaryQueryDto = {}) {
    const alive = { deletedAt: null };
    const created = await createdSeries(this.prisma, 'projects', query);
    const [
      total,
      publiclyVisible,
      deleted,
      statusRows,
      moderationRows,
      constructionRows,
      typeRows,
    ] = await Promise.all([
      this.prisma.project.count({ where: alive }),
      this.prisma.project.count({ where: publicProjectWhere }),
      this.prisma.project.count({ where: { deletedAt: { not: null } } }),
      this.prisma.project.groupBy({
        by: ['status'],
        where: alive,
        _count: { _all: true },
      }),
      this.prisma.project.groupBy({
        by: ['moderationStatus'],
        where: alive,
        _count: { _all: true },
      }),
      this.prisma.project.groupBy({
        by: ['constructionStatus'],
        where: alive,
        _count: { _all: true },
      }),
      this.prisma.$queryRaw<Array<{ profileType: string; count: number }>>`
        SELECT d."profileType"::text AS "profileType", COUNT(*)::int AS count
        FROM projects p
        JOIN developer_profiles d ON d.id = p."developerProfileId"
        WHERE p."deletedAt" IS NULL
        GROUP BY 1
      `,
    ]);

    return {
      total,
      publiclyVisible,
      deleted,
      statuses: fill(
        Object.values(ProjectStatus),
        statusRows.map((row) => [row.status, row._count._all]),
      ),
      moderation: fill(
        Object.values(ModerationStatus),
        moderationRows.map((row) => [row.moderationStatus, row._count._all]),
      ),
      construction: fill(
        ['PLANNED', 'UNDER_CONSTRUCTION', 'COMPLETED', 'UNSET'],
        constructionRows.map((row) => [
          row.constructionStatus ?? 'UNSET',
          row._count._all,
        ]),
      ),
      developerTypes: fill(
        ['CONTRACTOR', 'CONSTRUCTION_COMPANY'],
        typeRows.map((row) => [row.profileType, Number(row.count)]),
      ),
      created,
    };
  }

  async getForAdmin(id: string) {
    const row = await this.prisma.project.findUnique({
      where: { id },
      select: {
        ...projectFieldsSelect,
        moderatedById: true,
        images: imageSelect,
        unitTypes: unitTypeSelect,
        developerProfile: { select: adminDeveloperSelect },
        _count: {
          select: {
            unitTypes: true,
            images: { where: { deletedAt: null } },
            properties: { where: { deletedAt: null } },
            favorites: true,
          },
        },
      },
    });

    if (!row) {
      throw new NotFoundException('Project not found');
    }

    const managementEvents = await this.audit.list({
      entityType: 'PROJECT',
      entityId: id,
      page: 1,
      limit: managementEventLimit,
    });

    return {
      ...presentAdmin(row),
      moderatedById: row.moderatedById,
      images: row.images.map((image) => ({
        id: image.id,
        fileId: image.fileId,
        url: adminProjectFileUrl(row.id, image.fileId),
        sortOrder: image.sortOrder,
        isCover: image.isCover,
      })),
      unitTypes: row.unitTypes.map((unit) =>
        presentUnitType(unit, (fileId) =>
          fileId ? adminProjectFileUrl(row.id, fileId) : null,
        ),
      ),
      propertiesPath: `/api/v1/admin/properties?projectId=${row.id}`,
      managementEvents,
    };
  }

  async moderate(
    adminId: string,
    id: string,
    moderationStatus: ModerationStatus,
    reason: string,
  ) {
    const trimmedReason = reason.trim();
    const result = await this.prisma.$transaction(async (tx) => {
      const current = await lockProject(tx, id);

      if (!current || current.deletedAt !== null) {
        throw new NotFoundException('Project not found');
      }

      await lockActiveAdmin(tx, adminId);

      // A repeated decision is a no-op: no write, no audit entry.
      if (current.moderationStatus !== moderationStatus) {
        await tx.project.update({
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
              ? AuditAction.PROJECT_MODERATION_BLOCKED
              : AuditAction.PROJECT_MODERATION_ALLOWED,
          entityType: 'PROJECT',
          entityId: id,
          metadata: {
            previousModerationStatus: current.moderationStatus,
            nextModerationStatus: moderationStatus,
            reason: trimmedReason,
            projectStatus: current.status,
            developerProfileId: current.developerProfileId,
          },
        });
      }

      return tx.project.findUniqueOrThrow({
        where: { id },
        select: {
          id: true,
          status: true,
          moderationStatus: true,
          deletedAt: true,
          developerProfile: developerVisibilitySelect,
        },
      });
    });

    this.logger.log(
      `project moderation projectId=${id} adminId=${adminId} moderationStatus=${result.moderationStatus}`,
    );

    return {
      id: result.id,
      status: result.status,
      moderationStatus: result.moderationStatus,
      publiclyVisible: isProjectPubliclyVisible(result),
    };
  }

  async removeForAdmin(adminId: string, id: string, reason: string) {
    const trimmedReason = reason.trim();
    const deleted = await this.prisma.$transaction(async (tx) => {
      const current = await lockProject(tx, id);

      if (!current || current.deletedAt !== null) {
        throw new NotFoundException('Project not found');
      }

      await lockActiveAdmin(tx, adminId);
      const result = await this.softDelete(tx, id);
      await this.audit.record(tx, {
        actorUserId: adminId,
        action: AuditAction.PROJECT_DELETED_BY_ADMIN,
        entityType: 'PROJECT',
        entityId: id,
        metadata: {
          reason: trimmedReason,
          projectStatus: current.status,
          developerProfileId: current.developerProfileId,
          unlinkedProperties: result.unlinkedProperties,
        },
      });

      return result;
    });

    this.logger.log(`project deleted projectId=${id} adminId=${adminId}`);

    return deleted;
  }

  async openAdminFile(projectId: string, fileId: string) {
    const [image, plan] = await Promise.all([
      this.prisma.projectImage.findFirst({
        where: { projectId, fileId, deletedAt: null },
        select: { id: true },
      }),
      this.prisma.projectFloorPlan.findFirst({
        where: { fileId, deletedAt: null, unitType: { projectId } },
        select: { id: true },
      }),
    ]);

    if (!image && !plan) {
      throw new NotFoundException('File not found');
    }

    return this.openStored(fileId, [
      FileCategory.PROJECT_IMAGE,
      FileCategory.PROJECT_FLOOR_PLAN,
    ]);
  }

  // --------------------------------------------------------------- helpers --

  private publicPropertyScope() {
    return {
      status: 'ACTIVE' as const,
      moderationStatus: ModerationStatus.ALLOWED,
      deletedAt: null,
      sellerType: 'DEVELOPER' as const,
      developerProfile: { isActive: true, user: { isActive: true } },
    };
  }

  private async softDelete(tx: Tx, id: string) {
    const now = new Date();
    // Listings stay; only their link to the deleted project goes away.
    const unlinked = await tx.property.updateMany({
      where: { projectId: id },
      data: { projectId: null },
    });
    await tx.developerShowcaseProject.deleteMany({ where: { projectId: id } });
    const project = await tx.project.update({
      where: { id },
      data: { deletedAt: now },
      select: { id: true, deletedAt: true, developerProfileId: true },
    });
    await this.renumberShowcase(tx, project.developerProfileId);

    return {
      id: project.id,
      deletedAt: project.deletedAt,
      unlinkedProperties: unlinked.count,
    };
  }

  private async renumberShowcase(tx: Tx, developerProfileId: string) {
    const rows = await tx.developerShowcaseProject.findMany({
      where: { developerProfileId },
      orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
      select: { id: true, sortOrder: true },
    });

    // Two passes keep the (profile, sortOrder) unique index satisfied.
    for (const [index, row] of rows.entries()) {
      await tx.developerShowcaseProject.update({
        where: { id: row.id },
        data: { sortOrder: 1000 + index },
      });
    }

    for (const [index, row] of rows.entries()) {
      await tx.developerShowcaseProject.update({
        where: { id: row.id },
        data: { sortOrder: index + 1 },
      });
    }
  }

  private async assertReadyToPublish(tx: Tx, id: string) {
    const row = await tx.project.findUniqueOrThrow({
      where: { id },
      select: {
        name: true,
        projectType: true,
        description: true,
        constructionStatus: true,
        cityId: true,
        districtId: true,
        neighborhoodId: true,
        address: true,
        ...projectStructuredAddressSelect,
        ...locationStateSelect,
        latitude: true,
        longitude: true,
      },
    });

    if (row.cityId && row.districtId && row.neighborhoodId) {
      await assertLocation(tx, row.cityId, row.districtId, row.neighborhoodId);
    }

    const [unitTypes, images] = await Promise.all([
      tx.projectUnitType.count({ where: { projectId: id } }),
      tx.projectImage.count({ where: { projectId: id, deletedAt: null } }),
    ]);
    assertProjectPublishable(row, unitTypes, images);
    // Strict mode (Paket 2): a confirmed location for the current address.
    assertLocationPublishable(row);
  }

  private async recomputeTotals(tx: Tx, projectId: string) {
    const units = await tx.projectUnitType.findMany({
      where: { projectId },
      select: { totalUnits: true, minPrice: true },
    });
    await tx.project.update({
      where: { id: projectId },
      data: deriveProjectTotals(units),
    });
  }

  private async renumberUnitTypes(tx: Tx, projectId: string) {
    const rows = await tx.projectUnitType.findMany({
      where: { projectId },
      orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
      select: { id: true },
    });

    for (const [index, row] of rows.entries()) {
      await tx.projectUnitType.update({
        where: { id: row.id },
        data: { sortOrder: index },
      });
    }
  }

  private async deleteImage(tx: Tx, projectId: string, imageId: string) {
    const image = await tx.projectImage.findFirst({
      where: { id: imageId, projectId, deletedAt: null },
      include: { file: true },
    });

    if (!image) {
      throw new NotFoundException('Project image not found');
    }

    await tx.projectImage.update({
      where: { id: image.id },
      data: { deletedAt: new Date(), isCover: false },
    });
    await tx.storedFile.update({
      where: { id: image.fileId },
      data: { deletedAt: new Date() },
    });

    if (image.isCover) {
      const next = await tx.projectImage.findFirst({
        where: { projectId, deletedAt: null },
        orderBy: { sortOrder: 'asc' },
        select: { id: true },
      });

      if (next) {
        await tx.projectImage.update({
          where: { id: next.id },
          data: { isCover: true },
        });
      }
    }

    return image.file.storageKey;
  }

  private async findOwned(profileId: string, id: string) {
    const project = await this.prisma.project.findFirst({
      where: { id, developerProfileId: profileId, deletedAt: null },
      select: { id: true },
    });

    if (!project) {
      throw new NotFoundException('Project not found');
    }
  }

  private async lockOwned(tx: Tx, profileId: string, id: string) {
    const row = await lockProject(tx, id);

    if (
      !row ||
      row.deletedAt !== null ||
      row.developerProfileId !== profileId
    ) {
      throw new NotFoundException('Project not found');
    }

    return row;
  }

  private async assertOwnedForUpload(userId: string, projectId: string) {
    const profileId = await readDeveloperProfileId(this.prisma, userId);
    const profile = await this.prisma.developerProfile.findUnique({
      where: { id: profileId },
      select: { isActive: true },
    });

    if (!profile?.isActive) {
      throw new ForbiddenException('Developer profile is inactive');
    }

    await this.findOwned(profileId, projectId);
  }

  private async discardSaved(saved: { id: string; storageKey: string }) {
    await this.storage.discard(saved.storageKey);
    await this.prisma.storedFile
      .update({ where: { id: saved.id }, data: { deletedAt: new Date() } })
      .catch(() => undefined);
  }

  private async openStored(fileId: string, categories: FileCategory[]) {
    const file = await this.prisma.storedFile.findFirst({
      where: {
        id: fileId,
        deletedAt: null,
        category: { in: categories },
        mimeType: { in: ['image/jpeg', 'image/png', 'image/webp'] },
      },
      select: { storageKey: true, mimeType: true, originalName: true },
    });

    if (!file) {
      throw new NotFoundException('File not found');
    }

    return {
      stream: await this.storage.open(file.storageKey),
      mimeType: file.mimeType,
      originalName: file.originalName,
    };
  }

  private async favoriteIds(userId: string | undefined, ids: string[]) {
    if (!userId || ids.length === 0) {
      return new Set<string>();
    }

    const rows = await this.prisma.projectFavorite.findMany({
      where: { userId, projectId: { in: ids } },
      select: { projectId: true },
    });

    return new Set(rows.map((row) => row.projectId));
  }

  private async presentOwned(id: string) {
    const row = await this.prisma.project.findUniqueOrThrow({
      where: { id },
      select: {
        ...projectFieldsSelect,
        images: imageSelect,
        unitTypes: unitTypeSelect,
        developerProfile: developerVisibilitySelect,
        _count: { select: { properties: { where: { deletedAt: null } } } },
      },
    });

    return {
      ...presentFields(row),
      images: row.images.map(presentOwnedImage),
      unitTypes: row.unitTypes.map((unit) =>
        presentUnitType(unit, developerProjectFileUrl),
      ),
      propertyCount: row._count.properties,
      publicationProblems: projectPublicationProblems(
        row,
        row.unitTypes.length,
        row.images.length,
      ),
      publiclyVisible: isProjectPubliclyVisible(row),
      visibilityReasons: projectVisibilityReasons(row),
    };
  }
}

// ------------------------------------------------------------------ shared --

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

const publicCardSelect = {
  id: true as const,
  name: true as const,
  projectType: true,
  constructionStatus: true,
  shortDescription: true,
  description: true,
  city: { select: { name: true } },
  district: { select: { name: true } },
  neighborhood: { select: { name: true } },
  deliveryDate: true,
  totalUnits: true,
  startingPrice: true,
  currency: true,
  publishedAt: true,
  images: coverSelect,
  unitTypes: {
    orderBy: [{ rooms: 'asc' as const }, { livingRooms: 'asc' as const }],
    select: { rooms: true as const, livingRooms: true as const },
  },
  developerProfile: publicDeveloperSelect,
} satisfies Prisma.ProjectSelect;

// Marker + preview card only (PAKET 3 map search).
const projectMapSelect = {
  id: true as const,
  name: true as const,
  projectType: true,
  constructionStatus: true,
  startingPrice: true,
  currency: true,
  totalUnits: true,
  deliveryDate: true,
  latitude: true,
  longitude: true,
  addressFingerprint: true,
  locationStatus: true,
  confirmedAddressFingerprint: true,
  city: { select: { name: true } },
  district: { select: { name: true } },
  neighborhood: { select: { name: true } },
  images: coverSelect,
  developerProfile: { select: { displayName: true } },
} satisfies Prisma.ProjectSelect;

type PlaceName = { name: string } | null;

type ProjectFields = {
  id: string;
  developerProfileId: string;
  name: string | null;
  projectType: string | null;
  shortDescription: string | null;
  description: string | null;
  cityId: string | null;
  districtId: string | null;
  neighborhoodId: string | null;
  city: PlaceName;
  district: PlaceName;
  neighborhood: PlaceName;
  address: string | null;
  addressKind: AddressKind | null;
  street: string | null;
  buildingNo: string | null;
  siteName: string | null;
  blockName: string | null;
  postalCode: string | null;
  addressNote: string | null;
  cadastralBlock: string | null;
  parcelNumber: string | null;
  addressFingerprint: string | null;
  latitude: Prisma.Decimal | null;
  longitude: Prisma.Decimal | null;
  status: string;
  constructionStatus: string | null;
  moderationStatus: string;
  moderationReason: string | null;
  moderatedAt: Date | null;
  startDate: Date | null;
  deliveryDate: Date | null;
  blockCount: number | null;
  totalUnits: number;
  startingPrice: Prisma.Decimal | null;
  currency: string;
  amenities: string[];
  publishedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date | null;
};

function presentFields(
  row: ProjectFields & LocationStateRow,
  audience: 'owner' | 'public' = 'owner',
) {
  return {
    id: row.id,
    developerProfileId: row.developerProfileId,
    name: row.name,
    projectType: row.projectType,
    shortDescription: row.shortDescription,
    description: row.description,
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
    status: row.status,
    constructionStatus: row.constructionStatus,
    moderationStatus: row.moderationStatus,
    moderationReason: row.moderationReason,
    moderatedAt: row.moderatedAt,
    startDate: formatDate(row.startDate),
    deliveryDate: formatDate(row.deliveryDate),
    blockCount: row.blockCount,
    totalUnits: row.totalUnits,
    startingPrice: formatMoney(row.startingPrice),
    currency: row.currency,
    amenities: row.amenities,
    publishedAt: row.publishedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    deletedAt: row.deletedAt,
  };
}

function presentUnitType(
  unit: {
    id: string;
    name: string;
    rooms: number;
    livingRooms: number;
    grossAreaMinM2: Prisma.Decimal | null;
    grossAreaMaxM2: Prisma.Decimal | null;
    netAreaMinM2: Prisma.Decimal | null;
    netAreaMaxM2: Prisma.Decimal | null;
    totalUnits: number;
    availableUnits: number;
    minPrice: Prisma.Decimal | null;
    maxPrice: Prisma.Decimal | null;
    currency: string;
    description: string | null;
    sortOrder: number;
    floorPlans: Array<{ id: string; fileId: string; sortOrder: number }>;
  },
  toUrl: (fileId: string | null | undefined) => string | null,
) {
  return {
    id: unit.id,
    name: unit.name,
    rooms: unit.rooms,
    livingRooms: unit.livingRooms,
    roomLabel: `${unit.rooms}+${unit.livingRooms}`,
    grossAreaMinM2: formatArea(unit.grossAreaMinM2),
    grossAreaMaxM2: formatArea(unit.grossAreaMaxM2),
    netAreaMinM2: formatArea(unit.netAreaMinM2),
    netAreaMaxM2: formatArea(unit.netAreaMaxM2),
    totalUnits: unit.totalUnits,
    availableUnits: unit.availableUnits,
    minPrice: formatMoney(unit.minPrice),
    maxPrice: formatMoney(unit.maxPrice),
    currency: unit.currency,
    description: unit.description,
    sortOrder: unit.sortOrder,
    floorPlans: unit.floorPlans.map((plan) => ({
      id: plan.id,
      url: toUrl(plan.fileId),
      sortOrder: plan.sortOrder,
    })),
  };
}

function presentOwnedImage(image: {
  id: string;
  fileId: string;
  sortOrder: number;
  isCover: boolean;
}) {
  return {
    id: image.id,
    url: developerProjectFileUrl(image.fileId),
    sortOrder: image.sortOrder,
    isCover: image.isCover,
  };
}

function presentOwnedPlan(plan: {
  id: string;
  fileId: string;
  sortOrder: number;
}) {
  return {
    id: plan.id,
    url: developerProjectFileUrl(plan.fileId),
    sortOrder: plan.sortOrder,
  };
}

function presentPublicCard(
  row: {
    id: string;
    name: string | null;
    projectType: string | null;
    constructionStatus: string | null;
    shortDescription: string | null;
    description: string | null;
    city: PlaceName;
    district: PlaceName;
    neighborhood: PlaceName;
    deliveryDate: Date | null;
    totalUnits: number;
    startingPrice: Prisma.Decimal | null;
    currency: string;
    publishedAt: Date | null;
    images: Array<{ fileId: string }>;
    unitTypes: Array<{ rooms: number; livingRooms: number }>;
    developerProfile: {
      slug: string;
      displayName: string;
      profileType: string;
      logoFileId: string | null;
    };
  },
  isFavorite: boolean,
) {
  const roomOptions = [
    ...new Set(
      row.unitTypes.map((unit) => `${unit.rooms}+${unit.livingRooms}`),
    ),
  ];

  return {
    id: row.id,
    name: row.name,
    projectType: row.projectType,
    constructionStatus: row.constructionStatus,
    summary: cardSummary(row.shortDescription, row.description),
    city: row.city?.name ?? null,
    district: row.district?.name ?? null,
    neighborhood: row.neighborhood?.name ?? null,
    deliveryDate: formatDate(row.deliveryDate),
    totalUnits: row.totalUnits,
    startingPrice: formatMoney(row.startingPrice),
    currency: row.currency,
    roomOptions,
    coverImageUrl: publicFileUrl(row.images[0]?.fileId),
    publishedAt: row.publishedAt,
    isFavorite,
    developer: {
      slug: row.developerProfile.slug,
      displayName: row.developerProfile.displayName,
      profileType: row.developerProfile.profileType,
      logoUrl: publicFileUrl(row.developerProfile.logoFileId),
    },
  };
}

function presentAdmin(
  row: ProjectFields & {
    images: Array<{ fileId: string }>;
    developerProfile: {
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
    };
    _count: {
      unitTypes: number;
      images: number;
      properties: number;
      favorites: number;
    };
  },
) {
  const reasons = projectVisibilityReasons(row);
  const cover = row.images[0];

  return {
    ...presentFields(row),
    publiclyVisible: reasons.length === 0,
    visibilityReasons: reasons,
    coverImage: cover
      ? { fileId: cover.fileId, url: adminProjectFileUrl(row.id, cover.fileId) }
      : null,
    unitTypeCount: row._count.unitTypes,
    imageCount: row._count.images,
    propertyCount: row._count.properties,
    favoriteCount: row._count.favorites,
    developer: row.developerProfile,
  };
}

function adminProjectWhere(
  query: ListAdminProjectsQueryDto,
): Prisma.ProjectWhereInput {
  const search = query.search?.trim();
  const uuid =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const contains = search
    ? { contains: search, mode: 'insensitive' as const }
    : undefined;

  return {
    AND: [
      query.deleted === 'true'
        ? { deletedAt: { not: null } }
        : { deletedAt: null },
      ...(query.status ? [{ status: query.status }] : []),
      ...(query.moderationStatus
        ? [{ moderationStatus: query.moderationStatus }]
        : []),
      ...(query.constructionStatus
        ? [{ constructionStatus: query.constructionStatus }]
        : []),
      ...(query.developerProfileId
        ? [{ developerProfileId: query.developerProfileId }]
        : []),
      ...(query.developerType
        ? [{ developerProfile: { profileType: query.developerType } }]
        : []),
      ...(query.cityId ? [{ cityId: query.cityId }] : []),
      ...(query.publiclyVisible === 'true' ? [publicProjectWhere] : []),
      ...(query.publiclyVisible === 'false'
        ? [{ NOT: publicProjectWhere }]
        : []),
      ...(contains
        ? [
            {
              OR: [
                { name: contains },
                { developerProfile: { displayName: contains } },
                { developerProfile: { legalName: contains } },
                ...(uuid.test(search!) ? [{ id: search! }] : []),
              ],
            },
          ]
        : []),
    ],
  };
}

function publicOrder(
  sort: 'newest' | 'oldest' | 'price_asc' | 'price_desc' | 'delivery_asc',
): Prisma.ProjectOrderByWithRelationInput[] {
  if (sort === 'oldest') {
    return [{ publishedAt: { sort: 'asc', nulls: 'last' } }, { id: 'asc' }];
  }

  if (sort === 'price_asc') {
    return [{ startingPrice: { sort: 'asc', nulls: 'last' } }, { id: 'asc' }];
  }

  if (sort === 'price_desc') {
    return [{ startingPrice: { sort: 'desc', nulls: 'last' } }, { id: 'desc' }];
  }

  if (sort === 'delivery_asc') {
    return [{ deliveryDate: { sort: 'asc', nulls: 'last' } }, { id: 'asc' }];
  }

  return [{ publishedAt: { sort: 'desc', nulls: 'last' } }, { id: 'desc' }];
}

function projectColumns(dto: UpdateProjectDto) {
  const data: Prisma.ProjectUncheckedUpdateInput = {};

  if (dto.name !== undefined) data.name = dto.name;
  if (dto.projectType !== undefined) data.projectType = dto.projectType;
  if (dto.shortDescription !== undefined) {
    data.shortDescription =
      dto.shortDescription === null || dto.shortDescription === ''
        ? null
        : dto.shortDescription;
  }
  if (dto.description !== undefined) data.description = dto.description;
  if (dto.address !== undefined) data.address = dto.address;
  if (dto.latitude !== undefined) {
    data.latitude = dto.latitude === null ? null : parseLatitude(dto.latitude);
  }
  if (dto.longitude !== undefined) {
    data.longitude =
      dto.longitude === null ? null : parseLongitude(dto.longitude);
  }
  if (dto.constructionStatus !== undefined) {
    data.constructionStatus = dto.constructionStatus;
  }
  if (dto.startDate !== undefined)
    data.startDate = parseProjectDate(dto.startDate);
  if (dto.deliveryDate !== undefined) {
    data.deliveryDate = parseProjectDate(dto.deliveryDate);
  }
  if (dto.blockCount !== undefined) data.blockCount = dto.blockCount;
  if (dto.amenities !== undefined) data.amenities = dto.amenities;

  return data;
}

function assertCoordinatePair(
  data: Prisma.ProjectUncheckedUpdateInput,
  current: {
    latitude: Prisma.Decimal | null;
    longitude: Prisma.Decimal | null;
  } | null,
) {
  const latitude =
    data.latitude === undefined ? (current?.latitude ?? null) : data.latitude;
  const longitude =
    data.longitude === undefined
      ? (current?.longitude ?? null)
      : data.longitude;

  if ((latitude === null) !== (longitude === null)) {
    throw new BadRequestException(
      'latitude and longitude must be set together',
    );
  }
}

// Structured project address (see address/structured-address.ts). Linked
// listings are never touched: each keeps its own address and fingerprint.
async function applyProjectAddress(
  tx: Tx,
  data: Prisma.ProjectUncheckedUpdateInput,
  dto: UpdateProjectDto,
  current: {
    cityId: string | null;
    districtId: string | null;
    neighborhoodId: string | null;
    addressKind: AddressKind | null;
  } | null,
  requireComplete: boolean,
) {
  const locationGiven = [dto.cityId, dto.districtId, dto.neighborhoodId].some(
    (value) => value !== undefined,
  );
  const addressData = await resolveStructuredAddress(tx, {
    target: 'project',
    current,
    input: pickStructuredInput('project', dto),
    addressGiven: dto.address !== undefined,
    location: {
      cityId: dto.cityId ?? current?.cityId ?? null,
      districtId: dto.districtId ?? current?.districtId ?? null,
      neighborhoodId: dto.neighborhoodId ?? current?.neighborhoodId ?? null,
    },
    contextChanged: locationGiven || current === null,
    propertyType: null,
    inSite: false,
    projectBlockCount: null,
    requireComplete,
  });
  if (addressData) Object.assign(data, addressData);
}

// See properties.service.ts locationAfterAddressChange. `data` already holds
// the resolved address columns.
function locationAfterAddressChange(
  data: Prisma.ProjectUncheckedUpdateInput,
  current: {
    addressKind: AddressKind | null;
    addressFingerprint: string | null;
  } | null,
  coordinateReset: Record<string, unknown>,
) {
  const fingerprintChanged =
    !!current?.addressKind &&
    data.addressFingerprint !== undefined &&
    data.addressFingerprint !== current.addressFingerprint;
  if (!fingerprintChanged) return coordinateReset;
  return resetLocationData(
    data.latitude === undefined && data.longitude === undefined,
  );
}

async function applyLocation(
  tx: Tx,
  data: Prisma.ProjectUncheckedUpdateInput,
  dto: UpdateProjectDto,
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

// Hierarchy + catalog membership, shared with listings.
async function assertLocation(
  tx: Tx,
  cityId: string,
  districtId: string,
  neighborhoodId: string,
) {
  await assertCatalogLocation(tx, cityId, districtId, neighborhoodId);
}

function unitTypeColumns(dto: UpdateUnitTypeDto) {
  const data: Prisma.ProjectUnitTypeUncheckedUpdateInput = {};
  const area = (value: string | null) =>
    value === null ? null : parseArea(value);
  const money = (value: string | null) =>
    value === null ? null : parseMoney(value);

  if (dto.name !== undefined) data.name = dto.name;
  if (dto.rooms !== undefined) data.rooms = dto.rooms;
  if (dto.livingRooms !== undefined) data.livingRooms = dto.livingRooms;
  if (dto.grossAreaMinM2 !== undefined) {
    data.grossAreaMinM2 = area(dto.grossAreaMinM2);
  }
  if (dto.grossAreaMaxM2 !== undefined) {
    data.grossAreaMaxM2 = area(dto.grossAreaMaxM2);
  }
  if (dto.netAreaMinM2 !== undefined)
    data.netAreaMinM2 = area(dto.netAreaMinM2);
  if (dto.netAreaMaxM2 !== undefined)
    data.netAreaMaxM2 = area(dto.netAreaMaxM2);
  if (dto.totalUnits !== undefined) data.totalUnits = dto.totalUnits;
  if (dto.availableUnits !== undefined) {
    data.availableUnits = dto.availableUnits;
  }
  if (dto.minPrice !== undefined) data.minPrice = money(dto.minPrice);
  if (dto.maxPrice !== undefined) data.maxPrice = money(dto.maxPrice);
  if (dto.description !== undefined) {
    data.description =
      dto.description === null || dto.description === ''
        ? null
        : dto.description;
  }

  return data;
}

function mergeUnitType(
  current: {
    totalUnits: number;
    availableUnits: number;
    minPrice: Prisma.Decimal | null;
    maxPrice: Prisma.Decimal | null;
    grossAreaMinM2: Prisma.Decimal | null;
    grossAreaMaxM2: Prisma.Decimal | null;
    netAreaMinM2: Prisma.Decimal | null;
    netAreaMaxM2: Prisma.Decimal | null;
  } | null,
  patch: Prisma.ProjectUnitTypeUncheckedUpdateInput,
) {
  const pick = <K extends keyof NonNullable<typeof current>>(key: K) =>
    (patch[key] !== undefined
      ? patch[key]
      : (current?.[key] ?? null)) as NonNullable<typeof current>[K];

  return {
    totalUnits: pick('totalUnits') ?? 0,
    availableUnits: pick('availableUnits') ?? 0,
    minPrice: pick('minPrice'),
    maxPrice: pick('maxPrice'),
    grossAreaMinM2: pick('grossAreaMinM2'),
    grossAreaMaxM2: pick('grossAreaMaxM2'),
    netAreaMinM2: pick('netAreaMinM2'),
    netAreaMaxM2: pick('netAreaMaxM2'),
  };
}

function assertSameSet(current: string[], next: string[], message: string) {
  const set = new Set(current);

  if (next.length !== set.size || next.some((id) => !set.has(id))) {
    throw new BadRequestException(message);
  }
}

function fill(keys: readonly string[], rows: Array<[string, number]>) {
  const counts = Object.fromEntries(keys.map((key) => [key, 0])) as Record<
    string,
    number
  >;

  for (const [key, count] of rows) {
    if (key in counts) counts[key] = count;
  }

  return counts;
}

function queryDecimal(value: string | undefined) {
  return value === undefined ? undefined : new Prisma.Decimal(value);
}

function normalizeClientImageId(value: string | undefined) {
  if (value === undefined || value === '') return null;
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      value,
    )
  ) {
    throw new BadRequestException('Invalid client image id');
  }

  return value;
}

async function lockProject(tx: Tx, id: string) {
  const rows = await tx.$queryRaw<
    Array<{
      id: string;
      developerProfileId: string;
      status: ProjectStatus;
      moderationStatus: ModerationStatus;
      deletedAt: Date | null;
    }>
  >`
    SELECT id,
           "developerProfileId",
           status::text AS status,
           "moderationStatus"::text AS "moderationStatus",
           "deletedAt"
    FROM projects
    WHERE id = ${id}::uuid
    FOR UPDATE
  `;

  return rows[0] ?? null;
}

async function lockActiveAdmin(tx: Tx, actorUserId: string) {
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

function isUniqueViolation(error: unknown) {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === 'P2002'
  );
}

/**
 * Public project list predicate shared by the list and the map search
 * (PAKET 3); starting-price filters keep the unit-type availability rules.
 */
export function publicProjectListWhere(
  query: ListPublicProjectsQueryDto,
  scope: { developerProfileId?: string } = {},
) {
  const minPrice = queryDecimal(query.minPrice);
  const maxPrice = queryDecimal(query.maxPrice);

  if (minPrice && maxPrice && minPrice.gt(maxPrice)) {
    throw new BadRequestException('Invalid price range');
  }

  if (query.district && !query.city) {
    throw new BadRequestException('City is required when district is set');
  }

  if (query.neighborhood && !query.district) {
    throw new BadRequestException(
      'District is required when neighborhood is set',
    );
  }

  const unitMatch: Prisma.ProjectUnitTypeWhereInput = {
    ...(query.rooms !== undefined ? { rooms: query.rooms } : {}),
    ...(maxPrice ? { minPrice: { lte: maxPrice } } : {}),
    ...(minPrice
      ? {
          OR: [
            { maxPrice: { gte: minPrice } },
            { maxPrice: null, minPrice: { gte: minPrice } },
          ],
        }
      : {}),
  };
  return {
    ...publicProjectWhere,
    developerProfile: {
      ...publicProjectWhere.developerProfile,
      ...(query.developerType ? { profileType: query.developerType } : {}),
    },
    ...(scope.developerProfileId
      ? { developerProfileId: scope.developerProfileId }
      : {}),
    ...(query.search
      ? { name: { contains: query.search, mode: 'insensitive' } }
      : {}),
    ...(query.city
      ? { city: { name: { equals: query.city, mode: 'insensitive' } } }
      : {}),
    ...(query.district
      ? {
          district: { name: { equals: query.district, mode: 'insensitive' } },
        }
      : {}),
    ...(query.neighborhood
      ? {
          neighborhood: {
            name: { equals: query.neighborhood, mode: 'insensitive' },
          },
        }
      : {}),
    ...(query.amenities?.length
      ? { amenities: { hasEvery: query.amenities } }
      : {}),
    ...(query.projectType ? { projectType: query.projectType } : {}),
    ...(query.constructionStatus
      ? { constructionStatus: query.constructionStatus }
      : {}),
    ...(Object.keys(unitMatch).length > 0
      ? { unitTypes: { some: unitMatch } }
      : {}),
  } satisfies Prisma.ProjectWhereInput;
}
