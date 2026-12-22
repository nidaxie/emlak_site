import { lazy, Suspense } from 'react';
import type { AnalysisSubject } from '@/hooks/use-earthquake-analysis';

// Mahalle Endeksi sekmesi ayrı bir parça olarak yüklenir; harita (Leaflet) da
// panelin içinden ayrıca, yalnız gösterileceği zaman istenir.
const NeighborhoodAnalysisPanel = lazy(() =>
  import('./neighborhood-analysis-panel').then((m) => ({ default: m.NeighborhoodAnalysisPanel })),
);

export function NeighborhoodAnalysisTab({ subject, subjectName }: { subject: AnalysisSubject; subjectName: 'ilan' | 'proje' }) {
  return (
    <Suspense fallback={<div className="grid gap-3" aria-busy="true" aria-label="Mahalle Endeksi analizi yükleniyor"><div className="skeleton h-44" /><div className="skeleton h-24" /></div>}>
      <NeighborhoodAnalysisPanel subject={subject} subjectName={subjectName} />
    </Suspense>
  );
}
