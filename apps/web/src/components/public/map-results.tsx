import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Link } from 'wouter';
import { Crosshair, Home, List, Loader2, MapPin, RefreshCw, X } from 'lucide-react';
import { fileUrl } from '@/lib/api-client';
import { isMockDataEnabled } from '@/lib/data-mode';
import { tilesConfigured } from '@/components/location/map-config';
import {
  RADIUS_OPTIONS,
  TURKEY_BBOX,
  areaFromParams,
  areaToParams,
  distanceText,
  mapSearchService,
  radiusText,
  shortPrice,
  type MapArea,
  type MapSearchResponse,
  type ProjectMapMarker,
  type PropertyMapMarker,
} from '@/services/map-search';
import type { InitialView, SearchMarker, ViewBounds } from '@/components/location/map-search-canvas';

const MapSearchCanvas = lazy(() =>
  import('@/components/location/map-search-canvas').then((m) => ({ default: m.MapSearchCanvas })),
);

type Kind = 'property' | 'project';
type Row = {
  id: string;
  href: string;
  title: string;
  label: string | null;
  place: string;
  facts: string;
  image: string | null;
  distance: string | null;
  lat: number;
  lng: number;
};

const typeLabel: Record<string, string> = {
  APARTMENT: 'Daire', HOUSE: 'Müstakil ev', VILLA: 'Villa', LAND: 'Arsa', WORKPLACE: 'İş yeri',
};

function toRows(kind: Kind, data: MapSearchResponse<PropertyMapMarker | ProjectMapMarker> | undefined): Row[] {
  if (!data) return [];
  return data.items.flatMap((item) => {
    const lat = Number(item.latitude);
    const lng = Number(item.longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return [];
    const place = [item.neighborhood, item.district, item.city].filter(Boolean).join(', ');
    if (kind === 'property') {
      const p = item as PropertyMapMarker;
      const rooms = p.rooms !== null ? `${p.rooms}+${p.livingRooms ?? 0}` : null;
      const area = p.grossAreaM2 ? `${Number(p.grossAreaM2).toLocaleString('tr-TR')} m²` : null;
      return [{
        id: p.id,
        href: `/ilan/${p.id}`,
        title: p.title ?? 'İlan',
        label: shortPrice(p.price, p.currency, p.listingType === 'RENT'),
        place,
        facts: [p.listingType === 'RENT' ? 'Kiralık' : 'Satılık', p.propertyType ? typeLabel[p.propertyType] ?? null : null, rooms, area]
          .filter(Boolean).join(' · '),
        image: fileUrl(p.coverImageUrl),
        distance: distanceText(p.distanceM),
        lat, lng,
      }];
    }
    const j = item as ProjectMapMarker;
    const price = shortPrice(j.startingPrice, j.currency);
    return [{
      id: j.id,
      href: `/konut-projesi/${encodeURIComponent(j.id)}`,
      title: j.name ?? 'Konut projesi',
      label: price ? `${price}’den` : 'Proje',
      place,
      facts: [j.developerName, j.totalUnits ? `${j.totalUnits} konut` : null].filter(Boolean).join(' · '),
      image: fileUrl(j.coverImageUrl),
      distance: distanceText(j.distanceM),
      lat, lng,
    }];
  });
}

function sameArea(a: MapArea | null, b: MapArea | null) {
  return JSON.stringify(areaToParams(a)) === JSON.stringify(areaToParams(b));
}

export function MapResults({
  kind,
  filters,
  params,
  onAreaChange,
  onShowList,
}: {
  kind: Kind;
  /** The same API filters the list view sends (no page). */
  filters: Record<string, string | number | undefined>;
  /** Current URL parameters. */
  params: Record<string, string>;
  /** Writes the area to the URL (history replace). */
  onAreaChange: (area: Record<string, string>) => void;
  onShowList: () => void;
}) {
  const noun = kind === 'property' ? 'ilan' : 'proje';
  const urlArea = useMemo(() => areaFromParams(params), [params.bbox, params.center, params.radius]);
  const city = params.city ?? '';
  const district = params.district ?? '';

  // ---- start view: URL → district/neighbourhood → city → results → Turkey
  const bounds = useQuery({
    queryKey: ['area-bounds', city, district],
    queryFn: ({ signal }) => mapSearchService.areaBounds(city, district || undefined, signal),
    enabled: !urlArea && !!city && !isMockDataEnabled,
    staleTime: Infinity,
    retry: false,
  });
  const start = useMemo<{ view: InitialView; area: MapArea; fitResults: boolean } | null>(() => {
    if (urlArea) {
      if (urlArea.kind === 'bbox') {
        const { north, south, east, west } = urlArea;
        return { view: { kind: 'bounds', north, south, east, west }, area: urlArea, fitResults: false };
      }
      const d = urlArea.meters / 111_320;
      return {
        view: { kind: 'bounds', north: urlArea.lat + d, south: urlArea.lat - d, east: urlArea.lng + d * 1.3, west: urlArea.lng - d * 1.3 },
        area: urlArea,
        fitResults: false,
      };
    }
    if (city && bounds.isPending) return null;
    if (bounds.data && bounds.data.level) {
      const { north, south, east, west } = bounds.data;
      return { view: { kind: 'bounds', north, south, east, west }, area: { kind: 'bbox', north, south, east, west }, fitResults: false };
    }
    const t = TURKEY_BBOX as Extract<MapArea, { kind: 'bbox' }>;
    return { view: { kind: 'bounds', north: t.north, south: t.south, east: t.east, west: t.west }, area: TURKEY_BBOX, fitResults: true };
  }, [urlArea, city, bounds.isPending, bounds.data]);

  const [area, setArea] = useState<MapArea | null>(null);
  const [fitPending, setFitPending] = useState(false);
  useEffect(() => {
    if (!start || area) return;
    setArea(start.area);
    setFitPending(start.fitResults);
  }, [start, area]);

  const radius = area?.kind === 'radius' ? area : null;
  const [autoSearch, setAutoSearch] = useState(true);
  const [pendingView, setPendingView] = useState<ViewBounds | null>(null);
  const lastView = useRef<ViewBounds | null>(null);

  const results = useQuery<MapSearchResponse<PropertyMapMarker | ProjectMapMarker>>({
    // Under the public catalog prefixes that every listing/project mutation
    // already invalidates (['properties'] for listings, ['pub'] for
    // projects), so map markers refresh with the lists in the same session.
    queryKey: [kind === 'property' ? 'properties' : 'pub', 'map', filters, area && areaToParams(area)],
    queryFn: ({ signal }) =>
      kind === 'property'
        ? mapSearchService.properties(filters, area!, signal) as Promise<MapSearchResponse<PropertyMapMarker | ProjectMapMarker>>
        : mapSearchService.projects(filters, area!, signal) as Promise<MapSearchResponse<PropertyMapMarker | ProjectMapMarker>>,
    enabled: !!area && !isMockDataEnabled,
    // Keep old markers while the next area loads; a superseded request is
    // aborted and its response is never shown (the key no longer matches).
    placeholderData: keepPreviousData,
    staleTime: 30_000,
  });
  const rows = useMemo(() => toRows(kind, results.data), [kind, results.data]);
  const markers = useMemo<SearchMarker[]>(
    () => rows.map((r) => ({ id: r.id, lat: r.lat, lng: r.lng, label: r.label, title: r.title })),
    [rows],
  );

  // ---- programmatic map moves
  const seq = useRef(0);
  const [fit, setFit] = useState<{ seq: number; markers: SearchMarker[] } | null>(null);
  const [focus, setFocus] = useState<{ seq: number; lat: number; lng: number } | null>(null);
  const [circleFocus, setCircleFocus] = useState<{ seq: number; lat: number; lng: number; meters: number } | null>(null);
  const [boxFocus, setBoxFocus] = useState<{ seq: number; north: number; south: number; east: number; west: number } | null>(null);
  // Back/forward: an area in the URL that differs from the shown one moves the map.
  useEffect(() => {
    if (!urlArea) {
      // The area was removed from the URL (edited by hand): drop a radius.
      if (area?.kind === 'radius' && start) {
        setArea(start.area);
        if (start.area.kind === 'bbox') setBoxFocus({ seq: ++seq.current, ...start.area });
      }
      return;
    }
    if (!area || sameArea(urlArea, area)) return;
    setArea(urlArea);
    if (urlArea.kind === 'bbox') setBoxFocus({ seq: ++seq.current, ...urlArea });
    else setCircleFocus({ seq: ++seq.current, lat: urlArea.lat, lng: urlArea.lng, meters: urlArea.meters });
  }, [urlArea]);
  useEffect(() => {
    if (!fitPending || results.isPlaceholderData || !results.data) return;
    setFitPending(false);
    if (markers.length) setFit({ seq: ++seq.current, markers });
  }, [fitPending, results.data, results.isPlaceholderData, markers]);

  const commit = useCallback(
    (next: MapArea) => {
      setArea(next);
      onAreaChange(areaToParams(next));
    },
    [onAreaChange],
  );

  const onView = useCallback(
    (view: ViewBounds) => {
      lastView.current = view;
      if (radius) return; // radius search ignores panning
      const next: MapArea = { kind: 'bbox', north: view.north, south: view.south, east: view.east, west: view.west };
      if (view.north - view.south > 12 || view.east - view.west > 24) {
        setPendingView(null);
        return;
      }
      if (fitPending) return;
      if (autoSearch) {
        setPendingView(null);
        if (!sameArea(next, area)) commit(next);
      } else {
        setPendingView(view);
      }
    },
    [radius, autoSearch, area, commit, fitPending],
  );

  const searchHere = () => {
    const v = pendingView ?? lastView.current;
    if (!v) return;
    setPendingView(null);
    commit({ kind: 'bbox', north: v.north, south: v.south, east: v.east, west: v.west });
  };

  const startRadius = (meters: number) => {
    const v = lastView.current;
    const center = radius
      ? { lat: radius.lat, lng: radius.lng }
      : v
        ? { lat: (v.north + v.south) / 2, lng: (v.east + v.west) / 2 }
        : area?.kind === 'bbox'
          ? { lat: (area.north + area.south) / 2, lng: (area.east + area.west) / 2 }
          : null;
    if (!center) return;
    const next: MapArea = { kind: 'radius', ...center, meters };
    commit(next);
    setCircleFocus({ seq: ++seq.current, ...center, meters });
  };
  const clearRadius = () => {
    const v = lastView.current;
    if (v) commit({ kind: 'bbox', north: v.north, south: v.south, east: v.east, west: v.west });
  };
  const onMapClick = radius
    ? (lat: number, lng: number) => commit({ kind: 'radius', lat, lng, meters: radius.meters })
    : undefined;

  // ---- selection: marker ↔ list
  const [selected, setSelected] = useState<string[]>([]);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [hoverId, setHoverId] = useState<string | null>(null);
  const listRef = useRef<HTMLOListElement>(null);
  const selectedRows = selected.flatMap((id) => rows.filter((r) => r.id === id));
  const current = selectedRows[Math.min(selectedIndex, selectedRows.length - 1)] ?? null;
  useEffect(() => {
    // Drop a selection whose record left the result set.
    if (selected.length && selectedRows.length === 0) setSelected([]);
  }, [rows]);
  // Keyboard users land in the preview and return to the marker on close.
  const openerRef = useRef<HTMLElement | null>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const [focusPreview, setFocusPreview] = useState(0);
  useEffect(() => {
    if (focusPreview) closeRef.current?.focus();
  }, [focusPreview]);
  const closePreview = () => {
    setSelected([]);
    const opener = openerRef.current;
    openerRef.current = null;
    if (opener?.isConnected) opener.focus();
  };
  const selectFromMap = (ids: string[], viaKeyboard = false) => {
    setSelected(ids);
    setSelectedIndex(0);
    if (viaKeyboard) {
      openerRef.current = document.activeElement as HTMLElement | null;
      setFocusPreview((n) => n + 1);
    }
    const item = listRef.current?.querySelector<HTMLElement>(`[data-map-row="${CSS.escape(ids[0])}"]`);
    item?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  };
  const selectFromList = (row: Row) => {
    setSelected([row.id]);
    setSelectedIndex(0);
    setFocus({ seq: ++seq.current, lat: row.lat, lng: row.lng });
  };

  const [tileError, setTileError] = useState(false);

  if (isMockDataEnabled) {
    return (
      <div className="surface flex min-h-64 flex-col items-center justify-center px-6 py-12 text-center">
        <MapPin className="text-primary" />
        <p className="mt-3 text-sm text-muted-foreground">Harita araması gerçek API modunda çalışır.</p>
        <button type="button" className="mt-4 rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-white" onClick={onShowList}>Listeye dön</button>
      </div>
    );
  }

  const data = results.data;
  const where = radius ? `${radiusText(radius.meters)} çevresinde` : 'Bu alanda';
  const status = results.isError
    ? 'Harita sonuçları yüklenemedi.'
    : !data
      ? `${noun[0].toUpperCase()}${noun.slice(1)}lar aranıyor…`
      : data.total === 0 && data.totalIsLowerBound
        ? `Bu alan bu filtrelerle taranamayacak kadar yoğun; sonuç görmek için yakınlaştırın veya filtreleri daraltın.`
        : data.total === 0
        ? `${where} ${noun} bulunamadı.`
        : data.limited
          ? `${where} ${data.totalIsLowerBound ? 'en az ' : ''}${data.total.toLocaleString('tr-TR')} ${noun} var; haritada ${data.returned.toLocaleString('tr-TR')} tanesi gösteriliyor. Daha fazlası için yakınlaştırın veya filtreleri daraltın.`
          : `${where} ${data.total.toLocaleString('tr-TR')} ${noun} var.`;

  return (
    <div className="map-search" data-testid={`map-search-${kind}`}>
      <div className="map-search-toolbar" role="group" aria-label="Harita arama seçenekleri">
        <label className="map-search-check">
          <input type="checkbox" checked={autoSearch} disabled={!!radius} onChange={(e) => setAutoSearch(e.target.checked)} />
          Harita hareket ettikçe ara
        </label>
        <div className="map-search-radius">
          <Crosshair size={15} aria-hidden="true" />
          <label>
            <span className="sr-only">Yarıçap</span>
            <select
              aria-label="Yarıçapla ara"
              value={radius ? String(radius.meters) : ''}
              onChange={(e) => (e.target.value ? startRadius(Number(e.target.value)) : clearRadius())}
              data-testid="map-radius"
            >
              <option value="">Yarıçap yok</option>
              {RADIUS_OPTIONS.map((m) => <option key={m} value={m}>{radiusText(m)} çevresinde</option>)}
            </select>
          </label>
          {radius && (
            <button type="button" className="map-search-chip" onClick={clearRadius} aria-label="Yarıçap aramasını kaldır">
              <X size={13} /> Kaldır
            </button>
          )}
        </div>
        <p className="map-search-status" aria-live="polite" data-testid="map-status">
          {results.isFetching && <Loader2 size={14} className="mr-1 inline animate-spin" aria-hidden="true" />}
          {status}
        </p>
      </div>
      {radius && <p className="map-search-hint">Merkezi değiştirmek için haritada bir noktaya dokunun. Sonuçlar yakından uzağa sıralanır.</p>}

      <div className="map-search-layout">
        <div className="map-search-map">
          {!tilesConfigured ? (
            <div className="map-search-fallback">Harita altlığı yapılandırılmamış. Sonuçlar listede gösteriliyor.</div>
          ) : start && area ? (
            <Suspense fallback={<div className="map-search-fallback"><Loader2 className="animate-spin" /> Harita yükleniyor…</div>}>
              <MapSearchCanvas
                initialView={start.view}
                markers={markers}
                activeId={hoverId ?? current?.id ?? null}
                onSelect={selectFromMap}
                onView={onView}
                onMapClick={onMapClick}
                radius={radius}
                fit={fit}
                focus={focus}
                circleFocus={circleFocus}
                boxFocus={boxFocus}
                onTileError={() => setTileError(true)}
                label={`${noun === 'ilan' ? 'İlan' : 'Proje'} arama haritası. İşaretçiler fiyatı gösterir; aynı sonuçlar yandaki listede de bulunur.`}
              />
            </Suspense>
          ) : (
            <div className="map-search-fallback"><Loader2 className="animate-spin" /> Konum hazırlanıyor…</div>
          )}
          {tileError && <p className="map-search-tile-error" role="status">Harita görüntüsü yüklenemedi; sonuç listesi kullanılabilir.</p>}
          {pendingView && !radius && (
            <button type="button" className="map-search-here" onClick={searchHere} data-testid="map-search-here">
              <RefreshCw size={15} /> Bu bölgede ara
            </button>
          )}
          {current && (
            <div
              className="map-preview"
              role="dialog"
              aria-label={`${current.title} önizlemesi`}
              data-testid="map-preview"
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  event.stopPropagation();
                  closePreview();
                }
              }}
            >
              <button ref={closeRef} type="button" className="map-preview-close" aria-label="Önizlemeyi kapat" onClick={closePreview}><X size={16} /></button>
              <div className="map-preview-image">
                {current.image ? <img src={current.image} alt="" loading="lazy" /> : <Home size={28} aria-hidden="true" />}
              </div>
              <div className="min-w-0">
                {current.label && <p className="map-preview-price">{current.label}</p>}
                <Link href={current.href} className="map-preview-title">{current.title}</Link>
                <p className="map-preview-meta">{current.place}</p>
                {current.facts && <p className="map-preview-meta">{current.facts}</p>}
                {current.distance && <p className="map-preview-meta">Merkeze {current.distance}</p>}
                {selectedRows.length > 1 && (
                  <div className="map-preview-pager">
                    <span>Bu konumda {selectedRows.length} kayıt · {selectedIndex + 1}/{selectedRows.length}</span>
                    <button type="button" onClick={() => setSelectedIndex((i) => (i + selectedRows.length - 1) % selectedRows.length)} aria-label="Önceki kayıt">‹</button>
                    <button type="button" onClick={() => setSelectedIndex((i) => (i + 1) % selectedRows.length)} aria-label="Sonraki kayıt">›</button>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        <aside className="map-search-list" aria-label={`Haritadaki ${noun}lar`}>
          <div className="map-search-list-head">
            <span>{data ? `${data.returned.toLocaleString('tr-TR')} sonuç` : ' '}</span>
            <button type="button" onClick={onShowList}><List size={14} /> Liste görünümü</button>
          </div>
          {results.isError ? (
            <div className="p-4 text-sm">
              Sonuçlar yüklenemedi. <button type="button" className="font-semibold text-primary underline" onClick={() => void results.refetch()}>Tekrar dene</button>
            </div>
          ) : rows.length === 0 && data ? (
            <p className="p-4 text-sm text-muted-foreground">Haritayı kaydırın, uzaklaştırın veya filtreleri değiştirin.</p>
          ) : (
            <ol ref={listRef} className="map-search-rows">
              {rows.map((row) => {
                const active = current?.id === row.id || hoverId === row.id;
                return (
                  <li key={row.id} data-map-row={row.id} className={active ? 'is-active' : undefined}
                    onMouseEnter={() => setHoverId(row.id)} onMouseLeave={() => setHoverId(null)}>
                    <button type="button" className="map-row-focus" onClick={() => selectFromList(row)}
                      onFocus={() => setHoverId(row.id)} onBlur={() => setHoverId(null)}
                      aria-label={`${row.title} haritada göster`}>
                      <MapPin size={15} aria-hidden="true" />
                    </button>
                    <div className="min-w-0 flex-1">
                      <Link href={row.href} className="map-row-title">{row.title}</Link>
                      <p className="map-row-meta">{[row.label, row.distance].filter(Boolean).join(' · ')}</p>
                      <p className="map-row-meta">{row.place}</p>
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
        </aside>
      </div>
    </div>
  );
}
