import { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Circle, CircleMarker, GeoJSON, MapContainer, Marker, Popup, TileLayer, Tooltip, useMap, useMapEvents } from 'react-leaflet';
import type { GeoJsonObject } from 'geojson';
import { ANALYSIS_TILE_FALLBACK, ANALYSIS_TILE_STYLE, MAX_ZOOM, TILE_ATTRIBUTION, tileUrl } from './map-config';

// Leaflet lives in this lazy chunk only (editors and detail pages load it on
// demand). Both maps use the same tile layer and marker.

export type MapPoint = { latitude: number; longitude: number };
export type MapView = MapPoint & { zoom: number };
export type TileState = 'loading' | 'ok' | 'error';

const PRIMARY = 'hsl(170 32% 29%)';

export function pinIcon(variant: 'main' | 'hint' | 'hint-active') {
  const fill = variant === 'main' ? PRIMARY : '#ffffff';
  const stroke = variant === 'main' ? '#ffffff' : PRIMARY;
  const size = variant === 'main' ? 40 : 30;
  const dot = variant === 'main' ? '#ffffff' : variant === 'hint-active' ? PRIMARY : 'hsl(42 38% 80%)';
  return L.divIcon({
    className: 'yuva-map-pin',
    html: `<svg width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 1.5c-4.4 0-8 3.4-8 7.7 0 5.6 6.9 12.4 7.2 12.7a1.1 1.1 0 0 0 1.6 0c.3-.3 7.2-7.1 7.2-12.7 0-4.3-3.6-7.7-8-7.7z" fill="${fill}" stroke="${stroke}" stroke-width="1.6"/><circle cx="12" cy="9.3" r="3" fill="${dot}"/></svg>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size - 2],
    tooltipAnchor: [0, -size + 6],
  });
}

export function Tiles({ onState, variant = 'default' }: { onState?: (state: TileState) => void; variant?: 'default' | 'analysis' }) {
  const counts = useRef({ ok: 0, error: 0 });
  const [style, setStyle] = useState(variant === 'analysis' ? ANALYSIS_TILE_STYLE : undefined);
  return (
    <TileLayer
      url={tileUrl(style)}
      attribution={TILE_ATTRIBUTION}
      maxZoom={MAX_ZOOM}
      eventHandlers={{
        tileload: () => {
          counts.current.ok += 1;
          if (counts.current.ok === 1) onState?.('ok');
        },
        tileerror: () => {
          counts.current.error += 1;
          // Renkli altlık yüklenemezse bir kez osm-carto'ya geçilir.
          if (counts.current.ok === 0 && counts.current.error >= 2 && style === ANALYSIS_TILE_STYLE) {
            counts.current.error = 0;
            setStyle(ANALYSIS_TILE_FALLBACK);
            return;
          }
          if (counts.current.ok === 0 && counts.current.error >= 2) onState?.('error');
        },
      }}
    />
  );
}

function FlyTo({ focus }: { focus: (MapView & { seq: number }) | null }) {
  const map = useMap();
  useEffect(() => {
    if (!focus) return;
    map.setView([focus.latitude, focus.longitude], focus.zoom, { animate: true });
    // Only a new request (seq) moves the map; the user pans freely otherwise.
  }, [focus?.seq, map]);
  return null;
}

/**
 * The editors mount the map inside wizard steps that may be hidden
 * (display:none) at first; Leaflet then measures 0×0 and loads no tiles.
 * Re-measure whenever the container's size changes.
 */
export function SizeWatcher() {
  const map = useMap();
  useEffect(() => {
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => map.invalidateSize());
    observer.observe(map.getContainer());
    return () => observer.disconnect();
  }, [map]);
  return null;
}

/** "Harita ortasına koy": places the pin at the current map centre (keyboard users). */
function CenterPick({ request, onPick }: { request: number; onPick: (point: MapPoint) => void }) {
  const map = useMap();
  const last = useRef(request);
  useEffect(() => {
    if (request === last.current) return;
    last.current = request;
    const c = map.getCenter();
    onPick({ latitude: c.lat, longitude: c.lng });
  }, [request, map, onPick]);
  return null;
}

function ClickToPick({ onPick, disabled }: { onPick: (point: MapPoint) => void; disabled?: boolean }) {
  useMapEvents({
    click(event) {
      if (disabled) return;
      onPick({ latitude: event.latlng.lat, longitude: event.latlng.lng });
    },
  });
  return null;
}

/** Owner map: click or drag to place the single location pin. */
export function LocationConfirmMap({
  start,
  focus,
  pin,
  hints,
  onPick,
  onHintSelect,
  onTileState,
  disabled,
  centerRequest = 0,
}: {
  start: MapView;
  focus: (MapView & { seq: number }) | null;
  pin: MapPoint | null;
  hints: Array<MapPoint & { label: string; active: boolean }>;
  onPick: (point: MapPoint) => void;
  onHintSelect: (index: number) => void;
  onTileState?: (state: TileState) => void;
  disabled?: boolean;
  centerRequest?: number;
}) {
  const main = useMemo(() => pinIcon('main'), []);
  const hint = useMemo(() => pinIcon('hint'), []);
  const hintActive = useMemo(() => pinIcon('hint-active'), []);
  return (
    <MapContainer
      center={[start.latitude, start.longitude]}
      zoom={start.zoom}
      maxZoom={MAX_ZOOM}
      scrollWheelZoom={false}
      className="h-full w-full"
      aria-label="Konum seçme haritası. Haritaya dokunarak veya işaretçiyi sürükleyerek konumu belirleyin."
    >
      <Tiles onState={onTileState} />
      <SizeWatcher />
      <FlyTo focus={focus} />
      <ClickToPick onPick={onPick} disabled={disabled} />
      <CenterPick request={centerRequest} onPick={onPick} />
      {hints.map((item, index) => (
        <Marker
          key={`${item.latitude},${item.longitude},${index}`}
          position={[item.latitude, item.longitude]}
          icon={item.active ? hintActive : hint}
          keyboard
          title={`Aday ${index + 1}: ${item.label}`}
          alt={`Aday ${index + 1}`}
          eventHandlers={{ click: () => onHintSelect(index) }}
        >
          <Tooltip>{`Aday ${index + 1}`}</Tooltip>
        </Marker>
      ))}
      {pin && (
        <Marker
          position={[pin.latitude, pin.longitude]}
          icon={main}
          draggable={!disabled}
          keyboard
          title="Taşınmaz konumu (sürükleyerek düzeltebilirsiniz)"
          alt="Taşınmaz konumu"
          zIndexOffset={1000}
          eventHandlers={{
            dragend: (event) => {
              const point = (event.target as L.Marker).getLatLng();
              onPick({ latitude: point.lat, longitude: point.lng });
            },
          }}
        />
      )}
    </MapContainer>
  );
}

/** Public/read-only map of a confirmed location. */
export function LocationViewMap({
  point,
  label,
  onTileState,
}: {
  point: MapPoint;
  label: string;
  onTileState?: (state: TileState) => void;
}) {
  const main = useMemo(() => pinIcon('main'), []);
  return (
    <MapContainer
      center={[point.latitude, point.longitude]}
      zoom={17}
      maxZoom={MAX_ZOOM}
      scrollWheelZoom={false}
      className="h-full w-full"
      aria-label={`${label} haritası`}
    >
      <Tiles onState={onTileState} />
      <SizeWatcher />
      <Marker position={[point.latitude, point.longitude]} icon={main} keyboard={false} title={label} alt={label}>
        <Tooltip>{label}</Tooltip>
      </Marker>
    </MapContainer>
  );
}

export type EarthquakeMapEvent = {
  id: string;
  latitude: number;
  longitude: number;
  magnitude: number | null;
  magnitudeType: string | null;
  depthKm: number | null;
  occurredAt: string;
  provider: string;
  distanceKm: number;
};

export const FAULT_COLOR = '#7a2e8f';
export const EVENT_COLOR = '#c2452f';
const RADIUS_COLOR = PRIMARY;

export function eventRadius(magnitude: number | null) {
  if (magnitude == null) return 3;
  return Math.max(3, Math.min(14, 3 + (magnitude - 2) * 1.8));
}

/** Seçilen yarıçap değişince haritayı analiz alanına sığdırır. */
export function FitRadius({ center, radiusKm }: { center: MapPoint; radiusKm: number }) {
  const map = useMap();
  useEffect(() => {
    map.fitBounds(L.latLng(center.latitude, center.longitude).toBounds(radiusKm * 2000), { padding: [12, 12] });
  }, [map, center.latitude, center.longitude, radiusKm]);
  return null;
}

const one = new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** Deprem balonunun ortak satırları (ilan/proje ve yönetim haritaları). */
export function EventFacts({ event }: { event: Pick<EarthquakeMapEvent, 'magnitude' | 'magnitudeType' | 'depthKm' | 'occurredAt'> }) {
  return (
    <>
      <p className="font-bold">{event.magnitude == null ? 'Büyüklük bilinmiyor' : `${one.format(event.magnitude)} büyüklüğünde${event.magnitudeType ? ` (${event.magnitudeType})` : ''}`}</p>
      <p>Tarih: {new Date(event.occurredAt).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul' })}</p>
      <p>Derinlik: {event.depthKm == null ? 'Bilinmiyor' : `${one.format(event.depthKm)} km`}</p>
    </>
  );
}

export type Viewport = { minLat: number; maxLat: number; minLng: number; maxLng: number; zoom: number };

/** Harita durunca görünür alanı bildirir (yönetim haritaları yalnız onu yükler). */
export function ViewportWatcher({ onChange }: { onChange: (viewport: Viewport) => void }) {
  const timer = useRef(0);
  const report = (map: L.Map) => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      const b = map.getBounds();
      const lat = (v: number) => Math.round(Math.max(-90, Math.min(90, v)) * 1000) / 1000;
      const lng = (v: number) => Math.round(Math.max(-180, Math.min(180, v)) * 1000) / 1000;
      const next = { minLat: lat(b.getSouth()), maxLat: lat(b.getNorth()), minLng: lng(b.getWest()), maxLng: lng(b.getEast()), zoom: Math.round(map.getZoom()) };
      if (next.maxLat > next.minLat && next.maxLng > next.minLng) onChange(next);
    }, 250);
  };
  const map = useMapEvents({ moveend: () => report(map), resize: () => report(map) });
  useEffect(() => {
    report(map);
    return () => window.clearTimeout(timer.current);
  }, [map]);
  return null;
}

/**
 * Deprem analizi haritası: kayıt konumu, analiz yarıçapı, en yakın diri
 * fayların geometrileri ve seçilen kapsamdaki deprem merkez üsleri. Konum
 * sekmesindeki haritayla aynı karo katmanı, işaretçi ve boyut izleyicisini
 * kullanır; yalnız Deprem Analizi sekmesi açıldığında yüklenir.
 */
export function EarthquakeAnalysisMap({
  center,
  radiusKm,
  faults,
  events,
  showFaults,
  showEvents,
  subjectLabel,
  distanceLabel,
  onTileState,
}: {
  center: MapPoint;
  radiusKm: number;
  faults: GeoJsonObject | null;
  events: EarthquakeMapEvent[];
  showFaults: boolean;
  showEvents: boolean;
  subjectLabel: string;
  distanceLabel: string;
  onTileState?: (state: TileState) => void;
}) {
  const main = useMemo(() => pinIcon('main'), []);
  const faultKey = useMemo(() => (faults ? JSON.stringify(faults).length : 0), [faults]);
  return (
    <MapContainer
      center={[center.latitude, center.longitude]}
      zoom={10}
      maxZoom={MAX_ZOOM}
      zoomSnap={0.5}
      scrollWheelZoom={false}
      preferCanvas
      className="h-full w-full"
      aria-label={`${subjectLabel} çevresindeki diri faylar ve geçmiş depremler haritası`}
    >
      <Tiles onState={onTileState} variant="analysis" />
      <SizeWatcher />
      <FitRadius center={center} radiusKm={radiusKm} />
      <Circle
        center={[center.latitude, center.longitude]}
        radius={radiusKm * 1000}
        pathOptions={{ color: RADIUS_COLOR, weight: 1.5, dashArray: '6 6', fillOpacity: 0.04 }}
        interactive={false}
      />
      {showFaults && faults && (
        <GeoJSON key={faultKey} data={faults} style={{ color: FAULT_COLOR, weight: 2.5, opacity: 0.9 }}
          onEachFeature={(feature, layer) => {
            const props = (feature.properties ?? {}) as { faultName?: string | null; segmentName?: string | null };
            const text = [props.faultName, props.segmentName].filter(Boolean).join(' · ') || 'Diri fay';
            layer.bindTooltip(text, { sticky: true });
          }}
        />
      )}
      {showEvents && events.map((event) => (
        <CircleMarker
          key={event.id}
          center={[event.latitude, event.longitude]}
          radius={eventRadius(event.magnitude)}
          pathOptions={{ color: '#ffffff', weight: 1, fillColor: EVENT_COLOR, fillOpacity: 0.6 }}
        >
          <Popup>
            <div className="text-xs leading-5">
              <EventFacts event={event} />
              <p>{distanceLabel}: {one.format(event.distanceKm)} km</p>
              <p>Kaynak: {event.provider}</p>
            </div>
          </Popup>
        </CircleMarker>
      ))}
      <Marker position={[center.latitude, center.longitude]} icon={main} keyboard={false} title={subjectLabel} alt={subjectLabel} zIndexOffset={1000}>
        <Tooltip>{subjectLabel}</Tooltip>
      </Marker>
    </MapContainer>
  );
}
