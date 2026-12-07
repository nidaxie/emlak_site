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
import { contentDisposition } from '../storage/file-policy';
import { AgentsService } from './agents.service';
import { ListPublicAgentsQueryDto } from './dto/list-public-agents-query.dto';
import { ReplaceAgentShowcaseDto } from './dto/replace-agent-showcase.dto';
import { UpdateAgentProfileDto } from './dto/update-agent-profile.dto';

@Controller('agents')
export class AgentsController {
  constructor(
    private readonly agents: AgentsService,
    private readonly properties: PropertiesService,
  ) {}

  @Get('me')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.AGENT)
  mine(@CurrentUser() user: AuthUser) {
    return this.agents.getMine(user.id);
  }

  @Patch('me')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.AGENT)
  update(@CurrentUser() user: AuthUser, @Body() dto: UpdateAgentProfileDto) {
    return this.agents.updateMine(user.id, dto);
  }

  @Get('me/files/:fileId')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.AGENT)
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  async openOwnedLogo(
    @CurrentUser() user: AuthUser,
    @Param('fileId', ParseUUIDPipe) fileId: string,
  ) {
    const file = await this.agents.openOwnedLogo(user.id, fileId);

    return new StreamableFile(file.stream, {
      type: file.mimeType,
      disposition: contentDisposition('inline', file.originalName),
    });
  }

  @Post('me/logo')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.AGENT)
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: 5 * 1024 * 1024 } }),
  )
  uploadLogo(
    @CurrentUser() user: AuthUser,
    @UploadedFile() file: { buffer: Buffer; originalname?: string } | undefined,
  ) {
    if (!file?.buffer) {
      throw new BadRequestException('File is required');
    }

    return this.agents.uploadLogo(user.id, file);
  }

  @Post('me/cover')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.AGENT)
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: 5 * 1024 * 1024 } }),
  )
  uploadCover(
    @CurrentUser() user: AuthUser,
    @UploadedFile() file: { buffer: Buffer; originalname?: string } | undefined,
  ) {
    if (!file?.buffer) {
      throw new BadRequestException('File is required');
    }

    return this.agents.uploadCover(user.id, file);
  }

  @Delete('me/cover')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.AGENT)
  removeCover(@CurrentUser() user: AuthUser) {
    return this.agents.removeCover(user.id);
  }

  @Get('me/showcase')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.AGENT)
  myShowcase(@CurrentUser() user: AuthUser) {
    return this.agents.getOwnedShowcase(user.id);
  }

  @Put('me/showcase')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.AGENT)
  replaceShowcase(
    @CurrentUser() user: AuthUser,
    @Body() dto: ReplaceAgentShowcaseDto,
  ) {
    return this.agents.replaceShowcase(user.id, dto.propertyIds);
  }

  @Delete('me/showcase/:propertyId')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.AGENT)
  removeShowcaseProperty(
    @CurrentUser() user: AuthUser,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
  ) {
    return this.agents.removeShowcaseProperty(user.id, propertyId);
  }

  @Get()
  list(@Query() query: ListPublicAgentsQueryDto) {
    return this.agents.listPublic(query);
  }

  @Get(':slug/properties')
  @UseGuards(OptionalJwtAuthGuard)
  listProperties(
    @OptionalUser() user: AuthUser | undefined,
    @Param('slug') slug: string,
    @Query() query: ListPublicPropertiesQueryDto,
  ) {
    return this.properties.listPublicForAgent(slug, query, user?.id);
  }

  @Get(':slug/showcase')
  @UseGuards(OptionalJwtAuthGuard)
  async showcase(
    @OptionalUser() user: AuthUser | undefined,
    @Param('slug') slug: string,
  ) {
    const propertyIds = await this.agents.getPublicShowcaseIds(slug);

    return {
      items: await this.properties.presentPublicCards(propertyIds, user?.id),
    };
  }

  @Get(':slug')
  bySlug(@Param('slug') slug: string) {
    return this.agents.getPublicBySlug(slug);
  }
}
