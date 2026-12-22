import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../database/prisma/prisma.service';
import { SERVICE_LABELS } from './analysis/access-presentation';
import {
  ADMIN_SERVICE_POINT_LIMIT,
  SERVICE_LAYERS,
  type AdminServicePointsDto,
  type ServiceLayer,
} from './dto/admin-service-points.dto';

const LAYER_OF = new Map<string, ServiceLayer>(
  (
    Object.entries(SERVICE_LAYERS) as Array<[ServiceLayer, readonly string[]]>
  ).flatMap(([layer, types]) => types.map((t) => [t, layer] as const)),
);

// Yönetim haritasının hizmet katmanları: yalnız endekste puanlanan envanter
// (neighborhood_scoring_services). Devre dışı bırakılan akaryakıt kayıtları ve
// EPDK şarj verisi bu görünümde yoktur. Salt okunur; puan üretmez.
@Injectable()
export class NeighborhoodAdminMapService {
  constructor(private readonly prisma: PrismaService) {}

  async servicePoints(query: AdminServicePointsDto) {
    const limit = query.limit ?? ADMIN_SERVICE_POINT_LIMIT;
    const types = query.layers.flatMap((l) => [...SERVICE_LAYERS[l]]);
    const rows = await this.prisma.$queryRaw<
      Array<{
        id: string;
        name: string;
        types: string[];
        latitude: number;
        longitude: number;
        source: string;
        total: number;
      }>
    >`
      SELECT s.id::text AS id, s.name,
        array_agg(DISTINCT s."scoringType") AS types,
        round(ST_Y(s.location::geometry)::numeric, 6)::float8 AS latitude,
        round(ST_X(s.location::geometry)::numeric, 6)::float8 AS longitude,
        src.name AS source, (count(*) OVER ())::int AS total
      FROM neighborhood_scoring_services s
      JOIN neighborhood_data_sources src ON src.id = s."sourceId"
      WHERE s."scoringType" = ANY(${types}::text[])
        AND s.location::geometry && ST_MakeEnvelope(${query.minLng}::float8, ${query.minLat}::float8, ${query.maxLng}::float8, ${query.maxLat}::float8, 4326)
      GROUP BY s.id, s.name, s.location, src.name
      ORDER BY s.id
      LIMIT ${limit}`;
    const total = rows[0]?.total ?? 0;
    return {
      items: rows.map(
        ({ id, name, types: found, latitude, longitude, source }) => ({
          id,
          latitude,
          longitude,
          source,
          name: name || null,
          layer: LAYER_OF.get(found[0]) as ServiceLayer,
          typeLabel: found.map((t) => SERVICE_LABELS[t] ?? t).join(', '),
        }),
      ),
      total,
      limit,
      limited: total > rows.length,
    };
  }
}
