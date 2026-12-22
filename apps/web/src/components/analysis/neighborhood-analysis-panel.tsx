import { lazy, Suspense, useCallback, useMemo, useRef, useState } from 'react';
import { AlertTriangle, ChartColumn, Gauge, Info, List, Loader2, MapPin, RefreshCw, Users } from 'lucide-react';
import { useLocation, useSearch } from 'wouter';
import type { AnalysisSubject } from '@/hooks/use-earthquake-analysis';
import { NEARBY_LIMIT, useNearbyServices, useNeighborhoodAnalysis, type NearbyScope } from '@/hooks/use-neighborhood-analysis';
import { tilesConfigured } from '@/components/location/map-config';
import type { TileState } from '@/components/location/leaflet-maps';
import type { ServiceMarker, ServiceSelection } from '@/components/location/neighborhood-services-map';
import type { LocationNeighborhoodResponse, NearbyServiceItem, NeighborhoodCategoryKey, NeighborhoodLocationAccess, NeighborhoodRadius } from '@/types/api';
import { TONE_CLASSES, formatCount, formatDate } from './earthquake-presentation';
import { AnalysisSubtabs, type AnalysisSection } from './analysis-subtabs';
import { useDetailTab } from './detail-tabs';
import { DistrictDemographics } from './district-demographics';
import { AccessScale, CategoryScores } from './neighborhood-categories';
import {
  CATEGORY_META,
  CATEGORY_ORDER,
  formatDistance,
  formatIndex,
  neighborhoodName,
  neighborhoodView,
  radiusLabel,
  knownName, serviceName,
} from './neighborhood-presentation';
import { ServiceIcon } from './service-icons';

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

/** Alt sekmeler; etkin olan URL'de tutulur, varsayılan ilkidir. */
const SECTIONS: AnalysisSection[] = [
  { value: 'genel', label: 'Genel Değerlendirme', icon: Gauge },
  { value: 'hizmetler', label: 'Çevredeki Hizmetler', icon: MapPin },
  { value: 'demografi', label: 'Demografik Yapı', icon: Users },
];
const SECTION_VALUES = SECTIONS.map((s) => s.value);

export function NeighborhoodAnalysisPanel({ subject, subjectName }: { subject: AnalysisSubject; subjectName: SubjectName }) {
  const query = useNeighborhoodAnalysis(subject);
  const view = neighborhoodView(query.data, query.error, query.isLoading);
  const data = view.kind === 'loading' ? undefined : view.data;
  const scored = view.kind === 'result' || view.kind === 'partial';
  const access = data?.locationAccessibility ?? null;
  const [section, setSection] = useDetailTab(SECTION_VALUES, 'genel', 'muhit-bolum');
  // Sorgu alt sekmenin üstünde durur: sekmeye dönüldüğünde yeni yanıt gelene
  // kadar önceki harita korunur. İstek yalnız alt sekme açıkken yapılır.
  const [scope, setScope] = useNearbyScope();
  const services = useNearbyServices(subject, scope, data?.metadata.dataVersion ?? '', !!access && section === 'hizmetler');

  const attributions = data && (scored || access) && (
    <p className="mt-4 text-xs text-muted-foreground" data-testid="text-neighborhood-attributions">Kaynaklar: {data.metadata.attributions.join(' · ')}</p>
  );
  const overview = (
    <>
      {view.kind === 'message' && (
        <Notice pending={view.tone === 'pending'} title={view.title} text={view.text} onRetry={view.retry ? () => void query.refetch() : undefined} retrying={query.isFetching} />
      )}
      {(view.kind === 'result' || view.kind === 'partial') && (
        <>
          <NeighborhoodOverview view={view} />
          <Methodology data={view.data} />
        </>
      )}
      {data && (
        <p className="mt-4 flex gap-2 rounded-xl bg-muted/70 p-4 text-sm leading-6 text-muted-foreground" data-testid="text-neighborhood-disclaimer">
          <Info size={17} className="mt-0.5 shrink-0 text-primary" aria-hidden="true" />
          <span>{data.disclaimer}</span>
        </p>
      )}
      {scored && attributions}
    </>
  );

  return (
    <section className="min-w-0" aria-labelledby="neighborhood-analysis-title" data-testid="panel-neighborhood-analysis">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="neighborhood-analysis-title" className="font-display text-2xl font-bold">Mahalle Endeksi</h2>
        {scored && data && <p className="text-xs text-muted-foreground" data-testid="text-neighborhood-computed-at">Veri tarihi: {formatDate(data.neighborhoodAnalysis.calculatedAt)}</p>}
      </div>

      {view.kind === 'loading' && (
        <div className="mt-4 grid gap-3" aria-busy="true" aria-label="Mahalle Endeksi yükleniyor">
          <div className="skeleton h-44" /><div className="skeleton h-24" />
        </div>
      )}
      {view.kind !== 'loading' && !(data && (scored || access)) && overview}
      {data && (scored || access) && (
        <AnalysisSubtabs
          sections={SECTIONS}
          value={section}
          onChange={setSection}
          label="Mahalle Endeksi bölümleri"
          idPrefix="neighborhood"
          content={{
            genel: overview,
            hizmetler: (
              <>
                {access ? (
                  <NearbyServices subjectName={subjectName} data={data} access={access} scope={scope} setScope={setScope} query={services} />
                ) : (
                  <Notice pending={false} title="Yakın hizmetler görüntülenemiyor" text="Bu konum için çevredeki hizmetler şu anda hesaplanmış değil." />
                )}
                {attributions}
              </>
            ),
            demografi: scored ? (
              <DistrictDemographics neighborhoodId={data.neighborhood.id} />
            ) : (
              <Notice pending={false} title="İlçe nüfus bilgileri gösterilmiyor" text="Bu kayıt için mahalle değerlendirmesi bulunmadığından ilçe nüfus bilgileri gösterilmiyor." />
            ),
          }}
        />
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

/** Doğal özet: yalnız hesaplanan kategorilerden; eksik kategori için olumlu iddia yok. */
function overviewSentence(view: Extract<ReturnType<typeof neighborhoodView>, { kind: 'result' | 'partial' }>) {
  const scored = view.data.neighborhoodAnalysis.categories.filter((c) => c.score !== null).sort((a, b) => b.score! - a.score!);
  const name = view.data.neighborhood.name ? neighborhoodName(view.data.neighborhood.name) : 'Bu mahalle';
  const lower = (text: string) => text.toLocaleLowerCase('tr-TR');
  const parts: string[] = [];
  if (view.kind === 'result') parts.push(`${name}, günlük hizmetlere erişimde genel olarak “${lower(view.label)}” düzeyinde.`);
  else parts.push(`${name} için ${scored.length} başlık hesaplanabildi; eksik başlıklar için değerlendirme yapılmadı.`);
  if (scored.length >= 2 && scored[0].score! - scored[scored.length - 1].score! >= 5) {
    parts.push(`Erişimin en güçlü olduğu başlık ${lower(scored[0].label)}, en sınırlı olduğu başlık ${lower(scored[scored.length - 1].label)}.`);
  }
  return parts.join(' ');
}

function NeighborhoodOverview({ view }: { view: Extract<ReturnType<typeof neighborhoodView>, { kind: 'result' | 'partial' }> }) {
  const { data } = view;
  const index = data.neighborhoodAnalysis;
  const reasons = index.dataCoverage?.missingReasons ?? [];
  return (
    <div className="rounded-2xl border border-border bg-card p-5 sm:p-6" data-testid="card-neighborhood-score">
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
      <p className="mt-4 text-sm leading-6" data-testid="text-neighborhood-summary">{overviewSentence(view)}</p>
      <p className="mt-1 text-xs leading-5 text-muted-foreground">Mahalle Endeksi, mahallenin günlük hizmetlere yakınlığını gösterir. Suç, güvenlik veya bina sağlamlığı ölçümü değildir; aynı mahalledeki tüm ilan ve projelerde aynıdır.</p>
      <div className="mt-3 border-t border-border pt-1">
        <CategoryScores categories={index.categories} />
      </div>
    </div>
  );
}

function Methodology({ data }: { data: LocationNeighborhoodResponse }) {
  const coverage = data.neighborhoodAnalysis.dataCoverage;
  return (
    <details className="mt-3 rounded-2xl border border-border bg-card p-4 text-sm" data-testid="details-neighborhood-methodology">
      <summary className="cursor-pointer font-semibold text-primary">Bu skor nasıl hesaplanıyor?</summary>
      <p className="mt-3 leading-6 text-muted-foreground">Mahallenin yerleşim alanlarında hastane, okul, park, toplu taşıma, market ve diğer günlük hizmetlere erişim incelenir. Bu bilgiler bir araya getirilerek Mahalle Endeksi oluşturulur.</p>
      <ul className="mt-2 grid list-disc gap-1.5 pl-5 leading-6 text-muted-foreground">
        <li>Mahallenin yerleşim alanına eşit aralıklarla yerleştirilen noktalardan en yakın hizmete olan kuş uçuşu uzaklık ölçülür.</li>
        <li>Hizmetler beş başlıkta toplanır: sağlık, ulaşım, eğitim ve sosyal yaşam, yeşil alanlar ve günlük ihtiyaçlar. Her başlık genel puana eşit katkı yapar.</li>
        <li>Bir hizmetin kayıtları doğrulanamazsa puan tahmin edilmez ve genel puan verilmez.</li>
        <li>Komşu mahallelerdeki hizmetler de hesaba katılır. Haritadaki filtreler puanı değiştirmez.</li>
        <li>Şu anda yalnızca Konya’nın Karatay, Meram ve Selçuklu ilçelerinde sunulur.</li>
        {coverage && coverage.samplingBasis === 'AREA_FALLBACK' && <li>Bu mahallede yerleşim alanı verisi yeterli olmadığı için noktalar tüm mahalle alanına yayıldı; bu nedenle genel puan verilmedi.</li>}
        {coverage && !coverage.coreUrban && <li>Bu mahalle kent merkezinin dışında kaldığı için market kayıtlarının eksiksizliği doğrulanamadı.</li>}
      </ul>
      <h4 className="mt-4 font-semibold">Veri kaynakları</h4>
      <ul className="mt-2 grid list-disc gap-1 pl-5 text-xs leading-5 text-muted-foreground">
        {data.metadata.sources.map((source) => <li key={source.key}>{source.name}, {source.provider}{source.license ? ` (${source.license})` : ''}{source.retrievedAt ? `, ${formatDate(source.retrievedAt)}` : ''}</li>)}
      </ul>
    </details>
  );
}

/** En yakın sekiz hizmet; simge türden, renk kategoriden gelir. */
const NEAREST: Array<{ label: string; category: NeighborhoodCategoryKey; icon: string; types: string[] }> = [
  { label: 'Hastane', category: 'HEALTH_EMERGENCY', icon: 'hospital', types: ['hospital'] },
  { label: 'Eczane', category: 'HEALTH_EMERGENCY', icon: 'pharmacy', types: ['pharmacy'] },
  { label: 'Toplu taşıma', category: 'TRANSPORT', icon: 'bus_stop', types: ['transit_stop', 'frequent_transit_stop'] },
  { label: 'Okul', category: 'EDUCATION_SOCIAL', icon: 'school', types: ['primary_school', 'middle_school', 'high_school'] },
  { label: 'Park', category: 'GREEN_ENVIRONMENT', icon: 'park', types: ['park'] },
  { label: 'Market', category: 'DAILY_NEEDS', icon: 'grocery', types: ['grocery'] },
  { label: 'Akaryakıt', category: 'TRANSPORT', icon: 'fuel_station', types: ['fuel_station'] },
  { label: 'İbadethane', category: 'EDUCATION_SOCIAL', icon: 'worship_place', types: ['worship_place'] },
];

function NearestSummary({ access }: { access: NeighborhoodLocationAccess }) {
  const cards = NEAREST.map((card) => {
    const rows = access.nearestServices.filter((s) => card.types.includes(s.serviceType));
    const best = rows
      .filter((s) => s.nearest?.distanceM != null)
      .sort((a, b) => a.nearest!.distanceM! - b.nearest!.distanceM!)[0];
    return { ...card, distanceM: best?.nearest?.distanceM ?? null, name: knownName(best?.nearest?.name), verified: rows.some((s) => s.coverageVerified) };
  });
  const unverified = cards.filter((card) => !card.verified).map((card) => card.label);
  return (
    <div className="mt-4">
      <dl className="grid auto-rows-fr grid-cols-2 gap-2.5 sm:gap-3 md:grid-cols-4" data-testid="list-neighborhood-nearest">
        {cards.map(({ label, category, icon, distanceM, name }) => (
          <div key={label} className="min-w-0 rounded-2xl border border-border bg-card p-3 sm:p-3.5">
            <dt className="flex min-w-0 items-center gap-2.5 text-sm font-semibold leading-tight">
              <ServiceIcon category={category} type={icon} /><span className="min-w-0">{label}</span>
            </dt>
            <dd className="mt-2.5">
              <span className={`block font-display font-extrabold leading-8 ${distanceM === null ? 'text-base text-muted-foreground' : 'text-2xl'}`}>{distanceM === null ? 'Kayıt yok' : formatDistance(distanceM)}</span>
              {name && <span className="mt-0.5 line-clamp-2 text-xs leading-4 text-muted-foreground [overflow-wrap:anywhere]" title={name}>{name}</span>}
            </dd>
          </div>
        ))}
      </dl>
      <p className="mt-2 text-xs leading-5 text-muted-foreground" data-testid="text-neighborhood-nearest-note">
        En yakın hizmetler · Kuş uçuşu mesafe
        {unverified.length > 0 && <span className="block">Kayıtlarının eksiksizliği doğrulanmayan: {unverified.join(', ')}</span>}
      </p>
    </div>
  );
}

const lowerTr = (text: string) => text.toLocaleLowerCase('tr-TR');
const segment = (active: boolean) =>
  `min-h-9 rounded-lg px-3 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${active ? 'bg-primary text-white shadow-sm' : 'text-foreground hover:bg-card'}`;
const chip = (active: boolean) =>
  `inline-flex min-h-10 items-center gap-2 rounded-lg border px-3 text-left text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1 ${active ? 'border-primary bg-primary text-white' : 'border-border bg-card text-foreground hover:border-primary/60'}`;

function CategoryLetter({ category }: { category: NeighborhoodCategoryKey }) {
  const { color, letter } = CATEGORY_META[category];
  return <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full text-[11px] font-extrabold text-white ring-1 ring-white" style={{ background: color }} aria-hidden="true">{letter}</span>;
}

const isCategory = (value: string): value is NeighborhoodCategoryKey => value in CATEGORY_META;

function NearbyServices({ subjectName, data, access, scope, setScope, query }: {
  subjectName: SubjectName;
  data: LocationNeighborhoodResponse;
  access: NeighborhoodLocationAccess;
  scope: NearbyScope;
  setScope: (next: NearbyScope) => void;
  query: ReturnType<typeof useNearbyServices>;
}) {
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
    <div data-testid="section-neighborhood-nearby">
      <h3 className="flex items-center gap-2 font-display text-xl font-bold"><MapPin size={20} className="shrink-0 text-primary" aria-hidden="true" />Bu {subjectName === 'ilan' ? 'ilan' : 'proje'} çevresindeki hizmetler</h3>
      <p className="mt-1 text-sm leading-6 text-muted-foreground">
        Bu bölüm {subjectName === 'ilan' ? 'ilanın' : 'projenin'} haritada onaylanan noktasına göre hesaplanır; mahalle puanından bağımsızdır.
        {subjectName === 'proje' && ' Proje Olanakları sekmesindeki bilgiler ise proje sahibinin beyanıdır.'}
      </p>
      <NearestSummary access={access} />

      <div className="mt-4 grid gap-4 rounded-2xl border border-border bg-card p-4" role="group" aria-label="Yakın hizmet filtreleri">
        <fieldset className="min-w-0">
          <legend className="mb-1.5 text-xs font-semibold text-muted-foreground">{subjectName === 'ilan' ? 'İlanın' : 'Projenin'} çevresinde bakılacak uzaklık</legend>
          <div className="inline-flex max-w-full flex-wrap gap-1 rounded-xl border border-border bg-muted/50 p-1">
            {RADII.map((radiusM) => <button key={radiusM} type="button" aria-pressed={scope.radiusM === radiusM} onClick={() => change({ ...scope, radiusM })} className={segment(scope.radiusM === radiusM)} data-testid={`filter-neighborhood-radius-${radiusM}`}>{radiusLabel(radiusM)}</button>)}
          </div>
        </fieldset>
        <fieldset className="min-w-0">
          <legend className="mb-1.5 text-xs font-semibold text-muted-foreground">Haritada gösterilecek hizmetler</legend>
          <div className="flex flex-wrap gap-1.5">
            <button type="button" aria-pressed={scope.category === null} onClick={() => change({ ...scope, category: null })} className={chip(scope.category === null)} data-testid="filter-neighborhood-category-all">Tüm hizmetler</button>
            {CATEGORY_ORDER.map((key) => <button key={key} type="button" aria-pressed={scope.category === key} onClick={() => change({ ...scope, category: key })} className={chip(scope.category === key)} data-testid={`filter-neighborhood-category-${key}`}><CategoryLetter category={key} />{CATEGORY_META[key].short}</button>)}
          </div>
          <p className="mt-2 text-xs text-muted-foreground">Ulaşım akaryakıt istasyonlarını, eğitim ve sosyal yaşam ibadethaneleri de içerir.</p>
        </fieldset>
      </div>
      <p className="mt-2 text-sm text-muted-foreground" aria-live="polite" data-testid="text-neighborhood-scope">
        {switching || (query.isLoading && !result)
          ? 'Seçilen hizmetler yükleniyor…'
          : result
            ? `${subjectName === 'ilan' ? 'İlanın' : 'Projenin'} ${radiusLabel(shown.radiusM)} çevresindeki ${shown.category ? lowerTr(CATEGORY_META[shown.category].short) + ' hizmetleri' : 'seçili hizmetler'} gösteriliyor (${formatCount(result.total)} kayıt).${result.truncated ? ` Haritada ve listede en yakın ${formatCount(result.returned)} tanesi var.` : ''}`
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
        Kesikli daire seçilen {radiusLabel(shown.radiusM)} uzaklığı gösterir. Sayılı yeşil daireler yakın noktaları bir arada gösterir; yakınlaştırmak için seçin. Uzaklıklar kuş uçuşudur.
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
      <h4 className="flex items-center gap-2 font-semibold"><List size={17} className="shrink-0 text-primary" aria-hidden="true" />Çevredeki hizmetler</h4>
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
                    {isCategory(item.category) && <ServiceIcon size="sm" category={item.category} type={item.serviceType} />}
                    <span className="min-w-0 flex-1"><span className="block font-semibold [overflow-wrap:anywhere]">{knownName(item.name) ?? 'Adı kayıtlı değil'}</span><span className="block text-xs text-muted-foreground">{item.label}</span></span>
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
      <h4 className="flex items-center gap-2 font-semibold"><ChartColumn size={17} className="shrink-0 text-primary" aria-hidden="true" />Kategorilere göre hizmet sayısı</h4>
      <p className="mt-0.5 text-xs text-muted-foreground">{scopeLabel}, toplam {formatCount(total)}. Kayıt sayısıdır, kalite puanı değildir.</p>
      <ul className="mt-3 grid gap-3 text-sm">
        {rows.map(({ key, count }) => (
          <li key={key} className="flex items-center gap-3">
            <ServiceIcon size="sm" category={key} />
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline justify-between gap-3"><span>{labels.get(key) ?? CATEGORY_META[key].short}</span><span className="font-semibold" data-testid={`count-neighborhood-${key}`}>{formatCount(count)}</span></div>
              <span className="mt-1 block h-2 rounded-full bg-muted" aria-hidden="true"><span className="block h-full rounded-full bg-primary/70" style={{ width: `${(count / max) * 100}%` }} /></span>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
