import {
  AutocompleteQuery,
  ForwardQuery,
  GeocodingProvider,
  ProviderError,
  ProviderErrorKind,
  ProviderPlace,
} from './geocoding-provider';

// Deterministic provider for automated tests. Never used outside
// NODE_ENV=test (see geocoding.config.ts). No network, no quota.
//
// Defaults: a forward query returns one building-level result at a fixed
// point with the queried number and the queried district/province, so the
// happy path works without setup. Tests steer edge cases with `script`.
export const FIXTURE_POINT = { lat: 37.8746, lon: 32.4932 }; // Konya

type Op = 'search' | 'reverse' | 'autocomplete';
type Script = (op: Op, input: unknown) => ProviderPlace[] | ProviderErrorKind;

export function fixturePlace(
  patch: Partial<ProviderPlace> = {},
): ProviderPlace {
  return {
    lat: FIXTURE_POINT.lat,
    lon: FIXTURE_POINT.lon,
    formatted: null,
    resultType: 'building',
    countryCode: 'tr',
    state: 'İç Anadolu Bölgesi',
    county: null,
    city: null,
    district: null,
    suburb: null,
    quarter: null,
    village: null,
    street: null,
    housenumber: null,
    postcode: null,
    addressLine2: null,
    confidence: 1,
    confidenceBuilding: 1,
    ...patch,
  };
}

export class FixtureGeocodingProvider implements GeocodingProvider {
  readonly name = 'fixture';
  readonly available = true;
  calls: Array<{ op: Op; input: unknown }> = [];
  private script: Script | null = null;

  setScript(script: Script | null) {
    this.script = script;
  }

  reset() {
    this.script = null;
    this.calls = [];
  }

  search(query: ForwardQuery, mode: 'structured' | 'text') {
    return this.run('search', { ...query, mode }, () => scenarioSearch(query));
  }

  reverse(lat: number, lon: number) {
    return this.run('reverse', { lat, lon }, () => [
      fixturePlace({ lat, lon, resultType: 'amenity' }),
    ]);
  }

  autocomplete(query: AutocompleteQuery) {
    return this.run('autocomplete', query, () =>
      /^ornek/i.test(query.text.trim())
        ? [
            fixturePlace({
              street: 'Örnek Caddesi',
              housenumber: '12',
              suburb: 'Test Mahallesi',
              resultType: 'street',
              formatted: 'Örnek Caddesi 12',
            }),
            fixturePlace({
              street: 'Örnek Sokak',
              suburb: 'Test Mahallesi',
              resultType: 'street',
              formatted: 'Örnek Sokak',
            }),
          ]
        : [],
    );
  }

  private async run(op: Op, input: unknown, fallback: () => ProviderPlace[]) {
    this.calls.push({ op, input });
    await Promise.resolve();
    const result = this.script ? this.script(op, input) : fallback();
    if (typeof result === 'string') {
      throw new ProviderError(result, result === 'RATE_LIMIT' ? 2_000 : null);
    }
    return result;
  }
}

// Default answers for browser acceptance (NODE_ENV=test only; tests that
// need something else use setScript). The street name picks the outcome:
// "Belirsiz" two far-apart buildings, "Yaklasik" street level only,
// "Yok" nothing, "Baska" another province, "Hata"/"Zaman" provider errors.
function scenarioSearch(query: ForwardQuery): ProviderPlace[] {
  const street = (query.street ?? '').toLocaleLowerCase('tr-TR');
  const base = {
    county: query.province,
    city: query.district,
    street: query.street,
    housenumber: query.housenumber,
    formatted: query.text,
  };
  if (street.startsWith('hata')) throw new ProviderError('SERVER', null);
  if (street.startsWith('zaman')) throw new ProviderError('TIMEOUT', null);
  if (street.startsWith('yok')) return [];
  if (street.startsWith('başka') || street.startsWith('baska')) {
    return [fixturePlace({ ...base, county: 'Başka İl', city: 'Başka İlçe' })];
  }
  if (street.startsWith('yaklaşık') || street.startsWith('yaklasik')) {
    return [
      fixturePlace({
        ...base,
        housenumber: null,
        resultType: 'street',
        confidenceBuilding: 0,
      }),
    ];
  }
  if (street.startsWith('belirsiz')) {
    return [
      fixturePlace({ ...base, formatted: `${query.text} (A)` }),
      fixturePlace({
        ...base,
        lat: FIXTURE_POINT.lat + 0.02,
        lon: FIXTURE_POINT.lon + 0.02,
        formatted: `${query.text} (B)`,
      }),
    ];
  }
  return [fixturePlace(base)];
}
