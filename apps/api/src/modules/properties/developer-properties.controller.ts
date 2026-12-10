import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  Patch,
  Put,
  Post,
  Query,
  StreamableFile,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { AuthUser } from '../../common/auth/auth-user';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Role } from '../../generated/prisma/enums';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { contentDisposition } from '../storage/file-policy';
import { ListDeveloperPropertiesQueryDto } from './dto/list-properties-query.dto';
import { OrderPropertyImagesDto } from './dto/order-property-images.dto';
import { SavePropertyDraftDto } from './dto/save-property-draft.dto';
import { UpdatePropertyDto } from './dto/update-property.dto';
import { UpdatePropertyStatusDto } from './dto/update-property-status.dto';
import { UpdateLocationDto } from '../geocoding/dto/location.dto';
import { PropertiesService } from './properties.service';
import { PropertyImagesService } from './property-images.service';

// Listings of CONTRACTOR and CONSTRUCTION_COMPANY accounts. Same flows as the
// agent listing endpoints, plus an optional projectId.
@Controller('developer-properties')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.CONTRACTOR, Role.CONSTRUCTION_COMPANY)
export class DeveloperPropertiesController {
  constructor(
    private readonly properties: PropertiesService,
    private readonly images: PropertyImagesService,
  ) {}

  @Post()
  create(@CurrentUser() user: AuthUser, @Body() dto: SavePropertyDraftDto) {
    return this.properties.createForDeveloper(user.id, dto);
  }

  @Get('me')
  mine(
    @CurrentUser() user: AuthUser,
    @Query() query: ListDeveloperPropertiesQueryDto,
  ) {
    return this.properties.listMineForDeveloper(user.id, query);
  }

  @Get('me/summary')
  summary(@CurrentUser() user: AuthUser) {
    return this.properties.developerPortfolioSummary(user.id);
  }

  @Get('me/files/:fileId')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  async openOwnedFile(
    @CurrentUser() user: AuthUser,
    @Param('fileId', ParseUUIDPipe) fileId: string,
  ) {
    const file = await this.properties.openOwnedDeveloperImage(user.id, fileId);

    return new StreamableFile(file.stream, {
      type: file.mimeType,
      disposition: contentDisposition('inline', file.originalName),
    });
  }

  @Get('me/:id')
  mineOne(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.properties.getMineForDeveloper(user.id, id);
  }

  @Post(':id/publish')
  publish(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.properties.publishForDeveloper(user.id, id);
  }

  @Patch(':id/status')
  status(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePropertyStatusDto,
  ) {
    return this.properties.changeStatusForDeveloper(user.id, id, dto.status);
  }

  @Post(':id/images')
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: 10 * 1024 * 1024 } }),
  )
  uploadImage(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFile() file: { buffer: Buffer; originalname?: string } | undefined,
    @Body('clientImageId') clientImageId?: string,
  ) {
    if (!file?.buffer) {
      throw new BadRequestException('File is required');
    }

    return this.images.uploadForDeveloper(user.id, id, file, clientImageId);
  }

  @Patch(':id/images/order')
  orderImages(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: OrderPropertyImagesDto,
  ) {
    return this.images.reorderForDeveloper(user.id, id, dto.imageIds);
  }

  @Patch(':id/images/:imageId/cover')
  cover(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('imageId', ParseUUIDPipe) imageId: string,
  ) {
    return this.images.makeCoverForDeveloper(user.id, id, imageId);
  }

  @Delete(':id/images/:imageId')
  removeImage(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('imageId', ParseUUIDPipe) imageId: string,
  ) {
    return this.images.removeForDeveloper(user.id, id, imageId);
  }

  @Put(':id/location')
  updateLocation(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateLocationDto,
  ) {
    return this.properties.updateLocationForDeveloper(user, id, dto);
  }

  @Patch(':id')
  update(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePropertyDto,
  ) {
    return this.properties.updateForDeveloper(user.id, id, dto);
  }

  @Delete(':id')
  remove(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.properties.removeMineForDeveloper(user.id, id);
  }
}
