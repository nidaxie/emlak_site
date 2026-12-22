import { Module } from '@nestjs/common';

import { PrismaModule } from '../../database/prisma/prisma.module';
import { AuthModule } from '../auth/auth.module';

import { AuditModule } from '../audit/audit.module';
import { LocationNeighborhoodService } from './location-neighborhood.service';
import { NeighborhoodAdminMapService } from './neighborhood-admin-map.service';
import { NeighborhoodDataVersionService } from './neighborhood-data-version.service';
import { NeighborhoodIndexService } from './neighborhood-index.service';
import { NeighborhoodIntelligenceController } from './neighborhood-intelligence.controller';
import { NeighborhoodIntelligenceService } from './neighborhood-intelligence.service';
import { NeighborhoodRecomputeService } from './neighborhood-recompute.service';
import { PublicNeighborhoodController } from './public-neighborhood.controller';
import { PoiService } from './poi/poi.service';
import { DemographicsService } from './demographics/demographics.service';
import { AnalysisService } from './analysis/analysis.service';
import { EvChargingSyncService } from './ev-charging/ev-charging-sync.service';

@Module({
  imports: [PrismaModule, AuthModule, AuditModule],
  controllers: [
    NeighborhoodIntelligenceController,
    PublicNeighborhoodController,
  ],
  providers: [
    NeighborhoodAdminMapService,
    NeighborhoodIntelligenceService,
    PoiService,
    DemographicsService,
    AnalysisService,
    NeighborhoodDataVersionService,
    NeighborhoodIndexService,
    LocationNeighborhoodService,
    NeighborhoodRecomputeService,
    // Aşama 2: varsayılan kapalı (EV_CHARGING_SYNC_ENABLED).
    EvChargingSyncService,
  ],
  exports: [
    NeighborhoodIntelligenceService,
    LocationNeighborhoodService,
    NeighborhoodIndexService,
  ],
})
export class NeighborhoodIntelligenceModule {}
