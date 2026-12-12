import { queryString, request } from '@/lib/api-client';

// PAKET 3 public map search. The filters are the same ones the list pages
// send; only the area (bbox and/or radius) is added.

export type MapArea =
  | { kind: 'bbox'; north: number; south: number; east: number; west: number }
  | { kind: 'radius'; lat: number; lng: number; meters: number };

export const RADIUS_OPTIONS = [500, 1000, 3000, 5000, 10000] as const;

/** Whole country (fits the API's 12° × 24° span limit). */
export const TURKEY_BBOX: MapArea = { kind: 'bbox', north: 42.2, south: 35.7, east: 44.9, west: 25.6 };

export interface PropertyMapMarker {
  id: string;
  title: string | null;
  listingType: 'SALE' | 'RENT' | null;
  propertyType: string | null;
  price: string | null;
  currency: string | null;
  latitude: string;
  longitude: string;
  rooms: number | null;
  livingRooms: number | null;
  grossAreaM2: string | null;
  city: string | null;
  district: string | null;
  neighborhood: string | null;
  projectId: string | null;
  coverImageUrl: string | null;
  distanceM: number | null;
}

export interface ProjectMapMarker {
  id: string;
  name: string | null;
  projectType: string | null;
  constructionStatus: string | null;
  startingPrice: string | null;
  currency: string | null;
  totalUnits: number | null;
  deliveryDate: string | null;
  latitude: string;
  longitude: string;
  city: string | null;
  district: string | null;
  neighborhood: string | null;
  coverImageUrl: string | null;
  developerName: string | null;
  distanceM: number | null;
}

export interface MapSearchResponse<T> {
  items: T[];
  total: number;
  returned: number;
  limit: number;
  /** More records match than are shown (marker limit or candidate cap). */
  limited: boolean;
  totalIsLowerBound: boolean;
}

export type AreaBounds =
  | { level: 'CITY' | 'DISTRICT'; north: number; south: number; east: number; west: number }
  | { level: null };

function areaParams(area: MapArea) {
  return area.kind === 'bbox'
    ? { north: area.north, south: area.south, east: area.east, west: area.west }
    : { centerLat: area.lat, centerLng: area.lng, radius: area.meters, mapSort: 'distance' };
}

export const mapSearchService = {
  properties: (filters: Record<string, string | number | undefined>, area: MapArea, signal?: AbortSignal) =>
    request<MapSearchResponse<PropertyMapMarker>>(
      `/properties/map${queryString({ ...filters, ...areaParams(area) })}`,
      { signal },
      { auth: 'optional' },
    ),
  projects: (filters: Record<string, string | number | undefined>, area: MapArea, signal?: AbortSignal) =>
    request<MapSearchResponse<ProjectMapMarker>>(
      `/projects/map${queryString({ ...filters, ...areaParams(area) })}`,
      { signal },
      { auth: 'optional' },
    ),
  areaBounds: (city: string, district?: string, signal?: AbortSignal) =>
    request<AreaBounds>(`/locations/area-bounds${queryString({ city, district })}`, { signal }),
};

// ---- URL state -------------------------------------------------------------

const round = (value: number) => Math.round(value * 1e5) / 1e5;

/** Reads the area from `bbox=w,s,e,n` or `center=lat,lng&radius=m`. */
export function areaFromParams(params: Record<string, string>): MapArea | null {
  if (params.center && params.radius) {
    const [lat, lng] = params.center.split(',').map(Number);
    const meters = Number(params.radius);
    if (Number.isFinite(lat) && Number.isFinite(lng) && (RADIUS_OPTIONS as readonly number[]).includes(meters)) {
      return { kind: 'radius', lat, lng, meters };
    }
  }
  if (params.bbox) {
    const [west, south, east, north] = params.bbox.split(',').map(Number);
    if ([west, south, east, north].every(Number.isFinite) && north > south && east > west && north - south <= 12 && east - west <= 24) {
      return { kind: 'bbox', north, south, east, west };
    }
  }
  return null;
}

export function areaToParams(area: MapArea | null): Record<string, string> {
  if (!area) return {};
  return area.kind === 'bbox'
    ? { bbox: [area.west, area.south, area.east, area.north].map(round).join(',') }
    : { center: `${round(area.lat)},${round(area.lng)}`, radius: String(area.meters) };
}

export const MAP_PARAM_KEYS = ['view', 'bbox', 'center', 'radius'] as const;
export const MAP_AREA_KEYS: string[] = ['bbox', 'center', 'radius'];

// ---- Marker labels ---------------------------------------------------------

const currencySuffix = (currency: string | null) =>
  !currency || currency === 'TRY' ? 'TL' : currency === 'USD' ? 'USD' : currency === 'EUR' ? 'EUR' : currency;

/** "4,85 Mn TL", "850.000 TL", "16.500 TL/ay". */
export function shortPrice(value: string | null, currency: string | null, rent = false) {
  const amount = value === null ? NaN : Number(value);
  if (!Number.isFinite(amount) || amount <= 0) return null;
  const unit = currencySuffix(currency);
  if (rent) return `${Math.round(amount).toLocaleString('tr-TR')} ${unit}/ay`;
  if (amount >= 1_000_000) {
    const millions = amount / 1_000_000;
    return `${millions.toLocaleString('tr-TR', { maximumFractionDigits: millions >= 100 ? 0 : 2 })} Mn ${unit}`;
  }
  return `${Math.round(amount).toLocaleString('tr-TR')} ${unit}`;
}

export function distanceText(meters: number | null) {
  if (meters === null) return null;
  return meters < 1000 ? `${meters} m` : `${(meters / 1000).toLocaleString('tr-TR', { maximumFractionDigits: 1 })} km`;
}

export function radiusText(meters: number) {
  return meters < 1000 ? `${meters} m` : `${meters / 1000} km`;
}
