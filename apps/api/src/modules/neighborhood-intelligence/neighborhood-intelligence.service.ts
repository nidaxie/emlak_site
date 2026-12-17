import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../database/prisma/prisma.service';
import { PoiService } from './poi/poi.service';
import { DemographicsService } from './demographics/demographics.service';
import { AnalysisService } from './analysis/analysis.service';

// Güvenli Muhit pilot area (recovered from ed91fef). City and district names
// are unique in the catalog (cities.name, districts(cityId, name)); boundary
// rows are joined to neighborhoods by id, never by name.
export const SAFE_NEIGHBORHOOD_PILOT = {
  city: 'Konya',
  districts: ['Karatay', 'Meram', 'Selçuklu'],
} as const;

type NeighborhoodRow = {
  id: string;
  name: string;
  sourceId: number | null;
  districtId: string;
  districtName: string;
  cityId: string;
  geometry: string | null;
  boundarySource: string | null;
  boundaryLicense: string | null;
  boundaryVerifiedAt: Date | null;
  overallScore: number | null;
  dataCoverage: number | null;
  methodologyVersion: string | null;
  calculatedAt: Date | null;
};

@Injectable()
export class NeighborhoodIntelligenceService {
  constructor(
    private readonly poi: PoiService,
    private readonly demographics: DemographicsService,
    private readonly analysis: AnalysisService,
    private readonly prisma: PrismaService,
  ) {}

  // Pilot neighborhoods with their stored boundary and latest stored analysis.
  // No score is computed here: `analysis` is null until a row exists in
  // neighborhood_analyses, and a missing value must never read as a low score.
  async boundaries() {
    const rows = await this.prisma.$queryRaw<NeighborhoodRow[]>`
      SELECT
        n.id::text AS id,
        n.name,
        n."sourceId",
        d.id::text AS "districtId",
        d.name AS "districtName",
        c.id::text AS "cityId",
        ST_AsGeoJSON(nb.geometry, 6) AS geometry,
        nb.source AS "boundarySource",
        nb."sourceLicense" AS "boundaryLicense",
        nb."lastVerifiedAt" AS "boundaryVerifiedAt",
        a."overallScore"::float8 AS "overallScore",
        a."dataCoverage"::float8 AS "dataCoverage",
        a."methodologyVersion",
        a."calculatedAt"
      FROM neighborhoods n
      JOIN districts d ON d.id = n."districtId"
      JOIN cities c ON c.id = d."cityId"
      LEFT JOIN neighborhood_boundaries nb
        ON nb."neighborhoodId" = n.id AND nb.geometry IS NOT NULL
      LEFT JOIN LATERAL (
        SELECT na."overallScore", na."dataCoverage", na."methodologyVersion", na."calculatedAt"
        FROM neighborhood_analyses na
        WHERE na."neighborhoodId" = n.id
        ORDER BY na."calculatedAt" DESC
        LIMIT 1
      ) a ON true
      WHERE c.name = ${SAFE_NEIGHBORHOOD_PILOT.city}
        AND d.name = ANY(${[...SAFE_NEIGHBORHOOD_PILOT.districts]}::text[])
      ORDER BY d.name, n.name
    `;

    const neighborhoods = rows.map((row) => ({
      id: row.id,
      name: row.name,
      sourceId: row.sourceId,
      cityId: row.cityId,
      districtId: row.districtId,
      districtName: row.districtName,
      hasBoundary: row.geometry !== null,
      analysis:
        row.calculatedAt === null
          ? null
          : {
              overallScore: row.overallScore,
              dataCoverage: row.dataCoverage,
              methodologyVersion: row.methodologyVersion,
              calculatedAt: row.calculatedAt,
            },
    }));

    const features = rows.flatMap((row, index) =>
      row.geometry === null
        ? []
        : [
            {
              type: 'Feature' as const,
              geometry: JSON.parse(row.geometry) as unknown,
              properties: {
                id: row.id,
                neighborhoodName: row.name,
                districtName: row.districtName,
                districtId: row.districtId,
                cityId: row.cityId,
                source: row.boundarySource,
                license: row.boundaryLicense,
                lastVerifiedAt: row.boundaryVerifiedAt,
                overallScore:
                  neighborhoods[index].analysis?.overallScore ?? null,
              },
            },
          ],
    );

    const districts = SAFE_NEIGHBORHOOD_PILOT.districts.map((name) => {
      const inDistrict = neighborhoods.filter((n) => n.districtName === name);
      return {
        districtId: inDistrict[0]?.districtId ?? null,
        districtName: name,
        total: inDistrict.length,
        withBoundary: inDistrict.filter((n) => n.hasBoundary).length,
        analysed: inDistrict.filter((n) => n.analysis !== null).length,
      };
    });

    return {
      type: 'FeatureCollection' as const,
      features,
      neighborhoods,
      coverage: {
        city: SAFE_NEIGHBORHOOD_PILOT.city,
        totalNeighborhoods: neighborhoods.length,
        boundaryCount: features.length,
        missingBoundaryCount: neighborhoods.length - features.length,
        analysedCount: neighborhoods.filter((n) => n.analysis !== null).length,
        districts,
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
