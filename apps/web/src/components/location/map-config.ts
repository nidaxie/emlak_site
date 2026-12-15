// Map tile settings shared by the confirm map and the public view map.
// No Leaflet import here: this file is part of the main bundle, the maps
// themselves are lazy-loaded chunks.

// Browser tile key: visible to visitors by design. Restrict it to the site
// origin in the Geoapify panel. The backend geocoding key never reaches the
// browser bundle.
const TILE_KEY = (import.meta.env.VITE_GEOAPIFY_TILE_KEY ?? '').trim();

// Positron: a light, low-contrast base that keeps streets, house numbers and
// building outlines readable at zoom 17–19 and suits the cream/green theme.
export const TILE_STYLE = 'positron';

// Test/dev only: a local tile fixture server (e.g. http://localhost:3104/{z}/{x}/{y}.png)
// so browser acceptance never spends the Geoapify quota. Unset in production.
const TILE_URL_OVERRIDE = (import.meta.env.VITE_MAP_TILE_URL_TEMPLATE ?? '').trim();

export const tilesConfigured = TILE_KEY.length > 0 || TILE_URL_OVERRIDE.length > 0;

export function tileUrl() {
  if (TILE_URL_OVERRIDE) return TILE_URL_OVERRIDE;
  if (TILE_KEY) {
    return `https://maps.geoapify.com/v1/tile/${TILE_STYLE}/{z}/{x}/{y}{r}.png?apiKey=${encodeURIComponent(TILE_KEY)}`;
  }
  return 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';
}

export const TILE_ATTRIBUTION =
  '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> katkıda bulunanlar · <a href="https://www.geoapify.com/" target="_blank" rel="noreferrer">Geoapify</a>';

export const MAX_ZOOM = 19;

/** Whole-country view used only to open the map; never a stored location. */
export const TURKEY_VIEW = { latitude: 39.0, longitude: 35.2, zoom: 6 } as const;

export function zoomFor(level: string | null | undefined) {
  switch (level) {
    case 'BUILDING':
      return 18;
    case 'STREET':
      return 17;
    case 'NEIGHBORHOOD':
      return 15;
    case 'DISTRICT':
      return 13;
    default:
      return 12;
  }
}

export function externalMapLinks(latitude: number, longitude: number) {
  const point = `${latitude.toFixed(6)},${longitude.toFixed(6)}`;
  return {
    open: `https://www.openstreetmap.org/?mlat=${latitude.toFixed(6)}&mlon=${longitude.toFixed(6)}#map=18/${point.replace(',', '/')}`,
    directions: `https://www.google.com/maps/dir/?api=1&destination=${point}`,
  };
}
