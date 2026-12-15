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
import { ListPublicPropertiesQueryDto } from '../properties/dto/list-properties-query.dto';
import { PropertiesService } from '../properties/properties.service';
import { ListPublicProjectsQueryDto } from '../projects/dto/list-projects-query.dto';
import { ProjectsService } from '../projects/projects.service';
import { contentDisposition } from '../storage/file-policy';
import { DevelopersService } from './developers.service';
import {
  ReplaceShowcaseProjectsDto,
  ReplaceShowcasePropertiesDto,
} from './dto/developer-showcase.dto';
import { ListPublicDevelopersQueryDto } from './dto/list-developers-query.dto';
import { UpdateDeveloperProfileDto } from './dto/update-developer-profile.dto';

type Upload = { buffer: Buffer; originalname?: string } | undefined;

const developer = [Role.CONTRACTOR, Role.CONSTRUCTION_COMPANY];
const imageUpload = FileInterceptor('file', {
  limits: { fileSize: 5 * 1024 * 1024 },
});

@Controller('developers')
export class DevelopersController {
  constructor(
    private readonly developers: DevelopersService,
    private readonly properties: PropertiesService,
    private readonly projects: ProjectsService,
  ) {}

  @Get('me')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...developer)
  mine(@CurrentUser() user: AuthUser) {
    return this.developers.getMine(user.id);
  }

  @Patch('me')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...developer)
  update(
    @CurrentUser() user: AuthUser,
    @Body() dto: UpdateDeveloperProfileDto,
  ) {
    return this.developers.updateMine(user.id, dto);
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
    const file = await this.developers.openOwnedFile(user.id, fileId);

    return new StreamableFile(file.stream, {
      type: file.mimeType,
      disposition: contentDisposition('inline', file.originalName),
    });
  }

  @Post('me/logo')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...developer)
  @UseInterceptors(imageUpload)
  uploadLogo(@CurrentUser() user: AuthUser, @UploadedFile() file: Upload) {
    if (!file?.buffer) throw new BadRequestException('File is required');
    return this.developers.uploadImage(user.id, 'logo', file);
  }

  @Delete('me/logo')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...developer)
  removeLogo(@CurrentUser() user: AuthUser) {
    return this.developers.removeImage(user.id, 'logo');
  }

  @Post('me/cover')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...developer)
  @UseInterceptors(imageUpload)
  uploadCover(@CurrentUser() user: AuthUser, @UploadedFile() file: Upload) {
    if (!file?.buffer) throw new BadRequestException('File is required');
    return this.developers.uploadImage(user.id, 'cover', file);
  }

  @Delete('me/cover')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...developer)
  removeCover(@CurrentUser() user: AuthUser) {
    return this.developers.removeImage(user.id, 'cover');
  }

  @Get('me/showcase')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...developer)
  myShowcase(@CurrentUser() user: AuthUser) {
    return this.developers.getOwnedShowcase(user.id);
  }

  @Put('me/showcase/properties')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...developer)
  replaceShowcaseProperties(
    @CurrentUser() user: AuthUser,
    @Body() dto: ReplaceShowcasePropertiesDto,
  ) {
    return this.developers.replaceShowcaseProperties(user.id, dto.propertyIds);
  }

  @Put('me/showcase/projects')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...developer)
  replaceShowcaseProjects(
    @CurrentUser() user: AuthUser,
    @Body() dto: ReplaceShowcaseProjectsDto,
  ) {
    return this.developers.replaceShowcaseProjects(user.id, dto.projectIds);
  }

  @Delete('me/showcase/properties/:propertyId')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...developer)
  removeShowcaseProperty(
    @CurrentUser() user: AuthUser,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
  ) {
    return this.developers.removeShowcaseProperty(user.id, propertyId);
  }

  @Delete('me/showcase/projects/:projectId')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...developer)
  removeShowcaseProject(
    @CurrentUser() user: AuthUser,
    @Param('projectId', ParseUUIDPipe) projectId: string,
  ) {
    return this.developers.removeShowcaseProject(user.id, projectId);
  }

  @Get()
  list(@Query() query: ListPublicDevelopersQueryDto) {
    return this.developers.listPublic(query);
  }

  @Get(':slug/properties')
  @UseGuards(OptionalJwtAuthGuard)
  listProperties(
    @OptionalUser() user: AuthUser | undefined,
    @Param('slug') slug: string,
    @Query() query: ListPublicPropertiesQueryDto,
  ) {
    return this.properties.listPublicForDeveloper(slug, query, user?.id);
  }

  @Get(':slug/projects')
  @UseGuards(OptionalJwtAuthGuard)
  listProjects(
    @OptionalUser() user: AuthUser | undefined,
    @Param('slug') slug: string,
    @Query() query: ListPublicProjectsQueryDto,
  ) {
    return this.projects.listPublicForDeveloperSlug(slug, query, user?.id);
  }

  @Get(':slug/showcase')
  @UseGuards(OptionalJwtAuthGuard)
  showcase(
    @OptionalUser() user: AuthUser | undefined,
    @Param('slug') slug: string,
  ) {
    return this.developers.getPublicShowcase(slug, user?.id);
  }

  @Get(':slug')
  bySlug(@Param('slug') slug: string) {
    return this.developers.getPublicBySlug(slug);
  }
}
