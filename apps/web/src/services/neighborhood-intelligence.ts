import { ApiRequestError, request } from '@/lib/api-client';
import { isMockDataEnabled } from '@/lib/data-mode';

// Latest row of neighborhood_analyses, if any. Null means "not calculated":
// it must never be shown or coloured as a low score.
export type NeighborhoodAnalysisSummary = {
  overallScore: number | null;
  dataCoverage: number | null;
  methodologyVersion: string | null;
  calculatedAt: string | null;
};

export type NeighborhoodBoundaryFeature = {
  type: 'Feature';
  geometry: {
    type: 'Polygon' | 'MultiPolygon';
    coordinates: number[][][] | number[][][][];
  };
  properties: {
    id: string;
    neighborhoodName: string;
    districtName: string;
    districtId: string;
    cityId: string;
    source: string | null;
    license: string | null;
    lastVerifiedAt: string | null;
    overallScore: number | null;
  };
};

export type PilotNeighborhood = {
  id: string;
  name: string;
  sourceId: number | null;
  cityId: string;
  districtId: string;
  districtName: string;
  hasBoundary: boolean;
  analysis: NeighborhoodAnalysisSummary | null;
};

export type NeighborhoodBoundariesResponse = {
  type: 'FeatureCollection';
  features: NeighborhoodBoundaryFeature[];
  neighborhoods: PilotNeighborhood[];
  coverage: {
    city: string;
    totalNeighborhoods: number;
    boundaryCount: number;
    missingBoundaryCount: number;
    analysedCount: number;
    districts: Array<{
      districtId: string | null;
      districtName: string;
      total: number;
      withBoundary: number;
      analysed: number;
    }>;
  };
};

export const neighborhoodIntelligenceService = {
  getBoundaries: (): Promise<NeighborhoodBoundariesResponse> => {
    if (isMockDataEnabled) {
      throw new ApiRequestError(400, {
        statusCode: 400,
        message: 'Mahalle sınırları için gerçek API bağlantısı gereklidir.',
        error: 'Bad Request',
        timestamp: new Date().toISOString(),
        path: '/api/v1/neighborhood-intelligence/boundaries',
      });
    }

    return request<NeighborhoodBoundariesResponse>(
      '/neighborhood-intelligence/boundaries',
      {},
      { auth: true },
    );
  },
};
