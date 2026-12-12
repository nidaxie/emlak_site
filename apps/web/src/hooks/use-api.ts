import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiRequestError } from '@/lib/api-client';
import { useToast } from '@/hooks/use-toast';
import {
  adminAgentsApi,
  adminApplicationsApi,
  adminAuditApi,
  adminDevelopersApi,
  adminProjectsApi,
  adminPropertiesApi,
  adminUsersApi,
  agentsApi,
  applicationsApi,
  favoritesApi,
  locationsApi,
  propertiesApi,
  userPropertiesApi,
  usersApi,
} from '@/services/api';
import { publicMarketplaceData } from '@/services/public-marketplace-data';
import type {
  AgentPropertyListQuery,
  AdminAgentApplicationListQuery,
  AdminAgentApplicationSummaryQuery,
  AdminAgentListQuery,
  AdminAgentSummaryQuery,
  AdminDeveloperListQuery,
  AdminProjectListQuery,
  AdminPropertyListQuery,
  AdminPropertySummaryQuery,
  AdminUserListQuery,
  AdminUserSummaryQuery,
  AgentProfileStatusRequest,
  AuditLogListQuery,
  AuditSummaryQuery,
  FavoriteListResponse,
  AgentPortfolioQuery,
  MyPropertyListQuery,
  PaginatedResponse,
  PropertyCard,
  PropertyDetail,
  PublicAgentListQuery,
  PublicPropertyListQuery,
} from '@/types/api';

export const keys = {
  properties: ['properties'] as const,
  publicProperties: (q: PublicPropertyListQuery) => ['properties', q] as const,
  property: (id: string) => ['property', id] as const,
  myProperties: (q: MyPropertyListQuery) => ['my-properties', q] as const,
  agentPortfolio: (q: AgentPortfolioQuery) => ['agent-portfolio', q] as const,
  myProperty: (id: string) => ['my-property', id] as const,
  userProperties: (q: MyPropertyListQuery) => ['user-properties', q] as const,
  userPortfolio: ['user-portfolio'] as const,
  userProperty: (id: string) => ['user-property', id] as const,
  agentMe: ['agent-me'] as const,
  myShowcase: ['agent-me-showcase'] as const,
  cities: ['cities'] as const,
  districts: (id: string) => ['districts', id] as const,
  neighborhoods: (id: string) => ['neighborhoods', id] as const,
  favorites: ['favorites'] as const,
  publicAgents: (q: PublicAgentListQuery) => ['public-agents', q] as const,
  agent: (slug: string) => ['agent', slug] as const,
  agentShowcase: (slug: string) => ['agent-showcase', slug] as const,
  agentProperties: (slug: string, q: AgentPropertyListQuery) =>
    ['agent-properties', slug, q] as const,
  me: ['me'] as const,
  application: ['agent-application', 'me'] as const,
  applicationDocs: ['agent-application', 'documents'] as const,
  adminUsers: (q: AdminUserListQuery) => ['admin-users', q] as const,
  adminUserSummary: (q: AdminUserSummaryQuery) =>
    ['admin-user-summary', q] as const,
  adminUser: (id: string) => ['admin-user', id] as const,
  adminApplications: (q: AdminAgentApplicationListQuery) =>
    ['admin-agent-applications', q] as const,
  adminApplicationSummary: (q: AdminAgentApplicationSummaryQuery) =>
    ['admin-agent-application-summary', q] as const,
  adminApplication: (id: string) => ['admin-agent-application', id] as const,
  adminApplicationDocuments: (id: string) =>
    ['admin-agent-application-documents', id] as const,
  adminAgents: (q: AdminAgentListQuery) => ['admin-agents', q] as const,
  adminAgentSummary: (q: AdminAgentSummaryQuery) =>
    ['admin-agent-summary', q] as const,
  adminAgent: (id: string) => ['admin-agent', id] as const,
  adminAgentLogo: (id: string, fileId: string) =>
    ['admin-agent-logo', id, fileId] as const,
  adminProperties: (q: AdminPropertyListQuery) =>
    ['admin-properties', q] as const,
  adminPropertySummary: (q: AdminPropertySummaryQuery) =>
    ['admin-property-summary', q] as const,
  adminProperty: (id: string) => ['admin-property', id] as const,
  adminPropertyFile: (propertyId: string, fileId: string) =>
    ['admin-property-file', propertyId, fileId] as const,
  adminAuditLogs: (q: AuditLogListQuery) => ['admin-audit-logs', q] as const,
  adminAuditSummary: (q: AuditSummaryQuery) =>
    ['admin-audit-summary', q] as const,
  adminAuditEntry: (id: string) => ['admin-audit-entry', id] as const,
  adminDevelopers: (q: AdminDeveloperListQuery) =>
    ['admin-developers', q] as const,
  adminDeveloperSummary: (q: AdminAgentSummaryQuery) =>
    ['admin-developer-summary', q] as const,
  adminDeveloper: (id: string) => ['admin-developer', id] as const,
  adminDeveloperFile: (id: string, fileId: string) =>
    ['admin-developer-file', id, fileId] as const,
  adminProjects: (q: AdminProjectListQuery) => ['admin-projects', q] as const,
  adminProjectSummary: (q: AdminAgentSummaryQuery) =>
    ['admin-project-summary', q] as const,
  adminProject: (id: string) => ['admin-project', id] as const,
  adminProjectFile: (id: string, fileId: string) =>
    ['admin-project-file', id, fileId] as const,
};

export const useProperties = (q: PublicPropertyListQuery) =>
  useQuery({
    queryKey: keys.publicProperties(q),
    queryFn: () => publicMarketplaceData.properties(q),
  });

export const useProperty = (id: string) =>
  useQuery({
    queryKey: keys.property(id),
    queryFn: () => publicMarketplaceData.property(id),
    enabled: !!id,
  });

export const useCities = () =>
  useQuery({
    queryKey: keys.cities,
    queryFn: publicMarketplaceData.cities,
    staleTime: 300000,
  });

export const useDistricts = (id: string) =>
  useQuery({
    queryKey: keys.districts(id),
    queryFn: () => publicMarketplaceData.districts(id),
    enabled: !!id,
    staleTime: 300000,
  });

export const useNeighborhoods = (id: string) =>
  useQuery({
    queryKey: keys.neighborhoods(id),
    queryFn: () => publicMarketplaceData.neighborhoods(id),
    enabled: !!id,
    staleTime: 300000,
  });

export const useApiCities = () =>
  useQuery({
    queryKey: ['api-cities'],
    queryFn: locationsApi.cities,
    staleTime: 300000,
  });

export const useApiDistricts = (id: string) =>
  useQuery({
    queryKey: ['api-districts', id],
    queryFn: () => locationsApi.districts(id),
    enabled: !!id,
    staleTime: 300000,
  });

export const useApiNeighborhoods = (id: string) =>
  useQuery({
    queryKey: ['api-neighborhoods', id],
    queryFn: () => locationsApi.neighborhoods(id),
    enabled: !!id,
    staleTime: 300000,
  });

export const useFavorites = (page = 1, limit = 20, enabled = true) =>
  useQuery({
    queryKey: [...keys.favorites, page, limit],
    queryFn: () => favoritesApi.getFavorites(page, limit),
    enabled,
  });

export const useUserPortfolio = (enabled = true) =>
  useQuery({
    queryKey: keys.userPortfolio,
    queryFn: () => userPropertiesApi.getMyUserPropertySummary(),
    enabled,
  });

export const useMyUserProperties = (q: MyPropertyListQuery, enabled = true) =>
  useQuery({
    queryKey: keys.userProperties(q),
    queryFn: () => userPropertiesApi.getMyUserProperties(q),
    enabled,
  });

export const useMyUserProperty = (id: string, enabled = true) =>
  useQuery({
    queryKey: keys.userProperty(id),
    queryFn: () => userPropertiesApi.getMyUserProperty(id),
    enabled: enabled && !!id,
  });

export const useInvalidateUserProperties = () => {
  const qc = useQueryClient();
  return (propertyId?: string) => {
    void qc.invalidateQueries({ queryKey: ['user-properties'] });
    void qc.invalidateQueries({ queryKey: keys.userPortfolio });
    void qc.invalidateQueries({ queryKey: keys.properties });
    void qc.invalidateQueries({ queryKey: keys.favorites });
    if (propertyId) {
      void qc.invalidateQueries({ queryKey: keys.userProperty(propertyId) });
      void qc.invalidateQueries({ queryKey: keys.property(propertyId) });
    }
  };
};

export const useMineProperties = (q: MyPropertyListQuery, enabled = true) =>
  useQuery({
    queryKey: keys.myProperties(q),
    queryFn: () => propertiesApi.getMyProperties(q),
    enabled,
  });

export const useAgentPortfolio = (q: AgentPortfolioQuery, enabled = true) =>
  useQuery({
    queryKey: keys.agentPortfolio(q),
    queryFn: () => propertiesApi.getMyPortfolio(q),
    enabled,
  });

export const useMineProperty = (id: string, enabled = true) =>
  useQuery({
    queryKey: keys.myProperty(id),
    queryFn: () => propertiesApi.getMyProperty(id),
    enabled: enabled && !!id,
  });

export const useMyAgentProfile = (enabled = true) =>
  useQuery({
    queryKey: keys.agentMe,
    queryFn: agentsApi.getMyAgentProfile,
    enabled,
  });

export const useMyShowcase = (enabled = true) =>
  useQuery({
    queryKey: keys.myShowcase,
    queryFn: agentsApi.getMyShowcase,
    enabled,
  });

export const usePublicAgents = (q: PublicAgentListQuery) =>
  useQuery({
    queryKey: keys.publicAgents(q),
    queryFn: () => agentsApi.listPublicAgents(q),
  });

export const useAgent = (slug: string) =>
  useQuery({
    queryKey: keys.agent(slug),
    queryFn: () => publicMarketplaceData.agent(slug),
    enabled: !!slug,
  });

export const useAgentProperties = (
  slug: string,
  q: AgentPropertyListQuery,
  enabled = true,
) =>
  useQuery({
    queryKey: keys.agentProperties(slug, q),
    queryFn: () => publicMarketplaceData.agentProperties(slug, q),
    enabled: enabled && !!slug,
  });

export const useAgentShowcase = (slug: string, enabled = true) =>
  useQuery({
    queryKey: keys.agentShowcase(slug),
    queryFn: () => publicMarketplaceData.showcase(slug),
    enabled: enabled && !!slug,
  });

export const useMe = () =>
  useQuery({ queryKey: keys.me, queryFn: usersApi.getMe });

export const useApplication = (enabled = true) =>
  useQuery({
    queryKey: keys.application,
    queryFn: applicationsApi.getMyApplication,
    enabled,
    retry: (failureCount, error) =>
      !(error instanceof ApiRequestError && error.status === 404) &&
      failureCount < 1,
  });

export const useApplicationDocs = (enabled = true) =>
  useQuery({
    queryKey: keys.applicationDocs,
    queryFn: applicationsApi.getMyDocuments,
    enabled,
  });

function updatePaginatedCardFavorite(
  pageData: PaginatedResponse<PropertyCard> | undefined,
  propertyId: string,
  nextFavorite: boolean,
): PaginatedResponse<PropertyCard> | undefined {
  if (!pageData?.items) return pageData;
  return {
    ...pageData,
    items: pageData.items.map((item) =>
      item.id === propertyId ? { ...item, isFavorite: nextFavorite } : item,
    ),
  };
}

export function useToggleFavorite() {
  const qc = useQueryClient();
  const { toast } = useToast();

  return useMutation({
    mutationFn: ({ id, favorite }: { id: string; favorite: boolean }) =>
      favorite
        ? favoritesApi.removeFavorite(id)
        : favoritesApi.addFavorite(id),
    onMutate: async ({ id, favorite }) => {
      const nextFavorite = !favorite;

      await Promise.all([
        qc.cancelQueries({ queryKey: keys.favorites }),
        qc.cancelQueries({ queryKey: keys.properties }),
        qc.cancelQueries({ queryKey: keys.property(id) }),
        qc.cancelQueries({ queryKey: ['agent-properties'] }),
        qc.cancelQueries({ queryKey: ['agent-showcase'] }),
      ]);

      const previousFavorites = qc.getQueriesData<FavoriteListResponse>({
        queryKey: keys.favorites,
      });
      const previousProperties = qc.getQueriesData<
        PaginatedResponse<PropertyCard>
      >({
        queryKey: keys.properties,
      });
      const previousDetail = qc.getQueryData<PropertyDetail>(keys.property(id));
      const previousAgentProperties = qc.getQueriesData<
        PaginatedResponse<PropertyCard>
      >({
        queryKey: ['agent-properties'],
      });
      const previousShowcase = qc.getQueriesData<{ items: PropertyCard[] }>({
        queryKey: ['agent-showcase'],
      });

      qc.setQueriesData<PaginatedResponse<PropertyCard>>(
        { queryKey: keys.properties },
        (old) => updatePaginatedCardFavorite(old, id, nextFavorite),
      );

      qc.setQueriesData<PaginatedResponse<PropertyCard>>(
        { queryKey: ['agent-properties'] },
        (old) => updatePaginatedCardFavorite(old, id, nextFavorite),
      );
      qc.setQueriesData<{ items: PropertyCard[] }>(
        { queryKey: ['agent-showcase'] },
        (old) =>
          old
            ? {
                ...old,
                items: old.items.map((item) =>
                  item.id === id ? { ...item, isFavorite: nextFavorite } : item,
                ),
              }
            : old,
      );

      if (previousDetail) {
        qc.setQueryData<PropertyDetail>(keys.property(id), {
          ...previousDetail,
          isFavorite: nextFavorite,
        });
      }

      if (!nextFavorite) {
        qc.setQueriesData<FavoriteListResponse>(
          { queryKey: keys.favorites },
          (old) => {
            if (!old?.items) return old;
            const existed = old.items.some((item) => item.id === id);
            if (!existed) return old;
            return {
              ...old,
              items: old.items.filter((item) => item.id !== id),
              total: Math.max(0, old.total - 1),
            };
          },
        );
      }

      return {
        previousFavorites,
        previousProperties,
        previousDetail,
        previousAgentProperties,
        previousShowcase,
      };
    },
    onError: (error, variables, context) => {
      if (context) {
        context.previousFavorites.forEach(([key, data]) =>
          qc.setQueryData(key, data),
        );
        context.previousProperties.forEach(([key, data]) =>
          qc.setQueryData(key, data),
        );
        if (context.previousDetail !== undefined) {
          qc.setQueryData(keys.property(variables.id), context.previousDetail);
        }
        context.previousAgentProperties.forEach(([key, data]) =>
          qc.setQueryData(key, data),
        );
        context.previousShowcase.forEach(([key, data]) =>
          qc.setQueryData(key, data),
        );
      }

      const description =
        error instanceof ApiRequestError
          ? error.message
          : 'Favori işlemi tamamlanamadı. Lütfen tekrar deneyin.';
      toast({
        variant: 'destructive',
        title: 'İşlem gerçekleştirilemedi',
        description,
      });
    },
    onSuccess: (_data, variables) => {
      toast({
        title: variables.favorite
          ? 'Favorilerden çıkarıldı'
          : 'Favorilere eklendi',
      });
    },
    onSettled: (_data, _error, variables) => {
      qc.invalidateQueries({ queryKey: keys.favorites });
      qc.invalidateQueries({ queryKey: keys.properties });
      qc.invalidateQueries({ queryKey: keys.property(variables.id) });
      qc.invalidateQueries({ queryKey: ['agent-properties'] });
      qc.invalidateQueries({ queryKey: ['agent-showcase'] });
      qc.invalidateQueries({ queryKey: ['pub'] });
    },
  });
}

export const useInvalidateMarketplace = () => {
  const qc = useQueryClient();
  return (propertyId?: string) => {
    qc.invalidateQueries({ queryKey: ['my-properties'] });
    qc.invalidateQueries({ queryKey: ['agent-portfolio'] });
    qc.invalidateQueries({ queryKey: ['properties'] });
    qc.invalidateQueries({ queryKey: ['agent-properties'] });
    qc.invalidateQueries({ queryKey: ['agent-showcase'] });
    qc.invalidateQueries({ queryKey: ['public-agents'] });
    qc.invalidateQueries({ queryKey: ['agent'] });
    qc.invalidateQueries({ queryKey: ['favorites'] });
    qc.invalidateQueries({ queryKey: ['pub'] });
    if (propertyId) {
      qc.invalidateQueries({ queryKey: keys.property(propertyId) });
      qc.invalidateQueries({ queryKey: keys.myProperty(propertyId) });
    } else {
      qc.invalidateQueries({ queryKey: ['property'] });
    }
  };
};

export const useAdminUsers = (q: AdminUserListQuery, enabled = true) =>
  useQuery({
    queryKey: keys.adminUsers(q),
    queryFn: () => adminUsersApi.getUsers(q),
    enabled,
  });

export const useAdminUserSummary = (
  q: AdminUserSummaryQuery,
  enabled = true,
) =>
  useQuery({
    queryKey: keys.adminUserSummary(q),
    queryFn: () => adminUsersApi.getUserSummary(q),
    enabled,
  });

export const useAdminUser = (id: string, enabled = true) =>
  useQuery({
    queryKey: keys.adminUser(id),
    queryFn: () => adminUsersApi.getUser(id),
    enabled: enabled && !!id,
  });

export const useAdminAgents = (q: AdminAgentListQuery, enabled = true) =>
  useQuery({
    queryKey: keys.adminAgents(q),
    queryFn: () => adminAgentsApi.getAgents(q),
    enabled,
  });

export const useAdminAgent = (id: string, enabled = true) =>
  useQuery({
    queryKey: keys.adminAgent(id),
    queryFn: () => adminAgentsApi.getAgent(id),
    enabled: enabled && !!id,
  });

export const useAdminAgentSummary = (
  q: AdminAgentSummaryQuery,
  enabled = true,
) =>
  useQuery({
    queryKey: keys.adminAgentSummary(q),
    queryFn: () => adminAgentsApi.getAgentSummary(q),
    enabled,
  });

export const useAdminAgentLogo = (
  id: string,
  fileId: string | null | undefined,
  enabled = true,
) =>
  useQuery({
    queryKey: keys.adminAgentLogo(id, fileId ?? ''),
    queryFn: () => adminAgentsApi.getAgentLogo(id, fileId!),
    enabled: enabled && !!id && !!fileId,
  });

export const useUpdateAdminAgentStatus = (id: string, slug?: string) => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: AgentProfileStatusRequest) =>
      adminAgentsApi.updateAgentStatus(id, body),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: keys.adminAgent(id) });
      void qc.invalidateQueries({ queryKey: ['admin-agents'] });
      void qc.invalidateQueries({ queryKey: ['admin-agent-summary'] });
      void qc.invalidateQueries({ queryKey: ['admin-users'] });
      void qc.invalidateQueries({ queryKey: ['admin-user'] });
      void qc.invalidateQueries({ queryKey: ['admin-user-summary'] });
      void qc.invalidateQueries({ queryKey: ['admin-properties'] });
      void qc.invalidateQueries({ queryKey: ['admin-property'] });
      void qc.invalidateQueries({ queryKey: ['admin-property-summary'] });
      void qc.invalidateQueries({ queryKey: ['admin-audit-logs'] });
      void qc.invalidateQueries({ queryKey: ['admin-audit-summary'] });
      if (slug) void qc.invalidateQueries({ queryKey: keys.agent(slug) });
      void qc.invalidateQueries({ queryKey: ['agent-properties'] });
      void qc.invalidateQueries({ queryKey: ['agent-showcase'] });
      void qc.invalidateQueries({ queryKey: ['public-agents'] });
      void qc.invalidateQueries({ queryKey: ['properties'] });
      void qc.invalidateQueries({ queryKey: ['property'] });
      void qc.invalidateQueries({ queryKey: ['favorites'] });
      void qc.invalidateQueries({ queryKey: ['my-properties'] });
    },
  });
};

export const useAdminApps = (
  q: AdminAgentApplicationListQuery,
  enabled = true,
) =>
  useQuery({
    queryKey: keys.adminApplications(q),
    queryFn: () => adminApplicationsApi.getApplications(q),
    enabled,
  });

export const useAdminApplicationSummary = (
  q: AdminAgentApplicationSummaryQuery,
  enabled = true,
) =>
  useQuery({
    queryKey: keys.adminApplicationSummary(q),
    queryFn: () => adminApplicationsApi.getApplicationSummary(q),
    enabled,
  });

export const useAdminApplication = (id: string, enabled = true) =>
  useQuery({
    queryKey: keys.adminApplication(id),
    queryFn: () => adminApplicationsApi.getApplication(id),
    enabled: enabled && !!id,
  });

export const useAdminApplicationDocuments = (id: string, enabled = true) =>
  useQuery({
    queryKey: keys.adminApplicationDocuments(id),
    queryFn: () => adminApplicationsApi.getApplicationDocuments(id),
    enabled: enabled && !!id,
  });

export const useAdminProperties = (q: AdminPropertyListQuery, enabled = true) =>
  useQuery({
    queryKey: keys.adminProperties(q),
    queryFn: () => adminPropertiesApi.getProperties(q),
    enabled,
  });

export const useAdminProperty = (id: string, enabled = true) =>
  useQuery({
    queryKey: keys.adminProperty(id),
    queryFn: () => adminPropertiesApi.getProperty(id),
    enabled: enabled && !!id,
  });

export const useAdminPropertySummary = (
  q: AdminPropertySummaryQuery,
  enabled = true,
) =>
  useQuery({
    queryKey: keys.adminPropertySummary(q),
    queryFn: () => adminPropertiesApi.getSummary(q),
    enabled,
    placeholderData: (previous) => previous,
  });

export const useAdminPropertyFile = (
  propertyId: string,
  fileId: string | null | undefined,
  enabled = true,
) =>
  useQuery({
    queryKey: keys.adminPropertyFile(propertyId, fileId ?? ''),
    queryFn: () => adminPropertiesApi.getFile(propertyId, fileId!),
    enabled: enabled && !!propertyId && !!fileId,
  });

export function invalidateAdminPropertySurfaces(
  qc: ReturnType<typeof useQueryClient>,
  propertyId?: string,
) {
  void qc.invalidateQueries({ queryKey: ['admin-properties'] });
  void qc.invalidateQueries({ queryKey: ['admin-property-summary'] });
  void qc.invalidateQueries({ queryKey: ['admin-users'] });
  void qc.invalidateQueries({ queryKey: ['admin-user'] });
  void qc.invalidateQueries({ queryKey: ['admin-user-summary'] });
  void qc.invalidateQueries({ queryKey: ['admin-agents'] });
  void qc.invalidateQueries({ queryKey: ['admin-agent'] });
  void qc.invalidateQueries({ queryKey: ['admin-agent-summary'] });
  void qc.invalidateQueries({ queryKey: ['admin-audit-logs'] });
  void qc.invalidateQueries({ queryKey: ['admin-audit-summary'] });
  void qc.invalidateQueries({ queryKey: ['properties'] });
  void qc.invalidateQueries({ queryKey: ['property'] });
  void qc.invalidateQueries({ queryKey: ['agent-properties'] });
  void qc.invalidateQueries({ queryKey: ['agent-showcase'] });
  void qc.invalidateQueries({ queryKey: ['public-agents'] });
  void qc.invalidateQueries({ queryKey: ['agent'] });
  void qc.invalidateQueries({ queryKey: ['favorites'] });
  void qc.invalidateQueries({ queryKey: ['my-properties'] });
  void qc.invalidateQueries({ queryKey: ['my-property'] });
  void qc.invalidateQueries({ queryKey: ['user-properties'] });
  void qc.invalidateQueries({ queryKey: ['user-property'] });
  if (propertyId) {
    void qc.invalidateQueries({ queryKey: keys.adminProperty(propertyId) });
  } else {
    void qc.invalidateQueries({ queryKey: ['admin-property'] });
  }
}

export const useAdminAudit = (q: AuditLogListQuery, enabled = true) =>
  useQuery({
    queryKey: keys.adminAuditLogs(q),
    queryFn: () => adminAuditApi.getAuditLogs(q),
    enabled,
  });

export const useAdminAuditSummary = (q: AuditSummaryQuery, enabled = true) =>
  useQuery({
    queryKey: keys.adminAuditSummary(q),
    queryFn: () => adminAuditApi.getSummary(q),
    enabled,
  });

export const useAdminAuditEntry = (id: string, enabled = true) =>
  useQuery({
    queryKey: keys.adminAuditEntry(id),
    queryFn: () => adminAuditApi.getAuditLog(id),
    enabled: enabled && !!id,
  });

export const useAdminDevelopers = (q: AdminDeveloperListQuery, enabled = true) =>
  useQuery({
    queryKey: keys.adminDevelopers(q),
    queryFn: () => adminDevelopersApi.getDevelopers(q),
    enabled,
  });

export const useAdminDeveloperSummary = (
  q: AdminAgentSummaryQuery = {},
  enabled = true,
) =>
  useQuery({
    queryKey: keys.adminDeveloperSummary(q),
    queryFn: () => adminDevelopersApi.getSummary(q),
    enabled,
  });

export const useAdminDeveloper = (id: string, enabled = true) =>
  useQuery({
    queryKey: keys.adminDeveloper(id),
    queryFn: () => adminDevelopersApi.getDeveloper(id),
    enabled: enabled && !!id,
  });

export const useAdminDeveloperFile = (
  id: string,
  fileId: string | null | undefined,
) =>
  useQuery({
    queryKey: keys.adminDeveloperFile(id, fileId ?? ''),
    queryFn: () => adminDevelopersApi.getFile(id, fileId!),
    enabled: !!id && !!fileId,
  });

export const useAdminProjects = (q: AdminProjectListQuery, enabled = true) =>
  useQuery({
    queryKey: keys.adminProjects(q),
    queryFn: () => adminProjectsApi.getProjects(q),
    enabled,
  });

export const useAdminProjectSummary = (
  q: AdminAgentSummaryQuery = {},
  enabled = true,
) =>
  useQuery({
    queryKey: keys.adminProjectSummary(q),
    queryFn: () => adminProjectsApi.getSummary(q),
    enabled,
  });

export const useAdminProject = (id: string, enabled = true) =>
  useQuery({
    queryKey: keys.adminProject(id),
    queryFn: () => adminProjectsApi.getProject(id),
    enabled: enabled && !!id,
  });

export const useAdminProjectFile = (
  id: string,
  fileId: string | null | undefined,
) =>
  useQuery({
    queryKey: keys.adminProjectFile(id, fileId ?? ''),
    queryFn: () => adminProjectsApi.getFile(id, fileId!),
    enabled: !!id && !!fileId,
  });

/** Developer or project changes move listing visibility, counts, and audit. */
export function invalidateAdminProfessionalSurfaces(
  qc: ReturnType<typeof useQueryClient>,
) {
  for (const key of [
    'admin-developers',
    'admin-developer-summary',
    'admin-developer',
    'admin-projects',
    'admin-project-summary',
    'admin-project',
    'admin-users',
    'admin-user',
    // Public project list, detail and map (moderation, developer status).
    'pub',
  ]) {
    void qc.invalidateQueries({ queryKey: [key] });
  }
  invalidateAdminPropertySurfaces(qc);
}
