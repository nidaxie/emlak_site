import {
  ForbiddenException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import { PropertySellerType } from '../../generated/prisma/enums';
import { isDeveloperRole } from '../agent-applications/application-lifecycle';

type DeveloperRow = {
  id: string;
  isActive: boolean;
  userActive: boolean;
  role: string;
};

type OwnedProperty = {
  sellerType: string;
  developerProfileId: string | null;
  deletedAt: Date | null;
};

export async function lockDeveloperProfile(
  tx: Prisma.TransactionClient,
  profileId: string,
) {
  const rows = await tx.$queryRaw<
    Array<{ id: string; isActive: boolean; userId: string }>
  >`
    SELECT id, "isActive" AS "isActive", "userId" AS "userId"
    FROM developer_profiles
    WHERE id = ${profileId}::uuid
    FOR UPDATE
  `;

  return rows[0] ?? null;
}

// Locks the caller's user row (shared) and developer profile (exclusive). A
// contractor or construction company acts only while the account and the
// profile are both active, and only with its current role.
export async function lockActiveDeveloper(
  tx: Prisma.TransactionClient,
  userId: string,
) {
  const users = await tx.$queryRaw<
    Array<{ id: string; userActive: boolean; role: string }>
  >`
    SELECT id, "isActive" AS "userActive", role::text AS role
    FROM users
    WHERE id = ${userId}::uuid
    FOR SHARE
  `;
  const user = users[0];

  if (!user || !isDeveloperRole(user.role)) {
    throw new ForbiddenException('Developer profile not found');
  }

  if (!user.userActive) {
    throw new UnauthorizedException('Unauthorized');
  }

  const rows = await tx.$queryRaw<DeveloperRow[]>`
    SELECT p.id,
           p."isActive" AS "isActive",
           ${user.userActive}::boolean AS "userActive",
           ${user.role}::text AS role
    FROM developer_profiles p
    WHERE p."userId" = ${userId}::uuid
    FOR UPDATE
  `;

  return assertActiveDeveloper(rows[0]);
}

export function assertActiveDeveloper(row: DeveloperRow | undefined) {
  if (!row || !isDeveloperRole(row.role)) {
    throw new ForbiddenException('Developer profile not found');
  }

  if (!row.userActive) {
    throw new UnauthorizedException('Unauthorized');
  }

  if (!row.isActive) {
    throw new ForbiddenException('Developer profile is inactive');
  }

  return row.id;
}

// Read-only variant for GET endpoints: an inactive profile may still read its
// own data, but a user whose role changed may not.
export async function readDeveloperProfileId(
  prisma: Prisma.TransactionClient,
  userId: string,
) {
  const profile = await prisma.developerProfile.findUnique({
    where: { userId },
    select: { id: true, user: { select: { role: true, isActive: true } } },
  });

  if (!profile || !isDeveloperRole(profile.user.role)) {
    throw new ForbiddenException('Developer profile not found');
  }

  if (!profile.user.isActive) {
    throw new UnauthorizedException('Unauthorized');
  }

  return profile.id;
}

export function assertOwnedDeveloperProperty<T extends OwnedProperty>(
  row: T | null,
  profileId: string,
) {
  if (
    !row ||
    row.deletedAt !== null ||
    row.sellerType !== PropertySellerType.DEVELOPER ||
    row.developerProfileId !== profileId
  ) {
    throw new NotFoundException('Property not found');
  }

  return row;
}
