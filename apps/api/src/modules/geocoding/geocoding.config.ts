// Geocoding settings, read from the environment when the module starts.
// Optional: without GEOAPIFY_API_KEY the API starts and geocoding answers
// GEOCODING_UNAVAILABLE; manual pins still work (with the boundary check).
export type GeocodingConfig = {
  provider: 'geoapify' | 'fixture';
  apiKey: string | null;
  // Provider results are only cached when explicitly enabled: Geoapify's
  // terms do not state whether geocoding results may be stored (FAZ 5.1).
  cacheEnabled: boolean;
  // Coordinates returned by the provider may be stored as a listing/project
  // location only when this is enabled (or with the test fixture provider).
  // Geoapify's terms do not state it (Paket 1 §5): candidates are then shown
  // as map hints only and the user places the pin (Paket 2).
  resultStorageEnabled: boolean;
  backendDailyCredits: number;
  providerRps: number;
  userSearchPerMinute: number;
  userAutocompletePerMinute: number;
};

const int = (
  value: string | undefined,
  fallback: number,
  min: number,
  max: number,
) => {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= min && parsed <= max
    ? parsed
    : fallback;
};

export function readGeocodingConfig(
  env: NodeJS.ProcessEnv = process.env,
): GeocodingConfig {
  const wanted = env.GEOCODING_PROVIDER === 'fixture' ? 'fixture' : 'geoapify';
  if (wanted === 'fixture' && env.NODE_ENV !== 'test') {
    throw new Error(
      'GEOCODING_PROVIDER=fixture is only allowed with NODE_ENV=test',
    );
  }
  return {
    provider: wanted,
    apiKey: env.GEOAPIFY_API_KEY?.trim() || null,
    cacheEnabled: env.GEOCODING_CACHE_ENABLED === 'true',
    // Fixture results are synthetic, so storing them is allowed unless a
    // test explicitly turns it off; real provider results need 'enabled'.
    resultStorageEnabled:
      wanted === 'fixture'
        ? env.GEOCODING_RESULT_STORAGE !== 'disabled'
        : env.GEOCODING_RESULT_STORAGE === 'enabled',
    // Free plan: 3000 credits/day shared with browser map tiles, which the
    // backend cannot see. The backend keeps itself to a share of it.
    backendDailyCredits: int(
      env.GEOCODING_BACKEND_DAILY_CREDITS,
      1500,
      1,
      1_000_000,
    ),
    providerRps: int(env.GEOCODING_PROVIDER_RPS, 4, 1, 5),
    userSearchPerMinute: int(env.GEOCODING_USER_SEARCH_PER_MINUTE, 20, 1, 1000),
    userAutocompletePerMinute: int(
      env.GEOCODING_USER_AUTOCOMPLETE_PER_MINUTE,
      60,
      1,
      1000,
    ),
  };
}

// Publication rule switch. `strict` (default since Paket 2): structured
// address + CONFIRMED location for the current fingerprint are required, and
// coordinates can only be written through the location endpoints. `legacy`
// must be asked for explicitly (old free-text clients and their tests); an
// unset or misspelled value never falls back to it. Read at call time so
// tests can switch it.
export type LocationPublishMode = 'legacy' | 'strict';

export function locationPublishMode(
  env: NodeJS.ProcessEnv = process.env,
): LocationPublishMode {
  return env.LOCATION_PUBLISH_MODE === 'legacy' ? 'legacy' : 'strict';
}
