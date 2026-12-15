import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import { PrismaClient } from '../../generated/prisma/client';
import { AuditAction } from '../../generated/prisma/enums';
import { PrismaService } from '../../database/prisma/prisma.service';
import {
  parseCreatedBound,
  registrationPoints,
} from '../users/admin-user-query';
import {
  auditChanges,
  auditReason,
  buildAuditWhere,
  metadataText,
  metadataUuid,
  moduleOf,
  nameSearchPairs,
  sanitizeMetadata,
  type AuditListFilters,
  type AuditModule,
  type AuditSearchScope,
} from './audit-query';
import { AuditSummaryQueryDto } from './dto/audit-summary-query.dto';
import { ListAuditLogsQueryDto } from './dto/list-audit-logs-query.dto';

type Tx = Parameters<Parameters<PrismaClient['$transaction']>[0]>[0];

const blockedMetadata = [
  'password',
  'passwordhash',
  'refreshtoken',
  'token',
  'secret',
  'storagekey',
  'taxnumber',
  'path',
];

const searchCap = 50;

const auditSelect = {
  id: true,
  actorUserId: true,
  action: true,
  entityType: true,
  entityId: true,
  metadata: true,
  createdAt: true,
} satisfies Prisma.AuditLogSelect;

type AuditRow = Prisma.AuditLogGetPayload<{ select: typeof auditSelect }>;

@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  record(
    tx: Tx,
    input: {
      actorUserId: string;
      action: AuditAction;
      entityType: string;
      entityId: string;
      metadata?: Prisma.InputJsonObject;
    },
  ) {
    return tx.auditLog.create({
      data: {
        actorUserId: input.actorUserId,
        action: input.action,
        entityType: input.entityType,
        entityId: input.entityId,
        metadata: safeMetadata(input.metadata),
      },
    });
  }

  async list(query: ListAuditLogsQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const where = await this.where(query);
    const [rows, total] = await Promise.all([
      this.prisma.auditLog.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
        select: auditSelect,
      }),
      this.prisma.auditLog.count({ where }),
    ]);

    return {
      items: await this.presentMany(rows),
      page,
      limit,
      total,
    };
  }

  async get(id: string) {
    const row = await this.prisma.auditLog.findUnique({
      where: { id },
      select: auditSelect,
    });

    if (!row) {
      throw new NotFoundException('Audit log not found');
    }

    const [item] = await this.presentMany([row]);

    return item;
  }

  async summary(query: AuditSummaryQueryDto) {
    const now = new Date();
    const todayStart = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
    );
    const weekStart = new Date(todayStart);
    weekStart.setUTCDate(weekStart.getUTCDate() - 6);

    const [total, today, last7Days, entityGroups, actionGroups, actorGroups] =
      await Promise.all([
        this.prisma.auditLog.count(),
        this.prisma.auditLog.count({
          where: { createdAt: { gte: todayStart, lte: now } },
        }),
        this.prisma.auditLog.count({
          where: { createdAt: { gte: weekStart, lte: now } },
        }),
        this.prisma.auditLog.groupBy({
          by: ['entityType'],
          _count: { _all: true },
        }),
        this.prisma.auditLog.groupBy({
          by: ['action'],
          _count: { _all: true },
        }),
        this.prisma.auditLog.groupBy({
          by: ['actorUserId'],
          _count: { _all: true },
          orderBy: { _count: { actorUserId: 'desc' } },
          take: 10,
        }),
      ]);

    const modules: Record<AuditModule | 'other', number> = {
      USER: 0,
      AGENT: 0,
      PROPERTY: 0,
      other: 0,
    };

    for (const group of entityGroups) {
      modules[moduleOf(group.entityType)] += group._count._all;
    }

    const actors = await this.prisma.user.findMany({
      where: { id: { in: actorGroups.map((group) => group.actorUserId) } },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        role: true,
        isActive: true,
      },
    });
    const actorById = new Map(actors.map((actor) => [actor.id, actor]));
    const shown = actorGroups.reduce(
      (sum, group) => sum + group._count._all,
      0,
    );

    return {
      total,
      today,
      last7Days,
      modules,
      actions: actionGroups
        .map((group) => ({
          action: group.action,
          count: group._count._all,
        }))
        .sort(
          (left, right) =>
            right.count - left.count || left.action.localeCompare(right.action),
        ),
      actors: {
        items: actorGroups.map((group) => {
          const actor = actorById.get(group.actorUserId);

          return {
            actorUserId: group.actorUserId,
            firstName: actor?.firstName ?? null,
            lastName: actor?.lastName ?? null,
            role: actor?.role ?? null,
            isActive: actor?.isActive ?? null,
            found: Boolean(actor),
            count: group._count._all,
          };
        }),
        otherCount: total - shown,
      },
      created: await this.createdSeries(query),
    };
  }

  private async where(query: ListAuditLogsQueryDto) {
    const filters: AuditListFilters = query;
    const scope = await this.searchScope(filters);
    return buildAuditWhere(filters, scope);
  }

  private async searchScope(
    query: AuditListFilters,
  ): Promise<AuditSearchScope> {
    const empty: AuditSearchScope = {
      userIds: [],
      profileIds: [],
      applicationIds: [],
      propertyIds: [],
      imageIds: [],
      documentIds: [],
      relatedDocumentIds: [],
    };
    const term = query.search?.trim();
    const relatedDocumentIds = await this.relatedDocumentIds(query);

    if (!term) {
      return { ...empty, relatedDocumentIds };
    }

    const pairs = nameSearchPairs(term);
    const [users, profiles, applications, properties] = await Promise.all([
      this.prisma.user.findMany({
        where: {
          OR: [
            { firstName: { contains: term, mode: 'insensitive' } },
            { lastName: { contains: term, mode: 'insensitive' } },
            ...pairs.map((pair) => ({
              AND: [
                {
                  firstName: {
                    contains: pair.firstName,
                    mode: 'insensitive' as const,
                  },
                },
                {
                  lastName: {
                    contains: pair.lastName,
                    mode: 'insensitive' as const,
                  },
                },
              ],
            })),
          ],
        },
        select: { id: true },
        take: searchCap,
      }),
      this.prisma.agentProfile.findMany({
        where: { companyName: { contains: term, mode: 'insensitive' } },
        select: { id: true },
        take: searchCap,
      }),
      this.prisma.agentApplication.findMany({
        where: { companyName: { contains: term, mode: 'insensitive' } },
        select: { id: true },
        take: searchCap,
      }),
      this.prisma.property.findMany({
        where: { title: { contains: term, mode: 'insensitive' } },
        select: { id: true },
        take: searchCap,
      }),
    ]);
    const propertyIds = properties.map((row) => row.id);
    const applicationIds = applications.map((row) => row.id);
    const [images, documents] = await Promise.all([
      propertyIds.length === 0
        ? Promise.resolve([])
        : this.prisma.propertyImage.findMany({
            where: { propertyId: { in: propertyIds } },
            select: { id: true },
            take: searchCap,
          }),
      applicationIds.length === 0
        ? Promise.resolve([])
        : this.prisma.agentApplicationDocument.findMany({
            where: { applicationId: { in: applicationIds } },
            select: { id: true },
            take: searchCap,
          }),
    ]);

    return {
      userIds: users.map((row) => row.id),
      profileIds: profiles.map((row) => row.id),
      applicationIds,
      propertyIds,
      imageIds: images.map((row) => row.id),
      documentIds: documents.map((row) => row.id),
      relatedDocumentIds,
    };
  }

  private async relatedDocumentIds(query: AuditListFilters) {
    if (
      !query.includeRelated ||
      query.entityType !== 'AGENT_APPLICATION' ||
      !query.entityId
    ) {
      return [];
    }

    const documents = await this.prisma.agentApplicationDocument.findMany({
      where: { applicationId: query.entityId },
      select: { id: true },
    });

    return documents.map((document) => document.id);
  }

  private async presentMany(rows: AuditRow[]) {
    if (rows.length === 0) {
      return [];
    }

    const actorIds = unique(rows.map((row) => row.actorUserId));
    const ids = collectIds(rows);
    const [
      actors,
      users,
      profiles,
      applications,
      properties,
      images,
      documents,
    ] = await Promise.all([
      this.prisma.user.findMany({
        where: { id: { in: actorIds } },
        select: {
          id: true,
          firstName: true,
          lastName: true,
          role: true,
          isActive: true,
        },
      }),
      this.prisma.user.findMany({
        where: { id: { in: ids.users } },
        select: { id: true, firstName: true, lastName: true },
      }),
      this.prisma.agentProfile.findMany({
        where: { id: { in: ids.profiles } },
        select: { id: true, companyName: true },
      }),
      this.prisma.agentApplication.findMany({
        where: { id: { in: ids.applications } },
        select: {
          id: true,
          companyName: true,
          authorizedFirstName: true,
          authorizedLastName: true,
        },
      }),
      this.prisma.property.findMany({
        where: { id: { in: ids.properties } },
        select: { id: true, title: true, deletedAt: true },
      }),
      this.prisma.propertyImage.findMany({
        where: { id: { in: ids.images } },
        select: { id: true, propertyId: true, deletedAt: true },
      }),
      this.prisma.agentApplicationDocument.findMany({
        where: { id: { in: ids.documents } },
        select: {
          id: true,
          applicationId: true,
          documentType: true,
          application: {
            select: {
              id: true,
              companyName: true,
              authorizedFirstName: true,
              authorizedLastName: true,
            },
          },
        },
      }),
    ]);
    const [developerProfiles, projects] = await Promise.all([
      ids.developerProfiles.length === 0
        ? Promise.resolve([])
        : this.prisma.developerProfile.findMany({
            where: { id: { in: ids.developerProfiles } },
            select: { id: true, displayName: true },
          }),
      ids.projects.length === 0
        ? Promise.resolve([])
        : this.prisma.project.findMany({
            where: { id: { in: ids.projects } },
            select: { id: true, name: true, deletedAt: true },
          }),
    ]);
    const linkedPropertyIds = unique([
      ...images.map((image) => image.propertyId),
      ...rows.flatMap((row) => {
        const propertyId = metadataUuid(
          sanitizeMetadata(row.metadata),
          'propertyId',
        );

        return propertyId ? [propertyId] : [];
      }),
    ]).filter((id) => !properties.some((property) => property.id === id));
    const linkedProperties =
      linkedPropertyIds.length === 0
        ? []
        : await this.prisma.property.findMany({
            where: { id: { in: linkedPropertyIds } },
            select: { id: true, title: true, deletedAt: true },
          });
    const actorById = new Map(actors.map((actor) => [actor.id, actor]));
    const userById = new Map(users.map((user) => [user.id, user]));
    const profileById = new Map(
      profiles.map((profile) => [profile.id, profile]),
    );
    const applicationById = new Map(
      applications.map((application) => [
        application.id,
        { id: application.id, companyName: applicationLabel(application) },
      ]),
    );
    const developerById = new Map(
      developerProfiles.map((profile) => [profile.id, profile]),
    );
    const projectById = new Map(
      projects.map((project) => [project.id, project]),
    );
    const propertyById = new Map(
      [...properties, ...linkedProperties].map((property) => [
        property.id,
        { ...property, title: property.title ?? '' },
      ]),
    );
    const imageById = new Map(images.map((image) => [image.id, image]));
    const documentById = new Map(
      documents.map((document) => [
        document.id,
        {
          ...document,
          application: {
            id: document.application.id,
            companyName: applicationLabel(document.application),
          },
        },
      ]),
    );

    return rows.map((row) => {
      const metadata = sanitizeMetadata(row.metadata);
      const actor = actorById.get(row.actorUserId);
      const target = this.target(row, metadata, {
        userById,
        profileById,
        applicationById,
        propertyById,
        imageById,
        documentById,
        developerById,
        projectById,
      });

      return {
        id: row.id,
        actorUserId: row.actorUserId,
        action: row.action,
        entityType: row.entityType,
        entityId: row.entityId,
        metadata,
        createdAt: row.createdAt,
        module: moduleOf(row.entityType),
        actor: {
          id: row.actorUserId,
          firstName: actor?.firstName ?? null,
          lastName: actor?.lastName ?? null,
          role: actor?.role ?? null,
          isActive: actor?.isActive ?? null,
          found: Boolean(actor),
        },
        target,
        reason: auditReason(metadata),
        changes: auditChanges(metadata),
        related: {
          propertyId: target.property?.id ?? null,
          applicationId: target.application?.id ?? null,
        },
      };
    });
  }

  private target(
    row: AuditRow,
    metadata: Record<string, unknown> | null,
    maps: {
      userById: Map<
        string,
        { id: string; firstName: string | null; lastName: string | null }
      >;
      profileById: Map<string, { id: string; companyName: string }>;
      applicationById: Map<string, { id: string; companyName: string }>;
      propertyById: Map<
        string,
        { id: string; title: string; deletedAt: Date | null }
      >;
      imageById: Map<
        string,
        { id: string; propertyId: string; deletedAt: Date | null }
      >;
      documentById: Map<
        string,
        {
          id: string;
          applicationId: string;
          documentType: string;
          application: { id: string; companyName: string };
        }
      >;
      developerById: Map<string, { id: string; displayName: string }>;
      projectById: Map<
        string,
        { id: string; name: string | null; deletedAt: Date | null }
      >;
    },
  ) {
    if (row.entityType === 'USER') {
      const user = maps.userById.get(row.entityId);

      return emptyTarget({
        found: Boolean(user),
        label: user ? fullName(user.firstName, user.lastName) : null,
      });
    }

    if (row.entityType === 'AGENT_PROFILE') {
      const profile = maps.profileById.get(row.entityId);

      return emptyTarget({
        found: Boolean(profile),
        label: profile?.companyName ?? null,
      });
    }

    if (row.entityType === 'AGENT_APPLICATION') {
      const application = maps.applicationById.get(row.entityId);

      return emptyTarget({
        found: Boolean(application),
        label: application?.companyName ?? null,
        application: application
          ? {
              id: application.id,
              companyName: application.companyName,
              found: true,
            }
          : null,
      });
    }

    if (row.entityType === 'AGENT_APPLICATION_DOCUMENT') {
      const document = maps.documentById.get(row.entityId);
      const storedType = metadataText(metadata, 'documentType');

      return emptyTarget({
        found: Boolean(document),
        label: document?.application.companyName ?? null,
        documentType: storedType ?? document?.documentType ?? null,
        application: document
          ? {
              id: document.application.id,
              companyName: document.application.companyName,
              found: true,
            }
          : null,
      });
    }

    if (row.entityType === 'PROPERTY') {
      const property = maps.propertyById.get(row.entityId);

      return emptyTarget({
        found: Boolean(property),
        deleted: Boolean(property?.deletedAt),
        label: property?.title ?? null,
        property: propertyRef(property),
      });
    }

    if (row.entityType === 'DEVELOPER_PROFILE') {
      const profile = maps.developerById.get(row.entityId);

      return emptyTarget({
        found: Boolean(profile),
        label: profile?.displayName ?? null,
      });
    }

    if (row.entityType === 'PROJECT') {
      const project = maps.projectById.get(row.entityId);

      return emptyTarget({
        found: Boolean(project),
        deleted: Boolean(project?.deletedAt),
        label: project?.name ?? null,
      });
    }

    if (row.entityType === 'PROPERTY_IMAGE') {
      const image = maps.imageById.get(row.entityId);
      const propertyId =
        metadataUuid(metadata, 'propertyId') ?? image?.propertyId ?? null;
      const property = propertyId
        ? maps.propertyById.get(propertyId)
        : undefined;

      return emptyTarget({
        found: Boolean(image),
        deleted: Boolean(image?.deletedAt),
        label: property?.title ?? null,
        property: propertyId
          ? (propertyRef(property) ?? {
              id: propertyId,
              title: null,
              found: false,
              deleted: false,
            })
          : null,
      });
    }

    return emptyTarget({ found: false });
  }

  private async createdSeries(query: AuditSummaryQueryDto) {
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
      FROM audit_logs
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
}

function safeMetadata(metadata: Prisma.InputJsonObject | undefined) {
  if (!metadata) {
    return undefined;
  }

  const copy: Record<string, Prisma.InputJsonValue> = {};

  for (const [key, value] of Object.entries(metadata)) {
    if (
      blockedMetadata.some((blocked) => key.toLowerCase().includes(blocked))
    ) {
      continue;
    }

    copy[key] = value as Prisma.InputJsonValue;
  }

  return copy;
}

function collectIds(rows: AuditRow[]) {
  const users: string[] = [];
  const profiles: string[] = [];
  const applications: string[] = [];
  const properties: string[] = [];
  const images: string[] = [];
  const documents: string[] = [];
  const developerProfiles: string[] = [];
  const projects: string[] = [];

  for (const row of rows) {
    if (row.entityType === 'USER') {
      users.push(row.entityId);
    } else if (row.entityType === 'AGENT_PROFILE') {
      profiles.push(row.entityId);
    } else if (row.entityType === 'AGENT_APPLICATION') {
      applications.push(row.entityId);
    } else if (row.entityType === 'PROPERTY') {
      properties.push(row.entityId);
    } else if (row.entityType === 'PROPERTY_IMAGE') {
      images.push(row.entityId);
    } else if (row.entityType === 'AGENT_APPLICATION_DOCUMENT') {
      documents.push(row.entityId);
    } else if (row.entityType === 'DEVELOPER_PROFILE') {
      developerProfiles.push(row.entityId);
    } else if (row.entityType === 'PROJECT') {
      projects.push(row.entityId);
    }
  }

  return {
    users: unique(users),
    profiles: unique(profiles),
    applications: unique(applications),
    properties: unique(properties),
    images: unique(images),
    documents: unique(documents),
    developerProfiles: unique(developerProfiles),
    projects: unique(projects),
  };
}

// CONTRACTOR applications have no company name; the contractor's own name is
// the label.
function applicationLabel(application: {
  companyName: string | null;
  authorizedFirstName: string;
  authorizedLastName: string;
}) {
  return (
    application.companyName ??
    `${application.authorizedFirstName} ${application.authorizedLastName}`.trim()
  );
}

function propertyRef(
  property: { id: string; title: string; deletedAt: Date | null } | undefined,
) {
  if (!property) {
    return null;
  }

  return {
    id: property.id,
    title: property.title,
    found: true,
    deleted: Boolean(property.deletedAt),
  };
}

function emptyTarget(input: {
  found: boolean;
  deleted?: boolean;
  label?: string | null;
  documentType?: string | null;
  property?: {
    id: string;
    title: string | null;
    found: boolean;
    deleted: boolean;
  } | null;
  application?: { id: string; companyName: string; found: boolean } | null;
}) {
  return {
    found: input.found,
    deleted: input.deleted ?? false,
    label: input.label ?? null,
    documentType: input.documentType ?? null,
    property: input.property ?? null,
    application: input.application ?? null,
  };
}

function fullName(firstName: string | null, lastName: string | null) {
  return [firstName, lastName]
    .filter((part): part is string => Boolean(part && part.trim().length > 0))
    .join(' ');
}

function unique(values: string[]) {
  return [...new Set(values)];
}
