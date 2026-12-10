import { Logger } from '@nestjs/common';
import {
  AutocompleteQuery,
  ForwardQuery,
  GeocodingProvider,
  ProviderError,
  ProviderPlace,
} from './geocoding-provider';

const BASE = 'https://api.geoapify.com/v1/geocode';
const TIMEOUT_MS = 5_000;

type Fetch = typeof fetch;

const text = (value: unknown) =>
  typeof value === 'string' && value.trim() ? value.trim() : null;
const num = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) ? value : null;

export function toPlace(raw: unknown): ProviderPlace | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const lat = num(r.lat);
  const lon = num(r.lon);
  if (lat === null || lon === null) return null;
  const rank = (r.rank ?? {}) as Record<string, unknown>;
  return {
    lat,
    lon,
    formatted: text(r.formatted),
    resultType: text(r.result_type),
    countryCode: text(r.country_code)?.toLowerCase() ?? null,
    state: text(r.state),
    county: text(r.county),
    city: text(r.city),
    district: text(r.district),
    suburb: text(r.suburb),
    quarter: text(r.quarter),
    village: text(r.village),
    street: text(r.street),
    housenumber: text(r.housenumber),
    postcode: text(r.postcode),
    addressLine2: text(r.address_line2),
    confidence: num(rank.confidence),
    confidenceBuilding: num(rank.confidence_building_level),
  };
}

// Geoapify over native fetch. The API key only ever lives in the URL built
// here; the URL is never logged or returned. One retry on network/5xx.
export class GeoapifyProvider implements GeocodingProvider {
  readonly name = 'geoapify';
  private readonly logger = new Logger('GeoapifyProvider');

  constructor(
    private readonly apiKey: string | null,
    private readonly fetchImpl: Fetch = fetch,
    private readonly retryDelayMs = () => 300 + Math.random() * 300,
  ) {}

  get available() {
    return !!this.apiKey;
  }

  search(query: ForwardQuery, mode: 'structured' | 'text') {
    const params: Record<string, string | null> =
      mode === 'structured'
        ? {
            street: query.street,
            housenumber: query.housenumber,
            name: query.street ? null : query.name,
            postcode: query.postcode,
            city: query.district,
            state: query.province,
            country: 'Türkiye',
          }
        : { text: query.text };
    return this.call('search', {
      ...params,
      filter: 'countrycode:tr',
      limit: '5',
    });
  }

  reverse(lat: number, lon: number) {
    return this.call('reverse', {
      lat: String(lat),
      lon: String(lon),
      limit: '1',
    });
  }

  autocomplete(query: AutocompleteQuery) {
    return this.call('autocomplete', {
      text: query.text,
      filter: 'countrycode:tr',
      limit: String(query.limit),
    });
  }

  private async call(endpoint: string, params: Record<string, string | null>) {
    if (!this.apiKey) throw new ProviderError('NO_KEY');
    const url = new URL(`${BASE}/${endpoint}`);
    for (const [key, value] of Object.entries(params)) {
      if (value) url.searchParams.set(key, value);
    }
    url.searchParams.set('lang', 'tr');
    url.searchParams.set('format', 'json');
    url.searchParams.set('apiKey', this.apiKey);

    for (let attempt = 0; ; attempt += 1) {
      try {
        return await this.once(url);
      } catch (error) {
        const retryable =
          error instanceof ProviderError &&
          (error.kind === 'NETWORK' || error.kind === 'SERVER');
        if (!retryable || attempt >= 1) {
          if (error instanceof ProviderError) {
            this.logger.warn(`geoapify ${endpoint} failed kind=${error.kind}`);
          }
          throw error;
        }
        await new Promise((resolve) =>
          setTimeout(resolve, this.retryDelayMs()),
        );
      }
    }
  }

  private async once(url: URL): Promise<ProviderPlace[]> {
    let response: Response;
    try {
      response = await this.fetchImpl(url, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (error) {
      const name = (error as { name?: string })?.name;
      throw new ProviderError(
        name === 'TimeoutError' || name === 'AbortError'
          ? 'TIMEOUT'
          : 'NETWORK',
      );
    }
    if (response.status === 429) {
      const seconds = Number(response.headers.get('retry-after'));
      throw new ProviderError(
        'RATE_LIMIT',
        Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : null,
      );
    }
    if (response.status === 401 || response.status === 403) {
      throw new ProviderError('AUTH');
    }
    if (response.status >= 500) throw new ProviderError('SERVER');
    if (!response.ok) throw new ProviderError('BAD_REQUEST');
    let body: unknown;
    try {
      body = await response.json();
    } catch {
      throw new ProviderError('BAD_RESPONSE');
    }
    const results = (body as { results?: unknown })?.results;
    if (!Array.isArray(results)) throw new ProviderError('BAD_RESPONSE');
    return results
      .map((item) => toPlace(item))
      .filter((item): item is ProviderPlace => item !== null);
  }
}
