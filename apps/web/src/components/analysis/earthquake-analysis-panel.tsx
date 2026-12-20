import { lazy, Suspense, useCallback, useMemo, useState, type ReactNode } from 'react';
import { AlertTriangle, Info, Loader2 } from 'lucide-react';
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
  formatPga,
  formatScore,
  type AnalysisTone,
} from './earthquake-presentation';

const EarthquakeAnalysisMap = lazy(() =>
  import('@/components/location/leaflet-maps').then((m) => ({ default: m.EarthquakeAnalysisMap })),
);

const RADII: EarthquakeHistoryRadiusKm[] = [10, 25, 50];
const YEARS: EarthquakeHistoryYears[] = [1, 5, 10, 30];
const MAGNITUDES: EarthquakeHistoryMinMagnitude[] = [0, 3, 4, 5];
const DEFAULT_SCOPE: EarthquakeHistoryScope = { radiusKm: 50, years: 10, minMagnitude: 3 };

const magnitudeText = (m: EarthquakeHistoryMinMagnitude) => (m === 0 ? 'Tüm büyüklükler' : `M≥${m}`);
const scopeText = (s: EarthquakeHistoryScope) => `Son ${s.years} yıl · ${s.radiusKm} km · ${magnitudeText(s.minMagnitude)}`;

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

      {view.kind === 'message' && <StatusNotice tone={view.tone} title={view.title} text={view.text} />}
      {view.kind === 'result' && <ScoreCard view={view} subjectName={subjectName} />}
      {view.kind === 'result' && <Methodology data={view.data} />}

      {usable && <HistorySection subject={subject} data={data} subjectName={subjectName} />}
      {usable && <TechnicalDetails data={data} />}

      {data && (
        <p className="mt-6 flex gap-2 rounded-xl bg-muted/70 p-4 text-sm leading-6 text-muted-foreground" data-testid="text-earthquake-disclaimer">
          <Info size={17} className="mt-0.5 shrink-0 text-primary" aria-hidden="true" />
          <span>Bu analiz konumun bölgesel deprem tehlikesini gösterir. Binanın depreme dayanıklılığı, zemin durumu veya hasar olasılığı hakkında bilgi vermez; bir güvenlik garantisi değildir.</span>
        </p>
      )}
      {data && <p className="mt-3 text-xs text-muted-foreground">Kaynaklar: AFAD (TDTH-2018, deprem kataloğu), USGS ve MTA Diri Fay Haritası. Ayrıntılar teknik bölümdedir.</p>}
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

function ScoreCard({ view, subjectName }: { view: Extract<ReturnType<typeof earthquakeView>, { kind: 'result' }>; subjectName: 'ilan' | 'proje' }) {
  const hazard = view.data.relativeHazard!;
  const classes = TONE_CLASSES[view.tone];
  const position = Math.min(100, Math.max(0, view.score));
  return (
    <div className="mt-4 rounded-2xl border border-border bg-card p-5 sm:p-6" data-testid="card-earthquake-score">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-muted-foreground">Türkiye geneline göre göreli tehlike skoru</p>
          <p className={`mt-1 font-display text-4xl font-extrabold ${classes.text}`} data-testid="text-earthquake-score">
            {formatScore(view.score)} <span className="text-xl font-bold text-muted-foreground">/ 100</span>
          </p>
        </div>
        <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-bold ${classes.badge}`} data-testid="text-earthquake-class">
          <span className={`h-2 w-2 rounded-full ${classes.dot}`} aria-hidden="true" />{view.label}
        </span>
      </div>
      <div className="relative mt-5" role="img" aria-label={`Göreli tehlike ölçeği: 0 ile 100 arasında ${formatScore(view.score)}. ${view.label}.`}>
        <div className="hazard-scale">{HAZARD_SCALE.map((step) => <span key={step.code} style={{ background: step.color }} />)}</div>
        <span className="absolute -top-1.5 h-[1.3rem] w-1 -translate-x-1/2 rounded-full bg-foreground ring-2 ring-card" style={{ left: `${position}%` }} aria-hidden="true" />
        <div className="mt-2 flex justify-between text-xs text-muted-foreground"><span>Daha düşük tehlike</span><span>Daha yüksek tehlike</span></div>
      </div>
      <p className="mt-4 text-sm leading-6" data-testid="text-earthquake-percentile">
        Türkiye kara alanının <b>%{formatScore(view.score)}</b> oranındaki kısmında AFAD DD-2 PGA değeri bu {subjectName === 'ilan' ? 'ilanın' : 'projenin'} konumundakinden düşüktür.
      </p>
      <dl className="mt-4 grid gap-3 border-t border-border pt-4 text-sm sm:grid-cols-3">
        <div><dt className="text-xs text-muted-foreground">AFAD DD-2 PGA (475 yıl)</dt><dd className="font-semibold" data-testid="text-earthquake-pga">{hazard.pga == null ? '—' : formatPga(hazard.pga)}</dd></div>
        <div><dt className="text-xs text-muted-foreground">Referans</dt><dd className="font-semibold">{hazard.rank ? `${formatCount(hazard.rank.total)} nokta` : '—'}</dd></div>
        <div><dt className="text-xs text-muted-foreground">Sınıflandırma</dt><dd className="font-semibold">YUVA göreli sınıfı (resmî değil)</dd></div>
      </dl>
      {view.partial && <p className="mt-3 text-xs text-muted-foreground">Bazı destekleyici veriler eksik (kısmi veri); skor yalnız PGA'ya dayandığından etkilenmez.</p>}
    </div>
  );
}

function Methodology({ data }: { data: EarthquakeAnalysisResponse }) {
  const hazard = data.relativeHazard!;
  const reference = hazard.reference;
  return (
    <details className="mt-3 rounded-2xl border border-border bg-card p-4 text-sm" data-testid="details-earthquake-methodology">
      <summary className="cursor-pointer font-semibold text-primary">Bu skor nasıl hesaplanıyor?</summary>
      <ul className="mt-3 grid list-disc gap-2 pl-5 leading-6 text-muted-foreground">
        <li>Skor yalnızca AFAD Türkiye Deprem Tehlike Haritası'nın (TDTH-2018) DD-2 düzeyi (475 yıl, 50 yılda %10 aşılma) en büyük yer ivmesi (PGA) değerinden hesaplanır. Değer, referans kaya zemin (Vs30 = 760 m/s) içindir.</li>
        <li>Türkiye kara alanı {reference ? <b>{formatCount(reference.sampleCount)}</b> : 'eşit alanlı'} referans noktasıyla temsil edilir{reference ? <> (eşit alanlı, <b>{formatCount(reference.gridSpacingM / 1000)} km</b> aralıklı ızgara)</> : null}.</li>
        <li>Yüzdelik sıra (Percentile Rank) yöntemi kullanılır: <code className="rounded bg-muted px-1">{hazard.formula}</code>. Skor, PGA değeri bu konumdakinden kesin olarak düşük olan referans noktalarının oranıdır{hazard.rank ? ` (${formatCount(hazard.rank.below)} / ${formatCount(hazard.rank.total)})` : ''}.</li>
        <li>Diri fay uzaklığı ve geçmiş depremler skora katılmaz; yalnız destekleyici bilgi olarak gösterilir. Geçmiş deprem filtrelerini değiştirmek skoru değiştirmez.</li>
        <li>Sınıflar (0–20, 20–40, 40–60, 60–80, 80–100) YUVA'nın göreli kategorileridir; AFAD'ın resmî sınıflandırması değildir.</li>
        <li>Algoritma sürümü {data.algorithmVersion ?? '—'} · Referans {reference?.code ?? '—'} · Veri sürümü {data.dataVersion ?? '—'}</li>
      </ul>
    </details>
  );
}

function FilterGroup<T extends number>({ legend, options, value, onChange, format, testId }: { legend: string; options: T[]; value: T; onChange: (value: T) => void; format: (value: T) => string; testId: string }) {
  return (
    <fieldset className="min-w-0">
      <legend className="mb-1.5 text-xs font-semibold text-muted-foreground">{legend}</legend>
      <div className="flex flex-wrap gap-1.5">
        {options.map((option) => (
          <button
            key={option}
            type="button"
            aria-pressed={option === value}
            onClick={() => onChange(option)}
            data-testid={`${testId}-${option}`}
            className={`min-h-10 rounded-lg border px-3 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${option === value ? 'border-primary bg-primary text-white' : 'border-border bg-card text-foreground hover:border-primary/60'}`}
          >
            {format(option)}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

function MetricCard({ label, value, hint, testId }: { label: string; value: ReactNode; hint?: ReactNode; testId: string }) {
  return (
    <div className="min-w-0 rounded-xl border border-border bg-card p-4" data-testid={testId}>
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 text-xl font-bold [overflow-wrap:anywhere]">{value}</p>
      {hint && <p className="mt-0.5 text-xs text-muted-foreground [overflow-wrap:anywhere]">{hint}</p>}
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

function HistorySection({ subject, data, subjectName }: { subject: AnalysisSubject; data: EarthquakeAnalysisResponse; subjectName: 'ilan' | 'proje' }) {
  const [scope, setScope] = useHistoryScope();
  const history = useEarthquakeHistory(subject, scope, true);
  const map = useEarthquakeMap(subject, true);
  const [showFaults, setShowFaults] = useState(true);
  const [showEvents, setShowEvents] = useState(true);
  const [tiles, setTiles] = useState<TileState>('loading');
  const result = history.data;
  const summary = result?.summary ?? null;
  // Önceki kapsamın verisi geçiş sırasında gösterilirken açıkça işaretlenir.
  const switching = history.isPlaceholderData || (history.isFetching && !!result && (result.scope.radiusKm !== scope.radiusKm || result.scope.years !== scope.years || result.scope.minMagnitude !== scope.minMagnitude));
  const shownScope = result?.scope ?? scope;
  const nearest = data.faults?.nearest[0];
  const center = map.data?.center ?? (data.location?.latitude != null && data.location.longitude != null ? { latitude: data.location.latitude, longitude: data.location.longitude } : null);
  const yearlyRows = useMemo(
    () => (summary && result ? fillYears(summary, result.from, result.to) : []),
    [summary, result],
  );

  return (
    <div className="mt-8" data-testid="section-earthquake-history">
      <h3 className="font-display text-xl font-bold">Temel göstergeler ve geçmiş depremler</h3>
      <div className="mt-3 grid gap-4 rounded-2xl border border-border bg-card p-4 sm:grid-cols-3" role="group" aria-label="Geçmiş deprem filtreleri">
        <FilterGroup legend="Yarıçap" options={RADII} value={scope.radiusKm} onChange={(radiusKm) => setScope({ ...scope, radiusKm })} format={(v) => `${v} km`} testId="filter-earthquake-radius" />
        <FilterGroup legend="Dönem" options={YEARS} value={scope.years} onChange={(years) => setScope({ ...scope, years })} format={(v) => `Son ${v} yıl`} testId="filter-earthquake-years" />
        <FilterGroup legend="Büyüklük" options={MAGNITUDES} value={scope.minMagnitude} onChange={(minMagnitude) => setScope({ ...scope, minMagnitude })} format={(v) => (v === 0 ? 'Tümü' : `M≥${v}`)} testId="filter-earthquake-magnitude" />
      </div>
      <p className="mt-2 text-xs text-muted-foreground" aria-live="polite" data-testid="text-earthquake-scope">
        {switching ? 'Seçilen kapsam yükleniyor…' : `Gösterilen kapsam: ${scopeText(shownScope)}. Yalnız tekilleştirilmiş depremler sayılır; dönem, kataloğun son kaydına (${formatDate(result?.catalog.lastEventAt)}) göre ölçülür.`}
      </p>

      <div className={`mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 ${switching ? 'opacity-60' : ''}`}>
        <MetricCard testId="metric-earthquake-pga" label="AFAD DD-2 PGA" value={data.relativeHazard?.pga == null ? '—' : formatPga(data.relativeHazard.pga)} hint="475 yıl dönüş periyodu · referans kaya zemin" />
        <MetricCard testId="metric-earthquake-fault" label="En yakın diri fay" value={nearest ? formatKm(nearest.distanceKm) : '—'} hint={nearest ? [nearest.faultName, nearest.segmentName].filter(Boolean).join(' · ') : 'Fay verisi bulunamadı'} />
        <MetricCard testId="metric-earthquake-count" label={scopeText(shownScope)} value={summary ? `${formatCount(summary.total)} deprem` : history.isLoading ? '…' : '—'} hint="Tekilleştirilmiş olay sayısı" />
        <MetricCard
          testId="metric-earthquake-largest"
          label="En büyük deprem (aynı kapsamda)"
          value={summary?.largest ? `M ${formatMagnitude(summary.largest.magnitude)}${summary.largest.magnitudeType ? ` (${summary.largest.magnitudeType})` : ''}` : summary ? 'Bu kapsamda deprem yok' : '—'}
          hint={summary?.largest ? `${formatDate(summary.largest.occurredAt)} · ${formatKm(summary.largest.distanceKm)} uzaklıkta · ${summary.largest.provider}` : undefined}
        />
      </div>

      {!!history.error && !result && <StatusNotice tone="neutral" title="Geçmiş deprem verileri görüntülenemiyor" text="Seçilen kapsam yüklenemedi. Skor ve diğer bilgiler etkilenmez." />}

      {summary && (
        <div className={`mt-4 grid gap-4 xl:grid-cols-2 ${switching ? 'opacity-60' : ''}`}>
          <YearlyEarthquakeChart data={yearlyRows} scopeText={scopeText(shownScope)} />
          {summary.magnitudeBins.length > 0 ? <MagnitudeDistributionChart bins={summary.magnitudeBins} scopeText={scopeText(shownScope)} /> : <div className="grid place-items-center rounded-2xl border border-border bg-card p-6 text-sm text-muted-foreground">Bu kapsamda büyüklüğü bilinen deprem yok.</div>}
        </div>
      )}
      {summary && summary.depthBins.length > 0 && (
        <details className="mt-3 rounded-2xl border border-border bg-card p-4 text-sm">
          <summary className="cursor-pointer font-semibold text-primary">Derinlik dağılımı</summary>
          <ul className="mt-3 grid gap-1.5">
            {summary.depthBins.map((bin) => (
              <li key={bin.band} className="flex items-center gap-3">
                <span className="w-24 shrink-0 text-muted-foreground">{bin.band}</span>
                <span className="h-2 rounded-full bg-primary/70" style={{ width: `${Math.max(2, (bin.count / Math.max(1, summary.total)) * 100)}%` }} aria-hidden="true" />
                <span className="font-semibold">{formatCount(bin.count)}</span>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-muted-foreground">Katalogdaki bazı derinlikler sabitlenmiş (ör. 7 veya 10 km) olabilir.</p>
        </details>
      )}

      <div className="mt-6" data-testid="section-earthquake-map">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="font-display text-xl font-bold">Analiz haritası</h3>
          <div className="flex flex-wrap gap-4 text-sm" role="group" aria-label="Harita katmanları">
            <label className="inline-flex min-h-10 items-center gap-2"><input type="checkbox" className="h-4 w-4 accent-[hsl(170_32%_29%)]" checked={showFaults} onChange={(e) => setShowFaults(e.target.checked)} data-testid="toggle-earthquake-faults" /><span className="inline-block h-0.5 w-5 bg-[#7a2e8f]" aria-hidden="true" />Diri faylar</label>
            <label className="inline-flex min-h-10 items-center gap-2"><input type="checkbox" className="h-4 w-4 accent-[hsl(170_32%_29%)]" checked={showEvents} onChange={(e) => setShowEvents(e.target.checked)} data-testid="toggle-earthquake-events" /><span className="inline-block h-3 w-3 rounded-full bg-[#c2452f]/70" aria-hidden="true" />Deprem merkez üsleri</label>
          </div>
        </div>
        <div className="relative mt-3 h-72 overflow-hidden rounded-2xl border border-border bg-muted sm:h-96" data-testid="map-earthquake-analysis">
          {!tilesConfigured ? (
            <p className="grid h-full place-items-center p-4 text-center text-sm text-muted-foreground">Harita şu anda gösterilemiyor.</p>
          ) : center ? (
            <Suspense fallback={<div className="h-full w-full animate-pulse bg-muted" aria-label="Harita yükleniyor" />}>
              <EarthquakeAnalysisMap
                center={center}
                radiusKm={shownScope.radiusKm}
                faults={(map.data?.faults as never) ?? null}
                events={result?.events ?? []}
                showFaults={showFaults}
                showEvents={showEvents}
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
        <p className="mt-2 text-xs leading-5 text-muted-foreground" data-testid="text-earthquake-map-note">
          Kesikli daire seçilen {shownScope.radiusKm} km yarıçapı gösterir. Daire büyüklüğü deprem büyüklüğüyle orantılıdır; ayrıntı için bir depreme dokunun. Faylar, en yakın üç diri fayın 50 km içindeki bölümleridir.
          {result?.eventsTruncated ? ` Bu kapsamdaki ${formatCount(summary?.total ?? 0)} depremin en büyük ${formatCount(result.events.length)} tanesi haritada gösterilir; sayılar ve grafikler tüm kayıtları kapsar.` : ''}
        </p>
      </div>
    </div>
  );
}

function TechnicalDetails({ data }: { data: EarthquakeAnalysisResponse }) {
  const tdth = data.tdth;
  const levels = ['DD-1', 'DD-2', 'DD-3', 'DD-4'] as const;
  const params = [
    { key: 'PGA', label: 'PGA', unit: 'g' },
    { key: 'PGV', label: 'PGV', unit: 'cm/s' },
    { key: 'SS', label: 'Ss', unit: 'g' },
    { key: 'S1', label: 'S1', unit: 'g' },
  ] as const;
  const value = (param: string, level: string) => tdth?.values.find((v) => v.parameter === param && v.designLevel === level)?.value;
  const exceed = (level: string) => tdth?.values.find((v) => v.designLevel === level)?.exceedance ?? '';
  const nf = new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
  return (
    <details className="mt-6 min-w-0 rounded-2xl border border-border bg-card p-4 text-sm" data-testid="details-earthquake-technical">
      <summary className="cursor-pointer font-semibold text-primary">Teknik ayrıntılar: AFAD parametreleri, faylar ve kaynaklar</summary>
      <div className="mt-4 grid gap-6 [&>*]:min-w-0">
        <div>
          <h4 className="font-semibold">AFAD TDTH-2018 tasarım parametreleri</h4>
          <p className="mt-1 text-xs text-muted-foreground">Referans zemin: Vs30 = 760 m/s. {tdth?.method}</p>
          <div className="mt-2 overflow-x-auto">
            <table className="w-full min-w-[420px] text-left text-sm" data-testid="table-earthquake-tdth">
              <thead><tr className="text-xs text-muted-foreground"><th className="py-1.5 pr-3">Düzey</th>{params.map((p) => <th key={p.key} className="py-1.5 pr-3">{p.label} ({p.unit})</th>)}</tr></thead>
              <tbody>
                {levels.map((level) => (
                  <tr key={level} className="border-t border-border">
                    <th scope="row" className="py-1.5 pr-3 font-semibold">{level}<span className="block text-[11px] font-normal text-muted-foreground">{exceed(level)}</span></th>
                    {params.map((p) => { const v = value(p.key, level); return <td key={p.key} className="py-1.5 pr-3">{v == null ? '—' : nf.format(v)}</td>; })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        {data.faults && (
          <div>
            <h4 className="font-semibold">En yakın üç diri fay</h4>
            <p className="mt-1 text-xs text-muted-foreground">{data.faults.identity}</p>
            <ol className="mt-2 grid gap-2" data-testid="list-earthquake-faults">
              {data.faults.nearest.map((fault) => (
                <li key={fault.faultKey} className="rounded-xl bg-muted/60 p-3">
                  <p className="font-semibold">{fault.faultName ?? 'Adsız fay'} · {formatKm(fault.distanceKm)}</p>
                  <p className="text-xs text-muted-foreground">
                    {[fault.segmentName ? `En yakın bölüm: ${fault.segmentName}` : null, fault.faultNo ? `MTA fay no ${fault.faultNo}` : null, `${formatCount(fault.segmentCount)} segment`].filter(Boolean).join(' · ')}
                  </p>
                </li>
              ))}
            </ol>
            <p className="mt-2 text-xs text-muted-foreground">{data.faults.note}</p>
          </div>
        )}
        <div>
          <h4 className="font-semibold">Veri ve sürüm bilgisi</h4>
          <dl className="mt-2 grid gap-x-6 gap-y-1 text-xs sm:grid-cols-2">
            <div><dt className="inline text-muted-foreground">Analiz tarihi: </dt><dd className="inline">{formatDateTime(data.computedAt)}</dd></div>
            <div><dt className="inline text-muted-foreground">Algoritma sürümü: </dt><dd className="inline" data-testid="text-earthquake-algorithm">{data.algorithmVersion ?? '—'}</dd></div>
            <div><dt className="inline text-muted-foreground">Veri sürümü: </dt><dd className="inline">{data.dataVersion ?? '—'}</dd></div>
            <div><dt className="inline text-muted-foreground">TDTH sürümü: </dt><dd className="inline">{tdth?.version ?? '—'}</dd></div>
          </dl>
        </div>
        {data.attribution && data.attribution.length > 0 && (
          <div>
            <h4 className="font-semibold">Kaynaklar ve atıflar</h4>
            <ul className="mt-2 grid list-disc gap-1 pl-5 text-xs leading-5 text-muted-foreground">{data.attribution.map((item) => <li key={item}>{item}</li>)}</ul>
          </div>
        )}
        <div>
          <h4 className="font-semibold">Bilimsel sınırlılıklar</h4>
          <ul className="mt-2 grid list-disc gap-1 pl-5 text-xs leading-5 text-muted-foreground" data-testid="list-earthquake-limitations">{data.limitations.map((item) => <li key={item}>{item}</li>)}</ul>
        </div>
      </div>
    </details>
  );
}
