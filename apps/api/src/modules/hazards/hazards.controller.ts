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
import { OptionalUser } from '../../common/decorators/optional-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Role } from '../../generated/prisma/enums';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { OptionalJwtAuthGuard } from '../auth/optional-jwt-auth.guard';
import { AfadService } from './afad.service';
import {
  AdminMapEventsDto,
  AdminMapFaultsDto,
} from './dto/admin-earthquake-map.dto';
import { EarthquakeHistoryQueryDto } from './dto/earthquake-history-query.dto';
import { ListEarthquakeAnalysesDto } from './dto/list-earthquake-analyses.dto';
import { RecomputeEarthquakeAnalysisDto } from './dto/recompute-earthquake-analysis.dto';
import { EarthquakeAdminMapService } from './earthquake-admin-map.service';
import { EarthquakePublicationGuard } from './earthquake-publication.guard';
import { EarthquakeAnalysisService } from './earthquake-analysis.service';
import { HazardsService } from './hazards.service';
import { UsgsService } from './usgs.service';

// Kamuya açık uç noktalar: kayıt kamuya açıksa herkes; değilse yalnız sahibi
// ve ADMIN (OptionalJwtAuthGuard ile token varsa kullanıcı tanınır). Diğer
// durumlarda 404 (varlık sızdırılmaz).
@Controller('hazards')
export class HazardsController {
  constructor(
    private readonly hazardsService: HazardsService,
    private readonly earthquake: EarthquakeAnalysisService,
    private readonly afadService: AfadService,
    private readonly usgsService: UsgsService,
    private readonly adminMap: EarthquakeAdminMapService,
  ) {}

  @Get('sources')
  @UseGuards(EarthquakePublicationGuard)
  getSources() {
    return this.earthquake.getSources();
  }

  @Get('properties/:propertyId')
  @UseGuards(EarthquakePublicationGuard, OptionalJwtAuthGuard)
  getPropertyHazards(
    @OptionalUser() user: AuthUser | undefined,
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
  ) {
    return this.hazardsService.getPropertyHazards(propertyId, user);
  }

  @Get('properties/:id/earthquake-analysis')
  @UseGuards(EarthquakePublicationGuard, OptionalJwtAuthGuard)
  propertyAnalysis(
    @OptionalUser() user: AuthUser | undefined,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.earthquake.getAnalysis('property', id, user, 'summary');
  }

  @Get('properties/:id/earthquake-analysis/details')
  @UseGuards(EarthquakePublicationGuard, OptionalJwtAuthGuard)
  propertyAnalysisDetails(
    @OptionalUser() user: AuthUser | undefined,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.earthquake.getAnalysis('property', id, user, 'details');
  }

  @Get('properties/:id/earthquake-analysis/map')
  @UseGuards(EarthquakePublicationGuard, OptionalJwtAuthGuard)
  propertyAnalysisMap(
    @OptionalUser() user: AuthUser | undefined,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.earthquake.getMap('property', id, user);
  }

  @Get('properties/:id/earthquake-analysis/history')
  @UseGuards(EarthquakePublicationGuard, OptionalJwtAuthGuard)
  propertyAnalysisHistory(
    @OptionalUser() user: AuthUser | undefined,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: EarthquakeHistoryQueryDto,
  ) {
    return this.earthquake.getHistory('property', id, user, query);
  }

  @Get('properties/:id/earthquake-analysis/status')
  @UseGuards(EarthquakePublicationGuard, OptionalJwtAuthGuard)
  propertyAnalysisStatus(
    @OptionalUser() user: AuthUser | undefined,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.earthquake.getStatus('property', id, user);
  }

  @Get('projects/:id/earthquake-analysis')
  @UseGuards(EarthquakePublicationGuard, OptionalJwtAuthGuard)
  projectAnalysis(
    @OptionalUser() user: AuthUser | undefined,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.earthquake.getAnalysis('project', id, user, 'summary');
  }

  @Get('projects/:id/earthquake-analysis/details')
  @UseGuards(EarthquakePublicationGuard, OptionalJwtAuthGuard)
  projectAnalysisDetails(
    @OptionalUser() user: AuthUser | undefined,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.earthquake.getAnalysis('project', id, user, 'details');
  }

  @Get('projects/:id/earthquake-analysis/map')
  @UseGuards(EarthquakePublicationGuard, OptionalJwtAuthGuard)
  projectAnalysisMap(
    @OptionalUser() user: AuthUser | undefined,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.earthquake.getMap('project', id, user);
  }

  @Get('projects/:id/earthquake-analysis/history')
  @UseGuards(EarthquakePublicationGuard, OptionalJwtAuthGuard)
  projectAnalysisHistory(
    @OptionalUser() user: AuthUser | undefined,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: EarthquakeHistoryQueryDto,
  ) {
    return this.earthquake.getHistory('project', id, user, query);
  }

  @Get('projects/:id/earthquake-analysis/status')
  @UseGuards(EarthquakePublicationGuard, OptionalJwtAuthGuard)
  projectAnalysisStatus(
    @OptionalUser() user: AuthUser | undefined,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.earthquake.getStatus('project', id, user);
  }

  @Get('admin/earthquake-analysis/stats')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  adminStats() {
    return this.earthquake.adminStats();
  }

  @Get('admin/earthquake-analysis/analyses')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  adminAnalyses(@Query() query: ListEarthquakeAnalysesDto) {
    return this.earthquake.adminList(query);
  }

  @Get('admin/earthquake-map/events')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  adminMapEvents(@Query() query: AdminMapEventsDto) {
    return this.adminMap.events(query);
  }

  @Get('admin/earthquake-map/faults')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  adminMapFaults(@Query() query: AdminMapFaultsDto) {
    return this.adminMap.faults(query);
  }

  @Get('admin/earthquake-map/subjects')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  adminMapSubjects() {
    return this.adminMap.subjects();
  }

  @Post('admin/earthquake-analysis/recompute')
  @HttpCode(200)
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  recompute(@Body() body: RecomputeEarthquakeAnalysisDto) {
    return this.earthquake.backfill(body);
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
