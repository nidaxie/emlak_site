import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../database/prisma/prisma.service';
import type { AuthUser } from '../../common/auth/auth-user';
import { LocationSubjectService } from '../spatial/location-subject.service';

@Injectable()
export class HazardsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly subjects: LocationSubjectService,
  ) {}

  // Eski (FAZ 5) ayrıntılı deprem görünümü; admin deprem analizi ekranı
  // kullanır. FAZ 6 Paket 2: ilan merkezî görünürlük kurallarıyla okunur
  // (taslak, pasif, silinmiş, moderasyonla engellenmiş veya hesabı askıda
  // ilanlar yalnız sahibine ve ADMIN'e görünür; diğerlerine 404) ve yalnız
  // doğrulanmış konum kullanılır (doğrulanmamış koordinatla analiz yapılmaz).
  async getPropertyHazards(propertyId: string, viewer?: AuthUser) {
    const subject = await this.subjects.loadForViewer(
      'property',
      propertyId,
      viewer,
    );

    if (
      !subject.locationConfirmed ||
      subject.latitude == null ||
      subject.longitude == null
    ) {
      return {
        status: 'INSUFFICIENT_DATA',
        message: 'İlan için doğrulanmış konum bulunmuyor.',
        nearestFault: null,
        nearbyEarthquakes: [],
      };
    }

    const property = {
      id: subject.id,
      latitude: subject.latitude,
      longitude: subject.longitude,
    };

    const nearestFault = await this.prisma.$queryRaw<
      Array<{
        name: string | null;
        faultType: string | null;
        distanceKm: number;
      }>
    >`
      SELECT
        name,
        "faultType",
        ST_Distance(
          geometry::geography,
          ST_SetSRID(
            ST_MakePoint(${property.longitude}, ${property.latitude}),
            4326
          )::geography
        ) / 1000.0 AS "distanceKm"
      FROM fault_segments
      WHERE geometry IS NOT NULL
      ORDER BY geometry::geography <-> ST_SetSRID(
        ST_MakePoint(${property.longitude}, ${property.latitude}),
        4326
      )::geography
      LIMIT 1
    `;

    const nearbyFaults = await this.prisma.$queryRaw<
      Array<{
        id: string;
        name: string | null;
        faultType: string | null;
        lengthKm: number | null;
        geometry: string;
        distanceKm: number;
      }>
    >`
      SELECT
        id::text AS id,
        name,
        "faultType",
        ROUND((ST_Length(geometry::geography) / 1000)::numeric, 2)::float8 AS "lengthKm",
        ST_AsGeoJSON(geometry) AS geometry,
        ST_Distance(
          geometry::geography,
          ST_SetSRID(
            ST_MakePoint(${property.longitude}, ${property.latitude}),
            4326
          )::geography
        ) / 1000.0 AS "distanceKm"
      FROM fault_segments
      WHERE geometry IS NOT NULL
        AND ST_DWithin(
          geometry::geography,
          ST_SetSRID(
            ST_MakePoint(${property.longitude}, ${property.latitude}),
            4326
          )::geography,
          50000
        )
      ORDER BY "distanceKm" ASC
      LIMIT 500
    `;

    const nearbyFaultsGeoJson = {
      type: 'FeatureCollection',
      features: nearbyFaults.map((fault) => ({
        type: 'Feature',
        geometry: JSON.parse(fault.geometry) as unknown,
        properties: {
          id: fault.id,
          name: fault.name,
          faultType: fault.faultType,
          lengthKm: fault.lengthKm,
          distanceKm: fault.distanceKm,
        },
      })),
    };

    const nearbyEarthquakes = await this.prisma.$queryRaw<
      Array<{
        externalId: string;
        occurredAt: Date;
        magnitude: number | null;
        depthKm: number | null;
        locationText: string | null;
        distanceKm: number;
      }>
    >`
      SELECT
        "externalId",
        "occurredAt",
        magnitude::float8 AS magnitude,
        "depthKm"::float8 AS "depthKm",
        "locationText",
        ST_Distance(
          location,
          ST_SetSRID(
            ST_MakePoint(${property.longitude}, ${property.latitude}),
            4326
          )::geography
        ) / 1000.0 AS "distanceKm"
      FROM earthquake_events
      WHERE location IS NOT NULL
        AND "isCanonical"
        AND ST_DWithin(
          location,
          ST_SetSRID(
            ST_MakePoint(${property.longitude}, ${property.latitude}),
            4326
          )::geography,
          50000
        )
      ORDER BY "occurredAt" DESC
      LIMIT 100
    `;

    const earthquakeDistanceBands = await this.prisma.$queryRaw<
      Array<{
        distanceBand: string;
        totalEarthquakes: number;
        afad: number;
        usgs: number;
        maxMagnitude: number | null;
        averageDepthKm: number | null;
        nearestEarthquakeKm: number | null;
      }>
    >`
      WITH property_point AS (
        SELECT ST_SetSRID(
          ST_MakePoint(${property.longitude}, ${property.latitude}),
          4326
        )::geography AS point
      ),
      nearby AS (
        SELECT
          e.provider::text AS provider,
          e.magnitude::float8 AS magnitude,
          e."depthKm"::float8 AS depth_km,
          ST_Distance(e.location, p.point) AS distance_m
        FROM earthquake_events e
        CROSS JOIN property_point p
        WHERE e.location IS NOT NULL
          AND e."isCanonical"
          AND ST_DWithin(e.location, p.point, 50000)
      ),
      banded AS (
        SELECT *,
          CASE
            WHEN distance_m <= 10000 THEN '0-10 km'
            WHEN distance_m <= 25000 THEN '10-25 km'
            ELSE '25-50 km'
          END AS distance_band
        FROM nearby
      )
      SELECT
        distance_band AS "distanceBand",
        COUNT(*)::int AS "totalEarthquakes",
        COUNT(*) FILTER (WHERE provider = 'AFAD')::int AS afad,
        COUNT(*) FILTER (WHERE provider = 'USGS')::int AS usgs,
        MAX(magnitude)::float8 AS "maxMagnitude",
        AVG(depth_km)::float8 AS "averageDepthKm",
        (MIN(distance_m) / 1000.0)::float8 AS "nearestEarthquakeKm"
      FROM banded
      GROUP BY distance_band
      ORDER BY CASE distance_band
        WHEN '0-10 km' THEN 1
        WHEN '10-25 km' THEN 2
        ELSE 3
      END
    `;

    const annualEarthquakeStats = await this.prisma.$queryRaw<
      Array<{
        year: number;
        earthquakeCount: number;
        maxMagnitude: number | null;
        averageMagnitude: number | null;
        averageDepthKm: number | null;
      }>
    >`
      WITH property_point AS (
        SELECT ST_SetSRID(
          ST_MakePoint(${property.longitude}, ${property.latitude}),
          4326
        )::geography AS point
      )
      SELECT
        EXTRACT(YEAR FROM e."occurredAt")::int AS year,
        COUNT(*)::int AS "earthquakeCount",
        MAX(e.magnitude)::float8 AS "maxMagnitude",
        AVG(e.magnitude)::float8 AS "averageMagnitude",
        AVG(e."depthKm")::float8 AS "averageDepthKm"
      FROM earthquake_events e
      CROSS JOIN property_point p
      WHERE e.location IS NOT NULL
        AND e."isCanonical"
        AND ST_DWithin(e.location, p.point, 50000)
      GROUP BY EXTRACT(YEAR FROM e."occurredAt")
      ORDER BY year
    `;

    const earthquakeClusters = await this.prisma.$queryRaw<
      Array<{
        year: number;
        clusterId: number;
        earthquakeCount: number;
        maxMagnitude: number | null;
        firstEarthquake: Date;
        lastEarthquake: Date;
        spreadKm: number | null;
        latitude: number;
        longitude: number;
      }>
    >`
      WITH property_point AS (
        SELECT ST_SetSRID(
          ST_MakePoint(${property.longitude}, ${property.latitude}),
          4326
        )::geography AS point
      ),
      nearby AS (
        SELECT
          e.id,
          e."occurredAt",
          e.magnitude::float8 AS magnitude,
          ST_Transform(e.location::geometry, 32636) AS geom
        FROM earthquake_events e
        CROSS JOIN property_point p
        WHERE e.location IS NOT NULL
          AND e."isCanonical"
          AND ST_DWithin(e.location, p.point, 50000)
      ),
      clustered AS (
        SELECT *,
          ST_ClusterDBSCAN(
            geom,
            eps := 3000,
            minpoints := 3
          ) OVER (
            PARTITION BY date_trunc('year', "occurredAt")
          ) AS cluster_id
        FROM nearby
      )
      SELECT
        EXTRACT(YEAR FROM "occurredAt")::int AS year,
        cluster_id AS "clusterId",
        COUNT(*)::int AS "earthquakeCount",
        MAX(magnitude)::float8 AS "maxMagnitude",
        MIN("occurredAt") AS "firstEarthquake",
        MAX("occurredAt") AS "lastEarthquake",
        ROUND(
          (ST_MaxDistance(ST_Collect(geom), ST_Collect(geom)) / 1000.0)::numeric,
          2
        )::float8 AS "spreadKm",
        ST_Y(ST_Transform(ST_Centroid(ST_Collect(geom)), 4326))::float8 AS latitude,
        ST_X(ST_Transform(ST_Centroid(ST_Collect(geom)), 4326))::float8 AS longitude
      FROM clustered
      WHERE cluster_id IS NOT NULL
      GROUP BY year, cluster_id
      ORDER BY COUNT(*) DESC
    `;

    const earthquakeClusterSummaryResult = await this.prisma.$queryRaw<
      Array<{
        totalClusters: number;
        clusteredEarthquakes: number;
        totalNearbyEarthquakes: number;
        noiseEarthquakes: number;
        clusteredPercentage: number;
      }>
    >`
      WITH property_point AS (
        SELECT ST_SetSRID(
          ST_MakePoint(${property.longitude}, ${property.latitude}),
          4326
        )::geography AS point
      ),
      nearby AS (
        SELECT
          e.id,
          e."occurredAt",
          ST_Transform(e.location::geometry, 32636) AS geom
        FROM earthquake_events e
        CROSS JOIN property_point p
        WHERE e.location IS NOT NULL
          AND e."isCanonical"
          AND ST_DWithin(e.location, p.point, 50000)
      ),
      clustered AS (
        SELECT *,
          ST_ClusterDBSCAN(
            geom,
            eps := 3000,
            minpoints := 3
          ) OVER (
            PARTITION BY date_trunc('year', "occurredAt")
          ) AS cluster_id
        FROM nearby
      ),
      cluster_stats AS (
        SELECT
          date_trunc('year', "occurredAt") AS year,
          cluster_id,
          COUNT(*)::int AS earthquake_count
        FROM clustered
        WHERE cluster_id IS NOT NULL
        GROUP BY 1, 2
      ),
      totals AS (
        SELECT
          (SELECT COUNT(*)::int FROM nearby) AS total_nearby,
          COALESCE(
            (SELECT SUM(earthquake_count)::int FROM cluster_stats),
            0
          ) AS clustered_total,
          (SELECT COUNT(*)::int FROM cluster_stats) AS cluster_total
      )
      SELECT
        cluster_total AS "totalClusters",
        clustered_total AS "clusteredEarthquakes",
        total_nearby AS "totalNearbyEarthquakes",
        (total_nearby - clustered_total)::int AS "noiseEarthquakes",
        CASE
          WHEN total_nearby > 0
          THEN ROUND((100.0 * clustered_total / total_nearby)::numeric, 2)::float8
          ELSE 0::float8
        END AS "clusteredPercentage"
      FROM totals
    `;

    const earthquakeClusterSummary = earthquakeClusterSummaryResult[0];

    return {
      status: nearbyEarthquakes.length > 0 ? 'AVAILABLE' : 'PARTIAL_DATA',
      property: {
        id: property.id,
        latitude: property.latitude,
        longitude: property.longitude,
      },
      analysisRadiusKm: 50,
      nearestFault: nearestFault[0] ?? null,
      nearbyFaultsGeoJson,
      earthquakeDistanceBands,
      annualEarthquakeStats,
      earthquakeClusters,
      earthquakeClusterSummary,
      nearbyEarthquakes,
      limitations:
        nearbyEarthquakes.length === 0
          ? ['AFAD tarihsel deprem kayıtları henüz yüklenmedi.']
          : [],
      disclaimer:
        'Bu sonuçlar tarihsel deprem ve fay konumu bilgileridir; gelecekteki depremleri veya binanın güvenliğini tahmin etmez.',
    };
  }
}
