import {
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { PrismaService } from '../database/prisma/prisma.service';

export type HealthReport = {
  status: 'ok';
  checks: {
    database: 'up';
    postgis: 'up';
  };
};

export type ReadinessReport = {
  /** 'degraded': the API serves requests, but location confirmation fails closed. */
  status: 'ok' | 'degraded';
  checks: {
    database: 'up';
    postgis: 'up';
    /**
     * Country (geoBoundaries ADM0, or the Natural Earth fallback), province
     * and district boundaries are active and every catalog province and
     * district has a polygon. Only up/down is exposed, no counts.
     */
    locationBoundaries: 'up' | 'down';
  };
};

@Injectable()
export class HealthService {
  private readonly logger = new Logger(HealthService.name);

  constructor(private readonly prisma: PrismaService) {}

  async check(): Promise<HealthReport> {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
    } catch (error) {
      this.logger.error(
        'Database health check failed',
        error instanceof Error ? error.stack : String(error),
      );
      throw new ServiceUnavailableException('Database unavailable');
    }

    const extensions = await this.prisma.$queryRaw<Array<{ extname: string }>>`
      SELECT extname FROM pg_extension WHERE extname = 'postgis'
    `;

    if (extensions.length === 0) {
      throw new ServiceUnavailableException(
        'PostGIS extension is not available',
      );
    }

    return {
      status: 'ok',
      checks: {
        database: 'up',
        postgis: 'up',
      },
    };
  }

  /**
   * Readiness: liveness plus the boundary data that location confirmation
   * needs. Not used by the container healthcheck, so missing boundaries
   * never take public pages down; confirmation itself fails closed.
   */
  async ready(): Promise<ReadinessReport> {
    const live = await this.check();
    let boundaries: 'up' | 'down' = 'down';
    try {
      const [row] = await this.prisma.$queryRaw<
        Array<{ country: boolean; cities: boolean; districts: boolean }>
      >`
        SELECT
          (EXISTS (SELECT 1 FROM admin_boundaries WHERE level = 'ADM0' AND "isActive")
            OR EXISTS (SELECT 1 FROM location_boundaries WHERE code = 'TUR')) AS country,
          (EXISTS (SELECT 1 FROM cities WHERE "sourceId" IS NOT NULL)
            AND NOT EXISTS (
              SELECT 1 FROM cities c WHERE c."sourceId" IS NOT NULL AND NOT EXISTS (
                SELECT 1 FROM admin_boundaries b
                 WHERE b.level = 'ADM1' AND b."isActive" AND b."matchStatus" = 'MATCHED'
                   AND b."cityId" = c.id))) AS cities,
          (EXISTS (SELECT 1 FROM districts WHERE "sourceId" IS NOT NULL)
            AND NOT EXISTS (
              SELECT 1 FROM districts d WHERE d."sourceId" IS NOT NULL AND NOT EXISTS (
                SELECT 1 FROM admin_boundaries b
                 WHERE b.level = 'ADM2' AND b."isActive" AND b."matchStatus" = 'MATCHED'
                   AND b."districtId" = d.id))) AS districts
      `;
      if (row?.country && row.cities && row.districts) boundaries = 'up';
    } catch (error) {
      this.logger.error(
        'Boundary readiness check failed',
        error instanceof Error ? error.stack : String(error),
      );
    }
    return {
      status: boundaries === 'up' ? 'ok' : 'degraded',
      checks: { ...live.checks, locationBoundaries: boundaries },
    };
  }
}
