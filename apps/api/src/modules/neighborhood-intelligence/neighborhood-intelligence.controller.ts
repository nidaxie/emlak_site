import { Controller, Get } from '@nestjs/common';
import { NeighborhoodIntelligenceService } from './neighborhood-intelligence.service';

@Controller('neighborhood-intelligence')
export class NeighborhoodIntelligenceController {
  constructor(
    private readonly intelligence: NeighborhoodIntelligenceService,
  ) {}

  @Get()
  overview() {
    return this.intelligence.overview();
  }

  @Get('poi/categories')
  poiCategories() {
    return this.intelligence.overview().modules.poi;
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
