import type { ReactNode } from 'react';
import { Activity, ChevronRight, ShieldCheck } from 'lucide-react';
import { useEarthquakeSummary, type AnalysisSubject } from '@/hooks/use-earthquake-analysis';
import { TONE_CLASSES, earthquakeView, formatScore, type AnalysisTone } from './earthquake-presentation';

/**
 * Sağ bilgi kartındaki kompakt analiz etiketi. Renk yalnız eşlikçi
 * işarettir; durum her zaman metinle de yazılır. Tıklanınca ilgili sekme
 * açılır. Güvenli Muhit (FAZ 7) aynı bileşeni gerçek sonuçla kullanacaktır.
 */
export function AnalysisSummaryLabel({
  icon,
  title,
  status,
  detail,
  tone,
  onOpen,
  testId,
  busy,
}: {
  icon: ReactNode;
  title: string;
  status: string;
  detail?: string;
  tone: AnalysisTone;
  onOpen: () => void;
  testId: string;
  busy?: boolean;
}) {
  const classes = TONE_CLASSES[tone];
  return (
    <button type="button" className="analysis-label" onClick={onOpen} data-testid={testId} data-tone={tone} aria-busy={busy || undefined}>
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-secondary text-primary" aria-hidden="true">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-xs font-semibold text-muted-foreground">{title}</span>
        <span className={`mt-0.5 flex items-center gap-1.5 text-sm font-bold ${classes.text}`}>
          <span className={`h-2 w-2 shrink-0 rounded-full ${classes.dot}`} aria-hidden="true" />
          <span className="[overflow-wrap:anywhere]" data-testid={`${testId}-status`}>{status}</span>
        </span>
        {detail && <span className="mt-0.5 block text-xs text-muted-foreground" data-testid={`${testId}-detail`}>{detail}</span>}
      </span>
      <ChevronRight size={17} className="shrink-0 text-muted-foreground" aria-hidden="true" />
    </button>
  );
}

/** Deprem tehlikesi etiketi: kayıtlı analiz özetinden (gerçek API) üretilir. */
export function EarthquakeSummaryLabel({ subject, onOpen }: { subject: AnalysisSubject; onOpen: () => void }) {
  const query = useEarthquakeSummary(subject);
  const view = earthquakeView(query.data, query.error, query.isLoading);
  const testId = 'label-earthquake-analysis';
  const icon = <Activity size={18} />;
  if (view.kind === 'loading') {
    return <AnalysisSummaryLabel icon={icon} title="Deprem tehlikesi" status="Analiz yükleniyor…" tone="pending" onOpen={onOpen} testId={testId} busy />;
  }
  if (view.kind === 'result') {
    return (
      <AnalysisSummaryLabel
        icon={icon}
        title="Deprem tehlikesi"
        status={view.label}
        detail={`${formatScore(view.score)} / 100 · Detaylı analiz`}
        tone={view.tone}
        onOpen={onOpen}
        testId={testId}
      />
    );
  }
  return <AnalysisSummaryLabel icon={icon} title="Deprem tehlikesi" status={view.title} detail="Ayrıntılar" tone={view.tone} onOpen={onOpen} testId={testId} />;
}

/**
 * Güvenli Muhit etiketi. FAZ 7 tamamlanana kadar gerçek bir sonuç yoktur;
 * puan veya sınıf UYDURULMAZ, nötr durum gösterilir.
 */
export function NeighborhoodSummaryLabel({ onOpen }: { onOpen: () => void }) {
  return (
    <AnalysisSummaryLabel
      icon={<ShieldCheck size={18} />}
      title="Güvenli Muhit"
      status="Analiz henüz mevcut değil"
      tone="neutral"
      onOpen={onOpen}
      testId="label-neighborhood-analysis"
    />
  );
}

export function AnalysisSummaryLabels({
  subject,
  onOpenEarthquake,
  onOpenNeighborhood,
}: {
  subject: AnalysisSubject;
  onOpenEarthquake: () => void;
  onOpenNeighborhood: () => void;
}) {
  return (
    <div className="grid gap-2" role="group" aria-label="Konum analizleri özeti" data-testid="analysis-summary-labels">
      <EarthquakeSummaryLabel subject={subject} onOpen={onOpenEarthquake} />
      <NeighborhoodSummaryLabel onOpen={onOpenNeighborhood} />
    </div>
  );
}
