import { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Circle, MapContainer, Marker, TileLayer, useMap, useMapEvents } from 'react-leaflet';
import { MAX_ZOOM, TILE_ATTRIBUTION, tileUrl } from './map-config';

// PAKET 3 map search canvas. Lives in a lazy chunk with Leaflet. Clustering is
// a small screen-space grid (no extra package): markers closer than
// CLUSTER_PX on screen at the current zoom are drawn as one count bubble;
// records on exactly the same coordinate always form one group.

export type SearchMarker = {
  id: string;
  lat: number;
  lng: number;
  /** Short price text, or null for a neutral marker. */
  label: string | null;
  title: string;
};

export type ViewBounds = { north: number; south: number; east: number; west: number; zoom: number };

export type InitialView =
  | { kind: 'bounds'; north: number; south: number; east: number; west: number }
  | { kind: 'center'; lat: number; lng: number; zoom: number };

const CLUSTER_PX = 56;
const MOVE_DEBOUNCE_MS = 450;

const escapeHtml = (text: string) =>
  text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

function priceIcon(label: string | null, active: boolean, count = 1) {
  const text = label ?? 'Konum';
  const extra = count > 1 ? `<span class="yuva-price-count">${count}</span>` : '';
  return L.divIcon({
    className: 'yuva-price-marker-wrap',
    html: `<span class="yuva-price-marker${active ? ' is-active' : ''}${label ? '' : ' is-neutral'}">${escapeHtml(text)}${extra}</span>`,
    iconSize: null as unknown as L.PointExpression,
    iconAnchor: [0, 0],
  });
}

export function clusterIcon(count: number) {
  const size = count < 10 ? 38 : count < 100 ? 44 : 52;
  return L.divIcon({
    className: 'yuva-cluster-wrap',
    html: `<span class="yuva-cluster" style="width:${size}px;height:${size}px">${count}</span>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  });
}

const centerIcon = L.divIcon({
  className: 'yuva-radius-center-wrap',
  html: '<span class="yuva-radius-center"></span>',
  iconSize: [18, 18],
  iconAnchor: [9, 9],
});

type Group<T> = { key: string; lat: number; lng: number; members: T[] };

export function groupMarkers<T extends { lat: number; lng: number }>(map: L.Map, markers: T[]): Group<T>[] {
  // 1) identical coordinates
  const same = new Map<string, T[]>();
  for (const m of markers) {
    const k = `${m.lat.toFixed(6)},${m.lng.toFixed(6)}`;
    same.set(k, [...(same.get(k) ?? []), m]);
  }
  // 2) screen grid at the current zoom
  const zoom = map.getZoom();
  const cells = new Map<string, Group<T>>();
  for (const [k, members] of same) {
    const p = map.project([members[0].lat, members[0].lng], zoom);
    const cell = zoom >= MAX_ZOOM ? k : `${Math.floor(p.x / CLUSTER_PX)}:${Math.floor(p.y / CLUSTER_PX)}`;
    const g = cells.get(cell);
    if (g) {
      const n = g.members.length + members.length;
      g.lat = (g.lat * g.members.length + members[0].lat * members.length) / n;
      g.lng = (g.lng * g.members.length + members[0].lng * members.length) / n;
      g.members.push(...members);
    } else {
      cells.set(cell, { key: cell, lat: members[0].lat, lng: members[0].lng, members: [...members] });
    }
  }
  return [...cells.values()];
}

function Tiles({ onError }: { onError?: () => void }) {
  const counts = useRef({ ok: 0, error: 0 });
  return (
    <TileLayer
      url={tileUrl()}
      attribution={TILE_ATTRIBUTION}
      maxZoom={MAX_ZOOM}
      eventHandlers={{
        tileload: () => {
          counts.current.ok += 1;
        },
        tileerror: () => {
          counts.current.error += 1;
          if (counts.current.ok === 0 && counts.current.error === 2) onError?.();
        },
      }}
    />
  );
}

function ViewEvents({ onView, onClick }: { onView: (v: ViewBounds) => void; onClick?: (lat: number, lng: number) => void }) {
  const timer = useRef<number | undefined>(undefined);
  const map = useMapEvents({
    moveend() {
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => {
        const b = map.getBounds();
        onView({ north: b.getNorth(), south: b.getSouth(), east: b.getEast(), west: b.getWest(), zoom: map.getZoom() });
      }, MOVE_DEBOUNCE_MS);
    },
    click(event) {
      onClick?.(event.latlng.lat, event.latlng.lng);
    },
  });
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return null;
}

function SizeWatcher() {
  const map = useMap();
  useEffect(() => {
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => map.invalidateSize());
    observer.observe(map.getContainer());
    return () => observer.disconnect();
  }, [map]);
  return null;
}

/** Programmatic moves requested by the page (seq changes only). */
function Commands({
  fit,
  focus,
  circle,
  box,
}: {
  fit: { seq: number; markers: SearchMarker[] } | null;
  focus: { seq: number; lat: number; lng: number } | null;
  circle: { seq: number; lat: number; lng: number; meters: number } | null;
  box: { seq: number; north: number; south: number; east: number; west: number } | null;
}) {
  const map = useMap();
  useEffect(() => {
    if (!fit || fit.markers.length === 0) return;
    const bounds = L.latLngBounds(fit.markers.map((m) => [m.lat, m.lng] as [number, number]));
    map.fitBounds(bounds, { padding: [48, 48], maxZoom: 15 });
  }, [fit?.seq, map]);
  useEffect(() => {
    if (!focus) return;
    map.setView([focus.lat, focus.lng], Math.max(map.getZoom(), 15), { animate: true });
  }, [focus?.seq, map]);
  useEffect(() => {
    if (!circle) return;
    map.fitBounds(L.latLng(circle.lat, circle.lng).toBounds(circle.meters * 2.2));
  }, [circle?.seq, map]);
  useEffect(() => {
    if (!box) return;
    map.fitBounds(L.latLngBounds([box.south, box.west], [box.north, box.east]));
  }, [box?.seq, map]);
  return null;
}


// Leaflet handles Enter on a marker only when it has a popup, and ours have
// none: Enter and Space (as for any button) trigger the click here. The icon
// element survives icon updates, so the listener is attached once per element.
export function keyActivates(e: L.LeafletEvent) {
  const marker = e.target as L.Marker;
  const el = marker.getElement();
  if (!el || el.dataset.keyActivates) return;
  el.dataset.keyActivates = '1';
  el.addEventListener('keydown', (event) => {
    if (event.key !== ' ' && event.key !== 'Enter') return;
    event.preventDefault();
    marker.fire('click', { originalEvent: event });
  });
}

const isKeyboard = (e: L.LeafletEvent) =>
  (e as L.LeafletMouseEvent).originalEvent instanceof KeyboardEvent;

function MarkerLayer({
  markers,
  activeId,
  onSelect,
}: {
  markers: SearchMarker[];
  activeId: string | null;
  onSelect: (ids: string[], viaKeyboard: boolean) => void;
}) {
  const map = useMap();
  const [zoomTick, setZoomTick] = useState(0);
  useMapEvents({ zoomend: () => setZoomTick((t) => t + 1) });
  const groups = useMemo(() => groupMarkers(map, markers), [map, markers, zoomTick]);
  return (
    <>
      {groups.map((g) => {
        const first = g.members[0];
        const sameSpot = g.members.every((m) => m.lat === first.lat && m.lng === first.lng);
        if (g.members.length === 1 || sameSpot) {
          const active = g.members.some((m) => m.id === activeId);
          const label =
            g.members.length === 1
              ? first.title
              : `Aynı konumda ${g.members.length} kayıt: ${g.members.map((m) => m.title).join(', ')}`;
          return (
            <Marker
              key={g.key + g.members.map((m) => m.id).join()}
              position={[first.lat, first.lng]}
              icon={priceIcon(first.label, active, g.members.length)}
              zIndexOffset={active ? 1000 : 0}
              keyboard
              title={`${first.label ? first.label + ' · ' : ''}${label}`}
              alt={label}
              eventHandlers={{
                add: keyActivates,
                click: (e) => onSelect(g.members.map((m) => m.id), isKeyboard(e)),
              }}
            />
          );
        }
        return (
          <Marker
            key={g.key}
            position={[g.lat, g.lng]}
            icon={clusterIcon(g.members.length)}
            keyboard
            title={`${g.members.length} kayıt, yakınlaştırmak için seçin`}
            alt={`${g.members.length} kayıt`}
            eventHandlers={{
              add: keyActivates,
              click: (e) => {
                if (map.getZoom() >= MAX_ZOOM - 1) return onSelect(g.members.map((m) => m.id), isKeyboard(e));
                const bounds = L.latLngBounds(g.members.map((m) => [m.lat, m.lng] as [number, number]));
                map.fitBounds(bounds, { padding: [56, 56], maxZoom: MAX_ZOOM });
              },
            }}
          />
        );
      })}
    </>
  );
}

export function MapSearchCanvas({
  initialView,
  markers,
  activeId,
  onSelect,
  onView,
  onMapClick,
  radius,
  fit,
  focus,
  circleFocus,
  boxFocus = null,
  onTileError,
  label,
}: {
  initialView: InitialView;
  markers: SearchMarker[];
  activeId: string | null;
  onSelect: (ids: string[], viaKeyboard: boolean) => void;
  onView: (view: ViewBounds) => void;
  onMapClick?: (lat: number, lng: number) => void;
  radius: { lat: number; lng: number; meters: number } | null;
  fit: { seq: number; markers: SearchMarker[] } | null;
  focus: { seq: number; lat: number; lng: number } | null;
  circleFocus: { seq: number; lat: number; lng: number; meters: number } | null;
  boxFocus?: { seq: number; north: number; south: number; east: number; west: number } | null;
  onTileError?: () => void;
  label: string;
}) {
  const start = useMemo(
    () =>
      initialView.kind === 'bounds'
        ? { bounds: L.latLngBounds([initialView.south, initialView.west], [initialView.north, initialView.east]) }
        : { center: [initialView.lat, initialView.lng] as [number, number], zoom: initialView.zoom },
    // The initial view is read once; later moves come from the user or Commands.
    [],
  );
  return (
    <MapContainer
      {...start}
      maxZoom={MAX_ZOOM}
      minZoom={4}
      scrollWheelZoom
      className="h-full w-full"
      aria-label={label}
    >
      <Tiles onError={onTileError} />
      <SizeWatcher />
      <ViewEvents onView={onView} onClick={onMapClick} />
      <Commands fit={fit} focus={focus} circle={circleFocus} box={boxFocus} />
      {radius && (
        <>
          <Circle
            center={[radius.lat, radius.lng]}
            radius={radius.meters}
            pathOptions={{ color: 'hsl(170 32% 29%)', weight: 2, fillOpacity: 0.08 }}
            interactive={false}
          />
          <Marker position={[radius.lat, radius.lng]} icon={centerIcon} keyboard={false} interactive={false} />
        </>
      )}
      <MarkerLayer markers={markers} activeId={activeId} onSelect={onSelect} />
    </MapContainer>
  );
}
