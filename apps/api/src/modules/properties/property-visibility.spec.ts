import {
  ModerationStatus,
  PropertySellerType,
  PropertyStatus,
} from '../../generated/prisma/enums';
import {
  isPubliclyVisible,
  publicPropertyWhere,
  visibilityReason,
  visibilityReasonsFor,
  type VisibilityInput,
} from './property-visibility';

function row(overrides: Partial<VisibilityInput> = {}): VisibilityInput {
  return {
    deletedAt: null,
    status: PropertyStatus.ACTIVE,
    moderationStatus: ModerationStatus.ALLOWED,
    sellerType: PropertySellerType.INDIVIDUAL,
    ownerUser: { isActive: true },
    agentProfile: null,
    ...overrides,
  };
}

describe('property visibility', () => {
  it('requires an allowed active listing in the shared public predicate', () => {
    expect(publicPropertyWhere).toMatchObject({
      status: PropertyStatus.ACTIVE,
      moderationStatus: ModerationStatus.ALLOWED,
      deletedAt: null,
    });
  });

  it('keeps a draft listing out of the public catalog', () => {
    expect(isPubliclyVisible(row({ status: PropertyStatus.DRAFT }))).toBe(
      false,
    );
    expect(
      visibilityReasonsFor(row({ status: PropertyStatus.DRAFT })),
    ).toContain(visibilityReason.PROPERTY_DRAFT);
  });

  it('treats an active allowed individual listing as public', () => {
    expect(visibilityReasonsFor(row())).toEqual([]);
    expect(isPubliclyVisible(row())).toBe(true);
  });

  it('keeps a blocked active listing private without changing its status reason', () => {
    expect(
      visibilityReasonsFor(row({ moderationStatus: ModerationStatus.BLOCKED })),
    ).toEqual([visibilityReason.MODERATION_BLOCKED]);
  });

  it('can report several independent reasons', () => {
    expect(
      visibilityReasonsFor(
        row({
          status: PropertyStatus.SOLD,
          moderationStatus: ModerationStatus.BLOCKED,
          sellerType: PropertySellerType.AGENT,
          ownerUser: null,
          agentProfile: { isActive: false, user: { isActive: false } },
        }),
      ),
    ).toEqual([
      visibilityReason.PROPERTY_SOLD,
      visibilityReason.MODERATION_BLOCKED,
      visibilityReason.AGENT_PROFILE_SUSPENDED,
      visibilityReason.AGENT_ACCOUNT_INACTIVE,
    ]);
  });

  it('does not call an inactive owner listing public', () => {
    expect(isPubliclyVisible(row({ ownerUser: { isActive: false } }))).toBe(
      false,
    );
  });
});
