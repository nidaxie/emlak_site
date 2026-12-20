import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { ExternalLink, MapPin, Navigation } from 'lucide-react';
import { externalMapLinks, tilesConfigured } from './map-config';
import type { TileState } from './leaflet-maps';

const LocationViewMap = lazy(() => import('./leaflet-maps').then((m) => ({ default: m.LocationViewMap })));

/** Mounts children only once the box is near the viewport (saves tiles). */
function useNearViewport<T extends Element>() {
  const ref = useRef<T | null>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const node = ref.current;
    if (!node || near) return;
    if (typeof IntersectionObserver === 'undefined') { setNear(true); return; }
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) { setNear(true); observer.disconnect(); }
    }, { rootMargin: '200px' });
    observer.observe(node);
    return () => observer.disconnect();
  }, [near]);
  return { ref, near };
}

/**
 * Public "Konum" section of a listing or project. Shows the stored,
 * confirmed coordinates the public API returns (null otherwise); never
 * geocodes, never offsets or approximates the point.
 */
export function LocationViewSection({
  latitude,
  longitude,
  address,
  area,
  markerLabel,
  testId,
  className = 'mt-10',
}: {
  latitude: string | null | undefined;
  longitude: string | null | undefined;
  address: string | null | undefined;
  area: string;
  markerLabel: string;
  testId: string;
  /** Sekme içinde üst boşluk gerekmez. */
  className?: string;
}) {
  const lat = latitude === null || latitude === undefined ? NaN : Number(latitude);
  const lng = longitude === null || longitude === undefined ? NaN : Number(longitude);
  const hasPoint = Number.isFinite(lat) && Number.isFinite(lng);
  const { ref, near } = useNearViewport<HTMLDivElement>();
  const [tiles, setTiles] = useState<TileState>('loading');
  const links = hasPoint ? externalMapLinks(lat, lng) : null;

  return (
    <section className={className} aria-labelledby={`${testId}-title`} data-testid={testId}>
      <h2 id={`${testId}-title`} className="font-display text-2xl font-bold">Konum</h2>
      <p className="mt-2 flex items-start gap-2 text-sm text-muted-foreground" data-testid={`${testId}-address`}>
        <MapPin size={16} className="mt-0.5 shrink-0 text-primary" aria-hidden="true" />
        <span className="[overflow-wrap:anywhere]">{address || area || 'Adres bilgisi paylaşılmamış.'}</span>
      </p>
      {!hasPoint ? (
        <p className="mt-3 rounded-xl bg-muted p-4 text-sm text-muted-foreground" data-testid={`${testId}-empty`}>
          Bu kayıt için doğrulanmış harita konumu bulunmuyor.
        </p>
      ) : (
        <>
          <div ref={ref} className="relative mt-4 h-64 overflow-hidden rounded-2xl border border-border bg-muted sm:h-80" data-testid={`${testId}-map`}>
            {!tilesConfigured ? (
              <p className="grid h-full place-items-center p-4 text-center text-sm text-muted-foreground" data-testid={`${testId}-map-unavailable`}>Harita şu anda gösterilemiyor.</p>
            ) : near ? (
              <Suspense fallback={<div className="h-full w-full animate-pulse bg-muted" aria-label="Harita yükleniyor" />}>
                <LocationViewMap point={{ latitude: lat, longitude: lng }} label={markerLabel} onTileState={setTiles} />
              </Suspense>
            ) : (
              <div className="h-full w-full bg-muted" aria-label="Harita yükleniyor" />
            )}
            {tilesConfigured && tiles === 'error' && (
              <p role="status" className="absolute inset-x-3 bottom-3 z-[500] rounded-lg bg-card/95 p-2 text-center text-xs font-semibold" data-testid={`${testId}-tile-error`}>Harita görüntüsü yüklenemedi. Konumu aşağıdaki bağlantılarla açabilirsiniz.</p>
            )}
          </div>
          <div className="mt-3 flex flex-wrap gap-3 text-sm font-semibold">
            <a href={links!.open} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-border px-4 text-primary hover:bg-secondary" data-testid={`${testId}-open`}><ExternalLink size={16} aria-hidden="true" />Haritada aç</a>
            <a href={links!.directions} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-border px-4 text-primary hover:bg-secondary" data-testid={`${testId}-directions`}><Navigation size={16} aria-hidden="true" />Yol tarifi al</a>
          </div>
          <p className="mt-2 text-xs text-muted-foreground">{markerLabel}, sahibinin haritada işaretleyip onayladığı noktadır; resmî tapu veya adres doğrulaması değildir.</p>
        </>
      )}
    </section>
  );
}
