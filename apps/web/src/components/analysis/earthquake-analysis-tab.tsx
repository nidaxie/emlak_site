import { lazy, Suspense } from 'react';
import type { AnalysisSubject } from '@/hooks/use-earthquake-analysis';

// Deprem Analizi sekmesi ayrı bir parça (chunk) olarak yüklenir: grafikler
// (recharts) ve analiz paneli ilk sayfa yüklemesine dahil edilmez.
const EarthquakeAnalysisPanel = lazy(() =>
  import('./earthquake-analysis-panel').then((m) => ({ default: m.EarthquakeAnalysisPanel })),
);

export function EarthquakeAnalysisTab({ subject, subjectName }: { subject: AnalysisSubject; subjectName: 'ilan' | 'proje' }) {
  return (
    <Suspense fallback={<div className="grid gap-3" aria-busy="true" aria-label="Deprem analizi yükleniyor"><div className="skeleton h-44" /><div className="skeleton h-24" /></div>}>
      <EarthquakeAnalysisPanel subject={subject} subjectName={subjectName} />
    </Suspense>
  );
}

/** Konum kimliği: konum değişince analiz önbelleği ayrılır. */
export function locationKeyOf(latitude: string | number | null | undefined, longitude: string | number | null | undefined) {
  return `${latitude ?? '-'},${longitude ?? '-'}`;
}
