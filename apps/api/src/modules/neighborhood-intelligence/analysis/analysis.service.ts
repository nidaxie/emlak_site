import { Injectable } from '@nestjs/common';
import { LOCATION_ACCESS_ALGORITHM_VERSION } from './access-presentation';
import { ALGORITHM_VERSION } from './service-access-scoring';

@Injectable()
export class AnalysisService {
  status() {
    return {
      module: 'NEIGHBORHOOD_INTELLIGENCE',
      status: 'ACTIVE',
      algorithmVersion: ALGORITHM_VERSION,
      locationAlgorithmVersion: LOCATION_ACCESS_ALGORITHM_VERSION,
      message:
        'Kapsama, sürüm ve durum sayıları GET /neighborhood-intelligence/admin/summary ucundadır.',
    };
  }
}
