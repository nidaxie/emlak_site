import { Prisma } from '../../generated/prisma/client';
import {
  ModerationStatus,
  PropertySellerType,
  PropertyStatus,
} from '../../generated/prisma/enums';

export const visibilityReason = {
  PROPERTY_DELETED: 'PROPERTY_DELETED',
  PROPERTY_DRAFT: 'PROPERTY_DRAFT',
  PROPERTY_INACTIVE: 'PROPERTY_INACTIVE',
  PROPERTY_SOLD: 'PROPERTY_SOLD',
  PROPERTY_RENTED: 'PROPERTY_RENTED',
  MODERATION_BLOCKED: 'MODERATION_BLOCKED',
  OWNER_ACCOUNT_INACTIVE: 'OWNER_ACCOUNT_INACTIVE',
  AGENT_PROFILE_SUSPENDED: 'AGENT_PROFILE_SUSPENDED',
  AGENT_ACCOUNT_INACTIVE: 'AGENT_ACCOUNT_INACTIVE',
  DEVELOPER_PROFILE_SUSPENDED: 'DEVELOPER_PROFILE_SUSPENDED',
  DEVELOPER_ACCOUNT_INACTIVE: 'DEVELOPER_ACCOUNT_INACTIVE',
} as const;

export type VisibilityReason =
  (typeof visibilityReason)[keyof typeof visibilityReason];

export const publicPropertyWhere = {
  status: PropertyStatus.ACTIVE,
  moderationStatus: ModerationStatus.ALLOWED,
  deletedAt: null,
  OR: [
    {
      sellerType: PropertySellerType.AGENT,
      agentProfile: {
        isActive: true,
        user: { isActive: true },
      },
    },
    {
      sellerType: PropertySellerType.INDIVIDUAL,
      ownerUser: { isActive: true },
    },
    {
      sellerType: PropertySellerType.DEVELOPER,
      developerProfile: {
        isActive: true,
        user: { isActive: true },
      },
    },
  ],
} satisfies Prisma.PropertyWhereInput;

export type VisibilityInput = {
  deletedAt: Date | null;
  status: string;
  moderationStatus: string;
  sellerType: string;
  ownerUser: { isActive: boolean } | null;
  agentProfile: {
    isActive: boolean;
    user: { isActive: boolean } | null;
  } | null;
  developerProfile?: {
    isActive: boolean;
    user: { isActive: boolean } | null;
  } | null;
};

export function visibilityReasonsFor(row: VisibilityInput): VisibilityReason[] {
  const reasons: VisibilityReason[] = [];

  if (row.deletedAt) {
    reasons.push(visibilityReason.PROPERTY_DELETED);
  }

  if (row.status === PropertyStatus.DRAFT) {
    reasons.push(visibilityReason.PROPERTY_DRAFT);
  }

  if (row.status === PropertyStatus.INACTIVE) {
    reasons.push(visibilityReason.PROPERTY_INACTIVE);
  }

  if (row.status === PropertyStatus.SOLD) {
    reasons.push(visibilityReason.PROPERTY_SOLD);
  }

  if (row.status === PropertyStatus.RENTED) {
    reasons.push(visibilityReason.PROPERTY_RENTED);
  }

  if (row.moderationStatus === ModerationStatus.BLOCKED) {
    reasons.push(visibilityReason.MODERATION_BLOCKED);
  }

  if (row.sellerType === PropertySellerType.DEVELOPER) {
    if (!row.developerProfile?.isActive) {
      reasons.push(visibilityReason.DEVELOPER_PROFILE_SUSPENDED);
    }

    if (!row.developerProfile?.user?.isActive) {
      reasons.push(visibilityReason.DEVELOPER_ACCOUNT_INACTIVE);
    }
  } else if (row.sellerType === PropertySellerType.INDIVIDUAL) {
    if (!row.ownerUser?.isActive) {
      reasons.push(visibilityReason.OWNER_ACCOUNT_INACTIVE);
    }
  } else if (!row.agentProfile?.isActive) {
    reasons.push(visibilityReason.AGENT_PROFILE_SUSPENDED);
  }

  if (
    row.sellerType === PropertySellerType.AGENT &&
    !row.agentProfile?.user?.isActive
  ) {
    reasons.push(visibilityReason.AGENT_ACCOUNT_INACTIVE);
  }

  return reasons;
}

export function isPubliclyVisible(row: VisibilityInput) {
  return visibilityReasonsFor(row).length === 0;
}
