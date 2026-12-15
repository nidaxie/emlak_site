import { AddressKind, GeocodeMatchLevel } from '../../generated/prisma/enums';
import { normalizeBuildingNo } from '../address/address-normalizer';
import type { ProviderPlace } from './providers/geocoding-provider';

export type Check = 'MATCH' | 'MISMATCH' | 'MISSING' | 'NOT_APPLICABLE';

export type CatalogNames = {
  province: string;
  district: string;
  neighborhood: string;
};

const FOLD: Record<string, string> = {
  ç: 'c',
  ğ: 'g',
  ı: 'i',
  ö: 'o',
  ş: 's',
  ü: 'u',
  â: 'a',
  î: 'i',
  û: 'u',
};
const SUFFIX =
  /\b(mahallesi|mahalle|mah|koyu|koy|merkez|belediyesi|ilcesi|ili|caddesi|cadde|cad|cd|sokagi|sokak|sk|bulvari|bulvar|blv)\b\.?/g;

// Comparison key for provider vs catalog names only (never stored): case,
// Turkish letters and administrative suffixes are folded.
export function compareKey(value: string | null | undefined) {
  if (!value) return '';
  return value
    .toLocaleLowerCase('tr-TR')
    .normalize('NFC')
    .replace(/[çğıöşüâîû]/g, (c) => FOLD[c] ?? c)
    .replace(/i̇/g, 'i')
    .replace(SUFFIX, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

const same = (a: string | null | undefined, b: string | null | undefined) =>
  !!a && !!b && compareKey(a) === compareKey(b);

// Turkey field mapping measured in the FAZ 5.1 live run (200 top results):
// county = province (200/200), city = district or province, suburb/quarter =
// neighbourhood (often missing), district rarely present. An absent field is
// MISSING, never a mismatch.
export function adminChecks(place: ProviderPlace, names: CatalogNames) {
  const province: Check = [place.county, place.city, place.state].some((v) =>
    same(v, names.province),
  )
    ? 'MATCH'
    : place.county
      ? 'MISMATCH'
      : 'MISSING';

  let district: Check;
  if (
    [place.city, place.district, place.county, place.suburb].some((v) =>
      same(v, names.district),
    )
  ) {
    district = 'MATCH';
  } else if (
    compareKey(place.addressLine2)
      .split(' ')
      .join(' ')
      .includes(compareKey(names.district))
  ) {
    district = 'MATCH';
  } else if (!place.city || same(place.city, names.province)) {
    district = 'MISSING';
  } else {
    district = 'MISMATCH';
  }

  const hood = [place.suburb, place.quarter, place.village, place.district];
  const neighborhood: Check = hood.some((v) => same(v, names.neighborhood))
    ? 'MATCH'
    : hood.some(Boolean)
      ? 'MISMATCH'
      : 'MISSING';

  return { province, district, neighborhood };
}

export function buildingCheck(
  place: ProviderPlace,
  buildingNo: string | null,
): Check {
  if (!buildingNo) return 'NOT_APPLICABLE';
  if (!place.housenumber) return 'MISSING';
  return normalizeBuildingNo(place.housenumber) ===
    normalizeBuildingNo(buildingNo)
    ? 'MATCH'
    : 'MISMATCH';
}

// FAZ 5.1 live run: Geoapify echoes the requested house number on a
// synthetic point when it has no building data (NEG-02: a non-existent
// "Mevlana Caddesi 987" came back as building 987). Those results had
// rank.confidence_building_level = 0 and lay 938–1577 m from the reference
// where one existed. A number match counts as BUILDING only with building
// level evidence (> 0); otherwise the point is treated as street level.
// Even then it is only a candidate: KON-01 matched number and street with
// confidence 1 and was another building 927 m away, so the user confirms.
export function hasBuildingEvidence(place: ProviderPlace) {
  return (place.confidenceBuilding ?? 0) > 0;
}

export function matchLevel(
  place: ProviderPlace,
  building: Check,
): GeocodeMatchLevel {
  if (building === 'MATCH') {
    return hasBuildingEvidence(place)
      ? GeocodeMatchLevel.BUILDING
      : GeocodeMatchLevel.STREET;
  }
  switch (place.resultType) {
    case 'street':
      return GeocodeMatchLevel.STREET;
    case 'suburb':
    case 'district':
    case 'quarter':
    case 'village':
    case 'postcode':
      return GeocodeMatchLevel.NEIGHBORHOOD;
    case 'city':
    case 'county':
      return GeocodeMatchLevel.DISTRICT;
    default:
      return GeocodeMatchLevel.OTHER;
  }
}

export type AnalysedPlace = {
  place: ProviderPlace;
  level: GeocodeMatchLevel;
  checks: ReturnType<typeof adminChecks> & { buildingNo: Check };
  // Wrong country or explicitly wrong province/district.
  rejected: boolean;
  // A user may confirm it as the exact point (building level, number match).
  confirmable: boolean;
};

export function analysePlace(
  place: ProviderPlace,
  names: CatalogNames,
  kind: AddressKind | null,
  buildingNo: string | null,
): AnalysedPlace {
  const admin = adminChecks(place, names);
  const buildingNoCheck = buildingCheck(place, buildingNo);
  const level = matchLevel(place, buildingNoCheck);
  const rejected =
    place.countryCode !== 'tr' ||
    admin.province === 'MISMATCH' ||
    admin.district === 'MISMATCH';
  return {
    place,
    level,
    checks: { ...admin, buildingNo: buildingNoCheck },
    rejected,
    confirmable:
      !rejected &&
      kind === AddressKind.BUILDING &&
      level === GeocodeMatchLevel.BUILDING,
  };
}

export const AMBIGUOUS_DISTANCE_M = 300;

export function distanceM(
  a: { lat: number; lon: number },
  b: { lat: number; lon: number },
) {
  const R = 6_371_008.8;
  const rad = (d: number) => (d * Math.PI) / 180;
  const h =
    Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
    Math.cos(rad(a.lat)) *
      Math.cos(rad(b.lat)) *
      Math.sin(rad(b.lon - a.lon) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
