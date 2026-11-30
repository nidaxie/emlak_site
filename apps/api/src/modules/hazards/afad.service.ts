import {
  BadGatewayException,
  Injectable,
  InternalServerErrorException,
  ServiceUnavailableException,
} from '@nestjs/common';

import { PrismaService } from '../../database/prisma/prisma.service';

type AfadEvent = {
  eventID?: string;
  date?: string;
  latitude?: string | number;
  longitude?: string | number;
  depth?: string | number | null;
  magnitude?: string | number | null;
  type?: string | null;
  location?: string | null;
  isEventUpdate?: boolean;
  lastUpdateDate?: string | null;
  [key: string]: unknown;
};

@Injectable()
export class AfadService {
  private readonly endpoint =
    'https://servisnet.afad.gov.tr/apigateway/deprem/apiv2/event/filter';

  constructor(private readonly prisma: PrismaService) {}

  async syncLatestEvents() {
    let response: Response;

    try {
      response = await fetch(
        `${this.endpoint}?limit=1000&format=json`,
        { signal: AbortSignal.timeout(20000) },
      );
    } catch {
      throw new ServiceUnavailableException(
        'AFAD servisine şu anda ulaşılamıyor.',
      );
    }

    if (!response.ok) {
      throw new BadGatewayException(
        `AFAD servisi HTTP ${response.status} yanıtı verdi.`,
      );
    }

    let events: AfadEvent[];

    try {
      const payload: unknown = await response.json();

      if (!Array.isArray(payload)) {
        throw new Error('AFAD yanıtı dizi formatında değil.');
      }

      events = payload as AfadEvent[];
    } catch {
      throw new BadGatewayException('AFAD yanıtı okunamadı.');
    }

    const sources = await this.prisma.$queryRaw<
      Array<{ id: string }>
    >`
      SELECT id::text
      FROM hazard_data_sources
      WHERE code = 'AFAD_EVENT_API'
      LIMIT 1
    `;

    const source = sources[0];

    if (!source) {
      throw new InternalServerErrorException(
        'AFAD veri kaynağı veritabanında bulunamadı.',
      );
    }

    let inserted = 0;
    let updated = 0;
    let skipped = 0;

    for (const event of events) {
      const externalId = String(event.eventID ?? '').trim();
      const occurredAt = String(event.date ?? '').trim();

      const latitude = Number(event.latitude);
      const longitude = Number(event.longitude);

      const depth =
        event.depth == null || event.depth === ''
          ? null
          : Number(event.depth);

      const magnitude =
        event.magnitude == null || event.magnitude === ''
          ? null
          : Number(event.magnitude);

      if (
        !externalId ||
        !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(occurredAt) ||
        !Number.isFinite(latitude) ||
        latitude < -90 ||
        latitude > 90 ||
        !Number.isFinite(longitude) ||
        longitude < -180 ||
        longitude > 180 ||
        (depth !== null && (!Number.isFinite(depth) || depth < 0)) ||
        (magnitude !== null &&
          (!Number.isFinite(magnitude) || magnitude < -2 || magnitude > 10))
      ) {
        skipped++;
        continue;
      }

      const existing = await this.prisma.$queryRaw<
        Array<{ id: string }>
      >`
        SELECT id::text
        FROM earthquake_events
        WHERE "sourceId" = ${source.id}::uuid
          AND "externalId" = ${externalId}
        LIMIT 1
      `;

      await this.prisma.$executeRaw`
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
        VALUES (
          gen_random_uuid(),
          ${source.id}::uuid,
          ${externalId},
          'AFAD'::"EarthquakeEventProvider",
          ${occurredAt}::timestamp,
          ${latitude},
          ${longitude},
          ${depth},
          ${magnitude},
          ${event.type ?? null},
          'EARTHQUAKE',
          ${event.location ?? null},
          ${JSON.stringify(event)}::jsonb,
          NOW()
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
      `;

      if (existing.length > 0) {
        updated++;
      } else {
        inserted++;
      }
    }

    await this.prisma.$executeRaw`
      UPDATE hazard_data_sources
      SET "retrievedAt" = NOW(),
          "updatedAt" = NOW()
      WHERE id = ${source.id}::uuid
    `;

    return {
      provider: 'AFAD',
      fetched: events.length,
      inserted,
      updated,
      skipped,
      retrievedAt: new Date().toISOString(),
    };
  }
}
