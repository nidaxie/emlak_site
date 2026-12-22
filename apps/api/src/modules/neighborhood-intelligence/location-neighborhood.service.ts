import {
  BeforeApplicationShutdown,
  Injectable,
  Logger,
  OnModuleInit,
} from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import type { AuthUser } from '../../common/auth/auth-user';
import { PrismaService } from '../../database/prisma/prisma.service';
import {
  LocationAnalysisEvents,
  type LocationAnalysisRequest,
} from '../spatial/location-analysis.events';
import {
  AnalysisSupersededError,
  type ComputedAnalysis,
  effectiveStatus,
  isFresh,
  type LocationAnalysisRecord,
  LocationAnalysisService,
} from '../spatial/location-analysis.service';
import {
  isPrivilegedViewer,
  type LocationSubject,
  LocationSubjectService,
  type SubjectKind,
} from '../spatial/location-subject.service';
import { SpatialQueryService } from '../spatial/spatial-query.service';
import {
  ACCESS_DISCLAIMER,
  BOUNDARY_TOLERANCE_M,
  CATEGORY_LABELS,
  DISTANCE_METHOD,
  emptyNeighborhoodAnalysis,
  matchNeighborhood,
  type NeighborhoodApiStatus,
  type NeighborhoodMatchStatus,
  RADII_M,
  SERVICE_LABELS,
  STATUS_LABELS,
  unavailableCategories,
} from './analysis/access-presentation';
import {
  buildLocationAccess,
  CATEGORIES,
  type CategoryKey,
  type LocationAccessResult,
  SERVICE_TYPES,
  type ServiceAccessRow,
} from './analysis/service-access-scoring';
import type { NearbyServicesDto } from './dto/nearby-services.dto';
import {
  INFORMATIONAL_DISCLAIMER,
  INFORMATIONAL_MAX_M,
  type InformationalRow,
  presentInformationalServices,
} from './analysis/informational-services';
import {
  type NeighborhoodDataSnapshot,
  NeighborhoodDataVersionService,
} from './neighborhood-data-version.service';
import { NeighborhoodIndexService } from './neighborhood-index.service';

const TYPE = 'NEIGHBORHOOD' as const;

type Place = { id: string; name: string; districtName: string };

export type LocationNeighborhoodResult = {
  schema: 'location-neighborhood/1';
  match: {
    status: NeighborhoodMatchStatus;
    /** Noktanın geometrik olarak içinde bulunduğu mahalle. */
    geometric: (Place & { boundaryDistanceM: number }) | null;
    /** İlan/proje adresinde seçili mahalle. */
    address: (Place & { distanceM: number | null }) | null;
    coveringCount: number;
    toleranceM: number;
  };
  access: LocationAccessResult;
  nearestInfo: Record<
    string,
    { lastVerifiedAt: string | null; sourceName: string }
  >;
  otherServices: Array<{
    serviceType: string;
    category: CategoryKey;
    id: string;
    name: string;
    sourceKey: string;
    latitude: number;
    longitude: number;
    distanceM: number;
  }>;
  radiusSummaries: Array<{
    radiusM: number;
    total: number;
    /** Noktanın mahalle poligonu dışında kalan tesisler. */
    outsideNeighborhood: number | null;
    byCategory: Partial<Record<CategoryKey, number>>;
    serviceTypes: Partial<Record<CategoryKey, number>>;
  }>;
};

// İlan ve konut projelerinin Güvenli Muhit analizi. Ortak konu okuma,
// yaşam döngüsü ve olay yolunu kullanır (FAZ 6). Mahalle endeksi burada
// hesaplanmaz ve kopyalanmaz: kayıtlı mahalle sonucu okuma anında eklenir.
@Injectable()
export class LocationNeighborhoodService
  implements OnModuleInit, BeforeApplicationShutdown
{
  private readonly logger = new Logger(LocationNeighborhoodService.name);
  private readonly background = new Set<Promise<unknown>>();
  private unsubscribe: (() => void) | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly subjects: LocationSubjectService,
    private readonly lifecycle: LocationAnalysisService,
    private readonly spatial: SpatialQueryService,
    private readonly versions: NeighborhoodDataVersionService,
    private readonly index: NeighborhoodIndexService,
    private readonly events: LocationAnalysisEvents,
  ) {}

  onModuleInit() {
    this.unsubscribe = this.events.onRequested((request) => {
      void this.schedule(request);
    });
  }

  async beforeApplicationShutdown() {
    this.unsubscribe?.();
    await Promise.allSettled([...this.background]);
  }

  /** Arka planda hesapla; hata yalnız kaydedilir, çağıranı etkilemez. */
  schedule(request: LocationAnalysisRequest) {
    const task = this.analyzeInBackground(request.kind, request.id).catch(
      (error: unknown) => {
        this.logger.warn(
          `background ${request.trigger} neighborhood analysis for ${request.kind} ${request.id} failed: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      },
    );
    this.background.add(task);
    void task.finally(() => this.background.delete(task));
    return task;
  }

  async drain() {
    while (this.background.size > 0) {
      await Promise.allSettled([...this.background]);
    }
  }

  private async analyzeInBackground(kind: SubjectKind, id: string) {
    const subject = await this.subjects.load(kind, id);
    if (!subject?.publiclyVisible || !subject.locationConfirmed) return null;
    return this.ensure(subject);
  }

  /**
   * Güncel konum analizi (gerekirse hesaplanır). Hesaplama sürerken konum
   * veya veri değiştiyse konu yeniden okunup bir kez daha denenir.
   */
  async ensure(
    subject: LocationSubject,
    options: { force?: boolean } = {},
  ): Promise<LocationAnalysisRecord> {
    try {
      return await this.ensureOnce(subject, options);
    } catch (error) {
      if (!(error instanceof AnalysisSupersededError)) throw error;
      const current = await this.subjects.load(subject.kind, subject.id);
      if (!current?.locationConfirmed) throw error;
      return this.ensureOnce(current, options);
    }
  }

  private async ensureOnce(
    subject: LocationSubject,
    options: { force?: boolean },
  ) {
    const snapshot = await this.versions.snapshot();
    return this.lifecycle.ensure(
      TYPE,
      subject,
      this.versions.locationVersions(snapshot),
      () => this.compute(subject),
      {
        ...options,
        currentVersions: async () =>
          this.versions.locationVersions(await this.versions.snapshot()),
      },
    );
  }

  async compute(subject: LocationSubject): Promise<ComputedAnalysis> {
    const point = {
      latitude: subject.latitude as number,
      longitude: subject.longitude as number,
    };
    const context = await this.spatial.neighborhoodContext(
      point,
      subject.catalogNeighborhoodId,
    );
    const status = matchNeighborhood(context);
    const own = context.covering.at(0);
    const supported = status !== 'OUTSIDE_PILOT_AREA' && own !== undefined;
    const [rows, nearby, core] = supported
      ? await Promise.all([
          this.prisma.$queryRaw<ServiceAccessRow[]>`
            SELECT * FROM neighborhood_service_access(
              ${point.longitude}::float8, ${point.latitude}::float8, ${[...RADII_M]}::int[])
          `,
          this.nearbySummary(point, own.id),
          this.prisma.$queryRaw<Array<{ coreUrban: boolean }>>`
            SELECT "coreUrban" FROM neighborhood_sampling_inputs
            WHERE "neighborhoodId" = ${own.id}::uuid
          `,
        ])
      : [[], { other: [], radii: [] }, []];
    const access = buildLocationAccess(
      {
        locationConfirmed: true,
        insidePilot: supported,
        agreement:
          status === 'MISMATCH' || status === 'BOUNDARY_AMBIGUOUS'
            ? 'MISMATCH'
            : 'MATCH',
        // Kent dokusu bilinmiyorsa market kapsamı doğrulanmış sayılmaz.
        coreUrban: core.at(0)?.coreUrban ?? false,
      },
      rows,
    );
    const result: LocationNeighborhoodResult = {
      schema: 'location-neighborhood/1',
      match: {
        status,
        geometric: own
          ? {
              id: own.id,
              name: own.name,
              districtName: own.districtName,
              boundaryDistanceM: round1(own.boundaryDistanceM),
            }
          : null,
        address: context.catalog
          ? {
              id: context.catalog.id,
              name: context.catalog.name,
              districtName: context.catalog.districtName,
              distanceM:
                context.catalog.distanceM === null
                  ? null
                  : round1(context.catalog.distanceM),
            }
          : null,
        coveringCount: context.covering.length,
        toleranceM: BOUNDARY_TOLERANCE_M,
      },
      access,
      nearestInfo: await this.poiInfo(
        access.services.flatMap((s) =>
          s.nearestPoiId ? [s.nearestPoiId] : [],
        ),
      ),
      otherServices: nearby.other,
      radiusSummaries: nearby.radii,
    };
    const reason = !supported
      ? status
      : access.status === 'COMPLETED'
        ? null
        : access.status;
    return {
      status: !supported
        ? 'NO_DATA'
        : access.status === 'COMPLETED'
          ? 'COMPLETED'
          : 'PARTIAL',
      statusReason: reason,
      // Puan mahalleye aittir; ilan/proje için ayrı puan üretilmez.
      score: null,
      scoreClass: null,
      result,
    };
  }

  // Endekste puanlanmayan türlerin (kütüphane, spor, kültür…) en yakını ve
  // yarıçap başına benzersiz tesis sayıları. Harita ucu ile aynı küme.
  private async nearbySummary(
    point: { latitude: number; longitude: number },
    neighborhoodId: string,
  ) {
    const scored = [
      'hospital',
      'pharmacy',
      'emergency_station',
      'school',
      'park',
      'playground',
      'grocery',
      'market',
      'banking',
      'bus_stop',
      'fuel_station',
      'worship_place',
    ];
    const rows = await this.prisma.$queryRaw<
      Array<{
        other: LocationNeighborhoodResult['otherServices'] | null;
        radii: LocationNeighborhoodResult['radiusSummaries'] | null;
      }>
    >`
      WITH near AS MATERIALIZED (${nearSql(point, 10_000)}),
      own AS (SELECT geometry FROM neighborhood_boundaries WHERE "neighborhoodId" = ${neighborhoodId}::uuid),
      hit AS (
        SELECT n.*, NOT ST_Covers(own.geometry, n.location::geometry) AS outside
        FROM near n CROSS JOIN own WHERE n.d <= ${Math.max(...RADII_M)}
      ),
      cat AS (
        SELECT r.radius, h."analysisCategory" AS category, count(*)::int AS n,
          count(DISTINCT h."serviceType")::int AS types, count(*) FILTER (WHERE h.outside)::int AS outside
        FROM unnest(${[...RADII_M]}::int[]) r(radius) JOIN hit h ON h.d <= r.radius GROUP BY 1, 2
      )
      SELECT
        (SELECT jsonb_agg(jsonb_build_object('serviceType', o."serviceType", 'category', o."analysisCategory",
            'id', o.id, 'name', o.name, 'sourceKey', ds."sourceKey",
            'latitude', ST_Y(o.location::geometry), 'longitude', ST_X(o.location::geometry),
            'distanceM', round(o.d::numeric, 1)) ORDER BY o."analysisCategory", o.d)
          FROM (SELECT DISTINCT ON ("serviceType") * FROM near
            WHERE "serviceType" <> ALL(${scored}) ORDER BY "serviceType", d, id) o
          JOIN neighborhood_data_sources ds ON ds.id = o."sourceId") AS other,
        (SELECT jsonb_agg(jsonb_build_object('radiusM', r.radius,
            'total', coalesce((SELECT sum(n) FROM cat WHERE cat.radius = r.radius), 0),
            'outsideNeighborhood', coalesce((SELECT sum(outside) FROM cat WHERE cat.radius = r.radius), 0),
            'byCategory', coalesce((SELECT jsonb_object_agg(category, n) FROM cat WHERE cat.radius = r.radius), '{}'),
            'serviceTypes', coalesce((SELECT jsonb_object_agg(category, types) FROM cat WHERE cat.radius = r.radius), '{}')
          ) ORDER BY r.radius)
          FROM unnest(${[...RADII_M]}::int[]) r(radius)) AS radii
    `;
    return { other: rows[0].other ?? [], radii: rows[0].radii ?? [] };
  }

  private async poiInfo(ids: string[]) {
    const rows = await this.prisma.$queryRaw<
      Array<{ id: string; verified: Date | null; source: string }>
    >`
      SELECT p.id::text AS id, coalesce(p."lastVerifiedAt", s."lastFetchedAt") AS verified, s.name AS source
      FROM neighborhood_pois p JOIN neighborhood_data_sources s ON s.id = p."sourceId"
      WHERE p.id = ANY(${ids}::uuid[])
    `;
    return Object.fromEntries(
      rows.map((r) => [
        r.id,
        {
          lastVerifiedAt: r.verified?.toISOString() ?? null,
          sourceName: r.source,
        },
      ]),
    );
  }

  // ---- Okuma uçları -------------------------------------------------------

  async getAnalysis(
    kind: SubjectKind,
    id: string,
    viewer: AuthUser | undefined,
  ) {
    let subject = await this.subjects.loadForViewer(kind, id, viewer);
    const snapshot = await this.versions.snapshot();
    let record: LocationAnalysisRecord | null = null;
    if (subject.locationConfirmed) {
      try {
        record = await this.ensure(subject);
      } catch {
        record = await this.lifecycle.find(TYPE, kind, id);
      }
      // ensure() konuyu yeniden okumuş olabilir: yanıt güncel konuma aittir.
      if (record?.locationFingerprint !== subject.locationFingerprint) {
        subject = await this.subjects.loadForViewer(kind, id, viewer);
      }
    }
    return this.present(subject, snapshot, record, viewer);
  }

  /** Durum ve tazelik; hesaplama başlatmaz. */
  async getStatus(kind: SubjectKind, id: string, viewer: AuthUser | undefined) {
    const subject = await this.subjects.loadForViewer(kind, id, viewer);
    const snapshot = await this.versions.snapshot();
    const record = await this.lifecycle.find(TYPE, kind, id);
    const status = await this.status(subject, snapshot, record);
    return {
      subject: { kind, id },
      status: status.code,
      statusLabel: STATUS_LABELS[status.code],
      fresh: status.fresh,
      calculatedAt: record?.computedAt ?? null,
      staleSince: record?.staleSince ?? null,
      algorithmVersion: record?.algorithmVersion ?? null,
      dataVersion: record?.dataVersion ?? null,
      currentAlgorithmVersion: snapshot.locationAlgorithmVersion,
      currentDataVersion: snapshot.dataVersion,
      ...(isPrivilegedViewer(subject, viewer)
        ? { attempts: record?.attempts ?? 0, error: record?.error ?? null }
        : {}),
    };
  }

  /**
   * Harita ve filtre verisi: seçilen yarıçap/kategori/hizmet türündeki
   * kanonik noktalar. Sayaçlar ve liste aynı kümedendir; mahalle endeksi ve
   * kayıtlı analiz değişmez.
   */
  async getServices(
    kind: SubjectKind,
    id: string,
    viewer: AuthUser | undefined,
    query: NearbyServicesDto,
  ) {
    const subject = await this.subjects.loadForViewer(kind, id, viewer);
    const snapshot = await this.versions.snapshot();
    const radiusM = query.radiusM ?? 1000;
    const limit = query.limit ?? 200;
    const sort = query.sort ?? 'distance';
    const base = {
      subject: { kind, id },
      scope: {
        radiusM,
        category: query.category ?? null,
        serviceType: query.serviceType ?? null,
        scoringType: query.scoringType ?? null,
        sort,
        limit,
      },
      distanceMethod: DISTANCE_METHOD,
      metadata: await this.index.metadata(snapshot),
    };
    const empty = {
      center: null,
      total: 0,
      returned: 0,
      truncated: false,
      counts: { byCategory: {}, byServiceType: {}, byScoringType: {} },
      items: [],
    };
    if (!subject.locationConfirmed) {
      return { ...base, ...statusOf('LOCATION_NOT_CONFIRMED'), ...empty };
    }
    const point = {
      latitude: subject.latitude as number,
      longitude: subject.longitude as number,
    };
    const context = await this.spatial.neighborhoodContext(
      point,
      subject.catalogNeighborhoodId,
    );
    const match = matchNeighborhood(context);
    if (match === 'OUTSIDE_PILOT_AREA' || match === 'NO_GEOMETRY') {
      return { ...base, ...statusOf(match), ...empty };
    }
    const typeFilter = Prisma.sql`${
      query.serviceType
        ? Prisma.sql`AND n."serviceType" = ${query.serviceType}`
        : Prisma.empty
    } ${
      query.scoringType
        ? Prisma.sql`AND EXISTS (SELECT 1 FROM neighborhood_scoring_services s
            WHERE s.id = n.id AND s."scoringType" = ${query.scoringType})`
        : Prisma.empty
    }`;
    const order =
      sort === 'name'
        ? Prisma.sql`h.name, h.d, h.id`
        : Prisma.sql`h.d, h.name, h.id`;
    const rows = await this.prisma.$queryRaw<
      Array<{
        total: number;
        byCategory: Record<string, number>;
        byServiceType: Record<string, number>;
        byScoringType: Record<string, number>;
        items: Array<{ serviceType: string }>;
      }>
    >`
      WITH near AS MATERIALIZED (${nearSql(point, radiusM, query.category)}),
      hit AS MATERIALIZED (SELECT n.* FROM near n WHERE n.d <= ${radiusM} ${typeFilter}),
      page AS (SELECT h.*, row_number() OVER (ORDER BY ${order}) AS pos FROM hit h ORDER BY ${order} LIMIT ${limit})
      SELECT (SELECT count(*)::int FROM hit) AS total,
        (SELECT coalesce(jsonb_object_agg(k, n), '{}') FROM (SELECT "analysisCategory" k, count(*)::int n FROM hit GROUP BY 1) x) AS "byCategory",
        (SELECT coalesce(jsonb_object_agg(k, n), '{}') FROM (SELECT "serviceType" k, count(*)::int n FROM hit GROUP BY 1) x) AS "byServiceType",
        (SELECT coalesce(jsonb_object_agg(k, n), '{}') FROM (SELECT s."scoringType" k, count(*)::int n
          FROM hit JOIN neighborhood_scoring_services s ON s.id = hit.id GROUP BY 1) x) AS "byScoringType",
        (SELECT coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name,
            'category', p."analysisCategory", 'serviceType', p."serviceType",
            'scoringTypes', (SELECT coalesce(jsonb_agg(s."scoringType" ORDER BY s."scoringType"), '[]')
              FROM neighborhood_scoring_services s WHERE s.id = p.id),
            'latitude', ST_Y(p.location::geometry), 'longitude', ST_X(p.location::geometry),
            'distanceM', round(p.d::numeric, 1), 'sourceKey', ds."sourceKey",
            'lastVerifiedAt', to_char(coalesce(po."lastVerifiedAt", ds."lastFetchedAt"), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')) ORDER BY p.pos), '[]')
          FROM page p JOIN neighborhood_data_sources ds ON ds.id = p."sourceId"
          JOIN neighborhood_pois po ON po.id = p.id) AS items
    `;
    const hit = rows[0];
    return {
      ...base,
      ...statusOf('COMPLETED'),
      matchStatus: match,
      center: point,
      total: hit.total,
      returned: hit.items.length,
      truncated: hit.total > hit.items.length,
      counts: {
        byCategory: hit.byCategory,
        byServiceType: hit.byServiceType,
        byScoringType: hit.byScoringType,
      },
      items: hit.items.map((item) => ({
        ...item,
        label: SERVICE_LABELS[item.serviceType] ?? item.serviceType,
      })),
    };
  }

  /**
   * Aşama 2: endekse katılmayan bilgi amaçlı yakın hizmetler (akaryakıt,
   * halka açık şarj, ibadet yeri). Mahalle eşleşmesi ve 25 m toleransı
   * getServices ile aynıdır; puan ve kayıtlı analiz değişmez.
   */
  async getInformationalServices(
    kind: SubjectKind,
    id: string,
    viewer: AuthUser | undefined,
  ) {
    const subject = await this.subjects.loadForViewer(kind, id, viewer);
    const base = {
      subject: { kind, id },
      includedInIndex: false,
      distanceMethod: DISTANCE_METHOD,
      radiiM: [...RADII_M],
      disclaimer: INFORMATIONAL_DISCLAIMER,
    };
    if (!subject.locationConfirmed) {
      return { ...base, ...statusOf('LOCATION_NOT_CONFIRMED'), services: [] };
    }
    const point = {
      latitude: subject.latitude as number,
      longitude: subject.longitude as number,
    };
    const match = matchNeighborhood(
      await this.spatial.neighborhoodContext(
        point,
        subject.catalogNeighborhoodId,
      ),
    );
    if (match === 'OUTSIDE_PILOT_AREA' || match === 'NO_GEOMETRY') {
      return { ...base, ...statusOf(match), services: [] };
    }
    const rows = await this.prisma.$queryRaw<InformationalRow[]>`
      SELECT * FROM neighborhood_informational_access(
        ${point.longitude}::float8, ${point.latitude}::float8,
        ${[...RADII_M]}::int[], ${INFORMATIONAL_MAX_M}::float8)`;
    return {
      ...base,
      ...statusOf('COMPLETED'),
      matchStatus: match,
      center: point,
      services: presentInformationalServices(rows, RADII_M),
    };
  }

  // ---- Toplu işlem --------------------------------------------------------

  /** Yayındaki ve konumu onaylı kayıtlardan güncel olmayanlar. */
  async recomputeTargets(options: {
    kind?: SubjectKind;
    ids?: string[];
    force?: boolean;
  }) {
    const versions = this.versions.locationVersions(
      await this.versions.snapshot(),
    );
    const where = options.ids ? { id: { in: options.ids } } : {};
    const [properties, projects] = await Promise.all([
      options.kind === 'project'
        ? []
        : this.prisma.property.findMany({
            where,
            select: { id: true, title: true },
            orderBy: { createdAt: 'asc' },
          }),
      options.kind === 'property'
        ? []
        : this.prisma.project.findMany({
            where,
            select: { id: true, name: true },
            orderBy: { createdAt: 'asc' },
          }),
    ]);
    const all = [
      ...properties.map((p) => ({
        kind: 'property' as const,
        id: p.id,
        name: p.title,
      })),
      ...projects.map((p) => ({
        kind: 'project' as const,
        id: p.id,
        name: p.name,
      })),
    ];
    const summary = {
      examined: all.length,
      skippedNotPublic: 0,
      skippedLocationNotConfirmed: 0,
      alreadyFresh: 0,
    };
    const targets: Array<(typeof all)[number] & { reason: string }> = [];
    for (const item of all) {
      const subject = await this.subjects.load(item.kind, item.id);
      if (!subject?.publiclyVisible) {
        summary.skippedNotPublic += 1;
      } else if (!subject.locationConfirmed) {
        summary.skippedLocationNotConfirmed += 1;
      } else {
        const record = await this.lifecycle.find(TYPE, item.kind, item.id);
        const fresh = isFresh(record, subject, versions);
        if (fresh && !options.force) summary.alreadyFresh += 1;
        else {
          targets.push({
            ...item,
            reason: fresh
              ? 'FORCED'
              : (record?.status ?? null) === null
                ? 'NOT_ANALYSED'
                : effectiveStatus(record, subject, versions),
          });
        }
      }
    }
    return { summary, targets };
  }

  async recompute(target: { kind: SubjectKind; id: string }, force: boolean) {
    const subject = await this.subjects.load(target.kind, target.id);
    if (!subject?.publiclyVisible || !subject.locationConfirmed) return null;
    return this.ensure(subject, { force });
  }

  async stats() {
    const snapshot = await this.versions.snapshot();
    const versions = this.versions.locationVersions(snapshot);
    const [counts, matches] = await Promise.all([
      this.lifecycle.statusCounts(TYPE, versions),
      this.prisma.$queryRaw<
        Array<{ kind: string; matchStatus: string | null; count: number }>
      >`
        SELECT CASE WHEN "propertyId" IS NULL THEN 'project' ELSE 'property' END AS kind,
          result->'match'->>'status' AS "matchStatus", count(*)::int AS count
        FROM location_analyses WHERE "analysisType" = 'NEIGHBORHOOD' GROUP BY 1, 2 ORDER BY 1, 2
      `,
    ]);
    return { counts, matches };
  }

  // ---- Sunum --------------------------------------------------------------

  private async neighborhoodAnalysis(
    result: LocationNeighborhoodResult,
    snapshot: NeighborhoodDataSnapshot,
  ) {
    const { status, geometric } = result.match;
    if (status === 'MISMATCH')
      return emptyNeighborhoodAnalysis('NEIGHBORHOOD_MISMATCH');
    if (status === 'BOUNDARY_AMBIGUOUS' || status === 'NO_GEOMETRY')
      return emptyNeighborhoodAnalysis(status);
    if (status === 'OUTSIDE_PILOT_AREA' || !geometric)
      return emptyNeighborhoodAnalysis('OUTSIDE_PILOT_AREA');
    return this.index.analysisFor(geometric.id, snapshot);
  }

  private async status(
    subject: LocationSubject,
    snapshot: NeighborhoodDataSnapshot,
    record: LocationAnalysisRecord | null,
  ): Promise<{ code: NeighborhoodApiStatus; fresh: boolean }> {
    if (!subject.locationConfirmed) {
      return { code: 'LOCATION_NOT_CONFIRMED', fresh: false };
    }
    const state = effectiveStatus(
      record,
      subject,
      this.versions.locationVersions(snapshot),
    );
    if (state === 'PENDING' || state === 'RUNNING')
      return { code: 'COMPUTING', fresh: false };
    if (state === 'FAILED' || state === 'STALE')
      return { code: state, fresh: false };
    const analysis = await this.neighborhoodAnalysis(
      record?.result as LocationNeighborhoodResult,
      snapshot,
    );
    return { code: analysis.status, fresh: true };
  }

  private async present(
    subject: LocationSubject,
    snapshot: NeighborhoodDataSnapshot,
    record: LocationAnalysisRecord | null,
    viewer: AuthUser | undefined,
  ) {
    const versions = this.versions.locationVersions(snapshot);
    // Eski konum veya sürüme ait sonuç hiçbir alanda gösterilmez.
    const result =
      subject.locationConfirmed && isFresh(record, subject, versions)
        ? (record?.result as LocationNeighborhoodResult)
        : null;
    const status = await this.status(subject, snapshot, record);
    const supported =
      result !== null &&
      result.match.status !== 'OUTSIDE_PILOT_AREA' &&
      result.match.status !== 'NO_GEOMETRY';
    const own = result?.match.geometric ?? null;
    return {
      subject: { kind: subject.kind, id: subject.id },
      ...statusOf(status.code),
      scope: {
        pilotRegion: result
          ? result.match.status !== 'OUTSIDE_PILOT_AREA'
          : null,
        supported,
      },
      neighborhood: {
        id: supported ? (own?.id ?? null) : null,
        name: supported ? (own?.name ?? null) : null,
        district: supported ? (own?.districtName ?? null) : null,
        boundaryDistanceM: supported ? (own?.boundaryDistanceM ?? null) : null,
        address: result?.match.address ?? null,
        matchStatus: subject.locationConfirmed
          ? (result?.match.status ?? null)
          : 'LOCATION_NOT_CONFIRMED',
        toleranceM: BOUNDARY_TOLERANCE_M,
      },
      neighborhoodAnalysis: result
        ? await this.neighborhoodAnalysis(result, snapshot)
        : emptyNeighborhoodAnalysis(status.code),
      locationAccessibility: result && supported ? presentAccess(result) : null,
      ...unavailableCategories(),
      disclaimer: ACCESS_DISCLAIMER,
      metadata: {
        ...(await this.index.metadata(snapshot)),
        calculatedAt: result ? (record?.computedAt ?? null) : null,
        fresh: result !== null,
        staleSince: record?.staleSince ?? null,
        ...(isPrivilegedViewer(subject, viewer)
          ? { attempts: record?.attempts ?? 0, error: record?.error ?? null }
          : {}),
      },
    };
  }
}

function presentAccess(result: LocationNeighborhoodResult) {
  const { access } = result;
  const thresholds = new Map(SERVICE_TYPES.map((s) => [s.type, s]));
  return {
    /** Market kapsamı doğrulanmayan mahallelerde PARTIAL_DATA. */
    status:
      access.services.length > 0 &&
      access.services.every((s) => s.coverageVerified)
        ? ('COMPLETED' as const)
        : ('PARTIAL_DATA' as const),
    distanceMethod: DISTANCE_METHOD,
    thresholdsMet: access.thresholdsMet,
    categories: CATEGORIES.map((key) => ({
      key,
      label: CATEGORY_LABELS[key],
      scoredTypesWithin1Km: access.diversityWithin1Km[key] ?? 0,
      scoredTypesTotal: SERVICE_TYPES.filter((s) => s.category === key).length,
    })),
    nearestServices: access.services.map((s) => ({
      serviceType: s.scoringType,
      label: SERVICE_LABELS[s.scoringType],
      category: s.analysisCategory,
      thresholdM: s.thresholdM,
      thresholdBasis: thresholds.get(s.scoringType)?.basis ?? null,
      withinThreshold: s.withinThreshold,
      coverageVerified: s.coverageVerified,
      nearest: s.nearestPoiId
        ? {
            id: s.nearestPoiId,
            name: s.nearestName,
            latitude: s.nearestLatitude,
            longitude: s.nearestLongitude,
            distanceM:
              s.nearestDistanceM === null ? null : round1(s.nearestDistanceM),
            inOtherNeighborhood: s.nearestOutsideOwnNeighborhood,
            sourceKey: s.nearestSourceKey,
            sourceName: result.nearestInfo[s.nearestPoiId]?.sourceName ?? null,
            lastVerifiedAt:
              result.nearestInfo[s.nearestPoiId]?.lastVerifiedAt ?? null,
          }
        : null,
      countsByRadius: s.counts,
      outsideNeighborhoodByRadius: s.outsideCounts,
    })),
    otherServices: result.otherServices.map((s) => ({
      ...s,
      label: SERVICE_LABELS[s.serviceType] ?? s.serviceType,
    })),
    radiusSummaries: result.radiusSummaries,
  };
}

const statusOf = (code: NeighborhoodApiStatus) => ({
  status: code,
  statusLabel: STATUS_LABELS[code],
});

const round1 = (x: number) => Math.round(x * 10) / 10;

function pointSql(point: { latitude: number; longitude: number }) {
  return Prisma.sql`ST_SetSRID(ST_MakePoint(${point.longitude}::float8, ${point.latitude}::float8), 4326)::geography`;
}

/**
 * Endeks kategorilerindeki kanonik ve etkin noktalar. Parkta mesafe alan
 * kenarınadır; bu yüzden park adayları merkezden 10 km'ye kadar taranır
 * (neighborhood_service_access ile aynı kural).
 */
function nearSql(
  point: { latitude: number; longitude: number },
  radiusM: number,
  category?: CategoryKey,
) {
  const p = pointSql(point);
  return Prisma.sql`
    SELECT s.id, s.name, s."serviceType", s."analysisCategory", s."sourceId", s.location,
      ST_Distance(CASE WHEN s."analysisCategory" = 'GREEN_ENVIRONMENT' AND s.geometry IS NOT NULL
        THEN s.geometry::geography ELSE s.location END, ${p}) AS d
    FROM neighborhood_service_points s
    WHERE s."includeInIndex" AND ST_DWithin(s.location, ${p}, 10000)
      AND (s."analysisCategory" = 'GREEN_ENVIRONMENT' OR ST_DWithin(s.location, ${p}, ${radiusM}))
      ${category ? Prisma.sql`AND s."analysisCategory" = ${category}` : Prisma.empty}`;
}
