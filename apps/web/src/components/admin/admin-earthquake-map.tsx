import { useEffect, useMemo, useRef, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { FeatureCollection } from 'geojson';
import { Circle, CircleMarker, GeoJSON, MapContainer, Popup } from 'react-leaflet';
import { formatCount, formatScore } from '@/components/analysis/earthquake-presentation';
import { EVENT_COLOR, EventFacts, FAULT_COLOR, SizeWatcher, Tiles, ViewportWatcher, eventRadius, type TileState, type Viewport } from '@/components/location/leaflet-maps';
import { MAX_ZOOM, TURKEY_VIEW, tilesConfigured } from '@/components/location/map-config';
import { ApiRequestError } from '@/lib/api-client';
import { earthquakeAnalysisApi } from '@/services/earthquake-analysis';
import type { EarthquakeAdminMapFaults, EarthquakeAdminMapSubject, LocationAnalysisStatus } from '@/types/api';
import { FlyToPoint, GroupedMarkers, LayerToggle, type AdminMarker } from './admin-map-parts';

// Yönetim: Türkiye deprem haritası. Olaylar ve faylar yalnız görünür alan için,
// sınırlı sayıda yüklenir; harita skor hesaplamaz ve kayıtlı analizi değiştirmez.

const PROPERTY_COLOR = '#2f655b';
const PROJECT_COLOR = '#2468bd';
const RADIUS_KM = 50;
const LAYERS = [
  { key: 'faults', label: 'Diri faylar', color: FAULT_COLOR },
  { key: 'events', label: 'Depremler', color: EVENT_COLOR },
  { key: 'property', label: 'İlanlar', color: PROPERTY_COLOR },
  { key: 'project', label: 'Konut projeleri', color: PROJECT_COLOR },
] as const;
const STATUS_TEXT: Record<LocationAnalysisStatus, string> = {
  COMPLETED: 'analiz güncel', PARTIAL: 'kısmi veri', STALE: 'analiz güncelliğini kaybetmiş', FAILED: 'analiz başarısız', NO_DATA: 'veri mevcut değil', RUNNING: 'hesaplanıyor', PENDING: 'analiz bekliyor',
};
type LayerKey = (typeof LAYERS)[number]['key'];
const select = 'mt-1 block h-10 w-full rounded-lg border border-border bg-card px-2 text-sm font-normal text-foreground';
const errorText = (error: unknown) => (error instanceof ApiRequestError ? error.message : 'Harita verisi yüklenemedi.');

export function AdminEarthquakeMap({ selectedId, onSelect }: { selectedId: string | null; onSelect: (subject: EarthquakeAdminMapSubject) => void }) {
  const [layers, setLayers] = useState<Record<LayerKey, boolean>>({ faults: true, events: true, property: true, project: true });
  const [minMagnitude, setMinMagnitude] = useState(4);
  const [years, setYears] = useState(0);
  const [provider, setProvider] = useState<'' | 'AFAD' | 'USGS'>('');
  const [viewport, setViewport] = useState<Viewport | null>(null);
  const [tiles, setTiles] = useState<TileState>('loading');

  const eventsQuery = viewport && {
    minLat: viewport.minLat, maxLat: viewport.maxLat, minLng: viewport.minLng, maxLng: viewport.maxLng,
    minMagnitude, years: years || undefined, provider: provider || undefined,
  };
  const events = useQuery({
    queryKey: ['admin-earthquake', 'map-events', eventsQuery],
    queryFn: () => earthquakeAnalysisApi.adminMapEvents(eventsQuery!),
    enabled: !!eventsQuery && layers.events,
    placeholderData: keepPreviousData,
    staleTime: 5 * 60_000,
  });
  const faults = useQuery({
    queryKey: ['admin-earthquake', 'map-faults', viewport],
    queryFn: () => earthquakeAnalysisApi.adminMapFaults(viewport!),
    enabled: !!viewport && layers.faults,
    placeholderData: keepPreviousData,
    staleTime: 30 * 60_000,
  });
  const subjects = useQuery({ queryKey: ['admin-earthquake', 'map-subjects'], queryFn: earthquakeAnalysisApi.adminMapSubjects });

  const items = subjects.data?.items ?? [];
  const markers = useMemo<AdminMarker[]>(
    () => items.filter((s) => layers[s.kind]).map((s) => ({
      id: s.subjectId,
      lat: s.latitude,
      lng: s.longitude,
      title: s.title ?? (s.kind === 'property' ? 'İlan' : 'Konut projesi'),
      lines: [`${s.kind === 'property' ? 'İlan' : 'Konut projesi'} · ${[s.district, s.city].filter(Boolean).join(', ') || 'konum adı yok'}`],
      color: s.kind === 'property' ? PROPERTY_COLOR : PROJECT_COLOR,
      letter: s.kind === 'property' ? 'İ' : 'P',
    })),
    [items, layers.property, layers.project],
  );
  const selected = items.find((s) => s.subjectId === selectedId) ?? null;
  const pick = (id: string) => {
    const subject = items.find((s) => s.subjectId === id);
    if (subject) onSelect(subject);
  };
  // Yeni seçimde harita kayda gider; aynı kayıt yeniden seçilince tekrar gider.
  const seq = useRef(0);
  const focus = useMemo(() => (selected ? { lat: selected.latitude, lng: selected.longitude, seq: ++seq.current } : null), [selected?.subjectId]);

  const eventData = layers.events ? events.data : undefined;
  const failure = [layers.events && events.error, layers.faults && faults.error, subjects.error].find(Boolean);
  const busy = (layers.events && events.isFetching) || (layers.faults && faults.isFetching);

  return (
    <section className="surface overflow-hidden" aria-labelledby="eq-map-title" data-testid="admin-eq-map-section">
      <div className="p-5">
        <h2 id="eq-map-title" className="font-display text-xl font-bold">Türkiye deprem haritası</h2>
        <p className="mt-1 max-w-3xl text-sm text-muted-foreground">Diri faylar, geçmiş depremler ve platformdaki kayıtlar. Bir ilan veya proje seçtiğinizde konumunun deprem analizi haritanın altında açılır.</p>
        <fieldset className="mt-4 flex flex-wrap gap-2">
          <legend className="sr-only">Harita katmanları</legend>
          {LAYERS.map((l) => <LayerToggle key={l.key} label={l.label} color={l.color} checked={layers[l.key]} onChange={(checked) => setLayers((c) => ({ ...c, [l.key]: checked }))} testId={`toggle-eq-${l.key}`} />)}
        </fieldset>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="text-xs font-semibold text-muted-foreground">İlan veya proje seçin
            <select className={select} value={selectedId ?? ''} onChange={(e) => pick(e.target.value)} data-testid="select-eq-subject">
              <option value="" disabled>{subjects.isLoading ? 'Yükleniyor…' : 'Kayıt seçin'}</option>
              {(['property', 'project'] as const).map((kind) => (
                <optgroup key={kind} label={kind === 'property' ? 'İlanlar' : 'Konut projeleri'}>
                  {items.filter((s) => s.kind === kind).map((s) => <option key={s.subjectId} value={s.subjectId}>{s.title ?? s.subjectId}{s.city ? ` (${s.city})` : ''}</option>)}
                </optgroup>
              ))}
            </select>
          </label>
          <label className="text-xs font-semibold text-muted-foreground">En küçük büyüklük
            <select className={select} value={minMagnitude} onChange={(e) => setMinMagnitude(Number(e.target.value))} data-testid="select-eq-magnitude">
              <option value={0}>Tümü</option>{[2, 3, 4, 5, 6].map((m) => <option key={m} value={m}>{m} ve üzeri</option>)}
            </select>
          </label>
          <label className="text-xs font-semibold text-muted-foreground">Dönem
            <select className={select} value={years} onChange={(e) => setYears(Number(e.target.value))} data-testid="select-eq-years">
              <option value={0}>Bütün kayıtlar</option><option value={30}>Son 30 yıl</option><option value={10}>Son 10 yıl</option><option value={5}>Son 5 yıl</option><option value={1}>Son 1 yıl</option>
            </select>
          </label>
          <label className="text-xs font-semibold text-muted-foreground">Deprem kaynağı
            <select className={select} value={provider} onChange={(e) => setProvider(e.target.value as typeof provider)} data-testid="select-eq-provider">
              <option value="">AFAD ve USGS</option><option value="AFAD">AFAD</option><option value="USGS">USGS</option>
            </select>
          </label>
        </div>
      </div>

      <div className="relative z-0 h-[380px] w-full sm:h-[560px]" data-testid="admin-eq-map" data-event-count={eventData?.items.length ?? 0} data-fault-count={layers.faults ? faults.data?.features.length ?? 0 : 0} data-subject-count={markers.length}>
        <MapContainer center={[TURKEY_VIEW.latitude, TURKEY_VIEW.longitude]} zoom={TURKEY_VIEW.zoom} minZoom={5} maxZoom={MAX_ZOOM} preferCanvas renderer={canvas} className="h-full w-full" aria-label="Türkiye diri fay, deprem ve kayıt haritası">
          {tilesConfigured && <Tiles onState={setTiles} variant="analysis" />}
          <SizeWatcher />
          <ViewportWatcher onChange={setViewport} />
          <FlyToPoint point={focus} zoom={9} />
          {layers.faults && faults.data && <FaultLayer data={faults.data} />}
          {eventData?.items.map((event) => (
            <CircleMarker key={event.id} center={[event.latitude, event.longitude]} radius={eventRadius(event.magnitude)} pathOptions={{ color: '#ffffff', weight: 1, fillColor: EVENT_COLOR, fillOpacity: 0.55 }}>
              <Popup>
                <div className="text-xs leading-5" data-testid="popup-eq-event">
                  <EventFacts event={event} />
                  {event.locationText && <p>Yer: {event.locationText}</p>}
                  <p>Kaynak: {event.provider}</p>
                </div>
              </Popup>
            </CircleMarker>
          ))}
          {selected && <Circle center={[selected.latitude, selected.longitude]} radius={RADIUS_KM * 1000} pathOptions={{ color: PROPERTY_COLOR, weight: 2, dashArray: '6 6', fill: false }} interactive={false} />}
          <GroupedMarkers markers={markers} activeId={selectedId} onSelect={pick} />
        </MapContainer>
      </div>

      <div className="grid gap-3 border-t border-border p-5 text-sm">
        <p role="status" aria-live="polite" data-testid="text-eq-map-status">
          {failure ? <span className="text-destructive">{errorText(failure)}</span>
            : !viewport || (layers.events && events.isLoading) ? 'Harita verisi yükleniyor…'
              : !layers.events ? 'Deprem katmanı kapalı.'
                : eventData?.limited
                  ? `Bu görünümde ${formatCount(eventData.total)} deprem var; en büyük ${formatCount(eventData.items.length)} tanesi gösteriliyor. Daha fazlası için yakınlaştırın veya filtreleri daraltın.`
                  : `Bu görünümde ${formatCount(eventData?.total ?? 0)} deprem gösteriliyor.`}
          {busy && !failure && <span className="text-muted-foreground"> Güncelleniyor…</span>}
        </p>
        {(!tilesConfigured || tiles === 'error') && <p className="text-muted-foreground">Harita altlığı şu anda yüklenemiyor; faylar, depremler ve kayıtlar yine de gösterilir.</p>}
        {selected && <p data-testid="text-eq-map-selected"><b>{selected.title}</b> · {STATUS_TEXT[selected.status]}{selected.score != null ? ` · deprem tehlikesi puanı ${formatScore(selected.score)}` : ''}. Kesikli çizgi {RADIUS_KM} km yarıçapı gösterir.</p>}
        <ul className="flex flex-wrap gap-x-5 gap-y-2 text-xs text-muted-foreground" aria-label="Harita açıklaması" data-testid="admin-eq-legend">
          <li className="flex items-center gap-2"><span className="h-0.5 w-6" style={{ background: FAULT_COLOR }} aria-hidden="true" />Diri fay (MTA)</li>
          <li className="flex items-center gap-2">
            <span className="flex items-center gap-1" aria-hidden="true">{[4, 5.5, 7].map((m) => <span key={m} className="rounded-full" style={{ width: eventRadius(m) * 2, height: eventRadius(m) * 2, background: EVENT_COLOR, opacity: 0.65 }} />)}</span>
            Deprem merkez üssü (daire büyüklükle büyür)
          </li>
          <li className="flex items-center gap-2"><Badge color={PROPERTY_COLOR} letter="İ" />İlan</li>
          <li className="flex items-center gap-2"><Badge color={PROJECT_COLOR} letter="P" />Konut projesi</li>
        </ul>
        <p className="text-xs leading-5 text-muted-foreground">Faya veya depreme tıklayarak ayrıntısını görebilirsiniz. Sayılı daireler yalnız birbirine yakın kayıtları toplar, bir analiz sonucu değildir. AFAD ve USGS’de ortak olan depremler bir kez gösterilir. Haritadaki yakınlık tek başına tehlike derecesi anlamına gelmez.</p>
      </div>
    </section>
  );
}

// İnce fay çizgileri dokunmayla da seçilebilsin.
const canvas = L.canvas({ tolerance: 6, padding: 0.2 });

function FaultLayer({ data }: { data: EarthquakeAdminMapFaults }) {
  const ref = useRef<L.GeoJSON | null>(null);
  const version = useRef(0);
  const key = useMemo(() => ++version.current, [data]);
  // Depremler fayların üstünde kalır.
  useEffect(() => { ref.current?.bringToBack(); }, [key]);
  return (
    <GeoJSON
      ref={ref}
      key={key}
      data={data as unknown as FeatureCollection}
      style={{ color: FAULT_COLOR, weight: 2, opacity: 0.85 }}
      onEachFeature={(feature, layer) => {
        const p = feature.properties as EarthquakeAdminMapFaults['features'][number]['properties'];
        // Adlar dış veriden gelir: HTML değil, metin olarak yazılır.
        const box = document.createElement('div');
        box.className = 'text-xs leading-5';
        box.dataset.testid = 'popup-eq-fault';
        const title = document.createElement('strong');
        title.textContent = p.name ?? 'Adı kayıtlı olmayan diri fay';
        box.append(title);
        for (const line of [p.segmentName && `Segment: ${p.segmentName}`, p.segmentCount > 1 && `Bu görünümde ${p.segmentCount} segment`, `Kaynak: ${p.source}`]) {
          if (!line) continue;
          const row = document.createElement('div');
          row.textContent = line;
          box.append(row);
        }
        layer.bindPopup(box);
      }}
    />
  );
}

function Badge({ color, letter }: { color: string; letter: string }) {
  return <span className="grid h-5 w-5 place-items-center rounded-full text-[11px] font-extrabold text-white" style={{ background: color }} aria-hidden="true">{letter}</span>;
}
