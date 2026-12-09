import { BadRequestException } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import { AuditAction } from '../../generated/prisma/enums';
import { parseCreatedBound } from '../users/admin-user-query';

export const auditModules = ['USER', 'AGENT', 'PROPERTY'] as const;

export type AuditModule = (typeof auditModules)[number];

const userTypes = ['USER'] as const;
const agentTypes = [
  'AGENT_PROFILE',
  'AGENT_APPLICATION',
  'AGENT_APPLICATION_DOCUMENT',
  'DEVELOPER_PROFILE',
] as const;
const propertyTypes = ['PROPERTY', 'PROPERTY_IMAGE', 'PROJECT'] as const;

const blockedKeyParts = [
  'password',
  'passwordhash',
  'refreshtoken',
  'token',
  'secret',
  'storagekey',
  'hash',
  'path',
  'taxnumber',
];

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type AuditListFilters = {
  search?: string;
  action?: AuditAction;
  module?: AuditModule;
  actorUserId?: string;
  entityType?: string;
  entityId?: string;
  includeRelated?: boolean;
  reason?: string;
  createdFrom?: string;
  createdTo?: string;
};

export type AuditSearchScope = {
  userIds: string[];
  profileIds: string[];
  applicationIds: string[];
  propertyIds: string[];
  imageIds: string[];
  documentIds: string[];
  relatedDocumentIds: string[];
};

export function moduleOf(entityType: string): AuditModule | 'other' {
  if ((userTypes as readonly string[]).includes(entityType)) {
    return 'USER';
  }

  if ((agentTypes as readonly string[]).includes(entityType)) {
    return 'AGENT';
  }

  if ((propertyTypes as readonly string[]).includes(entityType)) {
    return 'PROPERTY';
  }

  return 'other';
}

export function entityTypesForModule(module: AuditModule) {
  if (module === 'USER') {
    return [...userTypes];
  }

  if (module === 'AGENT') {
    return [...agentTypes];
  }

  return [...propertyTypes];
}

export function parseAuditRange(query: AuditListFilters) {
  const from = query.createdFrom
    ? parseCreatedBound(query.createdFrom, 'start')
    : null;
  const to = query.createdTo ? parseCreatedBound(query.createdTo, 'end') : null;

  if ((query.createdFrom && !from) || (query.createdTo && !to)) {
    throw new BadRequestException('Date range is invalid');
  }

  if (from && to && from.getTime() > to.getTime()) {
    throw new BadRequestException('Date range is reversed');
  }

  return { from, to };
}

export function isUuid(value: string) {
  return uuidPattern.test(value);
}

export function nameSearchPairs(value: string) {
  const parts = value.split(/\s+/).filter((part) => part.length > 0);
  const pairs: Array<{ firstName: string; lastName: string }> = [];

  if (parts.length < 2 || parts.length > 4) {
    return pairs;
  }

  for (let index = 1; index < parts.length; index += 1) {
    pairs.push({
      firstName: parts.slice(0, index).join(' '),
      lastName: parts.slice(index).join(' '),
    });
  }

  return pairs;
}

export function metadataRecord(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }

  return value as Record<string, unknown>;
}

export function sanitizeMetadata(
  value: unknown,
): Record<string, unknown> | null {
  const record = metadataRecord(value);

  if (!record) {
    return null;
  }

  const safe: Record<string, unknown> = {};

  for (const [key, entry] of Object.entries(record)) {
    if (blockedKey(key)) {
      continue;
    }

    if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
      const nested = sanitizeMetadata(entry);

      if (nested && Object.keys(nested).length > 0) {
        safe[key] = nested;
      }

      continue;
    }

    safe[key] = entry;
  }

  return safe;
}

export function metadataText(
  metadata: Record<string, unknown> | null,
  key: string,
) {
  const value = metadata?.[key];

  return typeof value === 'string' && value.trim().length > 0
    ? value.trim()
    : null;
}

export function metadataUuid(
  metadata: Record<string, unknown> | null,
  key: string,
) {
  const value = metadataText(metadata, key);

  return value && isUuid(value) ? value : null;
}

export function auditReason(metadata: Record<string, unknown> | null) {
  return metadataText(metadata, 'reason');
}

export function auditChanges(metadata: Record<string, unknown> | null) {
  const changes: Array<{
    field: 'moderationStatus' | 'isActive';
    previous: string | boolean;
    next: string | boolean;
  }> = [];
  const moderation = changePair(
    metadata,
    'previousModerationStatus',
    'nextModerationStatus',
  );

  if (moderation) {
    changes.push({ field: 'moderationStatus', ...moderation });
  }

  const active = changePair(metadata, 'previousIsActive', 'nextIsActive');

  if (active) {
    changes.push({ field: 'isActive', ...active });
  }

  return changes;
}

export function buildAuditWhere(
  query: AuditListFilters,
  scope: AuditSearchScope,
): Prisma.AuditLogWhereInput {
  const range = parseAuditRange(query);
  const filters: Prisma.AuditLogWhereInput[] = [
    entityWhere(query, scope.relatedDocumentIds),
  ];

  if (query.action) {
    filters.push({ action: query.action });
  }

  if (query.module) {
    filters.push({ entityType: { in: entityTypesForModule(query.module) } });
  }

  if (query.actorUserId) {
    filters.push({ actorUserId: query.actorUserId });
  }

  if (query.reason) {
    filters.push({
      metadata: { path: ['reason'], string_contains: query.reason },
    });
  }

  if (range.from || range.to) {
    filters.push({
      createdAt: {
        ...(range.from ? { gte: range.from } : {}),
        ...(range.to ? { lte: range.to } : {}),
      },
    });
  }

  const search = query.search?.trim();

  if (search) {
    filters.push({ OR: searchOr(search, scope) });
  }

  return { AND: filters };
}

function entityWhere(
  query: AuditListFilters,
  relatedDocumentIds: string[],
): Prisma.AuditLogWhereInput {
  if (
    query.includeRelated &&
    query.entityType === 'PROPERTY' &&
    query.entityId
  ) {
    return {
      OR: [
        { entityType: 'PROPERTY', entityId: query.entityId },
        {
          entityType: 'PROPERTY_IMAGE',
          metadata: { path: ['propertyId'], equals: query.entityId },
        },
      ],
    };
  }

  if (
    query.includeRelated &&
    query.entityType === 'AGENT_APPLICATION' &&
    query.entityId
  ) {
    return {
      OR: [
        { entityType: 'AGENT_APPLICATION', entityId: query.entityId },
        {
          entityType: 'AGENT_APPLICATION_DOCUMENT',
          entityId: { in: relatedDocumentIds },
        },
      ],
    };
  }

  return {
    ...(query.entityType ? { entityType: query.entityType } : {}),
    ...(query.entityId ? { entityId: query.entityId } : {}),
  };
}

function searchOr(term: string, scope: AuditSearchScope) {
  const or: Prisma.AuditLogWhereInput[] = [
    { metadata: { path: ['reason'], string_contains: term } },
  ];

  if (scope.userIds.length > 0) {
    or.push({ actorUserId: { in: scope.userIds } });
    or.push({ entityType: 'USER', entityId: { in: scope.userIds } });
  }

  if (scope.profileIds.length > 0) {
    or.push({
      entityType: 'AGENT_PROFILE',
      entityId: { in: scope.profileIds },
    });
  }

  if (scope.applicationIds.length > 0) {
    or.push({
      entityType: 'AGENT_APPLICATION',
      entityId: { in: scope.applicationIds },
    });
  }

  if (scope.propertyIds.length > 0) {
    or.push({ entityType: 'PROPERTY', entityId: { in: scope.propertyIds } });
  }

  if (scope.imageIds.length > 0) {
    or.push({
      entityType: 'PROPERTY_IMAGE',
      entityId: { in: scope.imageIds },
    });
  }

  if (scope.documentIds.length > 0) {
    or.push({
      entityType: 'AGENT_APPLICATION_DOCUMENT',
      entityId: { in: scope.documentIds },
    });
  }

  if (isUuid(term)) {
    or.push({ actorUserId: term });
    or.push({ entityId: term });
  }

  return or;
}

function changePair(
  metadata: Record<string, unknown> | null,
  previousKey: string,
  nextKey: string,
) {
  const previous = metadata?.[previousKey];
  const next = metadata?.[nextKey];
  const previousValue = scalar(previous);
  const nextValue = scalar(next);

  if (previousValue === undefined || nextValue === undefined) {
    return null;
  }

  return { previous: previousValue, next: nextValue };
}

function scalar(value: unknown) {
  if (typeof value === 'string' || typeof value === 'boolean') {
    return value;
  }

  return undefined;
}

function blockedKey(key: string) {
  const normalized = key.toLowerCase();

  return blockedKeyParts.some((part) => normalized.includes(part));
}
