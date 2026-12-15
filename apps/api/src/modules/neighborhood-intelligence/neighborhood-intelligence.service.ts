import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../database/prisma/prisma.service';
import { PoiService } from './poi/poi.service';
import { DemographicsService } from './demographics/demographics.service';
import { AnalysisService } from './analysis/analysis.service';

@Injectable()
export class NeighborhoodIntelligenceService {
  constructor(
    private readonly poi: PoiService,
    private readonly demographics: DemographicsService,
    private readonly analysis: AnalysisService,
    private readonly prisma: PrismaService,
  ) {}

  async boundaries() {
    const rows = await this.prisma.$queryRaw<
      Array<{
        id: string;
        neighborhoodName: string;
        districtName: string;
        geometry: string;
      }>
    >`
      SELECT
        n.id::text AS id,
        n.name AS "neighborhoodName",
        d.name AS "districtName",
        ST_AsGeoJSON(nb.geometry) AS geometry
      FROM neighborhood_boundaries nb
      JOIN neighborhoods n ON n.id = nb."neighborhoodId"
      JOIN districts d ON d.id = n."districtId"
      JOIN cities c ON c.id = d."cityId"
      WHERE nb.geometry IS NOT NULL
        AND c.name = 'Konya'
        AND d.name IN ('Karatay', 'Meram', 'Selçuklu')
      ORDER BY d.name, n.name
    `;

    const totals = await this.prisma.$queryRaw<
      Array<{ total: number; withBoundary: number }>
    >`
      SELECT
        COUNT(*)::int AS total,
        COUNT(nb.id)::int AS "withBoundary"
      FROM neighborhoods n
      JOIN districts d ON d.id = n."districtId"
      JOIN cities c ON c.id = d."cityId"
      LEFT JOIN neighborhood_boundaries nb
        ON nb."neighborhoodId" = n.id AND nb.geometry IS NOT NULL
      WHERE c.name = 'Konya'
        AND d.name IN ('Karatay', 'Meram', 'Selçuklu')
    `;

    return {
      type: 'FeatureCollection',
      features: rows.map((row) => ({
        type: 'Feature',
        geometry: JSON.parse(row.geometry),
        properties: {
          id: row.id,
          neighborhoodName: row.neighborhoodName,
          districtName: row.districtName,
        },
      })),
      coverage: {
        totalNeighborhoods: totals[0]?.total ?? 0,
        boundaryCount: totals[0]?.withBoundary ?? 0,
        missingBoundaryCount:
          (totals[0]?.total ?? 0) - (totals[0]?.withBoundary ?? 0),
      },
    };
  }

  overview() {
    return {
      name: 'YUVA Neighborhood Intelligence',
      version: '1.0.0',
      modules: {
        poi: this.poi.categories(),
        demographics: this.demographics.categories(),
        analysis: this.analysis.status(),
      },
    };
  }
}
