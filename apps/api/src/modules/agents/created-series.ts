import { BadRequestException } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import type { PrismaService } from '../../database/prisma/prisma.service';
import {
  parseCreatedBound,
  registrationPoints,
} from '../users/admin-user-query';
import type { AgentSummaryQueryDto } from './dto/agent-summary-query.dto';

/** Tables whose admin summary exposes a "created" series. */
const seriesTables = {
  agent_profiles: Prisma.sql`agent_profiles`,
  developer_profiles: Prisma.sql`developer_profiles`,
  projects: Prisma.sql`projects`,
} as const;

export type CreatedSeriesTable = keyof typeof seriesTables;

/**
 * Buckets rows by createdAt for the admin dashboard. Returns null when no
 * range is requested. Soft-deleted rows still count: the series shows what
 * was created in the period, not what is alive now.
 */
export async function createdSeries(
  prisma: PrismaService,
  table: CreatedSeriesTable,
  query: AgentSummaryQueryDto,
  /** Extra AND condition on the table, e.g. one developer profile type. */
  filter: Prisma.Sql = Prisma.sql`TRUE`,
) {
  if (!query.createdFrom && !query.createdTo && !query.bucket) {
    return null;
  }

  if (!query.createdFrom || !query.createdTo || !query.bucket) {
    throw new BadRequestException(
      'createdFrom, createdTo, and bucket are required together',
    );
  }

  const from = parseCreatedBound(query.createdFrom, 'start');
  const to = parseCreatedBound(query.createdTo, 'end');

  if (!from || !to) {
    throw new BadRequestException('Invalid date');
  }

  if (from.getTime() > to.getTime()) {
    throw new BadRequestException('createdFrom must not be after createdTo');
  }

  const rows = await prisma.$queryRaw<Array<{ bucket: string; count: number }>>`
    SELECT to_char(
             date_trunc(${query.bucket}::text, "createdAt"),
             'YYYY-MM-DD"T"HH24:MI:SS"Z"'
           ) AS bucket,
           COUNT(*)::int AS count
    FROM ${seriesTables[table]}
    WHERE "createdAt" >= ${from} AND "createdAt" <= ${to} AND ${filter}
    GROUP BY 1
    ORDER BY 1
  `;
  const points = registrationPoints(from, to, query.bucket, rows);

  if (!points) {
    throw new BadRequestException(
      query.bucket === 'day'
        ? 'Day range cannot exceed 366 days'
        : 'Month range cannot exceed 36 months',
    );
  }

  return {
    from: from.toISOString(),
    to: to.toISOString(),
    bucket: query.bucket,
    total: points.reduce((sum, point) => sum + point.count, 0),
    points,
  };
}
