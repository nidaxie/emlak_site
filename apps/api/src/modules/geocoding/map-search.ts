import { BadRequestException } from '@nestjs/common';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsNumber, IsOptional, Max, Min } from 'class-validator';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../database/prisma/prisma.service';

// PAKET 3: shared spatial part of the public map search for properties and
// projects. The non-spatial filters stay in each domain's own list predicate,
// so list and map apply exactly the same filter logic.

/** Radius choices offered by the UI; the API accepts any value in range. */
export const MAP_RADIUS_OPTIONS_M = [500, 1_000, 3_000, 5_000, 10_000] as const;
export const MAP_RADIUS_MIN_M = 100;
export const MAP_RADIUS_MAX_M = 50_000;
/** Largest viewport accepted (Turkey is ~6° × 19°). */
export const MAP_MAX_LAT_SPAN = 12;
export const MAP_MAX_LNG_SPAN = 24;
export const MAP_DEFAULT_LIMIT = 300;
export const MAP_MAX_LIMIT = 500;
/** Spatial candidates read before the domain filters; above this the total is a lower bound. */
export const MAP_MAX_CANDIDATES = 5_000;
// Spatial candidates are read in batches of MAP_MAX_CANDIDATES and filtered
// (public visibility + list filters) batch by batch, so a selective filter
// in a dense area still finds its matches. At most this many batches are
// scanned per request; beyond that the total is reported as a lower bound.
export const MAP_MAX_CANDIDATE_BATCHES = 8;

const coordinate = (min: number, max: number) => [
  IsOptional(),
  Type(() => Number),
  IsNumber({ allowNaN: false, allowInfinity: false }),
  Min(min),
  Max(max),
];

function apply(decorators: PropertyDecorator[]): PropertyDecorator {
  return (target, key) => decorators.forEach((d) => d(target, key));
}

/** Query fields of the map endpoints, mixed into each domain's list DTO. */
export type MapAreaQuery = {
  north?: number;
  south?: number;
  east?: number;
  west?: number;
  centerLat?: number;
  centerLng?: number;
  radius?: number;
  markerLimit?: number;
  mapSort?: 'relevance' | 'distance';
};

type Constructor = new (...args: any[]) => object;

export function WithMapArea<T extends Constructor>(Base: T) {
  class MapAreaQueryDto extends Base implements MapAreaQuery {
    @apply(coordinate(-90, 90)) north?: number;
    @apply(coordinate(-90, 90)) south?: number;
    @apply(coordinate(-180, 180)) east?: number;
    @apply(coordinate(-180, 180)) west?: number;
    @apply(coordinate(-90, 90)) centerLat?: number;
    @apply(coordinate(-180, 180)) centerLng?: number;

    @IsOptional()
    @Type(() => Number)
    @IsInt()
    @Min(MAP_RADIUS_MIN_M)
    @Max(MAP_RADIUS_MAX_M)
    radius?: number;

    @IsOptional()
    @Type(() => Number)
    @IsInt()
    @Min(1)
    @Max(MAP_MAX_LIMIT)
    markerLimit?: number;

    @IsOptional()
    @IsIn(['relevance', 'distance'])
    mapSort?: 'relevance' | 'distance';
  }
  return MapAreaQueryDto;
}

export type MapArea = {
  bbox: { north: number; south: number; east: number; west: number } | null;
  circle: { lat: number; lng: number; meters: number } | null;
  limit: number;
};

/**
 * Validates the spatial part. bbox and circle may be combined: a record must
 * then be inside both (intersection). At least one of them is required.
 */
export function parseMapArea(q: MapAreaQuery): MapArea {
  const box = [q.north, q.south, q.east, q.west];
  const boxGiven = box.filter((v) => v !== undefined).length;
  if (boxGiven !== 0 && boxGiven !== 4) {
    throw new BadRequestException('north, south, east and west go together');
  }
  const circleGiven = [q.centerLat, q.centerLng, q.radius].filter(
    (v) => v !== undefined,
  ).length;
  if (circleGiven !== 0 && circleGiven !== 3) {
    throw new BadRequestException(
      'centerLat, centerLng and radius go together',
    );
  }
  if (boxGiven === 0 && circleGiven === 0) {
    throw new BadRequestException(
      'A map area (bounding box or radius) is required',
    );
  }
  let bbox: MapArea['bbox'] = null;
  if (boxGiven === 4) {
    const [north, south, east, west] = box as number[];
    if (north <= south)
      throw new BadRequestException('north must be greater than south');
    if (east <= west)
      throw new BadRequestException('east must be greater than west');
    if (north - south > MAP_MAX_LAT_SPAN || east - west > MAP_MAX_LNG_SPAN) {
      throw new BadRequestException('Map area is too large; zoom in');
    }
    bbox = { north, south, east, west };
  }
  const circle =
    circleGiven === 3
      ? { lat: q.centerLat!, lng: q.centerLng!, meters: q.radius! }
      : null;
  return { bbox, circle, limit: q.markerLimit ?? MAP_DEFAULT_LIMIT };
}

/**
 * Ids (and distances) of records whose confirmed location lies in the area.
 * Only rows with a location confirmed for their current address qualify; the
 * caller still applies the full public visibility predicate.
 */
export async function spatialCandidates(
  db: Pick<PrismaService, '$queryRaw'>,
  table: 'properties' | 'projects',
  area: MapArea,
  offset = 0,
): Promise<{ distance: Map<string, number | null>; truncated: boolean }> {
  const tableSql = Prisma.raw(
    table === 'properties' ? '"properties"' : '"projects"',
  );
  const conditions: Prisma.Sql[] = [
    Prisma.sql`t."deletedAt" IS NULL`,
    Prisma.sql`t."status"::text = 'ACTIVE'`,
    Prisma.sql`t."locationStatus"::text = 'CONFIRMED'`,
    Prisma.sql`t."confirmedAddressFingerprint" IS NOT NULL`,
    Prisma.sql`t."confirmedAddressFingerprint" = t."addressFingerprint"`,
    Prisma.sql`t."location" IS NOT NULL`,
  ];
  if (area.bbox) {
    const { west, south, east, north } = area.bbox;
    const env = Prisma.sql`ST_MakeEnvelope(${west}::float8, ${south}::float8, ${east}::float8, ${north}::float8, 4326)`;
    // && uses the GIST index; the geometry test is exact and includes edges.
    conditions.push(Prisma.sql`t."location" && ${env}::geography`);
    conditions.push(Prisma.sql`ST_Intersects(t."location"::geometry, ${env})`);
  }
  const center = area.circle
    ? Prisma.sql`ST_SetSRID(ST_MakePoint(${area.circle.lng}::float8, ${area.circle.lat}::float8), 4326)::geography`
    : null;
  if (area.circle && center) {
    conditions.push(
      Prisma.sql`ST_DWithin(t."location", ${center}, ${area.circle.meters}::float8)`,
    );
  }
  const distanceSql = center
    ? Prisma.sql`ST_Distance(t."location", ${center})`
    : Prisma.sql`NULL::float8`;
  const rows = await db.$queryRaw<
    Array<{ id: string; distance: number | null }>
  >`
    SELECT t."id"::text AS id, ${distanceSql} AS distance
      FROM ${tableSql} t
     WHERE ${Prisma.join(conditions, ' AND ')}
     ORDER BY ${center ? Prisma.sql`distance ASC,` : Prisma.empty} t."id"
     LIMIT ${MAP_MAX_CANDIDATES + 1} OFFSET ${offset}
  `;
  const truncated = rows.length > MAP_MAX_CANDIDATES;
  const distance = new Map<string, number | null>();
  for (const row of rows.slice(0, MAP_MAX_CANDIDATES)) {
    distance.set(
      row.id,
      row.distance === null ? null : Math.round(Number(row.distance)),
    );
  }
  return { distance, truncated };
}

/**
 * Spatial candidates that also pass `match` (the public list predicate).
 * Filtering happens per candidate batch, before any cap, so the cap never
 * hides matching records behind non-matching ones. Stops once
 * MAP_MAX_CANDIDATES matches are collected or MAP_MAX_CANDIDATE_BATCHES
 * batches were scanned; `truncated` then means more may exist.
 */
export async function matchingCandidates(
  db: Pick<PrismaService, '$queryRaw'>,
  table: 'properties' | 'projects',
  area: MapArea,
  match: (ids: string[]) => Promise<string[]>,
): Promise<{ distance: Map<string, number | null>; truncated: boolean }> {
  const distance = new Map<string, number | null>();
  for (let batch = 0; batch < MAP_MAX_CANDIDATE_BATCHES; batch += 1) {
    const found = await spatialCandidates(
      db,
      table,
      area,
      batch * MAP_MAX_CANDIDATES,
    );
    const ids = [...found.distance.keys()];
    const matched = new Set(ids.length ? await match(ids) : []);
    // Keep the candidate order (distance for radius search).
    for (const id of ids) {
      if (!matched.has(id)) continue;
      if (distance.size >= MAP_MAX_CANDIDATES) {
        return { distance, truncated: true };
      }
      distance.set(id, found.distance.get(id) ?? null);
    }
    if (!found.truncated) return { distance, truncated: false };
  }
  return { distance, truncated: true };
}

/** Orders ids by distance (radius search) when asked, keeping others stable. */
export function orderForMap<T extends { id: string }>(
  rows: T[],
  distance: Map<string, number | null>,
  byDistance: boolean,
): T[] {
  if (!byDistance) return rows;
  return [...rows].sort(
    (a, b) =>
      (distance.get(a.id) ?? Infinity) - (distance.get(b.id) ?? Infinity),
  );
}
