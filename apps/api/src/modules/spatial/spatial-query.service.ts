import { Injectable } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../database/prisma/prisma.service';
import { Coordinates, parseCoordinates } from '../geocoding/coordinates';
import {
  BoundaryStatus,
  checkTurkeyBoundary,
} from '../geocoding/turkey-boundary.service';

// Ortak konumsal sorgular (deprem analizi ve FAZ 7 Güvenli Muhit).
//
// Koordinat düzeni: API ve tablolar enlem/boylam (latitude/longitude) tutar;
// PostGIS ST_MakePoint(x, y) = (boylam, enlem) bekler. Bu dosyadaki tüm
// yardımcılar bu dönüşümü tek yerde yapar. SRID 4326 (WGS84).
//
// Mesafe: geography tipi üzerinde ST_Distance / ST_DWithin (WGS84 elipsoidi
// üzerinde jeodezik mesafe, metre). Aday daraltma GiST indeksli
// geography KNN (<->) veya ST_DWithin ile yapılır.

export type CoordinateCheck =
  | {
      valid: true;
      point: Coordinates;
      boundary: BoundaryStatus;
      boundaryDistanceM: number | null;
    }
  | { valid: false; reason: 'INVALID_COORDINATES' | 'OUTSIDE_TURKEY' };

export type NeighborhoodMatch = {
  /** İlanın adres kataloğundaki mahallesi (kullanıcı seçimi). */
  catalogNeighborhoodId: string | null;
  /** Noktayı içeren mahalle poligonu (geometrik eşleşme). */
  spatialNeighborhoodId: string | null;
  /**
   * MATCH: iki yöntem aynı mahalleyi verir. MISMATCH: farklı. NO_BOUNDARY:
   * nokta hiçbir mahalle poligonunun içinde değil veya katalog mahallesinin
   * poligonu yok (geometrik eşleşme üretilmez). NO_CATALOG: katalog
   * mahallesi seçilmemiş.
   */
  agreement: 'MATCH' | 'MISMATCH' | 'NO_BOUNDARY' | 'NO_CATALOG';
  catalogHasBoundary: boolean;
};

export type CoveringNeighborhood = {
  id: string;
  name: string;
  districtName: string;
  cityName: string;
  /** Noktanın bu poligonun kenar çizgisine uzaklığı (m). */
  boundaryDistanceM: number;
};

export type NeighborhoodContext = {
  /** Noktayı içeren tüm poligonlar (en küçük alanlı önce). */
  covering: CoveringNeighborhood[];
  /** Adres kataloğundaki mahalle; poligonu varsa noktaya uzaklığı (içindeyse 0). */
  catalog: {
    id: string;
    name: string;
    districtName: string;
    cityName: string;
    distanceM: number | null;
  } | null;
};

@Injectable()
export class SpatialQueryService {
  constructor(private readonly prisma: PrismaService) {}

  /** Aralık/biçim denetimi + Türkiye sınırı (geoBoundaries ADM0). */
  async validateCoordinate(
    latitude: unknown,
    longitude: unknown,
  ): Promise<CoordinateCheck> {
    let point: Coordinates;
    try {
      point = parseCoordinates(latitude, longitude);
    } catch {
      return { valid: false, reason: 'INVALID_COORDINATES' };
    }
    const boundary = await checkTurkeyBoundary(this.prisma, point);
    if (boundary.status === 'OUTSIDE') {
      return { valid: false, reason: 'OUTSIDE_TURKEY' };
    }
    return {
      valid: true,
      point,
      boundary: boundary.status,
      boundaryDistanceM: boundary.distanceM,
    };
  }

  /** İki nokta arasındaki jeodezik mesafe (km). */
  async distanceKm(a: Coordinates, b: Coordinates) {
    const rows = await this.prisma.$queryRaw<Array<{ km: number }>>`
      SELECT ST_Distance(
        ST_SetSRID(ST_MakePoint(${a.longitude}::float8, ${a.latitude}::float8), 4326)::geography,
        ST_SetSRID(ST_MakePoint(${b.longitude}::float8, ${b.latitude}::float8), 4326)::geography
      ) / 1000.0 AS km
    `;
    return Number(rows[0].km);
  }

  /**
   * Noktayı içeren mahalle poligonu. Adres kataloğundaki mahalle ile
   * geometrik eşleşme ayrı yöntemlerdir; ikisi ayrı alanlarda döner, biri
   * diğerinin yerine kullanılmaz. Poligon yoksa eşleşme uydurulmaz.
   */
  async neighborhoodMatch(
    point: Coordinates,
    catalogNeighborhoodId: string | null,
  ): Promise<NeighborhoodMatch> {
    const rows = await this.prisma.$queryRaw<
      Array<{ spatial: string | null; catalog_has: boolean }>
    >`
      WITH p AS (
        SELECT ST_SetSRID(ST_MakePoint(${point.longitude}::float8, ${point.latitude}::float8), 4326) AS g
      )
      SELECT
        (SELECT b."neighborhoodId"::text FROM neighborhood_boundaries b, p
          WHERE ST_Covers(b.geometry, p.g)
          ORDER BY ST_Area(b.geometry) ASC LIMIT 1) AS spatial,
        EXISTS (SELECT 1 FROM neighborhood_boundaries b
          WHERE b."neighborhoodId" = ${catalogNeighborhoodId}::uuid) AS catalog_has
    `;
    const spatial = rows[0]?.spatial ?? null;
    const catalogHas = Boolean(rows[0]?.catalog_has);
    let agreement: NeighborhoodMatch['agreement'];
    if (!catalogNeighborhoodId) agreement = 'NO_CATALOG';
    else if (spatial === catalogNeighborhoodId) agreement = 'MATCH';
    else if (!spatial || !catalogHas) agreement = 'NO_BOUNDARY';
    else agreement = 'MISMATCH';
    return {
      catalogNeighborhoodId,
      spatialNeighborhoodId: spatial,
      agreement,
      catalogHasBoundary: catalogHas,
    };
  }

  /**
   * neighborhoodMatch'in ayrıntılı hâli: örtüşen poligonlar ve sınır çizgisine
   * uzaklık. Uyuşmazlığın çizim belirsizliği mi yoksa gerçek farklılık mı
   * olduğuna çağıran karar verir.
   */
  async neighborhoodContext(
    point: Coordinates,
    catalogNeighborhoodId: string | null,
  ): Promise<NeighborhoodContext> {
    const p = Prisma.sql`ST_SetSRID(ST_MakePoint(${point.longitude}::float8, ${point.latitude}::float8), 4326)`;
    const [covering, catalog] = await Promise.all([
      this.prisma.$queryRaw<CoveringNeighborhood[]>`
        SELECT n.id::text AS id, n.name, d.name AS "districtName", c.name AS "cityName",
          ST_Distance(ST_Boundary(b.geometry)::geography, ${p}::geography) AS "boundaryDistanceM"
        FROM neighborhood_boundaries b
        JOIN neighborhoods n ON n.id = b."neighborhoodId"
        JOIN districts d ON d.id = n."districtId"
        JOIN cities c ON c.id = d."cityId"
        WHERE ST_Covers(b.geometry, ${p})
        ORDER BY ST_Area(b.geometry), n.id
      `,
      this.prisma.$queryRaw<Array<NonNullable<NeighborhoodContext['catalog']>>>`
        SELECT n.id::text AS id, n.name, d.name AS "districtName", c.name AS "cityName",
          ST_Distance(b.geometry::geography, ${p}::geography) AS "distanceM"
        FROM neighborhoods n
        JOIN districts d ON d.id = n."districtId"
        JOIN cities c ON c.id = d."cityId"
        LEFT JOIN neighborhood_boundaries b ON b."neighborhoodId" = n.id
        WHERE n.id = ${catalogNeighborhoodId}::uuid
      `,
    ]);
    return { covering, catalog: catalog.at(0) ?? null };
  }
}
