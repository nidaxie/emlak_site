// Provider-neutral contract. Only Geoapify is a real provider; the fixture
// provider exists for automated tests (NODE_ENV=test) only.

export type ProviderPlace = {
  lat: number;
  lon: number;
  formatted: string | null;
  resultType: string | null;
  countryCode: string | null;
  // Turkey mapping observed in the FAZ 5.1 live run:
  // state = region, county = province, city = district (sometimes province),
  // suburb / quarter = neighbourhood, village = village.
  state: string | null;
  county: string | null;
  city: string | null;
  district: string | null;
  suburb: string | null;
  quarter: string | null;
  village: string | null;
  street: string | null;
  housenumber: string | null;
  postcode: string | null;
  addressLine2: string | null;
  confidence: number | null;
  confidenceBuilding: number | null;
};

export type ForwardQuery = {
  street: string | null;
  housenumber: string | null;
  name: string | null;
  postcode: string | null;
  district: string;
  province: string;
  // Free-text form (standard address) for the single fallback query.
  text: string;
};

export type AutocompleteQuery = { text: string; limit: number };

export type ProviderErrorKind =
  | 'NO_KEY'
  | 'TIMEOUT'
  | 'NETWORK'
  | 'AUTH'
  | 'RATE_LIMIT'
  | 'SERVER'
  | 'BAD_RESPONSE'
  | 'BAD_REQUEST';

export class ProviderError extends Error {
  constructor(
    readonly kind: ProviderErrorKind,
    readonly retryAfterMs: number | null = null,
  ) {
    super(`provider error: ${kind}`);
  }
}

export interface GeocodingProvider {
  readonly name: string;
  readonly available: boolean;
  search(
    query: ForwardQuery,
    mode: 'structured' | 'text',
  ): Promise<ProviderPlace[]>;
  reverse(lat: number, lon: number): Promise<ProviderPlace[]>;
  autocomplete(query: AutocompleteQuery): Promise<ProviderPlace[]>;
}
