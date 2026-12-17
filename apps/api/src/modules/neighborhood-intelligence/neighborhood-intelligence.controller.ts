import { Controller, Get, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { Role } from '../../generated/prisma/client';

import { NeighborhoodIntelligenceService } from './neighborhood-intelligence.service';
import { PoiService } from './poi/poi.service';

@Controller('neighborhood-intelligence')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.ADMIN)
export class NeighborhoodIntelligenceController {
  constructor(
    private readonly intelligence: NeighborhoodIntelligenceService,
    private readonly poiService: PoiService,
  ) {}

  @Get('boundaries')
  boundaries() {
    return this.intelligence.boundaries();
  }

  @Get()
  overview() {
    return this.intelligence.overview();
  }

  @Get('poi/categories')
  poiCategories() {
    return this.poiService.categories();
  }

  @Get('poi/stats')
  poiStats() {
    return this.poiService.stats();
  }

  @Get('demographics/categories')
  demographicsCategories() {
    return this.intelligence.overview().modules.demographics;
  }

  @Get('analysis/status')
  analysisStatus() {
    return this.intelligence.overview().modules.analysis;
  }
}
