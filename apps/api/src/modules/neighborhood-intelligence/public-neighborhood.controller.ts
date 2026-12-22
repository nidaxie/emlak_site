import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Query,
  UseGuards,
} from '@nestjs/common';
import type { AuthUser } from '../../common/auth/auth-user';
import { OptionalUser } from '../../common/decorators/optional-user.decorator';
import { OptionalJwtAuthGuard } from '../auth/optional-jwt-auth.guard';
import { DemographicsService } from './demographics/demographics.service';
import { NearbyServicesDto } from './dto/nearby-services.dto';
import { LocationNeighborhoodService } from './location-neighborhood.service';
import { NeighborhoodIndexService } from './neighborhood-index.service';
import { NeighborhoodPublicationGuard } from './neighborhood-publication.guard';

// Kamuya açık Güvenli Muhit uçları. İlan/proje kamuya açıksa herkes; değilse
// yalnız sahibi ve ADMIN görür, diğerleri 404 alır (varlık sızdırılmaz).
@Controller('neighborhood-intelligence')
@UseGuards(NeighborhoodPublicationGuard, OptionalJwtAuthGuard)
export class PublicNeighborhoodController {
  constructor(
    private readonly locations: LocationNeighborhoodService,
    private readonly index: NeighborhoodIndexService,
    private readonly demographics: DemographicsService,
  ) {}

  @Get('neighborhoods/:id')
  neighborhood(@Param('id', ParseUUIDPipe) id: string) {
    return this.index.getPublic(id);
  }

  /** Aşama 2: mahallenin bağlı olduğu İLÇE düzeyi demografi (bilgi amaçlı). */
  @Get('neighborhoods/:id/district-demographics')
  districtDemographics(@Param('id', ParseUUIDPipe) id: string) {
    return this.demographics.forNeighborhood(id);
  }

  @Get('properties/:propertyId')
  property(
    @OptionalUser() user: AuthUser | undefined,
    @Param('propertyId', ParseUUIDPipe) id: string,
  ) {
    return this.locations.getAnalysis('property', id, user);
  }

  @Get('properties/:propertyId/status')
  propertyStatus(
    @OptionalUser() user: AuthUser | undefined,
    @Param('propertyId', ParseUUIDPipe) id: string,
  ) {
    return this.locations.getStatus('property', id, user);
  }

  @Get('properties/:propertyId/services')
  propertyServices(
    @OptionalUser() user: AuthUser | undefined,
    @Param('propertyId', ParseUUIDPipe) id: string,
    @Query() query: NearbyServicesDto,
  ) {
    return this.locations.getServices('property', id, user, query);
  }

  /** Aşama 2: endekse katılmayan bilgi amaçlı yakın hizmetler. */
  @Get('properties/:propertyId/informational-services')
  propertyInformationalServices(
    @OptionalUser() user: AuthUser | undefined,
    @Param('propertyId', ParseUUIDPipe) id: string,
  ) {
    return this.locations.getInformationalServices('property', id, user);
  }

  @Get('projects/:projectId')
  project(
    @OptionalUser() user: AuthUser | undefined,
    @Param('projectId', ParseUUIDPipe) id: string,
  ) {
    return this.locations.getAnalysis('project', id, user);
  }

  @Get('projects/:projectId/status')
  projectStatus(
    @OptionalUser() user: AuthUser | undefined,
    @Param('projectId', ParseUUIDPipe) id: string,
  ) {
    return this.locations.getStatus('project', id, user);
  }

  @Get('projects/:projectId/services')
  projectServices(
    @OptionalUser() user: AuthUser | undefined,
    @Param('projectId', ParseUUIDPipe) id: string,
    @Query() query: NearbyServicesDto,
  ) {
    return this.locations.getServices('project', id, user, query);
  }

  /** Aşama 2: endekse katılmayan bilgi amaçlı yakın hizmetler. */
  @Get('projects/:projectId/informational-services')
  projectInformationalServices(
    @OptionalUser() user: AuthUser | undefined,
    @Param('projectId', ParseUUIDPipe) id: string,
  ) {
    return this.locations.getInformationalServices('project', id, user);
  }
}
