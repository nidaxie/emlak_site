import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../database/prisma/prisma.service';
import {
  ACCESS_DISCLAIMER,
  CATEGORY_LABELS,
  CLUSTER_MODELS,
  emptyNeighborhoodAnalysis,
  isCurrentAnalysis,
  MISSING_REASON_LABELS,
  type MissingReason,
  presentNeighborhoodAnalysis,
  type StoredNeighborhoodAnalysis,
  unavailableCategories,
} from './analysis/access-presentation';
import {
  buildNeighborhoodRecord,
  carryProfile,
  type SamplingInput,
  type ServiceDistances,
} from './analysis/neighborhood-features';
import {
  ACCESS_CLASSES,
  ALGORITHM_VERSION,
  V1_ALGORITHM_VERSION,
  CATEGORIES,
  SERVICE_TYPES,
} from './analysis/service-access-scoring';
import type { ListNeighborhoodAnalysesDto } from './dto/list-neighborhood-analyses.dto';
import {
  type NeighborhoodDataSnapshot,
  NeighborhoodDataVersionService,
} from './neighborhood-data-version.service';

type PilotRow = {
  id: string;
  name: string;
  districtId: string;
  districtName: string;
  cityId: string;
  cityName: string;
  boundarySource: string | null;
  boundaryLicense: string | null;
  boundaryVerifiedAt: Date | null;
  boundaryFlags: string[] | null;
  analysisId: string | null;
  overallScore: number | null;
  dataCoverage: number | null;
  methodologyVersion: string | null;
  indicators: StoredNeighborhoodAnalysis['indicators'] | null;
  calculatedAt: Date | null;
};

export type NeighborhoodState =
  | 'COMPLETED'
  | 'PARTIAL_DATA'
  | 'INSUFFICIENT_DATA'
  | 'STALE'
  | 'DATA_UNAVAILABLE';

/** Veri, hesaplama sürerken değişti; hiçbir satır yazılmaz. */
export class NeighborhoodDataChangedError extends Error {
  constructor() {
    super('neighborhood data changed during computation');
  }
}

/** Kapsamı yalnız kent dokusunda doğrulanan türler (market). */
const CORE_URBAN_TYPES = SERVICE_TYPES.filter(
  (s) => s.coverage === 'CORE_URBAN',
).map((s) => s.type);

const LIST_SORT = {
  name: Prisma.sql`n.name`,
  district: Prisma.sql`n."districtName"`,
  score: Prisma.sql`a."overallScore"`,
  coverage: Prisma.sql`a."dataCoverage"`,
  calculatedAt: Prisma.sql`a."calculatedAt"`,
} as const;

const FROM = Prisma.sql`pilot_neighborhoods n
  LEFT JOIN neighborhood_boundaries b ON b."neighborhoodId" = n.id AND b.geometry IS NOT NULL
  LEFT JOIN LATERAL (
    SELECT x.id, x."overallScore", x."dataCoverage", x."methodologyVersion", x.indicators, x."calculatedAt"
    FROM neighborhood_analyses x
    WHERE x."neighborhoodId" = n.id AND x."methodologyVersion" = ${ALGORITHM_VERSION}
    ORDER BY x."calculatedAt" DESC LIMIT 1) a ON true`;

// Mahalle erişim endeksi: kayıtlı sonuçların okunması ve kayıtlı örnekleme
// girdisinden yeniden hesaplanması. Okuma yolları hiçbir zaman hesaplama
// başlatmaz; hesaplama yalnız yönetici isteğiyle recompute() üzerinden olur.
@Injectable()
export class NeighborhoodIndexService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly versions: NeighborhoodDataVersionService,
  ) {}

  // ---- Okuma ------------------------------------------------------------

  /** Tek mahallenin kayıtlı analizi (ilan/proje yanıtı bunu kullanır). */
  async analysisFor(
    neighborhoodId: string,
    snapshot: NeighborhoodDataSnapshot,
  ) {
    const rows = await this.rows(
      Prisma.sql`WHERE n.id = ${neighborhoodId}::uuid`,
    );
    return rows.length === 0
      ? emptyNeighborhoodAnalysis('DATA_UNAVAILABLE')
      : presentNeighborhoodAnalysis(stored(rows[0]), snapshot.dataVersion);
  }

  /** Kamuya açık mahalle sonucu; pilot dışı mahalle 404. */
  async getPublic(id: string) {
    const [snapshot, row] = await Promise.all([
      this.versions.snapshot(),
      this.pilotRow(id),
    ]);
    const analysis = presentNeighborhoodAnalysis(
      stored(row),
      snapshot.dataVersion,
    );
    return {
      status: analysis.status,
      statusLabel: analysis.statusLabel,
      neighborhood: identity(row),
      neighborhoodAnalysis: analysis,
      ...unavailableCategories(),
      disclaimer: ACCESS_DISCLAIMER,
      metadata: await this.metadata(snapshot),
    };
  }

  async adminDetail(id: string) {
    const [snapshot, row] = await Promise.all([
      this.versions.snapshot(),
      this.pilotRow(id),
    ]);
    const [geometry, sampling, subjects] = await Promise.all([
      this.prisma.$queryRaw<Array<{ geometry: string | null }>>`
        SELECT ST_AsGeoJSON(geometry, 6) AS geometry
        FROM neighborhood_boundaries WHERE "neighborhoodId" = ${id}::uuid
      `,
      this.prisma.$queryRaw<Array<Record<string, unknown>>>`
        SELECT basis, "gridM", "usedStepM", "pointCount", "coreUrban",
          "settlementRepresentation", "settlementAreaM2", "settlementSource",
          "settlementLicense", "settlementSnapshot", "createdAt"
        FROM neighborhood_sampling_inputs WHERE "neighborhoodId" = ${id}::uuid
      `,
      this.prisma.$queryRaw<Array<{ properties: number; projects: number }>>`
        SELECT count("propertyId")::int AS properties, count("projectId")::int AS projects
        FROM location_analyses
        WHERE "analysisType" = 'NEIGHBORHOOD'
          AND result->'match'->'geometric'->>'id' = ${id}
      `,
    ]);
    const raw = geometry.at(0)?.geometry;
    const analysis = stored(row);
    return {
      neighborhood: identity(row),
      geometry: raw ? (JSON.parse(raw) as unknown) : null,
      neighborhoodAnalysis: presentNeighborhoodAnalysis(
        analysis,
        snapshot.dataVersion,
        { includeStale: true },
      ),
      areaKm2: analysis?.indicators.boundary.areaKm2 ?? null,
      settlementKm2: analysis?.indicators.boundary.settlementKm2 ?? null,
      sampling: sampling.at(0) ?? null,
      /** Bu mahallede kayıtlı konum analizi bulunan ilan ve proje sayısı. */
      locationAnalyses: subjects[0],
      ...unavailableCategories(),
      metadata: await this.metadata(snapshot),
    };
  }

  async adminList(query: ListNeighborhoodAnalysesDto) {
    const snapshot = await this.versions.snapshot();
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const state = Prisma.sql`(CASE WHEN a.id IS NULL THEN 'DATA_UNAVAILABLE'
      WHEN a.indicators->>'dataVersion' IS DISTINCT FROM ${snapshot.dataVersion} THEN 'STALE'
      ELSE a.indicators->>'status' END)`;
    const conditions: Prisma.Sql[] = [Prisma.sql`true`];
    if (query.districtId) {
      conditions.push(Prisma.sql`n."districtId" = ${query.districtId}::uuid`);
    }
    if (query.q) {
      conditions.push(
        Prisma.sql`strpos(poi_normalize_name(n.name), poi_normalize_name(${query.q})) > 0`,
      );
    }
    if (query.status) conditions.push(Prisma.sql`${state} = ${query.status}`);
    if (query.accessClass) {
      conditions.push(
        Prisma.sql`a.indicators->>'accessClass' = ${query.accessClass}`,
      );
    }
    if (query.minScore !== undefined) {
      conditions.push(Prisma.sql`a."overallScore" >= ${query.minScore}`);
    }
    if (query.maxScore !== undefined) {
      conditions.push(Prisma.sql`a."overallScore" <= ${query.maxScore}`);
    }
    if (query.clusterId !== undefined) {
      conditions.push(
        Prisma.sql`(a.indicators->'clusterProfile'->>'clusterId')::int = ${query.clusterId}`,
      );
    }
    if (query.missingReason === 'SETTLEMENT_DATA_INSUFFICIENT') {
      conditions.push(
        Prisma.sql`a.indicators->'sampling'->>'basis' = 'AREA_FALLBACK'`,
      );
    }
    if (query.missingReason === 'SERVICE_COVERAGE_NOT_VERIFIED') {
      conditions.push(
        Prisma.sql`a.indicators->'sampling'->>'coreUrban' = 'false' AND EXISTS (
          SELECT 1 FROM jsonb_array_elements_text(a.indicators->'missingServiceTypes') t
          WHERE t = ANY(${CORE_URBAN_TYPES}))`,
      );
    }
    const where = Prisma.sql`WHERE ${Prisma.join(conditions, ' AND ')}`;
    const direction = Prisma.raw(query.order === 'desc' ? 'DESC' : 'ASC');
    const [rows, matching] = await Promise.all([
      this.rows(
        where,
        Prisma.sql`ORDER BY ${LIST_SORT[query.sort ?? 'district']} ${direction} NULLS LAST, n.name, n.id
          LIMIT ${limit} OFFSET ${(page - 1) * limit}`,
      ),
      this.prisma.$queryRaw<Array<{ id: string }>>`
        SELECT n.id::text AS id FROM ${FROM} ${where} ORDER BY n.id
      `,
    ]);
    return {
      items: rows.map((row) => {
        const a = presentNeighborhoodAnalysis(
          stored(row),
          snapshot.dataVersion,
          { includeStale: true },
        );
        return {
          id: row.id,
          name: row.name,
          districtId: row.districtId,
          districtName: row.districtName,
          status: a.status,
          statusLabel: a.statusLabel,
          fresh: a.fresh,
          score: a.score,
          classification: a.classification,
          categoryScores: Object.fromEntries(
            a.categories.map((c) => [c.key, c.score]),
          ),
          dataCoverage: a.dataCoverage?.percent ?? null,
          missingReasons: a.dataCoverage?.missingReasons ?? [],
          profile: a.profile
            ? { clusterId: a.profile.clusterId, label: a.profile.label }
            : null,
          algorithmVersion: a.algorithmVersion,
          dataVersion: a.dataVersion,
          calculatedAt: a.calculatedAt,
        };
      }),
      page,
      limit,
      total: matching.length,
      /** Filtreye uyan bütün mahalleler: harita listeyle aynı kümeyi gösterir. */
      matchingIds: matching.map((m) => m.id),
      algorithmVersion: snapshot.algorithmVersion,
      dataVersion: snapshot.dataVersion,
    };
  }

  /** Yönetim özeti: bütün sayılar kayıtlardan hesaplanır. */
  async adminSummary() {
    const snapshot = await this.versions.snapshot();
    const rows = await this.rows();
    const items = rows.map((row) => ({
      row,
      state: stateOf(row, snapshot),
      analysis: presentNeighborhoodAnalysis(stored(row), snapshot.dataVersion),
    }));
    const count = (list: typeof items) => {
      const by = (s: NeighborhoodState) =>
        list.filter((i) => i.state === s).length;
      return {
        total: list.length,
        withBoundary: list.filter((i) => i.row.boundarySource).length,
        fullIndex: by('COMPLETED'),
        partialData: by('PARTIAL_DATA'),
        insufficientData: by('INSUFFICIENT_DATA'),
        stale: by('STALE'),
        notAnalysed: by('DATA_UNAVAILABLE'),
      };
    };
    const full = items.filter((i) => i.analysis.score !== null);
    const reasons = new Map<MissingReason, number>();
    const profiles = new Map<string, number>();
    for (const { analysis } of items) {
      for (const r of analysis.dataCoverage?.missingReasons ?? []) {
        reasons.set(r.code, (reasons.get(r.code) ?? 0) + 1);
      }
      if (analysis.profile) {
        const key = `${analysis.profile.modelVersion}|${analysis.profile.clusterId}`;
        profiles.set(key, (profiles.get(key) ?? 0) + 1);
      }
    }
    const categoryScores = (list: typeof items, key: string) =>
      list
        .map((i) => i.analysis.categories.find((c) => c.key === key)?.score)
        .filter((v): v is number => typeof v === 'number');
    const dates = rows
      .flatMap((r) => (r.calculatedAt ? [r.calculatedAt] : []))
      .sort((a, b) => a.getTime() - b.getTime());
    const unavailable = unavailableCategories();
    return {
      neighborhoods: count(items),
      districts: [...new Set(rows.map((r) => r.districtId))].map((id) => {
        const list = items.filter((i) => i.row.districtId === id);
        return {
          districtId: id,
          districtName: list[0].row.districtName,
          ...count(list),
        };
      }),
      index: distribution(full.map((i) => i.analysis.score as number)),
      classes: ACCESS_CLASSES.map((c) => ({
        code: c.key,
        label: c.label,
        min: c.min,
        count: full.filter((i) => i.analysis.classification?.code === c.key)
          .length,
      })),
      categories: CATEGORIES.map((key) => ({
        key,
        label: CATEGORY_LABELS[key],
        /** Puanı bulunan bütün mahalleler (kısmi veriler dahil). */
        allNeighborhoods: distribution(categoryScores(items, key)),
        /** Yalnız tam endeksli mahalleler (birbiriyle karşılaştırılabilir). */
        fullIndexOnly: distribution(categoryScores(full, key)),
      })),
      missingReasons: [...reasons].map(([code, n]) => ({
        code,
        label: MISSING_REASON_LABELS[code],
        count: n,
      })),
      profiles: [...profiles].sort().map(([key, n]) => {
        const [modelVersion, id] = key.split('|');
        return {
          experimental: true,
          modelVersion,
          clusterId: Number(id),
          label: CLUSTER_MODELS[modelVersion]?.labels[Number(id)] ?? null,
          modelSilhouette: CLUSTER_MODELS[modelVersion]?.silhouette ?? null,
          count: n,
        };
      }),
      missingSources: [
        // Aşama 2: Çevresel Riskler kapsam dışı; eksik kaynak olarak sayılmaz.
        {
          category: 'DEMOGRAPHICS',
          status: unavailable.demographics.status,
          reason: unavailable.demographics.reason,
        },
      ],
      firstCalculatedAt: dates.at(0) ?? null,
      lastCalculatedAt: dates.at(-1) ?? null,
      dataComponents: snapshot.components,
      metadata: await this.metadata(snapshot),
    };
  }

  /** Sürüm, kaynak ve atıf bilgisi (bütün Güvenli Muhit yanıtlarında). */
  async metadata(snapshot: NeighborhoodDataSnapshot) {
    const sources = await this.prisma.$queryRaw<
      Array<{
        key: string;
        name: string;
        provider: string;
        license: string | null;
        url: string | null;
        retrievedAt: Date | null;
      }>
    >`
      SELECT "sourceKey" AS key, name, provider, license, "sourceUrl" AS url,
        "lastFetchedAt" AS "retrievedAt"
      FROM neighborhood_data_sources WHERE "isActive" ORDER BY "sourceKey"
    `;
    return {
      algorithmVersion: snapshot.algorithmVersion,
      locationAlgorithmVersion: snapshot.locationAlgorithmVersion,
      dataVersion: snapshot.dataVersion,
      sources,
      attributions: [
        '© OpenStreetMap katkıcıları (ODbL 1.0)',
        'Konya Büyükşehir Belediyesi Açık Veri Portalı (CC BY 4.0)',
      ],
    };
  }

  // ---- Yeniden hesaplama -------------------------------------------------

  /** Güncel olmayan (veya force ile bütün) pilot mahalleler. */
  async recomputeTargets(options: { ids?: string[]; force?: boolean }) {
    const snapshot = await this.versions.snapshot();
    const rows = await this.rows(
      options.ids
        ? Prisma.sql`WHERE n.id = ANY(${options.ids}::uuid[])`
        : Prisma.empty,
    );
    return rows
      .map((row) => {
        const state = stateOf(row, snapshot);
        return {
          id: row.id,
          name: row.name,
          districtName: row.districtName,
          reason:
            state === 'DATA_UNAVAILABLE'
              ? 'NOT_ANALYSED'
              : state === 'STALE'
                ? 'VERSION_CHANGED'
                : 'FORCED',
        };
      })
      .filter((t) => options.force || t.reason !== 'FORCED');
  }

  /**
   * Verilen mahalleleri kayıtlı örnekleme girdisinden hesaplar ve tek işlemde
   * yazar: hata veya veri değişikliğinde hiçbir satır değişmez. Advisory lock
   * süreçler arası eş zamanlı yazmayı engeller.
   */
  async recompute(ids: string[]) {
    const snapshot = await this.versions.snapshot();
    return this.prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('neighborhood-access-recompute', 0))`;
        await tx.$executeRaw`SET LOCAL max_parallel_workers_per_gather = 0`;
        const inputs = await tx.$queryRaw<SamplingInput[]>`
          SELECT s."neighborhoodId"::text AS "neighborhoodId", s.basis, s."gridM",
            s."usedStepM", s."pointCount", s."coreUrban", s."settlementRepresentation",
            s."settlementAreaM2", b.source AS "boundarySource",
            b."qualityFlags", b."areaM2"
          FROM neighborhood_sampling_inputs s
          JOIN neighborhood_boundaries b ON b."neighborhoodId" = s."neighborhoodId"
            AND b.geometry IS NOT NULL
          JOIN pilot_neighborhoods n ON n.id = s."neighborhoodId"
          WHERE s."neighborhoodId" = ANY(${ids}::uuid[])
        `;
        const services = await this.distances(tx, inputs);
        // K-Means v1 profili v1 veya v2 kaydından (en yenisi) taşınabilir.
        const previous = await tx.neighborhoodAnalysis.findMany({
          where: {
            neighborhoodId: { in: ids },
            methodologyVersion: {
              in: [ALGORITHM_VERSION, V1_ALGORITHM_VERSION],
            },
          },
          orderBy: { calculatedAt: 'desc' },
          select: { neighborhoodId: true, indicators: true },
        });
        const records = inputs.map((input) => {
          const record = buildNeighborhoodRecord(
            input,
            services.get(input.neighborhoodId) ?? {},
            snapshot.dataVersion,
          );
          const before = previous.find(
            (p) => p.neighborhoodId === input.neighborhoodId,
          );
          record.indicators.clusterProfile = carryProfile(
            (before?.indicators ??
              null) as unknown as StoredNeighborhoodAnalysis['indicators'],
            record.indicators,
          );
          return { neighborhoodId: input.neighborhoodId, ...record };
        });
        const current = await this.versions.snapshot();
        if (current.dataVersion !== snapshot.dataVersion) {
          throw new NeighborhoodDataChangedError();
        }
        const done = records.map((r) => r.neighborhoodId);
        await tx.neighborhoodAnalysis.deleteMany({
          where: {
            neighborhoodId: { in: done },
            methodologyVersion: ALGORITHM_VERSION,
          },
        });
        await tx.neighborhoodAnalysis.createMany({
          data: records.map((r) => ({
            ...r,
            indicators: r.indicators as unknown as Prisma.InputJsonValue,
          })),
        });
        return {
          computed: done,
          missingInput: ids.filter((id) => !done.includes(id)),
        };
      },
      { maxWait: 30_000, timeout: 300_000 },
    );
  }

  // Paket 2 betiğiyle aynı sorgular: pilot + 20 km içindeki hizmetler geçici
  // tabloya alınır, her örnek nokta için KNN ile 8 aday, gerçek jeodezik
  // mesafeyle en yakın. Komşu mahallelerin hizmetleri dahildir.
  private async distances(
    tx: Prisma.TransactionClient,
    inputs: SamplingInput[],
  ) {
    const result = new Map<string, Record<string, ServiceDistances>>(
      inputs.map((i) => [
        i.neighborhoodId,
        Object.fromEntries(
          SERVICE_TYPES.map((s) => [
            s.type,
            { distances: [], outside: [], countInside: 0 },
          ]),
        ),
      ]),
    );
    if (inputs.length === 0) return result;
    const ids = inputs.map((i) => i.neighborhoodId);
    await tx.$executeRaw`
      CREATE TEMP TABLE tmp_access_services ON COMMIT DROP AS
      SELECT DISTINCT s.id, s."scoringType" AS type, s."accessGeometry" AS geom, s.location
      FROM neighborhood_scoring_services s, (
        SELECT ST_Buffer(ST_Union(b.geometry)::geography, 20000)::geometry AS area
        FROM neighborhood_boundaries b JOIN pilot_neighborhoods n ON n.id = b."neighborhoodId") x
      WHERE ST_Covers(x.area, s.location::geometry)
    `;
    await tx.$executeRawUnsafe(
      `CREATE TEMP TABLE tmp_access_points ON COMMIT DROP AS
       SELECT s."neighborhoodId" AS nid, (d.path)[1] AS pid, d.geom::geography AS geom
       FROM neighborhood_sampling_inputs s, LATERAL ST_Dump(s.points) d
       WHERE s."neighborhoodId" = ANY(string_to_array('${ids.join(',')}', ',')::uuid[])`,
    );
    for (const { type } of SERVICE_TYPES) {
      // Tür adları sabit listedendir (kullanıcı girdisi değildir).
      const table = Prisma.raw(`tmp_access_${type}`);
      await tx.$executeRaw`CREATE TEMP TABLE ${table} ON COMMIT DROP AS
        SELECT geom, location FROM tmp_access_services WHERE type = ${Prisma.raw(`'${type}'`)}`;
      await tx.$executeRaw`CREATE INDEX ON ${table} USING gist (geom)`;
      await tx.$executeRaw`ANALYZE ${table}`;
      const rows = await tx.$queryRaw<
        Array<{ nid: string; d: number | null; o: boolean | null }>
      >`
        SELECT p.nid::text AS nid, k.d, NOT ST_Covers(b.geometry, k.location::geometry) AS o
        FROM tmp_access_points p
        JOIN neighborhood_boundaries b ON b."neighborhoodId" = p.nid
        LEFT JOIN LATERAL (
          SELECT ST_Distance(c.geom, p.geom) AS d, c.location FROM (
            SELECT s.geom, s.location FROM ${table} s ORDER BY s.geom <-> p.geom LIMIT 8
          ) c ORDER BY 1 LIMIT 1) k ON true
        ORDER BY p.nid, p.pid
      `;
      for (const row of rows) {
        const entry = result.get(row.nid)?.[type];
        entry?.distances.push(row.d);
        entry?.outside.push(row.o);
      }
    }
    const inside = await tx.$queryRaw<
      Array<{ nid: string; type: string; n: number }>
    >`
      SELECT b."neighborhoodId"::text AS nid, s.type, count(DISTINCT s.id)::int AS n
      FROM neighborhood_boundaries b
      JOIN tmp_access_services s ON ST_Covers(b.geometry, s.location::geometry)
      WHERE b."neighborhoodId" = ANY(${ids}::uuid[]) GROUP BY 1, 2
    `;
    for (const row of inside) {
      const entry = result.get(row.nid)?.[row.type];
      if (entry) entry.countInside = row.n;
    }
    return result;
  }

  // ---- Yardımcılar --------------------------------------------------------

  private rows(
    where: Prisma.Sql = Prisma.empty,
    tail: Prisma.Sql = Prisma.sql`ORDER BY n."districtName", n.name, n.id`,
  ) {
    return this.prisma.$queryRaw<PilotRow[]>`
      SELECT n.id::text AS id, n.name, n."districtId"::text AS "districtId", n."districtName",
        n."cityId"::text AS "cityId", n."cityName", b.source AS "boundarySource",
        b."sourceLicense" AS "boundaryLicense", b."lastVerifiedAt" AS "boundaryVerifiedAt",
        b."qualityFlags" AS "boundaryFlags", a.id::text AS "analysisId",
        a."overallScore"::float8 AS "overallScore", a."dataCoverage"::float8 AS "dataCoverage",
        a."methodologyVersion", a.indicators, a."calculatedAt"
      FROM ${FROM} ${where} ${tail}
    `;
  }

  private async pilotRow(id: string) {
    const rows = await this.rows(Prisma.sql`WHERE n.id = ${id}::uuid`);
    if (rows.length === 0) {
      throw new NotFoundException('Pilot bölgede böyle bir mahalle yok.');
    }
    return rows[0];
  }
}

function stored(row: PilotRow): StoredNeighborhoodAnalysis | null {
  if (!row.analysisId || !row.indicators || !row.calculatedAt) return null;
  return {
    id: row.analysisId,
    overallScore: row.overallScore,
    dataCoverage: row.dataCoverage,
    methodologyVersion: row.methodologyVersion ?? '',
    indicators: row.indicators,
    calculatedAt: row.calculatedAt,
  };
}

function stateOf(
  row: PilotRow,
  snapshot: NeighborhoodDataSnapshot,
): NeighborhoodState {
  const analysis = stored(row);
  if (!analysis) return 'DATA_UNAVAILABLE';
  if (!isCurrentAnalysis(analysis, snapshot.dataVersion)) return 'STALE';
  return analysis.indicators.status as NeighborhoodState;
}

function identity(row: PilotRow) {
  return {
    id: row.id,
    name: row.name,
    district: { id: row.districtId, name: row.districtName },
    city: { id: row.cityId, name: row.cityName },
    pilotRegion: true,
    boundary: {
      available: row.boundarySource !== null,
      source: row.boundarySource,
      license: row.boundaryLicense,
      lastVerifiedAt: row.boundaryVerifiedAt,
      qualityFlags: row.boundaryFlags ?? [],
    },
  };
}

function distribution(values: number[]) {
  if (values.length === 0) {
    return { count: 0, min: null, mean: null, median: null, max: null };
  }
  const s = [...values].sort((a, b) => a - b);
  const m = s.length >> 1;
  const r = (x: number) => Math.round(x * 100) / 100;
  return {
    count: s.length,
    min: s[0],
    mean: r(s.reduce((a, b) => a + b, 0) / s.length),
    median: r(s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2),
    max: s[s.length - 1],
  };
}
