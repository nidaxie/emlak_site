import {
  BeforeApplicationShutdown,
  Injectable,
  Logger,
  OnModuleInit,
} from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../database/prisma/prisma.service';
import type { AuthUser } from '../../common/auth/auth-user';
import {
  LocationAnalysisEvents,
  LocationAnalysisRequest,
} from '../spatial/location-analysis.events';
import {
  ANALYSIS_STATUS_LABELS,
  ComputedAnalysis,
  effectiveStatus,
  LocationAnalysisRecord,
  LocationAnalysisService,
} from '../spatial/location-analysis.service';
import {
  isPrivilegedViewer,
  LocationSubject,
  LocationSubjectService,
  SubjectKind,
} from '../spatial/location-subject.service';
import { SpatialQueryService } from '../spatial/spatial-query.service';
import {
  COMPARABLE_MIN_MAGNITUDE,
  DESIGN_LEVELS,
  FAULT_CANDIDATE_STEPS,
  faultGeometriesSql,
  historyScopeSql,
  historySql,
  MAP_EVENT_LIMIT,
  mapEventsSql,
  NEAREST_FAULT_COUNT,
  nearestFaultsSql,
  TDTH_PARAMETERS,
  tdthValuesSql,
} from './earthquake-analysis.queries';
import {
  classifyScore,
  HAZARD_CLASSES,
  percentileScore,
} from './earthquake-score';
import {
  HazardDataSnapshot,
  HazardDataVersionService,
} from './hazard-data-version.service';

const TYPE = 'EARTHQUAKE' as const;

export const EARTHQUAKE_DISCLAIMER =
  "Göreli Deprem Tehlike Skoru, konumun AFAD TDTH-2018 DD-2 (475 yıl, 50 yılda %10 aşılma) referans kaya (VS30 = 760 m/s) PGA değerinin Türkiye kara alanındaki yüzdelik sırasıdır. YUVA'nın göreli kategorisidir; AFAD'ın resmî sınıflandırması değildir. Deprem olma olasılığı, bina hasarı veya güvenlik garantisi bildirmez; yerel zemin, bina ve yapım kalitesi (risk) değerlendirilmez.";

export const EARTHQUAKE_LIMITATIONS = [
  'Skor yalnız AFAD TDTH-2018 DD-2 PGA değerine dayanır; fay mesafesi ve tarihsel depremler skora katılmaz, yalnız destekleyici bilgidir.',
  'Değerler referans kaya (VS30 = 760 m/s) koşulu içindir; yerel zemin büyütmesi içermez. Bina tasarımı için yerel zemin sınıfı ile AFAD TDTH uygulamasından resmî değer alınmalıdır.',
  'Skor göreli bir sıralamadır: Türkiye kara alanının yüzde kaçında DD-2 PGA değerinin bu konumdakinden düşük olduğunu gösterir.',
  'Tehlike (hazard) ile risk aynı değildir; bina hasarı veya can kaybı olasılığı hesaplanmaz.',
  'Fay mesafesi bir güvenlik kategorisine dönüştürülmez. MTA Diri Fay Haritası ölçeği ve konum doğruluğu sınırlıdır.',
  "Tarihsel sayımlar katalogların gözlem kapasitesine bağlıdır: AFAD kataloğunun alt büyüklük sınırı yıllara göre değişir (bazı yıllarda M0'dan, 2021 sonrası M2'den), USGS M2 ve üzerini içerir; büyüklük türleri dönüştürülmeden kullanılır. Karşılaştırmalarda M ≥ 3,0 eşiği kullanılır.",
  'Gelecekteki depremler için tahmin yapılmaz.',
];

type TdthRow = {
  parameter: string;
  returnPeriodYears: number;
  value: number | null;
};

type FaultRow = {
  faultKey: string;
  faultName: string | null;
  faultNo: string | null;
  segmentName: string | null;
  segmentNo: string | null;
  segmentId: string;
  sourceSegmentId: string;
  activityCode: string | null;
  faultTypeCode: string | null;
  slipTypeCode: string | null;
  lastEarthquakeDate: string | null;
  lastEarthquakeMagnitude: string | null;
  distanceKm: number;
  closestLatitude: number;
  closestLongitude: number;
  segmentCount: number;
};

@Injectable()
export class EarthquakeAnalysisService
  implements OnModuleInit, BeforeApplicationShutdown
{
  private readonly logger = new Logger(EarthquakeAnalysisService.name);
  private readonly background = new Set<Promise<unknown>>();
  private unsubscribe: (() => void) | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly subjects: LocationSubjectService,
    private readonly lifecycle: LocationAnalysisService,
    private readonly spatial: SpatialQueryService,
    private readonly versions: HazardDataVersionService,
    private readonly events: LocationAnalysisEvents,
  ) {}

  onModuleInit() {
    this.unsubscribe = this.events.onRequested((request) => {
      void this.schedule(request);
    });
  }

  async beforeApplicationShutdown() {
    this.unsubscribe?.();
    // Yarım kalan arka plan hesaplamalarını bekle (bağlantı kapanmadan).
    await Promise.allSettled([...this.background]);
  }

  /** Arka planda hesapla; hata yalnız kaydedilir, çağıranı etkilemez. */
  schedule(request: LocationAnalysisRequest) {
    const task = this.analyzeInBackground(request.kind, request.id).catch(
      (error: unknown) => {
        this.logger.warn(
          `background ${request.trigger} analysis for ${request.kind} ${request.id} failed: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      },
    );
    this.background.add(task);
    void task.finally(() => this.background.delete(task));
    return task;
  }

  /** Bekleyen arka plan işleri (testler ve toplu işlem için). */
  async drain() {
    while (this.background.size > 0) {
      await Promise.allSettled([...this.background]);
    }
  }

  private async analyzeInBackground(kind: SubjectKind, id: string) {
    const subject = await this.subjects.load(kind, id);
    // Yayında olmayan veya konumu doğrulanmamış kayıt için analiz yapılmaz.
    if (!subject || !subject.publiclyVisible || !subject.locationConfirmed) {
      return null;
    }
    return this.ensure(subject);
  }

  /** Güncel analiz (gerekirse hesaplanır). Konum doğrulanmış olmalı. */
  async ensure(subject: LocationSubject, options: { force?: boolean } = {}) {
    const snapshot = await this.versions.snapshot();
    return this.lifecycle.ensure(
      TYPE,
      subject,
      snapshot,
      () => this.compute(subject, snapshot),
      options,
    );
  }

  // ---------------------------------------------------------------- okuma

  async getAnalysis(
    kind: SubjectKind,
    id: string,
    viewer: AuthUser | undefined,
    view: 'summary' | 'details',
  ) {
    const subject = await this.subjects.loadForViewer(kind, id, viewer);
    const snapshot = await this.versions.snapshot();
    if (!subject.locationConfirmed) {
      return this.unavailable(subject, snapshot, 'LOCATION_NOT_CONFIRMED');
    }
    let record: LocationAnalysisRecord;
    try {
      record = await this.ensure(subject);
    } catch {
      const failed = await this.lifecycle.find(TYPE, kind, id);
      return this.present(subject, snapshot, failed, viewer, view);
    }
    return this.present(subject, snapshot, record, viewer, view);
  }

  /**
   * Seçilen kapsam (yarıçap × son N yıl × en küçük büyüklük) için geçmiş
   * deprem istatistikleri ve harita noktaları. Canlı, salt okunur sorgudur;
   * kayıtlı analizi ve göreli tehlike skorunu DEĞİŞTİRMEZ. Görünürlük ve
   * onaylı konum kuralları diğer uç noktalarla aynıdır.
   */
  async getHistory(
    kind: SubjectKind,
    id: string,
    viewer: AuthUser | undefined,
    scope: { radiusKm?: number; years?: number; minMagnitude?: number },
  ) {
    const subject = await this.subjects.loadForViewer(kind, id, viewer);
    const snapshot = await this.versions.snapshot();
    const radiusKm = scope.radiusKm ?? 50;
    const years = scope.years ?? 10;
    const minMagnitude = scope.minMagnitude ?? COMPARABLE_MIN_MAGNITUDE;
    const base = {
      subject: { kind, id },
      scope: { radiusKm, years, minMagnitude, eventLimit: MAP_EVENT_LIMIT },
      catalog: {
        firstEventAt: snapshot.catalog.firstEventAt,
        lastEventAt: snapshot.catalog.lastEventAt,
        canonicalEvents: snapshot.catalog.canonicalEvents,
      },
      canonicalOnly: true,
      dataVersion: snapshot.dataVersion,
    };
    const cutoff = snapshot.catalog.lastEventAt;
    if (!subject.locationConfirmed || !cutoff) {
      return {
        ...base,
        status: 'NO_DATA' as const,
        statusReason: subject.locationConfirmed
          ? 'CATALOG_NOT_AVAILABLE'
          : 'LOCATION_NOT_CONFIRMED',
        summary: null,
        events: [],
        eventsTruncated: false,
      };
    }
    const rows = await this.prisma.$queryRaw<
      Array<{
        scope: Record<string, unknown> & { total: number; events: unknown[] };
      }>
    >(
      historyScopeSql(
        subject.latitude as number,
        subject.longitude as number,
        radiusKm,
        cutoff,
        years,
        minMagnitude,
        MAP_EVENT_LIMIT,
      ),
    );
    const { events, ...summary } = rows[0].scope;
    return {
      ...base,
      status: 'COMPLETED' as const,
      statusReason: null,
      // Dönem başlangıcı (hariç): katalog son kaydından N yıl öncesi.
      from: (() => {
        const start = new Date(cutoff.getTime());
        start.setUTCFullYear(start.getUTCFullYear() - years);
        return start.toISOString();
      })(),
      to: cutoff.toISOString(),
      summary,
      events,
      eventsTruncated: Number(summary.total) > events.length,
    };
  }

  async getStatus(kind: SubjectKind, id: string, viewer: AuthUser | undefined) {
    const subject = await this.subjects.loadForViewer(kind, id, viewer);
    const snapshot = await this.versions.snapshot();
    const record = await this.lifecycle.find(TYPE, kind, id);
    const status = subject.locationConfirmed
      ? effectiveStatus(record, subject, snapshot)
      : 'NO_DATA';
    return {
      subject: { kind, id },
      status,
      statusLabel: ANALYSIS_STATUS_LABELS[status],
      statusReason: subject.locationConfirmed
        ? (record?.statusReason ?? null)
        : 'LOCATION_NOT_CONFIRMED',
      fresh: subject.locationConfirmed && status !== 'STALE' && !!record,
      computedAt: record?.computedAt ?? null,
      staleSince: record?.staleSince ?? null,
      algorithmVersion: record?.algorithmVersion ?? null,
      dataVersion: record?.dataVersion ?? null,
      currentAlgorithmVersion: snapshot.algorithmVersion,
      currentDataVersion: snapshot.dataVersion,
      ...(isPrivilegedViewer(subject, viewer)
        ? { attempts: record?.attempts ?? 0, error: record?.error ?? null }
        : {}),
    };
  }

  /** Harita verisi: en yakın fayların geometrileri ve M ≥ 3 depremler. */
  async getMap(kind: SubjectKind, id: string, viewer: AuthUser | undefined) {
    const subject = await this.subjects.loadForViewer(kind, id, viewer);
    if (!subject.locationConfirmed) {
      return {
        subject: { kind, id },
        status: 'NO_DATA',
        statusReason: 'LOCATION_NOT_CONFIRMED',
        faults: { type: 'FeatureCollection', features: [] },
        earthquakes: [],
      };
    }
    const lat = subject.latitude as number;
    const lon = subject.longitude as number;
    const faults = await this.nearestFaults(lat, lon);
    const radiusM = 50_000;
    const geometries = faults.length
      ? await this.prisma.$queryRaw<
          Array<{
            faultKey: string;
            segmentId: string;
            faultName: string | null;
            segmentName: string | null;
            geometry: string;
          }>
        >(
          faultGeometriesSql(
            lat,
            lon,
            faults.map((f) => f.faultKey),
            radiusM,
          ),
        )
      : [];
    const events = await this.prisma.$queryRaw<Array<Record<string, unknown>>>(
      mapEventsSql(
        lat,
        lon,
        radiusM,
        COMPARABLE_MIN_MAGNITUDE,
        MAP_EVENT_LIMIT,
      ),
    );
    return {
      subject: { kind, id },
      status: 'COMPLETED',
      center: { latitude: lat, longitude: lon },
      radiusKm: radiusM / 1000,
      faults: {
        type: 'FeatureCollection',
        features: geometries.map((g) => ({
          type: 'Feature',
          geometry: JSON.parse(g.geometry) as unknown,
          properties: {
            faultKey: g.faultKey,
            segmentId: g.segmentId,
            faultName: g.faultName,
            segmentName: g.segmentName,
          },
        })),
      },
      earthquakes: events,
      earthquakeFilter: {
        minMagnitude: COMPARABLE_MIN_MAGNITUDE,
        limit: MAP_EVENT_LIMIT,
        order: 'magnitude desc',
      },
      attribution: this.attribution(),
    };
  }

  async getSources() {
    const snapshot = await this.versions.snapshot();
    return {
      algorithmVersion: snapshot.algorithmVersion,
      dataVersion: snapshot.dataVersion,
      reference: snapshot.reference
        ? {
            code: snapshot.reference.code,
            sampleCount: snapshot.reference.sampleCount,
            gridSpacingM: snapshot.reference.gridSpacingM,
            samplingMethod: snapshot.reference.samplingMethod,
            boundaryDataset: snapshot.reference.boundaryDataset,
            quantiles:
              (snapshot.reference.metadata as { quantiles?: unknown } | null)
                ?.quantiles ?? null,
          }
        : null,
      catalog: snapshot.catalog,
      faults: snapshot.faults,
      sources: snapshot.sources.map((s) => ({
        code: s.code,
        name: s.name,
        datasetVersion: s.datasetVersion,
        sourceUrl: s.sourceUrl,
        retrievedAt: s.retrievedAt,
      })),
      attribution: this.attribution(),
      licensing:
        'AFAD ve MTA verilerinin yayın/dağıtım izinleri netleşmemiştir; bu veriler ve türetilmiş çıktılar yalnız yerel geliştirme kapsamında kullanılmaktadır.',
      classes: HAZARD_CLASSES.map((c) => ({
        code: c.code,
        label: c.label,
        minScore: c.min,
        maxScoreExclusive: c.code === 'VERY_HIGH' ? null : c.max,
      })),
      officialClassification: false,
    };
  }

  // --------------------------------------------------- admin / toplu işlem

  /**
   * Yayındaki ve konumu doğrulanmış ilan/projeler için analiz. İdempotent:
   * güncel kayıtlar atlanır (force ile yeniden hesaplanır). Sıralı çalışır;
   * eş zamanlı tekrar hesaplama advisory lock ile engellenir. Yalnız yerel
   * veritabanındaki veriler kullanılır (dış servis çağrısı yok).
   */
  async backfill(
    options: {
      dryRun?: boolean;
      force?: boolean;
      kind?: SubjectKind;
      ids?: string[];
      limit?: number;
    } = {},
  ) {
    const started = Date.now();
    const snapshot = await this.versions.snapshot({ refresh: true });
    const targets: Array<{ kind: SubjectKind; id: string }> = [];
    const kinds: SubjectKind[] = options.kind
      ? [options.kind]
      : ['property', 'project'];
    for (const kind of kinds) {
      const rows =
        kind === 'property'
          ? await this.prisma.property.findMany({
              where: options.ids ? { id: { in: options.ids } } : {},
              select: { id: true },
              orderBy: { createdAt: 'asc' },
            })
          : await this.prisma.project.findMany({
              where: options.ids ? { id: { in: options.ids } } : {},
              select: { id: true },
              orderBy: { createdAt: 'asc' },
            });
      for (const row of rows) targets.push({ kind, id: row.id });
    }
    const summary = {
      dryRun: Boolean(options.dryRun),
      force: Boolean(options.force),
      dataVersion: snapshot.dataVersion,
      algorithmVersion: snapshot.algorithmVersion,
      examined: 0,
      eligible: 0,
      skippedNotPublic: 0,
      skippedLocationNotConfirmed: 0,
      alreadyFresh: 0,
      computed: 0,
      failed: 0,
      byStatus: {} as Record<string, number>,
      failures: [] as Array<{ kind: SubjectKind; id: string; error: string }>,
      elapsedMs: 0,
    };
    for (const target of targets) {
      if (options.limit && summary.computed >= options.limit) break;
      summary.examined += 1;
      const subject = await this.subjects.load(target.kind, target.id);
      if (!subject) continue;
      if (!subject.publiclyVisible) {
        summary.skippedNotPublic += 1;
        continue;
      }
      if (!subject.locationConfirmed) {
        summary.skippedLocationNotConfirmed += 1;
        continue;
      }
      summary.eligible += 1;
      const record = await this.lifecycle.find(TYPE, target.kind, target.id);
      const status = effectiveStatus(record, subject, snapshot);
      const fresh =
        record !== null &&
        status !== 'STALE' &&
        status !== 'FAILED' &&
        status !== 'PENDING' &&
        status !== 'RUNNING';
      if (fresh && !options.force) {
        summary.alreadyFresh += 1;
        continue;
      }
      if (options.dryRun) continue;
      try {
        const done = await this.lifecycle.ensure(
          TYPE,
          subject,
          snapshot,
          () => this.compute(subject, snapshot),
          { force: options.force },
        );
        summary.computed += 1;
        summary.byStatus[done.status] =
          (summary.byStatus[done.status] ?? 0) + 1;
      } catch (error) {
        summary.failed += 1;
        summary.failures.push({
          ...target,
          error: error instanceof Error ? error.message.slice(0, 200) : 'error',
        });
      }
    }
    summary.elapsedMs = Date.now() - started;
    return summary;
  }

  async adminStats() {
    const snapshot = await this.versions.snapshot();
    const counts = await this.lifecycle.statusCounts(TYPE, snapshot);
    return {
      algorithmVersion: snapshot.algorithmVersion,
      dataVersion: snapshot.dataVersion,
      reference: snapshot.reference?.code ?? null,
      counts,
    };
  }

  /** Admin: kayıtlı analizlerin sayfalı listesi (konu başlığı ve tazelik ile). */
  async adminList(query: {
    kind?: SubjectKind;
    status?: string;
    page?: number;
    limit?: number;
  }) {
    const snapshot = await this.versions.snapshot();
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const kindFilter =
      query.kind === 'property'
        ? Prisma.sql`AND a."propertyId" IS NOT NULL`
        : query.kind === 'project'
          ? Prisma.sql`AND a."projectId" IS NOT NULL`
          : Prisma.empty;
    // STALE filtresi, sürümü eskimiş kayıtları da kapsar (effectiveStatus).
    const stale = Prisma.sql`(a.status = 'STALE' OR (a.status IN ('COMPLETED', 'PARTIAL', 'NO_DATA')
        AND (a."algorithmVersion" IS DISTINCT FROM ${snapshot.algorithmVersion}
          OR a."dataVersion" IS DISTINCT FROM ${snapshot.dataVersion})))`;
    const statusFilter = !query.status
      ? Prisma.empty
      : query.status === 'STALE'
        ? Prisma.sql`AND ${stale}`
        : Prisma.sql`AND a.status = ${query.status}::"LocationAnalysisStatus" AND NOT ${stale}`;
    const where = Prisma.sql`WHERE a."analysisType" = 'EARTHQUAKE' ${kindFilter} ${statusFilter}`;
    const [items, total] = await Promise.all([
      this.prisma.$queryRaw<Array<Record<string, unknown>>>`
        SELECT a.id::text AS id,
          CASE WHEN a."propertyId" IS NOT NULL THEN 'property' ELSE 'project' END AS kind,
          COALESCE(a."propertyId", a."projectId")::text AS "subjectId",
          COALESCE(pr.title, pj.name) AS title,
          COALESCE(c1.name, c2.name) AS city,
          COALESCE(d1.name, d2.name) AS district,
          CASE WHEN ${stale} THEN 'STALE' ELSE a.status::text END AS status,
          a.status::text AS "storedStatus",
          a."statusReason", a.score::float8 AS score, a."scoreClass",
          (a.result->'relativeHazard'->>'pga')::float8 AS pga,
          a."algorithmVersion", a."dataVersion", a."computedAt", a."staleSince",
          a.attempts, a.error, a."updatedAt"
        FROM location_analyses a
        LEFT JOIN properties pr ON pr.id = a."propertyId"
        LEFT JOIN projects pj ON pj.id = a."projectId"
        LEFT JOIN cities c1 ON c1.id = pr."cityId"
        LEFT JOIN districts d1 ON d1.id = pr."districtId"
        LEFT JOIN cities c2 ON c2.id = pj."cityId"
        LEFT JOIN districts d2 ON d2.id = pj."districtId"
        ${where}
        ORDER BY a."updatedAt" DESC, a.id
        LIMIT ${limit} OFFSET ${(page - 1) * limit}
      `,
      this.prisma.$queryRaw<Array<{ total: number }>>`
        SELECT count(*)::int AS total FROM location_analyses a ${where}
      `,
    ]);
    return {
      items: items.map((item) => ({
        ...item,
        statusLabel:
          ANALYSIS_STATUS_LABELS[
            item.status as keyof typeof ANALYSIS_STATUS_LABELS
          ],
      })),
      page,
      limit,
      total: total[0]?.total ?? 0,
      algorithmVersion: snapshot.algorithmVersion,
      dataVersion: snapshot.dataVersion,
    };
  }

  // ---------------------------------------------------------- hesaplama

  async compute(
    subject: LocationSubject,
    snapshot: HazardDataSnapshot,
  ): Promise<ComputedAnalysis> {
    const lat = subject.latitude as number;
    const lon = subject.longitude as number;
    const started = Date.now();

    const [tdthRows, faults, historyRows, neighborhood] = await Promise.all([
      this.prisma.$queryRaw<TdthRow[]>(tdthValuesSql(lat, lon)),
      this.nearestFaults(lat, lon),
      snapshot.catalog.lastEventAt
        ? this.prisma.$queryRaw<Array<{ history: HistoryJson }>>(
            historySql(lat, lon, snapshot.catalog.lastEventAt),
          )
        : Promise.resolve([]),
      this.spatial.neighborhoodMatch(
        { latitude: lat, longitude: lon },
        subject.catalogNeighborhoodId,
      ),
    ]);

    const tdth = this.presentTdth(tdthRows);
    const pga = tdth.values.find(
      (v) => v.parameter === 'PGA' && v.returnPeriodYears === 475,
    )?.value;

    let score: number | null = null;
    let scoreClass: { code: string; label: string } | null = null;
    let rank: { below: number; equal: number; total: number } | null = null;
    let scoreReason: string | null = null;
    if (pga == null) {
      scoreReason = 'PGA_NOT_AVAILABLE';
    } else if (!snapshot.reference) {
      scoreReason = 'REFERENCE_NOT_AVAILABLE';
    } else {
      const rows = await this.prisma.$queryRaw<
        Array<{ below: number; equal: number; total: number }>
      >`SELECT below, equal, total FROM hazard_percentile_rank(${pga}::float8, ${snapshot.reference.id}::uuid)`;
      rank = rows[0] ?? null;
      if (rank) {
        score = percentileScore(rank);
        scoreClass = classifyScore(score);
      } else {
        scoreReason = 'REFERENCE_NOT_AVAILABLE';
      }
    }

    const history = historyRows[0]?.history ?? null;
    const hasFaults = faults.length > 0;
    const hasHistory = !!history;
    const status: ComputedAnalysis['status'] =
      score !== null && hasFaults && hasHistory
        ? 'COMPLETED'
        : score === null && !hasFaults && !hasHistory
          ? 'NO_DATA'
          : 'PARTIAL';

    const result = {
      relativeHazard: {
        score,
        hazardClass: scoreClass,
        scoreReason,
        method: 'PERCENTILE_RANK',
        formula: 'S(x) = 100 × |{ i : p_i < x }| / N',
        parameter: 'PGA',
        designLevel: 'DD-2',
        returnPeriodYears: 475,
        pga: pga ?? null,
        pgaUnit: 'g',
        rank,
        reference: snapshot.reference
          ? {
              code: snapshot.reference.code,
              sampleCount: snapshot.reference.sampleCount,
              gridSpacingM: snapshot.reference.gridSpacingM,
              samplingMethod: snapshot.reference.samplingMethod,
              boundaryDataset: snapshot.reference.boundaryDataset,
              quantiles:
                (snapshot.reference.metadata as { quantiles?: unknown } | null)
                  ?.quantiles ?? null,
            }
          : null,
        officialClassification: false,
        classificationNote:
          'Sınıflar YUVA göreli kategorileridir; AFAD resmî sınıflandırması değildir.',
      },
      tdth,
      faults: {
        source: 'MTA Türkiye Diri Fay Haritası (2026)',
        identity:
          'Segmentler MTA FAY_NO (yoksa fay adı) ile gruplanır; aynı fayın segmentleri tek fay sayılır.',
        nearest: faults.map((f) => ({
          ...f,
          distanceKm: Number(f.distanceKm),
        })),
        note: 'Mesafe bir güvenlik kategorisine dönüştürülmez.',
      },
      history: history
        ? {
            ...history,
            radiiCumulative: true,
            comparableMinMagnitude: COMPARABLE_MIN_MAGNITUDE,
            windowsAnchoredTo: snapshot.catalog.lastEventAt,
            catalog: snapshot.catalog,
            canonicalOnly: true,
          }
        : null,
      neighborhood,
      computation: {
        elapsedMs: Date.now() - started,
        latitude: lat,
        longitude: lon,
      },
      attribution: this.attribution(),
    };

    return {
      status,
      statusReason: scoreReason,
      score,
      scoreClass: scoreClass?.code ?? null,
      result,
    };
  }

  /**
   * En yakın N farklı fay. KNN adayları N farklı faya yetmezse (ör. çok
   * segmentli bir fay zonunun yanında) aday sayısı kademeli büyütülür; son
   * adım tüm segmentleri kapsar.
   */
  async nearestFaults(lat: number, lon: number) {
    let rows: FaultRow[] = [];
    for (const limit of FAULT_CANDIDATE_STEPS) {
      rows = await this.prisma.$queryRaw<FaultRow[]>(
        nearestFaultsSql(lat, lon, NEAREST_FAULT_COUNT, limit),
      );
      if (rows.length >= NEAREST_FAULT_COUNT) break;
    }
    return rows;
  }

  // -------------------------------------------------------------- sunum

  private presentTdth(rows: TdthRow[]) {
    const values = rows.map((r) => {
      const meta = TDTH_PARAMETERS.find((p) => p.parameter === r.parameter);
      const level = DESIGN_LEVELS.find(
        (d) => d.returnPeriodYears === Number(r.returnPeriodYears),
      );
      return {
        parameter: r.parameter,
        designLevel: level?.level ?? null,
        returnPeriodYears: Number(r.returnPeriodYears),
        exceedance: level?.exceedance ?? null,
        value:
          r.value === null ? null : Math.round(Number(r.value) * 1e4) / 1e4,
        unit: meta?.unit ?? null,
      };
    });
    values.sort(
      (a, b) =>
        TDTH_PARAMETERS.findIndex((p) => p.parameter === a.parameter) -
          TDTH_PARAMETERS.findIndex((p) => p.parameter === b.parameter) ||
        b.returnPeriodYears - a.returnPeriodYears,
    );
    return {
      source: 'AFAD Türkiye Deprem Tehlike Haritası (TDTH-2018)',
      sourceCode: 'AFAD_TDTH_2018',
      version: 'TDTH-2018 (parametre.xlsx, 2018-01-04)',
      referenceSoil: 'VS30 = 760 m/s referans kaya (yerel zemin etkisi yok)',
      method:
        '0,1° grid düğümlerinden çift doğrusal enterpolasyon (hazard_tdth_value); 4 düğümden biri eksikse değer üretilmez.',
      parameters: TDTH_PARAMETERS.map((p) => ({ ...p })),
      values,
      complete: values.every((v) => v.value !== null),
    };
  }

  private presentResult(record: LocationAnalysisRecord | null) {
    return (record?.result ?? null) as ComputedAnalysisResult | null;
  }

  private present(
    subject: LocationSubject,
    snapshot: HazardDataSnapshot,
    record: LocationAnalysisRecord | null,
    viewer: AuthUser | undefined,
    view: 'summary' | 'details',
  ) {
    const status = effectiveStatus(record, subject, snapshot);
    const result = this.presentResult(record);
    const base = {
      subject: { kind: subject.kind, id: subject.id },
      status,
      statusLabel: ANALYSIS_STATUS_LABELS[status],
      statusReason: record?.statusReason ?? null,
      computedAt: record?.computedAt ?? null,
      algorithmVersion: record?.algorithmVersion ?? null,
      dataVersion: record?.dataVersion ?? null,
      fresh: status !== 'STALE' && status !== 'FAILED' && !!result,
      location: { latitude: subject.latitude, longitude: subject.longitude },
      disclaimer: EARTHQUAKE_DISCLAIMER,
      limitations: EARTHQUAKE_LIMITATIONS,
      ...(isPrivilegedViewer(subject, viewer) && record?.error
        ? { error: record.error }
        : {}),
    };
    if (!result) return { ...base, relativeHazard: null };
    if (view === 'details') return { ...base, ...result };
    const radii = result.history?.radii ?? [];
    return {
      ...base,
      relativeHazard: result.relativeHazard,
      tdth: {
        ...result.tdth,
        values: result.tdth.values.filter((v) => v.designLevel === 'DD-2'),
      },
      faults: { ...result.faults, nearest: result.faults.nearest },
      history: result.history
        ? {
            radiiCumulative: true,
            comparableMinMagnitude: COMPARABLE_MIN_MAGNITUDE,
            windowsAnchoredTo: result.history.windowsAnchoredTo,
            radii: radii.map((r) => ({
              radiusKm: r.radiusKm,
              total: r.total,
              comparableTotal: r.comparableTotal,
              windows: r.windows,
              largest: r.largest,
            })),
          }
        : null,
      neighborhood: result.neighborhood,
      attribution: result.attribution,
    };
  }

  private unavailable(
    subject: LocationSubject,
    snapshot: HazardDataSnapshot,
    reason: string,
  ) {
    return {
      subject: { kind: subject.kind, id: subject.id },
      status: 'NO_DATA' as const,
      statusLabel: ANALYSIS_STATUS_LABELS.NO_DATA,
      statusReason: reason,
      computedAt: null,
      algorithmVersion: snapshot.algorithmVersion,
      dataVersion: snapshot.dataVersion,
      fresh: false,
      location: null,
      relativeHazard: null,
      disclaimer: EARTHQUAKE_DISCLAIMER,
      limitations: EARTHQUAKE_LIMITATIONS,
    };
  }

  attribution() {
    return [
      'AFAD, Türkiye Deprem Tehlike Haritası (TDTH-2018), Afet ve Acil Durum Yönetimi Başkanlığı. Yayın izni alınmamıştır; yerel geliştirme kapsamında kullanılmaktadır.',
      'Elmacı, H. vd., 2026. Türkiye Diri Fay Haritası. MTA Özel Yayın Serisi-60. ISBN 978-625-8107-74-6. Resmî belge niteliği taşımaz; yayın izni alınmamıştır.',
      'AFAD Deprem Dairesi Başkanlığı deprem kataloğu (kullanım koşulları doğrulanmamıştır).',
      'Earthquake data courtesy of the U.S. Geological Survey (public domain).',
    ];
  }
}

type HistoryRadius = {
  radiusKm: number;
  total: number;
  comparableTotal: number;
  nearestKm: number | null;
  windows: Array<{ years: number; total: number; comparableTotal: number }>;
  largest: Record<string, unknown> | null;
  sources: { afadOnly: number; usgsOnly: number; afadAndUsgs: number };
  uncertainty: {
    probableMerged: number;
    crossSourceAmbiguous: number;
    possibleInternalDuplicate: number;
  };
};

type HistoryJson = {
  radii: HistoryRadius[];
  yearly: unknown[];
  magnitudeBins: unknown[];
  depthBins: unknown[];
  magnitudeTypes: unknown[];
};

type ComputedAnalysisResult = {
  relativeHazard: unknown;
  tdth: {
    values: Array<{ designLevel: string | null }>;
  } & Record<string, unknown>;
  faults: { nearest: unknown[] } & Record<string, unknown>;
  history:
    | (HistoryJson & { windowsAnchoredTo: string | null } & Record<
          string,
          unknown
        >)
    | null;
  neighborhood: unknown;
  attribution: string[];
};
