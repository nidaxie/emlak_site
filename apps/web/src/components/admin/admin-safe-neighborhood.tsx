import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { GeoJSON, MapContainer, useMap } from 'react-leaflet';
import L from 'leaflet';
import type { FeatureCollection } from 'geojson';
import { Building2, Info, MapPin, ShieldCheck } from 'lucide-react';
import { CategoryScores } from '@/components/analysis/neighborhood-categories';
import { ACCESS_COLOR, ACCESS_ORDER, ACCESS_TONE, CATEGORY_META, CATEGORY_ORDER, NO_SCORE_COLOR, formatDistance, formatIndex, formatIndexExact, serviceName } from '@/components/analysis/neighborhood-presentation';
import { TONE_CLASSES, formatCount, formatDate, formatDateTime } from '@/components/analysis/earthquake-presentation';
import { SizeWatcher, Tiles, ViewportWatcher, type Viewport } from '@/components/location/leaflet-maps';
import { MAX_ZOOM, tilesConfigured } from '@/components/location/map-config';
import { neighborhoodKeys } from '@/hooks/use-neighborhood-analysis';
import { neighborhoodIntelligenceService as api } from '@/services/neighborhood-intelligence';
import type { NeighborhoodAccessClass, NeighborhoodAdminListQuery, NeighborhoodAdminSummary, NeighborhoodBoundariesResponse, NeighborhoodServiceLayer } from '@/types/api';
import { AdminDistrictDemographics } from './admin-district-demographics';
import { GroupedMarkers, LayerToggle, type AdminMarker } from './admin-map-parts';
import { FilterLabel, RecomputeSection, SingleRecompute, adminNeighborhoodKeys as keys, cardClass as card, controlClass as control, errorText, retry } from './admin-neighborhood-recompute';
import 'leaflet/dist/leaflet.css';

// Mahalle Endeksi yönetimi. Puanlar yalnız kayıtlı analizlerden gelir; puanı
// olmayan mahalle nötr renkte çizilir ve tabloda 0 değil "—" yazılır.

type Feature = NeighborhoodBoundariesResponse['features'][number];
type Filters = {
  districtId: string;
  q: string;
  status: NonNullable<NeighborhoodAdminListQuery['status']> | '';
  accessClass: NeighborhoodAccessClass | '';
  missingReason: NonNullable<NeighborhoodAdminListQuery['missingReason']> | '';
  minScore: string;
  maxScore: string;
};
const NO_FILTERS: Filters = { districtId: '', q: '', status: '', accessClass: '', missingReason: '', minScore: '', maxScore: '' };
type SortKey = NonNullable<NeighborhoodAdminListQuery['sort']>;
type Sort = { key: SortKey; order: 'asc' | 'desc' };
const PAGE_SIZE = 20;

const STATUS_OPTIONS: Array<[Filters['status'], string]> = [
  ['', 'Tüm durumlar'],
  ['COMPLETED', 'Tam endeks'],
  ['PARTIAL_DATA', 'Kısmi veri'],
  ['INSUFFICIENT_DATA', 'Yetersiz veri'],
  ['STALE', 'Güncellenmesi gereken'],
  ['DATA_UNAVAILABLE', 'Analiz yok'],
];
const REASON_OPTIONS: Array<[Filters['missingReason'], string]> = [
  ['', 'Tümü'],
  ['SERVICE_COVERAGE_NOT_VERIFIED', 'Market kapsamı doğrulanmadı'],
  ['SETTLEMENT_DATA_INSUFFICIENT', 'Yerleşim verisi yetersiz'],
];
// Kısmi veri düşük puan değildir: puan renklerinden ayrı, kesikli sınırla çizilir.
const PARTIAL_COLOR = '#c3cbd6';
const isPartial = (status: string) => status === 'PARTIAL_DATA' || status === 'INSUFFICIENT_DATA';
const SERVICE_LAYERS: Array<{ key: NeighborhoodServiceLayer; label: string; color: string; letter: string }> = [
  { key: 'health', label: 'Sağlık', color: CATEGORY_META.HEALTH_EMERGENCY.color, letter: 'S' },
  { key: 'transport', label: 'Toplu taşıma', color: CATEGORY_META.TRANSPORT.color, letter: 'U' },
  { key: 'education', label: 'Eğitim', color: CATEGORY_META.EDUCATION_SOCIAL.color, letter: 'E' },
  { key: 'green', label: 'Yeşil alanlar', color: CATEGORY_META.GREEN_ENVIRONMENT.color, letter: 'Y' },
  { key: 'daily', label: 'Günlük ihtiyaçlar', color: CATEGORY_META.DAILY_NEEDS.color, letter: 'G' },
  { key: 'fuel', label: 'Akaryakıt', color: '#4a5560', letter: 'A' },
  { key: 'worship', label: 'İbadethaneler', color: '#0b7285', letter: 'İ' },
];
const MISSING_LABEL: Record<string, string> = { DEMOGRAPHICS: 'Demografik yapı (mahalle düzeyi)' };

export function AdminSafeNeighborhood() {
  const qc = useQueryClient();
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<Sort>({ key: 'district', order: 'asc' });
  const [page, setPage] = useState(1);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const detailRef = useRef<HTMLElement | null>(null);
  const [layers, setLayers] = useState<NeighborhoodServiceLayer[]>([]);
  const [viewport, setViewport] = useState<Viewport | null>(null);

  const update = (patch: Partial<Filters>) => {
    setFilters((current) => ({ ...current, ...patch }));
    setPage(1);
  };
  useEffect(() => {
    const q = search.trim();
    if (q === filters.q) return;
    const timer = window.setTimeout(() => {
      setFilters((current) => ({ ...current, q }));
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [search, filters.q]);

  const minScore = filters.minScore === '' ? undefined : Number(filters.minScore);
  const maxScore = filters.maxScore === '' ? undefined : Number(filters.maxScore);
  const scoreInvalid =
    [minScore, maxScore].some((v) => v !== undefined && !(v >= 0 && v <= 100)) ||
    (minScore !== undefined && maxScore !== undefined && minScore > maxScore);
  const listQuery: NeighborhoodAdminListQuery = {
    districtId: filters.districtId || undefined,
    q: filters.q || undefined,
    status: filters.status || undefined,
    accessClass: filters.accessClass || undefined,
    missingReason: filters.missingReason || undefined,
    minScore,
    maxScore,
    sort: sort.key,
    order: sort.order,
    page,
    limit: PAGE_SIZE,
  };
  const summary = useQuery({ queryKey: keys.summary, queryFn: api.adminSummary, retry });
  const boundaries = useQuery({ queryKey: keys.boundaries, queryFn: api.getBoundaries, staleTime: 30 * 60_000, retry });
  const list = useQuery({ queryKey: keys.list(listQuery), queryFn: () => api.adminList(listQuery), enabled: !scoreInvalid, placeholderData: keepPreviousData, retry });

  // Hizmet noktaları yalnız seçilen katmanlar ve görünür alan için yüklenir.
  const box = viewport && { minLat: viewport.minLat, maxLat: viewport.maxLat, minLng: viewport.minLng, maxLng: viewport.maxLng };
  const points = useQuery({
    queryKey: [...keys.all, 'service-points', box, layers],
    queryFn: () => api.adminServicePoints(box!, layers),
    enabled: !!box && layers.length > 0,
    placeholderData: keepPreviousData,
    staleTime: 10 * 60_000,
    retry,
  });
  const markers = useMemo<AdminMarker[]>(() => (layers.length === 0 ? [] : points.data?.items ?? []).flatMap((p) => {
    const layer = SERVICE_LAYERS.find((l) => l.key === p.layer);
    return layer && layers.includes(p.layer)
      ? [{ id: p.id, lat: p.latitude, lng: p.longitude, title: serviceName(p.name, p.typeLabel), lines: [`Tür: ${p.typeLabel}`, `Kaynak: ${p.source}`], color: layer.color, letter: layer.letter }]
      : [];
  }), [points.data, layers]);

  const data = summary.data;
  // Harita, tabloyla aynı süzgecin tam kümesini gösterir (sayfadan bağımsız).
  const matchingKey = list.data?.matchingIds.join() ?? '';
  const features = useMemo(() => {
    const ids = new Set(matchingKey.split(','));
    return (boundaries.data?.features ?? []).filter((feature) => ids.has(feature.properties.id));
  }, [boundaries.data, matchingKey]);
  const select = useCallback((id: string) => setSelectedId(id), []);
  const selectFromTable = (id: string) => {
    setSelectedId(id);
    window.requestAnimationFrame(() => detailRef.current?.focus());
  };
  const changeSort = (next: Sort) => {
    setSort(next);
    setPage(1);
  };
  const refresh = useCallback(() => {
    void qc.invalidateQueries({ queryKey: keys.all });
    void qc.invalidateQueries({ queryKey: neighborhoodKeys.all });
  }, [qc]);

  const counts = data?.neighborhoods;
  const pages = list.data ? Math.max(1, Math.ceil(list.data.total / list.data.limit)) : 1;
  const stats = [
    { label: 'Toplam mahalle', value: counts?.total, detail: data ? `${data.districts.length} ilçe · ${formatCount(data.neighborhoods.withBoundary)} mahallenin sınırı kayıtlı` : '' },
    { label: 'Tam analiz', value: counts?.fullIndex, detail: data?.index.mean == null ? '' : `Ortalama ${formatIndex(data.index.mean)} · en düşük ${formatIndex(data.index.min ?? 0)} · en yüksek ${formatIndex(data.index.max ?? 0)}` },
    { label: 'Kısmi veri', value: counts && counts.partialData + counts.insufficientData, detail: 'Genel puan verilmez; düşük puan değildir' },
    { label: 'Eksik veya başarısız', value: counts?.notAnalysed, detail: 'Kayıtlı analizi bulunmayan mahalleler' },
    { label: 'Güncellenmesi gereken', value: counts?.stale, detail: data ? `Son hesaplama ${formatDateTime(data.lastCalculatedAt)}` : '' },
  ];

  return (
    <div className="space-y-6 pb-10 [&>*]:min-w-0" data-testid="admin-safe-neighborhood">
      <div>
        <div className="mb-2 flex items-center gap-2 text-sm font-medium text-emerald-700"><ShieldCheck className="h-4 w-4" aria-hidden="true" /> YUVA · MAHALLE YAŞAM ANALİZİ</div>
        <h1 className="text-3xl font-bold tracking-tight">Mahalle Endeksi</h1>
        <p className="mt-2 max-w-3xl text-sm text-muted-foreground">
          Pilot mahallelerin temel hizmetlere konumsal erişimi, veri kapsamı ve kayıtlı analizleri. Endeks suç, bina veya yaşam güvenliği ölçümü değildir; deprem skorunu içermez.
        </p>
        {data && <p className="mt-2 text-xs text-muted-foreground" data-testid="text-nbh-versions">Yöntem {data.metadata.algorithmVersion} · Veri {data.metadata.dataVersion}</p>}
      </div>

      {!!summary.error && <p role="alert" className="rounded-xl border border-destructive/40 p-4 text-sm text-destructive">{errorText(summary.error)}</p>}
      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-5" aria-label="Analiz özeti">
        {stats.map((item, index) => (
          <div key={item.label} className={`${card} p-4`} data-testid={`stat-nbh-${index}`}>
            <p className="text-sm text-muted-foreground">{item.label}</p>
            <p className="mt-2 text-2xl font-bold tabular-nums">{item.value === undefined ? '—' : formatCount(item.value)}</p>
            <p className="mt-1 text-xs text-muted-foreground">{item.detail}</p>
          </div>
        ))}
      </section>

      <section className={`${card} p-4`} aria-label="Mahalle filtreleri">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6">
          <FilterLabel text="İlçe">
            <select value={filters.districtId} onChange={(e) => update({ districtId: e.target.value })} className={control} data-testid="safe-neighborhood-district">
              <option value="">Tüm pilot ilçeler</option>
              {data?.districts.map((d) => <option key={d.districtId} value={d.districtId}>{d.districtName}</option>)}
            </select>
          </FilterLabel>
          <FilterLabel text="Mahalle ara">
            <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Mahalle adı" className={control} data-testid="safe-neighborhood-search" />
          </FilterLabel>
          <FilterLabel text="Analiz durumu">
            <select value={filters.status} onChange={(e) => update({ status: e.target.value as Filters['status'] })} className={control} data-testid="safe-neighborhood-status">
              {STATUS_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </FilterLabel>
          <FilterLabel text="Erişim sınıfı">
            <select value={filters.accessClass} onChange={(e) => update({ accessClass: e.target.value as Filters['accessClass'] })} className={control} data-testid="safe-neighborhood-class">
              <option value="">Tüm sınıflar</option>
              {data?.classes.map((c) => <option key={c.code} value={c.code}>{c.label}</option>)}
            </select>
          </FilterLabel>
          <FilterLabel text="Eksik veri nedeni">
            <select value={filters.missingReason} onChange={(e) => update({ missingReason: e.target.value as Filters['missingReason'] })} className={control} data-testid="safe-neighborhood-reason">
              {REASON_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </FilterLabel>
          <fieldset className="min-w-0 text-xs font-semibold text-muted-foreground">
            <legend>Puan aralığı</legend>
            <div className="flex gap-2">
              <input type="number" min={0} max={100} value={filters.minScore} onChange={(e) => update({ minScore: e.target.value })} placeholder="En az" aria-label="En az puan" aria-invalid={scoreInvalid} className={control} data-testid="safe-neighborhood-min" />
              <input type="number" min={0} max={100} value={filters.maxScore} onChange={(e) => update({ maxScore: e.target.value })} placeholder="En çok" aria-label="En çok puan" aria-invalid={scoreInvalid} className={control} data-testid="safe-neighborhood-max" />
            </div>
          </fieldset>
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm">
          <p aria-live="polite" className="text-muted-foreground" data-testid="text-nbh-match-count">
            {scoreInvalid ? 'Puanlar 0–100 arasında olmalı; en az değer en çok değerden büyük olamaz.' : list.data ? `${formatCount(list.data.total)} mahalle gösteriliyor` : list.error ? '' : 'Yükleniyor…'}
          </p>
          {(search || Object.values(filters).some(Boolean)) && (
            <button type="button" onClick={() => { setSearch(''); update(NO_FILTERS); }} className="min-h-10 rounded-lg border px-3 font-semibold" data-testid="safe-neighborhood-clear">Filtreleri temizle</button>
          )}
        </div>
      </section>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.5fr)_minmax(340px,1fr)] [&>*]:min-w-0">
        <section className={`${card} self-start overflow-hidden`} aria-labelledby="nbh-map-title">
          <div className="border-b p-4">
            <h2 id="nbh-map-title" className="font-semibold">Mahalle haritası</h2>
            <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground" data-testid="safe-neighborhood-legend">
              {ACCESS_ORDER.map((code) => {
                const info = data?.classes.find((c) => c.code === code);
                return info && <LegendItem key={code} color={ACCESS_COLOR[code]} text={`${info.label} (${info.min}+): ${formatCount(info.count)}`} />;
              })}
              {counts && <LegendItem color={PARTIAL_COLOR} dashed text={`Kısmi veri, genel puan yok: ${formatCount(counts.partialData + counts.insufficientData)}`} />}
              {counts && counts.stale + counts.notAnalysed > 0 && <LegendItem color={NO_SCORE_COLOR} text={`Güncel analiz yok: ${formatCount(counts.stale + counts.notAnalysed)}`} />}
            </div>
            <p className="mt-1 text-xs text-muted-foreground">Renkler hizmetlere erişim düzeyini gösterir; güvenli veya tehlikeli mahalle ayrımı değildir.</p>
            <fieldset className="mt-3 flex flex-wrap gap-2">
              <legend className="mb-2 text-xs font-semibold text-muted-foreground">Hizmet noktalarını göster</legend>
              {SERVICE_LAYERS.map((l) => <LayerToggle key={l.key} label={l.label} color={l.color} checked={layers.includes(l.key)} onChange={(on) => setLayers((c) => (on ? [...c, l.key] : c.filter((k) => k !== l.key)))} testId={`toggle-nbh-${l.key}`} />)}
            </fieldset>
            {layers.length > 0 && (
              <p className="mt-2 text-xs text-muted-foreground" role="status" data-testid="text-nbh-points">
                {points.error ? <span className="text-destructive">{errorText(points.error)}</span> : !points.data ? 'Hizmet noktaları yükleniyor…'
                  : points.data.limited ? `Bu görünümde ${formatCount(points.data.total)} hizmet noktası var; ${formatCount(points.data.items.length)} tanesi gösteriliyor. Tamamı için yakınlaştırın.`
                    : `Bu görünümde ${formatCount(points.data.total)} hizmet noktası var. Sayılı daireler yakın noktaları toplar.`}
              </p>
            )}
          </div>
          <div className="relative z-0 h-[360px] w-full sm:h-[520px]" data-testid="safe-neighborhood-map" data-feature-count={features.length} data-point-count={markers.length}>
            <NeighborhoodMap features={features} mapKey={`${boundaries.dataUpdatedAt}:${matchingKey}`} selectedId={selectedId} onSelect={select} onViewport={setViewport} markers={markers} />
          </div>
          <p className="flex items-start gap-2 border-t bg-muted/30 p-3 text-xs text-muted-foreground" data-testid="safe-neighborhood-map-note">
            <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              {boundaries.isLoading ? 'Mahalle sınırları yükleniyor…' : boundaries.error ? errorText(boundaries.error) : `${formatCount(features.length)} mahalle sınırı çiziliyor. Klavyeyle seçim için tabloyu kullanın.`}
              {!tilesConfigured && ' Harita altlığı yapılandırılmadığı için yalnız sınırlar çiziliyor.'}
              {data && ` ${data.metadata.attributions.join(' · ')}`}
            </span>
          </p>
        </section>
        <section ref={detailRef} tabIndex={-1} className={`${card} scroll-mt-24 self-start p-5 outline-none focus-visible:ring-2 focus-visible:ring-primary`} aria-label="Seçili mahalle" data-testid="safe-neighborhood-detail">
          {selectedId ? <NeighborhoodDetail id={selectedId} /> : (
            <div className="py-8 text-center text-sm text-muted-foreground"><MapPin className="mx-auto mb-2 h-6 w-6" aria-hidden="true" />Ayrıntı için haritadan veya tablodan bir mahalle seçin.</div>
          )}
        </section>
      </div>

      <section className={`${card} p-5`} aria-labelledby="nbh-list-title">
        <h2 id="nbh-list-title" className="font-semibold">Mahalleler</h2>
        {!!list.error && <p role="alert" className="mt-3 text-sm text-destructive">{errorText(list.error)}</p>}
        <div className={`relative mt-3 overflow-x-auto ${list.isPlaceholderData ? 'opacity-60' : ''}`} tabIndex={0} role="region" aria-label="Mahalle tablosu">
          <table className="data-table" data-testid="table-nbh">
            <thead>
              <tr>
                <SortHeader label="Mahalle" field="name" sort={sort} onSort={changeSort} />
                <SortHeader label="İlçe" field="district" sort={sort} onSort={changeSort} />
                <SortHeader label="Puan ve sınıf" field="score" sort={sort} onSort={changeSort} />
                <th scope="col">Durum</th>
                <th scope="col">Eksik veri nedeni</th>
                <SortHeader label="Son hesaplama" field="calculatedAt" sort={sort} onSort={changeSort} />
              </tr>
            </thead>
            <tbody>
              {list.isLoading && <tr><td colSpan={6}><div className="skeleton h-10" /></td></tr>}
              {list.data?.items.length === 0 && <tr><td colSpan={6} className="text-center text-muted-foreground">Bu filtrede mahalle yok.</td></tr>}
              {list.data?.items.map((item) => (
                <tr key={item.id} className={item.id === selectedId ? 'bg-secondary/60' : ''}>
                  <td>
                    <button type="button" onClick={() => selectFromTable(item.id)} aria-pressed={item.id === selectedId} className="min-h-8 font-semibold text-primary underline-offset-2 hover:underline" data-testid={`button-nbh-${item.id}`}>{item.name}</button>
                  </td>
                  <td>{item.districtName}</td>
                  <td>
                    {item.score === null || !item.classification
                      ? <span className="text-muted-foreground"><span aria-hidden="true">—</span><span className="sr-only">Genel puan yok</span></span>
                      : <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${TONE_CLASSES[ACCESS_TONE[item.classification.code]].badge}`}>{formatIndex(item.score)} · {item.classification.label}</span>}
                  </td>
                  <td>{item.statusLabel}</td>
                  <td className="max-w-[22rem] !whitespace-normal text-xs text-muted-foreground">{item.missingReasons.map((r) => REASON_OPTIONS.find(([code]) => code === r.code)?.[1] ?? r.label).join(' · ') || '—'}</td>
                  <td>{formatDateTime(item.calculatedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {list.data && pages > 1 && (
          <div className="mt-3 flex items-center justify-end gap-2 text-sm">
            <button type="button" className="page-btn" disabled={page <= 1} onClick={() => setPage(page - 1)} aria-label="Önceki sayfa">‹</button>
            <span data-testid="text-nbh-page">{page} / {pages}</span>
            <button type="button" className="page-btn" disabled={page >= pages} onClick={() => setPage(page + 1)} aria-label="Sonraki sayfa">›</button>
          </div>
        )}
      </section>

      {data && <CoverageSection data={data} />}
      <AdminDistrictDemographics />
      <RecomputeSection onFinished={refresh} />
    </div>
  );
}

function LegendItem({ color, text, dashed }: { color: string; text: string; dashed?: boolean }) {
  return <span className="flex items-center gap-1"><i className={`h-3 w-3 ${dashed ? 'rounded-sm border border-dashed border-[#4b5d56]' : 'rounded-full'}`} style={{ backgroundColor: color }} aria-hidden="true" /> {text}</span>;
}

function SortHeader({ label, field, sort, onSort }: { label: string; field: SortKey; sort: Sort; onSort: (next: Sort) => void }) {
  const active = sort.key === field;
  const next = active ? (sort.order === 'asc' ? 'desc' : 'asc') : field === 'score' ? 'desc' : 'asc';
  return (
    <th scope="col" aria-sort={active ? (sort.order === 'asc' ? 'ascending' : 'descending') : 'none'}>
      <button type="button" className="uppercase hover:text-foreground" style={{ letterSpacing: 'inherit' }} onClick={() => onSort({ key: field, order: next })} data-testid={`sort-nbh-${field}`}>
        {label}<span aria-hidden="true">{active ? (sort.order === 'asc' ? ' ↑' : ' ↓') : ' ↕'}</span>
      </button>
    </th>
  );
}

// Süzülen mahalleler değişince harita onlara sığar; seçim görünümü korur.
function FitToFeatures({ features }: { features: Feature[] }) {
  const map = useMap();
  useEffect(() => {
    if (features.length === 0) return;
    const bounds = L.geoJSON({ type: 'FeatureCollection', features } as FeatureCollection).getBounds();
    if (bounds.isValid()) map.fitBounds(bounds, { padding: [16, 16] });
  }, [map, features]);
  return null;
}

function NeighborhoodMap({ features, mapKey, selectedId, onSelect, onViewport, markers }: { features: Feature[]; mapKey: string; selectedId: string | null; onSelect: (id: string) => void; onViewport: (viewport: Viewport) => void; markers: AdminMarker[] }) {
  const layerRef = useRef<L.GeoJSON | null>(null);
  // Seçimde katman yeniden kurulmaz, yalnız biçimi değişir (balon açık kalır).
  const featureStyle = useCallback((feature?: unknown) => {
    const props = (feature as Feature | undefined)?.properties;
    const isSelected = props?.id === selectedId;
    const color = props?.accessClass && props.overallScore !== null ? ACCESS_COLOR[props.accessClass] : NO_SCORE_COLOR;
    const partial = !!props && props.overallScore === null && isPartial(props.status);
    return { color: isSelected ? '#142b35' : '#4b5d56', weight: isSelected ? 3 : 1, dashArray: partial ? '4 4' : undefined, fillColor: partial ? PARTIAL_COLOR : color, fillOpacity: isSelected ? 0.75 : partial ? 0.45 : 0.6 };
  }, [selectedId]);
  useEffect(() => {
    layerRef.current?.setStyle(featureStyle);
  }, [featureStyle]);
  return (
    <MapContainer center={[37.87, 32.49]} zoom={11} maxZoom={MAX_ZOOM} className="h-full w-full" aria-label="Pilot mahallelerin erişim sınıfı haritası">
      {tilesConfigured && <Tiles variant="analysis" />}
      <SizeWatcher />
      <ViewportWatcher onChange={onViewport} />
      <GroupedMarkers markers={markers} />
      {features.length > 0 && (
        <GeoJSON
          ref={layerRef}
          key={mapKey}
          data={{ type: 'FeatureCollection', features } as FeatureCollection}
          style={featureStyle}
          onEachFeature={(feature, layer) => {
            const props = (feature as unknown as Feature).properties;
            // Adlar dış veriden gelir: HTML değil, metin olarak yazılır.
            const popup = document.createElement('div');
            const title = document.createElement('strong');
            title.textContent = props.neighborhoodName;
            const meta = document.createElement('div');
            meta.textContent = `${props.districtName} · ${props.overallScore === null ? (isPartial(props.status) ? 'kısmi veri, genel puan yok' : 'güncel analiz yok') : `${formatIndex(props.overallScore)} / 100`}`;
            popup.append(title, meta);
            layer.bindPopup(popup);
            layer.on({ click: () => onSelect(props.id) });
          }}
        />
      )}
      <FitToFeatures features={features} />
    </MapContainer>
  );
}

function NeighborhoodDetail({ id }: { id: string }) {
  const query = useQuery({ queryKey: keys.detail(id), queryFn: () => api.adminDetail(id), retry });
  if (query.isLoading) return <div className="skeleton h-72" aria-busy="true" aria-label="Mahalle ayrıntısı yükleniyor" />;
  if (!query.data) return <p role="alert" className="text-sm text-destructive">{errorText(query.error)}</p>;
  const { neighborhood, neighborhoodAnalysis: a, sampling, locationAnalyses, areaKm2, settlementKm2 } = query.data;
  const km2 = (value: number | null) => (value === null ? '—' : `${formatIndexExact(value)} km²`);
  return (
    <div>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="break-words text-xl font-bold" data-testid="text-nbh-detail-name">{neighborhood.name}</h2>
          <p className="text-sm text-muted-foreground">{neighborhood.district.name}, {neighborhood.city.name}</p>
        </div>
        <div className="shrink-0 text-right">
          <p className="text-2xl font-bold tabular-nums" data-testid="text-nbh-detail-score">{a.score === null ? '—' : formatIndexExact(a.score)}{a.score !== null && <span className="text-sm text-muted-foreground"> / 100</span>}</p>
          <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-bold ${TONE_CLASSES[a.classification ? ACCESS_TONE[a.classification.code] : 'neutral'].badge}`} data-testid="text-nbh-detail-status">{a.classification?.label ?? a.statusLabel}</span>
        </div>
      </div>
      {!a.fresh && a.calculatedAt && <p className="mt-3 rounded-lg bg-[#fbf1d3] p-3 text-xs text-[#6b4e00]">Bu kayıt güncel değil. Değerler önceki veri sürümüne ait ve kamuya gösterilmiyor.</p>}
      {a.dataCoverage && a.dataCoverage.missingReasons.length > 0 && (
        <ul className="mt-3 grid list-disc gap-1 rounded-lg bg-muted/60 p-3 pl-7 text-xs text-muted-foreground" data-testid="list-nbh-detail-reasons">{a.dataCoverage.missingReasons.map((r) => <li key={r.code}>{r.label}</li>)}</ul>
      )}
      <div className="mt-3 border-t pt-1"><CategoryScores categories={a.categories} /></div>
      <dl className="mt-1 grid gap-2 border-t pt-3 text-xs">
        <DetailRow label="Kullanılan hizmet türü" value={a.dataCoverage ? `${a.dataCoverage.usedServiceTypes} / ${a.dataCoverage.totalServiceTypes}` : '—'} />
        <DetailRow label="Örnekleme" value={sampling ? `${sampling.basis === 'SETTLEMENT' ? 'Yerleşim alanı' : 'Mahalle alanı (yedek)'} · ${formatCount(sampling.pointCount)} nokta · ${formatDistance(sampling.usedStepM)} aralık` : '—'} />
        <DetailRow label="Yerleşim alanı" value={km2(settlementKm2)} />
        <DetailRow label="Mahalle alanı" value={km2(areaKm2)} />
        <DetailRow label="Sınır kaynağı" value={neighborhood.boundary.available ? [neighborhood.boundary.source, neighborhood.boundary.license].filter(Boolean).join(' · ') : 'Sınır yok'} />
        <DetailRow label="Bu mahalledeki analizler" value={`${formatCount(locationAnalyses.properties)} ilan · ${formatCount(locationAnalyses.projects)} proje`} />
        <DetailRow label="Yöntem sürümü" value={a.algorithmVersion ?? '—'} />
        <DetailRow label="Veri sürümü" value={a.dataVersion ?? '—'} />
        <DetailRow label="Son hesaplama" value={formatDateTime(a.calculatedAt)} />
        <DetailRow label="K-Means grubu (deneysel)" value={a.profile ? `${a.profile.label} · silhouette ${formatIndexExact(a.profile.silhouette)}` : 'Yok (yalnız tam endekste)'} />
      </dl>
      <p className="mt-2 text-xs text-muted-foreground">K-Means grubu puanı etkilemez; kalite veya güvenlik sınıfı değildir.</p>
      <SingleRecompute key={id} id={id} />
    </div>
  );
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return <div className="flex justify-between gap-3"><dt className="text-muted-foreground">{label}</dt><dd className="text-right font-medium [overflow-wrap:anywhere]">{value}</dd></div>;
}

function CoverageSection({ data }: { data: NeighborhoodAdminSummary }) {
  const n = data.neighborhoods;
  const sum = (current: boolean) => data.locationAnalyses.counts.filter((c) => c.current === current).reduce((total, c) => total + c.count, 0);
  const cell = (value: number | null) => (value === null ? '—' : formatIndex(value));
  return (
    <section className={`${card} p-5`} aria-labelledby="nbh-coverage-title" data-testid="safe-neighborhood-coverage">
      <div className="flex items-center gap-2"><Building2 className="h-5 w-5 text-emerald-700" aria-hidden="true" /><h2 id="nbh-coverage-title" className="font-semibold">Veri kapsamı</h2></div>
      <p className="mt-2 text-sm leading-6 text-muted-foreground" data-testid="text-nbh-coverage">
        {formatCount(n.total)} mahallenin {formatCount(n.fullIndex)} tanesinde bütün hizmet türleri doğrulandı ve genel puan var. {formatCount(n.partialData)} mahallede veri kısmi olduğu için genel puan verilmedi. Bir mahallede birden çok neden bulunabilir.
      </p>
      <div className="mt-4 grid gap-6 lg:grid-cols-2 [&>*]:min-w-0">
        <div>
          <h3 className="text-sm font-semibold">İlçelere göre tam ve kısmi veri</h3>
          <ul className="mt-2 grid gap-3 text-sm" data-testid="list-nbh-districts">
            {data.districts.map((d) => (
              <li key={d.districtId}>
                <div className="flex flex-wrap justify-between gap-x-3"><span className="font-medium">{d.districtName}</span><span className="text-xs text-muted-foreground">{formatCount(d.fullIndex)} tam · {formatCount(d.partialData + d.insufficientData)} kısmi · {formatCount(d.total)} toplam</span></div>
                <span className="mt-1 flex h-2 gap-0.5 overflow-hidden rounded-full" aria-hidden="true"><span className="bg-primary" style={{ width: `${(d.fullIndex / Math.max(1, d.total)) * 100}%` }} /><span className="flex-1" style={{ background: NO_SCORE_COLOR }} /></span>
              </li>
            ))}
          </ul>
          <h3 className="mt-5 text-sm font-semibold">Eksik veriler</h3>
          <ul className="mt-2 grid gap-2 text-sm" data-testid="list-nbh-reasons">
            {data.missingReasons.map((r) => <li key={r.code} className="flex justify-between gap-3"><span className="text-muted-foreground">{r.label}</span><span className="shrink-0 font-semibold">{formatCount(r.count)} mahalle</span></li>)}
            {data.missingSources.filter((s) => s.category !== 'ENVIRONMENTAL_RISKS').map((s) => <li key={s.category} className="flex justify-between gap-3" data-testid={`missing-source-${s.category}`}><span className="text-muted-foreground"><b className="text-foreground">{MISSING_LABEL[s.category] ?? s.category}:</b> {s.reason}</span><span className="shrink-0 font-semibold">Veri yok</span></li>)}
          </ul>
        </div>
        <div>
          <h3 className="text-sm font-semibold">Kategori puanları (yalnız tam endeksli mahalleler)</h3>
          <div className="mt-2 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead><tr className="text-xs text-muted-foreground"><th scope="col" className="py-1 pr-2 font-semibold">Kategori</th><th scope="col" className="py-1 pr-2 font-semibold">En düşük</th><th scope="col" className="py-1 pr-2 font-semibold">Ortalama</th><th scope="col" className="py-1 font-semibold">En yüksek</th></tr></thead>
              <tbody>
                {CATEGORY_ORDER.map((key) => {
                  const c = data.categories.find((item) => item.key === key);
                  return c && <tr key={key} className="border-t"><th scope="row" className="py-1.5 pr-2 font-medium">{c.label}</th><td className="py-1.5 pr-2">{cell(c.fullIndexOnly.min)}</td><td className="py-1.5 pr-2 font-semibold">{cell(c.fullIndexOnly.mean)}</td><td className="py-1.5">{cell(c.fullIndexOnly.max)}</td></tr>;
                })}
              </tbody>
            </table>
          </div>
          <h3 className="mt-5 text-sm font-semibold">K-Means grupları (deneysel)</h3>
          <ul className="mt-2 grid gap-1 text-sm" data-testid="list-nbh-profiles">
            {data.profiles.map((p) => <li key={`${p.modelVersion}-${p.clusterId}`} className="flex justify-between gap-3"><span className="text-muted-foreground">{p.label ?? `Grup ${p.clusterId}`}</span><span className="shrink-0 font-semibold">{formatCount(p.count)} mahalle</span></li>)}
          </ul>
          {data.profiles.length === 0 && <p className="mt-1 text-sm text-muted-foreground">Kayıtlı grup yok. Yeniden hesaplama yeni model eğitmez.</p>}
          {data.profiles[0] && <p className="mt-1 text-xs text-muted-foreground">{data.profiles[0].modelVersion}{data.profiles[0].modelSilhouette === null ? '' : ` · ortalama silhouette ${formatIndexExact(data.profiles[0].modelSilhouette)}`}. Puanı etkilemez ve kamuya açık sayfalarda gösterilmez.</p>}
          <h3 className="mt-5 text-sm font-semibold">İlan ve proje analizleri</h3>
          <p className="mt-1 text-sm text-muted-foreground" data-testid="text-nbh-locations">{formatCount(sum(true))} güncel, {formatCount(sum(false))} güncellenmesi gereken kayıt.</p>
        </div>
      </div>
      <details className="mt-4 border-t pt-3 text-xs text-muted-foreground">
        <summary className="cursor-pointer font-semibold text-primary">Veri kaynakları ve lisanslar</summary>
        <ul className="mt-2 grid list-disc gap-1 pl-5">{data.metadata.sources.map((s) => <li key={s.key}>{s.name} · {s.provider} · {s.license ?? 'lisans bilgisi yok'} · {formatDate(s.retrievedAt)}</li>)}</ul>
      </details>
    </section>
  );
}
