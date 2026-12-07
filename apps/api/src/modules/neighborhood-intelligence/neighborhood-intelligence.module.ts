import { Module } from '@nestjs/common';

import { PrismaModule } from '../../database/prisma/prisma.module';
import { AuthModule } from '../auth/auth.module';

import { NeighborhoodIntelligenceController } from './neighborhood-intelligence.controller';
import { NeighborhoodIntelligenceService } from './neighborhood-intelligence.service';
import { PoiService } from './poi/poi.service';
import { DemographicsService } from './demographics/demographics.service';
import { AnalysisService } from './analysis/analysis.service';

@Module({
  imports: [PrismaModule, AuthModule],
  controllers: [NeighborhoodIntelligenceController],
  providers: [
    NeighborhoodIntelligenceService,
    PoiService,
    DemographicsService,
    AnalysisService,
  ],
  exports: [NeighborhoodIntelligenceService],
})
export class NeighborhoodIntelligenceModule {}
