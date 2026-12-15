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
import type { AuthUser } from '../../common/auth/auth-user';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { ModerationReasonDto } from '../../common/dto/moderation-reason.dto';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Role } from '../../generated/prisma/enums';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { contentDisposition } from '../storage/file-policy';
import { ListAdminProjectsQueryDto } from './dto/list-projects-query.dto';
import { UpdateProjectModerationDto } from './dto/project-status.dto';
import { ProjectsService } from './projects.service';
import { AgentSummaryQueryDto } from '../agents/dto/agent-summary-query.dto';

@Controller('admin/projects')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.ADMIN)
export class AdminProjectsController {
  constructor(private readonly projects: ProjectsService) {}

  @Get()
  list(@Query() query: ListAdminProjectsQueryDto) {
    return this.projects.listForAdmin(query);
  }

  @Get('summary')
  summary(@Query() query: AgentSummaryQueryDto) {
    return this.projects.summary(query);
  }

  @Get(':id')
  detail(@Param('id', ParseUUIDPipe) id: string) {
    return this.projects.getForAdmin(id);
  }

  @Get(':id/files/:fileId')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  async openFile(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('fileId', ParseUUIDPipe) fileId: string,
  ) {
    const file = await this.projects.openAdminFile(id, fileId);

    return new StreamableFile(file.stream, {
      type: file.mimeType,
      disposition: contentDisposition('inline', file.originalName),
    });
  }

  @Patch(':id/moderation')
  moderate(
    @CurrentUser() admin: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateProjectModerationDto,
  ) {
    return this.projects.moderate(
      admin.id,
      id,
      dto.moderationStatus,
      dto.reason,
    );
  }

  @Delete(':id')
  remove(
    @CurrentUser() admin: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ModerationReasonDto,
  ) {
    return this.projects.removeForAdmin(admin.id, id, dto.reason);
  }
}
