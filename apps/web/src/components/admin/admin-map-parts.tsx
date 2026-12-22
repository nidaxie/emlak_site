import { useEffect, useMemo, useState } from 'react';
import L from 'leaflet';
import { Marker, Popup, useMap, useMapEvents } from 'react-leaflet';
import { MAX_ZOOM } from '@/components/location/map-config';
import { clusterIcon, groupMarkers, keyActivates } from '@/components/location/map-search-canvas';
import { serviceIcon } from '@/components/location/neighborhood-services-map';

// Yönetim haritalarının ortak parçaları (Deprem Analizi ve Mahalle Endeksi).

export type AdminMarker = {
  id: string;
  lat: number;
  lng: number;
  title: string;
  lines: string[];
  color: string;
  letter: string;
};

/**
 * Yakın noktaları yalnız ekranda toplar (sayılı daire); bir analiz sonucu
 * değildir. onSelect verilirse tıklama kaydı seçer, verilmezse balon açılır.
 */
export function GroupedMarkers({ markers, activeId, onSelect }: { markers: AdminMarker[]; activeId?: string | null; onSelect?: (id: string) => void }) {
  const map = useMap();
  const [zoomTick, setZoomTick] = useState(0);
  const [openIds, setOpenIds] = useState<string[]>([]);
  useMapEvents({ zoomend: () => setZoomTick((t) => t + 1) });
  const groups = useMemo(() => groupMarkers(map, markers), [map, markers, zoomTick]);
  const open = markers.filter((m) => openIds.includes(m.id));
  return (
    <>
      {groups.map((group) => {
        const first = group.members[0];
        const sameSpot = group.members.every((m) => m.lat === first.lat && m.lng === first.lng);
        const single = group.members.length === 1;
        const label = single ? first.title : `${group.members.length} kayıt${sameSpot ? ' (aynı nokta)' : ', yakınlaştırmak için seçin'}`;
        const activate = () => {
          if (!sameSpot) map.fitBounds(L.latLngBounds(group.members.map((m) => [m.lat, m.lng] as [number, number])), { padding: [48, 48], maxZoom: MAX_ZOOM });
          else if (single && onSelect) onSelect(first.id);
          else setOpenIds(group.members.map((m) => m.id));
        };
        return (
          <Marker
            key={sameSpot ? group.members.map((m) => m.id).join() : group.key}
            position={[group.lat, group.lng]}
            icon={sameSpot ? serviceIcon(first.color, first.letter, group.members.some((m) => m.id === activeId), group.members.length) : clusterIcon(group.members.length)}
            keyboard
            title={label}
            alt={label}
            eventHandlers={{ add: keyActivates, click: activate }}
          />
        );
      })}
      {open.length > 0 && (
        <Popup key={openIds.join()} position={[open[0].lat, open[0].lng]} offset={[0, -10]} eventHandlers={{ remove: () => setOpenIds([]) }}>
          <div className="grid max-h-48 gap-2 overflow-auto text-xs leading-5" data-testid="popup-admin-map">
            {open.map((m) => (
              <div key={m.id}>
                {onSelect ? <button type="button" className="text-left font-bold text-primary underline" onClick={() => onSelect(m.id)}>{m.title}</button> : <p className="font-bold">{m.title}</p>}
                {m.lines.map((line) => <p key={line}>{line}</p>)}
              </div>
            ))}
          </div>
        </Popup>
      )}
    </>
  );
}

export function LayerToggle({ label, color, checked, onChange, testId }: { label: string; color: string; checked: boolean; onChange: (checked: boolean) => void; testId: string }) {
  return (
    <label className={`inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-full border px-3 text-sm font-semibold ${checked ? 'border-primary bg-secondary' : 'border-border bg-card text-muted-foreground'}`}>
      <input type="checkbox" className="h-4 w-4 accent-[hsl(170_32%_29%)]" checked={checked} onChange={(e) => onChange(e.target.checked)} data-testid={testId} />
      <span className="h-2.5 w-2.5 rounded-full" style={{ background: color }} aria-hidden="true" />
      {label}
    </label>
  );
}

/** Seçilen kaydı haritada gösterir; yalnız yeni seçim (seq) haritayı taşır. */
export function FlyToPoint({ point, zoom }: { point: { lat: number; lng: number; seq: number } | null; zoom: number }) {
  const map = useMap();
  useEffect(() => {
    if (point) map.setView([point.lat, point.lng], zoom, { animate: false });
  }, [map, point?.seq]);
  return null;
}
