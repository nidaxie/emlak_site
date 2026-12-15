import { ApiRequestError, queryString, request } from '@/lib/api-client';
import { isMockDataEnabled } from '@/lib/data-mode';
import type {
  CreateProjectDraftRequest,
  DeveloperProfile,
  OwnedDeveloperShowcase,
  OwnedProject,
  OwnedProjectListItem,
  OwnedProjectListQuery,
  OwnedProjectSummary,
  PaginatedResponse,
  ProjectDeletionResult,
  ProjectFloorPlan,
  ProjectImage,
  SaveProjectRequest,
  SaveUnitTypeRequest,
  UpdateDeveloperProfileRequest,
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

function call<T>(path: string, init: RequestInit = {}) {
  assertApiMode(path);
  return request<T>(path, init, { auth: true });
}

const json = (method: string, data: unknown): RequestInit => ({
  method,
  body: JSON.stringify(data),
});

function upload(file: File, clientImageId?: string): RequestInit {
  const body = new FormData();
  body.append('file', file);
  if (clientImageId) body.append('clientImageId', clientImageId);
  return { method: 'POST', body };
}

/** Owner-side endpoints for CONTRACTOR and CONSTRUCTION_COMPANY accounts. */
export const developerPanelService = {
  profile: () => call<DeveloperProfile>('/developers/me'),
  updateProfile: (data: UpdateDeveloperProfileRequest) =>
    call<DeveloperProfile>('/developers/me', json('PATCH', data)),
  uploadLogo: (file: File) =>
    call<{ logoUrl: string | null }>('/developers/me/logo', upload(file)),
  removeLogo: () =>
    call<{ logoUrl: null }>('/developers/me/logo', { method: 'DELETE' }),
  uploadCover: (file: File) =>
    call<{ coverUrl: string | null }>('/developers/me/cover', upload(file)),
  removeCover: () =>
    call<{ coverUrl: null }>('/developers/me/cover', { method: 'DELETE' }),
  showcase: () => call<OwnedDeveloperShowcase>('/developers/me/showcase'),
  replaceShowcaseProperties: (propertyIds: string[]) =>
    call<OwnedDeveloperShowcase>(
      '/developers/me/showcase/properties',
      json('PUT', { propertyIds }),
    ),
  replaceShowcaseProjects: (projectIds: string[]) =>
    call<OwnedDeveloperShowcase>(
      '/developers/me/showcase/projects',
      json('PUT', { projectIds }),
    ),
  removeShowcaseProperty: (id: string) =>
    call<OwnedDeveloperShowcase>(`/developers/me/showcase/properties/${id}`, {
      method: 'DELETE',
    }),
  removeShowcaseProject: (id: string) =>
    call<OwnedDeveloperShowcase>(`/developers/me/showcase/projects/${id}`, {
      method: 'DELETE',
    }),

  projects: (query: OwnedProjectListQuery) =>
    call<PaginatedResponse<OwnedProjectListItem>>(
      `/projects/me${queryString(query)}`,
    ),
  projectSummary: () => call<OwnedProjectSummary>('/projects/me/summary'),
  project: (id: string) => call<OwnedProject>(`/projects/me/${id}`),
  createProject: (data: CreateProjectDraftRequest) =>
    call<OwnedProject>('/projects', json('POST', data)),
  updateProject: (id: string, data: SaveProjectRequest) =>
    call<OwnedProject>(`/projects/${id}`, json('PATCH', data)),
  publishProject: (id: string) =>
    call<OwnedProject>(`/projects/${id}/publish`, { method: 'POST' }),
  projectStatus: (id: string, status: 'ACTIVE' | 'INACTIVE') =>
    call<OwnedProject>(`/projects/${id}/status`, json('PATCH', { status })),
  deleteProject: (id: string) =>
    call<ProjectDeletionResult>(`/projects/${id}`, { method: 'DELETE' }),

  addUnitType: (id: string, data: SaveUnitTypeRequest) =>
    call<OwnedProject>(`/projects/${id}/unit-types`, json('POST', data)),
  updateUnitType: (id: string, unitId: string, data: SaveUnitTypeRequest) =>
    call<OwnedProject>(
      `/projects/${id}/unit-types/${unitId}`,
      json('PATCH', data),
    ),
  removeUnitType: (id: string, unitId: string) =>
    call<OwnedProject>(`/projects/${id}/unit-types/${unitId}`, {
      method: 'DELETE',
    }),
  uploadFloorPlan: (
    id: string,
    unitId: string,
    file: File,
    clientImageId?: string,
  ) =>
    call<ProjectFloorPlan>(
      `/projects/${id}/unit-types/${unitId}/floor-plans`,
      upload(file, clientImageId),
    ),
  removeFloorPlan: (id: string, unitId: string, planId: string) =>
    call<{ id: string }>(
      `/projects/${id}/unit-types/${unitId}/floor-plans/${planId}`,
      { method: 'DELETE' },
    ),

  uploadImage: (id: string, file: File, clientImageId?: string) =>
    call<ProjectImage>(`/projects/${id}/images`, upload(file, clientImageId)),
  orderImages: (id: string, imageIds: string[]) =>
    call<{ imageIds: string[] }>(
      `/projects/${id}/images/order`,
      json('PATCH', { ids: imageIds }),
    ),
  coverImage: (id: string, imageId: string) =>
    call<{ id: string; isCover: true }>(
      `/projects/${id}/images/${imageId}/cover`,
      { method: 'PATCH' },
    ),
  removeImage: (id: string, imageId: string) =>
    call<{ id: string }>(`/projects/${id}/images/${imageId}`, {
      method: 'DELETE',
    }),
};
