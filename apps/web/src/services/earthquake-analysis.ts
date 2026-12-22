import { queryString, request } from '@/lib/api-client';
import type {
  EarthquakeAdminAnalysisList,
  EarthquakeAdminMapEvents,
  EarthquakeAdminMapEventsQuery,
  EarthquakeAdminMapFaults,
  EarthquakeAdminMapSubject,
  EarthquakeAdminStats,
  EarthquakeAnalysisMapResponse,
  EarthquakeAnalysisResponse,
  EarthquakeHistoryMinMagnitude,
  EarthquakeHistoryRadiusKm,
  EarthquakeHistoryScopeResponse,
  EarthquakeHistoryYears,
  EarthquakeRecomputeRequest,
  EarthquakeRecomputeResult,
  EarthquakeSourcesResponse,
  LocationAnalysisStatus,
  MapBounds,
} from '@/types/api';

// FAZ 6 deprem analizi uç noktaları. Kamuya açık uçlar isteğe bağlı oturumla
// çağrılır: sahibi ve ADMIN yayında olmayan kaydın analizini de görebilir.

export type AnalysisSubjectKind = 'property' | 'project';
export type EarthquakeHistoryScope = {
  radiusKm: EarthquakeHistoryRadiusKm;
  years: EarthquakeHistoryYears;
  minMagnitude: EarthquakeHistoryMinMagnitude;
};

const base = (kind: AnalysisSubjectKind, id: string) =>
  `/hazards/${kind === 'property' ? 'properties' : 'projects'}/${encodeURIComponent(id)}/earthquake-analysis`;

export const earthquakeAnalysisApi = {
  summary: (kind: AnalysisSubjectKind, id: string) =>
    request<EarthquakeAnalysisResponse>(base(kind, id), {}, { auth: 'optional' }),
  details: (kind: AnalysisSubjectKind, id: string) =>
    request<EarthquakeAnalysisResponse>(`${base(kind, id)}/details`, {}, { auth: 'optional' }),
  map: (kind: AnalysisSubjectKind, id: string) =>
    request<EarthquakeAnalysisMapResponse>(`${base(kind, id)}/map`, {}, { auth: 'optional' }),
  history: (kind: AnalysisSubjectKind, id: string, scope: EarthquakeHistoryScope) =>
    request<EarthquakeHistoryScopeResponse>(`${base(kind, id)}/history${queryString(scope)}`, {}, { auth: 'optional' }),
  sources: () => request<EarthquakeSourcesResponse>('/hazards/sources'),
  adminStats: () => request<EarthquakeAdminStats>('/hazards/admin/earthquake-analysis/stats', {}, { auth: true }),
  adminList: (query: { kind?: AnalysisSubjectKind; status?: LocationAnalysisStatus; page?: number; limit?: number }) =>
    request<EarthquakeAdminAnalysisList>(`/hazards/admin/earthquake-analysis/analyses${queryString(query)}`, {}, { auth: true }),
  // Yönetim haritası: yalnız görünür alan yüklenir.
  adminMapEvents: (query: EarthquakeAdminMapEventsQuery) =>
    request<EarthquakeAdminMapEvents>(`/hazards/admin/earthquake-map/events${queryString(query)}`, {}, { auth: true }),
  adminMapFaults: (query: MapBounds & { zoom: number }) =>
    request<EarthquakeAdminMapFaults>(`/hazards/admin/earthquake-map/faults${queryString(query)}`, {}, { auth: true }),
  adminMapSubjects: () =>
    request<{ items: EarthquakeAdminMapSubject[]; limited: boolean }>('/hazards/admin/earthquake-map/subjects', {}, { auth: true }),
  recompute: (body: EarthquakeRecomputeRequest) =>
    request<EarthquakeRecomputeResult>(
      '/hazards/admin/earthquake-analysis/recompute',
      { method: 'POST', body: JSON.stringify(body) },
      { auth: true },
    ),
};
