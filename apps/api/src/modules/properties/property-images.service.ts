import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { Prisma, PrismaClient } from '../../generated/prisma/client';
import {
  AuditAction,
  FileCategory,
  PropertySellerType,
  PropertyStatus,
  Role,
} from '../../generated/prisma/enums';
import { PrismaService } from '../../database/prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import {
  assertOwnedAgentProperty,
  assertProfessionalAgent,
  lockActiveAgent,
} from '../agents/active-agent';
import {
  assertOwnedDeveloperProperty,
  lockActiveDeveloper,
  readDeveloperProfileId,
} from '../developers/active-developer';
import { publicFileUrl } from '../storage/public-file-url';
import { StorageService } from '../storage/storage.service';

type Tx = Parameters<Parameters<PrismaClient['$transaction']>[0]>[0];
type OwnerKind = 'agent' | 'individual' | 'developer';

const imageLimit = 20;

@Injectable()
export class PropertyImagesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly audit: AuditService,
  ) {}

  upload(
    userId: string,
    propertyId: string,
    file: { buffer: Buffer; originalname?: string } | undefined,
    clientImageId?: string,
  ) {
    return this.uploadOwned(userId, propertyId, file, 'agent', clientImageId);
  }

  uploadForUser(
    userId: string,
    propertyId: string,
    file: { buffer: Buffer; originalname?: string } | undefined,
    clientImageId?: string,
  ) {
    return this.uploadOwned(
      userId,
      propertyId,
      file,
      'individual',
      clientImageId,
    );
  }

  uploadForDeveloper(
    userId: string,
    propertyId: string,
    file: { buffer: Buffer; originalname?: string } | undefined,
    clientImageId?: string,
  ) {
    return this.uploadOwned(
      userId,
      propertyId,
      file,
      'developer',
      clientImageId,
    );
  }

  makeCoverForDeveloper(userId: string, propertyId: string, imageId: string) {
    return this.makeCoverOwned(userId, propertyId, imageId, 'developer');
  }

  reorderForDeveloper(userId: string, propertyId: string, imageIds: string[]) {
    return this.reorderOwned(userId, propertyId, imageIds, 'developer');
  }

  removeForDeveloper(userId: string, propertyId: string, imageId: string) {
    return this.removeOwned(userId, propertyId, imageId, 'developer');
  }

  makeCover(userId: string, propertyId: string, imageId: string) {
    return this.makeCoverOwned(userId, propertyId, imageId, 'agent');
  }

  makeCoverForUser(userId: string, propertyId: string, imageId: string) {
    return this.makeCoverOwned(userId, propertyId, imageId, 'individual');
  }

  reorder(userId: string, propertyId: string, imageIds: string[]) {
    return this.reorderOwned(userId, propertyId, imageIds, 'agent');
  }

  reorderForUser(userId: string, propertyId: string, imageIds: string[]) {
    return this.reorderOwned(userId, propertyId, imageIds, 'individual');
  }

  removeMine(userId: string, propertyId: string, imageId: string) {
    return this.removeOwned(userId, propertyId, imageId, 'agent');
  }

  removeForUser(userId: string, propertyId: string, imageId: string) {
    return this.removeOwned(userId, propertyId, imageId, 'individual');
  }

  async openForAdmin(propertyId: string, fileId: string) {
    const image = await this.prisma.propertyImage.findFirst({
      where: {
        propertyId,
        fileId,
        deletedAt: null,
        property: { deletedAt: null },
        file: {
          deletedAt: null,
          category: FileCategory.PROPERTY_IMAGE,
          mimeType: { in: ['image/jpeg', 'image/png', 'image/webp'] },
        },
      },
      select: {
        file: {
          select: {
            storageKey: true,
            mimeType: true,
            originalName: true,
          },
        },
      },
    });

    if (!image) {
      throw new NotFoundException('File not found');
    }

    return {
      stream: await this.storage.open(image.file.storageKey),
      mimeType: image.file.mimeType,
      originalName: image.file.originalName,
    };
  }

  async removeForAdmin(
    adminId: string,
    propertyId: string,
    imageId: string,
    reason: string,
  ) {
    const trimmedReason = reason.trim();

    if (trimmedReason.length < 3 || trimmedReason.length > 500) {
      throw new BadRequestException(
        'Reason must be between 3 and 500 characters',
      );
    }

    const storageKey = await this.prisma.$transaction(async (tx) => {
      const property = await this.lockProperty(tx, propertyId);

      if (!property) {
        throw new NotFoundException('Property not found');
      }

      const key = await this.deleteImage(tx, propertyId, imageId);
      await this.audit.record(tx, {
        actorUserId: adminId,
        action: AuditAction.PROPERTY_IMAGE_DELETED_BY_ADMIN,
        entityType: 'PROPERTY_IMAGE',
        entityId: imageId,
        metadata: { propertyId, reason: trimmedReason },
      });

      return key;
    });
    await this.storage.discard(storageKey);

    return { id: imageId };
  }

  private async uploadOwned(
    userId: string,
    propertyId: string,
    file: { buffer: Buffer; originalname?: string } | undefined,
    kind: OwnerKind,
    clientImageId?: string,
  ) {
    if (!file?.buffer) {
      throw new BadRequestException('File is required');
    }

    const imageKey = normalizeClientImageId(clientImageId);
    await this.assertOwner(userId, propertyId, kind);
    const existing = imageKey
      ? await this.findClientImage(propertyId, imageKey)
      : null;

    if (existing) return presentImage(existing);

    const saved = await this.storage.save({
      category: FileCategory.PROPERTY_IMAGE,
      ownerId: propertyId,
      originalName: file.originalname ?? 'image',
      bytes: file.buffer,
    });

    try {
      const image = await this.prisma.$transaction((tx) =>
        this.insertImage(tx, userId, propertyId, saved.id, kind, imageKey),
      );

      return presentImage(image);
    } catch (error) {
      await this.storage.discard(saved.storageKey);
      await this.prisma.storedFile
        .update({ where: { id: saved.id }, data: { deletedAt: new Date() } })
        .catch(() => undefined);
      if (imageKey && isUniqueViolation(error)) {
        const raced = await this.findClientImage(propertyId, imageKey);
        if (raced) return presentImage(raced);
      }
      throw error;
    }
  }

  private async makeCoverOwned(
    userId: string,
    propertyId: string,
    imageId: string,
    kind: OwnerKind,
  ) {
    await this.prisma.$transaction(async (tx) => {
      await this.authorize(tx, userId, propertyId, kind);
      await this.setCover(tx, propertyId, imageId);
    });

    return { id: imageId, isCover: true };
  }

  private async reorderOwned(
    userId: string,
    propertyId: string,
    imageIds: string[],
    kind: OwnerKind,
  ) {
    await this.prisma.$transaction(async (tx) => {
      await this.authorize(tx, userId, propertyId, kind);
      await this.writeOrder(tx, propertyId, imageIds);
    });

    return { imageIds };
  }

  private async removeOwned(
    userId: string,
    propertyId: string,
    imageId: string,
    kind: OwnerKind,
  ) {
    const storageKey = await this.prisma.$transaction(async (tx) => {
      await this.authorize(tx, userId, propertyId, kind);
      const property = await tx.property.findUnique({
        where: { id: propertyId },
        select: { status: true },
      });
      const live = await tx.propertyImage.count({
        where: { propertyId, deletedAt: null },
      });

      if (property?.status === PropertyStatus.ACTIVE && live <= 1) {
        throw new ConflictException(
          'Add another photo or deactivate the listing before deleting the last photo',
        );
      }

      return this.deleteImage(tx, propertyId, imageId);
    });
    await this.storage.discard(storageKey);

    return { id: imageId };
  }

  private async insertImage(
    tx: Tx,
    userId: string,
    propertyId: string,
    fileId: string,
    kind: OwnerKind,
    clientImageId: string | null,
  ) {
    await this.authorize(tx, userId, propertyId, kind);
    const count = await tx.propertyImage.count({
      where: { propertyId, deletedAt: null },
    });

    if (count >= imageLimit) {
      throw new ConflictException('Property image limit reached');
    }

    return tx.propertyImage.create({
      data: {
        propertyId,
        fileId,
        sortOrder: count,
        isCover: count === 0,
        clientImageId,
      },
      select: {
        id: true,
        sortOrder: true,
        isCover: true,
        fileId: true,
        createdAt: true,
        clientImageId: true,
      },
    });
  }

  private findClientImage(propertyId: string, clientImageId: string) {
    return this.prisma.propertyImage.findFirst({
      where: { propertyId, clientImageId, deletedAt: null },
      select: {
        id: true,
        sortOrder: true,
        isCover: true,
        fileId: true,
        createdAt: true,
        clientImageId: true,
      },
    });
  }

  private async setCover(tx: Tx, propertyId: string, imageId: string) {
    const image = await tx.propertyImage.findFirst({
      where: { id: imageId, propertyId, deletedAt: null },
      select: { id: true },
    });

    if (!image) {
      throw new NotFoundException('Property image not found');
    }

    await tx.propertyImage.updateMany({
      where: { propertyId, deletedAt: null, isCover: true },
      data: { isCover: false },
    });
    await tx.propertyImage.update({
      where: { id: imageId },
      data: { isCover: true },
    });
  }

  private async writeOrder(tx: Tx, propertyId: string, imageIds: string[]) {
    const images = await tx.propertyImage.findMany({
      where: { propertyId, deletedAt: null },
      select: { id: true },
    });
    const current = new Set(images.map((image) => image.id));

    if (
      imageIds.length !== current.size ||
      imageIds.some((id) => !current.has(id))
    ) {
      throw new BadRequestException(
        'Image order must include every image once',
      );
    }

    for (const [index, id] of imageIds.entries()) {
      await tx.propertyImage.update({
        where: { id },
        data: { sortOrder: index },
      });
    }
  }

  private async deleteImage(tx: Tx, propertyId: string, imageId: string) {
    const image = await tx.propertyImage.findFirst({
      where: { id: imageId, propertyId, deletedAt: null },
      include: { file: true },
    });

    if (!image) {
      throw new NotFoundException('Property image not found');
    }

    await tx.propertyImage.update({
      where: { id: image.id },
      data: { deletedAt: new Date(), isCover: false },
    });
    await tx.storedFile.update({
      where: { id: image.fileId },
      data: { deletedAt: new Date() },
    });

    if (image.isCover) {
      const next = await tx.propertyImage.findFirst({
        where: { propertyId, deletedAt: null },
        orderBy: { sortOrder: 'asc' },
        select: { id: true },
      });

      if (next) {
        await tx.propertyImage.update({
          where: { id: next.id },
          data: { isCover: true },
        });
      }
    }

    return image.file.storageKey;
  }

  private async authorize(
    tx: Tx,
    userId: string,
    propertyId: string,
    kind: OwnerKind,
  ) {
    if (kind === 'agent') {
      const profileId = await lockActiveAgent(tx, userId);
      this.assertProperty(await this.lockProperty(tx, propertyId), {
        kind,
        profileId,
      });
      return;
    }

    if (kind === 'developer') {
      const profileId = await lockActiveDeveloper(tx, userId);
      assertOwnedDeveloperProperty(
        await this.lockProperty(tx, propertyId),
        profileId,
      );
      return;
    }

    await this.lockUser(tx, userId);
    this.assertProperty(await this.lockProperty(tx, propertyId), {
      kind,
      userId,
    });
  }

  private async assertOwner(
    userId: string,
    propertyId: string,
    kind: OwnerKind,
  ) {
    if (kind === 'agent') {
      const profile = await this.prisma.agentProfile.findUnique({
        where: { userId },
        select: {
          id: true,
          isActive: true,
          user: { select: { role: true, isActive: true } },
        },
      });
      const profileId = assertProfessionalAgent(
        profile
          ? {
              id: profile.id,
              isActive: profile.isActive,
              userActive: profile.user.isActive,
              role: profile.user.role,
            }
          : undefined,
      );

      const property = await this.prisma.property.findFirst({
        where: {
          id: propertyId,
          sellerType: PropertySellerType.AGENT,
          agentProfileId: profileId,
          deletedAt: null,
        },
        select: { id: true },
      });

      if (!property) {
        throw new NotFoundException('Property not found');
      }

      return;
    }

    if (kind === 'developer') {
      const profileId = await readDeveloperProfileId(this.prisma, userId);
      const profile = await this.prisma.developerProfile.findUnique({
        where: { id: profileId },
        select: { isActive: true },
      });

      if (!profile?.isActive) {
        throw new ForbiddenException('Developer profile is inactive');
      }

      const property = await this.prisma.property.findFirst({
        where: {
          id: propertyId,
          sellerType: PropertySellerType.DEVELOPER,
          developerProfileId: profileId,
          deletedAt: null,
        },
        select: { id: true },
      });

      if (!property) {
        throw new NotFoundException('Property not found');
      }

      return;
    }

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { role: true, isActive: true },
    });

    if (!user || user.role !== Role.USER) {
      throw new ForbiddenException('Forbidden');
    }

    if (!user.isActive) {
      throw new UnauthorizedException('Unauthorized');
    }

    const property = await this.prisma.property.findFirst({
      where: {
        id: propertyId,
        sellerType: PropertySellerType.INDIVIDUAL,
        ownerUserId: userId,
        deletedAt: null,
      },
      select: { id: true },
    });

    if (!property) {
      throw new NotFoundException('Property not found');
    }
  }

  private async lockUser(tx: Tx, userId: string) {
    const rows = await tx.$queryRaw<
      Array<{ id: string; userActive: boolean; role: string }>
    >`
      SELECT id, "isActive" AS "userActive", role::text AS role
      FROM users
      WHERE id = ${userId}::uuid
      FOR UPDATE
    `;
    const row = rows[0];

    if (!row || row.role !== Role.USER) {
      throw new ForbiddenException('Forbidden');
    }

    if (!row.userActive) {
      throw new UnauthorizedException('Unauthorized');
    }
  }

  private async lockProperty(tx: Tx, propertyId: string) {
    const rows = await tx.$queryRaw<
      Array<{
        id: string;
        sellerType: string;
        agentProfileId: string | null;
        ownerUserId: string | null;
        developerProfileId: string | null;
        deletedAt: Date | null;
      }>
    >`
      SELECT id,
             "sellerType"::text AS "sellerType",
             "agentProfileId",
             "ownerUserId",
             "developerProfileId",
             "deletedAt"
      FROM properties
      WHERE id = ${propertyId}::uuid
      FOR UPDATE
    `;

    return rows[0] ?? null;
  }

  private assertProperty(
    row: {
      sellerType: string;
      agentProfileId: string | null;
      ownerUserId: string | null;
      deletedAt: Date | null;
    } | null,
    scope:
      | { kind: 'agent'; profileId: string }
      | { kind: 'individual'; userId: string },
  ) {
    if (!row || row.deletedAt) {
      throw new NotFoundException('Property not found');
    }

    if (scope.kind === 'agent') {
      assertOwnedAgentProperty(row, scope.profileId);
      return;
    }

    if (
      row.sellerType !== PropertySellerType.INDIVIDUAL ||
      row.ownerUserId !== scope.userId
    ) {
      throw new NotFoundException('Property not found');
    }
  }
}

function presentImage(image: {
  id: string;
  sortOrder: number;
  isCover: boolean;
  fileId: string;
  createdAt: Date;
}) {
  return {
    id: image.id,
    url: publicFileUrl(image.fileId),
    sortOrder: image.sortOrder,
    isCover: image.isCover,
    createdAt: image.createdAt,
  };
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

function isUniqueViolation(error: unknown) {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === 'P2002'
  );
}
