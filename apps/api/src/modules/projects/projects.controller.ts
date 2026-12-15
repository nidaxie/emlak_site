import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  StreamableFile,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { AuthUser } from '../../common/auth/auth-user';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { OptionalUser } from '../../common/decorators/optional-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Role } from '../../generated/prisma/enums';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { OptionalJwtAuthGuard } from '../auth/optional-jwt-auth.guard';
import { ListFavoritesQueryDto } from '../favorites/dto/list-favorites-query.dto';
import { ListPublicPropertiesQueryDto } from '../properties/dto/list-properties-query.dto';
import { contentDisposition } from '../storage/file-policy';
import {
  ListOwnProjectsQueryDto,
  ListPublicProjectsQueryDto,
  ProjectMapQueryDto,
} from './dto/list-projects-query.dto';
import { UpdateProjectStatusDto } from './dto/project-status.dto';
import { SaveProjectDraftDto, UpdateProjectDto } from './dto/save-project.dto';
import {
  CreateUnitTypeDto,
  OrderIdsDto,
  UpdateUnitTypeDto,
} from './dto/unit-type.dto';
import { UpdateLocationDto } from '../geocoding/dto/location.dto';
import { ProjectsService } from './projects.service';

type Upload = { buffer: Buffer; originalname?: string } | undefined;

const developer = [Role.CONTRACTOR, Role.CONSTRUCTION_COMPANY];

// Owner routes are declared before the public ':id' routes so that "me" is
// never parsed as a project id.
@Controller('projects')
export class ProjectsController {
  constructor(private readonly projects: ProjectsService) {}

  @Post()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...developer)
  create(@CurrentUser() user: AuthUser, @Body() dto: SaveProjectDraftDto) {
    return this.projects.createDraft(user.id, dto);
  }

  @Get('me')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...developer)
  mine(@CurrentUser() user: AuthUser, @Query() query: ListOwnProjectsQueryDto) {
    return this.projects.listMine(user.id, query);
  }

  @Get('me/summary')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...developer)
  summary(@CurrentUser() user: AuthUser) {
    return this.projects.summaryMine(user.id);
  }

  @Get('me/files/:fileId')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...developer)
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  async openOwnedFile(
    @CurrentUser() user: AuthUser,
    @Param('fileId', ParseUUIDPipe) fileId: string,
  ) {
    const file = await this.projects.openOwnedFile(user.id, fileId);

    return new StreamableFile(file.stream, {
      type: file.mimeType,
      disposition: contentDisposition('inline', file.originalName),
    });
  }

  @Get('me/:id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...developer)
  mineOne(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.projects.getMine(user.id, id);
  }

  @Post(':id/publish')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...developer)
  publish(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.projects.publish(user.id, id);
  }

  @Patch(':id/status')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...developer)
  status(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateProjectStatusDto,
  ) {
    return this.projects.changeStatus(user.id, id, dto.status);
  }

  @Post(':id/unit-types')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...developer)
  addUnitType(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateUnitTypeDto,
  ) {
    return this.projects.addUnitType(user.id, id, dto);
  }

  @Put(':id/unit-types/order')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...developer)
  orderUnitTypes(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: OrderIdsDto,
  ) {
    return this.projects.orderUnitTypes(user.id, id, dto.ids);
  }

  @Patch(':id/unit-types/:unitTypeId')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...developer)
  updateUnitType(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('unitTypeId', ParseUUIDPipe) unitTypeId: string,
    @Body() dto: UpdateUnitTypeDto,
  ) {
    return this.projects.updateUnitType(user.id, id, unitTypeId, dto);
  }

  @Delete(':id/unit-types/:unitTypeId')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...developer)
  removeUnitType(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('unitTypeId', ParseUUIDPipe) unitTypeId: string,
  ) {
    return this.projects.removeUnitType(user.id, id, unitTypeId);
  }

  @Post(':id/unit-types/:unitTypeId/floor-plans')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...developer)
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: 10 * 1024 * 1024 } }),
  )
  uploadFloorPlan(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('unitTypeId', ParseUUIDPipe) unitTypeId: string,
    @UploadedFile() file: Upload,
    @Body('clientImageId') clientImageId?: string,
  ) {
    return this.projects.uploadFloorPlan(
      user.id,
      id,
      unitTypeId,
      file,
      clientImageId,
    );
  }

  @Delete(':id/unit-types/:unitTypeId/floor-plans/:planId')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...developer)
  removeFloorPlan(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('unitTypeId', ParseUUIDPipe) unitTypeId: string,
    @Param('planId', ParseUUIDPipe) planId: string,
  ) {
    return this.projects.removeFloorPlan(user.id, id, unitTypeId, planId);
  }

  @Post(':id/images')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...developer)
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: 10 * 1024 * 1024 } }),
  )
  uploadImage(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFile() file: Upload,
    @Body('clientImageId') clientImageId?: string,
  ) {
    return this.projects.uploadImage(user.id, id, file, clientImageId);
  }

  @Patch(':id/images/order')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...developer)
  orderImages(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: OrderIdsDto,
  ) {
    return this.projects.orderImages(user.id, id, dto.ids);
  }

  @Patch(':id/images/:imageId/cover')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...developer)
  cover(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('imageId', ParseUUIDPipe) imageId: string,
  ) {
    return this.projects.makeCover(user.id, id, imageId);
  }

  @Delete(':id/images/:imageId')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...developer)
  removeImage(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('imageId', ParseUUIDPipe) imageId: string,
  ) {
    return this.projects.removeImage(user.id, id, imageId);
  }

  @Put(':id/location')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...developer)
  updateLocation(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateLocationDto,
  ) {
    return this.projects.updateLocation(user, id, dto);
  }

  @Patch(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...developer)
  update(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateProjectDto,
  ) {
    return this.projects.update(user.id, id, dto);
  }

  @Delete(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...developer)
  remove(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.projects.remove(user.id, id);
  }

  @Get()
  @UseGuards(OptionalJwtAuthGuard)
  list(
    @OptionalUser() user: AuthUser | undefined,
    @Query() query: ListPublicProjectsQueryDto,
  ) {
    return this.projects.listPublic(query, { userId: user?.id });
  }

  @Get(':id/properties')
  @UseGuards(OptionalJwtAuthGuard)
  properties(
    @OptionalUser() user: AuthUser | undefined,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: ListPublicPropertiesQueryDto,
  ) {
    return this.projects.listPublicProperties(id, query, user?.id);
  }

  // PAKET 3 public map search; declared before ':id'.
  @Get('map')
  map(@Query() query: ProjectMapQueryDto) {
    return this.projects.mapPublic(query);
  }

  @Get(':id')
  @UseGuards(OptionalJwtAuthGuard)
  detail(
    @OptionalUser() user: AuthUser | undefined,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.projects.getPublic(id, user?.id);
  }
}

@Controller('favorites/projects')
@UseGuards(JwtAuthGuard)
export class ProjectFavoritesController {
  constructor(private readonly projects: ProjectsService) {}

  @Get()
  list(@CurrentUser() user: AuthUser, @Query() query: ListFavoritesQueryDto) {
    return this.projects.listFavorites(user.id, query.page, query.limit);
  }

  @Post(':projectId')
  @HttpCode(HttpStatus.OK)
  add(
    @CurrentUser() user: AuthUser,
    @Param('projectId', ParseUUIDPipe) projectId: string,
  ) {
    return this.projects.addFavorite(user.id, projectId);
  }

  @Delete(':projectId')
  @HttpCode(HttpStatus.OK)
  remove(
    @CurrentUser() user: AuthUser,
    @Param('projectId', ParseUUIDPipe) projectId: string,
  ) {
    return this.projects.removeFavorite(user.id, projectId);
  }
}
