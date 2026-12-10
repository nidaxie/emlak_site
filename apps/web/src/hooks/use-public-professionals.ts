import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/hooks/auth-context';
import { useToast } from '@/hooks/use-toast';
import { ApiRequestError } from '@/lib/api-client';
import { publicProfessionalsApi as api } from '@/services/public-professionals';
import type {
  AgentPropertyListQuery,
  PublicDeveloperListQuery,
  PublicProjectListQuery,
} from '@/types/api';

/**
 * Public keys carry the viewer id ('anon' when signed out): isFavorite is
 * per account, so one account never reads another's cached cards.
 */
export const pubKeys = {
  root: (viewer: string) => ['pub', viewer] as const,
  developers: (viewer: string, q: PublicDeveloperListQuery) =>
    ['pub', viewer, 'developers', q] as const,
  developer: (viewer: string, slug: string) =>
    ['pub', viewer, 'developer', slug] as const,
  developerShowcase: (viewer: string, slug: string) =>
    ['pub', viewer, 'developer-showcase', slug] as const,
  developerProjects: (viewer: string, slug: string, q: PublicProjectListQuery) =>
    ['pub', viewer, 'developer-projects', slug, q] as const,
  developerProperties: (
    viewer: string,
    slug: string,
    q: AgentPropertyListQuery,
  ) => ['pub', viewer, 'developer-properties', slug, q] as const,
  projects: (viewer: string, q: PublicProjectListQuery) =>
    ['pub', viewer, 'projects', q] as const,
  project: (viewer: string, id: string) =>
    ['pub', viewer, 'project', id] as const,
  projectProperties: (viewer: string, id: string, q: AgentPropertyListQuery) =>
    ['pub', viewer, 'project-properties', id, q] as const,
  favoriteProjects: (viewer: string, page: number) =>
    ['pub', viewer, 'favorite-projects', page] as const,
};

function useViewer() {
  const { user, isLoading } = useAuth();
  return { viewer: user?.id ?? 'anon', ready: !isLoading };
}

export function usePublicDevelopers(q: PublicDeveloperListQuery) {
  const { viewer, ready } = useViewer();
  return useQuery({
    queryKey: pubKeys.developers(viewer, q),
    queryFn: () => api.developers(q),
    enabled: ready,
  });
}

export function usePublicDeveloper(slug: string) {
  const { viewer, ready } = useViewer();
  return useQuery({
    queryKey: pubKeys.developer(viewer, slug),
    queryFn: () => api.developer(slug),
    enabled: ready && !!slug,
    retry: (count, error) =>
      !(error instanceof ApiRequestError && error.status === 404) && count < 1,
  });
}

export function usePublicDeveloperShowcase(slug: string, enabled = true) {
  const { viewer, ready } = useViewer();
  return useQuery({
    queryKey: pubKeys.developerShowcase(viewer, slug),
    queryFn: () => api.developerShowcase(slug),
    enabled: ready && enabled && !!slug,
  });
}

export function usePublicDeveloperProjects(
  slug: string,
  q: PublicProjectListQuery,
  enabled = true,
) {
  const { viewer, ready } = useViewer();
  return useQuery({
    queryKey: pubKeys.developerProjects(viewer, slug, q),
    queryFn: () => api.developerProjects(slug, q),
    enabled: ready && enabled && !!slug,
  });
}

export function usePublicDeveloperProperties(
  slug: string,
  q: AgentPropertyListQuery,
  enabled = true,
) {
  const { viewer, ready } = useViewer();
  return useQuery({
    queryKey: pubKeys.developerProperties(viewer, slug, q),
    queryFn: () => api.developerProperties(slug, q),
    enabled: ready && enabled && !!slug,
  });
}

export function usePublicProjects(q: PublicProjectListQuery, enabled = true) {
  const { viewer, ready } = useViewer();
  return useQuery({
    queryKey: pubKeys.projects(viewer, q),
    queryFn: () => api.projects(q),
    enabled: ready && enabled,
  });
}

export function usePublicProject(id: string) {
  const { viewer, ready } = useViewer();
  return useQuery({
    queryKey: pubKeys.project(viewer, id),
    queryFn: () => api.project(id),
    enabled: ready && !!id,
    retry: (count, error) =>
      !(
        error instanceof ApiRequestError &&
        (error.status === 404 || error.status === 400)
      ) && count < 1,
  });
}

export function usePublicProjectProperties(
  id: string,
  q: AgentPropertyListQuery,
  enabled = true,
) {
  const { viewer, ready } = useViewer();
  return useQuery({
    queryKey: pubKeys.projectProperties(viewer, id, q),
    queryFn: () => api.projectProperties(id, q),
    enabled: ready && enabled && !!id,
  });
}

export function useFavoriteProjects(page = 1, enabled = true) {
  const { user } = useAuth();
  const viewer = user?.id ?? '';
  return useQuery({
    queryKey: pubKeys.favoriteProjects(viewer, page),
    queryFn: () => api.favoriteProjects(page, 20),
    enabled: enabled && !!viewer,
  });
}

type WithFavorite = { id: string; isFavorite: boolean };

/** Flips isFavorite on every cached public card or detail for one project. */
function flip(data: unknown, id: string, value: boolean): unknown {
  if (!data || typeof data !== 'object') return data;
  const record = data as Record<string, unknown>;
  const mapList = (list: unknown) =>
    Array.isArray(list)
      ? list.map((item: WithFavorite) =>
          item && item.id === id && 'isFavorite' in item
            ? { ...item, isFavorite: value }
            : item,
        )
      : list;
  if (record.id === id && 'isFavorite' in record) {
    return { ...record, isFavorite: value };
  }
  if (Array.isArray(record.items)) return { ...record, items: mapList(record.items) };
  if (Array.isArray(record.projects)) {
    return { ...record, projects: mapList(record.projects) };
  }
  return data;
}

export function useToggleProjectFavorite() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const { user } = useAuth();
  const viewer = user?.id ?? 'anon';

  return useMutation({
    mutationFn: ({ id, favorite }: { id: string; favorite: boolean }) =>
      favorite ? api.removeFavoriteProject(id) : api.addFavoriteProject(id),
    onMutate: async ({ id, favorite }) => {
      const root = pubKeys.root(viewer);
      await qc.cancelQueries({ queryKey: root });
      const previous = qc.getQueriesData({ queryKey: root });
      qc.setQueriesData({ queryKey: root }, (old: unknown) =>
        flip(old, id, !favorite),
      );
      return { previous };
    },
    onError: (error, _variables, context) => {
      context?.previous.forEach(([key, data]) => qc.setQueryData(key, data));
      toast({
        variant: 'destructive',
        title: 'İşlem gerçekleştirilemedi',
        description:
          error instanceof ApiRequestError
            ? error.message
            : 'Favori işlemi tamamlanamadı. Lütfen tekrar deneyin.',
      });
    },
    onSuccess: (_data, variables) => {
      toast({
        title: variables.favorite
          ? 'Proje favorilerden çıkarıldı'
          : 'Proje favorilere eklendi',
      });
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: pubKeys.root(viewer) });
    },
  });
}
