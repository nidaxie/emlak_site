import { Global, Module } from '@nestjs/common';
import { PrismaModule } from '../../database/prisma/prisma.module';
import { LocationAnalysisEvents } from './location-analysis.events';
import { LocationAnalysisService } from './location-analysis.service';
import { LocationSubjectService } from './location-subject.service';
import { SpatialQueryService } from './spatial-query.service';

// Ortak konumsal analiz altyapısı (FAZ 6 Paket 2). Deprem analizi ve FAZ 7
// Güvenli Muhit aynı konu okuma, koordinat doğrulama, mahalle eşleştirme ve
// analiz yaşam döngüsünü kullanır; algoritmalar kendi modüllerindedir.
// Global: ilan/proje servisleri olay yayıcıyı döngüsel import olmadan alır.
@Global()
@Module({
  imports: [PrismaModule],
  providers: [
    LocationAnalysisEvents,
    LocationAnalysisService,
    LocationSubjectService,
    SpatialQueryService,
  ],
  exports: [
    LocationAnalysisEvents,
    LocationAnalysisService,
    LocationSubjectService,
    SpatialQueryService,
  ],
})
export class SpatialModule {}
