import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../database/prisma/prisma.service';
import { Coordinates, inTurkeyBox } from './coordinates';

export type BoundaryStatus = 'INSIDE' | 'UNCERTAIN' | 'OUTSIDE' | 'UNAVAILABLE';

// Points outside the 1:10m Turkey polygon but within this distance (and not
// inside a neighbouring country) are coastal/border uncertainties: measured
// offsets were 80 m (Kadıköy pier), 1.36 km (Cunda), 1.69 km (Alanya castle);
// Meis (GR) lies 4.1 km out. An uncertain point needs a second signal.
export const BOUNDARY_UNCERTAIN_M = 2_000;

type Db = Pick<PrismaService, '$queryRaw'>;

@Injectable()
export class TurkeyBoundaryService {
  constructor(private readonly prisma: PrismaService) {}

  check(point: Coordinates, db: Db = this.prisma) {
    return checkTurkeyBoundary(db, point);
  }
}

export async function checkTurkeyBoundary(
  db: Db,
  point: Coordinates,
): Promise<{ status: BoundaryStatus; distanceM: number | null }> {
  if (!inTurkeyBox(point)) return { status: 'OUTSIDE', distanceM: null };
  const rows = await db.$queryRaw<
    Array<{
      inside: boolean;
      other: boolean;
      distance: number | null;
      loaded: boolean;
    }>
  >`
    WITH p AS (SELECT ST_SetSRID(ST_MakePoint(${point.longitude}::float8, ${point.latitude}::float8), 4326) AS g)
    SELECT
      EXISTS (SELECT 1 FROM location_boundaries b, p WHERE b.code = 'TUR' AND ST_Intersects(b.geom, p.g)) AS inside,
      EXISTS (SELECT 1 FROM location_boundaries b, p WHERE b.code <> 'TUR' AND ST_Intersects(b.geom, p.g)) AS other,
      (SELECT ST_Distance(b.geom::geography, p.g::geography) FROM location_boundaries b, p WHERE b.code = 'TUR') AS distance,
      EXISTS (SELECT 1 FROM location_boundaries WHERE code = 'TUR') AS loaded
  `;
  const row = rows[0];
  if (!row?.loaded) return { status: 'UNAVAILABLE', distanceM: null };
  if (row.inside) return { status: 'INSIDE', distanceM: 0 };
  const distanceM =
    row.distance === null ? null : Math.round(Number(row.distance));
  if (row.other || distanceM === null || distanceM > BOUNDARY_UNCERTAIN_M) {
    return { status: 'OUTSIDE', distanceM };
  }
  return { status: 'UNCERTAIN', distanceM };
}
