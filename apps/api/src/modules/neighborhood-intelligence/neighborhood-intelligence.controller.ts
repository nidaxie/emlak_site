import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import type { AuthUser } from '../../common/auth/auth-user';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { Role } from '../../generated/prisma/client';

import { DemographicsService } from './demographics/demographics.service';
import { AdminServicePointsDto } from './dto/admin-service-points.dto';
import { ListNeighborhoodAnalysesDto } from './dto/list-neighborhood-analyses.dto';
import { RecomputeNeighborhoodDto } from './dto/recompute-neighborhood.dto';
import { LocationNeighborhoodService } from './location-neighborhood.service';
import { NeighborhoodAdminMapService } from './neighborhood-admin-map.service';
import { NeighborhoodIndexService } from './neighborhood-index.service';
import { NeighborhoodIntelligenceService } from './neighborhood-intelligence.service';
import { NeighborhoodRecomputeService } from './neighborhood-recompute.service';
import { PoiService } from './poi/poi.service';

@Controller('neighborhood-intelligence')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.ADMIN)
export class NeighborhoodIntelligenceController {
  constructor(
    private readonly intelligence: NeighborhoodIntelligenceService,
    private readonly poiService: PoiService,
    private readonly index: NeighborhoodIndexService,
    private readonly locations: LocationNeighborhoodService,
    private readonly recomputation: NeighborhoodRecomputeService,
    private readonly adminMap: NeighborhoodAdminMapService,
    private readonly demographics: DemographicsService,
  ) {}

  @Get('admin/summary')
  async summary() {
    const [summary, locationAnalyses] = await Promise.all([
      this.index.adminSummary(),
      this.locations.stats(),
    ]);
    return { ...summary, locationAnalyses };
  }

  @Get('admin/neighborhoods')
  neighborhoods(@Query() query: ListNeighborhoodAnalysesDto) {
    return this.index.adminList(query);
  }

  @Get('admin/neighborhoods/:id')
  neighborhoodDetail(@Param('id', ParseUUIDPipe) id: string) {
    return this.index.adminDetail(id);
  }

  @Get('admin/service-points')
  servicePoints(@Query() query: AdminServicePointsDto) {
    return this.adminMap.servicePoints(query);
  }

  @Get('admin/demographics')
  districtDemographics() {
    return this.demographics.adminOverview();
  }

  @Get('admin/recompute')
  recomputeStatus() {
    return this.recomputation.current();
  }

  @Post('admin/recompute')
  @HttpCode(200)
  recompute(
    @CurrentUser() user: AuthUser,
    @Body() body: RecomputeNeighborhoodDto,
  ) {
    return this.recomputation.request(user.id, body);
  }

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
