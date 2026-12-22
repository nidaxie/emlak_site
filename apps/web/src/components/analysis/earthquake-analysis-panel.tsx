import { lazy, Suspense, useCallback, useMemo, useState, type ComponentProps, type ReactNode } from 'react';
import { Activity, AlertTriangle, ArrowDownToLine, Gauge, History, Info, Loader2, Map as MapIcon, Spline, Target, type LucideIcon } from 'lucide-react';
import { useLocation, useSearch } from 'wouter';
import { tilesConfigured } from '@/components/location/map-config';
import type { TileState } from '@/components/location/leaflet-maps';
import {
  useEarthquakeDetails,
  useEarthquakeHistory,
  useEarthquakeMap,
  type AnalysisSubject,
} from '@/hooks/use-earthquake-analysis';
import type { EarthquakeHistoryScope } from '@/services/earthquake-analysis';
import type {
  EarthquakeAnalysisResponse,
  EarthquakeHistoryMinMagnitude,
  EarthquakeHistoryRadiusKm,
  EarthquakeHistoryScopeResponse,
  EarthquakeHistoryYears,
} from '@/types/api';
import { AnalysisSubtabs, type AnalysisSection } from './analysis-subtabs';
import { useDetailTab } from './detail-tabs';
import { MagnitudeDistributionChart, YearlyEarthquakeChart } from './earthquake-charts';
import {
  HAZARD_SCALE,
  TONE_CLASSES,
  earthquakeView,
  formatCount,
  formatDate,
  formatDateTime,
  formatKm,
  formatMagnitude,
  formatScore,
  hazardSentence,
  type AnalysisTone,
  type EarthquakeView,
} from './earthquake-presentation';

const EarthquakeAnalysisMap = lazy(() =>
  import('@/components/location/leaflet-maps').then((m) => ({ default: m.EarthquakeAnalysisMap })),
);

const RADII: EarthquakeHistoryRadiusKm[] = [10, 25, 50];
const YEARS: EarthquakeHistoryYears[] = [1, 5, 10, 30];
const MAGNITUDES: EarthquakeHistoryMinMagnitude[] = [0, 3, 4, 5];
const DEFAULT_SCOPE: EarthquakeHistoryScope = { radiusKm: 50, years: 10, minMagnitude: 3 };

const magnitudeOption = (m: EarthquakeHistoryMinMagnitude) => (m === 0 ? 'Tüm depremler' : `${m} ve üzeri`);
/** "İlanın 50 km çevresinde, son 10 yılda kaydedilmiş 3 ve üzeri büyüklükteki depremler gösteriliyor." */
const scopeSentence = (s: EarthquakeHistoryScope, subjectName: 'ilan' | 'proje') =>
  `${subjectName === 'ilan' ? 'İlanın' : 'Projenin'} ${s.radiusKm} km çevresinde, son ${s.years} yılda kaydedilmiş ${s.minMagnitude === 0 ? 'tüm depremler' : `${s.minMagnitude} ve üzeri büyüklükteki depremler`} gösteriliyor.`;

/** "50 km · Son 10 yıl · 3 ve üzeri" */
const scopeShort = (s: EarthquakeHistoryScope) => `${s.radiusKm} km · Son ${s.years} yıl · ${magnitudeOption(s.minMagnitude)}`;

/** Alt sekmeler; etkin olan URL'de tutulur, varsayılan ilkidir. */
const SECTIONS: AnalysisSection[] = [
  { value: 'genel', label: 'Genel Değerlendirme', icon: Gauge },
  { value: 'gecmis', label: 'Deprem Geçmişi', icon: History },
  { value: 'harita', label: 'Analiz Haritası', icon: MapIcon },
];
const SECTION_VALUES = SECTIONS.map((s) => s.value);

/**
 * Geçmiş deprem kapsamı URL'de tutulur (?yaricap=&donem=&buyukluk=): sekme
 * değiştirip dönüldüğünde veya sayfa yenilendiğinde seçim korunur.
 */
function useHistoryScope() {
  const search = useSearch();
  const [location, navigate] = useLocation();
  const params = new URLSearchParams(search);
  const pick = <T extends number>(key: string, allowed: T[], fallback: T) => {
    const value = Number(params.get(key));
    return params.has(key) && allowed.includes(value as T) ? (value as T) : fallback;
  };
  const scope: EarthquakeHistoryScope = {
    radiusKm: pick('yaricap', RADII, DEFAULT_SCOPE.radiusKm),
    years: pick('donem', YEARS, DEFAULT_SCOPE.years),
    minMagnitude: pick('buyukluk', MAGNITUDES, DEFAULT_SCOPE.minMagnitude),
  };
  const setScope = useCallback(
    (next: EarthquakeHistoryScope) => {
      const q = new URLSearchParams(search);
      const write = (key: string, value: number, fallback: number) => (value === fallback ? q.delete(key) : q.set(key, String(value)));
      write('yaricap', next.radiusKm, DEFAULT_SCOPE.radiusKm);
      write('donem', next.years, DEFAULT_SCOPE.years);
      write('buyukluk', next.minMagnitude, DEFAULT_SCOPE.minMagnitude);
      const text = q.toString();
      navigate(text ? `${location}?${text}` : location, { replace: true });
    },
    [search, location, navigate],
  );
  return [scope, setScope] as const;
}

export function EarthquakeAnalysisPanel({ subject, subjectName }: { subject: AnalysisSubject; subjectName: 'ilan' | 'proje' }) {
  const details = useEarthquakeDetails(subject);
  const view = earthquakeView(details.data, details.error, details.isLoading);
  const data = view.kind === 'loading' ? undefined : view.data;
  const usable = !!data && (data.status === 'COMPLETED' || data.status === 'PARTIAL') && data.fresh;

  const sources = data && <p className="mt-3 text-xs text-muted-foreground" data-testid="text-earthquake-sources">Kaynaklar: AFAD Türkiye Deprem Tehlike Haritası ve deprem kataloğu, USGS deprem kataloğu, MTA Diri Fay Haritası. Veriler kaynak kuruluşların kullanım koşullarına uygun olarak gösterilir.</p>;
  const limits = data && (
    <p className="mt-4 flex gap-2 rounded-xl bg-muted/70 p-4 text-sm leading-6 text-muted-foreground" data-testid="text-earthquake-disclaimer">
      <Info size={17} className="mt-0.5 shrink-0 text-primary" aria-hidden="true" />
      <span>Bu analiz, taşınmazın bulunduğu bölgenin deprem tehlikesi ve geçmiş deprem hareketliliği hakkında bilgi verir. Binanın sağlamlığını değerlendirmez ve gelecekteki depremleri tahmin etmez.</span>
    </p>
  );

  return (
    <section className="min-w-0" aria-labelledby="earthquake-analysis-title" data-testid="panel-earthquake-analysis">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="earthquake-analysis-title" className="font-display text-2xl font-bold">Deprem Tehlike Analizi</h2>
        {data?.computedAt && usable && <p className="text-xs text-muted-foreground" data-testid="text-earthquake-computed-at">Analiz tarihi: {formatDateTime(data.computedAt)}</p>}
      </div>

      {view.kind === 'loading' && (
        <div className="mt-4 grid gap-3" aria-busy="true" aria-label="Deprem analizi yükleniyor">
          <div className="skeleton h-44" />
          <div className="grid grid-cols-2 gap-3"><div className="skeleton h-20" /><div className="skeleton h-20" /></div>
        </div>
      )}

      {/* Güncel sonuç yoksa alt sekme açılmaz; yalnız durum açıklaması gösterilir. */}
      {usable ? (
        <AnalysisSections subject={subject} data={data} view={view} subjectName={subjectName} limits={limits} sources={sources} />
      ) : (
        <>
          {view.kind === 'message' && <StatusNotice tone={view.tone} title={view.title} text={view.text} />}
          {limits}
          {sources}
        </>
      )}
    </section>
  );
}

function StatusNotice({ tone, title, text }: { tone: AnalysisTone; title: string; text: string }) {
  const pending = tone === 'pending';
  return (
    <div className="mt-4 flex items-start gap-3 rounded-2xl border border-border bg-card p-5" role="status" data-testid="state-earthquake-analysis">
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-muted text-muted-foreground" aria-hidden="true">
        {pending ? <Loader2 size={19} className="animate-spin" /> : <AlertTriangle size={19} />}
      </span>
      <div>
        <p className="font-semibold" data-testid="state-earthquake-analysis-title">{title}</p>
        <p className="mt-1 text-sm leading-6 text-muted-foreground">{text}</p>
      </div>
    </div>
  );
}

function ScoreCard({ view }: { view: Extract<EarthquakeView, { kind: 'result' }> }) {
  const classes = TONE_CLASSES[view.tone];
  const position = Math.min(100, Math.max(0, view.score));
  return (
    <div className="rounded-2xl border border-border bg-card p-5 sm:p-6" data-testid="card-earthquake-score">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="flex items-center gap-2 text-sm font-semibold text-muted-foreground"><Gauge size={17} className="shrink-0 text-primary" aria-hidden="true" />Türkiye geneline göre deprem tehlikesi</p>
          <p className={`mt-1 font-display text-4xl font-extrabold ${classes.text}`} data-testid="text-earthquake-score">
            {formatScore(view.score)} <span className="text-xl font-bold text-muted-foreground">/ 100</span>
          </p>
        </div>
        <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-bold ${classes.badge}`} data-testid="text-earthquake-class">
          <span className={`h-2 w-2 rounded-full ${classes.dot}`} aria-hidden="true" />{view.label}
        </span>
      </div>
      <div className="relative mt-5" role="img" aria-label={`Deprem tehlikesi ölçeği: 0 ile 100 arasında ${formatScore(view.score)}. ${view.label}.`}>
        <div className="hazard-scale">{HAZARD_SCALE.map((step) => <span key={step.code} style={{ background: step.color }} />)}</div>
        <span className="absolute -top-1.5 h-[1.3rem] w-1 -translate-x-1/2 rounded-full bg-foreground ring-2 ring-card" style={{ left: `${position}%` }} aria-hidden="true" />
        <div className="mt-2 flex justify-between text-xs text-muted-foreground"><span>Daha düşük tehlike</span><span>Daha yüksek tehlike</span></div>
      </div>
      <p className="mt-4 text-sm leading-6" data-testid="text-earthquake-percentile">{hazardSentence(view.score)}</p>
      <p className="mt-2 text-xs leading-5 text-muted-foreground" data-testid="text-earthquake-score-note">Bu skor bir olasılık değildir ve binanın depreme dayanıklılığını göstermez.</p>
      {view.partial && <p className="mt-2 text-xs text-muted-foreground">Bazı destekleyici bilgiler eksik; skor bundan etkilenmez.</p>}
    </div>
  );
}

function Methodology() {
  return (
    <details className="mt-3 rounded-2xl border border-border bg-card p-4 text-sm" data-testid="details-earthquake-methodology">
      <summary className="cursor-pointer font-semibold text-primary">Bu skor nasıl hesaplanıyor?</summary>
      <ul className="mt-3 grid list-disc gap-2 pl-5 leading-6 text-muted-foreground">
        <li>Skor, AFAD'ın Türkiye Deprem Tehlike Haritası'nda bu konum için verilen yer sarsıntısı değerine dayanır.</li>
        <li>Bu değer, Türkiye'nin kara alanına eşit aralıklarla yayılmış çok sayıda noktayla karşılaştırılır. Skor, tehlikesi bu konumdan düşük olan alanların yüzdesidir.</li>
        <li>En yakın fay ve geçmiş depremler skoru değiştirmez; yalnızca bilgi olarak gösterilir.</li>
        <li>Renkli sınıflar YUVA'nın karşılaştırma ölçeğidir; resmî bir sınıflandırma değildir.</li>
      </ul>
    </details>
  );
}

function FilterGroup<T extends number>({ legend, options, value, onChange, format, testId }: { legend: string; options: T[]; value: T; onChange: (value: T) => void; format: (value: T) => string; testId: string }) {
  return (
    <fieldset className="min-w-0">
      <legend className="mb-1.5 text-xs font-semibold text-muted-foreground">{legend}</legend>
      <div className="inline-flex max-w-full flex-wrap gap-1 rounded-xl border border-border bg-muted/50 p-1">
        {options.map((option) => (
          <button
            key={option}
            type="button"
            aria-pressed={option === value}
            onClick={() => onChange(option)}
            data-testid={`${testId}-${option}`}
            className={`min-h-9 rounded-lg px-3 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${option === value ? 'bg-primary text-white shadow-sm' : 'text-foreground hover:bg-card'}`}
          >
            {format(option)}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

function MetricCard({ icon: Icon, color, label, value, unit, hint, scope, testId }: { icon: LucideIcon; color: string; label: string; value: string; unit?: string; hint?: string; scope: string; testId: string }) {
  return (
    <div className="flex min-w-0 flex-col rounded-2xl border border-border bg-card p-4" data-testid={testId}>
      <p className="flex items-center gap-2.5 text-sm font-semibold leading-tight">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl" style={{ color, background: `${color}1a` }} aria-hidden="true"><Icon size={20} /></span>
        <span className="min-w-0">{label}</span>
      </p>
      <p className="mt-2.5 font-display text-2xl font-extrabold leading-8 [overflow-wrap:anywhere]">{value}{unit && <> <span className="text-sm font-semibold text-muted-foreground">{unit}</span></>}</p>
      {hint && <p className="mt-0.5 text-xs leading-4 text-muted-foreground [overflow-wrap:anywhere]">{hint}</p>}
      <p className="mt-auto pt-2 text-xs leading-4 text-muted-foreground" data-testid={`${testId}-scope`}>{scope}</p>
    </div>
  );
}

/** Dönemdeki her takvim yılı (depremsiz yıllar 0) — boşluklar gizlenmez. */
function fillYears(summary: NonNullable<EarthquakeHistoryScopeResponse['summary']>, from: string | undefined, to: string | undefined) {
  const end = to ? new Date(to).getUTCFullYear() : summary.yearly.at(-1)?.year ?? new Date().getUTCFullYear();
  const start = from ? new Date(from).getUTCFullYear() : summary.yearly[0]?.year ?? end;
  const byYear = new Map(summary.yearly.map((row) => [row.year, row]));
  const rows = [];
  for (let year = start; year <= end; year += 1) rows.push(byYear.get(year) ?? { year, count: 0, maxMagnitude: null });
  return rows;
}

function AnalysisSections({ subject, data, view, subjectName, limits, sources }: {
  subject: AnalysisSubject;
  data: EarthquakeAnalysisResponse;
  view: EarthquakeView;
  subjectName: 'ilan' | 'proje';
  limits: ReactNode;
  sources: ReactNode;
}) {
  // Filtre ve sorgular alt sekmelerin üstünde durur: üç alt sekme aynı kapsamı ve aynı yanıtı kullanır.
  const [section, setSection] = useDetailTab(SECTION_VALUES, 'genel', 'deprem-bolum');
  const [scope, setScope] = useHistoryScope();
  const history = useEarthquakeHistory(subject, scope, true);
  const map = useEarthquakeMap(subject, true);
  const [showFaults, setShowFaults] = useState(true);
  const [showEvents, setShowEvents] = useState(true);
  const result = history.data;
  const summary = result?.summary ?? null;
  // Önceki kapsamın verisi geçiş sırasında gösterilirken açıkça işaretlenir.
  const switching = history.isPlaceholderData || (history.isFetching && !!result && (result.scope.radiusKm !== scope.radiusKm || result.scope.years !== scope.years || result.scope.minMagnitude !== scope.minMagnitude));
  const loading = switching || (!result && !history.error);
  const failed = !!history.error && !result;
  const shownScope = result?.scope ?? scope;
  const center = map.data?.center ?? (data.location?.latitude != null && data.location.longitude != null ? { latitude: data.location.latitude, longitude: data.location.longitude } : null);

  const filters = (
    <>
      <div className="mt-3 flex flex-wrap gap-4 rounded-2xl border border-border bg-card p-4" role="group" aria-label="Geçmiş deprem filtreleri">
        <FilterGroup legend="Uzaklık" options={RADII} value={scope.radiusKm} onChange={(radiusKm) => setScope({ ...scope, radiusKm })} format={(v) => `${v} km`} testId="filter-earthquake-radius" />
        <FilterGroup legend="Zaman aralığı" options={YEARS} value={scope.years} onChange={(years) => setScope({ ...scope, years })} format={(v) => `Son ${v} yıl`} testId="filter-earthquake-years" />
        <FilterGroup legend="Deprem büyüklüğü" options={MAGNITUDES} value={scope.minMagnitude} onChange={(minMagnitude) => setScope({ ...scope, minMagnitude })} format={magnitudeOption} testId="filter-earthquake-magnitude" />
      </div>
      <p className="mt-2 text-sm text-muted-foreground" aria-live="polite" data-testid="text-earthquake-scope">
        {loading ? 'Seçilen aralık yükleniyor…' : failed ? null : scopeSentence(shownScope, subjectName)}
        {!loading && section === 'gecmis' && result?.catalog.lastEventAt ? <span className="block text-xs">Deprem kataloğundaki son kayıt: {formatDate(result.catalog.lastEventAt)}.</span> : null}
      </p>
      {failed && <StatusNotice tone="neutral" title="Geçmiş deprem verileri görüntülenemiyor" text="Seçilen kapsam yüklenemedi. Skor ve diğer bilgiler etkilenmez." />}
    </>
  );

  return (
    <AnalysisSubtabs
      sections={SECTIONS}
      value={section}
      onChange={setSection}
      label="Deprem Analizi bölümleri"
      idPrefix="earthquake"
      content={{
        genel: (
          <>
            {view.kind === 'message' && <StatusNotice tone={view.tone} title={view.title} text={view.text} />}
            {view.kind === 'result' && <ScoreCard view={view} />}
            <SummaryCards nearest={data.faults?.nearest[0]} summary={loading ? null : summary} scope={loading ? 'Seçilen aralık yükleniyor…' : failed ? 'Kayıtlar yüklenemedi' : scopeShort(shownScope)} loading={loading} />
            {view.kind === 'result' && <Methodology />}
            {limits}
            {sources}
          </>
        ),
        gecmis: (
          <div data-testid="section-earthquake-history">
            <h3 className="flex items-center gap-2 font-display text-xl font-bold"><History size={20} className="shrink-0 text-primary" aria-hidden="true" />Bölgenin deprem geçmişi</h3>
            {filters}
            {result && summary && <HistoryCharts result={result} summary={summary} dim={switching} />}
            {sources}
          </div>
        ),
        harita: (
          <div data-testid="section-earthquake-map">
            <h3 className="flex items-center gap-2 font-display text-xl font-bold"><MapIcon size={20} className="shrink-0 text-primary" aria-hidden="true" />Analiz haritası</h3>
            {filters}
            <div className="mt-2 flex flex-wrap gap-x-4 text-sm" role="group" aria-label="Harita katmanları">
              <label className="inline-flex min-h-10 items-center gap-2"><input type="checkbox" className="h-4 w-4 accent-[hsl(170_32%_29%)]" checked={showFaults} onChange={(e) => setShowFaults(e.target.checked)} data-testid="toggle-earthquake-faults" /><span className="inline-block h-0.5 w-5 bg-[#7a2e8f]" aria-hidden="true" />Diri faylar</label>
              <label className="inline-flex min-h-10 items-center gap-2"><input type="checkbox" className="h-4 w-4 accent-[hsl(170_32%_29%)]" checked={showEvents} onChange={(e) => setShowEvents(e.target.checked)} data-testid="toggle-earthquake-events" /><span className="inline-block h-3 w-3 rounded-full bg-[#c2452f]/70" aria-hidden="true" />Deprem merkez üsleri</label>
            </div>
            <HazardMap center={center} faults={(map.data?.faults as never) ?? null} radiusKm={shownScope.radiusKm} events={result?.events ?? []} showFaults={showFaults} showEvents={showEvents} subjectName={subjectName} dim={switching} />
            {!!map.error && !map.data && <p className="mt-2 text-xs font-semibold" role="status" data-testid="text-earthquake-faults-error">Diri fay çizgileri yüklenemedi; haritada gösterilmiyor.</p>}
            <p className="mt-2 text-xs leading-5 text-muted-foreground" data-testid="text-earthquake-map-note">
              Kesikli daire seçilen {shownScope.radiusKm} km uzaklığı gösterir. Noktalar büyüdükçe deprem büyüklüğü artar; ayrıntı için bir depreme dokunun. Mor çizgiler en yakın diri fayları gösterir.
              {result?.eventsTruncated ? ` Bu kapsamdaki ${formatCount(summary?.total ?? 0)} depremin en büyük ${formatCount(result.events.length)} tanesi haritada gösterilir; sayılar ve grafikler tüm kayıtları kapsar.` : ''}
            </p>
            {sources}
          </div>
        ),
      }}
    />
  );
}

type HistorySummary = NonNullable<EarthquakeHistoryScopeResponse['summary']>;

/** Fay kartı analizden gelir ve filtrelerden etkilenmez; deprem kartları seçili kapsamı yansıtır. */
function SummaryCards({ nearest, summary, scope, loading }: { nearest: NonNullable<EarthquakeAnalysisResponse['faults']>['nearest'][number] | undefined; summary: HistorySummary | null; scope: string; loading: boolean }) {
  const largest = summary?.largest;
  const empty = loading ? '…' : '—';
  return (
    <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-3" data-testid="list-earthquake-metrics">
      <MetricCard testId="metric-earthquake-fault" icon={Spline} color="#7a2e8f" label="En yakın diri fay" value={nearest ? formatKm(nearest.distanceKm) : '—'} hint={nearest ? nearest.faultName ?? nearest.segmentName ?? 'Adı bilinmiyor' : 'Fay verisi bulunamadı'} scope="Filtrelerden etkilenmez" />
      <MetricCard testId="metric-earthquake-count" icon={Activity} color="#2f6157" label="Kaydedilen deprem sayısı" value={summary ? formatCount(summary.total) : empty} scope={scope} />
      <MetricCard
        testId="metric-earthquake-largest"
        icon={Target}
        color="#c2452f"
        label="En büyük deprem"
        value={largest ? formatMagnitude(largest.magnitude) : summary ? 'Kayıt yok' : empty}
        unit={largest ? `büyüklüğünde${largest.magnitudeType ? ` (${largest.magnitudeType})` : ''}` : undefined}
        hint={largest ? `${formatDate(largest.occurredAt)} · ${formatKm(largest.distanceKm)} uzakta` : undefined}
        scope={scope}
      />
    </div>
  );
}

function HistoryCharts({ result, summary, dim }: { result: EarthquakeHistoryScopeResponse; summary: HistorySummary; dim: boolean }) {
  const yearlyRows = useMemo(() => fillYears(summary, result.from, result.to), [summary, result]);
  return (
    <>
      <div className={`mt-4 grid gap-4 xl:grid-cols-2 ${dim ? 'opacity-60' : ''}`}>
        <YearlyEarthquakeChart data={yearlyRows} />
        {summary.magnitudeBins.length > 0 ? <MagnitudeDistributionChart bins={summary.magnitudeBins} /> : <div className="grid place-items-center rounded-2xl border border-border bg-card p-6 text-sm text-muted-foreground">Bu aralıkta büyüklüğü bilinen deprem kaydı yok.</div>}
      </div>
      {summary.depthBins.length > 0 && <DepthDistribution bins={summary.depthBins} total={summary.total} dim={dim} />}
    </>
  );
}

function HazardMap({ center, subjectName, dim, ...layers }: Pick<ComponentProps<typeof EarthquakeAnalysisMap>, 'radiusKm' | 'faults' | 'events' | 'showFaults' | 'showEvents'> & {
  center: { latitude: number; longitude: number } | null;
  subjectName: 'ilan' | 'proje';
  dim: boolean;
}) {
  const [tiles, setTiles] = useState<TileState>('loading');
  return (
    <div className={`relative mt-2 h-72 overflow-hidden rounded-2xl border border-border bg-muted sm:h-96 ${dim ? 'opacity-60' : ''}`} data-testid="map-earthquake-analysis">
      {!tilesConfigured ? (
        <p className="grid h-full place-items-center p-4 text-center text-sm text-muted-foreground">Harita şu anda gösterilemiyor.</p>
      ) : center ? (
        <Suspense fallback={<div className="h-full w-full animate-pulse bg-muted" aria-label="Harita yükleniyor" />}>
          <EarthquakeAnalysisMap
            {...layers}
            center={center}
            subjectLabel={subjectName === 'ilan' ? 'İlanın konumu' : 'Projenin konumu'}
            distanceLabel={subjectName === 'ilan' ? 'İlana uzaklık' : 'Projeye uzaklık'}
            onTileState={setTiles}
          />
        </Suspense>
      ) : (
        <div className="h-full w-full animate-pulse bg-muted" aria-label="Harita yükleniyor" />
      )}
      {tilesConfigured && tiles === 'error' && <p role="status" className="absolute inset-x-3 bottom-3 z-[500] rounded-lg bg-card/95 p-2 text-center text-xs font-semibold">Harita görüntüsü yüklenemedi.</p>}
    </div>
  );
}

function DepthDistribution({ bins, total, dim }: { bins: Array<{ band: string; count: number }>; total: number; dim: boolean }) {
  return (
    <figure className={`mt-4 rounded-2xl border border-border bg-card p-4 text-sm ${dim ? 'opacity-60' : ''}`} data-testid="section-earthquake-depth">
      <figcaption>
        <p className="flex items-center gap-2 font-semibold"><ArrowDownToLine size={17} className="shrink-0 text-primary" aria-hidden="true" />Depremlerin derinliği</p>
        <p className="mt-0.5 text-xs leading-5 text-muted-foreground">Bölgede kaydedilen depremlerin yerin kaç kilometre altında yoğunlaştığını gösterir.</p>
      </figcaption>
      <ul className="mt-3 grid gap-1.5">
        {bins.map((bin) => (
          <li key={bin.band} className="flex items-center gap-3">
            <span className="w-24 shrink-0 text-muted-foreground">{bin.band}</span>
            <span className="h-2 rounded-full bg-primary/70" style={{ width: `${Math.max(2, (bin.count / Math.max(1, total)) * 100)}%` }} aria-hidden="true" />
            <span className="font-semibold">{formatCount(bin.count)}</span>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xs text-muted-foreground">Depremin derinliği tek başına ne kadar etkili veya tehlikeli olduğunu göstermez. Bazı depremlerin derinliği katalogda yaklaşık bir değerle (ör. 10 km) kaydedilmiştir.</p>
    </figure>
  );
}
