import { Injectable } from '@nestjs/common';

@Injectable()
export class AnalysisService {
  status() {
    return {
      module: 'NEIGHBORHOOD_INTELLIGENCE',
      status: 'INITIALIZED',
      dataAvailable: false,
      message: 'Analiz için doğrulanmış mahalle verileri bekleniyor.',
    };
  }
}
