import { Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { PrismaService } from '../../database/prisma/prisma.service';
import {
  BOUNDARY_TOLERANCE_M,
  LOCATION_ACCESS_ALGORITHM_VERSION,
  RADII_M,
} from './analysis/access-presentation';
import {
  ACCESS_CLASSES,
  ALGORITHM_VERSION,
  CATEGORY_WEIGHTS,
  SERVICE_TYPES,
} from './analysis/service-access-scoring';

type ComponentRow = {
  component: string;
  revision: string;
  checksum: string | null;
  itemCount: number | null;
  changedAt: Date;
};

export type NeighborhoodDataSnapshot = {
  /** Mahalle endeksi ve konum analizinin ortak veri sürümü. */
  dataVersion: string;
  algorithmVersion: string;
  locationAlgorithmVersion: string;
  configChecksum: string;
  components: Array<{
    component: string;
    checksum: string;
    itemCount: number;
    changedAt: Date;
  }>;
};

const sha = (value: unknown) =>
  createHash('sha256').update(JSON.stringify(value)).digest('hex');

/** Eşik, ağırlık, sınıf veya kapsama kuralı değişirse sürüm de değişir. */
export const CONFIG_CHECKSUM = sha([
  SERVICE_TYPES,
  CATEGORY_WEIGHTS,
  ACCESS_CLASSES,
  RADII_M,
  BOUNDARY_TOLERANCE_M,
]).slice(0, 16);

// Mahalle verisinin sürümü: sınırlar, örnekleme (yerleşim) girdisi, kanonik
// hizmet noktaları + kategori eşlemesi ve algoritma yapılandırması. Kaynak
// tablolardaki trigger'lar bileşen revizyonunu artırır; içerik özeti yalnız
// revizyon değiştiğinde hesaplanır (pilot ~1 sn), diğer okumalar 3 satırlıktır.
// K-Means modeli puanı etkilemediği için bu sürüme girmez; profilin kendi
// modelVersion alanı vardır.
@Injectable()
export class NeighborhoodDataVersionService {
  private refreshing: Promise<void> | null = null;

  constructor(private readonly prisma: PrismaService) {}

  async snapshot(): Promise<NeighborhoodDataSnapshot> {
    let rows = await this.read();
    if (rows.some((r) => r.checksum === null)) {
      this.refreshing ??= this.refresh().finally(() => {
        this.refreshing = null;
      });
      await this.refreshing;
      rows = await this.read();
      // Özet alınırken yeni bir aktarım bittiyse bir kez daha hesapla.
      if (rows.some((r) => r.checksum === null)) {
        await this.refresh();
        rows = await this.read();
      }
    }
    if (rows.length === 0 || rows.some((r) => r.checksum === null)) {
      throw new Error('neighborhood data components are not ready');
    }
    return {
      dataVersion: `nbv-${sha([
        CONFIG_CHECKSUM,
        rows.map((r) => [r.component, r.checksum]),
      ]).slice(0, 16)}`,
      algorithmVersion: ALGORITHM_VERSION,
      locationAlgorithmVersion: LOCATION_ACCESS_ALGORITHM_VERSION,
      configChecksum: CONFIG_CHECKSUM,
      components: rows.map((r) => ({
        component: r.component,
        checksum: r.checksum as string,
        itemCount: r.itemCount ?? 0,
        changedAt: r.changedAt,
      })),
    };
  }

  /** Ortak yaşam döngüsünün (location_analyses) kullandığı sürüm çifti. */
  locationVersions(snapshot: NeighborhoodDataSnapshot) {
    return {
      algorithmVersion: snapshot.locationAlgorithmVersion,
      dataVersion: snapshot.dataVersion,
    };
  }

  private read() {
    return this.prisma.$queryRaw<ComponentRow[]>`
      SELECT c.component, c.revision::text AS revision, c."changedAt",
        k.checksum, k."itemCount"
      FROM neighborhood_data_components c
      LEFT JOIN neighborhood_data_checksums k
        ON k.component = c.component AND k.revision = c.revision
      ORDER BY c.component
    `;
  }

  // Revizyon ve içerik tek ifadede (aynı anlık görüntü) okunur: henüz
  // tamamlanmamış bir aktarım, bittiğinde revizyonu artırıp özeti düşürür.
  private async refresh() {
    await this.prisma.$executeRaw`
      INSERT INTO neighborhood_data_checksums (component, revision, checksum, "itemCount", "checkedAt")
      SELECT c.component, c.revision, k.checksum, k."itemCount", now()
      FROM neighborhood_data_components c
      CROSS JOIN LATERAL neighborhood_component_checksum(c.component) k
      WHERE NOT EXISTS (SELECT 1 FROM neighborhood_data_checksums o
        WHERE o.component = c.component AND o.revision = c.revision)
      ON CONFLICT (component) DO UPDATE SET revision = EXCLUDED.revision,
        checksum = EXCLUDED.checksum, "itemCount" = EXCLUDED."itemCount",
        "checkedAt" = now()
      WHERE neighborhood_data_checksums.revision < EXCLUDED.revision
    `;
  }
}
