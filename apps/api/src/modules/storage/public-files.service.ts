import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../database/prisma/prisma.service';
import { FileCategory, FileVisibility } from '../../generated/prisma/enums';
import { publicPropertyWhere } from '../properties/property-visibility';
import { publicProjectWhere } from '../projects/project-visibility';
import { StorageService } from './storage.service';

@Injectable()
export class PublicFilesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
  ) {}

  async open(id: string) {
    const file = await this.prisma.storedFile.findUnique({ where: { id } });

    if (!file || file.deletedAt || file.visibility !== FileVisibility.PUBLIC) {
      throw new NotFoundException('File not found');
    }

    if (
      file.category === FileCategory.AGENT_LOGO ||
      file.category === FileCategory.AGENT_COVER
    ) {
      const profile = await this.prisma.agentProfile.findFirst({
        where: {
          ...(file.category === FileCategory.AGENT_LOGO
            ? { logoFileId: file.id }
            : { coverFileId: file.id }),
          isActive: true,
          user: { isActive: true },
        },
        select: { id: true },
      });

      if (!profile) {
        throw new NotFoundException('File not found');
      }
    } else if (file.category === FileCategory.PROPERTY_IMAGE) {
      const image = await this.prisma.propertyImage.findFirst({
        where: {
          fileId: file.id,
          deletedAt: null,
          property: publicPropertyWhere,
        },
        select: { id: true },
      });

      if (!image) {
        throw new NotFoundException('File not found');
      }
    } else if (
      file.category === FileCategory.DEVELOPER_LOGO ||
      file.category === FileCategory.DEVELOPER_COVER
    ) {
      const profile = await this.prisma.developerProfile.findFirst({
        where: {
          ...(file.category === FileCategory.DEVELOPER_LOGO
            ? { logoFileId: file.id }
            : { coverFileId: file.id }),
          isActive: true,
          user: { isActive: true },
        },
        select: { id: true },
      });

      if (!profile) {
        throw new NotFoundException('File not found');
      }
    } else if (file.category === FileCategory.PROJECT_IMAGE) {
      const image = await this.prisma.projectImage.findFirst({
        where: {
          fileId: file.id,
          deletedAt: null,
          project: publicProjectWhere,
        },
        select: { id: true },
      });

      if (!image) {
        throw new NotFoundException('File not found');
      }
    } else if (file.category === FileCategory.PROJECT_FLOOR_PLAN) {
      const plan = await this.prisma.projectFloorPlan.findFirst({
        where: {
          fileId: file.id,
          deletedAt: null,
          unitType: { project: publicProjectWhere },
        },
        select: { id: true },
      });

      if (!plan) {
        throw new NotFoundException('File not found');
      }
    } else {
      throw new NotFoundException('File not found');
    }

    return {
      stream: await this.storage.open(file.storageKey),
      mimeType: file.mimeType,
      originalName: file.originalName,
    };
  }
}
