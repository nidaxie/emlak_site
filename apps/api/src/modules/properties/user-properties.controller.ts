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
import { SavePropertyDraftDto } from './dto/save-property-draft.dto';
import { ListAgentPropertiesQueryDto } from './dto/list-properties-query.dto';
import { OrderPropertyImagesDto } from './dto/order-property-images.dto';
import { UpdatePropertyDto } from './dto/update-property.dto';
import { UpdateUserPropertyStatusDto } from './dto/update-user-property-status.dto';
import { contentDisposition } from '../storage/file-policy';
import { UpdateLocationDto } from '../geocoding/dto/location.dto';
import { PropertiesService } from './properties.service';
import { PropertyImagesService } from './property-images.service';

@Controller('user-properties')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.USER)
export class UserPropertiesController {
  constructor(
    private readonly properties: PropertiesService,
    private readonly images: PropertyImagesService,
  ) {}

  @Post()
  create(@CurrentUser() user: AuthUser, @Body() dto: SavePropertyDraftDto) {
    return this.properties.createForUser(user.id, dto);
  }

  @Get('me')
  mine(
    @CurrentUser() user: AuthUser,
    @Query() query: ListAgentPropertiesQueryDto,
  ) {
    return this.properties.listMineForUser(user.id, query);
  }

  @Get('me/summary')
  summary(@CurrentUser() user: AuthUser) {
    return this.properties.userPortfolioSummary(user.id);
  }

  @Get('me/files/:fileId')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  async openOwnedFile(
    @CurrentUser() user: AuthUser,
    @Param('fileId', ParseUUIDPipe) fileId: string,
  ) {
    const file = await this.properties.openOwnedUserImage(user.id, fileId);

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
    return this.properties.getMineForUser(user.id, id);
  }

  @Post(':id/publish')
  publish(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.properties.publishForUser(user.id, id);
  }

  @Patch(':id/status')
  status(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateUserPropertyStatusDto,
  ) {
    return this.properties.changeStatusForUser(user.id, id, dto.status);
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

    return this.images.uploadForUser(user.id, id, file, clientImageId);
  }

  @Patch(':id/images/order')
  orderImages(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: OrderPropertyImagesDto,
  ) {
    return this.images.reorderForUser(user.id, id, dto.imageIds);
  }

  @Patch(':id/images/:imageId/cover')
  cover(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('imageId', ParseUUIDPipe) imageId: string,
  ) {
    return this.images.makeCoverForUser(user.id, id, imageId);
  }

  @Delete(':id/images/:imageId')
  removeImage(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('imageId', ParseUUIDPipe) imageId: string,
  ) {
    return this.images.removeForUser(user.id, id, imageId);
  }

  @Put(':id/location')
  updateLocation(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateLocationDto,
  ) {
    return this.properties.updateLocationForUser(user, id, dto);
  }

  @Patch(':id')
  update(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePropertyDto,
  ) {
    return this.properties.updateForUser(user.id, id, dto);
  }

  @Delete(':id')
  remove(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.properties.removeMineForUser(user.id, id);
  }
}
