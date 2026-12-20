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
  ) {}

  @Get('neighborhoods/:id')
  neighborhood(@Param('id', ParseUUIDPipe) id: string) {
    return this.index.getPublic(id);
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
}
