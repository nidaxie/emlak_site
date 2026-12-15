import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../database/prisma/prisma.service';

export const POI_CATEGORIES = [
  {
    key: 'POLICE',
    value: 'police',
    label: 'Polis merkezleri',
    group: 'SAFETY',
  },
  {
    key: 'FIRE_STATION',
    value: 'fire_station',
    label: 'İtfaiye istasyonları',
    group: 'SAFETY',
  },
  { key: 'HOSPITAL', value: 'hospital', label: 'Hastaneler', group: 'HEALTH' },
  { key: 'CLINIC', value: 'clinic', label: 'Poliklinikler', group: 'HEALTH' },
  {
    key: 'DOCTORS',
    value: 'doctors',
    label: 'Doktor muayene noktaları',
    group: 'HEALTH',
  },
  { key: 'PHARMACY', value: 'pharmacy', label: 'Eczaneler', group: 'HEALTH' },
  { key: 'SCHOOL', value: 'school', label: 'Okullar', group: 'EDUCATION' },
  {
    key: 'UNIVERSITY',
    value: 'university',
    label: 'Üniversiteler',
    group: 'EDUCATION',
  },
  {
    key: 'KINDERGARTEN',
    value: 'kindergarten',
    label: 'Anaokulları',
    group: 'EDUCATION',
  },
  {
    key: 'GAS_STATION',
    value: 'fuel',
    label: 'Akaryakıt istasyonları',
    group: 'TRANSPORT',
  },
  {
    key: 'EV_CHARGING',
    value: 'charging_station',
    label: 'Elektrikli araç şarj istasyonları',
    group: 'TRANSPORT',
  },
  { key: 'ATM', value: 'atm', label: 'ATM noktaları', group: 'FINANCE' },
  { key: 'BANK', value: 'bank', label: 'Banka şubeleri', group: 'FINANCE' },
  {
    key: 'POST_OFFICE',
    value: 'post_office',
    label: 'PTT şubeleri',
    group: 'PUBLIC_SERVICE',
  },
  {
    key: 'PLACE_OF_WORSHIP',
    value: 'place_of_worship',
    label: 'İbadethaneler',
    group: 'SOCIAL',
  },
  { key: 'LIBRARY', value: 'library', label: 'Kütüphaneler', group: 'SOCIAL' },
  {
    key: 'PUBLIC_SERVICE',
    value: 'public_building',
    label: 'Kamu hizmet noktaları',
    group: 'PUBLIC_SERVICE',
  },
] as const;

@Injectable()
export class PoiService {
  constructor(private readonly prisma: PrismaService) {}

  categories() {
    return {
      total: POI_CATEGORIES.length,
      categories: POI_CATEGORIES,
    };
  }

  async stats() {
    const source = await this.prisma.neighborhoodDataSource.findUnique({
      where: { sourceKey: 'OPENSTREETMAP' },
      select: { id: true, name: true, lastFetchedAt: true },
    });

    if (!source) {
      return {
        source: null,
        total: 0,
        categories: [],
      };
    }

    const [total, grouped] = await Promise.all([
      this.prisma.neighborhoodPoi.count({
        where: { sourceId: source.id, isActive: true },
      }),
      this.prisma.neighborhoodPoi.groupBy({
        by: ['category'],
        where: { sourceId: source.id, isActive: true },
        _count: { id: true },
        orderBy: { category: 'asc' },
      }),
    ]);

    return {
      source: source.name,
      lastFetchedAt: source.lastFetchedAt,
      total,
      categoryCount: grouped.length,
      categories: grouped.map((item) => ({
        category: item.category,
        count: item._count.id,
      })),
    };
  }
}
