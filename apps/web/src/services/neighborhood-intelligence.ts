import { ApiRequestError, request } from '@/lib/api-client';
import { isMockDataEnabled } from '@/lib/data-mode';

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
  };
};

export type NeighborhoodBoundariesResponse = {
  type: 'FeatureCollection';
  features: NeighborhoodBoundaryFeature[];
  coverage: {
    totalNeighborhoods: number;
    boundaryCount: number;
    missingBoundaryCount: number;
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
