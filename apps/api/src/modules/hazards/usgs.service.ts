import {
  BadGatewayException,
  Injectable,
  InternalServerErrorException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { PrismaService } from '../../database/prisma/prisma.service';

type UsgsFeature = {
  id?: string;
  properties?: {
    time?: number;
    mag?: number | null;
    magType?: string | null;
    place?: string | null;
    type?: string | null;
  };
  geometry?: {
    coordinates?: number[];
  };
};

type EarthquakeRow = {
  externalId: string;
  occurredAt: string;
  latitude: number;
  longitude: number;
  depth: number | null;
  magnitude: number | null;
  magnitudeType: string | null;
  eventType: string;
  locationText: string | null;
  rawPayload: UsgsFeature;
};

@Injectable()
export class UsgsService {
  private readonly endpoint =
    'https://earthquake.usgs.gov/fdsnws/event/1/query';

  private readonly recordLimit = 20000;
  private readonly batchSize = 500;

  constructor(private readonly prisma: PrismaService) {}

  async syncRange(startDate: string, endDate: string) {
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(startDate) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(endDate)
    ) {
      throw new BadGatewayException('Tarih YYYY-MM-DD biçiminde olmalıdır.');
    }

    const start = new Date(`${startDate}T00:00:00.000Z`);
    const end = new Date(`${endDate}T23:59:59.999Z`);

    if (
      !Number.isFinite(start.getTime()) ||
      !Number.isFinite(end.getTime()) ||
      start.toISOString().slice(0, 10) !== startDate ||
      end.toISOString().slice(0, 10) !== endDate ||
      start > end
    ) {
      throw new BadGatewayException('Geçersiz tarih aralığı.');
    }

    const sources = await this.prisma.$queryRaw<
      Array<{ id: string }>
    >`
      SELECT id::text
      FROM hazard_data_sources
      WHERE code = 'USGS_EARTHQUAKE_API'
      LIMIT 1
    `;

    const source = sources[0];

    if (!source) {
      throw new InternalServerErrorException(
        'USGS veri kaynağı bulunamadı.',
      );
    }

    const totals = {
      fetched: 0,
      inserted: 0,
      updated: 0,
      skipped: 0,
      intervals: 0,
    };

    await this.syncInterval(
      start.getTime(),
      end.getTime(),
      source.id,
      totals,
    );

    await this.prisma.$executeRaw`
      UPDATE hazard_data_sources
      SET "retrievedAt" = NOW(),
          "updatedAt" = NOW()
      WHERE id = ${source.id}::uuid
    `;

    return {
      provider: 'USGS',
      minimumMagnitude: 2,
      requestedRange: { startDate, endDate },
      ...totals,
      retrievedAt: new Date().toISOString(),
    };
  }

  private async syncInterval(
    startMs: number,
    endMs: number,
    sourceId: string,
    totals: {
      fetched: number;
      inserted: number;
      updated: number;
      skipped: number;
      intervals: number;
    },
  ): Promise<void> {
    const url = new URL(this.endpoint);

    url.searchParams.set('format', 'geojson');
    url.searchParams.set('starttime', new Date(startMs).toISOString());
    url.searchParams.set('endtime', new Date(endMs).toISOString());
    url.searchParams.set('minlatitude', '34');
    url.searchParams.set('maxlatitude', '43');
    url.searchParams.set('minlongitude', '25');
    url.searchParams.set('maxlongitude', '46');
    url.searchParams.set('minmagnitude', '2');
    url.searchParams.set('limit', String(this.recordLimit));
    url.searchParams.set('orderby', 'time-asc');

    let response: Response;

    try {
      response = await fetch(url, {
        signal: AbortSignal.timeout(60000),
      });
    } catch {
      throw new ServiceUnavailableException(
        'USGS servisine şu anda ulaşılamıyor.',
      );
    }

    if (!response.ok) {
      throw new BadGatewayException(
        `USGS HTTP ${response.status} yanıtı verdi.`,
      );
    }

    const payload = await response.json() as {
      features?: UsgsFeature[];
    };

    if (!Array.isArray(payload.features)) {
      throw new BadGatewayException(
        'USGS yanıtı GeoJSON features dizisi içermiyor.',
      );
    }

    totals.intervals++;
    totals.fetched += payload.features.length;

    if (payload.features.length >= this.recordLimit) {
      if (endMs - startMs <= 1000) {
        throw new BadGatewayException(
          'USGS kayıt sınırı çok dar bir zaman aralığında da doldu. Eksik aktarımı önlemek için işlem durduruldu.',
        );
      }

      const midpoint = Math.floor((startMs + endMs) / 2);

      await this.syncInterval(
        startMs,
        midpoint,
        sourceId,
        totals,
      );

      await this.syncInterval(
        midpoint + 1,
        endMs,
        sourceId,
        totals,
      );

      return;
    }

    const rows: EarthquakeRow[] = [];

    for (const feature of payload.features) {
      const externalId = String(feature.id ?? '').trim();
      const coordinates = feature.geometry?.coordinates;
      const properties = feature.properties;

      const longitude = Number(coordinates?.[0]);
      const latitude = Number(coordinates?.[1]);

      const depth = coordinates?.[2] == null
        ? null
        : Number(coordinates[2]);

      const magnitude = properties?.mag == null
        ? null
        : Number(properties.mag);

      const timestamp = Number(properties?.time);

      if (
        !externalId ||
        !Number.isFinite(timestamp) ||
        !Number.isFinite(latitude) ||
        latitude < -90 ||
        latitude > 90 ||
        !Number.isFinite(longitude) ||
        longitude < -180 ||
        longitude > 180 ||
        (depth !== null &&
          (!Number.isFinite(depth) || depth < 0)) ||
        (magnitude !== null &&
          (!Number.isFinite(magnitude) ||
            magnitude < -2 ||
            magnitude > 10))
      ) {
        totals.skipped++;
        continue;
      }

      rows.push({
        externalId,
        occurredAt: new Date(timestamp).toISOString(),
        latitude,
        longitude,
        depth,
        magnitude,
        magnitudeType: properties?.magType ?? null,
        eventType: properties?.type ?? 'earthquake',
        locationText: properties?.place ?? null,
        rawPayload: feature,
      });
    }

    for (let i = 0; i < rows.length; i += this.batchSize) {
      const batch = rows.slice(i, i + this.batchSize);
      const json = JSON.stringify(batch);

      const result = await this.prisma.$queryRaw<
        Array<{ inserted: number; updated: number }>
      >`
        WITH incoming AS (
          SELECT *
          FROM jsonb_to_recordset(${json}::jsonb) AS x(
            "externalId" text,
            "occurredAt" timestamptz,
            latitude double precision,
            longitude double precision,
            depth double precision,
            magnitude double precision,
            "magnitudeType" text,
            "eventType" text,
            "locationText" text,
            "rawPayload" jsonb
          )
        ),
        upserted AS (
          INSERT INTO earthquake_events (
            id,
            "sourceId",
            "externalId",
            provider,
            "occurredAt",
            latitude,
            longitude,
            "depthKm",
            magnitude,
            "magnitudeType",
            "eventType",
            "locationText",
            "rawPayload",
            "updatedAt"
          )
          SELECT
            gen_random_uuid(),
            ${sourceId}::uuid,
            i."externalId",
            'USGS'::"EarthquakeEventProvider",
            i."occurredAt"::timestamp,
            i.latitude,
            i.longitude,
            i.depth,
            i.magnitude,
            i."magnitudeType",
            i."eventType",
            i."locationText",
            i."rawPayload",
            NOW()
          FROM incoming i
          WHERE EXISTS (
            SELECT 1
            FROM hazard_country_boundaries country
            WHERE country."countryCode" = 'TR'
              AND ST_Covers(
                country.geometry,
                ST_SetSRID(ST_MakePoint(i.longitude, i.latitude), 4326)
              )
          )
          ON CONFLICT ("sourceId", "externalId")
          DO UPDATE SET
            "occurredAt" = EXCLUDED."occurredAt",
            latitude = EXCLUDED.latitude,
            longitude = EXCLUDED.longitude,
            "depthKm" = EXCLUDED."depthKm",
            magnitude = EXCLUDED.magnitude,
            "magnitudeType" = EXCLUDED."magnitudeType",
            "eventType" = EXCLUDED."eventType",
            "locationText" = EXCLUDED."locationText",
            "rawPayload" = EXCLUDED."rawPayload",
            "updatedAt" = NOW()
          RETURNING (xmax = 0) AS was_inserted
        )
        SELECT
          COUNT(*) FILTER (WHERE was_inserted)::int AS inserted,
          COUNT(*) FILTER (WHERE NOT was_inserted)::int AS updated
        FROM upserted
      `;

      totals.inserted += Number(result[0]?.inserted ?? 0);
      totals.updated += Number(result[0]?.updated ?? 0);
    }
  }
}
