import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useAuth } from '@/hooks/auth-context';
import { ApiRequestError } from '@/lib/api-client';
import { isMockDataEnabled } from '@/lib/data-mode';
import {
  earthquakeAnalysisApi,
  type AnalysisSubjectKind,
  type EarthquakeHistoryScope,
} from '@/services/earthquake-analysis';
import type { LocationAnalysisStatus } from '@/types/api';

/**
 * Deprem analizi sorguları. Anahtarlar görüntüleyeni (sahip/ADMIN farklı
 * görür) ve kaydın konumunu içerir: konum değişince eski analiz önbellekten
 * gösterilmez. Ayrıntı, harita ve geçmiş yalnız Deprem Analizi sekmesi
 * açıldığında (bileşen bağlandığında) istenir.
 */
export type AnalysisSubject = {
  kind: AnalysisSubjectKind;
  id: string;
  /** Konum kimliği (ör. "enlem,boylam"); değişirse önbellek ayrılır. */
  locationKey: string;
};

const IN_PROGRESS: LocationAnalysisStatus[] = ['PENDING', 'RUNNING', 'STALE'];
const POLL_MS = 5000;
const MAX_POLLS = 24;

const noRetryStatuses = [400, 401, 403, 404, 451];
const retry = (count: number, error: unknown) =>
  !(error instanceof ApiRequestError && noRetryStatuses.includes(error.status)) && count < 2;

function useViewerKey() {
  const { user, isLoading } = useAuth();
  return { viewer: user?.id ?? 'anon', ready: !isLoading };
}

export const earthquakeKeys = {
  all: ['earthquake-analysis'] as const,
  subject: (viewer: string, s: AnalysisSubject) =>
    [...earthquakeKeys.all, viewer, s.kind, s.id, s.locationKey] as const,
};

export function useEarthquakeSummary(subject: AnalysisSubject, enabled = true) {
  const { viewer, ready } = useViewerKey();
  return useQuery({
    queryKey: [...earthquakeKeys.subject(viewer, subject), 'summary'],
    queryFn: () => earthquakeAnalysisApi.summary(subject.kind, subject.id),
    enabled: enabled && ready && !!subject.id && !isMockDataEnabled,
    retry,
    staleTime: 60_000,
    refetchInterval: (query) =>
      query.state.data && IN_PROGRESS.includes(query.state.data.status) && query.state.dataUpdateCount < MAX_POLLS
        ? POLL_MS
        : false,
  });
}

export function useEarthquakeDetails(subject: AnalysisSubject) {
  const { viewer, ready } = useViewerKey();
  return useQuery({
    queryKey: [...earthquakeKeys.subject(viewer, subject), 'details'],
    queryFn: () => earthquakeAnalysisApi.details(subject.kind, subject.id),
    enabled: ready && !!subject.id && !isMockDataEnabled,
    retry,
    staleTime: 60_000,
    refetchInterval: (query) =>
      query.state.data && IN_PROGRESS.includes(query.state.data.status) && query.state.dataUpdateCount < MAX_POLLS
        ? POLL_MS
        : false,
  });
}

export function useEarthquakeMap(subject: AnalysisSubject, enabled: boolean) {
  const { viewer, ready } = useViewerKey();
  return useQuery({
    queryKey: [...earthquakeKeys.subject(viewer, subject), 'map'],
    queryFn: () => earthquakeAnalysisApi.map(subject.kind, subject.id),
    enabled: enabled && ready && !!subject.id && !isMockDataEnabled,
    retry,
    staleTime: 5 * 60_000,
  });
}

export function useEarthquakeHistory(subject: AnalysisSubject, scope: EarthquakeHistoryScope, enabled: boolean) {
  const { viewer, ready } = useViewerKey();
  return useQuery({
    queryKey: [...earthquakeKeys.subject(viewer, subject), 'history', scope.radiusKm, scope.years, scope.minMagnitude],
    queryFn: () => earthquakeAnalysisApi.history(subject.kind, subject.id, scope),
    enabled: enabled && ready && !!subject.id && !isMockDataEnabled,
    retry,
    staleTime: 5 * 60_000,
    // Filtre değişirken eski kapsamın verisi "yükleniyor" olarak işaretli kalır.
    placeholderData: keepPreviousData,
  });
}
