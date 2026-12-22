import { useEffect, useMemo, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Circle, MapContainer, Marker, Popup, Tooltip, useMap, useMapEvents } from 'react-leaflet';
import { FitRadius, SizeWatcher, Tiles, pinIcon, type MapPoint, type TileState } from './leaflet-maps';
import { MAX_ZOOM } from './map-config';
import { clusterIcon, groupMarkers, keyActivates } from './map-search-canvas';

// Mahalle Endeksi hizmet haritası. Karo katmanı, konum işaretçisi ve kümeleme
// mevcut haritalardan gelir; ek paket yoktur. Yalnız sekme açılınca yüklenir.

export type ServiceMarker = {
  id: string;
  lat: number;
  lng: number;
  name: string;
  type: string;
  category: string;
  distance: string;
  source: string;
  color: string;
  letter: string;
};

/** Aynı noktadaki kayıtların tümü seçilebilir; seq her seçimde artar. */
export type ServiceSelection = { ids: string[]; seq: number; focusMap: boolean };

export function serviceIcon(color: string, letter: string, active: boolean, count: number) {
  const size = active ? 32 : 26;
  // Renk ve harf sabit tablodan gelir; dış veri HTML olarak yazılmaz.
  const extra = count > 1 ? `<span class="yuva-service-count">${count}</span>` : '';
  return L.divIcon({
    className: 'yuva-service-marker-wrap',
    html: `<span class="yuva-service-marker${active ? ' is-active' : ''}" style="width:${size}px;height:${size}px;background:${color}">${letter}${extra}</span>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  });
}

function FocusSelection({ selection, markers }: { selection: ServiceSelection | null; markers: ServiceMarker[] }) {
  const map = useMap();
  useEffect(() => {
    if (!selection?.focusMap) return;
    const marker = markers.find((m) => m.id === selection.ids[0]);
    if (marker) map.setView([marker.lat, marker.lng], Math.max(map.getZoom(), 17), { animate: false });
    // Yalnız yeni bir liste seçimi (seq) haritayı taşır.
  }, [selection?.seq, map]);
  return null;
}

function ServiceLayer({ markers, selection, onSelect }: { markers: ServiceMarker[]; selection: ServiceSelection | null; onSelect: (ids: string[]) => void }) {
  const map = useMap();
  const [zoomTick, setZoomTick] = useState(0);
  useMapEvents({ zoomend: () => setZoomTick((t) => t + 1) });
  const groups = useMemo(() => groupMarkers(map, markers), [map, markers, zoomTick]);
  return (
    <>
      {groups.map((group) => {
        const first = group.members[0];
        const sameSpot = group.members.every((m) => m.lat === first.lat && m.lng === first.lng);
        if (sameSpot) {
          const active = group.members.some((m) => selection?.ids.includes(m.id));
          const label = group.members.length === 1 ? `${first.name}, ${first.type}, ${first.distance}` : `Aynı noktada ${group.members.length} hizmet: ${group.members.map((m) => m.name).join(', ')}`;
          return (
            <Marker
              key={group.members.map((m) => m.id).join()}
              position={[first.lat, first.lng]}
              icon={serviceIcon(first.color, first.letter, active, group.members.length)}
              zIndexOffset={active ? 900 : 0}
              keyboard
              title={label}
              alt={label}
              eventHandlers={{ add: keyActivates, click: () => onSelect(group.members.map((m) => m.id)) }}
            />
          );
        }
        return (
          <Marker
            key={group.key}
            position={[group.lat, group.lng]}
            icon={clusterIcon(group.members.length)}
            keyboard
            title={`${group.members.length} hizmet, yakınlaştırmak için seçin`}
            alt={`${group.members.length} hizmet`}
            eventHandlers={{
              add: keyActivates,
              click: () => map.fitBounds(L.latLngBounds(group.members.map((m) => [m.lat, m.lng] as [number, number])), { padding: [48, 48], maxZoom: MAX_ZOOM }),
            }}
          />
        );
      })}
    </>
  );
}

export function NeighborhoodServicesMap({
  center,
  radiusM,
  markers,
  selection,
  onSelect,
  onClose,
  subjectLabel,
  onTileState,
}: {
  center: MapPoint;
  radiusM: number;
  markers: ServiceMarker[];
  selection: ServiceSelection | null;
  onSelect: (ids: string[]) => void;
  /** Balon kapandı; seq eski bir seçime aitse yok sayılmalıdır. */
  onClose: (seq: number) => void;
  subjectLabel: string;
  onTileState?: (state: TileState) => void;
}) {
  const main = useMemo(() => pinIcon('main'), []);
  const selected = markers.filter((m) => selection?.ids.includes(m.id));
  return (
    <MapContainer
      center={[center.latitude, center.longitude]}
      zoom={14}
      maxZoom={MAX_ZOOM}
      zoomSnap={0.5}
      scrollWheelZoom={false}
      className="h-full w-full"
      aria-label={`${subjectLabel} çevresindeki hizmetler haritası`}
    >
      <Tiles onState={onTileState} variant="analysis" />
      <SizeWatcher />
      <FitRadius center={center} radiusKm={radiusM / 1000} />
      <Circle
        center={[center.latitude, center.longitude]}
        radius={radiusM}
        pathOptions={{ color: 'hsl(170 32% 29%)', weight: 1.5, dashArray: '6 6', fillOpacity: 0.04 }}
        interactive={false}
      />
      <ServiceLayer markers={markers} selection={selection} onSelect={onSelect} />
      <FocusSelection selection={selection} markers={markers} />
      {selected.length > 0 && selection && (
        <Popup key={selection.seq} position={[selected[0].lat, selected[0].lng]} offset={[0, -10]} eventHandlers={{ remove: () => onClose(selection.seq) }}>
          <div className="grid max-h-48 gap-2 overflow-auto text-xs leading-5" data-testid="popup-neighborhood-service">
            {selected.map((m) => (
              <div key={m.id}>
                <p className="font-bold">{m.name}</p>
                <p>Tür: {m.type}</p>
                <p>Kategori: {m.category}</p>
                <p>Uzaklık: {m.distance} (kuş uçuşu)</p>
                <p>Kaynak: {m.source}</p>
              </div>
            ))}
          </div>
        </Popup>
      )}
      <Marker position={[center.latitude, center.longitude]} icon={main} keyboard={false} title={subjectLabel} alt={subjectLabel} zIndexOffset={1000}>
        <Tooltip>{subjectLabel}</Tooltip>
      </Marker>
    </MapContainer>
  );
}
