import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import {
  ApplicationStatus,
  AuditAction,
  FileCategory,
  PropertySellerType,
  Role,
} from '../../generated/prisma/enums';
import { PrismaService } from '../../database/prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { isPubliclyVisible } from '../properties/property-visibility';
import { publicPropertyWhere } from '../properties/properties.service';
import { lockActiveAgent, lockAgentProfile } from './active-agent';
import {
  agentListWhere,
  applyListingBreakdown,
  emptyListingCounts,
  emptyListingDistribution,
  listingCountsFromGroups,
  portfoliosByProfile,
  presentCityDistribution,
  presentProfileAccounts,
} from './admin-agent-query';
import { blankToNull } from '../auth/normalize';
import { fileRules } from '../storage/file-policy';
import {
  adminAgentLogoUrl,
  agentOwnedLogoUrl,
  publicFileUrl,
} from '../storage/public-file-url';
import { StorageService } from '../storage/storage.service';
import {
  parseCreatedBound,
  registrationPoints,
} from '../users/admin-user-query';
import { AgentSummaryQueryDto } from './dto/agent-summary-query.dto';
import { ListAgentsQueryDto } from './dto/list-agents-query.dto';
import { ListPublicAgentsQueryDto } from './dto/list-public-agents-query.dto';
import { UpdateAgentProfileDto } from './dto/update-agent-profile.dto';
import {
  cardSummary,
  publicAgentFilterSql,
  publicAgentOrderSql,
  publicAgentPageLimit,
  showcaseLimit,
  type PublicAgentSort,
} from './public-agent-query';

const managementEventLimit = 10;
const logoMimeTypes = new Set(fileRules[FileCategory.AGENT_LOGO].mimeTypes);
const professionalPropertyWhere = {
  sellerType: PropertySellerType.AGENT,
  deletedAt: null,
} satisfies Prisma.PropertyWhereInput;

const publicAgentSelect = {
  id: true,
  slug: true,
  companyName: true,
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

const publicCardSelect = {
  id: true,
  slug: true,
  companyName: true,
  city: true,
  district: true,
  description: true,
  showcaseDescription: true,
  logoFileId: true,
  coverFileId: true,
} as const;

const selfAgentSelect = {
  id: true,
  slug: true,
  companyName: true,
  phone: true,
  email: true,
  taxNumber: true,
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
export class AgentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly audit: AuditService,
  ) {}

  async getPublicBySlug(slug: string) {
    const profile = await this.prisma.agentProfile.findFirst({
      where: { slug, isActive: true, user: { isActive: true } },
      select: publicAgentSelect,
    });

    if (!profile) {
      throw new NotFoundException('Agent profile not found');
    }

    const statistics = await this.publicStatistics(profile.id);

    return { ...presentAgent(profile), statistics };
  }

  async listPublic(query: ListPublicAgentsQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? publicAgentPageLimit;
    const location = await this.resolvePublicLocation(
      query.city,
      query.district,
    );

    if (location.empty) {
      return { items: [], page, limit, total: 0 };
    }

    const sort: PublicAgentSort = query.sort ?? 'newest';
    const filter = publicAgentFilterSql({
      search: query.search ?? null,
      city: location.city,
      district: location.district,
    });
    const publishedJoin =
      sort === 'listings'
        ? Prisma.sql`
            LEFT JOIN (
              SELECT "agentProfileId", COUNT(*)::int AS published
              FROM properties
              WHERE "sellerType" = 'AGENT'
                AND status = 'ACTIVE'
                AND "moderationStatus" = 'ALLOWED'
                AND "deletedAt" IS NULL
              GROUP BY "agentProfileId"
            ) pub ON pub."agentProfileId" = p.id
          `
        : Prisma.empty;
    const idRows = await this.prisma.$queryRaw<Array<{ id: string }>>`
      SELECT p.id
      FROM agent_profiles p
      JOIN users u ON u.id = p."userId"
      ${publishedJoin}
      WHERE ${filter}
      ORDER BY ${publicAgentOrderSql(sort)}
      OFFSET ${(page - 1) * limit}
      LIMIT ${limit}
    `;
    const countRows = await this.prisma.$queryRaw<Array<{ total: number }>>`
      SELECT COUNT(*)::int AS total
      FROM agent_profiles p
      JOIN users u ON u.id = p."userId"
      WHERE ${filter}
    `;
    const ids = idRows.map((row) => row.id);
    const rows =
      ids.length === 0
        ? []
        : await this.prisma.agentProfile.findMany({
            where: { id: { in: ids } },
            select: publicCardSelect,
          });
    const byId = new Map(rows.map((row) => [row.id, row]));

    return {
      items: ids.flatMap((id) => {
        const row = byId.get(id);

        return row ? [presentPublicCard(row)] : [];
      }),
      page,
      limit,
      total: Number(countRows[0]?.total ?? 0),
    };
  }

  async getMine(userId: string) {
    const profile = await this.prisma.agentProfile.findUnique({
      where: { userId },
      select: selfAgentSelect,
    });

    if (!profile) {
      throw new NotFoundException('Agent profile not found');
    }

    return withLogo(profile, agentOwnedLogoUrl);
  }

  async openOwnedLogo(userId: string, fileId: string) {
    const profile = await this.prisma.agentProfile.findUnique({
      where: { userId },
      select: {
        id: true,
        logoFileId: true,
        coverFileId: true,
        user: { select: { role: true, isActive: true } },
      },
    });

    if (!profile || profile.user.role !== Role.AGENT) {
      throw new ForbiddenException('Agent profile not found');
    }

    if (!profile.user.isActive) {
      throw new UnauthorizedException('Unauthorized');
    }

    const category =
      profile.logoFileId === fileId
        ? FileCategory.AGENT_LOGO
        : profile.coverFileId === fileId
          ? FileCategory.AGENT_COVER
          : null;

    if (!category) {
      throw new NotFoundException('File not found');
    }

    const file = await this.prisma.storedFile.findFirst({
      where: {
        id: fileId,
        deletedAt: null,
        category,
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

  async updateMine(userId: string, dto: UpdateAgentProfileDto) {
    const data = {
      ...(dto.companyName !== undefined
        ? { companyName: dto.companyName }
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
      await lockActiveAgent(tx, userId);

      return tx.agentProfile.update({
        where: { userId },
        data,
        select: selfAgentSelect,
      });
    });

    return withLogo(updated, agentOwnedLogoUrl);
  }

  async uploadLogo(
    userId: string,
    file: { buffer: Buffer; originalname?: string },
  ) {
    await this.prisma.$transaction((tx) => lockActiveAgent(tx, userId));
    const profile = await this.prisma.agentProfile.findUnique({
      where: { userId },
      select: { id: true, logoFileId: true },
    });

    if (!profile) {
      throw new NotFoundException('Agent profile not found');
    }

    const saved = await this.storage.save({
      category: FileCategory.AGENT_LOGO,
      ownerId: profile.id,
      originalName: file.originalname ?? 'logo',
      bytes: file.buffer,
    });

    try {
      const previousKey = await this.prisma.$transaction(async (tx) => {
        await lockActiveAgent(tx, userId);
        const current = await tx.agentProfile.findUnique({
          where: { id: profile.id },
          select: { logoFile: { select: { id: true, storageKey: true } } },
        });
        await tx.agentProfile.update({
          where: { id: profile.id },
          data: { logoFileId: saved.id },
        });

        if (!current?.logoFile) {
          return null;
        }

        await tx.storedFile.update({
          where: { id: current.logoFile.id },
          data: { deletedAt: new Date() },
        });

        return current.logoFile.storageKey;
      });

      if (previousKey) {
        await this.storage.discard(previousKey);
      }

      return { logoUrl: publicFileUrl(saved.id) };
    } catch (error) {
      await this.storage.discard(saved.storageKey);
      await this.prisma.storedFile
        .update({ where: { id: saved.id }, data: { deletedAt: new Date() } })
        .catch(() => undefined);
      throw error;
    }
  }

  async uploadCover(
    userId: string,
    file: { buffer: Buffer; originalname?: string },
  ) {
    await this.prisma.$transaction((tx) => lockActiveAgent(tx, userId));
    const profile = await this.prisma.agentProfile.findUnique({
      where: { userId },
      select: { id: true },
    });

    if (!profile) {
      throw new NotFoundException('Agent profile not found');
    }

    const saved = await this.storage.save({
      category: FileCategory.AGENT_COVER,
      ownerId: profile.id,
      originalName: file.originalname ?? 'cover',
      bytes: file.buffer,
    });

    try {
      const previousKey = await this.prisma.$transaction(async (tx) => {
        await lockActiveAgent(tx, userId);
        const current = await tx.agentProfile.findUnique({
          where: { id: profile.id },
          select: { coverFile: { select: { id: true, storageKey: true } } },
        });
        await tx.agentProfile.update({
          where: { id: profile.id },
          data: { coverFileId: saved.id },
        });

        if (!current?.coverFile) {
          return null;
        }

        await tx.storedFile.update({
          where: { id: current.coverFile.id },
          data: { deletedAt: new Date() },
        });

        return current.coverFile.storageKey;
      });

      if (previousKey) {
        await this.storage.discard(previousKey);
      }

      return { coverUrl: publicFileUrl(saved.id) };
    } catch (error) {
      await this.storage.discard(saved.storageKey);
      await this.prisma.storedFile
        .update({ where: { id: saved.id }, data: { deletedAt: new Date() } })
        .catch(() => undefined);
      throw error;
    }
  }

  async removeCover(userId: string) {
    const previousKey = await this.prisma.$transaction(async (tx) => {
      await lockActiveAgent(tx, userId);
      const current = await tx.agentProfile.findUnique({
        where: { userId },
        select: { coverFile: { select: { id: true, storageKey: true } } },
      });

      if (!current?.coverFile) {
        return null;
      }

      await tx.agentProfile.update({
        where: { userId },
        data: { coverFileId: null },
      });
      await tx.storedFile.update({
        where: { id: current.coverFile.id },
        data: { deletedAt: new Date() },
      });

      return current.coverFile.storageKey;
    });

    if (previousKey) {
      await this.storage.discard(previousKey);
    }

    return { coverUrl: null };
  }

  async getOwnedShowcase(userId: string) {
    const profile = await this.prisma.agentProfile.findUnique({
      where: { userId },
      select: {
        id: true,
        user: { select: { role: true, isActive: true } },
      },
    });

    if (!profile || profile.user.role !== Role.AGENT) {
      throw new ForbiddenException('Agent profile not found');
    }

    if (!profile.user.isActive) {
      throw new UnauthorizedException('Unauthorized');
    }

    return this.presentOwnedShowcase(profile.id);
  }

  async replaceShowcase(userId: string, propertyIds: string[]) {
    if (propertyIds.length > showcaseLimit) {
      throw new BadRequestException('At most 4 showcase properties');
    }

    if (new Set(propertyIds).size !== propertyIds.length) {
      throw new BadRequestException('Duplicate showcase property');
    }

    const profileId = await this.prisma.$transaction(async (tx) => {
      const lockedId = await lockActiveAgent(tx, userId);
      const visible = propertyIds.length
        ? await tx.property.findMany({
            where: {
              id: { in: propertyIds },
              ...publicPropertyWhere,
              agentProfileId: lockedId,
              sellerType: PropertySellerType.AGENT,
            },
            select: { id: true },
          })
        : [];

      if (visible.length !== propertyIds.length) {
        throw new NotFoundException('Property not found');
      }

      await tx.agentShowcaseProperty.deleteMany({
        where: { agentProfileId: lockedId },
      });

      if (propertyIds.length > 0) {
        await tx.agentShowcaseProperty.createMany({
          data: propertyIds.map((propertyId, index) => ({
            agentProfileId: lockedId,
            propertyId,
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
      const lockedId = await lockActiveAgent(tx, userId);
      const current = await tx.agentShowcaseProperty.findUnique({
        where: {
          agentProfileId_propertyId: {
            agentProfileId: lockedId,
            propertyId,
          },
        },
        select: { id: true },
      });

      if (!current) {
        throw new NotFoundException('Property not found');
      }

      await tx.agentShowcaseProperty.delete({ where: { id: current.id } });
      const remaining = await tx.agentShowcaseProperty.findMany({
        where: { agentProfileId: lockedId },
        orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
        select: { id: true },
      });

      for (const [index, row] of remaining.entries()) {
        await tx.agentShowcaseProperty.update({
          where: { id: row.id },
          data: { sortOrder: index + 1 },
        });
      }

      return lockedId;
    });

    return this.presentOwnedShowcase(profileId);
  }

  async getPublicShowcaseIds(slug: string) {
    const profile = await this.prisma.agentProfile.findFirst({
      where: { slug, isActive: true, user: { isActive: true } },
      select: { id: true },
    });

    if (!profile) {
      throw new NotFoundException('Agent profile not found');
    }

    const rows = await this.prisma.agentShowcaseProperty.findMany({
      where: { agentProfileId: profile.id },
      orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
      select: { propertyId: true },
    });

    return rows.map((row) => row.propertyId);
  }

  async listForAdmin(query: ListAgentsQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const where = agentListWhere(query);
    const [rows, total] = await Promise.all([
      this.prisma.agentProfile.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
        select: {
          id: true,
          slug: true,
          companyName: true,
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
        },
      }),
      this.prisma.agentProfile.count({ where }),
    ]);
    const portfolios = await this.portfoliosFor(rows.map((row) => row.id));

    return {
      items: rows.map((row) => {
        const { logoFileId, ...item } = row;

        return {
          ...item,
          logo: adminLogo(row.id, logoFileId),
          listingSummary: portfolios.get(row.id) ?? emptyListingCounts(),
        };
      }),
      page,
      limit,
      total,
    };
  }

  async summary(query: AgentSummaryQueryDto) {
    const [matrix, listingSummary, cities, created] = await Promise.all([
      this.profileMatrix(),
      this.professionalPortfolio(),
      this.cityDistribution(),
      this.createdSeries(query),
    ]);

    return {
      ...presentProfileAccounts(matrix),
      listingSummary,
      cities,
      created,
    };
  }

  async getForAdmin(id: string) {
    const profile = await this.prisma.agentProfile.findUnique({
      where: { id },
      select: {
        ...selfAgentSelect,
        userId: true,
        user: { select: adminUserSelect },
      },
    });

    if (!profile) {
      throw new NotFoundException('Agent profile not found');
    }

    const [listingSummary, approvedTotal, managementEvents] = await Promise.all(
      [
        this.portfolioFor(profile.id),
        this.prisma.agentApplication.count({
          where: {
            userId: profile.userId,
            status: ApplicationStatus.APPROVED,
          },
        }),
        this.audit.list({
          entityType: 'AGENT_PROFILE',
          entityId: id,
          page: 1,
          limit: managementEventLimit,
        }),
      ],
    );
    const presented = withLogo(profile);

    return {
      ...presented,
      logo: adminLogo(profile.id, profile.logoFileId),
      listingSummary,
      approvedApplications: {
        userId: profile.userId,
        status: ApplicationStatus.APPROVED,
        total: approvedTotal,
        listPath: `/api/v1/admin/agent-applications?userId=${profile.userId}&status=APPROVED`,
      },
      propertiesPath: `/api/v1/admin/properties?agentUserId=${profile.userId}`,
      managementEvents,
    };
  }

  async openAdminLogo(profileId: string, fileId: string) {
    const profile = await this.prisma.agentProfile.findUnique({
      where: { id: profileId },
      select: { logoFileId: true },
    });

    if (!profile) {
      throw new NotFoundException('Agent profile not found');
    }

    if (profile.logoFileId !== fileId) {
      throw new NotFoundException('File not found');
    }

    const file = await this.prisma.storedFile.findFirst({
      where: {
        id: fileId,
        deletedAt: null,
        category: FileCategory.AGENT_LOGO,
      },
      select: { storageKey: true, mimeType: true, originalName: true },
    });

    if (!file || !logoMimeTypes.has(file.mimeType)) {
      throw new NotFoundException('File not found');
    }

    return {
      stream: await this.storage.open(file.storageKey),
      mimeType: file.mimeType,
      originalName: file.originalName,
    };
  }

  async setActive(
    id: string,
    isActive: boolean,
    reason: string,
    actorUserId: string,
  ) {
    const trimmedReason = reason.trim();

    return this.prisma.$transaction(async (tx) => {
      const current = await lockAgentProfile(tx, id);

      if (!current) {
        throw new NotFoundException('Agent profile not found');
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

      const updated = await tx.agentProfile.update({
        where: { id },
        data: { isActive },
        select: { id: true, isActive: true },
      });
      await this.audit.record(tx, {
        actorUserId,
        action: isActive
          ? AuditAction.AGENT_PROFILE_ACTIVATED
          : AuditAction.AGENT_PROFILE_DEACTIVATED,
        entityType: 'AGENT_PROFILE',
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

  private async portfoliosFor(ids: string[]) {
    if (ids.length === 0) {
      return new Map<string, ReturnType<typeof emptyListingCounts>>();
    }

    const [statusRows, publicRows] = await Promise.all([
      this.prisma.property.groupBy({
        by: ['agentProfileId', 'status'],
        where: { ...professionalPropertyWhere, agentProfileId: { in: ids } },
        _count: { _all: true },
      }),
      this.prisma.property.groupBy({
        by: ['agentProfileId'],
        where: {
          ...publicPropertyWhere,
          ...professionalPropertyWhere,
          agentProfileId: { in: ids },
        },
        _count: { _all: true },
      }),
    ]);

    return portfoliosByProfile(
      statusRows.map((row) => ({
        agentProfileId: row.agentProfileId,
        status: row.status,
        count: row._count._all,
      })),
      publicRows.map((row) => ({
        agentProfileId: row.agentProfileId,
        count: row._count._all,
      })),
    );
  }

  private async portfolioFor(profileId: string) {
    const where = {
      ...professionalPropertyWhere,
      agentProfileId: profileId,
    };
    const [statusRows, publiclyVisible, listingTypes, propertyTypes] =
      await Promise.all([
        this.prisma.property.groupBy({
          by: ['status'],
          where,
          _count: { _all: true },
        }),
        this.prisma.property.count({
          where: {
            ...publicPropertyWhere,
            ...professionalPropertyWhere,
            agentProfileId: profileId,
          },
        }),
        this.prisma.property.groupBy({
          by: ['listingType'],
          where,
          _count: { _all: true },
        }),
        this.prisma.property.groupBy({
          by: ['propertyType'],
          where,
          _count: { _all: true },
        }),
      ]);
    const counts = listingCountsFromGroups(
      statusRows.map((row) => ({
        status: row.status,
        count: row._count._all,
      })),
      publiclyVisible,
    );
    const summary = {
      ...emptyListingDistribution(),
      ...counts,
      listingTypes: emptyListingDistribution().listingTypes,
      propertyTypes: emptyListingDistribution().propertyTypes,
    };

    return applyListingBreakdown(
      summary,
      listingTypes.flatMap((row) =>
        row.listingType
          ? [{ listingType: row.listingType, count: row._count._all }]
          : [],
      ),
      propertyTypes.flatMap((row) =>
        row.propertyType
          ? [{ propertyType: row.propertyType, count: row._count._all }]
          : [],
      ),
    );
  }

  private async professionalPortfolio() {
    const [statusRows, publiclyVisible] = await Promise.all([
      this.prisma.property.groupBy({
        by: ['status'],
        where: professionalPropertyWhere,
        _count: { _all: true },
      }),
      this.prisma.property.count({
        where: { ...publicPropertyWhere, ...professionalPropertyWhere },
      }),
    ]);

    return listingCountsFromGroups(
      statusRows.map((row) => ({
        status: row.status,
        count: row._count._all,
      })),
      publiclyVisible,
    );
  }

  private async profileMatrix() {
    const rows = await this.prisma.$queryRaw<
      Array<{ profileActive: unknown; userActive: unknown; count: unknown }>
    >`
      SELECT p."isActive"::text AS "profileActive",
             u."isActive"::text AS "userActive",
             COUNT(*)::int AS count
      FROM agent_profiles p
      JOIN users u ON u.id = p."userId"
      GROUP BY 1, 2
    `;

    return rows.map((row) => ({
      profileActive: flag(row.profileActive),
      userActive: flag(row.userActive),
      count: Number(row.count),
    }));
  }

  private async cityDistribution() {
    const rows = await this.prisma.agentProfile.groupBy({
      by: ['city'],
      _count: { _all: true },
    });

    return presentCityDistribution(
      rows.map((row) => ({ city: row.city, count: row._count._all })),
    );
  }

  private async createdSeries(query: AgentSummaryQueryDto) {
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

    const rows = await this.prisma.$queryRaw<
      Array<{ bucket: string; count: number }>
    >`
      SELECT to_char(
               date_trunc(${query.bucket}::text, "createdAt"),
               'YYYY-MM-DD"T"HH24:MI:SS"Z"'
             ) AS bucket,
             COUNT(*)::int AS count
      FROM agent_profiles
      WHERE "createdAt" >= ${from} AND "createdAt" <= ${to}
      GROUP BY 1
      ORDER BY 1
    `;
    const points = registrationPoints(from, to, query.bucket, rows);

    if (!points) {
      throw new BadRequestException(
        query.bucket === 'day'
          ? 'Day range cannot exceed 366 days'
          : 'Month range cannot exceed 36 months',
      );
    }

    return {
      from: from.toISOString(),
      to: to.toISOString(),
      bucket: query.bucket,
      total: points.reduce((sum, point) => sum + point.count, 0),
      points,
    };
  }

  private async publicStatistics(profileId: string) {
    const rows = await this.prisma.$queryRaw<
      Array<{ published: number; sold: number; rented: number }>
    >`
      SELECT
        COUNT(*) FILTER (
          WHERE status = 'ACTIVE'
            AND "moderationStatus" = 'ALLOWED'
            AND "deletedAt" IS NULL
        )::int AS published,
        COUNT(*) FILTER (
          WHERE status = 'SOLD'
            AND "moderationStatus" = 'ALLOWED'
            AND "deletedAt" IS NULL
        )::int AS sold,
        COUNT(*) FILTER (
          WHERE status = 'RENTED'
            AND "moderationStatus" = 'ALLOWED'
            AND "deletedAt" IS NULL
        )::int AS rented
      FROM properties
      WHERE "agentProfileId" = ${profileId}::uuid
        AND "sellerType" = 'AGENT'
    `;
    const row = rows[0] ?? { published: 0, sold: 0, rented: 0 };
    const published = Number(row.published);
    const sold = Number(row.sold);
    const rented = Number(row.rented);

    return {
      published,
      sold,
      rented,
      portfolio: published + sold + rented,
    };
  }

  private async resolvePublicLocation(city?: string, district?: string) {
    if (district && !city) {
      throw new BadRequestException('City is required when district is set');
    }

    if (!city) {
      return { empty: false, city: null, district: null };
    }

    const cityRow = await this.prisma.city.findFirst({
      where: { name: { equals: city, mode: 'insensitive' } },
      select: { id: true },
    });

    if (!cityRow) {
      return { empty: true, city: null, district: null };
    }

    if (!district) {
      return { empty: false, city, district: null };
    }

    const districtRow = await this.prisma.district.findFirst({
      where: {
        cityId: cityRow.id,
        name: { equals: district, mode: 'insensitive' },
      },
      select: { id: true },
    });

    if (!districtRow) {
      return { empty: true, city: null, district: null };
    }

    return { empty: false, city, district };
  }

  private async presentOwnedShowcase(profileId: string) {
    const rows = await this.prisma.agentShowcaseProperty.findMany({
      where: { agentProfileId: profileId },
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
            agentProfile: {
              select: {
                isActive: true,
                user: { select: { isActive: true } },
              },
            },
          },
        },
      },
    });

    return {
      items: rows.map((row) => ({
        propertyId: row.propertyId,
        sortOrder: row.sortOrder,
        publiclyVisible: isPublicShowcaseProperty(row.property),
        title: row.property.title,
        status: row.property.status,
        moderationStatus: row.property.moderationStatus,
      })),
    };
  }
}

function adminLogo(profileId: string, fileId: string | null) {
  const url = adminAgentLogoUrl(profileId, fileId);

  return url && fileId ? { fileId, url } : null;
}

function flag(value: unknown) {
  if (value === true || value === 't' || value === 'true' || value === 1) {
    return true;
  }

  if (value === false || value === 'f' || value === 'false' || value === 0) {
    return false;
  }

  return false;
}

function withLogo<T extends { logoFileId: string | null }>(
  row: T,
  toUrl: (fileId: string | null) => string | null = publicFileUrl,
) {
  const { logoFileId, ...rest } = row;
  const coverFileId =
    'coverFileId' in rest
      ? (rest as { coverFileId: string | null }).coverFileId
      : undefined;

  if ('coverFileId' in rest) {
    delete (rest as { coverFileId?: string | null }).coverFileId;
  }

  return {
    ...rest,
    logoUrl: toUrl(logoFileId),
    ...(coverFileId !== undefined ? { coverUrl: toUrl(coverFileId) } : {}),
  };
}

function presentAgent(row: {
  id: string;
  slug: string;
  companyName: string;
  phone: string;
  email: string;
  city: string;
  district: string;
  address: string;
  description: string | null;
  showcaseDescription: string | null;
  showWhatsapp: boolean;
  logoFileId: string | null;
  coverFileId: string | null;
  createdAt: Date;
}) {
  return {
    id: row.id,
    slug: row.slug,
    companyName: row.companyName,
    logoUrl: publicFileUrl(row.logoFileId),
    coverUrl: publicFileUrl(row.coverFileId),
    showcaseDescription: row.showcaseDescription,
    description: row.description,
    city: row.city,
    district: row.district,
    address: row.address,
    phone: row.phone,
    email: row.email,
    showWhatsapp: row.showWhatsapp,
    createdAt: row.createdAt,
  };
}

function presentPublicCard(row: {
  id: string;
  slug: string;
  companyName: string;
  city: string;
  district: string;
  description: string | null;
  showcaseDescription: string | null;
  logoFileId: string | null;
  coverFileId: string | null;
}) {
  return {
    id: row.id,
    slug: row.slug,
    companyName: row.companyName,
    logoUrl: publicFileUrl(row.logoFileId),
    coverUrl: publicFileUrl(row.coverFileId),
    city: row.city,
    district: row.district,
    summary: cardSummary(row.showcaseDescription, row.description),
  };
}

function isPublicShowcaseProperty(row: {
  status: string;
  moderationStatus: string;
  deletedAt: Date | null;
  sellerType: string;
  agentProfile: {
    isActive: boolean;
    user: { isActive: boolean } | null;
  } | null;
}) {
  return isPubliclyVisible({
    deletedAt: row.deletedAt,
    status: row.status,
    moderationStatus: row.moderationStatus,
    sellerType: row.sellerType,
    ownerUser: null,
    agentProfile: row.agentProfile,
  });
}
