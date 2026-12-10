import { GeoException } from './geocoding-errors';

export type Coordinates = { latitude: number; longitude: number };

// Parses and checks a coordinate pair: both present, finite, within range,
// not (0,0), rounded to the 6 decimals the database keeps.
export function parseCoordinates(
  latitude: unknown,
  longitude: unknown,
): Coordinates {
  const lat = typeof latitude === 'string' ? Number(latitude) : latitude;
  const lon = typeof longitude === 'string' ? Number(longitude) : longitude;
  if (
    typeof lat !== 'number' ||
    typeof lon !== 'number' ||
    !Number.isFinite(lat) ||
    !Number.isFinite(lon) ||
    lat < -90 ||
    lat > 90 ||
    lon < -180 ||
    lon > 180 ||
    (lat === 0 && lon === 0)
  ) {
    throw new GeoException('INVALID_COORDINATES');
  }
  const round = (value: number) => Math.round(value * 1e6) / 1e6;
  return { latitude: round(lat), longitude: round(lon) };
}

// Quick pre-check only; the boundary polygon decides.
export function inTurkeyBox({ latitude, longitude }: Coordinates) {
  return (
    latitude >= 35.3 &&
    latitude <= 42.6 &&
    longitude >= 25.3 &&
    longitude <= 45.2
  );
}
