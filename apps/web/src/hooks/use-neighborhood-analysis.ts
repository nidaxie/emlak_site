import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useAuth } from '@/hooks/auth-context';
import type { AnalysisSubject } from '@/hooks/use-earthquake-analysis';
import { ApiRequestError } from '@/lib/api-client';
import { isMockDataEnabled } from '@/lib/data-mode';
import { neighborhoodIntelligenceService } from '@/services/neighborhood-intelligence';
import type { NeighborhoodCategoryKey, NeighborhoodRadius } from '@/types/api';

/**
 * Mahalle Endeksi sorguları. Fiyat kartındaki etiket ile sekme AYNI sorguyu
 * (aynı anahtarı) kullanır; ikinci analiz isteği ve farklı sürüm oluşmaz.
 * Anahtar görüntüleyeni ve konumu içerir. Yarıçap ve kategori yalnız yakın
 * hizmet sorgusunu değiştirir, endeks yeniden istenmez.
 */
export type NearbyScope = { radiusM: NeighborhoodRadius; category: NeighborhoodCategoryKey | null };

/** API'nin kabul ettiği üst sınır; fazlası varsa yanıt `truncated` döner. */
export const NEARBY_LIMIT = 500;
const POLL_MS = 4000;
const MAX_POLLS = 30;

const noRetryStatuses = [400, 401, 403, 404, 451];
const retry = (count: number, error: unknown) =>
  !(error instanceof ApiRequestError && noRetryStatuses.includes(error.status)) && count < 2;

export const neighborhoodKeys = {
  all: ['neighborhood-analysis'] as const,
  subject: (viewer: string, s: AnalysisSubject) =>
    [...neighborhoodKeys.all, viewer, s.kind, s.id, s.locationKey] as const,
};

function useViewerKey() {
  const { user, isLoading } = useAuth();
  return { viewer: user?.id ?? 'anon', ready: !isLoading };
}

export function useNeighborhoodAnalysis(subject: AnalysisSubject) {
  const { viewer, ready } = useViewerKey();
  return useQuery({
    queryKey: [...neighborhoodKeys.subject(viewer, subject), 'analysis'],
    queryFn: () => neighborhoodIntelligenceService.location(subject.kind, subject.id),
    enabled: ready && !!subject.id && !isMockDataEnabled,
    retry,
    staleTime: 60_000,
    refetchInterval: (query) =>
      query.state.data?.status === 'COMPUTING' && query.state.dataUpdateCount < MAX_POLLS ? POLL_MS : false,
  });
}

/** `dataVersion` anahtardadır: endeks yenilenince yakın hizmetler de yenilenir. */
export function useNearbyServices(subject: AnalysisSubject, scope: NearbyScope, dataVersion: string, enabled: boolean) {
  const { viewer, ready } = useViewerKey();
  return useQuery({
    queryKey: [...neighborhoodKeys.subject(viewer, subject), 'services', dataVersion, scope.radiusM, scope.category],
    queryFn: () =>
      neighborhoodIntelligenceService.services(subject.kind, subject.id, {
        radiusM: scope.radiusM,
        category: scope.category ?? undefined,
        limit: NEARBY_LIMIT,
      }),
    enabled: enabled && ready && !isMockDataEnabled,
    retry,
    staleTime: 5 * 60_000,
    placeholderData: keepPreviousData,
  });
}

/** İlçe düzeyi demografi: mahalle kimliğine bağlıdır, puanı etkilemez. */
export function useDistrictDemographics(neighborhoodId: string | null, enabled: boolean) {
  return useQuery({
    queryKey: [...neighborhoodKeys.all, 'district-demographics', neighborhoodId],
    queryFn: () => neighborhoodIntelligenceService.districtDemographics(neighborhoodId!),
    enabled: enabled && !!neighborhoodId && !isMockDataEnabled,
    retry,
    staleTime: 30 * 60_000,
  });
}
