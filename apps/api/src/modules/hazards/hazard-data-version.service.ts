import { Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { PrismaService } from '../../database/prisma/prisma.service';
import { EARTHQUAKE_ALGORITHM_VERSION } from './earthquake-score';

export type ReferenceDistribution = {
  id: string;
  code: string;
  sampleCount: number;
  gridSpacingM: number;
  samplingMethod: string;
  boundaryDataset: string;
  valuesChecksum: string;
  metadata: Record<string, unknown> | null;
};

export type HazardDataSnapshot = {
  dataVersion: string;
  algorithmVersion: string;
  reference: ReferenceDistribution | null;
  catalog: {
    canonicalEvents: number;
    firstEventAt: Date | null;
    lastEventAt: Date | null;
    lastPreprocessedAt: Date | null;
  };
  faults: { segments: number; lastImportedAt: Date | null };
  sources: Array<{
    code: string;
    name: string;
    datasetVersion: string | null;
    sourceUrl: string | null;
    licenseText: string | null;
    retrievedAt: Date | null;
    checksum: string | null;
  }>;
};

const CACHE_MS = 60_000;

// Analiz girdilerinin sürümü. TDTH/MTA/katalog kaynak sürümleri, etkin
// referans dağılımı ve kanonik deprem kataloğunun anlık görüntüsü (sayı, son
// olay, son ön işleme) birlikte özetlenir. Herhangi biri değişirse
// dataVersion değişir ve kayıtlı analizler okuma anında bayat sayılır.
@Injectable()
export class HazardDataVersionService {
  private cached: { at: number; value: HazardDataSnapshot } | null = null;
  private loading: Promise<HazardDataSnapshot> | null = null;

  constructor(private readonly prisma: PrismaService) {}

  async snapshot(options: { refresh?: boolean } = {}) {
    if (
      !options.refresh &&
      this.cached &&
      Date.now() - this.cached.at < CACHE_MS
    ) {
      return this.cached.value;
    }
    if (!this.loading) {
      this.loading = this.load()
        .then((value) => {
          this.cached = { at: Date.now(), value };
          return value;
        })
        .finally(() => {
          this.loading = null;
        });
    }
    return this.loading;
  }

  invalidate() {
    this.cached = null;
  }

  private async load(): Promise<HazardDataSnapshot> {
    const [sources, references, catalogRows, faultRows] = await Promise.all([
      this.prisma.$queryRaw<HazardDataSnapshot['sources']>`
        SELECT code, name, "datasetVersion", "sourceUrl", "licenseText", "retrievedAt", checksum
        FROM hazard_data_sources ORDER BY code
      `,
      this.prisma.$queryRaw<ReferenceDistribution[]>`
        SELECT id::text, code, "sampleCount", "gridSpacingM", "samplingMethod",
          "boundaryDataset", "valuesChecksum", metadata
        FROM hazard_reference_distributions
        WHERE parameter = 'PGA' AND "returnPeriodYears" = 475 AND "isActive"
      `,
      this.prisma.$queryRaw<
        Array<{
          n: number;
          first: Date | null;
          last: Date | null;
          prep: Date | null;
        }>
      >`
        SELECT count(*)::int AS n, min("occurredAt") AS first,
          max("occurredAt") AS last, max("preprocessedAt") AS prep
        FROM earthquake_events WHERE "isCanonical"
      `,
      this.prisma.$queryRaw<Array<{ n: number; last: Date | null }>>`
        SELECT count(*)::int AS n, max("updatedAt") AS last FROM fault_segments
      `,
    ]);
    const reference = references[0] ?? null;
    const catalog = {
      canonicalEvents: catalogRows[0]?.n ?? 0,
      firstEventAt: catalogRows[0]?.first ?? null,
      lastEventAt: catalogRows[0]?.last ?? null,
      lastPreprocessedAt: catalogRows[0]?.prep ?? null,
    };
    const faults = {
      segments: faultRows[0]?.n ?? 0,
      lastImportedAt: faultRows[0]?.last ?? null,
    };
    const material = JSON.stringify({
      sources: sources.map((s) => [s.code, s.datasetVersion, s.checksum]),
      reference: reference ? [reference.code, reference.valuesChecksum] : null,
      catalog: [
        catalog.canonicalEvents,
        catalog.lastEventAt?.toISOString() ?? null,
        catalog.lastPreprocessedAt?.toISOString() ?? null,
      ],
      faults: [faults.segments, faults.lastImportedAt?.toISOString() ?? null],
    });
    const dataVersion = `dv-${createHash('sha256').update(material).digest('hex').slice(0, 16)}`;
    return {
      dataVersion,
      algorithmVersion: EARTHQUAKE_ALGORITHM_VERSION,
      reference,
      catalog,
      faults,
      sources,
    };
  }
}
