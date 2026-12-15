import { BadRequestException } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client';
import {
  GeocodeMatchLevel,
  LocationSource,
  LocationStatus,
} from '../../generated/prisma/enums';
import { formatCoordinate } from '../properties/property-rules';
import { parseCoordinates } from './coordinates';
import { GeoException } from './geocoding-errors';
import { checkTurkeyBoundary } from './turkey-boundary.service';
import { locationPublishMode, LocationPublishMode } from './geocoding.config';

// Location confirmation columns shared by properties and projects.
export const locationStateSelect = {
  locationStatus: true,
  locationSource: true,
  geocodeProvider: true,
  geocodeMatchLevel: true,
  geocodeConfidence: true,
  geocodedAt: true,
  locationConfirmedAt: true,
  confirmedAddressFingerprint: true,
} as const;

export type LocationStateRow = {
  locationStatus?: LocationStatus;
  locationSource?: LocationSource | null;
  geocodeProvider?: string | null;
  geocodeMatchLevel?: GeocodeMatchLevel | null;
  geocodeConfidence?: Prisma.Decimal | null;
  geocodedAt?: Date | null;
  locationConfirmedAt?: Date | null;
  confirmedAddressFingerprint?: string | null;
};

type CoordinateRow = LocationStateRow & {
  addressKind?: unknown;
  addressFingerprint?: string | null;
  latitude: Prisma.Decimal | null;
  longitude: Prisma.Decimal | null;
};

// Confirmed for the address the record has now.
export function isLocationConfirmed(row: CoordinateRow) {
  return (
    row.locationStatus === LocationStatus.CONFIRMED &&
    !!row.confirmedAddressFingerprint &&
    row.confirmedAddressFingerprint === row.addressFingerprint &&
    row.latitude !== null &&
    row.longitude !== null
  );
}

// Coordinates a public visitor may see: only a location confirmed for the
// current address (Paket 2 removed the legacy exception — an unconfirmed
// point is never presented as the exact location, in any mode).
export function publicCoordinates(row: CoordinateRow) {
  const visible = isLocationConfirmed(row);
  return {
    latitude: visible ? formatCoordinate(row.latitude) : null,
    longitude: visible ? formatCoordinate(row.longitude) : null,
  };
}

// Owner/admin view of the confirmation state (no provider payload).
export function presentLocationState(row: CoordinateRow) {
  return {
    locationStatus: row.locationStatus ?? LocationStatus.UNVERIFIED,
    locationSource: row.locationSource ?? null,
    geocodeProvider: row.geocodeProvider ?? null,
    geocodeMatchLevel: row.geocodeMatchLevel ?? null,
    geocodeConfidence:
      row.geocodeConfidence === null || row.geocodeConfidence === undefined
        ? null
        : Number(row.geocodeConfidence),
    geocodedAt: row.geocodedAt ?? null,
    locationConfirmedAt: row.locationConfirmedAt ?? null,
    locationConfirmedForCurrentAddress: isLocationConfirmed(row),
  };
}

// Columns that drop a confirmation. With clearCoordinates the stale point is
// removed too (address changed on a structured record).
export function resetLocationData(clearCoordinates: boolean) {
  return {
    locationStatus: LocationStatus.UNVERIFIED,
    locationSource: null,
    geocodeProvider: null,
    geocodeMatchLevel: null,
    geocodeConfidence: null,
    geocodedAt: null,
    locationConfirmedAt: null,
    confirmedAddressFingerprint: null,
    ...(clearCoordinates ? { latitude: null, longitude: null } : {}),
  };
}

// Strict publication: a confirmed location for the current address.
export function assertLocationPublishable(
  row: CoordinateRow,
  mode: LocationPublishMode = locationPublishMode(),
) {
  if (mode === 'strict' && !isLocationConfirmed(row)) {
    throw new GeoException('LOCATION_CONFIRMATION_REQUIRED');
  }
}

// Strict mode: the address of a published record changes only together with
// a new confirmed location (PUT …/:id/location with `address`). A plain
// PATCH would leave a live listing with an address and no exact location.
export function assertPublishedAddressUnchanged(
  published: boolean,
  addressChanged: boolean,
  mode: LocationPublishMode = locationPublishMode(),
) {
  if (mode === 'strict' && published && addressChanged) {
    throw new GeoException('LOCATION_CONFIRMATION_REQUIRED', {
      message:
        'Yayındaki kaydın adresi yalnız konum onayıyla birlikte değiştirilebilir. Konumu haritada onaylayın.',
    });
  }
}

// In strict mode coordinates are written only by the location endpoints.
export function assertDirectCoordinateWriteAllowed(
  mode: LocationPublishMode = locationPublishMode(),
) {
  if (mode === 'strict') {
    throw new GeoException('LOCATION_CONFIRMATION_REQUIRED', {
      detail: 'coordinates are set through the location endpoint',
    });
  }
}

type CoordinateValue = Prisma.Decimal | string | number | null;

// Legacy direct coordinate writes (listing/project PATCH and draft save).
// Allowed only in legacy mode; the pair must be complete, in range, not
// (0,0) and not clearly outside Turkey. Such a point is never confirmed:
// returns the columns that drop any earlier confirmation.
export async function assertDirectCoordinates(
  db: Pick<Prisma.TransactionClient, '$queryRaw'>,
  data: { latitude?: unknown; longitude?: unknown },
  current: { latitude: CoordinateValue; longitude: CoordinateValue } | null,
) {
  if (data.latitude === undefined && data.longitude === undefined) return {};
  assertDirectCoordinateWriteAllowed();
  const latitude = (
    data.latitude !== undefined ? data.latitude : (current?.latitude ?? null)
  ) as CoordinateValue;
  const longitude = (
    data.longitude !== undefined ? data.longitude : (current?.longitude ?? null)
  ) as CoordinateValue;
  if ((latitude === null) !== (longitude === null)) {
    throw new BadRequestException(
      'latitude and longitude must be set together',
    );
  }
  if (latitude !== null && longitude !== null) {
    const point = parseCoordinates(String(latitude), String(longitude));
    const boundary = await checkTurkeyBoundary(db, point);
    if (boundary.status === 'OUTSIDE') {
      throw new GeoException('LOCATION_OUTSIDE_TURKEY');
    }
  }
  return resetLocationData(false);
}
