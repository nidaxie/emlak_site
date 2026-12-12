import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../database/prisma/prisma.service';
import { Coordinates, inTurkeyBox } from './coordinates';

export type BoundaryStatus = 'INSIDE' | 'UNCERTAIN' | 'OUTSIDE' | 'UNAVAILABLE';

// Fallback (Natural Earth 1:10m only): points outside the coarse Turkey
// polygon but within this distance (and not inside a neighbouring country)
// are coastal/border uncertainties: measured offsets were 80 m (Kadıköy
// pier), 1.36 km (Cunda), 1.69 km (Alanya castle); Meis (GR) lies 4.1 km out.
export const BOUNDARY_UNCERTAIN_M = 2_000;
// geoBoundaries ADM0 (OSM coastline): Cunda and Alanya castle are inside,
// Kadıköy pier 2 m and Bodrum marina 70 m out, Meis 2.3 km out. Piers and
// marinas stay "uncertain" (second signal required), islands across the
// water do not.
export const ADM0_UNCERTAIN_M = 500;
// Province/district borders: a pin this close to the selected unit is a
// border ambiguity, not a mismatch.
export const ADMIN_BORDER_TOLERANCE_M = 50;
// A pin in no province at all (coast, pier) may lie this far from the
// selected one.
export const ADMIN_COAST_TOLERANCE_M = ADM0_UNCERTAIN_M;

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
  // Preferred: the active geoBoundaries ADM0 polygon. Neighbouring countries
  // still come from the Natural Earth rows (only used as an "other country"
  // signal). Without an active ADM0 the Natural Earth Turkey row decides.
  const adm0 = await db.$queryRaw<
    Array<{ inside: boolean; other: boolean; distance: number | null }>
  >`
    WITH p AS (SELECT ST_SetSRID(ST_MakePoint(${point.longitude}::float8, ${point.latitude}::float8), 4326) AS g),
         t AS (SELECT geom FROM admin_boundaries WHERE level = 'ADM0' AND "isActive" LIMIT 1)
    SELECT
      ST_Covers(t.geom, p.g) AS inside,
      EXISTS (SELECT 1 FROM location_boundaries b WHERE b.code <> 'TUR' AND ST_Intersects(b.geom, p.g)) AS other,
      ST_Distance(t.geom::geography, p.g::geography) AS distance
    FROM t, p
  `;
  if (adm0[0]) {
    const row = adm0[0];
    if (row.inside) return { status: 'INSIDE', distanceM: 0 };
    const distanceM =
      row.distance === null ? null : Math.round(Number(row.distance));
    if (distanceM === null || distanceM > ADM0_UNCERTAIN_M) {
      return { status: 'OUTSIDE', distanceM };
    }
    // The coarse neighbour polygons overlap Turkish piers; only trust them
    // when the point is clearly away from the precise Turkish coastline.
    if (row.other && distanceM > ADMIN_BORDER_TOLERANCE_M) {
      return { status: 'OUTSIDE', distanceM };
    }
    return { status: 'UNCERTAIN', distanceM };
  }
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

export type AdminAreaStatus =
  | 'MATCH'
  | 'UNCERTAIN'
  | 'MISMATCH'
  // Boundary data is loaded but the selected catalog unit has no polygon.
  | 'UNAVAILABLE'
  // No active province/district dataset in this database.
  | 'NOT_LOADED';

export type AdminAreaCheck = {
  province: AdminAreaStatus;
  district: AdminAreaStatus;
  /** Catalog unit that actually contains the point, when it differs. */
  actualCityId: string | null;
  actualDistrictId: string | null;
};

/**
 * Point-in-polygon check of a pin against the selected province (ADM1) and
 * district (ADM2) using our own PostGIS data; never calls the provider.
 */
export async function checkAdminArea(
  db: Db,
  point: Coordinates,
  cityId: string | null,
  districtId: string | null,
): Promise<AdminAreaCheck> {
  const rows = await db.$queryRaw<
    Array<{
      level: string;
      loaded: boolean;
      selected: boolean;
      covers: boolean | null;
      distance: number | null;
      other_id: string | null;
      in_any: boolean;
    }>
  >`
    WITH p AS (SELECT ST_SetSRID(ST_MakePoint(${point.longitude}::float8, ${point.latitude}::float8), 4326) AS g),
    lv(level, sel) AS (VALUES ('ADM1', ${cityId}::uuid), ('ADM2', ${districtId}::uuid))
    SELECT lv.level,
      EXISTS (SELECT 1 FROM admin_boundaries b WHERE b.level = lv.level AND b."isActive") AS loaded,
      s.geom IS NOT NULL AS selected,
      ST_Covers(s.geom, p.g) AS covers,
      ST_Distance(s.geom::geography, p.g::geography) AS distance,
      (SELECT CASE WHEN lv.level = 'ADM1' THEN o."cityId" ELSE o."districtId" END
         FROM admin_boundaries o
        WHERE o.level = lv.level AND o."isActive" AND o."matchStatus" = 'MATCHED'
          AND ST_Covers(o.geom, p.g)
          AND (CASE WHEN lv.level = 'ADM1' THEN o."cityId" ELSE o."districtId" END) IS DISTINCT FROM lv.sel
        LIMIT 1)::text AS other_id,
      EXISTS (SELECT 1 FROM admin_boundaries o WHERE o.level = lv.level AND o."isActive" AND ST_Covers(o.geom, p.g)) AS in_any
    FROM lv CROSS JOIN p
    LEFT JOIN LATERAL (
      SELECT ST_Union(b.geom) AS geom FROM admin_boundaries b
       WHERE b.level = lv.level AND b."isActive" AND b."matchStatus" = 'MATCHED'
         AND lv.sel IS NOT NULL
         AND (CASE WHEN lv.level = 'ADM1' THEN b."cityId" ELSE b."districtId" END) = lv.sel
    ) s ON true
  `;
  const decide = (level: 'ADM1' | 'ADM2') => {
    const row = rows.find((r) => r.level === level);
    if (!row || !row.loaded)
      return { status: 'NOT_LOADED' as const, other: null };
    if (!row.selected) return { status: 'UNAVAILABLE' as const, other: null };
    if (row.covers) return { status: 'MATCH' as const, other: null };
    const distance = row.distance === null ? Infinity : Number(row.distance);
    const tolerance = row.in_any
      ? ADMIN_BORDER_TOLERANCE_M
      : ADMIN_COAST_TOLERANCE_M;
    if (distance <= tolerance)
      return { status: 'UNCERTAIN' as const, other: null };
    return { status: 'MISMATCH' as const, other: row.other_id };
  };
  const province = decide('ADM1');
  const district = decide('ADM2');
  return {
    province: province.status,
    district: district.status,
    actualCityId: province.other,
    actualDistrictId: district.other,
  };
}
