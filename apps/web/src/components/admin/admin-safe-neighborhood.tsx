import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { GeoJSON, MapContainer, TileLayer, useMap } from 'react-leaflet';
import L from 'leaflet';
import type { FeatureCollection } from 'geojson';
import {
  Activity, AlertTriangle, Building2, GraduationCap, HeartPulse, Info,
  Layers3, Leaf, MapPin, ShieldCheck, ShoppingBasket, TrainFront, Users,
} from 'lucide-react';
import { MAX_ZOOM, TILE_ATTRIBUTION, tileUrl, tilesConfigured } from '@/components/location/map-config';
import {
  neighborhoodIntelligenceService,
  type NeighborhoodBoundaryFeature,
  type PilotNeighborhood,
} from '@/services/neighborhood-intelligence';
import 'leaflet/dist/leaflet.css';

// Recovered Güvenli Muhit panel (ed91fef, 2026-12-15). The old demo scores are
// intentionally not shown: scores come only from stored neighborhood_analyses
// rows, and a neighborhood without one is drawn in the neutral colour.

const PILOT_DISTRICTS = ['Karatay', 'Meram', 'Selçuklu'] as const;
type DistrictFilter = 'all' | (typeof PILOT_DISTRICTS)[number];

// Seven analysis categories of the original panel. Calculation is FAZ 6 work.
const CATEGORIES = [
  { name: 'Sağlık ve acil hizmetler', icon: HeartPulse, color: '#16a36a' },
  { name: 'Ulaşım ve erişilebilirlik', icon: TrainFront, color: '#4786c7' },
  { name: 'Eğitim ve sosyal altyapı', icon: GraduationCap, color: '#9270c8' },
  { name: 'Yeşil alanlar ve çevre', icon: Leaf, color: '#65a66b' },
  { name: 'Günlük ihtiyaçlara erişim', icon: ShoppingBasket, color: '#d49a45' },
  { name: 'Demografik yapı', icon: Users, color: '#6489a8' },
  { name: 'Çevresel riskler', icon: Activity, color: '#c47c64' },
] as const;

// Colour contract of the original panel; NEUTRAL = no real score.
const SCORE_BANDS = [
  { min: 80, color: '#26966a', label: 'Yüksek', range: '80–100' },
  { min: 60, color: '#d5a33d', label: 'Orta', range: '60–79' },
  { min: 0, color: '#d45f57', label: 'Düşük', range: '0–59' },
] as const;
const NEUTRAL = { color: '#9aa5a0', label: 'Puan yok' } as const;

function validScore(value: number | null | undefined): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 100;
}

function scoreBand(value: number | null | undefined) {
  if (!validScore(value)) return NEUTRAL;
  return SCORE_BANDS.find((band) => value >= band.min) ?? NEUTRAL;
}

function formatDate(value: string | null | undefined) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString('tr-TR');
}

// Refits when the filtered feature list changes (district filter or new data);
// selecting a neighborhood keeps the current view.
function FitToFeatures({ features }: { features: NeighborhoodBoundaryFeature[] }) {
  const map = useMap();
  useEffect(() => {
    if (features.length === 0) return;
    const bounds = L.geoJSON({ type: 'FeatureCollection', features } as FeatureCollection).getBounds();
    if (bounds.isValid()) map.fitBounds(bounds, { padding: [16, 16] });
  }, [map, features]);
  return null;
}

export function AdminSafeNeighborhood() {
  const [district, setDistrict] = useState<DistrictFilter>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const query = useQuery({
    queryKey: ['neighborhood-intelligence', 'boundaries'],
    queryFn: neighborhoodIntelligenceService.getBoundaries,
    staleTime: 1000 * 60 * 30,
    retry: 1,
  });
  const data = query.data;

  const neighborhoods = useMemo(
    () => (data?.neighborhoods ?? []).filter((item) => district === 'all' || item.districtName === district),
    [data, district],
  );
  const features = useMemo(
    () => (data?.features ?? []).filter((item) => district === 'all' || item.properties.districtName === district),
    [data, district],
  );
  const selected: PilotNeighborhood | undefined = data?.neighborhoods.find((item) => item.id === selectedId);
  const selectedFeature = data?.features.find((item) => item.properties.id === selectedId);

  // Clear a selection that the district filter hides.
  useEffect(() => {
    if (selected && district !== 'all' && selected.districtName !== district) setSelectedId(null);
  }, [district, selected]);

  // Restyle in place on selection: remounting the layer would close the popup
  // of the polygon that was just clicked.
  const layerRef = useRef<L.GeoJSON | null>(null);
  const featureStyle = useCallback((feature?: unknown) => {
    const props = (feature as NeighborhoodBoundaryFeature | undefined)?.properties;
    const isSelected = props?.id === selectedId;
    return {
      color: isSelected ? '#142b35' : '#4b5d56',
      weight: isSelected ? 3 : 1,
      fillColor: scoreBand(props?.overallScore).color,
      fillOpacity: isSelected ? 0.55 : 0.3,
    };
  }, [selectedId]);
  useEffect(() => {
    layerRef.current?.setStyle(featureStyle);
  }, [featureStyle]);

  const coverage = data?.coverage;
  const analysedCount = coverage?.analysedCount ?? 0;
  const score = selected?.analysis?.overallScore;
  const band = scoreBand(score);

  return (
    <div className="space-y-6 pb-10">
      <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
        <div>
          <div className="mb-2 flex items-center gap-2 text-sm font-medium text-emerald-700">
            <ShieldCheck className="h-4 w-4" /> YUVA · MAHALLE YAŞAM ANALİZİ
          </div>
          <h1 className="text-3xl font-bold tracking-tight">Güvenli Muhit</h1>
          <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
            Konya pilotundaki mahallelerin sınırlarını, veri kapsamını ve kayıtlı analiz sonuçlarını tek ekranda inceleyin.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span
            data-testid="safe-neighborhood-score-status"
            className={`rounded-full border px-3 py-1.5 text-xs font-semibold ${analysedCount > 0 ? 'border-emerald-300 bg-emerald-50 text-emerald-800' : 'border-amber-300 bg-amber-50 text-amber-800'}`}
          >
            {analysedCount > 0 ? `KAYITLI ANALİZ · ${analysedCount} MAHALLE` : 'GERÇEK PUAN HENÜZ HESAPLANMADI'}
          </span>
          <select
            value={district}
            onChange={(event) => setDistrict(event.target.value as DistrictFilter)}
            className="rounded-lg border bg-background px-3 py-2 text-sm"
            aria-label="İlçe seç"
            data-testid="safe-neighborhood-district"
          >
            <option value="all">Tüm pilot ilçeler</option>
            {PILOT_DISTRICTS.map((name) => <option key={name} value={name}>{name}</option>)}
          </select>
          <select
            value={selectedId ?? ''}
            onChange={(event) => setSelectedId(event.target.value || null)}
            className="max-w-[16rem] rounded-lg border bg-background px-3 py-2 text-sm"
            aria-label="Mahalle seç"
            data-testid="safe-neighborhood-select"
            disabled={neighborhoods.length === 0}
          >
            <option value="">Mahalle seçin</option>
            {neighborhoods.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}{district === 'all' ? ` · ${item.districtName}` : ''}{item.hasBoundary ? '' : ' (sınır yok)'}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[
          { label: 'Pilot mahalle', value: coverage ? String(coverage.totalNeighborhoods) : '—', detail: `${coverage?.city ?? 'Konya'} · 3 merkez ilçe`, icon: MapPin },
          { label: 'Sınırı olan mahalle', value: coverage ? `${coverage.boundaryCount}/${coverage.totalNeighborhoods}` : '—', detail: coverage ? `${coverage.missingBoundaryCount} mahallede sınır eksik` : 'Yükleniyor', icon: Layers3 },
          { label: 'Analiz kategorisi', value: String(CATEGORIES.length), detail: 'Kategori puanları henüz hesaplanmıyor', icon: Activity },
          { label: 'Kayıtlı analiz', value: coverage ? String(analysedCount) : '—', detail: 'Eksik analiz düşük puan sayılmaz', icon: ShieldCheck },
        ].map((item) => (
          <div key={item.label} className="rounded-xl border bg-card p-4 shadow-sm">
            <div className="flex items-center justify-between">
              <span className="text-sm text-muted-foreground">{item.label}</span>
              <item.icon className="h-5 w-5 text-emerald-700" />
            </div>
            <div className="mt-3 text-2xl font-bold tabular-nums">{item.value}</div>
            <div className="mt-1 text-xs text-muted-foreground">{item.detail}</div>
          </div>
        ))}
      </div>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.65fr)_minmax(320px,0.85fr)]">
        <section className="overflow-hidden rounded-xl border bg-card shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b p-4">
            <div>
              <h2 className="font-semibold">Mahalle haritası</h2>
              <p className="mt-1 text-xs text-muted-foreground">Konya · Karatay, Meram ve Selçuklu</p>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground" data-testid="safe-neighborhood-legend">
              {SCORE_BANDS.map((item) => (
                <span key={item.label} className="flex items-center gap-1">
                  <i className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: item.color }} /> {item.label} ({item.range})
                </span>
              ))}
              <span className="flex items-center gap-1">
                <i className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: NEUTRAL.color }} /> {NEUTRAL.label}
              </span>
            </div>
          </div>
          <div className="h-[360px] w-full sm:h-[440px]" data-testid="safe-neighborhood-map">
            <MapContainer center={[37.87, 32.49]} zoom={11} maxZoom={MAX_ZOOM} scrollWheelZoom className="h-full w-full">
              {tilesConfigured && <TileLayer url={tileUrl()} attribution={TILE_ATTRIBUTION} maxZoom={MAX_ZOOM} />}
              {features.length > 0 && (
                <GeoJSON
                  ref={layerRef}
                  key={`${district}-${query.dataUpdatedAt}`}
                  data={{ type: 'FeatureCollection', features } as FeatureCollection}
                  style={featureStyle}
                  onEachFeature={(feature, layer) => {
                    const props = (feature as NeighborhoodBoundaryFeature).properties;
                    // Names come from external data: set as text, never as HTML.
                    const popup = document.createElement('div');
                    const title = document.createElement('strong');
                    title.textContent = `${props.neighborhoodName} Mahallesi`;
                    const meta = document.createElement('div');
                    meta.textContent = `${props.districtName} · Konya · ${validScore(props.overallScore) ? `${props.overallScore}/100` : 'puan yok'}`;
                    popup.append(title, meta);
                    layer.bindPopup(popup);
                    layer.on({ click: () => setSelectedId(props.id) });
                  }}
                />
              )}
              <FitToFeatures features={features} />
            </MapContainer>
          </div>
          <div className="flex items-start gap-2 border-t bg-muted/30 p-3 text-xs text-muted-foreground" data-testid="safe-neighborhood-map-note">
            <Info className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              {query.isLoading
                ? 'Mahalle sınırları yükleniyor...'
                : query.isError
                  ? 'Mahalle sınırları yüklenemedi. Yönetici oturumunu ve API bağlantısını kontrol edin.'
                  : features.length === 0
                    ? 'Bu seçimde gösterilecek mahalle sınırı yok. Sınır verisi veritabanına henüz aktarılmamış olabilir.'
                    : `${features.length} mahalle sınırı kayıtlı kaynak verisinden gösteriliyor; ${neighborhoods.length - features.length} mahallenin sınırı eksik.`}
              {!tilesConfigured && ' Harita altlığı yapılandırılmadığı için yalnızca sınırlar çiziliyor.'}
            </span>
          </div>
        </section>

        <section className="space-y-4">
          <div className="rounded-xl border bg-card p-5 shadow-sm" data-testid="safe-neighborhood-detail">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm text-muted-foreground">Seçili mahalle</p>
                <h2 className="mt-1 break-words text-xl font-bold">{selected?.name ?? 'Mahalle seçilmedi'}</h2>
                <p className="text-sm text-muted-foreground">
                  {selected ? `${selected.districtName} · Konya` : 'Haritadan veya listeden bir mahalle seçin.'}
                </p>
              </div>
              <div
                className="flex h-20 w-20 shrink-0 flex-col items-center justify-center rounded-full border-[6px] text-center"
                style={{ borderColor: band.color }}
                aria-label={validScore(score) ? `Genel puan ${score}` : 'Genel puan yok'}
              >
                <strong className="text-xl leading-none">{validScore(score) ? Math.round(score) : '—'}</strong>
                <span className="mt-1 text-[10px] text-muted-foreground">{validScore(score) ? '/ 100' : 'puan yok'}</span>
              </div>
            </div>

            <div className="mt-4 border-t pt-3">
              <h3 className="text-sm font-semibold">Genel değerlendirme</h3>
              <p className="mt-1 text-sm text-muted-foreground">
                {!selected
                  ? '—'
                  : validScore(score)
                    ? `${band.label} (${score}/100) · yöntem ${selected.analysis?.methodologyVersion ?? '—'} · ${formatDate(selected.analysis?.calculatedAt)}`
                    : 'Bu mahalle için gerçek güvenli muhit puanı henüz hesaplanmadı. Veri eksikliği düşük puan anlamına gelmez.'}
              </p>
            </div>

            <dl className="mt-3 space-y-2 border-t pt-3 text-xs">
              <div className="flex justify-between gap-3">
                <dt className="text-muted-foreground">Sınır geometrisi</dt>
                <dd className="text-right font-medium">
                  {!selected ? '—' : selected.hasBoundary ? `Var · ${selectedFeature?.properties.source ?? '—'} (${selectedFeature?.properties.license ?? '—'})` : 'Yok'}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-muted-foreground">Sınır doğrulama tarihi</dt>
                <dd className="font-medium">{selected?.hasBoundary ? formatDate(selectedFeature?.properties.lastVerifiedAt) : '—'}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-muted-foreground">Veri kapsamı</dt>
                <dd className="font-medium">{validScore(selected?.analysis?.dataCoverage) ? `%${selected?.analysis?.dataCoverage}` : 'Ölçülmedi'}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-muted-foreground">Güvenilirlik</dt>
                <dd className="font-medium">Belirlenmedi</dd>
              </div>
            </dl>
          </div>

          <div className="rounded-xl border bg-card p-5 shadow-sm" data-testid="safe-neighborhood-categories">
            <h3 className="mb-3 font-semibold">Kategori değerlendirmeleri</h3>
            <ul className="space-y-2">
              {CATEGORIES.map((category) => (
                <li key={category.name} className="flex items-center justify-between gap-2 rounded-lg p-2 text-xs hover:bg-muted/60">
                  <span className="flex items-center gap-2 font-medium">
                    <category.icon className="h-4 w-4 shrink-0" style={{ color: category.color }} />
                    {category.name}
                  </span>
                  <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">Hesaplanmadı</span>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-xs text-muted-foreground">
              Kategori puanları doğrulanmış kaynak verileri ve analiz motoru tamamlandığında gösterilecek.
            </p>
          </div>
        </section>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="rounded-xl border bg-card p-5 shadow-sm" data-testid="safe-neighborhood-coverage">
          <div className="flex items-center gap-2">
            <Building2 className="h-5 w-5 text-emerald-700" />
            <h3 className="font-semibold">Pilot kapsamı</h3>
          </div>
          <div className="mt-4 grid grid-cols-3 gap-3">
            {(coverage?.districts ?? PILOT_DISTRICTS.map((districtName) => ({ districtName, total: null as number | null, withBoundary: null as number | null }))).map((item) => (
              <div key={item.districtName} className="rounded-lg bg-muted/50 p-3 text-center">
                <div className="text-xl font-bold tabular-nums">{item.total ?? '—'}</div>
                <div className="mt-1 text-xs text-muted-foreground">{item.districtName}</div>
                <div className="mt-1 text-[11px] text-muted-foreground">sınır: {item.withBoundary ?? '—'}</div>
              </div>
            ))}
          </div>
        </section>
        <section className="rounded-xl border bg-card p-5 shadow-sm">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-5 w-5 text-amber-600" />
            <h3 className="font-semibold">Veri ve yöntem notu</h3>
          </div>
          <p className="mt-3 text-sm leading-6 text-muted-foreground">
            Mahalle sayıları ve sınırlar veritabanındaki kayıtlardan okunur. Puanlar yalnızca kayıtlı analiz sonuçlarından gelir;
            puanı olmayan mahalleler nötr renkte gösterilir. Sınır sayısı analiz puanı veya veri kalitesi göstergesi değildir.
          </p>
        </section>
      </div>
    </div>
  );
}
