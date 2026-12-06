import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  Patch,
  Query,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';
import { ModerationReasonDto } from '../../common/dto/moderation-reason.dto';
import type { AuthUser } from '../../common/auth/auth-user';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Role } from '../../generated/prisma/enums';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { contentDisposition } from '../storage/file-policy';
import { ListAdminPropertiesQueryDto } from './dto/list-properties-query.dto';
import { PropertySummaryQueryDto } from './dto/property-summary-query.dto';
import { UpdatePropertyModerationDto } from './dto/update-property-moderation.dto';
import { PropertiesService } from './properties.service';
import { PropertyImagesService } from './property-images.service';

@Controller('admin/properties')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.ADMIN)
export class AdminPropertiesController {
  constructor(
    private readonly properties: PropertiesService,
    private readonly images: PropertyImagesService,
  ) {}

  @Get()
  list(@Query() query: ListAdminPropertiesQueryDto) {
    return this.properties.listForAdmin(query);
  }

  @Get('summary')
  summary(@Query() query: PropertySummaryQueryDto) {
    return this.properties.summary(query);
  }

  @Get(':id')
  detail(@Param('id', ParseUUIDPipe) id: string) {
    return this.properties.getForAdmin(id);
  }

  @Get(':id/files/:fileId')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  async openFile(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('fileId', ParseUUIDPipe) fileId: string,
  ) {
    const file = await this.images.openForAdmin(id, fileId);

    return new StreamableFile(file.stream, {
      type: file.mimeType,
      disposition: contentDisposition('inline', file.originalName),
    });
  }

  @Patch(':id/moderation')
  moderate(
    @CurrentUser() admin: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePropertyModerationDto,
  ) {
    return this.properties.moderate(
      admin.id,
      id,
      dto.moderationStatus,
      dto.reason,
    );
  }

  @Patch(':id/deactivate')
  deactivate(
    @CurrentUser() admin: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ModerationReasonDto,
  ) {
    return this.properties.deactivate(admin.id, id, dto.reason);
  }

  @Delete(':id/images/:imageId')
  removeImage(
    @CurrentUser() admin: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('imageId', ParseUUIDPipe) imageId: string,
    @Body() dto: ModerationReasonDto,
  ) {
    return this.images.removeForAdmin(admin.id, id, imageId, dto.reason);
  }

  @Delete(':id')
  remove(
    @CurrentUser() admin: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ModerationReasonDto,
  ) {
    return this.properties.removeForAdmin(admin.id, id, dto.reason);
  }
}
