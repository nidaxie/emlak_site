import { BadRequestException } from '@nestjs/common';
import { AuditAction } from '../../generated/prisma/enums';
import {
  auditChanges,
  auditReason,
  buildAuditWhere,
  moduleOf,
  nameSearchPairs,
  sanitizeMetadata,
  type AuditSearchScope,
} from './audit-query';

const emptyScope: AuditSearchScope = {
  userIds: [],
  profileIds: [],
  applicationIds: [],
  propertyIds: [],
  imageIds: [],
  documentIds: [],
  relatedDocumentIds: [],
};

const propertyId = '11111111-1111-4111-8111-111111111111';

describe('audit query', () => {
  it('keeps a direct entity filter exact', () => {
    expect(
      buildAuditWhere(
        { entityType: 'PROPERTY', entityId: propertyId },
        emptyScope,
      ),
    ).toEqual({
      AND: [{ entityType: 'PROPERTY', entityId: propertyId }],
    });
  });

  it('adds only the stored property image relation when requested', () => {
    expect(
      buildAuditWhere(
        {
          entityType: 'PROPERTY',
          entityId: propertyId,
          includeRelated: true,
        },
        emptyScope,
      ),
    ).toEqual({
      AND: [
        {
          OR: [
            { entityType: 'PROPERTY', entityId: propertyId },
            {
              entityType: 'PROPERTY_IMAGE',
              metadata: { path: ['propertyId'], equals: propertyId },
            },
          ],
        },
      ],
    });
  });

  it('uses the live application document ids and does not duplicate a direct filter', () => {
    const documentId = '22222222-2222-4222-8222-222222222222';

    expect(
      buildAuditWhere(
        {
          entityType: 'AGENT_APPLICATION',
          entityId: propertyId,
          includeRelated: true,
        },
        { ...emptyScope, relatedDocumentIds: [documentId] },
      ),
    ).toEqual({
      AND: [
        {
          OR: [
            { entityType: 'AGENT_APPLICATION', entityId: propertyId },
            {
              entityType: 'AGENT_APPLICATION_DOCUMENT',
              entityId: { in: [documentId] },
            },
          ],
        },
      ],
    });
  });

  it('combines module, actor, reason, and search without replacing the entity filter', () => {
    const where = buildAuditWhere(
      {
        entityType: 'USER',
        entityId: propertyId,
        module: 'PROPERTY',
        actorUserId: propertyId,
        reason: 'engel',
        search: 'Faz361',
        action: AuditAction.USER_DEACTIVATED,
      },
      { ...emptyScope, userIds: [propertyId] },
    );

    expect(where.AND).toEqual([
      { entityType: 'USER', entityId: propertyId },
      { action: AuditAction.USER_DEACTIVATED },
      { entityType: { in: ['PROPERTY', 'PROPERTY_IMAGE', 'PROJECT'] } },
      { actorUserId: propertyId },
      { metadata: { path: ['reason'], string_contains: 'engel' } },
      {
        OR: [
          { metadata: { path: ['reason'], string_contains: 'Faz361' } },
          { actorUserId: { in: [propertyId] } },
          { entityType: 'USER', entityId: { in: [propertyId] } },
        ],
      },
    ]);
  });

  it('rejects a reversed date range', () => {
    expect(() =>
      buildAuditWhere(
        { createdFrom: '2026-02-02', createdTo: '2026-02-01' },
        emptyScope,
      ),
    ).toThrow(BadRequestException);
  });

  it('strips secrets and keeps the stored reason and status pair', () => {
    const metadata = sanitizeMetadata({
      reason: 'Yayin engeli',
      previousModerationStatus: 'ALLOWED',
      nextModerationStatus: 'BLOCKED',
      password: 'hidden',
      storageKey: 'private/file',
      token: 'hidden',
      passwordHash: 'hidden',
    });

    expect(metadata).toEqual({
      reason: 'Yayin engeli',
      previousModerationStatus: 'ALLOWED',
      nextModerationStatus: 'BLOCKED',
    });
    expect(auditReason(metadata)).toBe('Yayin engeli');
    expect(auditChanges(metadata)).toEqual([
      {
        field: 'moderationStatus',
        previous: 'ALLOWED',
        next: 'BLOCKED',
      },
    ]);
    expect(auditChanges({ previousIsActive: false })).toEqual([]);
    expect(auditReason({})).toBeNull();
  });

  it('maps each known entity type to one module', () => {
    expect(moduleOf('USER')).toBe('USER');
    expect(moduleOf('AGENT_PROFILE')).toBe('AGENT');
    expect(moduleOf('AGENT_APPLICATION')).toBe('AGENT');
    expect(moduleOf('AGENT_APPLICATION_DOCUMENT')).toBe('AGENT');
    expect(moduleOf('PROPERTY')).toBe('PROPERTY');
    expect(moduleOf('PROPERTY_IMAGE')).toBe('PROPERTY');
    expect(moduleOf('DEVELOPER_PROFILE')).toBe('AGENT');
    expect(moduleOf('PROJECT')).toBe('PROPERTY');
    expect(moduleOf('UNKNOWN')).toBe('other');
    expect(nameSearchPairs('Mehmet Ali Yilmaz')).toEqual([
      { firstName: 'Mehmet', lastName: 'Ali Yilmaz' },
      { firstName: 'Mehmet Ali', lastName: 'Yilmaz' },
    ]);
    expect(nameSearchPairs('Faz361')).toEqual([]);
  });
});
