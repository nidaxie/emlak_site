import { request } from '@/lib/api-client';
import type {
  GeocodeAutocompleteResponse,
  GeocodeReverseRequest,
  GeocodeReverseResponse,
  GeocodeSearchRequest,
  GeocodeSearchResponse,
  ManualPinCheck,
  UpdateLocationRequest,
} from '@/types/api';

// Paket 1 backend contract. The browser never calls the geocoding provider:
// search, reverse and autocomplete go through the API, which holds the key.

/** Which owner route confirms the location of a record. */
export type LocationOwner = 'agent' | 'individual' | 'developer' | 'project';

const locationBase: Record<LocationOwner, string> = {
  agent: '/properties',
  individual: '/user-properties',
  developer: '/developer-properties',
  project: '/projects',
};

export type LocationConfirmResult<T> = T & { locationCheck: ManualPinCheck | null };

export const geocodingApi = {
  search: (body: GeocodeSearchRequest, signal?: AbortSignal) =>
    request<GeocodeSearchResponse>(
      '/geocoding/search',
      { method: 'POST', body: JSON.stringify(body), signal },
      { auth: true },
    ),
  reverse: (body: GeocodeReverseRequest, signal?: AbortSignal) =>
    request<GeocodeReverseResponse>(
      '/geocoding/reverse',
      { method: 'POST', body: JSON.stringify(body), signal },
      { auth: true },
    ),
  autocomplete: (
    params: { text: string; cityId?: string; districtId?: string; neighborhoodId?: string; limit?: number },
    signal?: AbortSignal,
  ) => {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== '') query.set(key, String(value));
    }
    return request<GeocodeAutocompleteResponse>(
      `/geocoding/autocomplete?${query.toString()}`,
      { signal },
      { auth: true },
    );
  },
  confirm: <T>(owner: LocationOwner, id: string, body: UpdateLocationRequest) =>
    request<LocationConfirmResult<T>>(
      `${locationBase[owner]}/${id}/location`,
      { method: 'PUT', body: JSON.stringify(body) },
      { auth: true },
    ),
};
