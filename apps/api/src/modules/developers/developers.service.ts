import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, PrismaClient } from '../../generated/prisma/client';
import {
  ApplicationStatus,
  AuditAction,
  FileCategory,
  ConstructionStatus,
  PropertySellerType,
  Role,
} from '../../generated/prisma/enums';
import { PrismaService } from '../../database/prisma/prisma.service';
import { blankToNull } from '../auth/normalize';
import { AuditService } from '../audit/audit.service';
import { cardSummary } from '../agents/public-agent-query';
import { publicPropertyWhere } from '../properties/property-visibility';
import { isPubliclyVisible } from '../properties/property-visibility';
import { PropertiesService } from '../properties/properties.service';
import { developerShowcaseLimit } from '../projects/project-rules';
import {
  isProjectPubliclyVisible,
  publicProjectWhere,
} from '../projects/project-visibility';
import { ProjectsService } from '../projects/projects.service';
import {
  adminDeveloperFileUrl,
  developerOwnedLogoUrl,
  publicFileUrl,
} from '../storage/public-file-url';
import { StorageService } from '../storage/storage.service';
import {
  lockActiveDeveloper,
  lockDeveloperProfile,
  readDeveloperProfileId,
} from './active-developer';
import {
  ListAdminDevelopersQueryDto,
  ListPublicDevelopersQueryDto,
} from './dto/list-developers-query.dto';
import { UpdateDeveloperProfileDto } from './dto/update-developer-profile.dto';
import { createdSeries } from '../agents/created-series';
import { presentCityDistribution } from '../agents/admin-agent-query';
import { AgentSummaryQueryDto } from '../agents/dto/agent-summary-query.dto';

type Tx = Parameters<Parameters<PrismaClient['$transaction']>[0]>[0];
type ImageSlot = 'logo' | 'cover';

const managementEventLimit = 10;

const selfSelect = {
  id: true,
  profileType: true,
  slug: true,
  displayName: true,
  legalName: true,
  phone: true,
  email: true,
  taxNumber: true,
  contractorLicenseNumber: true,
  city: true,
  district: true,
  address: true,
  description: true,
  showcaseDescription: true,
  showWhatsapp: true,
  logoFileId: true,
  coverFileId: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
} as const;

const publicSelect = {
  id: true,
  profileType: true,
  slug: true,
  displayName: true,
  phone: true,
  email: true,
  city: true,
  district: true,
  address: true,
  description: true,
  showcaseDescription: true,
  showWhatsapp: true,
  logoFileId: true,
  coverFileId: true,
  createdAt: true,
} as const;

const adminUserSelect = {
  id: true,
  email: true,
  firstName: true,
  lastName: true,
  phone: true,
  role: true,
  isActive: true,
  createdAt: true,
} as const;

@Injectable()
export class DevelopersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly audit: AuditService,
    private readonly properties: PropertiesService,
    private readonly projects: ProjectsService,
  ) {}

  // ---------------------------------------------------------------- owner --

  async getMine(userId: string) {
    const profileId = await readDeveloperProfileId(this.prisma, userId);
    const profile = await this.prisma.developerProfile.findUniqueOrThrow({
      where: { id: profileId },
      select: selfSelect,
    });

    return presentSelf(profile);
  }

  async updateMine(userId: string, dto: UpdateDeveloperProfileDto) {
    const data = {
      ...(dto.displayName !== undefined
        ? { displayName: dto.displayName }
        : {}),
      ...(dto.phone !== undefined ? { phone: dto.phone } : {}),
      ...(dto.email !== undefined ? { email: dto.email } : {}),
      ...(dto.address !== undefined ? { address: dto.address } : {}),
      ...(dto.description !== undefined
        ? { description: blankToNull(dto.description) }
        : {}),
      ...(dto.showcaseDescription !== undefined
        ? { showcaseDescription: blankToNull(dto.showcaseDescription) }
        : {}),
      ...(dto.showWhatsapp !== undefined
        ? { showWhatsapp: dto.showWhatsapp }
        : {}),
    };

    if (Object.keys(data).length === 0) {
      throw new BadRequestException('No fields to update');
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const profileId = await lockActiveDeveloper(tx, userId);

      return tx.developerProfile.update({
        where: { id: profileId },
        data,
        select: selfSelect,
      });
    });

    return presentSelf(updated);
  }

  async openOwnedFile(userId: string, fileId: string) {
    const profileId = await readDeveloperProfileId(this.prisma, userId);
    const profile = await this.prisma.developerProfile.findUniqueOrThrow({
      where: { id: profileId },
      select: { logoFileId: true, coverFileId: true },
    });
    const category =
      profile.logoFileId === fileId
        ? FileCategory.DEVELOPER_LOGO
        : profile.coverFileId === fileId
          ? FileCategory.DEVELOPER_COVER
          : null;

    if (!category) {
      throw new NotFoundException('File not found');
    }

    return this.openStored(fileId, category);
  }

  async uploadImage(
    userId: string,
    slot: ImageSlot,
    file: { buffer: Buffer; originalname?: string },
  ) {
    await this.prisma.$transaction((tx) => lockActiveDeveloper(tx, userId));
    const profileId = await readDeveloperProfileId(this.prisma, userId);
    const saved = await this.storage.save({
      category:
        slot === 'logo'
          ? FileCategory.DEVELOPER_LOGO
          : FileCategory.DEVELOPER_COVER,
      ownerId: profileId,
      originalName: file.originalname ?? slot,
      bytes: file.buffer,
    });

    try {
      const previousKey = await this.prisma.$transaction(async (tx) => {
        await lockActiveDeveloper(tx, userId);

        return this.replaceImage(tx, profileId, slot, saved.id);
      });

      if (previousKey) {
        await this.storage.discard(previousKey);
      }

      return slot === 'logo'
        ? { logoUrl: publicFileUrl(saved.id) }
        : { coverUrl: publicFileUrl(saved.id) };
    } catch (error) {
      await this.storage.discard(saved.storageKey);
      await this.prisma.storedFile
        .update({ where: { id: saved.id }, data: { deletedAt: new Date() } })
        .catch(() => undefined);
      throw error;
    }
  }

  async removeImage(userId: string, slot: ImageSlot) {
    const previousKey = await this.prisma.$transaction(async (tx) => {
      const profileId = await lockActiveDeveloper(tx, userId);

      return this.replaceImage(tx, profileId, slot, null);
    });

    if (previousKey) {
      await this.storage.discard(previousKey);
    }

    return slot === 'logo' ? { logoUrl: null } : { coverUrl: null };
  }

  async getOwnedShowcase(userId: string) {
    const profileId = await readDeveloperProfileId(this.prisma, userId);

    return this.presentOwnedShowcase(profileId);
  }

  async replaceShowcaseProperties(userId: string, propertyIds: string[]) {
    assertShowcaseIds(propertyIds);
    const profileId = await this.prisma.$transaction(async (tx) => {
      const lockedId = await lockActiveDeveloper(tx, userId);
      const visible = propertyIds.length
        ? await tx.property.findMany({
            where: {
              id: { in: propertyIds },
              ...publicPropertyWhere,
              sellerType: PropertySellerType.DEVELOPER,
              developerProfileId: lockedId,
            },
            select: { id: true },
          })
        : [];

      if (visible.length !== propertyIds.length) {
        throw new NotFoundException('Property not found');
      }

      await tx.developerShowcaseProperty.deleteMany({
        where: { developerProfileId: lockedId },
      });

      if (propertyIds.length > 0) {
        await tx.developerShowcaseProperty.createMany({
          data: propertyIds.map((propertyId, index) => ({
            developerProfileId: lockedId,
            propertyId,
            sortOrder: index + 1,
          })),
        });
      }

      return lockedId;
    });

    return this.presentOwnedShowcase(profileId);
  }

  async replaceShowcaseProjects(userId: string, projectIds: string[]) {
    assertShowcaseIds(projectIds);
    const profileId = await this.prisma.$transaction(async (tx) => {
      const lockedId = await lockActiveDeveloper(tx, userId);
      const visible = projectIds.length
        ? await tx.project.findMany({
            where: {
              id: { in: projectIds },
              ...publicProjectWhere,
              developerProfileId: lockedId,
            },
            select: { id: true },
          })
        : [];

      if (visible.length !== projectIds.length) {
        throw new NotFoundException('Project not found');
      }

      await tx.developerShowcaseProject.deleteMany({
        where: { developerProfileId: lockedId },
      });

      if (projectIds.length > 0) {
        await tx.developerShowcaseProject.createMany({
          data: projectIds.map((projectId, index) => ({
            developerProfileId: lockedId,
            projectId,
            sortOrder: index + 1,
          })),
        });
      }

      return lockedId;
    });

    return this.presentOwnedShowcase(profileId);
  }

  async removeShowcaseProperty(userId: string, propertyId: string) {
    const profileId = await this.prisma.$transaction(async (tx) => {
      const lockedId = await lockActiveDeveloper(tx, userId);
      const removed = await tx.developerShowcaseProperty.deleteMany({
        where: { developerProfileId: lockedId, propertyId },
      });

      if (removed.count === 0) {
        throw new NotFoundException('Property not found');
      }

      const rest = await tx.developerShowcaseProperty.findMany({
        where: { developerProfileId: lockedId },
        orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
        select: { id: true },
      });

      for (const [index, row] of rest.entries()) {
        await tx.developerShowcaseProperty.update({
          where: { id: row.id },
          data: { sortOrder: index + 1 },
        });
      }

      return lockedId;
    });

    return this.presentOwnedShowcase(profileId);
  }

  async removeShowcaseProject(userId: string, projectId: string) {
    const profileId = await this.prisma.$transaction(async (tx) => {
      const lockedId = await lockActiveDeveloper(tx, userId);
      const removed = await tx.developerShowcaseProject.deleteMany({
        where: { developerProfileId: lockedId, projectId },
      });

      if (removed.count === 0) {
        throw new NotFoundException('Project not found');
      }

      const rest = await tx.developerShowcaseProject.findMany({
        where: { developerProfileId: lockedId },
        orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
        select: { id: true },
      });

      for (const [index, row] of rest.entries()) {
        await tx.developerShowcaseProject.update({
          where: { id: row.id },
          data: { sortOrder: index + 1 },
        });
      }

      return lockedId;
    });

    return this.presentOwnedShowcase(profileId);
  }

  // ---------------------------------------------------------------- public --

  async listPublic(query: ListPublicDevelopersQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 12;

    if (query.district && !query.city) {
      throw new BadRequestException('City is required when district is set');
    }

    const where: Prisma.DeveloperProfileWhereInput = {
      isActive: true,
      user: { isActive: true },
      ...(query.profileType ? { profileType: query.profileType } : {}),
      ...(query.search
        ? { displayName: { contains: query.search, mode: 'insensitive' } }
        : {}),
      ...(query.city
        ? { city: { equals: query.city, mode: 'insensitive' } }
        : {}),
      ...(query.district
        ? { district: { equals: query.district, mode: 'insensitive' } }
        : {}),
    };
    const orderBy: Prisma.DeveloperProfileOrderByWithRelationInput[] =
      query.sort === 'name_asc'
        ? [{ displayName: 'asc' }, { id: 'asc' }]
        : query.sort === 'name_desc'
          ? [{ displayName: 'desc' }, { id: 'desc' }]
          : [{ createdAt: 'desc' }, { id: 'desc' }];
    const [rows, total] = await Promise.all([
      this.prisma.developerProfile.findMany({
        where,
        orderBy,
        skip: (page - 1) * limit,
        take: limit,
        select: {
          ...publicSelect,
          _count: { select: { projects: { where: publicProjectWhere } } },
        },
      }),
      this.prisma.developerProfile.count({ where }),
    ]);

    return {
      items: rows.map((row) => ({
        id: row.id,
        slug: row.slug,
        profileType: row.profileType,
        displayName: row.displayName,
        logoUrl: publicFileUrl(row.logoFileId),
        coverUrl: publicFileUrl(row.coverFileId),
        city: row.city,
        district: row.district,
        summary: cardSummary(row.showcaseDescription, row.description),
        activeProjects: row._count.projects,
      })),
      page,
      limit,
      total,
    };
  }

  async getPublicBySlug(slug: string) {
    const profile = await this.findPublic(slug);
    const [activeProjects, completedProjects, publishedProperties] =
      await Promise.all([
        this.prisma.project.count({
          where: { developerProfileId: profile.id, ...publicProjectWhere },
        }),
        this.prisma.project.count({
          where: {
            developerProfileId: profile.id,
            ...publicProjectWhere,
            constructionStatus: ConstructionStatus.COMPLETED,
          },
        }),
        this.prisma.property.count({
          where: {
            developerProfileId: profile.id,
            sellerType: PropertySellerType.DEVELOPER,
            ...publicPropertyWhere,
          },
        }),
      ]);

    return {
      id: profile.id,
      slug: profile.slug,
      profileType: profile.profileType,
      displayName: profile.displayName,
      logoUrl: publicFileUrl(profile.logoFileId),
      coverUrl: publicFileUrl(profile.coverFileId),
      showcaseDescription: profile.showcaseDescription,
      description: profile.description,
      city: profile.city,
      district: profile.district,
      address: profile.address,
      phone: profile.phone,
      email: profile.email,
      showWhatsapp: profile.showWhatsapp,
      createdAt: profile.createdAt,
      statistics: { activeProjects, completedProjects, publishedProperties },
    };
  }

  async getPublicShowcase(slug: string, userId?: string) {
    const profile = await this.findPublic(slug);
    const [propertyRows, projectRows] = await Promise.all([
      this.prisma.developerShowcaseProperty.findMany({
        where: { developerProfileId: profile.id },
        orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
        select: { propertyId: true },
      }),
      this.prisma.developerShowcaseProject.findMany({
        where: { developerProfileId: profile.id },
        orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
        select: { projectId: true },
      }),
    ]);

    return {
      properties: await this.properties.presentPublicCards(
        propertyRows.map((row) => row.propertyId),
        userId,
      ),
      projects: await this.projects.presentPublicCards(
        projectRows.map((row) => row.projectId),
        userId,
      ),
    };
  }

  // ----------------------------------------------------------------- admin --

  async listForAdmin(query: ListAdminDevelopersQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const where = adminDeveloperWhere(query);
    const [rows, total] = await Promise.all([
      this.prisma.developerProfile.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
        select: {
          id: true,
          profileType: true,
          slug: true,
          displayName: true,
          legalName: true,
          phone: true,
          email: true,
          city: true,
          district: true,
          isActive: true,
          createdAt: true,
          logoFileId: true,
          user: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              email: true,
              role: true,
              isActive: true,
            },
          },
          _count: {
            select: {
              projects: { where: { deletedAt: null } },
              properties: { where: { deletedAt: null } },
            },
          },
        },
      }),
      this.prisma.developerProfile.count({ where }),
    ]);

    return {
      items: rows.map(({ logoFileId, _count, ...row }) => ({
        ...row,
        logo: logoFileId
          ? {
              fileId: logoFileId,
              url: adminDeveloperFileUrl(row.id, logoFileId),
            }
          : null,
        projectCount: _count.projects,
        propertyCount: _count.properties,
      })),
      page,
      limit,
      total,
    };
  }

  async summary(query: AgentSummaryQueryDto = {}) {
    // Profiles created in the range, split by type; the series counts real
    // profile rows (soft state included), never applications.
    const [created, createdContractor, createdCompany] = await Promise.all([
      createdSeries(this.prisma, 'developer_profiles', query),
      createdSeries(
        this.prisma,
        'developer_profiles',
        query,
        Prisma.sql`"profileType" = 'CONTRACTOR'::"DeveloperProfileType"`,
      ),
      createdSeries(
        this.prisma,
        'developer_profiles',
        query,
        Prisma.sql`"profileType" = 'CONSTRUCTION_COMPANY'::"DeveloperProfileType"`,
      ),
    ]);
    const rows = await this.prisma.$queryRaw<
      Array<{
        profileType: string;
        profileActive: boolean;
        userActive: boolean;
        count: number;
      }>
    >`
      SELECT p."profileType"::text AS "profileType",
             p."isActive" AS "profileActive",
             u."isActive" AS "userActive",
             COUNT(*)::int AS count
      FROM developer_profiles p
      JOIN users u ON u.id = p."userId"
      GROUP BY 1, 2, 3
    `;
    const empty = () => ({ total: 0, active: 0, inactive: 0, userInactive: 0 });
    const types = { CONTRACTOR: empty(), CONSTRUCTION_COMPANY: empty() };
    const all = empty();

    for (const row of rows) {
      const count = Number(row.count);
      const bucket = types[row.profileType as keyof typeof types];

      for (const target of bucket ? [bucket, all] : [all]) {
        target.total += count;

        if (!row.userActive) {
          target.userInactive += count;
        } else if (row.profileActive) {
          target.active += count;
        } else {
          target.inactive += count;
        }
      }
    }

    const [projects, properties] = await Promise.all([
      this.prisma.project.count({ where: { deletedAt: null } }),
      this.prisma.property.count({
        where: { sellerType: PropertySellerType.DEVELOPER, deletedAt: null },
      }),
    ]);

    return {
      ...all,
      types,
      projects,
      properties,
      created,
      createdByType:
        created && createdContractor && createdCompany
          ? {
              CONTRACTOR: createdContractor,
              CONSTRUCTION_COMPANY: createdCompany,
            }
          : null,
      cities: await this.cityDistribution(),
    };
  }

  /**
   * Profiles by their stored city (all profiles, like the agent chart), with
   * contractor and company counts per city. Each profile counts once.
   */
  private async cityDistribution() {
    const rows = await this.prisma.developerProfile.groupBy({
      by: ['city', 'profileType'],
      _count: { _all: true },
    });
    const byCity = new Map<
      string,
      { CONTRACTOR: number; CONSTRUCTION_COMPANY: number }
    >();

    for (const row of rows) {
      const current = byCity.get(row.city) ?? {
        CONTRACTOR: 0,
        CONSTRUCTION_COMPANY: 0,
      };
      current[row.profileType] += row._count._all;
      byCity.set(row.city, current);
    }

    const totals = [...byCity.entries()].map(([city, types]) => ({
      city,
      count: types.CONTRACTOR + types.CONSTRUCTION_COMPANY,
    }));
    const base = presentCityDistribution(totals);
    const otherTypes = { CONTRACTOR: 0, CONSTRUCTION_COMPANY: 0 };
    const blankTypes = { CONTRACTOR: 0, CONSTRUCTION_COMPANY: 0 };
    const shown = new Set(base.items.map((item) => item.city));

    for (const [city, types] of byCity) {
      if (shown.has(city)) continue;
      const target = city.trim().length === 0 ? blankTypes : otherTypes;
      target.CONTRACTOR += types.CONTRACTOR;
      target.CONSTRUCTION_COMPANY += types.CONSTRUCTION_COMPANY;
    }

    return {
      ...base,
      items: base.items.map((item) => ({
        ...item,
        types: byCity.get(item.city)!,
      })),
      otherTypes,
      blankTypes,
    };
  }

  async getForAdmin(id: string) {
    const profile = await this.prisma.developerProfile.findUnique({
      where: { id },
      select: {
        ...selfSelect,
        userId: true,
        user: { select: adminUserSelect },
        _count: {
          select: {
            projects: { where: { deletedAt: null } },
            properties: { where: { deletedAt: null } },
          },
        },
      },
    });

    if (!profile) {
      throw new NotFoundException('Developer profile not found');
    }

    const [publicProjects, publicProperties, approved, managementEvents] =
      await Promise.all([
        this.prisma.project.count({
          where: { developerProfileId: id, ...publicProjectWhere },
        }),
        this.prisma.property.count({
          where: {
            developerProfileId: id,
            sellerType: PropertySellerType.DEVELOPER,
            ...publicPropertyWhere,
          },
        }),
        this.prisma.agentApplication.count({
          where: { userId: profile.userId, status: ApplicationStatus.APPROVED },
        }),
        this.audit.list({
          entityType: 'DEVELOPER_PROFILE',
          entityId: id,
          page: 1,
          limit: managementEventLimit,
        }),
      ]);
    const { logoFileId, coverFileId, _count, ...rest } = profile;

    return {
      ...rest,
      logo: logoFileId
        ? { fileId: logoFileId, url: adminDeveloperFileUrl(id, logoFileId) }
        : null,
      cover: coverFileId
        ? { fileId: coverFileId, url: adminDeveloperFileUrl(id, coverFileId) }
        : null,
      projectSummary: {
        total: _count.projects,
        publiclyVisible: publicProjects,
      },
      propertySummary: {
        total: _count.properties,
        publiclyVisible: publicProperties,
      },
      approvedApplications: {
        userId: profile.userId,
        status: ApplicationStatus.APPROVED,
        total: approved,
        listPath: `/api/v1/admin/professional-applications?userId=${profile.userId}&status=APPROVED`,
      },
      projectsPath: `/api/v1/admin/projects?developerProfileId=${id}`,
      propertiesPath: `/api/v1/admin/properties?developerProfileId=${id}`,
      managementEvents,
    };
  }

  async openAdminFile(profileId: string, fileId: string) {
    const profile = await this.prisma.developerProfile.findUnique({
      where: { id: profileId },
      select: { logoFileId: true, coverFileId: true },
    });

    if (!profile) {
      throw new NotFoundException('Developer profile not found');
    }

    const category =
      profile.logoFileId === fileId
        ? FileCategory.DEVELOPER_LOGO
        : profile.coverFileId === fileId
          ? FileCategory.DEVELOPER_COVER
          : null;

    if (!category) {
      throw new NotFoundException('File not found');
    }

    return this.openStored(fileId, category);
  }

  async setActive(
    id: string,
    isActive: boolean,
    reason: string,
    actorUserId: string,
  ) {
    const trimmedReason = reason.trim();

    return this.prisma.$transaction(async (tx) => {
      const current = await lockDeveloperProfile(tx, id);

      if (!current) {
        throw new NotFoundException('Developer profile not found');
      }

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

      if (current.isActive === isActive) {
        return { id: current.id, isActive: current.isActive };
      }

      const updated = await tx.developerProfile.update({
        where: { id },
        data: { isActive },
        select: { id: true, isActive: true },
      });
      await this.audit.record(tx, {
        actorUserId,
        action: isActive
          ? AuditAction.DEVELOPER_PROFILE_ACTIVATED
          : AuditAction.DEVELOPER_PROFILE_DEACTIVATED,
        entityType: 'DEVELOPER_PROFILE',
        entityId: id,
        metadata: {
          previousIsActive: current.isActive,
          nextIsActive: isActive,
          reason: trimmedReason,
        },
      });

      return updated;
    });
  }

  // --------------------------------------------------------------- helpers --

  private async findPublic(slug: string) {
    const profile = await this.prisma.developerProfile.findFirst({
      where: { slug, isActive: true, user: { isActive: true } },
      select: publicSelect,
    });

    if (!profile) {
      throw new NotFoundException('Developer profile not found');
    }

    return profile;
  }

  private async replaceImage(
    tx: Tx,
    profileId: string,
    slot: ImageSlot,
    nextFileId: string | null,
  ) {
    const current = await tx.developerProfile.findUniqueOrThrow({
      where: { id: profileId },
      select:
        slot === 'logo'
          ? { logoFile: { select: { id: true, storageKey: true } } }
          : { coverFile: { select: { id: true, storageKey: true } } },
    });
    const previous =
      slot === 'logo'
        ? (current as { logoFile: { id: string; storageKey: string } | null })
            .logoFile
        : (current as { coverFile: { id: string; storageKey: string } | null })
            .coverFile;

    if (!previous && nextFileId === null) {
      return null;
    }

    await tx.developerProfile.update({
      where: { id: profileId },
      data:
        slot === 'logo'
          ? { logoFileId: nextFileId }
          : { coverFileId: nextFileId },
    });

    if (!previous) {
      return null;
    }

    await tx.storedFile.update({
      where: { id: previous.id },
      data: { deletedAt: new Date() },
    });

    return previous.storageKey;
  }

  private async openStored(fileId: string, category: FileCategory) {
    const file = await this.prisma.storedFile.findFirst({
      where: { id: fileId, deletedAt: null, category },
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

  private async presentOwnedShowcase(profileId: string) {
    const [properties, projects] = await Promise.all([
      this.prisma.developerShowcaseProperty.findMany({
        where: { developerProfileId: profileId },
        orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
        select: {
          propertyId: true,
          sortOrder: true,
          property: {
            select: {
              title: true,
              status: true,
              moderationStatus: true,
              deletedAt: true,
              sellerType: true,
              developerProfile: {
                select: {
                  isActive: true,
                  user: { select: { isActive: true } },
                },
              },
            },
          },
        },
      }),
      this.prisma.developerShowcaseProject.findMany({
        where: { developerProfileId: profileId },
        orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
        select: {
          projectId: true,
          sortOrder: true,
          project: {
            select: {
              name: true,
              status: true,
              moderationStatus: true,
              deletedAt: true,
              developerProfile: {
                select: {
                  isActive: true,
                  user: { select: { isActive: true } },
                },
              },
            },
          },
        },
      }),
    ]);

    return {
      limit: developerShowcaseLimit,
      properties: properties.map((row) => ({
        propertyId: row.propertyId,
        sortOrder: row.sortOrder,
        title: row.property.title,
        status: row.property.status,
        moderationStatus: row.property.moderationStatus,
        publiclyVisible: isPubliclyVisible({
          deletedAt: row.property.deletedAt,
          status: row.property.status,
          moderationStatus: row.property.moderationStatus,
          sellerType: row.property.sellerType,
          ownerUser: null,
          agentProfile: null,
          developerProfile: row.property.developerProfile,
        }),
      })),
      projects: projects.map((row) => ({
        projectId: row.projectId,
        sortOrder: row.sortOrder,
        name: row.project.name,
        status: row.project.status,
        moderationStatus: row.project.moderationStatus,
        publiclyVisible: isProjectPubliclyVisible(row.project),
      })),
    };
  }
}

function assertShowcaseIds(ids: string[]) {
  if (ids.length > developerShowcaseLimit) {
    throw new BadRequestException(
      `At most ${developerShowcaseLimit} showcase items`,
    );
  }

  if (new Set(ids).size !== ids.length) {
    throw new BadRequestException('Duplicate showcase item');
  }
}

function adminDeveloperWhere(
  query: ListAdminDevelopersQueryDto,
): Prisma.DeveloperProfileWhereInput {
  const search = query.search?.trim();
  const contains = search
    ? { contains: search, mode: 'insensitive' as const }
    : undefined;

  return {
    AND: [
      ...(query.profileType ? [{ profileType: query.profileType }] : []),
      ...(query.isActive ? [{ isActive: query.isActive === 'true' }] : []),
      ...(query.userActive
        ? [{ user: { isActive: query.userActive === 'true' } }]
        : []),
      ...(query.city
        ? [{ city: { equals: query.city, mode: 'insensitive' as const } }]
        : []),
      ...(contains
        ? [
            {
              OR: [
                { displayName: contains },
                { legalName: contains },
                { email: contains },
                { contractorLicenseNumber: contains },
                { user: { email: contains } },
                { user: { firstName: contains } },
                { user: { lastName: contains } },
              ],
            },
          ]
        : []),
    ],
  };
}

function presentSelf(row: {
  id: string;
  profileType: string;
  slug: string;
  displayName: string;
  legalName: string;
  phone: string;
  email: string;
  taxNumber: string;
  contractorLicenseNumber: string;
  city: string;
  district: string;
  address: string;
  description: string | null;
  showcaseDescription: string | null;
  showWhatsapp: boolean;
  logoFileId: string | null;
  coverFileId: string | null;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}) {
  const { logoFileId, coverFileId, ...rest } = row;

  return {
    ...rest,
    logoUrl: developerOwnedLogoUrl(logoFileId),
    coverUrl: developerOwnedLogoUrl(coverFileId),
    lockedFields: [
      'profileType',
      'slug',
      'legalName',
      'taxNumber',
      'contractorLicenseNumber',
      'city',
      'district',
    ],
  };
}
