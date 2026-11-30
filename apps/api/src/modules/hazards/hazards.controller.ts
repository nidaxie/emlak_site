import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { Roles } from '../../common/decorators/roles.decorator';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Role } from '../../generated/prisma/enums';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { AfadService } from './afad.service';
import { HazardsService } from './hazards.service';
import { UsgsService } from './usgs.service';

@Controller('hazards')
export class HazardsController {
  constructor(
    private readonly hazardsService: HazardsService,
    private readonly afadService: AfadService,
    private readonly usgsService: UsgsService,
  ) {}

  @Get('properties/:propertyId')
  getPropertyHazards(
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
  ) {
    return this.hazardsService.getPropertyHazards(propertyId);
  }

  @Post('admin/sync-afad')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  syncAfad() {
    return this.afadService.syncLatestEvents();
  }

  @Post('admin/sync-usgs')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  syncUsgs(
    @Query('startDate') startDate: string,
    @Query('endDate') endDate: string,
  ) {
    return this.usgsService.syncRange(startDate, endDate);
  }
}
