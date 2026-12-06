import { Injectable } from '@nestjs/common';

export const POI_CATEGORIES = [
  { key: 'POLICE', label: 'Polis merkezleri', group: 'SAFETY' },
  { key: 'FIRE_STATION', label: 'İtfaiye istasyonları', group: 'SAFETY' },
  { key: 'GAS_STATION', label: 'Akaryakıt istasyonları', group: 'TRANSPORT' },
  { key: 'ATM', label: 'ATM noktaları', group: 'FINANCE' },
  { key: 'BANK', label: 'Banka şubeleri', group: 'FINANCE' },
  { key: 'POST_OFFICE', label: 'PTT şubeleri', group: 'PUBLIC_SERVICE' },
  { key: 'PLACE_OF_WORSHIP', label: 'İbadethaneler', group: 'SOCIAL' },
  { key: 'LIBRARY', label: 'Kütüphaneler', group: 'SOCIAL' },
  { key: 'PUBLIC_SERVICE', label: 'Kamu hizmet noktaları', group: 'PUBLIC_SERVICE' },
  { key: 'EV_CHARGING', label: 'Elektrikli araç şarj istasyonları', group: 'TRANSPORT' },
  { key: 'BICYCLE_INFRASTRUCTURE', label: 'Bisiklet yolları ve parkları', group: 'TRANSPORT' },
  { key: 'PEDESTRIAN_INFRASTRUCTURE', label: 'Yaya altyapısı', group: 'TRANSPORT' },
] as const;

@Injectable()
export class PoiService {
  categories() {
    return {
      total: POI_CATEGORIES.length,
      categories: POI_CATEGORIES,
    };
  }
}
