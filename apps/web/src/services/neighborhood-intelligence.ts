import { ApiRequestError, queryString, request } from '@/lib/api-client';
import { isMockDataEnabled } from '@/lib/data-mode';
import type {
  DistrictDemographicsResponse,
  LocationNeighborhoodResponse,
  MapBounds,
  NearbyServicesQuery,
  NearbyServicesResponse,
  NeighborhoodAdminDemographics,
  NeighborhoodAdminDetail,
  NeighborhoodAdminList,
  NeighborhoodAdminListQuery,
  NeighborhoodAdminSummary,
  NeighborhoodBoundariesResponse,
  NeighborhoodRecomputeRequest,
  NeighborhoodRecomputeResponse,
  NeighborhoodRecomputeStatusResponse,
  NeighborhoodServiceLayer,
  NeighborhoodServicePoints,
} from '@/types/api';

// Mahalle Endeksi uç noktaları. Kamuya açık uçlar isteğe bağlı oturumla
// çağrılır (sahip ve ADMIN yayında olmayan kaydı da görebilir); yönetim
// uçları JWT + ADMIN ister. null puan "hesaplanmadı" demektir, 0 değildir.

const BASE = '/neighborhood-intelligence';
const subjectPath = (kind: 'property' | 'project', id: string) =>
  `${BASE}/${kind === 'property' ? 'properties' : 'projects'}/${encodeURIComponent(id)}`;

function admin<T>(path: string, init: RequestInit = {}): Promise<T> {
  if (isMockDataEnabled) {
    return Promise.reject(
      new ApiRequestError(400, {
        statusCode: 400,
        message: 'Mahalle Endeksi yönetimi için gerçek API bağlantısı gereklidir.',
        error: 'Bad Request',
        timestamp: new Date().toISOString(),
        path: `/api/v1${path}`,
      }),
    );
  }
  return request<T>(path, init, { auth: true });
}

export const neighborhoodIntelligenceService = {
  location: (kind: 'property' | 'project', id: string) =>
    request<LocationNeighborhoodResponse>(subjectPath(kind, id), {}, { auth: 'optional' }),
  services: (kind: 'property' | 'project', id: string, query: NearbyServicesQuery) =>
    request<NearbyServicesResponse>(`${subjectPath(kind, id)}/services${queryString(query)}`, {}, { auth: 'optional' }),

  /** Aşama 3: ilçe düzeyi demografi (bilgi amaçlı; puana girmez). */
  districtDemographics: (neighborhoodId: string) =>
    request<DistrictDemographicsResponse>(`${BASE}/neighborhoods/${encodeURIComponent(neighborhoodId)}/district-demographics`, {}, { auth: 'optional' }),

  getBoundaries: () => admin<NeighborhoodBoundariesResponse>(`${BASE}/boundaries`),
  adminSummary: () => admin<NeighborhoodAdminSummary>(`${BASE}/admin/summary`),
  adminList: (query: NeighborhoodAdminListQuery) =>
    admin<NeighborhoodAdminList>(`${BASE}/admin/neighborhoods${queryString(query)}`),
  adminDetail: (id: string) =>
    admin<NeighborhoodAdminDetail>(`${BASE}/admin/neighborhoods/${encodeURIComponent(id)}`),
  adminServicePoints: (bounds: MapBounds, layers: NeighborhoodServiceLayer[]) =>
    admin<NeighborhoodServicePoints>(`${BASE}/admin/service-points${queryString({ ...bounds, layers: layers.join(',') })}`),
  adminDemographics: () => admin<NeighborhoodAdminDemographics>(`${BASE}/admin/demographics`),
  recomputeStatus: () => admin<NeighborhoodRecomputeStatusResponse>(`${BASE}/admin/recompute`),
  recompute: (body: NeighborhoodRecomputeRequest) =>
    admin<NeighborhoodRecomputeResponse>(`${BASE}/admin/recompute`, { method: 'POST', body: JSON.stringify(body) }),
};
