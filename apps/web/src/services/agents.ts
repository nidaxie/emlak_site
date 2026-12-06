import { ApiRequestError, queryString, request } from '@/lib/api-client';
import { isMockDataEnabled } from '@/lib/data-mode';
import type {
  AgentCoverResponse,
  AgentLogoResponse,
  AgentProfile,
  OwnedShowcaseResponse,
  AgentPropertyListQuery,
  AgentPublicProfile,
  PaginatedResponse,
  PropertyCard,
  PublicAgentCard,
  PublicAgentListQuery,
  UpdateAgentProfileRequest,
} from '@/types/api';

function assertApiModeForAgentPanel() {
  if (isMockDataEnabled) {
    throw new ApiRequestError(400, {
      statusCode: 400,
      message: 'Bu özellik gerçek API bağlantısı gerektirir.',
      error: 'Bad Request',
      timestamp: new Date().toISOString(),
      path: '/api/v1/agents/me',
    });
  }
}

export const agentsService = {
  listPublicAgents: (
    query: PublicAgentListQuery,
  ): Promise<PaginatedResponse<PublicAgentCard>> =>
    request<PaginatedResponse<PublicAgentCard>>(`/agents${queryString(query)}`),

  getPublicAgent: (slug: string): Promise<AgentPublicProfile> =>
    request<AgentPublicProfile>(`/agents/${slug}`),

  getPublicAgentProperties: (
    slug: string,
    query: AgentPropertyListQuery,
  ): Promise<PaginatedResponse<PropertyCard>> =>
    request<PaginatedResponse<PropertyCard>>(
      `/agents/${slug}/properties${queryString(query)}`,
      {},
      { auth: 'optional' },
    ),

  getPublicShowcase: (slug: string): Promise<{ items: PropertyCard[] }> =>
    request<{ items: PropertyCard[] }>(
      `/agents/${slug}/showcase`,
      {},
      { auth: 'optional' },
    ),

  getMyAgentProfile: (): Promise<AgentProfile> => {
    assertApiModeForAgentPanel();
    return request<AgentProfile>('/agents/me', {}, { auth: true });
  },

  updateMyAgentProfile: (
    data: UpdateAgentProfileRequest,
  ): Promise<AgentProfile> => {
    assertApiModeForAgentPanel();
    const payload: UpdateAgentProfileRequest = {
      ...(data.companyName !== undefined
        ? { companyName: data.companyName.trim() }
        : {}),
      ...(data.phone !== undefined ? { phone: data.phone.trim() } : {}),
      ...(data.email !== undefined ? { email: data.email.trim() } : {}),
      ...(data.address !== undefined ? { address: data.address.trim() } : {}),
      ...(data.description !== undefined
        ? { description: data.description.trim() }
        : {}),
      ...(data.showcaseDescription !== undefined
        ? { showcaseDescription: data.showcaseDescription.trim() }
        : {}),
      ...(data.showWhatsapp !== undefined
        ? { showWhatsapp: data.showWhatsapp }
        : {}),
    };
    return request<AgentProfile>(
      '/agents/me',
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      },
      { auth: true },
    );
  },

  uploadAgentLogo: (file: File): Promise<AgentLogoResponse> => {
    assertApiModeForAgentPanel();
    const body = new FormData();
    body.append('file', file);
    return request<AgentLogoResponse>(
      '/agents/me/logo',
      {
        method: 'POST',
        body,
      },
      { auth: true },
    );
  },

  uploadAgentCover: (file: File): Promise<AgentCoverResponse> => {
    assertApiModeForAgentPanel();
    const body = new FormData();
    body.append('file', file);
    return request<AgentCoverResponse>(
      '/agents/me/cover',
      { method: 'POST', body },
      { auth: true },
    );
  },

  removeAgentCover: (): Promise<AgentCoverResponse> => {
    assertApiModeForAgentPanel();
    return request<AgentCoverResponse>(
      '/agents/me/cover',
      { method: 'DELETE' },
      { auth: true },
    );
  },

  getMyShowcase: (): Promise<OwnedShowcaseResponse> => {
    assertApiModeForAgentPanel();
    return request<OwnedShowcaseResponse>('/agents/me/showcase', {}, { auth: true });
  },

  replaceMyShowcase: (propertyIds: string[]): Promise<OwnedShowcaseResponse> => {
    assertApiModeForAgentPanel();
    return request<OwnedShowcaseResponse>(
      '/agents/me/showcase',
      { method: 'PUT', body: JSON.stringify({ propertyIds }) },
      { auth: true },
    );
  },

  removeMyShowcaseProperty: (propertyId: string): Promise<OwnedShowcaseResponse> => {
    assertApiModeForAgentPanel();
    return request<OwnedShowcaseResponse>(
      `/agents/me/showcase/${propertyId}`,
      { method: 'DELETE' },
      { auth: true },
    );
  },

  // Backward-compatible aliases used in api.ts
  public: (slug: string): Promise<AgentPublicProfile> =>
    agentsService.getPublicAgent(slug),
  properties: (
    slug: string,
    query: AgentPropertyListQuery,
  ): Promise<PaginatedResponse<PropertyCard>> =>
    agentsService.getPublicAgentProperties(slug, query),
  mine: (): Promise<AgentProfile> => agentsService.getMyAgentProfile(),
  update: (data: UpdateAgentProfileRequest): Promise<AgentProfile> =>
    agentsService.updateMyAgentProfile(data),
  logo: (file: File): Promise<AgentLogoResponse> =>
    agentsService.uploadAgentLogo(file),
};
