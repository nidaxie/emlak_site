import { ApiRequestError, queryString, request } from '@/lib/api-client';
import { isMockDataEnabled } from '@/lib/data-mode';
import type {
  AgentPropertyListQuery,
  DeveloperShowcase,
  PaginatedResponse,
  PropertyCard,
  PublicDeveloperCard,
  PublicDeveloperListQuery,
  PublicDeveloperProfile,
  PublicProjectCard,
  PublicProjectDetail,
  PublicProjectListQuery,
} from '@/types/api';

function assertApiMode(path: string) {
  if (isMockDataEnabled) {
    throw new ApiRequestError(400, {
      statusCode: 400,
      message: 'Bu özellik gerçek API bağlantısı gerektirir.',
      error: 'Bad Request',
      timestamp: new Date().toISOString(),
      path: `/api/v1${path}`,
    });
  }
}

/** Public reads send the bearer when present so isFavorite is per account. */
function read<T>(path: string) {
  assertApiMode(path);
  return request<T>(path, {}, { auth: 'optional' });
}

export const publicProfessionalsApi = {
  developers: (query: PublicDeveloperListQuery) =>
    read<PaginatedResponse<PublicDeveloperCard>>(`/developers${queryString(query)}`),
  developer: (slug: string) =>
    read<PublicDeveloperProfile>(`/developers/${encodeURIComponent(slug)}`),
  developerShowcase: (slug: string) =>
    read<DeveloperShowcase>(`/developers/${encodeURIComponent(slug)}/showcase`),
  developerProjects: (slug: string, query: PublicProjectListQuery) =>
    read<PaginatedResponse<PublicProjectCard>>(
      `/developers/${encodeURIComponent(slug)}/projects${queryString(query)}`,
    ),
  developerProperties: (slug: string, query: AgentPropertyListQuery) =>
    read<PaginatedResponse<PropertyCard>>(
      `/developers/${encodeURIComponent(slug)}/properties${queryString(query)}`,
    ),
  projects: (query: PublicProjectListQuery) =>
    read<PaginatedResponse<PublicProjectCard>>(`/projects${queryString(query)}`),
  project: (id: string) =>
    read<PublicProjectDetail>(`/projects/${encodeURIComponent(id)}`),
  projectProperties: (id: string, query: AgentPropertyListQuery) =>
    read<PaginatedResponse<PropertyCard>>(
      `/projects/${encodeURIComponent(id)}/properties${queryString(query)}`,
    ),
  favoriteProjects: (page = 1, limit = 20) => {
    assertApiMode('/favorites/projects');
    return request<PaginatedResponse<PublicProjectCard>>(
      `/favorites/projects${queryString({ page, limit })}`,
      {},
      { auth: true },
    );
  },
  addFavoriteProject: (id: string) => {
    assertApiMode('/favorites/projects');
    return request<{ projectId: string }>(
      `/favorites/projects/${encodeURIComponent(id)}`,
      { method: 'POST' },
      { auth: true },
    );
  },
  removeFavoriteProject: (id: string) => {
    assertApiMode('/favorites/projects');
    return request<{ projectId: string }>(
      `/favorites/projects/${encodeURIComponent(id)}`,
      { method: 'DELETE' },
      { auth: true },
    );
  },
};
