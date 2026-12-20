import { lazy, Suspense, useCallback, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Info, Loader2, RefreshCw } from 'lucide-react';
import { useLocation, useSearch } from 'wouter';
import type { AnalysisSubject } from '@/hooks/use-earthquake-analysis';
import { NEARBY_LIMIT, useNearbyServices, useNeighborhoodAnalysis, type NearbyScope } from '@/hooks/use-neighborhood-analysis';
import { tilesConfigured } from '@/components/location/map-config';
import type { TileState } from '@/components/location/leaflet-maps';
import type { ServiceMarker, ServiceSelection } from '@/components/location/neighborhood-services-map';
import type { LocationNeighborhoodResponse, NearbyServiceItem, NeighborhoodCategoryKey, NeighborhoodLocationAccess, NeighborhoodRadius } from '@/types/api';
import { TONE_CLASSES, formatCount, formatDate, formatDateTime } from './earthquake-presentation';
import { AccessScale, CategoryScores } from './neighborhood-categories';
import {
  CATEGORY_META,
  CATEGORY_ORDER,
  formatDistance,
  formatIndex,
  neighborhoodName,
  neighborhoodView,
  radiusLabel,
  serviceName,
} from './neighborhood-presentation';

const NeighborhoodServicesMap = lazy(() =>
  import('@/components/location/neighborhood-services-map').then((m) => ({ default: m.NeighborhoodServicesMap })),
);

type SubjectName = 'ilan' | 'proje';
const RADII: NeighborhoodRadius[] = [500, 1000, 2000];
const DEFAULT_RADIUS: NeighborhoodRadius = 1000;
const PAGE = 8;

/** Yarıçap ve kategori URL'de tutulur; sekme değişince ve yenilemede korunur. */
function useNearbyScope() {
  const search = useSearch();
  const [location, navigate] = useLocation();
  const params = new URLSearchParams(search);
  const radius = Number(params.get('muhit-yaricap'));
  const category = params.get('muhit-kategori') as NeighborhoodCategoryKey | null;
  const scope: NearbyScope = {
    radiusM: RADII.includes(radius as NeighborhoodRadius) ? (radius as NeighborhoodRadius) : DEFAULT_RADIUS,
    category: category && CATEGORY_ORDER.includes(category) ? category : null,
  };
  const setScope = useCallback(
    (next: NearbyScope) => {
      const q = new URLSearchParams(search);
      if (next.radiusM === DEFAULT_RADIUS) q.delete('muhit-yaricap');
      else q.set('muhit-yaricap', String(next.radiusM));
      if (next.category) q.set('muhit-kategori', next.category);
      else q.delete('muhit-kategori');
      const text = q.toString();
      navigate(text ? `${location}?${text}` : location, { replace: true });
    },
    [search, location, navigate],
  );
  return [scope, setScope] as const;
}

export function NeighborhoodAnalysisPanel({ subject, subjectName }: { subject: AnalysisSubject; subjectName: SubjectName }) {
  const query = useNeighborhoodAnalysis(subject);
  const view = neighborhoodView(query.data, query.error, query.isLoading);
  const data = view.kind === 'loading' ? undefined : view.data;
  const scored = view.kind === 'result' || view.kind === 'partial';

  return (
    <section className="min-w-0" aria-labelledby="neighborhood-analysis-title" data-testid="panel-neighborhood-analysis">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="neighborhood-analysis-title" className="font-display text-2xl font-bold">Güvenli Muhit</h2>
        {scored && data && <p className="text-xs text-muted-foreground" data-testid="text-neighborhood-computed-at">Veri tarihi: {formatDate(data.neighborhoodAnalysis.calculatedAt)}</p>}
      </div>

      {view.kind === 'loading' && (
        <div className="mt-4 grid gap-3" aria-busy="true" aria-label="Güvenli Muhit analizi yükleniyor">
          <div className="skeleton h-44" /><div className="skeleton h-24" />
        </div>
      )}
      {view.kind === 'message' && (
        <Notice pending={view.tone === 'pending'} title={view.title} text={view.text} onRetry={view.retry ? () => void query.refetch() : undefined} retrying={query.isFetching} />
      )}
      {(view.kind === 'result' || view.kind === 'partial') && (
        <>
          <NeighborhoodOverview view={view} />
          <Methodology data={view.data} />
        </>
      )}
      {data?.locationAccessibility && (
        <NearbyServices subject={subject} subjectName={subjectName} data={data} access={data.locationAccessibility} />
      )}

      {data && (
        <p className="mt-6 flex gap-2 rounded-xl bg-muted/70 p-4 text-sm leading-6 text-muted-foreground" data-testid="text-neighborhood-disclaimer">
          <Info size={17} className="mt-0.5 shrink-0 text-primary" aria-hidden="true" />
          <span>{data.disclaimer}</span>
        </p>
      )}
      {data && (scored || data.locationAccessibility) && (
        <p className="mt-3 text-xs text-muted-foreground" data-testid="text-neighborhood-attributions">Kaynaklar: {data.metadata.attributions.join(' · ')}</p>
      )}
    </section>
  );
}

function Notice({ pending, title, text, onRetry, retrying }: { pending: boolean; title: string; text: string; onRetry?: () => void; retrying?: boolean }) {
  return (
    <div className="mt-4 flex items-start gap-3 rounded-2xl border border-border bg-card p-5" role="status" data-testid="state-neighborhood-analysis">
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-muted text-muted-foreground" aria-hidden="true">
        {pending ? <Loader2 size={19} className="animate-spin" /> : <AlertTriangle size={19} />}
      </span>
      <div className="min-w-0">
        <p className="font-semibold" data-testid="state-neighborhood-analysis-title">{title}</p>
        <p className="mt-1 text-sm leading-6 text-muted-foreground">{text}</p>
        {onRetry && (
          <button type="button" onClick={onRetry} disabled={retrying} className="mt-3 inline-flex min-h-10 items-center gap-2 rounded-lg border border-border px-3 text-sm font-semibold hover:border-primary/60 disabled:opacity-60" data-testid="button-neighborhood-retry">
            <RefreshCw size={15} className={retrying ? 'animate-spin' : ''} aria-hidden="true" />Yeniden dene
          </button>
        )}
      </div>
    </div>
  );
}

function NeighborhoodOverview({ view }: { view: Extract<ReturnType<typeof neighborhoodView>, { kind: 'result' | 'partial' }> }) {
  const { data } = view;
  const index = data.neighborhoodAnalysis;
  const reasons = index.dataCoverage?.missingReasons ?? [];
  return (
    <div className="mt-4 rounded-2xl border border-border bg-card p-5 sm:p-6" data-testid="card-neighborhood-score">
      <h3 className="font-display text-xl font-bold">Mahalle genel değerlendirmesi</h3>
      <p className="mt-1 text-sm text-muted-foreground" data-testid="text-neighborhood-name">
        {data.neighborhood.name ? neighborhoodName(data.neighborhood.name) : '—'}{data.neighborhood.district ? `, ${data.neighborhood.district}` : ''}
      </p>
      {view.kind === 'result' ? (
        <>
          <div className="mt-4 flex flex-wrap items-start justify-between gap-3">
            <p className={`font-display text-4xl font-extrabold ${TONE_CLASSES[view.tone].text}`} data-testid="text-neighborhood-score">
              {formatIndex(view.score)} <span className="text-xl font-bold text-muted-foreground">/ 100</span>
            </p>
            <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-bold ${TONE_CLASSES[view.tone].badge}`} data-testid="text-neighborhood-class">
              <span className={`h-2 w-2 rounded-full ${TONE_CLASSES[view.tone].dot}`} aria-hidden="true" />{view.label}
            </span>
          </div>
          <div className="mt-5"><AccessScale score={view.score} label={view.label} /></div>
        </>
      ) : (
        <div className="mt-4 rounded-xl bg-muted/70 p-4 text-sm" role="status" data-testid="state-neighborhood-partial">
          <p className="font-semibold">{view.title}</p>
          <p className="mt-1 leading-6 text-muted-foreground">{view.text}</p>
          {reasons.length > 0 && <ul className="mt-2 grid list-disc gap-1 pl-5 text-xs leading-5 text-muted-foreground">{reasons.map((reason) => <li key={reason.code}>{reason.label}</li>)}</ul>}
        </div>
      )}
      <p className="mt-4 text-sm leading-6">Bu endeks, mahallenin temel hizmetlere konumsal erişimini değerlendirir. Aynı mahalledeki tüm ilan ve projelerde aynıdır.</p>
      <div className="mt-3 border-t border-border pt-1">
        <CategoryScores categories={index.categories} demographics={data.demographics} environmentalRisks={data.environmentalRisks} />
      </div>
    </div>
  );
}

function Methodology({ data }: { data: LocationNeighborhoodResponse }) {
  const { dataCoverage: coverage, categories, algorithmVersion, dataVersion, calculatedAt } = data.neighborhoodAnalysis;
  const weights = new Set(categories.map((c) => c.weight));
  return (
    <details className="mt-3 rounded-2xl border border-border bg-card p-4 text-sm" data-testid="details-neighborhood-methodology">
      <summary className="cursor-pointer font-semibold text-primary">Bu skor nasıl hesaplanıyor?</summary>
      <ul className="mt-3 grid list-disc gap-2 pl-5 leading-6 text-muted-foreground">
        <li>Mahallenin yerleşim alanlarına {coverage ? <b>{coverage.gridM} m</b> : 'eşit'} aralıklı örnek noktalar yerleştirilir{coverage ? <> (bu mahallede <b>{formatCount(coverage.samplePoints)}</b> nokta)</> : null}. Her noktadan en yakın hizmete kuş uçuşu uzaklık ölçülür; yürüme süresi değildir.</li>
        <li><code className="rounded bg-muted px-1 [overflow-wrap:anywhere]">Hizmet erişim puanı = 100 × eşik içindeki örnek nokta / geçerli örnek nokta</code>. Her türün eşik uzaklığı kategori ayrıntısında yazar.</li>
        <li>{coverage ? formatCount(coverage.totalServiceTypes) : ''} hizmet türü {formatCount(categories.length)} kategoride toplanır; {weights.size === 1 ? 'kategoriler eşit ağırlıklıdır' : 'kategori ağırlıkları farklıdır'}. Komşu mahalledeki hizmetler de sayılır.</li>
        <li>Bir hizmet türünün kaydı yeterli değilse puan uydurulmaz ve genel endeks verilmez. Demografi ve çevresel risk verisi olmadığı için endekse katılmaz; deprem analizi ayrı sekmededir.</li>
        <li>Yarıçap ve kategori filtreleri yalnız yakın hizmetleri değiştirir, endeksi değiştirmez. Çalışma Konya’nın Karatay, Meram ve Selçuklu ilçelerini kapsayan bir pilottur.</li>
        <li>Hesaplama {formatDateTime(calculatedAt)} · Yöntem sürümü {algorithmVersion ?? '—'} · Veri sürümü {dataVersion ?? '—'}</li>
      </ul>
      <h4 className="mt-4 font-semibold">Veri kaynakları</h4>
      <ul className="mt-2 grid list-disc gap-1 pl-5 text-xs leading-5 text-muted-foreground">
        {data.metadata.sources.map((source) => <li key={source.key}>{source.name}, {source.provider}{source.license ? ` (${source.license})` : ''}{source.retrievedAt ? `, ${formatDate(source.retrievedAt)}` : ''}</li>)}
      </ul>
    </details>
  );
}

/** Özet: en yakın hastane, eczane, durak, okul, park ve market. */
const NEAREST: Array<{ label: string; types: string[] }> = [
  { label: 'Hastane', types: ['hospital'] },
  { label: 'Eczane', types: ['pharmacy'] },
  { label: 'Toplu taşıma durağı', types: ['transit_stop', 'frequent_transit_stop'] },
  { label: 'Okul', types: ['primary_school', 'middle_school', 'high_school'] },
  { label: 'Park', types: ['park'] },
  { label: 'Market', types: ['grocery'] },
];

function NearestSummary({ access }: { access: NeighborhoodLocationAccess }) {
  return (
    <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3" data-testid="list-neighborhood-nearest">
      {NEAREST.map(({ label, types }) => {
        const rows = access.nearestServices.filter((s) => types.includes(s.serviceType));
        const best = rows
          .filter((s) => s.nearest?.distanceM != null)
          .sort((a, b) => a.nearest!.distanceM! - b.nearest!.distanceM!)[0];
        const verified = rows.some((s) => s.coverageVerified);
        return (
          <div key={label} className="min-w-0 rounded-xl border border-border bg-card p-4">
            <dt className="text-xs text-muted-foreground">En yakın {label.toLocaleLowerCase('tr-TR')}</dt>
            <dd>
              <span className="mt-1 block text-xl font-bold">{best ? formatDistance(best.nearest!.distanceM!) : 'Kayıt yok'}</span>
              {best && <span className="mt-0.5 block text-xs text-muted-foreground [overflow-wrap:anywhere]">{serviceName(best.nearest!.name, best.label)}</span>}
              {!verified && <span className="mt-0.5 block text-xs text-muted-foreground">Kayıtların eksiksizliği doğrulanmadı</span>}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

const chip = (active: boolean) =>
  `inline-flex min-h-10 items-center gap-2 rounded-lg border px-3 text-left text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1 ${active ? 'border-primary bg-primary text-white' : 'border-border bg-card text-foreground hover:border-primary/60'}`;

function CategoryLetter({ category }: { category: NeighborhoodCategoryKey }) {
  const { color, letter } = CATEGORY_META[category];
  return <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full text-[11px] font-extrabold text-white ring-1 ring-white" style={{ background: color }} aria-hidden="true">{letter}</span>;
}

const isCategory = (value: string): value is NeighborhoodCategoryKey => value in CATEGORY_META;

function NearbyServices({ subject, subjectName, data, access }: { subject: AnalysisSubject; subjectName: SubjectName; data: LocationNeighborhoodResponse; access: NeighborhoodLocationAccess }) {
  const [scope, setScope] = useNearbyScope();
  const query = useNearbyServices(subject, scope, data.metadata.dataVersion, true);
  const [selection, setSelection] = useState<ServiceSelection | null>(null);
  const [visible, setVisible] = useState(PAGE);
  const [tiles, setTiles] = useState<TileState>('loading');
  const mapRef = useRef<HTMLDivElement | null>(null);
  const result = query.data;
  const switching = query.isPlaceholderData;
  // Harita, liste ve sayaçlar her zaman aynı yanıttan çizilir.
  const shown = result ? { radiusM: result.scope.radiusM, category: result.scope.category as NeighborhoodCategoryKey | null } : scope;
  const change = (next: NearbyScope) => {
    setSelection(null);
    setVisible(PAGE);
    setScope(next);
  };
  const select = (ids: string[], focusMap: boolean) => {
    setSelection((current) => ({ ids, focusMap, seq: (current?.seq ?? 0) + 1 }));
    if (focusMap) mapRef.current?.scrollIntoView({ behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'nearest' });
  };
  const sources = useMemo(() => new Map(data.metadata.sources.map((s) => [s.key, s.name])), [data.metadata.sources]);
  const categoryLabels = useMemo(() => new Map(access.categories.map((c) => [c.key as string, c.label])), [access.categories]);
  const markers = useMemo<ServiceMarker[]>(
    () =>
      (result?.items ?? []).filter((item) => isCategory(item.category)).map((item) => ({
        id: item.id,
        lat: item.latitude,
        lng: item.longitude,
        name: serviceName(item.name, item.label),
        type: item.label,
        category: categoryLabels.get(item.category) ?? item.category,
        distance: formatDistance(item.distanceM),
        source: sources.get(item.sourceKey) ?? item.sourceKey,
        color: CATEGORY_META[item.category as NeighborhoodCategoryKey].color,
        letter: CATEGORY_META[item.category as NeighborhoodCategoryKey].letter,
      })),
    [result, categoryLabels, sources],
  );
  const center = result?.center ?? null;
  const subjectLabel = subjectName === 'ilan' ? 'İlanın konumu' : 'Projenin konumu';
  const scopeLabel = `${radiusLabel(shown.radiusM)} içinde${shown.category ? ` · ${categoryLabels.get(shown.category) ?? CATEGORY_META[shown.category].short}` : ''}`;

  return (
    <div className="mt-8" data-testid="section-neighborhood-nearby">
      <h3 className="font-display text-xl font-bold">Bu {subjectName === 'ilan' ? 'ilan' : 'proje'} çevresindeki hizmetler</h3>
      <p className="mt-1 text-sm leading-6 text-muted-foreground">
        Bu bölüm {subjectName === 'ilan' ? 'ilanın' : 'projenin'} haritada onaylanan noktasına göre hesaplanır; mahalle puanından bağımsızdır. Uzaklıklar kuş uçuşudur.
        {subjectName === 'proje' && ' Proje Olanakları sekmesindeki bilgiler ise proje sahibinin beyanıdır.'}
      </p>
      <NearestSummary access={access} />

      <div className="mt-4 grid gap-4 rounded-2xl border border-border bg-card p-4" role="group" aria-label="Yakın hizmet filtreleri">
        <fieldset className="min-w-0">
          <legend className="mb-1.5 text-xs font-semibold text-muted-foreground">Yarıçap</legend>
          <div className="flex flex-wrap gap-1.5">
            {RADII.map((radiusM) => <button key={radiusM} type="button" aria-pressed={scope.radiusM === radiusM} onClick={() => change({ ...scope, radiusM })} className={chip(scope.radiusM === radiusM)} data-testid={`filter-neighborhood-radius-${radiusM}`}>{radiusLabel(radiusM)}</button>)}
          </div>
        </fieldset>
        <fieldset className="min-w-0">
          <legend className="mb-1.5 text-xs font-semibold text-muted-foreground">Kategori</legend>
          <div className="flex flex-wrap gap-1.5">
            <button type="button" aria-pressed={scope.category === null} onClick={() => change({ ...scope, category: null })} className={chip(scope.category === null)} data-testid="filter-neighborhood-category-all">Tümü</button>
            {CATEGORY_ORDER.map((key) => <button key={key} type="button" aria-pressed={scope.category === key} onClick={() => change({ ...scope, category: key })} className={chip(scope.category === key)} data-testid={`filter-neighborhood-category-${key}`}><CategoryLetter category={key} />{CATEGORY_META[key].short}</button>)}
          </div>
        </fieldset>
      </div>
      <p className="mt-2 text-xs text-muted-foreground" aria-live="polite" data-testid="text-neighborhood-scope">
        {switching || (query.isLoading && !result)
          ? 'Seçilen kapsam yükleniyor…'
          : result
            ? `${scopeLabel}: ${formatCount(result.total)} hizmet.${result.truncated ? ` Haritada ve listede en yakın ${formatCount(result.returned)} tanesi var.` : ''}`
            : ''}
      </p>

      {!!query.error && !result && <Notice pending={false} title="Yakın hizmetler görüntülenemiyor" text="Seçilen kapsam yüklenemedi. Mahalle değerlendirmesi etkilenmez." onRetry={() => void query.refetch()} retrying={query.isFetching} />}

      <div ref={mapRef} className={`relative mt-3 h-80 overflow-hidden rounded-2xl border border-border bg-muted sm:h-[26rem] ${switching ? 'opacity-60' : ''}`} data-testid="map-neighborhood-services" data-marker-total={markers.length}>
        {!tilesConfigured ? (
          <p className="grid h-full place-items-center p-4 text-center text-sm text-muted-foreground">Harita şu anda gösterilemiyor. Hizmetler aşağıdaki listededir.</p>
        ) : center ? (
          <Suspense fallback={<div className="h-full w-full animate-pulse bg-muted" aria-label="Harita yükleniyor" />}>
            <NeighborhoodServicesMap
              center={center}
              radiusM={shown.radiusM}
              markers={markers}
              selection={selection}
              onSelect={(ids) => select(ids, false)}
              onClose={(seq) => setSelection((current) => (current?.seq === seq ? null : current))}
              subjectLabel={subjectLabel}
              onTileState={setTiles}
            />
          </Suspense>
        ) : (
          <div className={`h-full w-full bg-muted ${query.isLoading ? 'animate-pulse' : ''}`} />
        )}
        {tilesConfigured && tiles === 'error' && <p role="status" className="absolute inset-x-3 bottom-3 z-[500] rounded-lg bg-card/95 p-2 text-center text-xs font-semibold">Harita görüntüsü yüklenemedi. Hizmetler aşağıdaki listededir.</p>}
      </div>
      <p className="mt-2 text-xs leading-5 text-muted-foreground">
        Kesikli daire {radiusLabel(shown.radiusM)} yarıçapı gösterir. Sayılı yeşil daireler birden çok hizmeti toplar; yakınlaştırmak için seçin.
      </p>

      {result && (
        <div className={`mt-5 grid gap-6 lg:grid-cols-[1.4fr_1fr] [&>*]:min-w-0 ${switching ? 'opacity-60' : ''}`}>
          <ServiceList items={result.items} total={result.total} visible={visible} onMore={() => setVisible((n) => n + 20)} selectedIds={selection?.ids ?? []} onSelect={(id) => select([id], true)} scopeLabel={scopeLabel} />
          <CategoryCounts counts={result.counts.byCategory} total={result.total} labels={categoryLabels} only={shown.category} scopeLabel={scopeLabel} />
        </div>
      )}
    </div>
  );
}

function ServiceList({ items, total, visible, onMore, selectedIds, onSelect, scopeLabel }: { items: NearbyServiceItem[]; total: number; visible: number; onMore: () => void; selectedIds: string[]; onSelect: (id: string) => void; scopeLabel: string }) {
  const count = Math.min(visible, items.length);
  // Haritadan seçilen kayıt listenin kapalı bölümündeyse de gösterilir.
  const extra = items.slice(count).filter((item) => selectedIds.includes(item.id));
  return (
    <div>
      <h4 className="font-semibold">Yakın hizmetler</h4>
      {items.length === 0 ? (
        <p className="mt-2 rounded-xl bg-muted p-4 text-sm text-muted-foreground" data-testid="text-neighborhood-no-services">{scopeLabel} kayıtlı hizmet bulunamadı. Bu, çevrede hizmet olmadığı anlamına gelmeyebilir.</p>
      ) : (
        <>
          <ul className="mt-2 divide-y divide-border" data-testid="list-neighborhood-services">
            {[...items.slice(0, count), ...extra].map((item) => {
              const active = selectedIds.includes(item.id);
              return (
                <li key={item.id}>
                  <button type="button" onClick={() => onSelect(item.id)} aria-pressed={active} className={`flex w-full items-center gap-3 rounded-lg px-2 py-2.5 text-left text-sm hover:bg-muted/60 focus-visible:outline-2 focus-visible:outline-primary ${active ? 'bg-secondary' : ''}`} data-testid={`item-service-${item.id}`}>
                    {isCategory(item.category) && <CategoryLetter category={item.category} />}
                    <span className="min-w-0 flex-1"><span className="block font-semibold [overflow-wrap:anywhere]">{item.name?.trim() || 'Adı kayıtlı değil'}</span><span className="block text-xs text-muted-foreground">{item.label}</span></span>
                    <span className="shrink-0 font-semibold">{formatDistance(item.distanceM)}</span>
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
            <span data-testid="text-neighborhood-list-count">{formatCount(total)} hizmetin en yakın {formatCount(count)} tanesi listeleniyor.</span>
            {count < items.length && <button type="button" onClick={onMore} className="min-h-10 rounded-lg border border-border px-3 text-sm font-semibold text-foreground hover:border-primary/60" data-testid="button-neighborhood-more">Daha fazla göster</button>}
          </div>
          {total > NEARBY_LIMIT && <p className="mt-1 text-xs text-muted-foreground">Tümünü görmek için yarıçapı küçültün veya kategori seçin.</p>}
        </>
      )}
    </div>
  );
}

/** Kategori dağılımı: API'nin saydığı tüm kayıtlar (liste sınırından bağımsız). */
function CategoryCounts({ counts, total, labels, only, scopeLabel }: { counts: Partial<Record<NeighborhoodCategoryKey, number>>; total: number; labels: Map<string, string>; only: NeighborhoodCategoryKey | null; scopeLabel: string }) {
  const rows = CATEGORY_ORDER.filter((key) => !only || key === only).map((key) => ({ key, count: counts[key] ?? 0 }));
  const max = Math.max(1, ...rows.map((row) => row.count));
  return (
    <div data-testid="chart-neighborhood-counts">
      <h4 className="font-semibold">Kategorilere göre hizmet sayısı</h4>
      <p className="mt-0.5 text-xs text-muted-foreground">{scopeLabel}, toplam {formatCount(total)}. Kayıt sayısıdır, kalite puanı değildir.</p>
      <ul className="mt-3 grid gap-3 text-sm">
        {rows.map(({ key, count }) => (
          <li key={key}>
            <div className="flex items-baseline justify-between gap-3"><span>{labels.get(key) ?? CATEGORY_META[key].short}</span><span className="font-semibold" data-testid={`count-neighborhood-${key}`}>{formatCount(count)}</span></div>
            <span className="mt-1 block h-2 rounded-full bg-muted" aria-hidden="true"><span className="block h-full rounded-full bg-primary/70" style={{ width: `${(count / max) * 100}%` }} /></span>
          </li>
        ))}
      </ul>
    </div>
  );
}
