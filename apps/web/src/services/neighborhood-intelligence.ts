import { ApiRequestError, queryString, request } from '@/lib/api-client';
import { isMockDataEnabled } from '@/lib/data-mode';
import type {
  LocationNeighborhoodResponse,
  NearbyServicesQuery,
  NearbyServicesResponse,
  NeighborhoodAdminDetail,
  NeighborhoodAdminList,
  NeighborhoodAdminListQuery,
  NeighborhoodAdminSummary,
  NeighborhoodBoundariesResponse,
  NeighborhoodRecomputeRequest,
  NeighborhoodRecomputeResponse,
  NeighborhoodRecomputeStatusResponse,
} from '@/types/api';

// Güvenli Muhit uç noktaları. Kamuya açık uçlar isteğe bağlı oturumla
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
        message: 'Güvenli Muhit yönetimi için gerçek API bağlantısı gereklidir.',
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

  getBoundaries: () => admin<NeighborhoodBoundariesResponse>(`${BASE}/boundaries`),
  adminSummary: () => admin<NeighborhoodAdminSummary>(`${BASE}/admin/summary`),
  adminList: (query: NeighborhoodAdminListQuery) =>
    admin<NeighborhoodAdminList>(`${BASE}/admin/neighborhoods${queryString(query)}`),
  adminDetail: (id: string) =>
    admin<NeighborhoodAdminDetail>(`${BASE}/admin/neighborhoods/${encodeURIComponent(id)}`),
  recomputeStatus: () => admin<NeighborhoodRecomputeStatusResponse>(`${BASE}/admin/recompute`),
  recompute: (body: NeighborhoodRecomputeRequest) =>
    admin<NeighborhoodRecomputeResponse>(`${BASE}/admin/recompute`, { method: 'POST', body: JSON.stringify(body) }),
};
