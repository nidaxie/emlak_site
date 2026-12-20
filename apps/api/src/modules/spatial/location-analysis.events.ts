import { Injectable } from '@nestjs/common';
import { EventEmitter } from 'node:events';
import type { SubjectKind } from './location-subject.service';

export type LocationAnalysisTrigger =
  | 'PUBLISHED'
  | 'LOCATION_CONFIRMED'
  | 'STATUS_ACTIVATED'
  | 'ADMIN_RECOMPUTE'
  | 'BACKFILL';

export type LocationAnalysisRequest = {
  kind: SubjectKind;
  id: string;
  trigger: LocationAnalysisTrigger;
};

// Hafif süreç içi olay yolu: ilan/proje servisleri işlem tamamlandıktan sonra
// "analiz istendi" olayı yayar; analiz modülleri (deprem, ileride Güvenli
// Muhit) dinler. Yayınlama akışı dinleyicileri beklemez ve onların
// hatalarından etkilenmez. Yeni bir bağımlılık veya kuyruk altyapısı
// gerektirmez; süreç yeniden başlarsa kaçan istekler okuma anında bayat
// kayıt olarak yakalanır ve yeniden hesaplanır.
@Injectable()
export class LocationAnalysisEvents {
  private readonly emitter = new EventEmitter();

  request(kind: SubjectKind, id: string, trigger: LocationAnalysisTrigger) {
    const payload: LocationAnalysisRequest = { kind, id, trigger };
    // Bir sonraki tura bırak: çağıranın yanıtı gecikmez.
    setImmediate(() => {
      for (const listener of this.emitter.listeners('requested')) {
        try {
          (listener as (r: LocationAnalysisRequest) => void)(payload);
        } catch {
          // Dinleyiciler kendi hatalarını kaydeder; yayıncı etkilenmez.
        }
      }
    });
  }

  onRequested(listener: (request: LocationAnalysisRequest) => void) {
    this.emitter.on('requested', listener);
    return () => this.emitter.off('requested', listener);
  }
}
