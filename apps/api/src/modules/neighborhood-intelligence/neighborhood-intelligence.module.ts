import { Module } from '@nestjs/common';

import { PrismaModule } from '../../database/prisma/prisma.module';
import { AuthModule } from '../auth/auth.module';

import { AuditModule } from '../audit/audit.module';
import { LocationNeighborhoodService } from './location-neighborhood.service';
import { NeighborhoodDataVersionService } from './neighborhood-data-version.service';
import { NeighborhoodIndexService } from './neighborhood-index.service';
import { NeighborhoodIntelligenceController } from './neighborhood-intelligence.controller';
import { NeighborhoodIntelligenceService } from './neighborhood-intelligence.service';
import { NeighborhoodRecomputeService } from './neighborhood-recompute.service';
import { PublicNeighborhoodController } from './public-neighborhood.controller';
import { PoiService } from './poi/poi.service';
import { DemographicsService } from './demographics/demographics.service';
import { AnalysisService } from './analysis/analysis.service';

@Module({
  imports: [PrismaModule, AuthModule, AuditModule],
  controllers: [
    NeighborhoodIntelligenceController,
    PublicNeighborhoodController,
  ],
  providers: [
    NeighborhoodIntelligenceService,
    PoiService,
    DemographicsService,
    AnalysisService,
    NeighborhoodDataVersionService,
    NeighborhoodIndexService,
    LocationNeighborhoodService,
    NeighborhoodRecomputeService,
  ],
  exports: [
    NeighborhoodIntelligenceService,
    LocationNeighborhoodService,
    NeighborhoodIndexService,
  ],
})
export class NeighborhoodIntelligenceModule {}
