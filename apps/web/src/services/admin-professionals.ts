import { ApiRequestError, queryString, request } from '@/lib/api-client';
import { isMockDataEnabled } from '@/lib/data-mode';
import type {
  ActiveStatusResponse,
  AdminDeveloperDetail,
  AdminDeveloperListItem,
  AdminDeveloperListQuery,
  AdminDeveloperStatusRequest,
  AdminAgentSummaryQuery,
  AdminDeveloperSummary,
  AdminProjectDetail,
  AdminProjectListItem,
  AdminProjectListQuery,
  AdminProjectModerationRequest,
  AdminProjectModerationResult,
  AdminProjectSummary,
  PaginatedResponse,
  ProjectDeletionResult,
} from '@/types/api';

function assertApiMode(path: string) {
  if (isMockDataEnabled) {
    throw new ApiRequestError(400, {
      statusCode: 400,
      message: 'Bu özellik gerçek API bağlantısı gerektirir.',
      error: 'Bad Request',
      timestamp: new Date().toISOString(),
      path,
    });
  }
}

// Contractors and construction companies share one admin surface.
export const adminDevelopersService = {
  getDevelopers: (
    query: AdminDeveloperListQuery,
  ): Promise<PaginatedResponse<AdminDeveloperListItem>> => {
    assertApiMode('/api/v1/admin/developers');
    return request(`/admin/developers${queryString(query)}`, {}, { auth: true });
  },

  getSummary: (query: AdminAgentSummaryQuery = {}): Promise<AdminDeveloperSummary> => {
    assertApiMode('/api/v1/admin/developers/summary');
    return request(`/admin/developers/summary${queryString(query)}`, {}, { auth: true });
  },

  getDeveloper: (id: string): Promise<AdminDeveloperDetail> => {
    assertApiMode('/api/v1/admin/developers');
    return request(`/admin/developers/${id}`, {}, { auth: true });
  },

  getFile: (id: string, fileId: string): Promise<Blob> => {
    assertApiMode('/api/v1/admin/developers');
    return request(`/admin/developers/${id}/files/${fileId}`, {}, { auth: true });
  },

  updateStatus: (
    id: string,
    body: AdminDeveloperStatusRequest,
  ): Promise<ActiveStatusResponse> => {
    assertApiMode('/api/v1/admin/developers');
    return request(
      `/admin/developers/${id}/status`,
      {
        method: 'PATCH',
        body: JSON.stringify({ isActive: body.isActive, reason: body.reason.trim() }),
      },
      { auth: true },
    );
  },
};

export const adminProjectsService = {
  getProjects: (
    query: AdminProjectListQuery,
  ): Promise<PaginatedResponse<AdminProjectListItem>> => {
    assertApiMode('/api/v1/admin/projects');
    return request(`/admin/projects${queryString(query)}`, {}, { auth: true });
  },

  getSummary: (query: AdminAgentSummaryQuery = {}): Promise<AdminProjectSummary> => {
    assertApiMode('/api/v1/admin/projects/summary');
    return request(`/admin/projects/summary${queryString(query)}`, {}, { auth: true });
  },

  getProject: (id: string): Promise<AdminProjectDetail> => {
    assertApiMode('/api/v1/admin/projects');
    return request(`/admin/projects/${id}`, {}, { auth: true });
  },

  getFile: (id: string, fileId: string): Promise<Blob> => {
    assertApiMode('/api/v1/admin/projects');
    return request(`/admin/projects/${id}/files/${fileId}`, {}, { auth: true });
  },

  moderate: (
    id: string,
    body: AdminProjectModerationRequest,
  ): Promise<AdminProjectModerationResult> => {
    assertApiMode('/api/v1/admin/projects');
    return request(
      `/admin/projects/${id}/moderation`,
      {
        method: 'PATCH',
        body: JSON.stringify({
          moderationStatus: body.moderationStatus,
          reason: body.reason.trim(),
        }),
      },
      { auth: true },
    );
  },

  remove: (id: string, reason: string): Promise<ProjectDeletionResult> => {
    assertApiMode('/api/v1/admin/projects');
    return request(
      `/admin/projects/${id}`,
      { method: 'DELETE', body: JSON.stringify({ reason: reason.trim() }) },
      { auth: true },
    );
  },
};
