import {
  Body,
  Controller,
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
import { RolesGuard } from '../../common/guards/roles.guard';
import { Role } from '../../generated/prisma/enums';
import { UpdateAgentStatusDto } from '../agents/dto/update-agent-status.dto';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { contentDisposition } from '../storage/file-policy';
import { DevelopersService } from './developers.service';
import { ListAdminDevelopersQueryDto } from './dto/list-developers-query.dto';
import { AgentSummaryQueryDto } from '../agents/dto/agent-summary-query.dto';

@Controller('admin/developers')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.ADMIN)
export class AdminDevelopersController {
  constructor(private readonly developers: DevelopersService) {}

  @Get()
  list(@Query() query: ListAdminDevelopersQueryDto) {
    return this.developers.listForAdmin(query);
  }

  @Get('summary')
  summary(@Query() query: AgentSummaryQueryDto) {
    return this.developers.summary(query);
  }

  @Get(':id')
  detail(@Param('id', ParseUUIDPipe) id: string) {
    return this.developers.getForAdmin(id);
  }

  @Get(':id/files/:fileId')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  async openFile(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('fileId', ParseUUIDPipe) fileId: string,
  ) {
    const file = await this.developers.openAdminFile(id, fileId);

    return new StreamableFile(file.stream, {
      type: file.mimeType,
      disposition: contentDisposition('inline', file.originalName),
    });
  }

  // Same body as the agent status endpoint: { isActive, reason }.
  @Patch(':id/status')
  setStatus(
    @CurrentUser() admin: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateAgentStatusDto,
  ) {
    return this.developers.setActive(id, dto.isActive, dto.reason, admin.id);
  }
}
