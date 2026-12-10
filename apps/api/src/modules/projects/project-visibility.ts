import { Prisma } from '../../generated/prisma/client';
import { ModerationStatus, ProjectStatus } from '../../generated/prisma/enums';

// One predicate for every public project read: published, not blocked, not
// deleted, and owned by an active developer profile of an active user.
export const publicProjectWhere = {
  status: ProjectStatus.ACTIVE,
  moderationStatus: ModerationStatus.ALLOWED,
  deletedAt: null,
  developerProfile: {
    isActive: true,
    user: { isActive: true },
  },
} satisfies Prisma.ProjectWhereInput;

export const projectVisibilityReason = {
  PROJECT_DELETED: 'PROJECT_DELETED',
  PROJECT_DRAFT: 'PROJECT_DRAFT',
  PROJECT_INACTIVE: 'PROJECT_INACTIVE',
  MODERATION_BLOCKED: 'MODERATION_BLOCKED',
  DEVELOPER_PROFILE_SUSPENDED: 'DEVELOPER_PROFILE_SUSPENDED',
  DEVELOPER_ACCOUNT_INACTIVE: 'DEVELOPER_ACCOUNT_INACTIVE',
} as const;

export type ProjectVisibilityReason =
  (typeof projectVisibilityReason)[keyof typeof projectVisibilityReason];

export type ProjectVisibilityInput = {
  deletedAt: Date | null;
  status: string;
  moderationStatus: string;
  developerProfile: {
    isActive: boolean;
    user: { isActive: boolean } | null;
  } | null;
};

export function projectVisibilityReasons(
  row: ProjectVisibilityInput,
): ProjectVisibilityReason[] {
  const reasons: ProjectVisibilityReason[] = [];

  if (row.deletedAt) reasons.push(projectVisibilityReason.PROJECT_DELETED);
  if (row.status === ProjectStatus.DRAFT) {
    reasons.push(projectVisibilityReason.PROJECT_DRAFT);
  }
  if (row.status === ProjectStatus.INACTIVE) {
    reasons.push(projectVisibilityReason.PROJECT_INACTIVE);
  }
  if (row.moderationStatus === ModerationStatus.BLOCKED) {
    reasons.push(projectVisibilityReason.MODERATION_BLOCKED);
  }
  if (!row.developerProfile?.isActive) {
    reasons.push(projectVisibilityReason.DEVELOPER_PROFILE_SUSPENDED);
  }
  if (!row.developerProfile?.user?.isActive) {
    reasons.push(projectVisibilityReason.DEVELOPER_ACCOUNT_INACTIVE);
  }

  return reasons;
}

export function isProjectPubliclyVisible(row: ProjectVisibilityInput) {
  return projectVisibilityReasons(row).length === 0;
}
