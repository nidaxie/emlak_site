import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../database/prisma/prisma.service';
import { Prisma } from '../../generated/prisma/client';
import {
  ADMIN_MAP_EVENT_LIMIT,
  type AdminMapEventsDto,
  type AdminMapFaultsDto,
  type MapBoundsDto,
} from './dto/admin-earthquake-map.dto';
import { faultKey, mtaText } from './earthquake-analysis.queries';
import { HazardDataVersionService } from './hazard-data-version.service';

// Yönetim deprem haritasının salt okunur konumsal sorguları. Skor, analiz ve
// kayıtlı sonuç üretmez veya değiştirmez; yalnız görünür alandaki veriyi okur.

/** Bu yakınlıktan önce segmentler fay bazında birleştirilip çizilir. */
export const FAULT_SEGMENT_MIN_ZOOM = 9;
const FAULT_LIMIT = 4000;
const SUBJECT_LIMIT = 2000;

/** Ekranda yaklaşık bir pikselden küçük ayrıntı gönderilmez (derece). */
export const faultTolerance = (zoom: number) =>
  Math.max(0.00005, Math.min(0.03, 360 / (256 * 2 ** zoom)));

const envelope = (b: MapBoundsDto) =>
  Prisma.sql`ST_MakeEnvelope(${b.minLng}::float8, ${b.minLat}::float8, ${b.maxLng}::float8, ${b.maxLat}::float8, 4326)`;

@Injectable()
export class EarthquakeAdminMapService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly versions: HazardDataVersionService,
  ) {}

  /** Tekilleştirilmiş (kanonik) AFAD ve USGS olayları; en büyükten başlar. */
  async events(query: AdminMapEventsDto) {
    const limit = query.limit ?? ADMIN_MAP_EVENT_LIMIT;
    const minMagnitude = query.minMagnitude ?? 4;
    const catalogEnd = (await this.versions.snapshot()).catalog.lastEventAt;
    const where = Prisma.sql`
      WHERE ev."isCanonical" AND ev.location IS NOT NULL
        AND ev.latitude BETWEEN ${query.minLat} AND ${query.maxLat}
        AND ev.longitude BETWEEN ${query.minLng} AND ${query.maxLng}
        ${minMagnitude > 0 ? Prisma.sql`AND ev.magnitude >= ${minMagnitude}` : Prisma.empty}
        ${query.years && catalogEnd ? Prisma.sql`AND ev."occurredAt" > ${catalogEnd}::timestamp - make_interval(years => ${query.years}::int)` : Prisma.empty}
        ${query.provider ? Prisma.sql`AND ev.provider = ${query.provider}::"EarthquakeEventProvider"` : Prisma.empty}`;
    const [items, total] = await Promise.all([
      this.prisma.$queryRaw<Array<Record<string, unknown>>>`
        SELECT ev.id::text AS id, ev.provider::text AS provider,
          ev."occurredAt", ev.magnitude::float8 AS magnitude,
          COALESCE(ev."magnitudeTypeStd", ev."magnitudeType") AS "magnitudeType",
          ev."depthKm"::float8 AS "depthKm", ev."locationText",
          round(ev.latitude, 4)::float8 AS latitude,
          round(ev.longitude, 4)::float8 AS longitude
        FROM earthquake_events ev ${where}
        ORDER BY ev.magnitude DESC NULLS LAST, ev."occurredAt" DESC
        LIMIT ${limit}`,
      this.prisma.$queryRaw<Array<{ total: number }>>`
        SELECT count(*)::int AS total FROM earthquake_events ev ${where}`,
    ]);
    const matched = total[0]?.total ?? 0;
    return {
      items,
      total: matched,
      limit,
      limited: matched > items.length,
      order: 'magnitude desc',
      filter: {
        minMagnitude,
        years: query.years ?? null,
        provider: query.provider ?? null,
      },
      catalogEnd,
    };
  }

  /**
   * MTA diri fay geometrileri; uzak ölçekte fay bazında birleştirilir. Segmentler çok parçalı olduğundan
   * ST_Collect tek MultiLineString’e indirgenir; aksi hâlde ST_LineMerge boş geometri döndürür.
   */
  async faults(query: AdminMapFaultsDto) {
    const tolerance = faultTolerance(query.zoom);
    const bySegment = query.zoom >= FAULT_SEGMENT_MIN_ZOOM;
    const rows = bySegment
      ? await this.prisma.$queryRaw<FaultRow[]>`
          SELECT f.id::text AS id, ${mtaText('f', 'FAY_ADI')} AS name,
            ${mtaText('f', 'SEGMENT_ADI')} AS "segmentName",
            1 AS "segmentCount", s.name AS source,
            ST_AsGeoJSON(ST_SimplifyPreserveTopology(f.geometry, ${tolerance}::float8), 5) AS geometry
          FROM fault_segments f JOIN hazard_data_sources s ON s.id = f."sourceId"
          WHERE f.geometry && ${envelope(query)}
          ORDER BY f.id LIMIT ${FAULT_LIMIT + 1}`
      : await this.prisma.$queryRaw<FaultRow[]>`
          SELECT ${faultKey('f')} AS id, min(${mtaText('f', 'FAY_ADI')}) AS name,
            NULL::text AS "segmentName", count(*)::int AS "segmentCount",
            min(s.name) AS source,
            ST_AsGeoJSON(ST_Simplify(ST_LineMerge(ST_CollectionHomogenize(ST_Collect(f.geometry))), ${tolerance}::float8, true), 3) AS geometry
          FROM fault_segments f JOIN hazard_data_sources s ON s.id = f."sourceId"
          WHERE f.geometry && ${envelope(query)}
          GROUP BY 1 ORDER BY 1 LIMIT ${FAULT_LIMIT + 1}`;
    const shown = rows.slice(0, FAULT_LIMIT);
    return {
      type: 'FeatureCollection' as const,
      grouping: bySegment ? ('SEGMENT' as const) : ('FAULT' as const),
      limited: rows.length > FAULT_LIMIT,
      features: shown.map(({ geometry, ...properties }) => ({
        type: 'Feature' as const,
        geometry: JSON.parse(geometry) as unknown,
        properties,
      })),
    };
  }

  /** Konumu doğrulanmış ilan ve projeler ile kayıtlı deprem analizleri. */
  async subjects() {
    const snapshot = await this.versions.snapshot();
    const items = await this.prisma.$queryRaw<Array<Record<string, unknown>>>`
      WITH s AS (
        SELECT 'property' AS kind, p.id, p.title, p."cityId", p."districtId",
          p.latitude, p.longitude, p."locationStatus", p."addressFingerprint",
          p."confirmedAddressFingerprint", p."deletedAt"
        FROM properties p
        UNION ALL
        SELECT 'project', j.id, j.name, j."cityId", j."districtId",
          j.latitude, j.longitude, j."locationStatus", j."addressFingerprint",
          j."confirmedAddressFingerprint", j."deletedAt"
        FROM projects j
      )
      SELECT s.kind, s.id::text AS "subjectId", s.title,
        c.name AS city, d.name AS district,
        s.latitude::float8 AS latitude, s.longitude::float8 AS longitude,
        a.score::float8 AS score, a."scoreClass", a."computedAt",
        CASE WHEN a.id IS NULL THEN 'PENDING'
          WHEN a.status IN ('COMPLETED', 'PARTIAL', 'NO_DATA')
            AND (a."algorithmVersion" IS DISTINCT FROM ${snapshot.algorithmVersion}
              OR a."dataVersion" IS DISTINCT FROM ${snapshot.dataVersion})
          THEN 'STALE' ELSE a.status::text END AS status
      FROM s
      LEFT JOIN cities c ON c.id = s."cityId"
      LEFT JOIN districts d ON d.id = s."districtId"
      LEFT JOIN location_analyses a ON a."analysisType" = 'EARTHQUAKE'
        AND ((s.kind = 'property' AND a."propertyId" = s.id)
          OR (s.kind = 'project' AND a."projectId" = s.id))
      WHERE s."deletedAt" IS NULL AND s."locationStatus" = 'CONFIRMED'
        AND s."confirmedAddressFingerprint" = s."addressFingerprint"
        AND s.latitude IS NOT NULL AND s.longitude IS NOT NULL
      ORDER BY s.kind, s.title, s.id
      LIMIT ${SUBJECT_LIMIT}`;
    return { items, limited: items.length === SUBJECT_LIMIT };
  }
}

type FaultRow = {
  id: string;
  name: string | null;
  segmentName: string | null;
  segmentCount: number;
  source: string;
  geometry: string;
};
