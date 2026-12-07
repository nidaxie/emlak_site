import { Injectable } from '@nestjs/common';
import { PoiService } from './poi/poi.service';
import { DemographicsService } from './demographics/demographics.service';
import { AnalysisService } from './analysis/analysis.service';

@Injectable()
export class NeighborhoodIntelligenceService {
  constructor(
    private readonly poi: PoiService,
    private readonly demographics: DemographicsService,
    private readonly analysis: AnalysisService,
  ) {}

  overview() {
    return {
      name: 'YUVA Neighborhood Intelligence',
      version: '1.0.0',
      modules: {
        poi: this.poi.categories(),
        demographics: this.demographics.categories(),
        analysis: this.analysis.status(),
      },
    };
  }
}
